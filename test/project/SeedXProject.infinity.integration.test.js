const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

function units(value) {
  return ethers.parseUnits(value, 18);
}

async function mineAfter(seconds) {
  await network.provider.send("evm_increaseTime", [seconds]);
  await network.provider.send("evm_mine");
}

describe("SeedXProject + PancakeInfinityCLGraduationAdapter integration", function () {
  async function deployFixture(stableIsCurrency0) {
    const [issuer, platform, feePayer, caller] = await ethers.getSigners();
    const Stable = await ethers.getContractFactory("MockUSDT");
    let project;
    let stable;
    for (let i = 0; i < 32; i++) {
      const { project: candidateProject } = await deploySeedXProject();
      const candidateStable = await Stable.deploy();
      const candidateIsCurrency0 =
        BigInt(await candidateStable.getAddress()) < BigInt(await candidateProject.getAddress());
      if (candidateIsCurrency0 === stableIsCurrency0) {
        project = candidateProject;
        stable = candidateStable;
        break;
      }
    }
    if (!stable) throw new Error("Could not deploy the requested token ordering");
    const projectAddress = await project.getAddress();

    const Permit2 = await ethers.getContractFactory("MockPermit2");
    const permit2 = await Permit2.deploy();
    const PoolManager = await ethers.getContractFactory("MockInfinityCLPoolManager");
    const poolManager = await PoolManager.deploy();
    await poolManager.setNextInitializeTick(stableIsCurrency0 ? 69_081 : -69_082);
    const PositionManager = await ethers.getContractFactory("MockInfinityCLPositionManager");
    const positionManager = await PositionManager.deploy(
      await poolManager.getAddress(),
      await permit2.getAddress()
    );
    const Adapter = await ethers.getContractFactory("PancakeInfinityCLGraduationAdapter");
    const adapter = await Adapter.deploy(
      await positionManager.getAddress(),
      await poolManager.getAddress(),
      await permit2.getAddress(),
      2_500,
      50
    );

    const CurveTable = await ethers.getContractFactory("CurveTable");
    const curveParamsHash = ethers.id(`integration-${stableIsCurrency0 ? "stable0" : "stable1"}`);
    const curve = await CurveTable.deploy(
      curveParamsHash,
      [units("0"), units("30000000"), units("300000000")],
      [units("0.001"), units("0.001"), units("0.01")],
      false
    );

    await project.initialize({
      issuer: issuer.address,
      platformPayout: platform.address,
      stableToken: await stable.getAddress(),
      curveTable: await curve.getAddress(),
      graduationAdapter: await adapter.getAddress(),
      altToken: ethers.ZeroAddress,
      tokenName: "SeedX Infinity Integration",
      tokenSymbol: stableIsCurrency0 ? "SDX0" : "SDX1",
      nodeCount: 150,
      nodePrice: units("200"),
      fOpen: units("0.001"),
      nodeSaleDuration: 7 * 24 * 60 * 60,
      maxNodesPerAddress: 150,
      nodeVestingCliffDuration: 30 * 24 * 60 * 60,
      nodeVestingTotalDuration: 365 * 24 * 60 * 60,
      governanceVotingPeriod: 1,
      governanceTimelock: 1,
      graduationMinTradingDuration: 1,
      graduationNotice: 1,
      graduationVolumeWindow: 30,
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
      curveParamsHash
    });

    await stable.mint(issuer.address, units("30000"));
    await stable.connect(issuer).approve(projectAddress, ethers.MaxUint256);
    await project.connect(issuer).subscribeNode(100);
    await project.connect(issuer).subscribeNode(50);

    return {
      project,
      stable,
      adapter,
      poolManager,
      positionManager,
      issuer,
      platform,
      feePayer,
      caller
    };
  }

  for (const stableIsCurrency0 of [false, true]) {
    it(`graduates the real Project and distributes Infinity fees (${stableIsCurrency0 ? "stable0" : "stable1"})`, async function () {
      const {
        project,
        stable,
        adapter,
        positionManager,
        issuer,
        platform,
        feePayer,
        caller
      } = await deployFixture(stableIsCurrency0);

      await stable.mint(feePayer.address, units("100"));
      await stable.connect(feePayer).approve(await project.getAddress(), ethers.MaxUint256);
      await project.connect(feePayer).buy(units("10"), 0);
      const tokenFee = (await project.balanceOf(feePayer.address)) / 2n;
      expect(tokenFee).to.be.gt(0n);

      await project.connect(issuer).claimFees();
      await project.connect(platform).claimFees();
      await mineAfter(31);
      await project.connect(issuer).triggerGraduation();
      await mineAfter(2);

      const migratedCash = await project.reserveCash();
      await expect(project.connect(caller).executeGraduation())
        .to.emit(project, "GraduationExecuted")
        .and.to.emit(adapter, "InfinityGraduated");

      expect(await project.projectState()).to.equal(4n);
      expect(await project.reserveCash()).to.equal(0n);
      expect(await project.floorPool()).to.equal(0n);
      // A single raw unit may remain in high-precision node-reward carry and is claimable
      // after a later distribution; reserve and floor cash have both migrated exactly.
      expect(await stable.balanceOf(await project.getAddress())).to.be.lte(1n);

      const poolId = await project.graduatedPoolId();
      const position = await adapter.positions(poolId);
      expect(position.project).to.equal(await project.getAddress());
      expect(position.stableToken).to.equal(await stable.getAddress());
      expect(position.stableIsCurrency0).to.equal(stableIsCurrency0);
      expect(await positionManager.ownerOf(position.tokenId)).to.equal(await adapter.getAddress());
      expect(await positionManager.getPositionLiquidity(position.tokenId)).to.be.gt(0n);
      expect(migratedCash - position.stableDust).to.be.gt(0n);

      const stableFee = units("100");
      await stable.mint(feePayer.address, stableFee);
      await stable.connect(feePayer).approve(await positionManager.getAddress(), stableFee);
      await project.connect(feePayer).approve(await positionManager.getAddress(), tokenFee);
      if (stableIsCurrency0) {
        await positionManager.connect(feePayer).setFees(position.tokenId, stableFee, tokenFee);
      } else {
        await positionManager.connect(feePayer).setFees(position.tokenId, tokenFee, stableFee);
      }

      const distributed = stableFee + position.stableDust;
      const supplyBeforeCollect = await project.totalSupply();
      const userSupplyBeforeCollect = await project.supplyUserTotal();
      const projectStableBeforeCollect = await stable.balanceOf(await project.getAddress());
      await expect(project.connect(caller).collectAndDistribute())
        .to.emit(project, "LPFeeDistributed");
      expect((await adapter.positions(poolId)).stableDust).to.equal(0n);
      expect(await stable.balanceOf(await project.getAddress())).to.equal(projectStableBeforeCollect + distributed);
      expect(await project.totalSupply()).to.equal(supplyBeforeCollect - tokenFee);
      expect(await project.supplyUserTotal()).to.equal(userSupplyBeforeCollect - tokenFee);

      const creatorPart = distributed * 2_500n / 10_000n;
      const nodePart = distributed * 5_000n / 10_000n;
      const platformPart = distributed - creatorPart - nodePart;
      const issuerClaimable = await project.claimableFees(issuer.address);
      expect(issuerClaimable).to.be.gte(creatorPart + nodePart - 1n);
      expect(issuerClaimable).to.be.lte(creatorPart + nodePart);
      expect(await project.claimableFees(platform.address)).to.equal(platformPart);

      const issuerBefore = await stable.balanceOf(issuer.address);
      await expect(project.connect(issuer).claimFees()).to.emit(project, "FeesClaimed");
      expect(await stable.balanceOf(issuer.address) - issuerBefore).to.equal(issuerClaimable);

      const platformBefore = await stable.balanceOf(platform.address);
      await project.connect(platform).claimFees();
      expect(await stable.balanceOf(platform.address) - platformBefore).to.equal(platformPart);
      const nodeRewardRemainder = creatorPart + nodePart - issuerClaimable;
      expect(await stable.balanceOf(await project.getAddress()))
        .to.equal(projectStableBeforeCollect + nodeRewardRemainder);

      await project.connect(caller).collectAndDistribute();
      expect(await stable.balanceOf(await project.getAddress()))
        .to.equal(projectStableBeforeCollect + nodeRewardRemainder);
    });
  }

  it("rolls back a failed real-adapter graduation and succeeds on retry", async function () {
    const { project, stable, adapter, positionManager, issuer, feePayer } = await deployFixture(false);
    const projectAddress = await project.getAddress();

    await stable.mint(feePayer.address, units("100"));
    await stable.connect(feePayer).approve(projectAddress, ethers.MaxUint256);
    await project.connect(feePayer).buy(units("10"), 0);
    await project.connect(feePayer).pledgeBuy(units("1000"), units("2000"), ethers.MaxUint256);
    await mineAfter(31);
    await project.connect(issuer).triggerGraduation();
    await mineAfter(2);

    const before = {
      totalSupply: await project.totalSupply(),
      supplyUserTotal: await project.supplyUserTotal(),
      supplyNode: await project.supplyNode(),
      supplyPledged: await project.supplyPledged(),
      totalPledgeDebt: await project.totalPledgeDebt(),
      floorPool: await project.floorPool(),
      reserveCash: await project.reserveCash(),
      stableBalance: await stable.balanceOf(projectAddress)
    };
    expect(before.supplyPledged).to.be.gt(0n);

    await positionManager.configureFaults(true, false, 0);
    await expect(project.executeGraduation()).to.be.revertedWithCustomError(adapter, "InvalidPosition");

    expect(await project.projectState()).to.equal(3n);
    expect(await project.graduatedPoolId()).to.equal(ethers.ZeroHash);
    expect(await project.totalSupply()).to.equal(before.totalSupply);
    expect(await project.supplyUserTotal()).to.equal(before.supplyUserTotal);
    expect(await project.supplyNode()).to.equal(before.supplyNode);
    expect(await project.supplyPledged()).to.equal(before.supplyPledged);
    expect(await project.totalPledgeDebt()).to.equal(before.totalPledgeDebt);
    expect(await project.floorPool()).to.equal(before.floorPool);
    expect(await project.reserveCash()).to.equal(before.reserveCash);
    expect(await stable.balanceOf(projectAddress)).to.equal(before.stableBalance);
    expect(await positionManager.nextTokenId()).to.equal(1n);

    await positionManager.configureFaults(false, false, 0);
    await expect(project.executeGraduation()).to.emit(project, "GraduationExecuted");
    expect(await project.projectState()).to.equal(4n);
    expect(await project.totalSupply()).to.equal(before.totalSupply - before.supplyPledged);
    expect(await project.supplyPledged()).to.equal(0n);
    expect(await project.totalPledgeDebt()).to.equal(0n);
    expect(await project.reserveCash()).to.equal(0n);
  });
});
