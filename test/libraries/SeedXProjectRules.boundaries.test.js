const { expect } = require("chai");
const { ethers } = require("hardhat");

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

    await expect(rules.checkCoreInvariant(true, supply, supply - 1n, 0, 0, 0, 0, 0, curveAddress))
      .to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(5);
    await expect(rules.checkCoreInvariant(true, supply, supply, 0, 0, 0, 0, 0, curveAddress))
      .to.not.be.reverted;

    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("99"), WAD, supply, curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(2);

    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("220"), WAD, supply, curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(2);

    await expect(rules.checkCoreInvariant(
      false, supply, supply, 0, 0, units("100"), WAD, units("99"), curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(3);

    await expect(rules.checkCoreInvariant(
      false,
      supply,
      units("29"),
      0,
      units("71"),
      units("29"),
      WAD,
      units("29"),
      curveAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(7);
  });

  it("bounds inverse curve searches before an oversized trade", async function () {
    const { rules, curve } = await deployFixture();
    const curveAddress = await curve.getAddress();
    await expect(rules.boundedTokensForCash(curveAddress, 99, 1, WAD, 100))
      .to.be.revertedWithCustomError(rules, "SingleTradeLimit");

    const supply = units("100");
    for (const bps of [100n, 500n, 9_999n]) {
      const maxOut = supply * bps / 10_000n;
      const maxCost = await curve.buyCost(supply, maxOut, WAD);
      expect(await rules.boundedTokensForCash(curveAddress, supply, maxCost, WAD, bps)).to.equal(maxOut);
      await expect(rules.boundedTokensForCash(curveAddress, supply, maxCost + 1n, WAD, bps))
        .to.be.revertedWithCustomError(rules, "SingleTradeLimit");
    }

    const disabledLimitCash = units("250");
    expect(
      await rules.boundedTokensForCash(curveAddress, supply, disabledLimitCash, WAD, 10_000)
    ).to.equal(units("250"));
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
      2_500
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
      overrides.lpFeePlatformBps ?? current[11]
    );

    const valid = [
      [1, 24_000], [2, 16_000], [3, 120_000],
      [4, 8_000], [5, 900], [6, 900],
      [7, 8_000], [8, 900], [9, 900]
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
