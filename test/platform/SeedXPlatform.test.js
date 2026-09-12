const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");
const { mineHookSalt } = require("../../scripts/lib/uniswap-v4-hook");
const { standardProductionCurve } = require("../../scripts/lib/curve");

const DAY = 24 * 60 * 60;

function units(value) {
  return ethers.parseUnits(value, 18);
}

function usd6(value) {
  return ethers.parseUnits(value, 6);
}

function interpolateCurvePoints(supplies, prices) {
  const pointCount = 513;
  const expandedSupplies = [];
  const expandedPrices = [];
  const maxSupply = supplies[supplies.length - 1];
  let segment = 0;

  for (let index = 0; index < pointCount; index++) {
    const supply = index === pointCount - 1
      ? maxSupply
      : maxSupply * BigInt(index) / BigInt(pointCount - 1);
    while (segment + 1 < supplies.length - 1 && supply > supplies[segment + 1]) segment++;
    const leftSupply = supplies[segment];
    const rightSupply = supplies[segment + 1];
    const leftPrice = prices[segment];
    const rightPrice = prices[segment + 1];
    expandedSupplies.push(supply);
    expandedPrices.push(
      leftPrice + (rightPrice - leftPrice) * (supply - leftSupply) / (rightSupply - leftSupply)
    );
  }
  return { supplies: expandedSupplies, prices: expandedPrices };
}

async function deployPlatformInfrastructure() {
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
  return { registry, permit2, poolManager, positionManager };
}

async function deployUniswapInfrastructure() {
  const Registry = await ethers.getContractFactory("CurveTableRegistry");
  const registry = await Registry.deploy();
  const Permit2 = await ethers.getContractFactory("MockPermit2");
  const permit2 = await Permit2.deploy();
  const PoolManager = await ethers.getContractFactory("MockUniswapV4PoolManager");
  const poolManager = await PoolManager.deploy();
  const PositionManager = await ethers.getContractFactory("MockUniswapV4PositionManager");
  const positionManager = await PositionManager.deploy(
    await poolManager.getAddress(),
    await permit2.getAddress()
  );
  return { registry, permit2, poolManager, positionManager };
}

async function registerCurve(registry, paramsHash, supplies, prices) {
  const builder = registry.runner;
  const builderAddress = await builder.getAddress();
  const receipt = await (
    await registry.createProductionCurve(paramsHash, builderAddress)
  ).wait();
  const event = receipt.logs
    .map((log) => registry.interface.parseLog(log))
    .find((parsed) => parsed.name === "ProductionCurveCreated");
  const curve = await ethers.getContractAt("ChunkedCurveTable", event.args.table);
  const points = supplies.length === 513
    ? { supplies, prices }
    : interpolateCurvePoints(supplies, prices);
  for (let start = 0; start < points.supplies.length; start += 64) {
    await curve.connect(builder).appendPoints(
      points.supplies.slice(start, start + 64),
      points.prices.slice(start, start + 64)
    );
  }
  await curve.connect(builder).finalize();
  await registry.registerProductionCurve(await curve.getAddress());
  return curve;
}

async function deployPlatformFixture(overrides = {}) {
  const [platformPayout, platformAdmin, creationFeeAdmin, issuer, other] = await ethers.getSigners();

  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = overrides.stableTokenContract ?? await USDT.deploy();

  const infrastructure = await deployPlatformInfrastructure();
  const curveParamsHash = ethers.id("standard");
  const curvePoints = standardProductionCurve(units("1"), units("1"));
  const curve = await registerCurve(
    infrastructure.registry,
    curveParamsHash,
    curvePoints.supplies,
    curvePoints.prices
  );
  const curvePointsHash = await curve.pointsHash();

  const { project: deployedProjectImplementation } = await deploySeedXProject();
  const projectImplementation = overrides.projectImplementation ?? deployedProjectImplementation;

  const Platform = await ethers.getContractFactory("SeedXPlatform");
  const platformPayoutAddress = overrides.platformPayoutAddress ?? platformPayout.address;
  const platform = await Platform.deploy(
    await usdt.getAddress(),
    platformPayoutAddress,
    platformAdmin.address,
    creationFeeAdmin.address,
    await projectImplementation.getAddress(),
    overrides.creationFee ?? units("100"),
    await infrastructure.registry.getAddress(),
    await infrastructure.positionManager.getAddress(),
    await infrastructure.poolManager.getAddress(),
    await infrastructure.permit2.getAddress(),
    2500,
    50,
    0,
    ethers.ZeroHash
  );
  const adapter = await ethers.getContractAt(
    "PancakeInfinityCLGraduationAdapter",
    await platform.trustedGraduationAdapter()
  );

  const scaleTier = ethers.id("standard-tier");
  await platform.connect(platformAdmin).setScaleTier(
    scaleTier,
    await curve.getAddress(),
    await adapter.getAddress(),
    units("0.001"),
    100,
    150,
    200,
    units("150"),
    units("200"),
    units("300"),
    7 * DAY,
    30 * DAY,
    365 * DAY,
    7 * DAY,
    DAY,
    180 * DAY,
    7 * DAY,
    30 * DAY,
    1_000,
    curveParamsHash,
    curvePointsHash,
    true
  );

  await usdt.mint(issuer.address, units("1000"));
  await usdt.connect(issuer).approve(await platform.getAddress(), ethers.MaxUint256);

  return {
    platform,
    usdt,
    curve,
    adapter,
    platformPayout,
    platformPayoutAddress,
    platformAdmin,
    creationFeeAdmin,
    issuer,
    other,
    scaleTier,
    curveParamsHash,
    curvePointsHash,
    ...infrastructure
  };
}

function projectParams(overrides = {}) {
  return {
    tokenName: "SeedX Demo",
    tokenSymbol: "SDX",
    scaleTier: ethers.id("standard-tier"),
    nodeCount: 0,
    nodePrice: 0,
    maxNodesPerAddress: 100,
    altToken: ethers.ZeroAddress,
    altTokenPerNode: 0,
    minSingleBuy: units("1"),
    feeNodeBps: 2000,
    feeIssuerBps: 1000,
    taxNodeBps: 2000,
    taxIssuerBps: 1000,
    maxCreationFee: units("100"),
    expectedTierVersion: 1,
    deadline: ethers.MaxUint256,
    ...overrides
  };
}

function platformCreateFields(fixture) {
  return fixture.platform.interface
    .getFunction("createProject")
    .inputs[0]
    .components.map((component) => component.name);
}

describe("SeedXPlatform", function () {
  it("creates the trusted Uniswap v4 adapter for the Robinhood venue", async function () {
    const [platformPayout, platformAdmin, creationFeeAdmin] = await ethers.getSigners();
    const Stable = await ethers.getContractFactory("MockSixDecimalToken");
    const stable = await Stable.deploy();
    const infrastructure = await deployUniswapInfrastructure();
    const { project: implementation } = await deploySeedXProject();
    const Platform = await ethers.getContractFactory("SeedXPlatform");
    const Hook = await ethers.getContractFactory("SeedXUniswapV4Hook");
    const platformAddress = ethers.getCreateAddress({
      from: platformPayout.address,
      nonce: await ethers.provider.getTransactionCount(platformPayout.address)
    });
    const adapterAddress = ethers.getCreateAddress({ from: platformAddress, nonce: 1 });
    const hookDeployment = await Hook.getDeployTransaction(
      await infrastructure.poolManager.getAddress(),
      await infrastructure.positionManager.getAddress(),
      adapterAddress
    );
    const { salt: hookSalt } = mineHookSalt(adapterAddress, hookDeployment.data);
    const platform = await Platform.deploy(
      await stable.getAddress(),
      platformPayout.address,
      platformAdmin.address,
      creationFeeAdmin.address,
      await implementation.getAddress(),
      usd6("100"),
      await infrastructure.registry.getAddress(),
      await infrastructure.positionManager.getAddress(),
      await infrastructure.poolManager.getAddress(),
      await infrastructure.permit2.getAddress(),
      3000,
      60,
      1,
      hookSalt
    );

    expect(await platform.graduationVenue()).to.equal(1n);
    const adapter = await ethers.getContractAt(
      "UniswapV4GraduationAdapter",
      await platform.trustedGraduationAdapter()
    );
    expect(await adapter.positionManager()).to.equal(await infrastructure.positionManager.getAddress());
    expect(await adapter.poolManager()).to.equal(await infrastructure.poolManager.getAddress());
    expect(await adapter.hook()).to.not.equal(ethers.ZeroAddress);
  });

  it("creates projects from enabled scale tiers and collects the creation fee", async function () {
    const {
      platform,
      usdt,
      platformPayout,
      platformAdmin,
      creationFeeAdmin,
      issuer,
      scaleTier,
      curveParamsHash
    } = await deployPlatformFixture();

    const tx = await platform.connect(issuer).createProject(projectParams({ scaleTier }));
    const receipt = await tx.wait();
    const projectAddress = await platform.projectBySymbol(ethers.keccak256(ethers.toUtf8Bytes("SDX")));

    await expect(tx)
      .to.emit(platform, "PlatformIncomeRecorded")
      .withArgs(0, projectAddress, issuer.address, units("100"), platformPayout.address)
      .and.to.emit(platform, "ProjectCreated");

    expect(await platform.projectCount()).to.equal(1);
    expect(await usdt.balanceOf(platformPayout.address)).to.equal(units("100"));
    expect(await platform.nodeRaiseTarget()).to.equal(units("30000"));

    expect(projectAddress).to.not.equal(ethers.ZeroAddress);

    const project = await ethers.getContractAt("SeedXProject", projectAddress);
    expect(await project.issuer()).to.equal(issuer.address);
    expect(await project.platformPayout()).to.equal(platformPayout.address);
    expect(await platform.platformAdmin()).to.equal(platformAdmin.address);
    expect(await platform.creationFeeAdmin()).to.equal(creationFeeAdmin.address);
    expect(await project.nodeCount()).to.equal(150);
    expect(await project.nodePrice()).to.equal(units("200"));
    expect(await project.nodeTarget()).to.equal(units("30000"));
    expect(await project.maxNodesPerAddress()).to.equal(100);
    const tier = await platform.scaleTiers(scaleTier);
    expect(tier.nodeVestingCliffDuration).to.equal(30 * DAY);
    expect(tier.nodeVestingTotalDuration).to.equal(365 * DAY);
    expect(await project.governanceVotingPeriod()).to.equal(7 * DAY);
    expect(await project.governanceTimelock()).to.equal(DAY);
    const graduationConfig = await project.graduationConfig();
    expect(graduationConfig.minTradingDuration).to.equal(180 * DAY);
    expect(graduationConfig.notice).to.equal(7 * DAY);
    expect(graduationConfig.volumeWindow).to.equal(30 * DAY);
    expect(graduationConfig.turnoverThresholdBps).to.equal(1_000n);
    expect(await project.curveParamsHash()).to.equal(curveParamsHash);
    expect(await project.buyFeeRate()).to.equal(30_000n);
    expect(await project.sellFeeRate()).to.equal(50_000n);
    expect(await project.profitTaxRate()).to.equal(200_000n);
    expect(await project.feeFloorBps()).to.equal(6000n);
    expect(await project.feeNodeBps()).to.equal(2000n);
    expect(await project.feeIssuerBps()).to.equal(1000n);
    expect(await project.feePlatformBps()).to.equal(1000n);
    expect(await project.taxPolicy()).to.deep.equal([6000n, 2000n, 1000n, 1000n]);
    const creationBlock = await ethers.provider.getBlock(receipt.blockNumber);
    expect(await project.nodeSaleDeadline()).to.equal(BigInt(creationBlock.timestamp + 7 * DAY));
  });

  it("sends the creation fee to the multisig's current revenue recipient", async function () {
    const [alice, bob, carol, , , treasury, nextTreasury] = await ethers.getSigners();
    const Multisig = await ethers.getContractFactory("PlatformMultisig");
    const multisig = await Multisig.deploy(
      [alice.address, bob.address, carol.address],
      2,
      treasury.address
    );
    const fixture = await deployPlatformFixture({
      platformPayoutAddress: await multisig.getAddress()
    });
    const { platform, usdt, issuer, scaleTier } = fixture;
    const treasuryBefore = await usdt.balanceOf(treasury.address);
    const multisigBefore = await usdt.balanceOf(await multisig.getAddress());

    const tx = await platform.connect(issuer).createProject(projectParams({ scaleTier }));
    const projectAddress = await platform.projectBySymbol(
      ethers.keccak256(ethers.toUtf8Bytes("SDX"))
    );

    await expect(tx)
      .to.emit(platform, "PlatformIncomeRecorded")
      .withArgs(0, projectAddress, issuer.address, units("100"), treasury.address);
    expect(await usdt.balanceOf(treasury.address)).to.equal(treasuryBefore + units("100"));
    expect(await usdt.balanceOf(await multisig.getAddress())).to.equal(multisigBefore);

    const project = await ethers.getContractAt("SeedXProject", projectAddress);
    expect(await project.platformPayout()).to.equal(await multisig.getAddress());

    const updateData = multisig.interface.encodeFunctionData(
      "updateRevenueRecipient",
      [nextTreasury.address]
    );
    await multisig.connect(alice).submit(await multisig.getAddress(), 0, updateData);
    await multisig.connect(bob).approve(0);
    const treasuryAfterFirstProject = await usdt.balanceOf(treasury.address);
    const nextTreasuryBefore = await usdt.balanceOf(nextTreasury.address);

    const secondTx = await platform.connect(issuer).createProject(projectParams({
      tokenName: "SeedX Demo Two",
      tokenSymbol: "SDX2",
      scaleTier
    }));
    const secondProjectAddress = await platform.projectBySymbol(
      ethers.keccak256(ethers.toUtf8Bytes("SDX2"))
    );
    await expect(secondTx)
      .to.emit(platform, "PlatformIncomeRecorded")
      .withArgs(0, secondProjectAddress, issuer.address, units("100"), nextTreasury.address);
    expect(await usdt.balanceOf(treasury.address)).to.equal(treasuryAfterFirstProject);
    expect(await usdt.balanceOf(nextTreasury.address)).to.equal(nextTreasuryBefore + units("100"));
  });

  it("runs project creation and trading with six-decimal stable-token accounting", async function () {
    const [platformPayout, platformAdmin, creationFeeAdmin, issuer, other] = await ethers.getSigners();
    const SixDecimal = await ethers.getContractFactory("MockSixDecimalToken");
    const stable = await SixDecimal.deploy();
    const infrastructure = await deployPlatformInfrastructure();
    const curveParamsHash = ethers.id("usd6-standard");
    const curvePoints = standardProductionCurve(units("1"), usd6("1"));
    const curve = await registerCurve(
      infrastructure.registry,
      curveParamsHash,
      curvePoints.supplies,
      curvePoints.prices
    );
    const { project: implementation } = await deploySeedXProject();
    const Platform = await ethers.getContractFactory("SeedXPlatform");
    const platform = await Platform.deploy(
      await stable.getAddress(),
      platformPayout.address,
      platformAdmin.address,
      creationFeeAdmin.address,
      await implementation.getAddress(),
      usd6("100"),
      await infrastructure.registry.getAddress(),
      await infrastructure.positionManager.getAddress(),
      await infrastructure.poolManager.getAddress(),
      await infrastructure.permit2.getAddress(),
      2500,
      50,
      0,
      ethers.ZeroHash
    );
    const adapter = await ethers.getContractAt(
      "PancakeInfinityCLGraduationAdapter",
      await platform.trustedGraduationAdapter()
    );
    const scaleTier = ethers.id("usd6-standard-tier");
    await platform.connect(platformAdmin).setScaleTier(
      scaleTier,
      await curve.getAddress(),
      await adapter.getAddress(),
      usd6("0.001"),
      100,
      150,
      200,
      usd6("150"),
      usd6("200"),
      usd6("300"),
      7 * DAY,
      30 * DAY,
      365 * DAY,
      7 * DAY,
      DAY,
      180 * DAY,
      7 * DAY,
      30 * DAY,
      1_000,
      curveParamsHash,
      await curve.pointsHash(),
      true
    );
    await stable.mint(issuer.address, usd6("20110"));
    await stable.mint(other.address, usd6("10000"));
    await stable.connect(issuer).approve(await platform.getAddress(), ethers.MaxUint256);

    await platform.connect(issuer).createProject(projectParams({
      scaleTier,
      minSingleBuy: usd6("1"),
      maxCreationFee: usd6("100")
    }));

    const projectAddress = await platform.projectBySymbol(
      ethers.keccak256(ethers.toUtf8Bytes("SDX"))
    );
    const project = await ethers.getContractAt("SeedXProject", projectAddress);
    expect(await platform.stableDecimals()).to.equal(6n);
    expect(await platform.stableUnit()).to.equal(1_000_000n);
    expect(await platform.nodeRaiseTarget()).to.equal(usd6("30000"));
    expect(await project.nodeCount()).to.equal(150n);
    expect(await project.nodePrice()).to.equal(usd6("200"));
    expect(await project.nodeTarget()).to.equal(usd6("30000"));
    expect(await stable.balanceOf(platformPayout.address)).to.equal(usd6("100"));

    await stable.connect(issuer).approve(projectAddress, ethers.MaxUint256);
    await stable.connect(other).approve(projectAddress, ethers.MaxUint256);
    await project.connect(issuer).subscribeNode(100);
    await project.connect(other).subscribeNode(50);
    await project.connect(issuer).buy(usd6("1"), 0);
    expect(await project.costBasis(issuer.address)).to.equal(usd6("1"));
    const bought = await project.balanceOf(issuer.address);
    await expect(project.connect(issuer).sell(bought, 0))
      .to.emit(project, "ProfitTaxCharged");
    expect(await project.costBasis(issuer.address)).to.equal(0n);
  });

  it("rejects duplicate symbols", async function () {
    const { platform, issuer, scaleTier } = await deployPlatformFixture();

    await platform.connect(issuer).createProject(projectParams({ scaleTier }));
    await expect(platform.connect(issuer).createProject(projectParams({ scaleTier })))
      .to.be.revertedWithCustomError(platform, "SymbolAlreadyUsed");
  });

  it("rejects creation fees above the user's signed maximum", async function () {
    const { platform, creationFeeAdmin, issuer, scaleTier } = await deployPlatformFixture();

    await platform.connect(creationFeeAdmin).updateCreationFee(units("101"));
    await expect(platform.connect(issuer).createProject(projectParams({ scaleTier })))
      .to.be.revertedWithCustomError(platform, "CreationFeeSlippage");
  });

  it("rejects expired project creation transactions", async function () {
    const { platform, issuer, scaleTier } = await deployPlatformFixture();
    const latestBlock = await ethers.provider.getBlock("latest");

    await expect(platform.connect(issuer).createProject(projectParams({
      scaleTier,
      deadline: latestBlock.timestamp - 1
    }))).to.be.revertedWithCustomError(platform, "TransactionExpired");
  });

  it("rejects project creation signed for a stale scale tier version", async function () {
    const { platform, platformAdmin, issuer, scaleTier } = await deployPlatformFixture();

    expect(await platform.scaleTierVersion(scaleTier)).to.equal(1n);
    await expect(platform.connect(platformAdmin).setScaleTier(
      scaleTier,
      ethers.ZeroAddress,
      ethers.ZeroAddress,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      ethers.ZeroHash,
      ethers.ZeroHash,
      false
    )).to.emit(platform, "ScaleTierVersionUpdated").withArgs(scaleTier, 2);
    expect(await platform.scaleTierVersion(scaleTier)).to.equal(2n);
    await expect(platform.connect(issuer).createProject(projectParams({
      scaleTier
    }))).to.be.revertedWithCustomError(platform, "ScaleTierChanged");
  });

  it("lets only the platform admin update a tier policy and invalidates stale creation signatures", async function () {
    const { platform, platformAdmin, issuer, other, scaleTier } = await deployPlatformFixture();

    const defaults = await platform.tierEconomicPolicy(scaleTier);
    expect(defaults.buyFeeRate).to.equal(30_000n);
    expect(defaults.sellFeeRate).to.equal(50_000n);
    expect(defaults.profitTaxRate).to.equal(200_000n);

    await expect(platform.connect(other).setTierEconomicPolicy(scaleTier, 10_000, 20_000, 30_000))
      .to.be.revertedWithCustomError(platform, "Unauthorized");
    await expect(platform.connect(platformAdmin).setTierEconomicPolicy(
      ethers.id("missing-tier"),
      10_000,
      20_000,
      30_000
    )).to.be.revertedWithCustomError(platform, "ScaleTierNotEnabled");

    await expect(platform.connect(platformAdmin).setTierEconomicPolicy(
      scaleTier,
      10_000,
      20_000,
      30_000
    ))
      .to.emit(platform, "TierEconomicPolicyUpdated")
      .withArgs(scaleTier, 10_000, 20_000, 30_000, 2)
      .and.to.emit(platform, "ScaleTierVersionUpdated")
      .withArgs(scaleTier, 2);
    expect(await platform.scaleTierVersion(scaleTier)).to.equal(2n);

    await expect(platform.connect(issuer).createProject(projectParams({ scaleTier })))
      .to.be.revertedWithCustomError(platform, "ScaleTierChanged");
  });

  it("freezes the current graduation timing and turnover policy into each new project", async function () {
    const { platform, platformAdmin, issuer, scaleTier } = await deployPlatformFixture();

    await platform.connect(issuer).createProject(projectParams({ scaleTier }));
    const firstAddress = await platform.projectBySymbol(ethers.keccak256(ethers.toUtf8Bytes("SDX")));
    const firstProject = await ethers.getContractAt("SeedXProject", firstAddress);

    const tier = await platform.scaleTiers(scaleTier);
    await platform.connect(platformAdmin).setScaleTier(
      scaleTier,
      tier.curveTable,
      tier.graduationAdapter,
      tier.fOpen,
      tier.minNodeCount,
      tier.defaultNodeCount,
      tier.maxNodeCount,
      tier.minNodePrice,
      tier.defaultNodePrice,
      tier.maxNodePrice,
      tier.nodeSaleDuration,
      tier.nodeVestingCliffDuration,
      tier.nodeVestingTotalDuration,
      tier.governanceVotingPeriod,
      tier.governanceTimelock,
      120 * DAY,
      tier.graduationNotice,
      21 * DAY,
      1_500,
      tier.curveParamsHash,
      tier.curvePointsHash,
      true
    );

    await platform.connect(issuer).createProject(projectParams({
      tokenName: "SeedX Demo Two",
      tokenSymbol: "SDY",
      scaleTier,
      expectedTierVersion: 2
    }));
    const secondAddress = await platform.projectBySymbol(ethers.keccak256(ethers.toUtf8Bytes("SDY")));
    const secondProject = await ethers.getContractAt("SeedXProject", secondAddress);

    expect(await firstProject.graduationConfig()).to.deep.equal([
      180n * BigInt(DAY), 7n * BigInt(DAY), 30n * BigInt(DAY), 1_000n
    ]);
    expect(await secondProject.graduationConfig()).to.deep.equal([
      120n * BigInt(DAY), 7n * BigInt(DAY), 21n * BigInt(DAY), 1_500n
    ]);
  });

  it("snapshots updated tier economics into new projects without changing existing projects", async function () {
    const { platform, platformAdmin, issuer, scaleTier } = await deployPlatformFixture();
    await platform.connect(issuer).createProject(projectParams({ scaleTier, tokenSymbol: "OLD" }));
    const oldProject = await ethers.getContractAt(
      "SeedXProject",
      await platform.projectBySymbol(ethers.id("OLD"))
    );

    await platform.connect(platformAdmin).setTierEconomicPolicy(scaleTier, 10_000, 20_000, 30_000);
    await platform.connect(issuer).createProject(projectParams({
      scaleTier,
      tokenSymbol: "NEW",
      expectedTierVersion: 2
    }));
    const newProject = await ethers.getContractAt(
      "SeedXProject",
      await platform.projectBySymbol(ethers.id("NEW"))
    );

    expect(await oldProject.buyFeeRate()).to.equal(30_000n);
    expect(await oldProject.sellFeeRate()).to.equal(50_000n);
    expect(await oldProject.profitTaxRate()).to.equal(200_000n);
    expect(await newProject.buyFeeRate()).to.equal(10_000n);
    expect(await newProject.sellFeeRate()).to.equal(20_000n);
    expect(await newProject.profitTaxRate()).to.equal(30_000n);
  });

  it("lets only the platform admin update the tier distribution and invalidates stale creation signatures", async function () {
    const { platform, platformAdmin, issuer, other, scaleTier } = await deployPlatformFixture();

    const defaults = await platform.tierDistributionPolicy(scaleTier);
    expect(defaults).to.deep.equal([6000n, 2000n, 1000n, 1000n]);

    await expect(platform.connect(other).setTierDistributionPolicy(scaleTier, 5500, 2500, 500, 1500))
      .to.be.revertedWithCustomError(platform, "Unauthorized");
    await expect(platform.connect(platformAdmin).setTierDistributionPolicy(
      ethers.id("missing-tier"),
      5500,
      2500,
      500,
      1500
    )).to.be.revertedWithCustomError(platform, "ScaleTierNotEnabled");

    await expect(platform.connect(platformAdmin).setTierDistributionPolicy(
      scaleTier,
      5500,
      2500,
      500,
      1500
    ))
      .to.emit(platform, "TierDistributionPolicyUpdated")
      .withArgs(scaleTier, 5500, 2500, 500, 1500, 2)
      .and.to.emit(platform, "ScaleTierVersionUpdated")
      .withArgs(scaleTier, 2);
    expect(await platform.tierDistributionPolicy(scaleTier))
      .to.deep.equal([5500n, 2500n, 500n, 1500n]);

    await expect(platform.connect(issuer).createProject(projectParams({ scaleTier })))
      .to.be.revertedWithCustomError(platform, "ScaleTierChanged");
  });

  it("requires the tier floor/platform and node/issuer pools while preserving LP safety", async function () {
    const { platform, platformAdmin, scaleTier } = await deployPlatformFixture();
    const invalidPolicies = [
      [5999, 2000, 1000, 1000],
      [6001, 2000, 1000, 1000],
      [6000, 1999, 1000, 1000],
      [6000, 2001, 1000, 1000],
      [7000, 3000, 0, 0]
    ];

    for (const policy of invalidPolicies) {
      await expect(platform.connect(platformAdmin).setTierDistributionPolicy(scaleTier, ...policy))
        .to.be.revertedWithCustomError(platform, "InvalidConfig");
      expect(await platform.scaleTierVersion(scaleTier)).to.equal(1n);
    }

    await expect(platform.connect(platformAdmin).setTierDistributionPolicy(scaleTier, 7000, 2700, 300, 0))
      .to.emit(platform, "TierDistributionPolicyUpdated")
      .withArgs(scaleTier, 7000, 2700, 300, 0, 2);
  });

  it("requires each project fee/tax node and issuer pair to be zero or total exactly 30%", async function () {
    const { platform, issuer, scaleTier } = await deployPlatformFixture();
    const invalidSplits = [
      { feeNodeBps: 2000, feeIssuerBps: 999 },
      { feeNodeBps: 0, feeIssuerBps: 1000 },
      { taxNodeBps: 2001, taxIssuerBps: 1000 },
      { taxNodeBps: 1000, taxIssuerBps: 1999 }
    ];

    for (const split of invalidSplits) {
      await expect(platform.connect(issuer).createProject(projectParams({ scaleTier, ...split })))
        .to.be.revertedWithCustomError(platform, "InvalidConfig");
    }
  });

  it("preserves the graduated LP safety bound for issuer-selected fee shares", async function () {
    const { platform, platformAdmin, issuer, scaleTier } =
      await deployPlatformFixture({ creationFee: 0 });
    await platform.connect(platformAdmin).setTierDistributionPolicy(scaleTier, 7000, 2700, 300, 0);

    await expect(platform.connect(issuer).createProject(projectParams({
      tokenSymbol: "LPUNSAFE",
      scaleTier,
      expectedTierVersion: 2,
      feeNodeBps: 2701,
      feeIssuerBps: 299
    }))).to.be.revertedWithCustomError(platform, "InvalidConfig");

    await platform.connect(issuer).createProject(projectParams({
      tokenSymbol: "LPSAFE",
      scaleTier,
      expectedTierVersion: 2,
      feeNodeBps: 2700,
      feeIssuerBps: 300,
      taxNodeBps: 3000,
      taxIssuerBps: 0
    }));
    const project = await ethers.getContractAt(
      "SeedXProject",
      await platform.projectBySymbol(ethers.id("LPSAFE"))
    );
    expect(await project.feeNodeBps()).to.equal(2700n);
    expect(await project.feeIssuerBps()).to.equal(300n);
    expect(await project.taxPolicy()).to.deep.equal([7000n, 3000n, 0n, 0n]);
  });

  it("snapshots admin floor/platform and lets the issuer independently split each 30% pool", async function () {
    const { platform, platformAdmin, issuer, scaleTier } = await deployPlatformFixture({ creationFee: 0 });
    await platform.connect(issuer).createProject(projectParams({ tokenSymbol: "OLD", scaleTier }));
    const oldProject = await ethers.getContractAt(
      "SeedXProject",
      await platform.projectBySymbol(ethers.id("OLD"))
    );

    await platform.connect(platformAdmin).setTierDistributionPolicy(scaleTier, 5500, 2500, 500, 1500);
    await expect(platform.connect(issuer).createProject(projectParams({
      tokenSymbol: "BADSPLIT",
      scaleTier,
      expectedTierVersion: 2,
      feeNodeBps: 2000,
      feeIssuerBps: 999
    }))).to.be.revertedWithCustomError(platform, "InvalidConfig");

    const accepted = [
      ["ZEROS", { feeNodeBps: 0, feeIssuerBps: 0, taxNodeBps: 0, taxIssuerBps: 0 }, 2500n, 500n, 2500n, 500n],
      ["EXPLICIT", { feeNodeBps: 2000, feeIssuerBps: 1000, taxNodeBps: 1000, taxIssuerBps: 2000 }, 2000n, 1000n, 1000n, 2000n],
      ["MIXED", { feeNodeBps: 0, feeIssuerBps: 0, taxNodeBps: 3000, taxIssuerBps: 0 }, 2500n, 500n, 3000n, 0n],
      ["BOUNDARY", { feeNodeBps: 3000, feeIssuerBps: 0, taxNodeBps: 0, taxIssuerBps: 3000 }, 3000n, 0n, 0n, 3000n]
    ];

    for (const [tokenSymbol, split, feeNode, feeIssuer, taxNode, taxIssuer] of accepted) {
      await platform.connect(issuer).createProject(projectParams({
        tokenSymbol,
        scaleTier,
        expectedTierVersion: 2,
        ...split
      }));
      const project = await ethers.getContractAt(
        "SeedXProject",
        await platform.projectBySymbol(ethers.id(tokenSymbol))
      );
      expect(await project.feeFloorBps()).to.equal(5500n);
      expect(await project.feeNodeBps()).to.equal(feeNode);
      expect(await project.feeIssuerBps()).to.equal(feeIssuer);
      expect(await project.feePlatformBps()).to.equal(1500n);
      expect(await project.taxPolicy()).to.deep.equal([5500n, taxNode, taxIssuer, 1500n]);
    }

    expect(await oldProject.feeFloorBps()).to.equal(6000n);
    expect(await oldProject.feeNodeBps()).to.equal(2000n);
    expect(await oldProject.feeIssuerBps()).to.equal(1000n);
    expect(await oldProject.feePlatformBps()).to.equal(1000n);
    expect(await oldProject.taxPolicy()).to.deep.equal([6000n, 2000n, 1000n, 1000n]);
  });

  it("keeps the CreateProjectParams tuple and selector unchanged", async function () {
    const fixture = await deployPlatformFixture();
    expect(fixture.platform.interface.getFunction("createProject").selector).to.equal("0xb64640a7");
    expect(fixture.platform.interface.getFunction("setTierEconomicPolicy").selector)
      .to.equal("0xa3c49e82");
    expect(fixture.platform.interface.getFunction("setTierDistributionPolicy").selector)
      .to.equal("0x3d5ad431");
    const fields = platformCreateFields(fixture);
    expect(fields).to.deep.equal([
      "tokenName",
      "tokenSymbol",
      "scaleTier",
      "nodeCount",
      "nodePrice",
      "maxNodesPerAddress",
      "altToken",
      "altTokenPerNode",
      "minSingleBuy",
      "feeNodeBps",
      "feeIssuerBps",
      "taxNodeBps",
      "taxIssuerBps",
      "maxCreationFee",
      "expectedTierVersion",
      "deadline"
    ]);
  });

  it("allows contract callers and still rejects non-contract alt tokens during project creation", async function () {
    const { platform, usdt, issuer, other, scaleTier } = await deployPlatformFixture();

    const Caller = await ethers.getContractFactory("ContractCaller");
    const caller = await Caller.deploy();
    await usdt.mint(await caller.getAddress(), units("1000"));
    await caller.callTarget(
      await usdt.getAddress(),
      usdt.interface.encodeFunctionData("approve", [await platform.getAddress(), ethers.MaxUint256])
    );

    await expect(caller.callTarget(
      await platform.getAddress(),
      platform.interface.encodeFunctionData("createProject", [projectParams({ scaleTier })])
    )).to.emit(platform, "ProjectCreated");

    const projectAddress = await platform.projectBySymbol(ethers.id("SDX"));
    const project = await ethers.getContractAt("SeedXProject", projectAddress);
    expect(await project.issuer()).to.equal(await caller.getAddress());

    await expect(platform.connect(issuer).createProject(projectParams({
      tokenSymbol: "BADALT",
      scaleTier,
      altToken: other.address,
      altTokenPerNode: units("1")
    }))).to.be.revertedWithCustomError(platform, "InvalidConfig");
  });

  it("allows project creation from a contract constructor", async function () {
    const { platform, scaleTier } = await deployPlatformFixture({ creationFee: 0 });
    const ConstructorCaller = await ethers.getContractFactory("ConstructorCaller");

    const caller = await ConstructorCaller.deploy(
      await platform.getAddress(),
      platform.interface.encodeFunctionData("createProject", [projectParams({ scaleTier })])
    );
    await caller.waitForDeployment();

    const projectAddress = await platform.projectBySymbol(ethers.id("SDX"));
    const project = await ethers.getContractAt("SeedXProject", projectAddress);
    expect(await project.issuer()).to.equal(await caller.getAddress());
  });

  it("accepts every in-range node configuration that raises exactly 30,000", async function () {
    const { platform, issuer, scaleTier } = await deployPlatformFixture();
    const accepted = [
      ["N100", 100, units("300")],
      ["N150", 150, units("200")],
      ["N200", 200, units("150")]
    ];

    for (const [tokenSymbol, nodeCount, nodePrice] of accepted) {
      await platform.connect(issuer).createProject(projectParams({
        tokenSymbol,
        scaleTier,
        nodeCount,
        nodePrice
      }));
      const projectAddress = await platform.projectBySymbol(
        ethers.keccak256(ethers.toUtf8Bytes(tokenSymbol))
      );
      const project = await ethers.getContractAt("SeedXProject", projectAddress);
      expect(await project.nodeCount()).to.equal(nodeCount);
      expect(await project.nodePrice()).to.equal(nodePrice);
      expect(await project.nodeTarget()).to.equal(units("30000"));
    }
  });

  it("rejects in-range node configurations below, above, or not exactly divisible into 30,000", async function () {
    const { platform, issuer, scaleTier } = await deployPlatformFixture();
    const target = await platform.nodeRaiseTarget();
    const invalid = [
      { nodeCount: 150, nodePrice: units("199") },
      { nodeCount: 150, nodePrice: units("201") },
      { nodeCount: 137, nodePrice: target / 137n }
    ];

    for (const overrides of invalid) {
      await expect(platform.connect(issuer).createProject(projectParams({ scaleTier, ...overrides })))
        .to.be.revertedWithCustomError(platform, "InvalidConfig");
    }
  });

  it("rejects project node sizing outside the selected tier range", async function () {
    const { platform, issuer, scaleTier } = await deployPlatformFixture();

    await expect(platform.connect(issuer).createProject(projectParams({ scaleTier, nodeCount: 201 })))
      .to.be.revertedWithCustomError(platform, "InvalidConfig");
    await expect(platform.connect(issuer).createProject(projectParams({ scaleTier, nodePrice: units("301") })))
      .to.be.revertedWithCustomError(platform, "InvalidConfig");
  });

  it("rejects non-normalized symbols", async function () {
    const { platform, issuer, scaleTier } = await deployPlatformFixture();

    await expect(platform.connect(issuer).createProject(projectParams({ scaleTier, tokenSymbol: "sdx" })))
      .to.be.revertedWithCustomError(platform, "InvalidSymbol");
    await expect(platform.connect(issuer).createProject(projectParams({ scaleTier, tokenSymbol: "SDX-US" })))
      .to.be.revertedWithCustomError(platform, "InvalidSymbol");
  });

  it("limits scale tier administration to the platform admin address", async function () {
    const { platform, platformPayout, other, curve, adapter, curveParamsHash, curvePointsHash } = await deployPlatformFixture();

    await expect(platform.connect(other).setScaleTier(
      ethers.id("other-tier"),
      await curve.getAddress(),
      await adapter.getAddress(),
      units("0.001"),
      100,
      150,
      200,
      units("150"),
      units("200"),
      units("300"),
      7 * DAY,
      30 * DAY,
      365 * DAY,
      7 * DAY,
      DAY,
      180 * DAY,
      7 * DAY,
      30 * DAY,
      1_000,
      curveParamsHash,
      curvePointsHash,
      true
    )).to.be.revertedWithCustomError(platform, "Unauthorized");

    await expect(platform.connect(platformPayout).setScaleTier(
      ethers.id("payout-tier"),
      await curve.getAddress(),
      await adapter.getAddress(),
      units("0.001"),
      100,
      150,
      200,
      units("150"),
      units("200"),
      units("300"),
      7 * DAY,
      30 * DAY,
      365 * DAY,
      7 * DAY,
      DAY,
      180 * DAY,
      7 * DAY,
      30 * DAY,
      1_000,
      curveParamsHash,
      curvePointsHash,
      true
    )).to.be.revertedWithCustomError(platform, "Unauthorized");
  });

  it("separates creation fee administration from scale tier administration", async function () {
    const { platform, platformPayout, platformAdmin, creationFeeAdmin, other } = await deployPlatformFixture();

    await expect(platform.connect(platformPayout).updateCreationFee(units("200")))
      .to.be.revertedWithCustomError(platform, "Unauthorized");
    await expect(platform.connect(other).updateCreationFee(units("200")))
      .to.be.revertedWithCustomError(platform, "Unauthorized");
    await expect(platform.connect(platformAdmin).updateCreationFee(units("200")))
      .to.be.revertedWithCustomError(platform, "Unauthorized");

    await expect(platform.connect(creationFeeAdmin).updateCreationFee(units("200")))
      .to.emit(platform, "CreationFeeUpdated")
      .withArgs(units("100"), units("200"));
    expect(await platform.creationFee()).to.equal(units("200"));
  });

  it("rejects scale tiers whose configured node sale cannot satisfy launch invariants", async function () {
    const { platform, platformAdmin, adapter, registry } = await deployPlatformFixture();

    const curveParamsHash = ethers.id("infeasible");
    const curve = await registerCurve(
      registry,
      curveParamsHash,
      [units("0"), units("10000000"), units("100000000")],
      [units("0.001"), units("0.01"), units("0.01")]
    );
    const curvePointsHash = await curve.pointsHash();

    await expect(platform.connect(platformAdmin).setScaleTier(
      ethers.id("infeasible-tier"),
      await curve.getAddress(),
      await adapter.getAddress(),
      units("0.001"),
      100,
      150,
      200,
      units("150"),
      units("200"),
      units("300"),
      7 * DAY,
      30 * DAY,
      365 * DAY,
      7 * DAY,
      DAY,
      180 * DAY,
      7 * DAY,
      30 * DAY,
      1_000,
      curveParamsHash,
      curvePointsHash,
      true
    )).to.be.revertedWithCustomError(platform, "LaunchNotFeasible");
  });

  it("rejects a scale tier whose curve point commitment does not match", async function () {
    const { platform, platformAdmin, curve, adapter, curveParamsHash } = await deployPlatformFixture();

    await expect(platform.connect(platformAdmin).setScaleTier(
      ethers.id("mismatched-curve-tier"),
      await curve.getAddress(),
      await adapter.getAddress(),
      units("0.001"),
      100,
      150,
      200,
      units("150"),
      units("200"),
      units("300"),
      7 * DAY,
      30 * DAY,
      365 * DAY,
      7 * DAY,
      DAY,
      180 * DAY,
      7 * DAY,
      30 * DAY,
      1_000,
      curveParamsHash,
      ethers.id("wrong-points"),
      true
    )).to.be.revertedWithCustomError(platform, "InvalidConfig");
  });

  it("rejects disabled scale tiers", async function () {
    const { platform, issuer } = await deployPlatformFixture();

    await expect(platform.connect(issuer).createProject(projectParams({
      scaleTier: ethers.id("missing"),
      expectedTierVersion: 0
    })))
      .to.be.revertedWithCustomError(platform, "ScaleTierNotEnabled");
  });

  it("rejects an EOA project implementation and accepts an eight-decimal stable token", async function () {
    const [platformPayout, platformAdmin, creationFeeAdmin, eoaImplementation] = await ethers.getSigners();
    const USDT = await ethers.getContractFactory("MockUSDT");
    const usdt = await USDT.deploy();
    const infrastructure = await deployPlatformInfrastructure();
    const Platform = await ethers.getContractFactory("SeedXPlatform");

    await expect(Platform.deploy(
      await usdt.getAddress(),
      platformPayout.address,
      platformAdmin.address,
      creationFeeAdmin.address,
      eoaImplementation.address,
      units("100"),
      await infrastructure.registry.getAddress(),
      await infrastructure.positionManager.getAddress(),
      await infrastructure.poolManager.getAddress(),
      await infrastructure.permit2.getAddress(),
      2500,
      50,
      0,
      ethers.ZeroHash
    )).to.be.revertedWithCustomError(Platform, "InvalidConfig");

    const EightDecimal = await ethers.getContractFactory("MockEightDecimalToken");
    const eightDecimal = await EightDecimal.deploy();
    const { project: implementation } = await deploySeedXProject();
    const eightDecimalPlatform = await Platform.deploy(
      await eightDecimal.getAddress(),
      platformPayout.address,
      platformAdmin.address,
      creationFeeAdmin.address,
      await implementation.getAddress(),
      100n * 10n ** 8n,
      await infrastructure.registry.getAddress(),
      await infrastructure.positionManager.getAddress(),
      await infrastructure.poolManager.getAddress(),
      await infrastructure.permit2.getAddress(),
      2500,
      50,
      0,
      ethers.ZeroHash
    );
    expect(await eightDecimalPlatform.stableDecimals()).to.equal(8n);
    expect(await eightDecimalPlatform.stableUnit()).to.equal(10n ** 8n);
    expect(await eightDecimalPlatform.nodeRaiseTarget()).to.equal(30_000n * 10n ** 8n);
  });

  it("enforces project name and minimum buy at the factory", async function () {
    const { platform, issuer, scaleTier } = await deployPlatformFixture();
    const invalidParams = [
      { tokenName: "X".repeat(33) },
      { minSingleBuy: units("0.5") }
    ];

    for (const overrides of invalidParams) {
      await expect(platform.connect(issuer).createProject(projectParams({ scaleTier, ...overrides })))
        .to.be.revertedWithCustomError(platform, "InvalidConfig");
    }
  });

  it("does not register a project when either side of the creation fee transfer is taxed", async function () {
    const TaxToken = await ethers.getContractFactory("MockTaxToken");
    for (const senderPaysExtra of [false, true]) {
      const stable = await TaxToken.deploy(1000, senderPaysExtra);
      const { platform, issuer, scaleTier } = await deployPlatformFixture({ stableTokenContract: stable });
      await expect(platform.connect(issuer).createProject(projectParams({ scaleTier })))
        .to.be.revertedWithCustomError(platform, "StableTransferMismatch");
      expect(await platform.projectCount()).to.equal(0n);
    }
  });
});
