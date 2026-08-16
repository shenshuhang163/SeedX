const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");
const { standardProductionCurve } = require("../../scripts/lib/curve");

const DAY = 24 * 60 * 60;
const STANDARD_TIER = ethers.id("boundary-standard-tier");

function units(value) {
  return ethers.parseUnits(value, 18);
}

function symbolKey(symbol) {
  return ethers.keccak256(ethers.toUtf8Bytes(symbol));
}

function standardCurvePoints() {
  return {
    supplies: [
      units("0"),
      units("30000000"),
      units("40000000"),
      units("100000000"),
      units("300000000")
    ],
    prices: [units("0.001"), units("0.001"), units("0.002"), units("0.01"), units("0.01")]
  };
}

async function createRegisteredProductionCurve(fixture, paramsHash) {
  const curvePoints = standardProductionCurve(units("1"), units("1"));
  const receipt = await (
    await fixture.registry.createProductionCurve(paramsHash, fixture.platformAdmin.address)
  ).wait();
  const event = receipt.logs
    .map((log) => fixture.registry.interface.parseLog(log))
    .find((parsed) => parsed.name === "ProductionCurveCreated");
  const curve = await ethers.getContractAt("ChunkedCurveTable", event.args.table);
  for (let start = 0; start < curvePoints.supplies.length; start += 64) {
    await curve.connect(fixture.platformAdmin).appendPoints(
      curvePoints.supplies.slice(start, start + 64),
      curvePoints.prices.slice(start, start + 64)
    );
  }
  await curve.connect(fixture.platformAdmin).finalize();
  await fixture.registry.registerProductionCurve(event.args.table);
  return curve;
}

async function deployConstructorFixture() {
  const [platformPayout, platformAdmin, creationFeeAdmin, issuer, other] = await ethers.getSigners();
  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();
  const { project: projectImplementation } = await deploySeedXProject();
  const Registry = await ethers.getContractFactory("CurveTableRegistry");
  const registry = await Registry.deploy();
  const Permit2 = await ethers.getContractFactory("MockPermit2");
  const permit2 = await Permit2.deploy();
  const PoolManager = await ethers.getContractFactory("MockInfinityCLPoolManager");
  const poolManager = await PoolManager.deploy();
  const PositionManager = await ethers.getContractFactory("MockInfinityCLPositionManager");
  const positionManager = await PositionManager.deploy(
    await poolManager.getAddress(),
    await permit2.getAddress()
  );

  return {
    usdt,
    projectImplementation,
    registry,
    permit2,
    poolManager,
    positionManager,
    platformPayout,
    platformAdmin,
    creationFeeAdmin,
    issuer,
    other
  };
}

function validTierConfig(fixture, overrides = {}) {
  return {
    curveTable: fixture.curveAddress,
    graduationAdapter: fixture.adapterAddress,
    fOpen: units("0.001"),
    minNodeCount: 100,
    defaultNodeCount: 150,
    maxNodeCount: 200,
    minNodePrice: units("100"),
    defaultNodePrice: units("125"),
    maxNodePrice: units("150"),
    maxNodePurchaseBps: 200,
    maxSingleTradeBps: 100,
    nodeSaleDuration: 7 * DAY,
    nodeVestingCliffDuration: 30 * DAY,
    nodeVestingTotalDuration: 365 * DAY,
    governanceVotingPeriod: 7 * DAY,
    governanceTimelock: DAY,
    graduationMinTradingDuration: 180 * DAY,
    graduationNotice: 7 * DAY,
    graduationVolumeWindow: 30 * DAY,
    curveParamsHash: fixture.curveParamsHash,
    curvePointsHash: fixture.curvePointsHash,
    enabled: true,
    ...overrides
  };
}

function disabledTierConfig() {
  return {
    curveTable: ethers.ZeroAddress,
    graduationAdapter: ethers.ZeroAddress,
    fOpen: 0,
    minNodeCount: 0,
    defaultNodeCount: 0,
    maxNodeCount: 0,
    minNodePrice: 0,
    defaultNodePrice: 0,
    maxNodePrice: 0,
    maxNodePurchaseBps: 0,
    maxSingleTradeBps: 0,
    nodeSaleDuration: 0,
    nodeVestingCliffDuration: 0,
    nodeVestingTotalDuration: 0,
    governanceVotingPeriod: 0,
    governanceTimelock: 0,
    graduationMinTradingDuration: 0,
    graduationNotice: 0,
    graduationVolumeWindow: 0,
    curveParamsHash: ethers.ZeroHash,
    curvePointsHash: ethers.ZeroHash,
    enabled: false
  };
}

function tierArguments(scaleTier, config) {
  return [
    scaleTier,
    config.curveTable,
    config.graduationAdapter,
    config.fOpen,
    config.minNodeCount,
    config.defaultNodeCount,
    config.maxNodeCount,
    config.minNodePrice,
    config.defaultNodePrice,
    config.maxNodePrice,
    config.maxNodePurchaseBps,
    config.maxSingleTradeBps,
    config.nodeSaleDuration,
    config.nodeVestingCliffDuration,
    config.nodeVestingTotalDuration,
    config.governanceVotingPeriod,
    config.governanceTimelock,
    config.graduationMinTradingDuration,
    config.graduationNotice,
    config.graduationVolumeWindow,
    config.curveParamsHash,
    config.curvePointsHash,
    config.enabled
  ];
}

function setScaleTier(fixture, scaleTier, overrides = {}) {
  const config = validTierConfig(fixture, overrides);
  return fixture.platform.connect(fixture.platformAdmin).setScaleTier(...tierArguments(scaleTier, config));
}

async function deployPlatformCore({ creationFee, fundIssuer }) {
  const constructorFixture = await deployConstructorFixture();
  const { usdt, projectImplementation, registry } = constructorFixture;

  const curveParamsHash = ethers.id("boundary-standard-curve");
  const points = standardCurvePoints();
  await registry.register(curveParamsHash, points.supplies, points.prices, false);
  const curveAddress = await registry.tableByParamsHash(curveParamsHash);
  const curve = await ethers.getContractAt("CurveTable", curveAddress);
  const curvePointsHash = await curve.pointsHash();

  const Platform = await ethers.getContractFactory("SeedXPlatform");
  const platform = await Platform.deploy(
    await usdt.getAddress(),
    constructorFixture.platformPayout.address,
    constructorFixture.platformAdmin.address,
    constructorFixture.creationFeeAdmin.address,
    await projectImplementation.getAddress(),
    creationFee,
    await registry.getAddress(),
    await constructorFixture.positionManager.getAddress(),
    await constructorFixture.poolManager.getAddress(),
    await constructorFixture.permit2.getAddress(),
    2500,
    50,
    0,
    ethers.ZeroHash
  );
  const adapterAddress = await platform.trustedGraduationAdapter();
  const adapter = await ethers.getContractAt("PancakeInfinityCLGraduationAdapter", adapterAddress);

  const fixture = {
    ...constructorFixture,
    platform,
    curve,
    curveAddress,
    adapter,
    adapterAddress,
    curveParamsHash,
    curvePointsHash,
    scaleTier: STANDARD_TIER
  };
  await setScaleTier(fixture, STANDARD_TIER);

  if (fundIssuer) {
    await usdt.mint(constructorFixture.issuer.address, units("1000"));
    await usdt.connect(constructorFixture.issuer).approve(await platform.getAddress(), ethers.MaxUint256);
  }
  return fixture;
}

function deployFundedPlatformFixture() {
  return deployPlatformCore({ creationFee: units("100"), fundIssuer: true });
}

function deployZeroFeePlatformFixture() {
  return deployPlatformCore({ creationFee: 0, fundIssuer: false });
}

function projectParams(overrides = {}) {
  return {
    tokenName: "Boundary Project",
    tokenSymbol: "BOUND",
    scaleTier: STANDARD_TIER,
    nodeCount: 0,
    nodePrice: 0,
    altToken: ethers.ZeroAddress,
    altTokenPerNode: 0,
    buyFeeRate: 20_000,
    sellFeeRate: 20_000,
    profitTaxRate: 100_000,
    minSingleBuy: units("1"),
    maxSingleBuy: units("100000"),
    feeFloorBps: 7000,
    feeNodeBps: 1500,
    feeIssuerBps: 750,
    feePlatformBps: 750,
    taxFloorBps: 7000,
    taxNodeBps: 1500,
    taxIssuerBps: 750,
    taxPlatformBps: 750,
    maxCreationFee: units("100"),
    expectedTierVersion: 1,
    deadline: ethers.MaxUint256,
    ...overrides
  };
}

async function expectCreateFailureWithoutSideEffects(fixture, overrides, errorName, label) {
  const { platform, usdt, issuer, platformPayout } = fixture;
  const params = projectParams(overrides);
  const key = symbolKey(params.tokenSymbol);
  const platformAddress = await platform.getAddress();
  const before = {
    count: await platform.projectCount(),
    project: await platform.projectBySymbol(key),
    issuerBalance: await usdt.balanceOf(issuer.address),
    payoutBalance: await usdt.balanceOf(platformPayout.address),
    platformBalance: await usdt.balanceOf(platformAddress)
  };
  expect(before.project, `${label}: symbol must start unused`).to.equal(ethers.ZeroAddress);

  const pending = platform.connect(issuer).createProject(params);
  if (errorName) {
    await expect(pending, label).to.be.revertedWithCustomError(platform, errorName);
  } else {
    await expect(pending, label).to.be.reverted;
  }

  expect(await platform.projectCount(), `${label}: project count`).to.equal(before.count);
  expect(await platform.projectBySymbol(key), `${label}: symbol registration`).to.equal(before.project);
  expect(await usdt.balanceOf(issuer.address), `${label}: issuer balance`).to.equal(before.issuerBalance);
  expect(await usdt.balanceOf(platformPayout.address), `${label}: payout balance`).to.equal(before.payoutBalance);
  expect(await usdt.balanceOf(platformAddress), `${label}: platform balance`).to.equal(before.platformBalance);
}

async function expectTierFailureWithoutVersionChange(fixture, label, overrides, scaleTier) {
  const tier = scaleTier ?? ethers.id(`invalid-${label}`);
  const beforeVersion = await fixture.platform.scaleTierVersion(tier);
  await expect(setScaleTier(fixture, tier, overrides), label)
    .to.be.revertedWithCustomError(fixture.platform, "InvalidConfig");
  expect(await fixture.platform.scaleTierVersion(tier), `${label}: version`).to.equal(beforeVersion);
}

async function createAndLoadProject(fixture, overrides) {
  const params = projectParams(overrides);
  const tx = await fixture.platform.connect(fixture.issuer).createProject(params);
  const receipt = await tx.wait();
  const projectAddress = await fixture.platform.projectBySymbol(symbolKey(params.tokenSymbol));
  return {
    tx,
    receipt,
    projectAddress,
    project: await ethers.getContractAt("SeedXProject", projectAddress)
  };
}

describe("SeedXPlatform boundary coverage", function () {
  describe("constructor", function () {
    it("rejects every zero constructor address independently", async function () {
      const fixture = await loadFixture(deployConstructorFixture);
      const Platform = await ethers.getContractFactory("SeedXPlatform");
      const validArguments = [
        await fixture.usdt.getAddress(),
        fixture.platformPayout.address,
        fixture.platformAdmin.address,
        fixture.creationFeeAdmin.address,
        await fixture.projectImplementation.getAddress(),
        units("100"),
        await fixture.registry.getAddress(),
        await fixture.positionManager.getAddress(),
        await fixture.poolManager.getAddress(),
        await fixture.permit2.getAddress(),
        2500,
        50,
        0,
        ethers.ZeroHash
      ];
      const addressArguments = [
        "stable token",
        "platform payout",
        "platform admin",
        "creation fee admin",
        "project implementation",
        "curve registry",
        "position manager",
        "pool manager",
        "permit2"
      ];
      const addressIndexes = [0, 1, 2, 3, 4, 6, 7, 8, 9];

      for (let index = 0; index < addressArguments.length; index++) {
        const args = [...validArguments];
        args[addressIndexes[index]] = ethers.ZeroAddress;
        await expect(Platform.deploy(...args), addressArguments[index])
          .to.be.revertedWithCustomError(Platform, "ZeroAddress");
      }
    });

    it("rejects stable tokens above the supported 18-decimal bound", async function () {
      const fixture = await loadFixture(deployConstructorFixture);
      const Stable = await ethers.getContractFactory("MockNineteenDecimalToken");
      const stable = await Stable.deploy();
      const Platform = await ethers.getContractFactory("SeedXPlatform");

      await expect(Platform.deploy(
        await stable.getAddress(),
        fixture.platformPayout.address,
        fixture.platformAdmin.address,
        fixture.creationFeeAdmin.address,
        await fixture.projectImplementation.getAddress(),
        0,
        await fixture.registry.getAddress(),
        await fixture.positionManager.getAddress(),
        await fixture.poolManager.getAddress(),
        await fixture.permit2.getAddress(),
        3000,
        60,
        0,
        ethers.ZeroHash
      )).to.be.revertedWithCustomError(Platform, "InvalidConfig");
    });

    it("rejects EOA contract dependencies and accepts an eight-decimal stable token", async function () {
      const fixture = await loadFixture(deployConstructorFixture);
      const Platform = await ethers.getContractFactory("SeedXPlatform");
      const baseArguments = [
        await fixture.usdt.getAddress(),
        fixture.platformPayout.address,
        fixture.platformAdmin.address,
        fixture.creationFeeAdmin.address,
        await fixture.projectImplementation.getAddress(),
        units("100"),
        await fixture.registry.getAddress(),
        await fixture.positionManager.getAddress(),
        await fixture.poolManager.getAddress(),
        await fixture.permit2.getAddress(),
        2500,
        50,
        0,
        ethers.ZeroHash
      ];
      const eoaCases = [
        ["stable token EOA", 0, fixture.other.address],
        ["project implementation EOA", 4, fixture.other.address],
        ["curve registry EOA", 6, fixture.other.address],
        ["position manager EOA", 7, fixture.other.address],
        ["pool manager EOA", 8, fixture.other.address],
        ["permit2 EOA", 9, fixture.other.address]
      ];

      for (const [label, index, address] of eoaCases) {
        const args = [...baseArguments];
        args[index] = address;
        await expect(Platform.deploy(...args), label)
          .to.be.revertedWithCustomError(Platform, "InvalidConfig");
      }

      const EightDecimal = await ethers.getContractFactory("MockEightDecimalToken");
      const eightDecimal = await EightDecimal.deploy();
      const args = [...baseArguments];
      args[0] = await eightDecimal.getAddress();
      args[5] = 100n * 10n ** 8n;
      const eightDecimalPlatform = await Platform.deploy(...args);
      expect(await eightDecimalPlatform.stableDecimals()).to.equal(8n);
      expect(await eightDecimalPlatform.stableUnit()).to.equal(10n ** 8n);

      const invalidVenueArgs = [...baseArguments];
      invalidVenueArgs[12] = 2;
      await expect(Platform.deploy(...invalidVenueArgs), "unsupported graduation venue")
        .to.be.revertedWithCustomError(Platform, "InvalidConfig");
    });
  });

  describe("setScaleTier", function () {
    it("rejects a zero tier id without changing version state", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      await expectTierFailureWithoutVersionChange(fixture, "zero tier id", {}, ethers.ZeroHash);
    });

    it("versions disabled tiers while allowing zeroed disabled configuration", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const disabledTier = ethers.id("disabled-boundary-tier");
      const disabled = disabledTierConfig();

      await expect(setScaleTier(fixture, disabledTier, disabled))
        .to.emit(fixture.platform, "ScaleTierVersionUpdated")
        .withArgs(disabledTier, 1n);
      await expect(setScaleTier(fixture, disabledTier, disabled))
        .to.emit(fixture.platform, "ScaleTierVersionUpdated")
        .withArgs(disabledTier, 2n);

      expect(await fixture.platform.scaleTierVersion(disabledTier)).to.equal(2n);
      const stored = await fixture.platform.scaleTiers(disabledTier);
      expect(stored.enabled).to.equal(false);
      expect(stored.curveTable).to.equal(ethers.ZeroAddress);
      await expectCreateFailureWithoutSideEffects(
        fixture,
        { scaleTier: disabledTier, expectedTierVersion: 2, tokenSymbol: "DISABLED" },
        "ScaleTierNotEnabled",
        "disabled tier"
      );
    });

    it("rejects every invalid enabled-tier field and contract-address category", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const invalidCases = [
        ["zero curve table", { curveTable: ethers.ZeroAddress }],
        ["zero graduation adapter", { graduationAdapter: ethers.ZeroAddress }],
        ["zero fOpen", { fOpen: 0 }],
        ["zero min node count", { minNodeCount: 0 }],
        ["node count below lower bound", { minNodeCount: 99 }],
        ["zero default node count", { defaultNodeCount: 0 }],
        ["default node count below min", { defaultNodeCount: 99 }],
        ["zero max node count", { maxNodeCount: 0 }],
        ["default node count above max", { defaultNodeCount: 201 }],
        ["zero min node price", { minNodePrice: 0 }],
        ["node price below lower bound", { minNodePrice: units("100") - 1n }],
        ["zero default node price", { defaultNodePrice: 0 }],
        ["default node price below min", { defaultNodePrice: units("100") - 1n }],
        ["zero max node price", { maxNodePrice: 0 }],
        ["default node price above max", { defaultNodePrice: units("150") + 1n }],
        ["zero max node purchase bps", { maxNodePurchaseBps: 0 }],
        ["max node purchase rounds to zero nodes", { maxNodePurchaseBps: 99 }],
        ["max node purchase above bps upper bound", { maxNodePurchaseBps: 10_001 }],
        ["zero max single trade bps", { maxSingleTradeBps: 0 }],
        ["max single trade above bps upper bound", { maxSingleTradeBps: 10_001 }],
        ["zero node sale duration", { nodeSaleDuration: 0 }],
        ["zero node vesting cliff", { nodeVestingCliffDuration: 0 }],
        ["node vesting total equals cliff", {
          nodeVestingCliffDuration: 30 * DAY,
          nodeVestingTotalDuration: 30 * DAY
        }],
        ["node vesting total below cliff", {
          nodeVestingCliffDuration: 30 * DAY,
          nodeVestingTotalDuration: 30 * DAY - 1
        }],
        ["zero governance voting period", { governanceVotingPeriod: 0 }],
        ["zero governance timelock", { governanceTimelock: 0 }],
        ["zero graduation min trading duration", { graduationMinTradingDuration: 0 }],
        ["zero graduation notice", { graduationNotice: 0 }],
        ["zero graduation volume window", { graduationVolumeWindow: 0 }],
        ["zero curve params hash", { curveParamsHash: ethers.ZeroHash }],
        ["zero curve points hash", { curvePointsHash: ethers.ZeroHash }],
        ["curve table EOA", { curveTable: fixture.other.address }],
        ["graduation adapter EOA", { graduationAdapter: fixture.other.address }]
      ];

      for (const [label, overrides] of invalidCases) {
        await expectTierFailureWithoutVersionChange(fixture, label, overrides);
      }
    });

    it("accepts exact inclusive tier bounds", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const lowerTier = ethers.id("inclusive-lower-tier");
      const upperTier = ethers.id("inclusive-upper-tier");
      const lowerBounds = {
        defaultNodeCount: 100,
        maxNodeCount: 100,
        defaultNodePrice: units("100"),
        maxNodePrice: units("100"),
        maxNodePurchaseBps: 100,
        maxSingleTradeBps: 1,
        nodeSaleDuration: 1,
        nodeVestingCliffDuration: 1,
        nodeVestingTotalDuration: 2,
        governanceVotingPeriod: 1,
        governanceTimelock: 1,
        graduationMinTradingDuration: 1,
        graduationNotice: 1,
        graduationVolumeWindow: 1
      };
      const upperBounds = {
        defaultNodeCount: 200,
        defaultNodePrice: units("150"),
        maxNodePurchaseBps: 10_000,
        maxSingleTradeBps: 10_000
      };

      await setScaleTier(fixture, lowerTier, lowerBounds);
      await setScaleTier(fixture, upperTier, upperBounds);

      const lower = await fixture.platform.scaleTiers(lowerTier);
      expect(lower.minNodeCount).to.equal(100n);
      expect(lower.defaultNodeCount).to.equal(100n);
      expect(lower.maxNodeCount).to.equal(100n);
      expect(lower.minNodePrice).to.equal(units("100"));
      expect(lower.defaultNodePrice).to.equal(units("100"));
      expect(lower.maxNodePrice).to.equal(units("100"));
      expect(lower.maxNodePurchaseBps).to.equal(100n);
      expect(lower.maxSingleTradeBps).to.equal(1n);
      expect(lower.nodeSaleDuration).to.equal(1n);
      expect(lower.nodeVestingCliffDuration).to.equal(1n);
      expect(lower.nodeVestingTotalDuration).to.equal(2n);
      expect(lower.graduationVolumeWindow).to.equal(1n);

      const upper = await fixture.platform.scaleTiers(upperTier);
      expect(upper.defaultNodeCount).to.equal(upper.maxNodeCount);
      expect(upper.defaultNodePrice).to.equal(upper.maxNodePrice);
      expect(upper.maxNodePurchaseBps).to.equal(10_000n);
      expect(upper.maxSingleTradeBps).to.equal(10_000n);
      expect(await fixture.platform.scaleTierVersion(lowerTier)).to.equal(1n);
      expect(await fixture.platform.scaleTierVersion(upperTier)).to.equal(1n);
    });

    it("accepts a Registry-created finalized 513-point production curve", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const paramsHash = ethers.id("registered-production-tier");
      const curve = await createRegisteredProductionCurve(fixture, paramsHash);
      const pointsHash = await curve.pointsHash();
      const tier = ethers.id("production-tier");

      await expect(setScaleTier(fixture, tier, {
        curveTable: await curve.getAddress(),
        curveParamsHash: paramsHash,
        curvePointsHash: pointsHash,
        maxSingleTradeBps: 10_000
      })).to.emit(fixture.platform, "ScaleTierVersionUpdated").withArgs(tier, 1n);
      expect((await fixture.platform.scaleTiers(tier)).maxSingleTradeBps).to.equal(10_000n);
      expect(await fixture.platform.curveCodeHashByTier(tier)).to.equal(
        ethers.keccak256(await ethers.provider.getCode(await curve.getAddress()))
      );

      const created = await createAndLoadProject(fixture, {
        tokenName: "Production Sentinel",
        tokenSymbol: "PRODSENT",
        scaleTier: tier,
        expectedTierVersion: 1
      });
      expect(await created.project.curveTable()).to.equal(await curve.getAddress());
      expect((await created.project.tradeAndVestingConfig()).maxSingleTradeBps).to.equal(10_000n);
    });

    it("rejects direct, forged-getter, and proxy curves plus every non-fixed adapter", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const points = standardCurvePoints();
      const paramsHash = ethers.id("external-platform-curve");
      const Curve = await ethers.getContractFactory("CurveTable");
      const direct = await Curve.deploy(paramsHash, points.supplies, points.prices, false);
      const pointsHash = await direct.pointsHash();
      const Forged = await ethers.getContractFactory("MockCurveDependency");
      const forged = await Forged.deploy(paramsHash, pointsHash, units("0.001"));
      const Proxy = await ethers.getContractFactory("MockCurveProxy");
      const proxy = await Proxy.deploy(await forged.getAddress());

      for (const [label, curveTable] of [
        ["direct curve", await direct.getAddress()],
        ["forged getter curve", await forged.getAddress()],
        ["proxy curve", await proxy.getAddress()]
      ]) {
        await expectTierFailureWithoutVersionChange(fixture, label, {
          curveTable,
          curveParamsHash: paramsHash,
          curvePointsHash: pointsHash
        });
      }

      const MockAdapter = await ethers.getContractFactory("MockGraduationAdapter");
      const otherAdapter = await MockAdapter.deploy();
      await expectTierFailureWithoutVersionChange(fixture, "non-fixed adapter", {
        graduationAdapter: await otherAdapter.getAddress()
      });
    });

    it("rejects mutated Curve and Adapter runtimes before tier update or project creation", async function () {
      const curveFixture = await loadFixture(deployFundedPlatformFixture);
      await ethers.provider.send("hardhat_setCode", [curveFixture.curveAddress, "0x00"]);
      await ethers.provider.send("evm_mine", []);
      await expectTierFailureWithoutVersionChange(curveFixture, "mutated curve runtime", {});
      await expectCreateFailureWithoutSideEffects(
        curveFixture,
        { tokenSymbol: "BADCURVE" },
        "InvalidConfig",
        "mutated curve runtime"
      );

      const adapterFixture = await deployFundedPlatformFixture();
      await ethers.provider.send("hardhat_setCode", [adapterFixture.adapterAddress, "0x00"]);
      await ethers.provider.send("evm_mine", []);
      await expectTierFailureWithoutVersionChange(adapterFixture, "mutated adapter runtime", {});
      await expectCreateFailureWithoutSideEffects(
        adapterFixture,
        { tokenSymbol: "BADADAPTER" },
        "InvalidConfig",
        "mutated adapter runtime"
      );
    });

    it("clears the frozen Curve codehash when a tier is disabled", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      expect(await fixture.platform.curveCodeHashByTier(STANDARD_TIER)).to.not.equal(ethers.ZeroHash);
      await fixture.platform.connect(fixture.platformAdmin).setScaleTier(
        ...tierArguments(STANDARD_TIER, disabledTierConfig())
      );
      expect(await fixture.platform.curveCodeHashByTier(STANDARD_TIER)).to.equal(ethers.ZeroHash);
    });

    it("rejects mismatched curve commitments and opening price", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const invalidCases = [
        ["params hash mismatch", { curveParamsHash: ethers.id("wrong-params-hash") }],
        ["points hash mismatch", { curvePointsHash: ethers.id("wrong-points-hash") }],
        ["fOpen mismatch", { fOpen: units("0.002") }]
      ];

      for (const [label, overrides] of invalidCases) {
        await expectTierFailureWithoutVersionChange(fixture, label, overrides);
      }
    });

    it("rejects a production curve reporting fewer than 513 committed points", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const paramsHash = ethers.id("short-production-curve");
      const createReceipt = await (
        await fixture.registry.createProductionCurve(paramsHash, fixture.platformAdmin.address)
      ).wait();
      const createEvent = createReceipt.logs
        .map((log) => fixture.registry.interface.parseLog(log))
        .find((parsed) => parsed.name === "ProductionCurveCreated");
      const shortCurve = await ethers.getContractAt("ChunkedCurveTable", createEvent.args.table);
      const points = standardCurvePoints();
      await shortCurve.connect(fixture.platformAdmin).appendPoints(points.supplies, points.prices);
      const pointsHash = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
        ["uint256[]", "uint256[]"],
        [points.supplies, points.prices]
      ));

      // The real implementation cannot finalize below 513 points. Set only its
      // commitment/finalized storage to exercise Platform's independent guard.
      const shortCurveAddress = await shortCurve.getAddress();
      await ethers.provider.send("hardhat_setStorageAt", [shortCurveAddress, "0x0", pointsHash]);
      await ethers.provider.send("hardhat_setStorageAt", [
        shortCurveAddress,
        "0x1",
        ethers.zeroPadValue("0x01", 32)
      ]);
      await ethers.provider.send("evm_mine", []);

      expect(await shortCurve.productionTable()).to.equal(true);
      expect(await shortCurve.pointCount()).to.equal(5n);
      expect(await shortCurve.pointsHash()).to.equal(pointsHash);
      expect(await shortCurve.rawPriceAtSupply(0)).to.equal(units("0.001"));
      await expect(fixture.registry.registerProductionCurve(shortCurveAddress))
        .to.be.revertedWithCustomError(fixture.registry, "InvalidCurveTable");
      await expectTierFailureWithoutVersionChange(fixture, "short production point count", {
        curveTable: shortCurveAddress,
        curveParamsHash: paramsHash,
        curvePointsHash: pointsHash
      });
    });

    it("does not derive curve reference points from editable node configurations", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const paramsHash = ethers.id("reference-point-mismatch");
      await fixture.registry.register(
        paramsHash,
        [units("0"), units("30000000"), units("100000000"), units("300000000")],
        [units("0.001"), units("0.001"), units("0.009"), units("0.01")],
        false
      );
      const curve = await ethers.getContractAt(
        "CurveTable",
        await fixture.registry.tableByParamsHash(paramsHash)
      );
      const pointsHash = await curve.pointsHash();
      expect(await curve.rawPriceAtSupply(units("100000000"))).to.equal(units("0.009"));

      const tier = ethers.id("absolute-reference-tier");
      await expect(setScaleTier(fixture, tier, {
        curveTable: await curve.getAddress(),
        curveParamsHash: paramsHash,
        curvePointsHash: pointsHash
      })).to.emit(fixture.platform, "ScaleTierVersionUpdated").withArgs(tier, 1n);
    });
  });

  describe("createProject", function () {
    it("rejects symbol and empty-name boundaries without registration or payment", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const invalidCases = [
        ["empty symbol", { tokenSymbol: "" }, "InvalidSymbol"],
        ["symbol longer than ten bytes", { tokenSymbol: "ABCDEFGHIJK" }, "InvalidSymbol"],
        ["symbol starting with a digit", { tokenSymbol: "1ABC" }, "InvalidSymbol"],
        ["empty token name", { tokenName: "" }, "InvalidConfig"]
      ];

      for (const [label, overrides, errorName] of invalidCases) {
        await expectCreateFailureWithoutSideEffects(fixture, overrides, errorName, label);
      }
    });

    it("accepts one-byte and ten-byte symbols, numeric suffixes, and a 32-byte name", async function () {
      const fixture = await loadFixture(deployZeroFeePlatformFixture);
      const acceptedCases = [
        { tokenSymbol: "A", tokenName: "A" },
        { tokenSymbol: "A123456789", tokenName: "N".repeat(32) }
      ];

      for (const params of acceptedCases) {
        const { projectAddress, project } = await createAndLoadProject(fixture, params);
        expect(projectAddress).to.not.equal(ethers.ZeroAddress);
        expect(await project.symbol()).to.equal(params.tokenSymbol);
        expect(await project.name()).to.equal(params.tokenName);
      }
    });

    it("enforces exact buy, sell, profit-tax, and single-buy boundaries", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const invalidCases = [
        ["min single buy below 1 token", { minSingleBuy: units("1") - 1n }],
        ["max single buy below min", { minSingleBuy: units("1"), maxSingleBuy: units("1") - 1n }],
        ["buy fee below lower bound", { buyFeeRate: 99 }],
        ["buy fee above upper bound", { buyFeeRate: 50_100 }],
        ["buy fee off step", { buyFeeRate: 101 }],
        ["sell fee below lower bound", { sellFeeRate: 99 }],
        ["sell fee above upper bound", { sellFeeRate: 50_100 }],
        ["sell fee off step", { sellFeeRate: 101 }],
        ["profit tax above upper bound", { profitTaxRate: 300_100 }],
        ["profit tax off step", { profitTaxRate: 1 }]
      ];

      for (const [label, overrides] of invalidCases) {
        await expectCreateFailureWithoutSideEffects(fixture, overrides, "InvalidConfig", label);
      }

      const zeroFeeFixture = await loadFixture(deployZeroFeePlatformFixture);
      const acceptedCases = [
        {
          tokenSymbol: "RATELOW",
          buyFeeRate: 100,
          sellFeeRate: 100,
          profitTaxRate: 0,
          minSingleBuy: units("1"),
          maxSingleBuy: units("1")
        },
        {
          tokenSymbol: "RATEHIGH",
          buyFeeRate: 50_000,
          sellFeeRate: 50_000,
          profitTaxRate: 300_000
        }
      ];

      for (const params of acceptedCases) {
        const { project } = await createAndLoadProject(zeroFeeFixture, params);
        expect(await project.buyFeeRate()).to.equal(BigInt(params.buyFeeRate));
        expect(await project.sellFeeRate()).to.equal(BigInt(params.sellFeeRate));
        expect(await project.profitTaxRate()).to.equal(BigInt(params.profitTaxRate));
      }
      const lowProjectAddress = await zeroFeeFixture.platform.projectBySymbol(symbolKey("RATELOW"));
      const lowProject = await ethers.getContractAt("SeedXProject", lowProjectAddress);
      expect(await lowProject.minSingleBuy()).to.equal(units("1"));
      expect(await lowProject.maxSingleBuy()).to.equal(units("1"));
    });

    it("rejects both asymmetric alt-token configurations and the stable token itself", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const AltToken = await ethers.getContractFactory("MockUSDT");
      const altToken = await AltToken.deploy();
      const altTokenAddress = await altToken.getAddress();
      const invalidCases = [
        ["zero alt token with nonzero amount", { altToken: ethers.ZeroAddress, altTokenPerNode: units("1") }],
        ["nonzero alt token with zero amount", { altToken: altTokenAddress, altTokenPerNode: 0 }],
        [
          "stable token used as alt token",
          { altToken: await fixture.usdt.getAddress(), altTokenPerNode: units("1") }
        ]
      ];

      for (const [label, overrides] of invalidCases) {
        await expectCreateFailureWithoutSideEffects(fixture, overrides, "InvalidConfig", label);
      }

      const zeroFeeFixture = await loadFixture(deployZeroFeePlatformFixture);
      const validAltToken = await AltToken.deploy();
      const validAltTokenAddress = await validAltToken.getAddress();
      const { project } = await createAndLoadProject(zeroFeeFixture, {
        tokenSymbol: "ALTOK",
        altToken: validAltTokenAddress,
        altTokenPerNode: units("1")
      });
      expect(await project.altToken()).to.equal(validAltTokenAddress);
      expect(await project.altTokenPerNode()).to.equal(units("1"));
    });

    it("creates with zero creation fee without balance, approval, or income event", async function () {
      const fixture = await loadFixture(deployZeroFeePlatformFixture);
      const platformAddress = await fixture.platform.getAddress();
      expect(await fixture.usdt.balanceOf(fixture.issuer.address)).to.equal(0n);
      expect(await fixture.usdt.allowance(fixture.issuer.address, platformAddress)).to.equal(0n);

      const { receipt, projectAddress } = await createAndLoadProject(fixture, {
        tokenSymbol: "ZEROFEE",
        maxCreationFee: 0
      });
      const incomeTopic = fixture.platform.interface.getEvent("PlatformIncomeRecorded").topicHash;
      const platformLogs = receipt.logs.filter((log) =>
        log.address.toLowerCase() === platformAddress.toLowerCase() && log.topics[0] === incomeTopic
      );

      expect(projectAddress).to.not.equal(ethers.ZeroAddress);
      expect(platformLogs).to.have.length(0);
      expect(await fixture.usdt.balanceOf(fixture.issuer.address)).to.equal(0n);
      expect(await fixture.usdt.balanceOf(fixture.platformPayout.address)).to.equal(0n);
      expect(await fixture.usdt.balanceOf(platformAddress)).to.equal(0n);
    });

    it("accepts a deadline exactly equal to the transaction block timestamp", async function () {
      const fixture = await loadFixture(deployZeroFeePlatformFixture);
      const latestBlock = await ethers.provider.getBlock("latest");
      const deadline = latestBlock.timestamp + 60;
      await ethers.provider.send("evm_setNextBlockTimestamp", [deadline]);

      const { receipt, projectAddress } = await createAndLoadProject(fixture, {
        tokenSymbol: "DEADLINE",
        deadline
      });
      const creationBlock = await ethers.provider.getBlock(receipt.blockNumber);
      expect(creationBlock.timestamp).to.equal(deadline);
      expect(projectAddress).to.not.equal(ethers.ZeroAddress);
    });

    it("resolves zero node inputs to defaults and accepts explicit inclusive bounds", async function () {
      const fixture = await loadFixture(deployZeroFeePlatformFixture);
      const acceptedCases = [
        ["NODEDEF", 0, 0, 150n, units("125")],
        ["NODEMIN", 100, units("100"), 100n, units("100")],
        ["NODEMAX", 200, units("150"), 200n, units("150")]
      ];

      for (const [tokenSymbol, nodeCount, nodePrice, expectedCount, expectedPrice] of acceptedCases) {
        const { project } = await createAndLoadProject(fixture, { tokenSymbol, nodeCount, nodePrice });
        expect(await project.nodeCount()).to.equal(expectedCount);
        expect(await project.nodePrice()).to.equal(expectedPrice);
      }
    });

    it("does not change an existing Project's frozen dependencies when its tier changes", async function () {
      const fixture = await loadFixture(deployZeroFeePlatformFixture);
      await setScaleTier(fixture, STANDARD_TIER, { maxNodePurchaseBps: 10_000 });
      const { project } = await createAndLoadProject(fixture, {
        tokenSymbol: "FROZEN",
        nodeCount: 100,
        nodePrice: units("100"),
        expectedTierVersion: 2
      });
      const curveBefore = await project.curveTable();
      const adapterBefore = await project.graduationAdapter();
      const frozenConfigBefore = await project.tradeAndVestingConfig();
      expect(frozenConfigBefore.maxSingleTradeBps).to.equal(100n);
      expect(frozenConfigBefore.nodeVestingCliffDuration).to.equal(BigInt(30 * DAY));
      expect(frozenConfigBefore.nodeVestingTotalDuration).to.equal(BigInt(365 * DAY));

      await fixture.usdt.mint(fixture.issuer.address, units("10000"));
      await fixture.usdt.connect(fixture.issuer).approve(await project.getAddress(), ethers.MaxUint256);
      await project.connect(fixture.issuer).subscribeNode(100);
      const presaleLockStart = Number(await project.presaleLockStart());

      await fixture.platform.connect(fixture.platformAdmin).setScaleTier(
        ...tierArguments(STANDARD_TIER, validTierConfig(fixture, {
          maxNodePurchaseBps: 10_000,
          maxSingleTradeBps: 10_000,
          nodeVestingCliffDuration: 1,
          nodeVestingTotalDuration: 2
        }))
      );

      const updatedTier = await fixture.platform.scaleTiers(STANDARD_TIER);
      expect(updatedTier.maxSingleTradeBps).to.equal(10_000n);
      expect(updatedTier.nodeVestingCliffDuration).to.equal(1n);
      expect(updatedTier.nodeVestingTotalDuration).to.equal(2n);
      expect(await project.curveTable()).to.equal(curveBefore);
      expect(await project.graduationAdapter()).to.equal(adapterBefore);
      const frozenConfigAfter = await project.tradeAndVestingConfig();
      expect(frozenConfigAfter.maxSingleTradeBps).to.equal(frozenConfigBefore.maxSingleTradeBps);
      expect(frozenConfigAfter.nodeVestingCliffDuration).to.equal(
        frozenConfigBefore.nodeVestingCliffDuration
      );
      expect(frozenConfigAfter.nodeVestingTotalDuration).to.equal(
        frozenConfigBefore.nodeVestingTotalDuration
      );
      await ethers.provider.send("evm_setNextBlockTimestamp", [presaleLockStart + 10]);
      await ethers.provider.send("evm_mine", []);
      expect(await project.claimableUnlocked(fixture.issuer.address)).to.equal(0n);

      await fixture.usdt.mint(fixture.other.address, units("200"));
      await fixture.usdt.connect(fixture.other).approve(await project.getAddress(), ethers.MaxUint256);
      await expect(project.connect(fixture.other).buy(units("200"), 0))
        .to.be.revertedWithCustomError(project, "SingleTradeLimit");
    });

    it("rejects node values immediately outside tier bounds without registration or payment", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      const invalidCases = [
        ["node count below min", { nodeCount: 99 }],
        ["node count above max", { nodeCount: 201 }],
        ["node price below min", { nodePrice: units("100") - 1n }],
        ["node price above max", { nodePrice: units("150") + 1n }]
      ];

      for (const [label, overrides] of invalidCases) {
        await expectCreateFailureWithoutSideEffects(fixture, overrides, "InvalidConfig", label);
      }
    });

    it("rolls back symbol registration when creation-fee collection fails", async function () {
      const fixture = await loadFixture(deployFundedPlatformFixture);
      await fixture.usdt.connect(fixture.issuer).approve(await fixture.platform.getAddress(), 0);
      await expectCreateFailureWithoutSideEffects(
        fixture,
        { tokenSymbol: "NOALLOW" },
        undefined,
        "creation fee transfer failure"
      );
    });
  });
});
