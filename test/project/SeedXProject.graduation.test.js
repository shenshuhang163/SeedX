const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;

function units(value) {
  return ethers.parseUnits(value, 18);
}

async function deployGraduationFixture(
  configOverrides = {},
  curvePrices = [units("0.001"), units("0.001"), units("0.002"), units("0.01")]
) {
  const [issuer, platform, caller, feePayer] = await ethers.getSigners();

  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();

  const CurveTable = await ethers.getContractFactory("CurveTable");
  const curve = await CurveTable.deploy(
    ethers.keccak256(ethers.toUtf8Bytes("standard")),
    [units("0"), units("30000000"), units("60000000"), units("300000000")],
    curvePrices,
    false
  );

  const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
  const adapter = await Adapter.deploy();

  const config = {
    issuer: issuer.address,
    platformPayout: platform.address,
    stableToken: await usdt.getAddress(),
    curveTable: await curve.getAddress(),
    graduationAdapter: await adapter.getAddress(),
    altToken: ethers.ZeroAddress,
    tokenName: "SeedX Demo",
    tokenSymbol: "SDX",
    nodeCount: 150,
    nodePrice: units("200"),
    fOpen: units("0.001"),
    nodeSaleDuration: 7 * DAY,
    maxNodesPerAddress: 3,
    nodeVestingCliffDuration: 30 * DAY,
    nodeVestingTotalDuration: 365 * DAY,
    governanceVotingPeriod: 7 * DAY,
    governanceTimelock: DAY,
    graduationMinTradingDuration: 180 * DAY,
    graduationNotice: 7 * DAY,
    graduationVolumeWindow: 30 * DAY,
    graduationTurnoverThresholdBps: 1_000,
    altTokenPerNode: 0,
    buyFeeRate: 20_000,
    sellFeeRate: 20_000,
    profitTaxRate: 100_000,
    minSingleBuy: units("1"),
    feeFloorBps: 6000,
    feeNodeBps: 2000,
    feeIssuerBps: 1000,
    feePlatformBps: 1000,
    taxFloorBps: 6000,
    taxNodeBps: 2000,
    taxIssuerBps: 1000,
    taxPlatformBps: 1000,
    curveParamsHash: ethers.keccak256(ethers.toUtf8Bytes("standard")),
    ...configOverrides
  };
  const { project } = await deploySeedXProject();
  await project.initialize(config);

  let firstNode;
  for (let i = 0; i < 50; i++) {
    const wallet = ethers.Wallet.createRandom().connect(ethers.provider);
    if (i === 0) firstNode = wallet;
    await network.provider.send("hardhat_setBalance", [wallet.address, "0x1000000000000000000"]);
    await usdt.mint(wallet.address, units("1000"));
    await usdt.connect(wallet).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(wallet).subscribeNode(3);
  }

  await usdt.mint(feePayer.address, units("1000000"));
  await usdt.connect(feePayer).approve(await adapter.getAddress(), ethers.MaxUint256);
  await usdt.connect(feePayer).approve(await project.getAddress(), ethers.MaxUint256);

  return { project, usdt, adapter, issuer, platform, caller, feePayer, firstNode };
}

describe("SeedXProject graduation", function () {
  it("announces and executes graduation through adapter after notice period", async function () {
    const { project, usdt, adapter, issuer, caller, feePayer } = await deployGraduationFixture();

    await project.connect(feePayer).buy(units("100"), 0);
    await project.connect(feePayer).pledgeBuy(units("10000"), units("50000"), ethers.MaxUint256);
    expect((await project.pledgePosition(feePayer.address)).amount).to.equal(units("10000"));

    await expect(project.connect(caller).triggerGraduation())
      .to.be.revertedWithCustomError(project, "Unauthorized");
    expect(await project.projectState()).to.equal(2n);
    expect(await project.graduationAnnounceTime()).to.equal(0n);
    await expect(project.connect(issuer).triggerGraduation())
      .to.be.revertedWithCustomError(project, "GraduationNotReady");

    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");

    await expect(project.connect(issuer).triggerGraduation())
      .to.emit(project, "GraduationAnnounced");
    expect(await project.volume30d()).to.equal(0n);
    expect(await project.projectState()).to.equal(3n);

    await expect(project.connect(feePayer).unpledge(units("5000"))).to.emit(project, "Unpledged");
    expect(await project.projectState()).to.equal(3n);
    const partialPosition = await project.pledgePosition(feePayer.address);
    expect(partialPosition.amount).to.equal(units("5000"));
    expect(partialPosition.debt).to.equal(units("5"));

    await expect(project.executeGraduation()).to.be.revertedWithCustomError(project, "GraduationNotReady");
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");

    const migratedCash = await project.reserveCash();
    await expect(project.connect(caller).executeGraduation())
      .to.emit(project, "GraduationExecuted");

    expect(await project.projectState()).to.equal(4n);
    expect(await project.supplyPledged()).to.equal(0n);
    const graduatedPosition = await project.pledgePosition(feePayer.address);
    expect(graduatedPosition.amount).to.equal(0n);
    expect(graduatedPosition.debt).to.equal(0n);
    expect(graduatedPosition.costBasis).to.equal(0n);
    expect(await project.reserveCash()).to.equal(0n);
    expect(await usdt.allowance(await project.getAddress(), await adapter.getAddress())).to.equal(0n);
    const poolId = await project.graduatedPoolId();
    const pool = await adapter.pools(poolId);
    expect(pool.stableAmount).to.equal(migratedCash);
  });

  it("lets only the issuer cancel an announced graduation and resume trading", async function () {
    const { project, issuer, caller, feePayer } = await deployGraduationFixture();

    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(issuer).triggerGraduation();

    await expect(project.connect(caller).cancelGraduation())
      .to.be.revertedWithCustomError(project, "Unauthorized");
    expect(await project.projectState()).to.equal(3n);

    await expect(project.connect(issuer).cancelGraduation())
      .to.emit(project, "GraduationCancelled")
      .withArgs(issuer.address);
    expect(await project.projectState()).to.equal(2n);
    expect(await project.graduationAnnounceTime()).to.equal(0n);

    await expect(project.connect(feePayer).buy(units("1"), 0))
      .to.emit(project, "Buy");
    await expect(project.executeGraduation())
      .to.be.revertedWithCustomError(project, "InvalidState");
    await expect(project.connect(issuer).triggerGraduation())
      .to.emit(project, "GraduationAnnounced");
  });

  it("rejects cancellation outside the Graduating state", async function () {
    const { project, issuer } = await deployGraduationFixture();

    await expect(project.connect(issuer).cancelGraduation())
      .to.be.revertedWithCustomError(project, "InvalidState");
  });

  it("atomically rejects adapters that do not consume exact cash or return a valid pool", async function () {
    const { project, usdt, adapter, issuer, feePayer } = await deployGraduationFixture();
    await project.connect(feePayer).buy(units("100"), 0);
    await project.connect(feePayer).pledgeBuy(units("10000"), units("50000"), ethers.MaxUint256);
    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(issuer).triggerGraduation();
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");

    const projectAddress = await project.getAddress();
    const adapterAddress = await adapter.getAddress();
    const before = {
      state: await project.projectState(),
      supply: await project.totalSupply(),
      pledged: await project.supplyPledged(),
      debt: await project.totalPledgeDebt(),
      userPledgePosition: await project.pledgePosition(feePayer.address),
      reserve: await project.reserveCash(),
      floorPool: await project.floorPool(),
      stable: await usdt.balanceOf(projectAddress),
      adapterStable: await usdt.balanceOf(adapterAddress)
    };
    let snapshot = await network.provider.send("evm_snapshot");

    for (const [mode, errorName] of [
      [1, "StableTransferMismatch"],
      [2, "StableTransferMismatch"],
      [3, "StableTransferMismatch"],
      [4, "InvalidConfig"],
      [5, "InvalidConfig"]
    ]) {
      await adapter.setGraduationMode(mode);
      await expect(project.executeGraduation()).to.be.revertedWithCustomError(project, errorName);
      expect(await project.projectState()).to.equal(before.state);
      expect(await project.totalSupply()).to.equal(before.supply);
      expect(await project.supplyPledged()).to.equal(before.pledged);
      expect(await project.totalPledgeDebt()).to.equal(before.debt);
      const position = await project.pledgePosition(feePayer.address);
      expect(position.amount).to.equal(before.userPledgePosition.amount);
      expect(position.debt).to.equal(before.userPledgePosition.debt);
      expect(position.costBasis).to.equal(before.userPledgePosition.costBasis);
      expect(await project.reserveCash()).to.equal(before.reserve);
      expect(await project.floorPool()).to.equal(before.floorPool);
      expect(await usdt.balanceOf(projectAddress)).to.equal(before.stable);
      expect(await usdt.balanceOf(adapterAddress)).to.equal(before.adapterStable);
      expect(await usdt.allowance(projectAddress, adapterAddress)).to.equal(0n);

      await network.provider.send("evm_revert", [snapshot]);
      snapshot = await network.provider.send("evm_snapshot");
    }
  });

  it("rejects a changed Adapter runtime before graduation or fee collection", async function () {
    const graduationFixture = await deployGraduationFixture();
    const { project, usdt, adapter, issuer } = graduationFixture;
    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(issuer).triggerGraduation();
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    const reserveBefore = await project.reserveCash();
    const stableBefore = await usdt.balanceOf(await project.getAddress());
    await ethers.provider.send("hardhat_setCode", [await adapter.getAddress(), "0x00"]);
    await ethers.provider.send("evm_mine", []);
    await expect(project.executeGraduation()).to.be.revertedWithCustomError(project, "InvalidConfig");
    expect(await project.projectState()).to.equal(3n);
    expect(await project.reserveCash()).to.equal(reserveBefore);
    expect(await usdt.balanceOf(await project.getAddress())).to.equal(stableBefore);

    const collectionFixture = await deployGraduationFixture();
    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    await collectionFixture.project.connect(collectionFixture.issuer).triggerGraduation();
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await collectionFixture.project.executeGraduation();
    await ethers.provider.send("hardhat_setCode", [await collectionFixture.adapter.getAddress(), "0x00"]);
    await ethers.provider.send("evm_mine", []);
    await expect(collectionFixture.project.collectAndDistribute())
      .to.be.revertedWithCustomError(collectionFixture.project, "InvalidConfig");
    expect(await collectionFixture.project.projectState()).to.equal(4n);
  });

  it("preserves pre-graduation fee and tax claims through migration", async function () {
    const { project, usdt, issuer, platform, caller, feePayer, firstNode } = await deployGraduationFixture();

    await project.connect(feePayer).buy(units("100"), 0);
    await project.connect(feePayer).transfer(caller.address, units("1000"));
    await project.connect(caller).sell(units("1000"), 0);

    const issuerFee = await project.claimableFees(issuer.address);
    const issuerTax = await project.claimableTaxes(issuer.address);
    const platformFee = await project.claimableFees(platform.address);
    const platformTax = await project.claimableTaxes(platform.address);
    const nodeFee = await project.claimableFees(firstNode.address);
    const nodeTax = await project.claimableTaxes(firstNode.address);
    expect(issuerFee).to.be.gt(0n);
    expect(issuerTax).to.be.gt(0n);
    expect(platformFee).to.be.gt(0n);
    expect(platformTax).to.be.gt(0n);
    expect(nodeFee).to.be.gt(0n);
    expect(nodeTax).to.be.gt(0n);

    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(issuer).triggerGraduation();
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.executeGraduation();

    expect(await project.claimableFees(issuer.address)).to.equal(issuerFee);
    expect(await project.claimableTaxes(issuer.address)).to.equal(issuerTax);
    expect(await project.claimableFees(platform.address)).to.equal(platformFee);
    expect(await project.claimableTaxes(platform.address)).to.equal(platformTax);

    const issuerBefore = await usdt.balanceOf(issuer.address);
    const platformBefore = await usdt.balanceOf(platform.address);
    const nodeBefore = await usdt.balanceOf(firstNode.address);
    await project.connect(issuer).claimFees();
    await project.connect(issuer).claimTaxes();
    await project.connect(platform).claimFees();
    await project.connect(platform).claimTaxes();
    await project.connect(firstNode).claimFees();
    await project.connect(firstNode).claimTaxes();

    expect(await usdt.balanceOf(issuer.address)).to.equal(issuerBefore + issuerFee + issuerTax);
    expect(await usdt.balanceOf(platform.address)).to.equal(platformBefore + platformFee + platformTax);
    expect(await usdt.balanceOf(firstNode.address)).to.equal(nodeBefore + nodeFee + nodeTax);
    expect(await project.claimableFees(issuer.address)).to.equal(0n);
    expect(await project.claimableTaxes(issuer.address)).to.equal(0n);
    expect(await project.claimableFees(platform.address)).to.equal(0n);
    expect(await project.claimableTaxes(platform.address)).to.equal(0n);
  });

  it("allows graduation at 999 bps turnover and rejects the exact 1000 bps boundary", async function () {
    this.timeout(process.env.SOLIDITY_COVERAGE ? 180_000 : 40_000);
    const flatPrices = [units("0.001"), units("0.001"), units("0.001"), units("0.001")];
    const { project, feePayer: buyer } = await deployGraduationFixture(
      { graduationMinTradingDuration: 1 },
      flatPrices
    );
    const snapshot = await network.provider.send("evm_snapshot");

    async function accrueVolume(totalCash) {
      for (let i = 0; i < 11; i++) {
        await project.connect(buyer).buy(units("100"), 0);
      }
      await project.connect(buyer).buy(units(String(totalCash - 1100)), 0);
      const volume = await project.volume30d();
      const totalValue = await project.totalSupply() * await project.currentPrice() / units("1");
      return volume * 10_000n / totalValue;
    }

    expect(await accrueVolume(3325)).to.equal(999n);
    await expect(project.triggerGraduation()).to.emit(project, "GraduationAnnounced");

    expect(await network.provider.send("evm_revert", [snapshot])).to.equal(true);
    expect(await accrueVolume(3326)).to.equal(1_000n);
    await expect(project.triggerGraduation()).to.be.revertedWithCustomError(project, "GraduationNotReady");
    expect(await project.projectState()).to.equal(2n);
  });

  it("uses the turnover threshold configured before project creation", async function () {
    this.timeout(process.env.SOLIDITY_COVERAGE ? 180_000 : 40_000);
    const flatPrices = [units("0.001"), units("0.001"), units("0.001"), units("0.001")];
    const { project, feePayer: buyer } = await deployGraduationFixture(
      { graduationMinTradingDuration: 1, graduationTurnoverThresholdBps: 1_001 },
      flatPrices
    );
    for (let i = 0; i < 11; i++) {
      await project.connect(buyer).buy(units("100"), 0);
    }
    await project.connect(buyer).buy(units("2226"), 0);
    const totalValue = await project.totalSupply() * await project.currentPrice() / units("1");
    expect(await project.volume30d() * 10_000n / totalValue).to.equal(1_000n);
    await expect(project.triggerGraduation()).to.emit(project, "GraduationAnnounced");
  });

  it("collects and distributes post-graduation stable fees", async function () {
    const { project, usdt, adapter, issuer, platform, feePayer } = await deployGraduationFixture();

    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(issuer).triggerGraduation();
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.executeGraduation();

    const poolId = await project.graduatedPoolId();
    await adapter.connect(feePayer).setMockFees(poolId, units("100"), 0);

    await expect(project.collectAndDistribute()).to.emit(project, "LPFeeDistributed");

    expect(await project.claimableFees(issuer.address)).to.equal(units("25"));
    expect(await project.claimableFees(platform.address)).to.equal(units("25"));
    expect(await usdt.balanceOf(await project.getAddress())).to.equal(units("100"));
  });

  it("lets a post-graduation active node earn and claim the next LP stable fee share", async function () {
    const { project, usdt, adapter, issuer, feePayer } = await deployGraduationFixture();

    await project.connect(feePayer).buy(units("100"), 0);
    await project.connect(feePayer).buy(units("200"), 0);
    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(issuer).triggerGraduation();
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.executeGraduation();

    const nodeUnit = await project.nodeTokenUnit();
    const totalSupplyBefore = await project.totalSupply();
    const userSupplyBefore = await project.supplyUserTotal();
    const nodeSupplyBefore = await project.supplyNode();
    const userBalanceBefore = await project.balanceOf(feePayer.address);

    await expect(project.connect(feePayer).lockNode(nodeUnit))
      .to.emit(project, "NodeLocked")
      .withArgs(feePayer.address, nodeUnit);

    const nodeSupplyAfter = nodeSupplyBefore + nodeUnit;
    expect(await project.balanceOf(feePayer.address)).to.equal(userBalanceBefore - nodeUnit);
    expect(await project.supplyUserTotal()).to.equal(userSupplyBefore - nodeUnit);
    expect(await project.supplyNode()).to.equal(nodeSupplyAfter);
    expect(await project.totalSupply()).to.equal(totalSupplyBefore);
    expect(await project.totalSupply()).to.equal(
      await project.supplyUserTotal() + await project.supplyNode() + await project.supplyPledged()
    );
    expect(await project.reserveCash()).to.equal(0n);
    expect(await project.floorPool()).to.equal(0n);
    expect(await project.claimableFees(feePayer.address)).to.equal(0n);

    const stableFees = units("100");
    const nodePart = units("50");
    const creatorPart = units("25");
    const platformPart = units("25");
    const poolId = await project.graduatedPoolId();
    await adapter.connect(feePayer).setMockFees(poolId, stableFees, 0);

    await expect(project.collectAndDistribute())
      .to.emit(project, "LPFeeDistributed")
      .withArgs(0, stableFees, nodePart, creatorPart, platformPart);

    const rewardPrecision = 10n ** 36n;
    const expectedClaim = nodeUnit * (nodePart * rewardPrecision / nodeSupplyAfter) / rewardPrecision;
    expect(expectedClaim).to.be.gt(0n);
    expect(await project.claimableFees(feePayer.address)).to.equal(expectedClaim);
    expect(await project.totalSupply()).to.equal(totalSupplyBefore);
    expect(await project.supplyUserTotal()).to.equal(userSupplyBefore - nodeUnit);
    expect(await project.supplyNode()).to.equal(nodeSupplyAfter);

    const stableBeforeClaim = await usdt.balanceOf(feePayer.address);
    await expect(project.connect(feePayer).claimFees())
      .to.emit(project, "FeesClaimed")
      .withArgs(feePayer.address, expectedClaim);
    expect(await usdt.balanceOf(feePayer.address)).to.equal(stableBeforeClaim + expectedClaim);
    expect(await project.claimableFees(feePayer.address)).to.equal(0n);
  });

  it("keeps supply accounting valid after burning post-graduation token fees", async function () {
    const { project, adapter, issuer, feePayer } = await deployGraduationFixture();

    await project.connect(feePayer).buy(units("100"), 0);
    await project.connect(feePayer).buy(units("200"), 0);
    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(issuer).triggerGraduation();
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.executeGraduation();

    const poolId = await project.graduatedPoolId();
    const tokenFee = units("1000");
    await project.connect(feePayer).approve(await adapter.getAddress(), tokenFee);
    await adapter.connect(feePayer).setMockFees(poolId, 0, tokenFee);
    expect(await project.zeroCostBalance(await adapter.getAddress())).to.equal(tokenFee);
    const totalSupplyBefore = await project.totalSupply();
    const userSupplyBefore = await project.supplyUserTotal();

    await project.collectAndDistribute();
    expect(await project.totalSupply()).to.equal(totalSupplyBefore - tokenFee);
    expect(await project.supplyUserTotal()).to.equal(userSupplyBefore - tokenFee);
    expect(await project.zeroCostBalance(await adapter.getAddress())).to.equal(0n);
    expect(await project.zeroCostBalance(await project.getAddress())).to.equal(0n);

    await project.connect(feePayer).lockNode(await project.nodeTokenUnit());
    await network.provider.send("evm_increaseTime", [31 * DAY]);
    await network.provider.send("evm_mine");
    await expect(project.connect(feePayer).claimUnlocked()).to.emit(project, "UnlockedClaimed");
  });
});
