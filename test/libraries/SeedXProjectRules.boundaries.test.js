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
      graduationTurnoverThresholdBps: 1_000,
      altTokenPerNode: 0,
      buyFeeRate: 20_000,
      sellFeeRate: 20_000,
      profitTaxRate: 100_000,
      minSingleBuy: units("1"),
      feeFloorBps: 6_000,
      feeNodeBps: 2_000,
      feeIssuerBps: 1_000,
      feePlatformBps: 1_000,
      taxFloorBps: 6_000,
      taxNodeBps: 2_000,
      taxIssuerBps: 1_000,
      taxPlatformBps: 1_000,
      curveParamsHash: ethers.id("rules-flat"),
      ...overrides
    };
  }

  it("requires exact four-way sums and a fee split that can derive a valid LP split", async function () {
    const { rules } = await deployFixture();
    await expect(rules.validateInitialFeeSplits(
      6_000, 2_000, 1_000, 1_000,
      6_000, 2_000, 1_000, 1_000
    )).to.not.be.reverted;
    await expect(rules.validateInitialFeeSplits(
      6_000, 3_000, 0, 1_000,
      6_000, 0, 3_000, 1_000
    )).to.not.be.reverted;
    await expect(rules.validateInitialFeeSplits(
      5_500, 2_500, 1_500, 500,
      4_000, 3_000, 2_000, 1_000
    )).to.not.be.reverted;

    const invalid = [
      [6_000, 1_999, 1_000, 1_000, 6_000, 2_000, 1_000, 1_000],
      [6_000, 2_001, 1_000, 1_000, 6_000, 2_000, 1_000, 1_000],
      [6_000, 2_000, 1_000, 1_000, 6_000, 1_999, 1_000, 1_000],
      [6_000, 2_000, 1_000, 1_000, 6_000, 2_001, 1_000, 1_000],
      // Fee non-floor value cannot be 100% node because graduation requires creator+platform >= 10%.
      [6_000, 4_000, 0, 0, 6_000, 2_000, 1_000, 1_000]
    ];
    for (const args of invalid) {
      await expect(rules.validateInitialFeeSplits(...args))
        .to.be.revertedWithCustomError(rules, "InvalidConfig");
    }
  });

  it("normalizes every valid fixed-platform LP split", async function () {
    const { rules } = await deployFixture();
    let seed = 0x5eedn;
    for (let i = 0; i < 64; i++) {
      seed = (seed * 1_103_515_245n + 12_345n) % (1n << 31n);
      const issuer = Number(seed % 3_001n);
      const platform = 1_000;
      const nonFloor = 4_000;
      const node = 3_000 - issuer;
      const normalizedCreator = BigInt(issuer) * 10_000n / BigInt(nonFloor);
      const normalizedNode = BigInt(node) * 10_000n / BigInt(nonFloor);
      const normalizedPlatform = 10_000n - normalizedNode - normalizedCreator;

      expect(await rules.deriveLpFeeSplit(node, issuer, platform)).to.deep.equal([
        normalizedNode,
        normalizedCreator,
        normalizedPlatform
      ]);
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

    // 不变式 4 是严格边界：相等通过，多 1 stable wei 即失败。
    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("100"), 0, WAD, units("100"), curveAddress
    )).to.not.be.reverted;
    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("100") + 1n, 0, WAD, units("100"), curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(4);

    // The boundary stays one wei at very large supply; no `tokenSupply / WAD` allowance remains.
    const hugeSupply = units("1000000000000");
    await expect(rules.checkCoreInvariant(
      false, hugeSupply, hugeSupply, 0, 0, 1, 0, 0, 0, curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(4);

    // 隔离不变式 3：F 低于曲线价，使 liability(=100) > F*S(=50)，同时保持不变式 2/4 成立
    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("50"), 0, WAD / 2n, units("60"), curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(3);

    // 卖出会降低总供应量，使质押率被动超过 70%。这不是新增质押，不应阻断交易。
    // 29 现金 + 71 应收仍恰好覆盖 100 的地板和曲线负债，因此核心偿付不变式应当通过。
    await expect(rules.checkCoreInvariant(
      false, supply, units("29"), 0, units("71"), units("29"), units("71"), WAD, units("29"), curveAddress
    )).to.not.be.reverted;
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
    await expect(validate({ graduationTurnoverThresholdBps: 0 }))
      .to.be.revertedWithCustomError(fixture.rules, "InvalidConfig");
    await expect(validate({ graduationTurnoverThresholdBps: 10_001 }))
      .to.be.revertedWithCustomError(fixture.rules, "InvalidConfig");
    await expect(validate({ graduationMinTradingDuration: 180 * 24 * 60 * 60 + 1 }))
      .to.be.revertedWithCustomError(fixture.rules, "InvalidConfig");

    const FiveDecimal = await ethers.getContractFactory("MockFiveDecimalToken");
    const fiveDecimal = await FiveDecimal.deploy();
    await expect(validate({ stableToken: await fiveDecimal.getAddress() }))
      .to.be.revertedWithCustomError(fixture.rules, "InvalidConfig");
  });

  it("enforces governance hard caps, granularity, lifecycle, and adjustment limits", async function () {
    const { rules } = await deployFixture();
    const current = {
      graduated: false,
      feeFloorBps: 6_000,
      feeIssuerBps: 1_000,
      feePlatformBps: 1_000,
      taxFloorBps: 6_000,
      taxIssuerBps: 1_000,
      taxPlatformBps: 1_000,
      lpFeeCreatorBps: 2_500,
      lpFeePlatformBps: 2_500,
      ratchetThresholdBps: 200,
      graduationMinTradingDuration: 180 * 24 * 60 * 60
    };
    const validate = (paramId, newValue, overrides = {}) => rules.validateGovernanceParam(
      paramId,
      newValue,
      overrides.graduated ?? current.graduated,
      overrides.feeFloorBps ?? current.feeFloorBps,
      overrides.feeIssuerBps ?? current.feeIssuerBps,
      overrides.feePlatformBps ?? current.feePlatformBps,
      overrides.taxFloorBps ?? current.taxFloorBps,
      overrides.taxIssuerBps ?? current.taxIssuerBps,
      overrides.taxPlatformBps ?? current.taxPlatformBps,
      overrides.lpFeeCreatorBps ?? current.lpFeeCreatorBps,
      overrides.lpFeePlatformBps ?? current.lpFeePlatformBps,
      overrides.ratchetThresholdBps ?? current.ratchetThresholdBps,
      overrides.graduationMinTradingDuration ?? current.graduationMinTradingDuration
    );

    const valid = [
      [4, 5_600], [4, 6_400], [5, 800], [5, 1_200], [6, 800], [6, 1_200],
      [7, 5_600], [7, 6_400], [8, 800], [8, 1_200], [9, 800], [9, 1_200],
      [12, 240], [13, 29 * 24 * 60 * 60], [13, 1]
    ];
    for (const [paramId, value] of valid) await expect(validate(paramId, value)).to.not.be.reverted;
    await expect(validate(10, 3_000, { graduated: true })).to.not.be.reverted;
    await expect(validate(11, 3_000, { graduated: true })).to.not.be.reverted;

    const invalidProposal = [
      [0, 1], [1, 20_000], [2, 20_000], [3, 100_000], [15, 1],
      [4, 10_001], [5, 10_001], [6, 10_001],
      [7, 10_001], [8, 10_001], [9, 10_001], [12, 99], [12, 2_001],
      [10, 2_600], [11, 2_600], [13, 0], [13, 180 * 24 * 60 * 60],
      [13, 180 * 24 * 60 * 60 + 1], [14, 1_000]
    ];
    for (const [paramId, value] of invalidProposal) {
      await expect(validate(paramId, value)).to.be.revertedWithCustomError(rules, "InvalidProposal");
    }
    // The named floor moves by less than 20%, but its node remainder would move by more than 20%.
    await expect(validate(4, 5_599)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(7, 6_401)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(5, 1_201)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(5, 799)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(6, 1_201)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(8, 1_201)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(9, 799)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(12, 241)).to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(13, 29 * 24 * 60 * 60, { graduated: true }))
      .to.be.revertedWithCustomError(rules, "InvalidProposal");
    await expect(validate(10, 3_100, { graduated: true }))
      .to.be.revertedWithCustomError(rules, "AdjustmentTooLarge");
    await expect(validate(10, 0, { graduated: true, lpFeeCreatorBps: 1, lpFeePlatformBps: 0 }))
      .to.be.revertedWithCustomError(rules, "InvalidProposal");
  });
});
