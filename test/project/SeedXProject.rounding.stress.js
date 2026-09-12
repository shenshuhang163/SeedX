const { ethers } = require("hardhat");
const { expect } = require("chai");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");
const {
  standardProductionCurve,
  standardProductionParamsHash
} = require("../../scripts/lib/curve");

const DAY = 24 * 60 * 60;
const WAD = 10n ** 18n;

function units(value) {
  return ethers.parseUnits(value, 18);
}

function parseEvent(receipt, contract, name) {
  return receipt.logs
    .map((log) => {
      try { return contract.interface.parseLog(log); } catch { return null; }
    })
    .find((event) => event?.name === name);
}

async function deployFixture() {
  const [issuer, platform, buyer, secondBuyer, node] = await ethers.getSigners();
  const USDT = await ethers.getContractFactory("MockUSDT");
  const stable = await USDT.deploy();
  const CurveTable = await ethers.getContractFactory("CurveTable");
  const curveParamsHash = ethers.id("rounding-stress");
  const curve = await CurveTable.deploy(
    curveParamsHash,
    [units("0"), units("30000000"), units("60000000"), units("300000000")],
    [units("0.001"), units("0.001"), units("0.002"), units("0.01")],
    false
  );
  const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
  const adapter = await Adapter.deploy();
  const { project } = await deploySeedXProject(issuer);
  await project.initialize({
    issuer: issuer.address,
    platformPayout: platform.address,
    stableToken: await stable.getAddress(),
    curveTable: await curve.getAddress(),
    graduationAdapter: await adapter.getAddress(),
    altToken: ethers.ZeroAddress,
    tokenName: "Rounding Stress",
    tokenSymbol: "RND",
    nodeCount: 150,
    nodePrice: units("200"),
    fOpen: units("0.001"),
    nodeSaleDuration: 7 * DAY,
    maxNodesPerAddress: 150,
    nodeVestingCliffDuration: 30 * DAY,
    nodeVestingTotalDuration: 365 * DAY,
    governanceVotingPeriod: 7 * DAY,
    governanceTimelock: DAY,
    graduationMinTradingDuration: 180 * DAY,
    graduationNotice: 7 * DAY,
    graduationVolumeWindow: 30 * DAY,
    graduationTurnoverThresholdBps: 1_000,
    altTokenPerNode: 0,
    buyFeeRate: 30_000,
    sellFeeRate: 50_000,
    profitTaxRate: 200_000,
    minSingleBuy: units("1"),
    feeFloorBps: 6000,
    feeNodeBps: 2000,
    feeIssuerBps: 1000,
    feePlatformBps: 1000,
    taxFloorBps: 6000,
    taxNodeBps: 2000,
    taxIssuerBps: 1000,
    taxPlatformBps: 1000,
    curveParamsHash
  });
  const address = await project.getAddress();
  await stable.mint(node.address, units("30000"));
  await stable.connect(node).approve(address, ethers.MaxUint256);
  await project.connect(node).subscribeNode(100);
  await project.connect(node).subscribeNode(50);
  for (const account of [buyer, secondBuyer]) {
    await stable.mint(account.address, units("100000000"));
    await stable.connect(account).approve(address, ethers.MaxUint256);
  }
  return { project, curve, stable, buyer, secondBuyer };
}

async function deployProductionFixture(stableUnit, decimals) {
  const [issuer, platform, buyer, , node] = await ethers.getSigners();
  const points = standardProductionCurve(WAD, stableUnit);
  const paramsHash = standardProductionParamsHash(ethers, points.params);
  const ChunkedCurveTable = await ethers.getContractFactory("ChunkedCurveTable");
  const curve = await ChunkedCurveTable.deploy(paramsHash, issuer.address);
  for (let start = 0; start < points.supplies.length; start += 64) {
    await curve.appendPoints(points.supplies.slice(start, start + 64), points.prices.slice(start, start + 64));
  }
  await curve.finalize();
  const Stable = decimals === 6
    ? await ethers.getContractFactory("MockSixDecimalToken")
    : await ethers.getContractFactory("MockUSDT");
  const stable = await Stable.deploy();
  const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
  const adapter = await Adapter.deploy();
  const { project } = await deploySeedXProject(issuer);
  const stableUnits = (value) => ethers.parseUnits(value, decimals);
  await project.initialize({
    issuer: issuer.address,
    platformPayout: platform.address,
    stableToken: await stable.getAddress(),
    curveTable: await curve.getAddress(),
    graduationAdapter: await adapter.getAddress(),
    altToken: ethers.ZeroAddress,
    tokenName: `Production ${decimals}`,
    tokenSymbol: `P${decimals}`,
    nodeCount: 150,
    nodePrice: stableUnits("200"),
    fOpen: stableUnit / 1000n,
    nodeSaleDuration: 7 * DAY,
    maxNodesPerAddress: 150,
    nodeVestingCliffDuration: 30 * DAY,
    nodeVestingTotalDuration: 365 * DAY,
    governanceVotingPeriod: 7 * DAY,
    governanceTimelock: DAY,
    graduationMinTradingDuration: 180 * DAY,
    graduationNotice: 7 * DAY,
    graduationVolumeWindow: 30 * DAY,
    graduationTurnoverThresholdBps: 1_000,
    altTokenPerNode: 0,
    buyFeeRate: 30_000,
    sellFeeRate: 50_000,
    profitTaxRate: 200_000,
    minSingleBuy: stableUnits("1"),
    feeFloorBps: 6000,
    feeNodeBps: 2000,
    feeIssuerBps: 1000,
    feePlatformBps: 1000,
    taxFloorBps: 6000,
    taxNodeBps: 2000,
    taxIssuerBps: 1000,
    taxPlatformBps: 1000,
    curveParamsHash: paramsHash
  });
  const address = await project.getAddress();
  await stable.mint(node.address, stableUnits("30000"));
  await stable.connect(node).approve(address, ethers.MaxUint256);
  await project.connect(node).subscribeNode(100);
  await project.connect(node).subscribeNode(50);
  await stable.mint(buyer.address, stableUnits("100000000"));
  await stable.connect(buyer).approve(address, ethers.MaxUint256);
  return { project, curve, buyer, stableUnits };
}

async function projectedReconciliation(project, curve, seller, tokenIn) {
  const [supply, floorPrice, floorPool, reserveCash] = await Promise.all([
    project.totalSupply(),
    project.floorPrice(),
    project.floorPool(),
    project.reserveCash()
  ]);
  const gross = await curve.sellReturn(supply, tokenIn, floorPrice);
  const commitmentBefore = floorPrice * supply / WAD;
  const commitmentAfter = floorPrice * (supply - tokenIn) / WAD;
  const release = commitmentBefore - commitmentAfter;
  const released = release < floorPool ? release : floorPool;
  const margin = reserveCash - floorPool;
  const projected = gross > released + margin ? gross - released - margin : 0n;
  return { projected, supply, floorPrice, floorPool, reserveCash, gross, release, seller };
}

describe("rounding stress evidence", function () {
  this.timeout(300_000);

  it("records 1200 deterministic random/micro trades and repeated full exits", async function () {
    const { project, curve, buyer } = await deployFixture();
    let seed = 0x1234_5678n;
    let maximum = 0n;
    let maximumStep = 0;
    let reconciliations = 0;
    let ratchets = 0;

    for (let step = 1; step <= 1200; step++) {
      seed = (seed * 1103515245n + 12345n) & 0x7fff_ffffn;
      const balance = await project.balanceOf(buyer.address);
      const forceFullExit = step % 100 === 0 && balance > 0n;
      const shouldBuy = balance === 0n || (!forceFullExit && seed % 5n < 3n);
      if (shouldBuy) {
        const whole = 1n + seed % 1000n;
        const dust = seed % 997n;
        const receipt = await (await project.connect(buyer).buy(units(whole.toString()) + dust, 0)).wait();
        if (parseEvent(receipt, project, "FloorRatchet")) ratchets++;
      } else {
        const tokenIn = forceFullExit
          ? balance
          : (balance * (1n + seed % 80n) / 100n || 1n);
        const before = await projectedReconciliation(project, curve, buyer.address, tokenIn);
        const receipt = await (await project.connect(buyer).sell(tokenIn, 0)).wait();
        const event = parseEvent(receipt, project, "FloorPoolReconciled");
        if (parseEvent(receipt, project, "FloorRatchet")) ratchets++;
        expect(event?.args.excess ?? 0n, `step ${step}`).to.equal(before.projected);
        if (event) {
          reconciliations++;
          if (event.args.excess > maximum) {
            maximum = event.args.excess;
            maximumStep = step;
          }
        }
        expect(await project.floorPool()).to.be.lte(await project.reserveCash());
      }
    }

    expect(reconciliations).to.equal(0);
    expect(ratchets).to.equal(21);
    expect(maximum).to.equal(0n);
    expect(maximumStep).to.equal(0);
  });

  for (const decimals of [6, 18]) {
    it(`records production ${decimals}-decimal repeated lift/full-exit reconciliation`, async function () {
      const stableUnit = 10n ** BigInt(decimals);
      const { project, curve, buyer, stableUnits } = await deployProductionFixture(stableUnit, decimals);
      let maximum = 0n;
      let reconciliations = 0;
      let ratchets = 0;
      for (let cycle = 0; cycle < 6; cycle++) {
        for (let lift = 0; lift < 8; lift++) {
          const cash = stableUnits((1000 + cycle * 137 + lift * 503).toString()) + BigInt(lift + 1);
          const receipt = await (await project.connect(buyer).buy(cash, 0)).wait();
          if (parseEvent(receipt, project, "FloorRatchet")) ratchets++;
        }
        const tokenIn = await project.balanceOf(buyer.address);
        const before = await projectedReconciliation(project, curve, buyer.address, tokenIn);
        const receipt = await (await project.connect(buyer).sell(tokenIn, 0)).wait();
        const event = parseEvent(receipt, project, "FloorPoolReconciled");
        if (parseEvent(receipt, project, "FloorRatchet")) ratchets++;
        expect(event?.args.excess ?? 0n, `cycle ${cycle}`).to.equal(before.projected);
        if (event) {
          reconciliations++;
          if (event.args.excess > maximum) maximum = event.args.excess;
        }
        expect(await project.floorPool()).to.be.lte(await project.reserveCash());
      }
      const expected = decimals === 6
        ? { reconciliations: 4, ratchets: 6, maximum: 1_574_456n }
        : { reconciliations: 6, ratchets: 6, maximum: 828_533n };
      expect(reconciliations).to.equal(expected.reconciliations);
      expect(ratchets).to.equal(expected.ratchets);
      expect(maximum).to.equal(expected.maximum);
      expect(maximum).to.be.gt(await curve.pointCount());
    });
  }
});
