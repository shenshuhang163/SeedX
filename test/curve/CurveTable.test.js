const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  standardProductionCurve,
  standardProductionParamsHash
} = require("../../scripts/lib/curve");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const WAD = 10n ** 18n;

function tokens(value) {
  return ethers.parseUnits(value, 18);
}

function price(value) {
  return ethers.parseUnits(value, 18);
}

async function deployProductionTable(stableUnit = WAD) {
  const curve = standardProductionCurve(WAD, stableUnit);
  const Chunked = await ethers.getContractFactory("ChunkedCurveTable");
  const paramsHash = standardProductionParamsHash(ethers, curve.params);
  const [owner] = await ethers.getSigners();
  const table = await Chunked.deploy(paramsHash, owner.address);
  for (let start = 0; start < curve.supplies.length; start += 64) {
    await table.appendPoints(curve.supplies.slice(start, start + 64), curve.prices.slice(start, start + 64));
  }
  await table.finalize();
  return { table, curve, paramsHash, owner };
}

describe("CurveTable", function () {
  async function deployBasicTable() {
    const CurveTable = await ethers.getContractFactory("CurveTable");
    const supplies = [tokens("0"), tokens("100"), tokens("200")];
    const prices = [price("1"), price("1"), price("3")];
    const paramsHash = ethers.keccak256(ethers.toUtf8Bytes("basic"));
    return CurveTable.deploy(paramsHash, supplies, prices, false);
  }

  it("stores immutable curve points and params hash", async function () {
    const table = await deployBasicTable();

    expect(await table.pointCount()).to.equal(3n);
    expect(await table.paramsHash()).to.equal(ethers.keccak256(ethers.toUtf8Bytes("basic")));
    expect(await table.pointsHash()).to.equal(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256[]", "uint256[]"],
      [[tokens("0"), tokens("100"), tokens("200")], [price("1"), price("1"), price("3")]]
    )));

    const [supply, rawPrice] = await table.pointAt(2);
    expect(supply).to.equal(tokens("200"));
    expect(rawPrice).to.equal(price("3"));
  });

  it("rejects invalid or non-monotonic tables", async function () {
    const CurveTable = await ethers.getContractFactory("CurveTable");
    const paramsHash = ethers.keccak256(ethers.toUtf8Bytes("bad"));

    await expect(
      CurveTable.deploy(paramsHash, [tokens("1"), tokens("2"), tokens("3")], [price("1"), price("2"), price("3")], false)
    ).to.be.revertedWithCustomError(CurveTable, "NonIncreasingSupply");

    await expect(
      CurveTable.deploy(paramsHash, [tokens("0"), tokens("2"), tokens("3")], [price("1"), price("0.5"), price("3")], false)
    ).to.be.revertedWithCustomError(CurveTable, "DecreasingPrice");

    await expect(
      CurveTable.deploy(paramsHash, [tokens("0"), tokens("2"), tokens("3")], [price("1"), price("2"), price("3")], true)
    ).to.be.revertedWithCustomError(CurveTable, "InvalidPointCount");
  });

  it("interpolates raw prices and applies effective floor", async function () {
    const table = await deployBasicTable();

    expect(await table.rawPriceAtSupply(tokens("50"))).to.equal(price("1"));
    expect(await table.rawPriceAtSupply(tokens("150"))).to.equal(price("2"));
    expect(await table.rawPriceAtSupply(tokens("250"))).to.equal(price("4"));

    expect(await table.effectivePriceAtSupply(tokens("50"), price("1.5"))).to.equal(price("1.5"));
    expect(await table.effectivePriceAtSupply(tokens("150"), price("1.5"))).to.equal(price("2"));
  });

  it("calculates floor-protected areas across a crossing segment", async function () {
    const table = await deployBasicTable();

    const area = await table.effectiveAreaBetween(tokens("100"), tokens("200"), price("2"));
    expect(area).to.equal(tokens("225"));
  });

  it("rounds buy cost up and sell return down without buy-sell arbitrage", async function () {
    const table = await deployBasicTable();
    const floor = price("1");
    const supply = tokens("100");
    const amount = tokens("37");

    const cost = await table.buyCost(supply, amount, floor);
    const sellBack = await table.sellReturn(supply + amount, amount, floor);

    expect(sellBack).to.be.lte(cost);
    expect(cost).to.equal(tokens("50.69"));
  });

  it("returns the maximum token amount purchasable for exact cash", async function () {
    const table = await deployBasicTable();
    const floor = price("1");
    const supply = tokens("100");
    const cash = tokens("50.69");

    const out = await table.tokensForCash(supply, cash, floor);
    expect(out).to.equal(tokens("37"));

    const cost = await table.buyCost(supply, out, floor);
    const nextCost = await table.buyCost(supply, out + 1n, floor);
    expect(cost).to.be.lte(cash);
    expect(nextCost).to.be.gt(cash);
  });

  it("preserves inverse and no-round-trip-profit properties across deterministic samples", async function () {
    this.timeout(process.env.SOLIDITY_COVERAGE ? 180_000 : 40_000);
    const table = await deployBasicTable();
    let seed = 0x5eedn;

    for (let i = 0; i < 32; i++) {
      seed = (seed * 1_103_515_245n + 12_345n) % (1n << 31n);
      const supply = tokens((seed % 401n).toString());
      seed = (seed * 1_103_515_245n + 12_345n) % (1n << 31n);
      const amount = tokens(((seed % 50n) + 1n).toString());
      const floor = i % 2 === 0 ? price("1") : price("1.5");
      const cost = await table.buyCost(supply, amount, floor);
      const inverse = await table.tokensForCash(supply, cost, floor);

      expect(inverse).to.be.gte(amount);
      expect(await table.buyCost(supply, inverse, floor)).to.be.lte(cost);
      expect(await table.buyCost(supply, inverse + 1n, floor)).to.be.gt(cost);
      expect(await table.sellReturn(supply + amount, amount, floor)).to.be.lte(cost);
    }
  });

  it("builds and commits the 513-point endpoint-normalized tanh production curve", async function () {
    const { table, curve } = await deployProductionTable();
    expect(curve.supplies).to.have.length(513);
    expect(new Set(curve.prices.map(String)).size).to.be.gt(1);

    const expectedPointsHash = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256[]", "uint256[]"],
      [curve.supplies, curve.prices]
    ));
    expect(await table.pointCount()).to.equal(513n);
    expect(await table.pointsHash()).to.equal(expectedPointsHash);
    expect(await table.rawPriceAtSupply(tokens("0"))).to.equal(price("0.001"));
    expect(await table.rawPriceAtSupply(tokens("60000000"))).to.equal(price("0.002"));
    expect(await table.rawPriceAtSupply(tokens("300000000"))).to.equal(price("0.01"));
    expect(await table.rawPriceAtSupply(tokens("600000000"))).to.equal(price("0.02"));
  });

  it("keeps all Standard node configurations on the same absolute production curve", async function () {
    const { table } = await deployProductionTable();
    const cases = [
      [100n, "100", "65000", "1505000"],
      [150n, "125", "56250", "1496250"],
      [200n, "150", "45000", "1485000"]
    ];

    for (const [nodeCount, nodePrice, expectedTo2x, expectedTo10x] of cases) {
      const nodeTokenUnit = price(nodePrice) * WAD / price("0.001");
      const openingSupply = nodeCount * nodeTokenUnit;
      expect(await table.rawPriceAtSupply(openingSupply)).to.equal(price("0.001"));

      const to2x = await table.buyCost(
        openingSupply,
        tokens("60000000") - openingSupply,
        price("0.001")
      );
      const to10x = await table.buyCost(
        openingSupply,
        tokens("300000000") - openingSupply,
        price("0.001")
      );
      expect(to2x).to.be.closeTo(price(expectedTo2x), price("0.000001"));
      expect(to10x).to.be.closeTo(price(expectedTo10x), price("0.000001"));
    }
  });

  it("preserves the same human funding depth with a 6-decimal stable token", async function () {
    const stable = (value) => ethers.parseUnits(value, 6);
    const { table } = await deployProductionTable(10n ** 6n);
    const cases = [
      [100n, "100", "65000", "1505000"],
      [150n, "125", "56250", "1496250"],
      [200n, "150", "45000", "1485000"]
    ];

    for (const [nodeCount, nodePrice, expectedTo2x, expectedTo10x] of cases) {
      const openingSupply = nodeCount * stable(nodePrice) * WAD / stable("0.001");
      expect(await table.rawPriceAtSupply(openingSupply)).to.equal(stable("0.001"));
      expect(await table.buyCost(
        openingSupply,
        tokens("60000000") - openingSupply,
        stable("0.001")
      )).to.be.closeTo(stable(expectedTo2x), stable("0.001"));
      expect(await table.buyCost(
        openingSupply,
        tokens("300000000") - openingSupply,
        stable("0.001")
      )).to.be.closeTo(stable(expectedTo10x), stable("0.001"));
    }
  });

  it("rejects an over-limit production-curve buy before expensive inverse search", async function () {
    const [issuer, platform] = await ethers.getSigners();
    const { table, paramsHash } = await deployProductionTable();
    const USDT = await ethers.getContractFactory("MockUSDT");
    const usdt = await USDT.deploy();
    const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
    const adapter = await Adapter.deploy();
    const { project } = await deploySeedXProject();

    await project.initialize({
      issuer: issuer.address,
      platformPayout: platform.address,
      stableToken: await usdt.getAddress(),
      curveTable: await table.getAddress(),
      graduationAdapter: await adapter.getAddress(),
      altToken: ethers.ZeroAddress,
      tokenName: "Production Gas Test",
      tokenSymbol: "PGAS",
      nodeCount: 100,
      nodePrice: tokens("100"),
      fOpen: price("0.001"),
      nodeSaleDuration: 7 * 24 * 60 * 60,
      maxNodePurchaseBps: 10_000,
      maxSingleTradeBps: 100,
      nodeVestingCliffDuration: 30 * 24 * 60 * 60,
      nodeVestingTotalDuration: 365 * 24 * 60 * 60,
      governanceVotingPeriod: 7 * 24 * 60 * 60,
      governanceTimelock: 24 * 60 * 60,
      graduationMinTradingDuration: 180 * 24 * 60 * 60,
      graduationNotice: 7 * 24 * 60 * 60,
      graduationVolumeWindow: 30 * 24 * 60 * 60,
      altTokenPerNode: 0,
      buyFeeRate: 20_000,
      sellFeeRate: 20_000,
      profitTaxRate: 100_000,
      minSingleBuy: tokens("1"),
      maxSingleBuy: tokens("100000"),
      feeFloorBps: 7000,
      feeNodeBps: 1500,
      feeIssuerBps: 750,
      feePlatformBps: 750,
      taxFloorBps: 7000,
      taxNodeBps: 1500,
      taxIssuerBps: 750,
      taxPlatformBps: 750,
      curveParamsHash: paramsHash
    });
    await usdt.mint(issuer.address, tokens("200000"));
    await usdt.approve(await project.getAddress(), ethers.MaxUint256);
    await project.subscribeNode(100);

    await expect(project.buy(tokens("100000"), 0, { gasLimit: 2_000_000 }))
      .to.be.revertedWithCustomError(project, "SingleTradeLimit");
  });
});
