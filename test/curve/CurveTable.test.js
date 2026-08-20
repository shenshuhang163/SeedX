const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  standardProductionCurve,
  standardProductionParamsHash
} = require("../../scripts/lib/curve");

const WAD = 10n ** 18n;
const MAX_UINT256 = ethers.MaxUint256;

function divideRoundUp(numerator, denominator) {
  return numerator === 0n ? 0n : (numerator - 1n) / denominator + 1n;
}

function productionTailCost(tokenAmount, stableUnit) {
  const fOpen = stableUnit / 1_000n;
  const x2 = 60_000_000n * WAD;
  const sRef = 300_000_000n * WAD;
  const startPrice = 10n * fOpen;
  const endSupply = sRef + tokenAmount;
  const endPrice = 2n * fOpen
    + (8n * fOpen) * (endSupply - x2) / (sRef - x2);
  return divideRoundUp((startPrice + endPrice) * tokenAmount, 2n * WAD);
}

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

  it("handles a saturating low-price tail without overflowing", async function () {
    const CurveTable = await ethers.getContractFactory("CurveTable");
    const table = await CurveTable.deploy(
      ethers.id("low-price-tail"),
      [0n, 1n, 2n],
      [1n, 1n, 1n],
      false
    );

    expect(await table.tokensForCash(2n, ethers.MaxUint256, 0n))
      .to.equal(ethers.MaxUint256 - 2n);
    expect(await table.tokensForCash(ethers.MaxUint256, ethers.MaxUint256, 0n)).to.equal(0n);
  });

  it("returns the exact maximal production-tail output for MaxUint cash at 6 and 18 decimals", async function () {
    const CurveTable = await ethers.getContractFactory("CurveTable");
    const cases = [
      [
        10n ** 6n,
        83_351_816_742_282_058_824_198_888_769_440_638_633_142_200_671_599_022_653_739n
      ],
      [
        10n ** 18n,
        83_351_816_742_282_058_824_198_888_469_440_938_621_571_110_671_599_023n
      ]
    ];

    for (const [stableUnit, expectedOut] of cases) {
      const fOpen = stableUnit / 1_000n;
      const x2 = 60_000_000n * WAD;
      const sRef = 300_000_000n * WAD;
      const table = await CurveTable.deploy(
        ethers.id(`max-cash-tail-${stableUnit}`),
        [0n, x2, sRef],
        [fOpen, 2n * fOpen, 10n * fOpen],
        false
      );

      expect(await table.tokensForCash(sRef, MAX_UINT256, fOpen)).to.equal(expectedOut);
      expect(await table.buyCost(sRef, expectedOut, fOpen))
        .to.equal(productionTailCost(expectedOut, stableUnit));
      expect(productionTailCost(expectedOut, stableUnit)).to.be.lte(MAX_UINT256);
      expect(productionTailCost(expectedOut + 1n, stableUnit)).to.be.gt(MAX_UINT256);
    }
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
    // Anchored on the curve's own derived points, not on hardcoded geometry: x2 comes from
    // the treasury invariant and x3's price is the product's chosen 5x span.
    expect(await table.rawPriceAtSupply(tokens("0"))).to.equal(price("0.001"));
    expect(await table.rawPriceAtSupply(curve.supplies[1])).to.equal(price("0.001"));
    expect(await table.rawPriceAtSupply(curve.params.x2)).to.equal(curve.prices[511]);
    expect(await table.rawPriceAtSupply(tokens("300000000"))).to.equal(price("0.005"));
    // Past x3 the main segment keeps extrapolating: p(2*x3) = 2*p(x3) - b2.
    const beyond = await table.rawPriceAtSupply(tokens("600000000"));
    expect(beyond).to.be.gt(price("0.005"));
    expect(beyond).to.be.lt(price("0.01"));
  });

  it("keeps all Standard node configurations on the same absolute production curve", async function () {
    const { table } = await deployProductionTable();
    // Cost from each opening supply to the curve endpoint x3 (the 5x span point).
    const cases = [
      [100n, "100", "831532.75", "851532.75"],
      [150n, "125", "831532.75", "842782.75"],
      [200n, "150", "831532.75", "831532.75"]
    ];

    const costs = [];
    for (const [nodeCount, nodePrice, , expectedToX3] of cases) {
      const nodeTokenUnit = price(nodePrice) * WAD / price("0.001");
      const openingSupply = nodeCount * nodeTokenUnit;
      expect(await table.rawPriceAtSupply(openingSupply)).to.equal(price("0.001"));

      const toX3 = await table.buyCost(
        openingSupply,
        tokens("300000000") - openingSupply,
        price("0.001")
      );
      expect(toX3).to.be.closeTo(price(expectedToX3), price("0.01"));
      costs.push({ openingSupply, toX3 });
    }

    // All configurations sit on one absolute curve: the cost gap between two opening
    // supplies must equal the cost of buying from the lower one to the higher one.
    for (let i = 1; i < costs.length; i++) {
      const gap = costs[i - 1].toX3 - costs[i].toX3;
      const direct = await table.buyCost(
        costs[i - 1].openingSupply,
        costs[i].openingSupply - costs[i - 1].openingSupply,
        price("0.001")
      );
      expect(gap).to.be.closeTo(direct, price("0.000001"));
    }
  });

  it("preserves the same human funding depth with a 6-decimal stable token", async function () {
    const stable = (value) => ethers.parseUnits(value, 6);
    const { table } = await deployProductionTable(10n ** 6n);
    const cases = [
      [100n, "100", "851573.99"],
      [150n, "125", "842823.99"],
      [200n, "150", "831573.99"]
    ];

    for (const [nodeCount, nodePrice, expectedToX3] of cases) {
      const openingSupply = nodeCount * stable(nodePrice) * WAD / stable("0.001");
      expect(await table.rawPriceAtSupply(openingSupply)).to.equal(stable("0.001"));
      expect(await table.buyCost(
        openingSupply,
        tokens("300000000") - openingSupply,
        stable("0.001")
      )).to.be.closeTo(stable(expectedToX3), stable("0.01"));
    }
  });

  it("executes an unrestricted full-range production-curve buy below the transaction gas cap", async function () {
    const { table } = await deployProductionTable();
    const currentSupply = tokens("30000000");
    const cash = tokens("100000");
    const floor = price("0.001");
    const tokenOut = await table.tokensForCash(currentSupply, cash, floor);

    expect(tokenOut).to.be.gt(tokens("30000000"));
    expect(await table.buyCost(currentSupply, tokenOut, floor)).to.be.lte(cash);
    expect(await table.buyCost(currentSupply, tokenOut + 1n, floor)).to.be.gt(cash);
    const gas = await table.tokensForCash.estimateGas(currentSupply, cash, floor);
    expect(gas).to.be.lt(16_777_216n);
  });
});
