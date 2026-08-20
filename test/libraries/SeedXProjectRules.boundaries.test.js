const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const WAD = 10n ** 18n;

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("SeedXProjectRules boundaries", function () {
  async function deployFixture() {
    const Rules = await ethers.getContractFactory("SeedXProjectRules");
    const rules = await Rules.deploy();
    const Curve = await ethers.getContractFactory("CurveTable");
    const curve = await Curve.deploy(
      ethers.id("rules-flat"),
      [0, units("100"), units("200")],
      [WAD, WAD, WAD],
      false
    );
    return { rules, curve };
  }

  async function deployProjectConfigFixture() {
    const [issuer, platform] = await ethers.getSigners();
    const { rules, curve } = await deployFixture();
    const USDT = await ethers.getContractFactory("MockUSDT");
    const stable = await USDT.deploy();
    const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
    const adapter = await Adapter.deploy();
    return { rules, curve, stable, adapter, issuer, platform };
  }

  function validProjectConfig(fixture, overrides = {}) {
    return {
      issuer: fixture.issuer.address,
      platformPayout: fixture.platform.address,
      stableToken: fixture.stable.target,
      curveTable: fixture.curve.target,
      graduationAdapter: fixture.adapter.target,
      altToken: ethers.ZeroAddress,
      tokenName: "Rules Boundary",
      tokenSymbol: "RULE",
      nodeCount: 100,
      nodePrice: units("300"),
      maxNodesPerAddress: 1,
      fOpen: WAD,
      nodeSaleDuration: 7 * 24 * 60 * 60,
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
      minSingleBuy: units("1"),
      feeFloorBps: 7_000,
      feeNodeBps: 1_500,
      feeIssuerBps: 750,
      feePlatformBps: 750,
      taxFloorBps: 7_000,
      taxNodeBps: 1_500,
      taxIssuerBps: 750,
      taxPlatformBps: 750,
      curveParamsHash: ethers.id("rules-flat"),
      ...overrides
    };
  }

  it("validates initial fee and tax splits at every policy boundary", async function () {
    const { rules } = await deployFixture();
    await expect(rules.validateInitialFeeSplits(
      5_000, 4_500, 250, 250,
      5_000, 5_000, 0, 0
    )).to.not.be.reverted;

    const invalid = [
      [4_999, 4_501, 250, 250, 5_000, 5_000, 0, 0],
      [5_000, 4_499, 251, 251, 5_000, 5_000, 0, 0],
      [5_000, 2_499, 1_251, 1_250, 5_000, 5_000, 0, 0],
      [10_000, 0, 0, 0, 5_000, 5_000, 0, 0],
      [5_000, 4_500, 250, 250, 4_999, 5_001, 0, 0],
      [5_000, 4_500, 250, 250, 5_000, 2_499, 1_251, 1_250],
      [5_000, 4_500, 250, 250, 5_000, 4_999, 0, 0]
    ];
    for (const args of invalid) {
      await expect(rules.validateInitialFeeSplits(...args))
        .to.be.revertedWithCustomError(rules, "InvalidConfig");
    }
  });

  it("normalizes all valid LP splits and rejects the forbidden tail", async function () {
    const { rules } = await deployFixture();
    let seed = 0x5eedn;
    for (let i = 0; i < 64; i++) {
      seed = (seed * 1_103_515_245n + 12_345n) % (1n << 31n);
      const issuer = Number(seed % 1_251n);
      seed = (seed * 1_103_515_245n + 12_345n) % (1n << 31n);
      const platform = Number(seed % BigInt(2_501 - issuer));
      const nonFloor = 5_000;
      const node = nonFloor - issuer - platform;
      const normalizedCreator = BigInt(issuer) * 10_000n / BigInt(nonFloor);
      const normalizedNode = BigInt(node) * 10_000n / BigInt(nonFloor);
      const normalizedPlatform = 10_000n - normalizedNode - normalizedCreator;

      if (normalizedCreator + normalizedPlatform >= 1_000n) {
        expect(await rules.deriveLpFeeSplit(node, issuer, platform)).to.deep.equal([
          normalizedNode,
          normalizedCreator,
          normalizedPlatform
        ]);
      } else {
        await expect(rules.deriveLpFeeSplit(node, issuer, platform))
          .to.be.revertedWithCustomError(rules, "InvalidProposal");
      }
    }
    await expect(rules.deriveLpFeeSplit(0, 0, 0))
      .to.be.revertedWithCustomError(rules, "InvalidProposal");
  });

  it("reports each core invariant independently and honors terminal-state skipping", async function () {
    const { rules, curve } = await deployFixture();
    const curveAddress = await curve.getAddress();
    const supply = units("100");

    await expect(rules.checkCoreInvariant(
      true, supply, supply - 1n, 0, 0, 0, 0, 0, 0, curveAddress
    ))
      .to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(5);
    await expect(rules.checkCoreInvariant(
      true, supply, supply, 0, 0, 0, 0, 0, 0, curveAddress
    ))
      .to.not.be.reverted;

    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("99"), 0, WAD, supply, curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(2);

    // 不变式 2 的旧盈余上界已删除（形状与量纲皆错），改由不变式 4 `floorPool <= reserveCash` 承担天花板。
    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("500"), 0, WAD, units("500"), curveAddress
    )).to.not.be.reverted;

    // 不变式 4：尘埃容差 = 每整枚代币 1 wei，supply=100 枚故容差 100 wei
    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("100") + 100n, 0, WAD, units("100"), curveAddress
    )).to.not.be.reverted;
    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("100") + 101n, 0, WAD, units("100"), curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(4);

    // 隔离不变式 3：F 低于曲线价，使 liability(=100) > F*S(=50)，同时保持不变式 2/4 成立
    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("50"), 0, WAD / 2n, units("60"), curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(3);

    // 隔离不变式 7：71 枚质押币释放的 71 U 记为应收，故记账地板池 = 29 现金 + 71 应收 = 100，
    // 恰好覆盖全部 100 枚，不变式 2/3/4 均成立，只剩 71% 质押率越过 70% 上限。
    await expect(rules.checkCoreInvariant(
      false, supply, units("29"), 0, units("71"), units("29"), units("71"), WAD, units("29"), curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(7);
  });

  it("leaves inverse output unrestricted by a supply-percentage cap", async function () {
    const { curve } = await deployFixture();
    const supply = units("100");
    const cash = units("250");
    const tokenOut = await curve.tokensForCash(supply, cash, WAD);
    expect(tokenOut).to.equal(units("250"));
    expect(tokenOut).to.be.gt(supply);
    expect(await curve.buyCost(supply, tokenOut, WAD)).to.equal(cash);
  });

  it("requires an exact 30000-stable node raise and explicit per-address node cap", async function () {
    const fixture = await deployProjectConfigFixture();
    const validate = async (overrides = {}) => {
      const { project } = await deploySeedXProject();
      return project.initialize(validProjectConfig(fixture, overrides));
    };

    await expect(validate()).to.not.be.reverted;
    await expect(validate({ nodeCount: 150, nodePrice: units("200"), maxNodesPerAddress: 150 }))
      .to.not.be.reverted;
    await expect(validate({ nodeCount: 200, nodePrice: units("150"), maxNodesPerAddress: 200 }))
      .to.not.be.reverted;

    await expect(validate({ nodePrice: units("299") }))
      .to.be.revertedWithCustomError(fixture.rules, "InvalidConfig");
    await expect(validate({ nodeCount: 128, nodePrice: units("234") }))
      .to.be.revertedWithCustomError(fixture.rules, "InvalidConfig");
    await expect(validate({ maxNodesPerAddress: 0 }))
      .to.be.revertedWithCustomError(fixture.rules, "InvalidConfig");
    await expect(validate({ maxNodesPerAddress: 101 }))
      .to.be.revertedWithCustomError(fixture.rules, "InvalidConfig");
  });

  it("enforces governance hard caps, granularity, lifecycle, and adjustment limits", async function () {
    const { rules } = await deployFixture();
    const current = [
      false,
      20_000,
      20_000,
      100_000,
      7_000,
      750,
      750,
      7_000,
      750,
      750,
      2_500,
      2_500,
      200
    ];
    const validate = (paramId, newValue, overrides = {}) => rules.validateGovernanceParam(
      paramId,
      newValue,
      overrides.graduated ?? current[0],
      overrides.buyFeeRate ?? current[1],
      overrides.sellFeeRate ?? current[2],
      overrides.profitTaxRate ?? current[3],
      overrides.feeFloorBps ?? current[4],
      overrides.feeIssuerBps ?? current[5],
      overrides.feePlatformBps ?? current[6],
      overrides.taxFloorBps ?? current[7],
      overrides.taxIssuerBps ?? current[8],
      overrides.taxPlatformBps ?? current[9],
      overrides.lpFeeCreatorBps ?? current[10],
      overrides.lpFeePlatformBps ?? current[11],
      overrides.ratchetThresholdBps ?? current[12]
    );

    const valid = [
      [1, 24_000], [2, 16_000], [3, 120_000],
      [4, 8_000], [5, 900], [6, 900],
      [7, 8_000], [8, 900], [9, 900],
      [12, 240]
    ];
    for (const [paramId, value] of valid) await expect(validate(paramId, value)).to.not.be.reverted;
    await expect(validate(10, 3_000, { graduated: true })).to.not.be.reverted;
    await expect(validate(11, 3_000, { graduated: true })).to.not.be.reverted;

    const invalidProposal = [
      [0, 1], [12, 1],
      [1, 99], [1, 50_001], [1, 10_001],
      [2, 99], [2, 50_001], [2, 10_001],
      [3, 300_001], [3, 100_001],
      [4, 4_999], [4, 10_001],
      [5, 2_501], [6, 2_501],
      [7, 10_001], [8, 2_501], [9, 2_501],
      [10, 2_600], [11, 2_600]
    ];
    for (const [paramId, value] of invalidProposal) {
      await expect(validate(paramId, value)).to.be.revertedWithCustomError(rules, "InvalidProposal");
    }
    await expect(validate(1, 24_100)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(5, 901)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(10, 3_100, { graduated: true }))
      .to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");

    await expect(validate(4, 8_600, { feeIssuerBps: 750, feePlatformBps: 750 }))
      .to.be.revertedWithCustomError(rules, "InvalidProposal");
    await expect(validate(5, 0, { feeFloorBps: 5_000, feeIssuerBps: 1, feePlatformBps: 0 }))
      .to.be.revertedWithCustomError(rules, "InvalidProposal");
    await expect(validate(7, 7_000, { taxIssuerBps: 1_250, taxPlatformBps: 1_250 }))
      .to.not.be.reverted;
    await expect(validate(8, 2_500, { taxFloorBps: 7_501, taxPlatformBps: 0 }))
      .to.be.revertedWithCustomError(rules, "InvalidProposal");
    await expect(validate(10, 0, { graduated: true, lpFeeCreatorBps: 1, lpFeePlatformBps: 0 }))
      .to.be.revertedWithCustomError(rules, "InvalidProposal");
  });
});
