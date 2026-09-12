const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;

function units(value) {
  return ethers.parseUnits(value, 18);
}

function parsedEvent(receipt, contract, eventName) {
  return receipt.logs
    .map((log) => {
      try {
        return contract.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event) => event?.name === eventName);
}

async function deployNodeFixture(configOverrides = {}, subscriptionWalletCount = 50) {
  const [issuer, platform, node, user, donor] = await ethers.getSigners();

  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();
  const alt = await USDT.deploy();

  const CurveTable = await ethers.getContractFactory("CurveTable");
  const curve = await CurveTable.deploy(
    ethers.keccak256(ethers.toUtf8Bytes("standard")),
    [units("0"), units("30000000"), units("60000000"), units("300000000")],
    [units("0.001"), units("0.001"), units("0.002"), units("0.01")],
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
    altToken: await alt.getAddress(),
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
    altTokenPerNode: units("10"),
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

  const wallets = subscriptionWalletCount === 0 ? [] : [node];
  for (let i = 1; i < subscriptionWalletCount; i++) {
    wallets.push(ethers.Wallet.createRandom().connect(ethers.provider));
  }
  for (const wallet of wallets) {
    await network.provider.send("hardhat_setBalance", [wallet.address, "0x1000000000000000000"]);
    await usdt.mint(wallet.address, units("1000"));
    await usdt.connect(wallet).approve(await project.getAddress(), ethers.MaxUint256);
    await alt.mint(wallet.address, units("1000"));
    await alt.connect(wallet).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(wallet).subscribeNode(3);
  }

  await usdt.mint(user.address, units("1000000"));
  await usdt.connect(user).approve(await project.getAddress(), ethers.MaxUint256);

  return { project, usdt, alt, node, user, donor, config };
}

describe("SeedXProject node release and active lock", function () {
  it("uses the frozen vesting durations at exact cliff and total boundaries", async function () {
    const cliff = 1_000;
    const total = 10_000;
    const { project, node } = await deployNodeFixture({
      nodeVestingCliffDuration: cliff,
      nodeVestingTotalDuration: total
    });
    const start = Number(await project.presaleLockStart());
    const nodeInfo = await project.nodes(node.address);
    const altLocked = await project.altTokenLocked(node.address);

    for (const [elapsed, expected] of [
      [cliff - 1, 0n],
      [cliff, 0n],
      [cliff + 1, nodeInfo.totalLocked / BigInt(total - cliff)],
      [(cliff + total) / 2, nodeInfo.totalLocked / 2n],
      [total - 1, nodeInfo.totalLocked * BigInt(total - cliff - 1) / BigInt(total - cliff)],
      [total, nodeInfo.totalLocked]
    ]) {
      await network.provider.send("evm_setNextBlockTimestamp", [start + elapsed]);
      await network.provider.send("evm_mine");
      expect(await project.claimableUnlocked(node.address), `elapsed=${elapsed}`).to.equal(expected);
      expect(await project.claimableAltToken(node.address), `alt elapsed=${elapsed}`)
        .to.equal(altLocked * expected / nodeInfo.totalLocked);
    }

    await expect(project.connect(node).claimUnlocked())
      .to.emit(project, "UnlockedClaimed")
      .withArgs(node.address, nodeInfo.totalLocked, 0);
  });

  it("rejects claim during cliff and releases linearly after cliff", async function () {
    const { project, alt, node } = await deployNodeFixture();

    await network.provider.send("evm_increaseTime", [29 * DAY]);
    await network.provider.send("evm_mine");
    expect(await project.claimableUnlocked(node.address)).to.equal(0n);
    await expect(project.connect(node).claimUnlocked()).to.be.revertedWithCustomError(project, "NothingToClaim");

    await network.provider.send("evm_increaseTime", [31 * DAY]);
    await network.provider.send("evm_mine");

    const claimable = await project.claimableUnlocked(node.address);
    expect(claimable).to.be.gt(0n);

    await expect(project.connect(node).claimUnlocked()).to.emit(project, "UnlockedClaimed");
    expect(await project.balanceOf(node.address)).to.be.gte(claimable);
    expect(await project.costBasis(node.address)).to.be.gt(0n);
    await expect(project.connect(node).claimAltToken()).to.emit(project, "AltTokenClaimed");
    expect(await alt.balanceOf(node.address)).to.be.gt(units("970"));
  });

  it("moves cost basis into and out of the active-node category", async function () {
    const { project, user, donor } = await deployNodeFixture();

    await project.connect(user).buy(units("250"), 0);
    await project.connect(user).buy(units("10"), 0);
    const zeroAmount = units("50000");
    await project.connect(user).transfer(donor.address, zeroAmount);
    await project.connect(donor).transfer(user.address, zeroAmount);
    const balance = await project.balanceOf(user.address);
    const basis = await project.costBasis(user.address);
    expect(await project.zeroCostBalance(user.address)).to.equal(zeroAmount);

    await project.connect(user).lockNode(balance);

    expect(await project.balanceOf(user.address)).to.equal(0n);
    expect(await project.costBasis(user.address)).to.equal(0n);
    expect(await project.zeroCostBalance(user.address)).to.equal(0n);
    expect(await project.nodeCostBasisTotal(user.address)).to.equal(basis);
    expect(await project.supplyNode()).to.be.gt(units("30000000"));

    await network.provider.send("evm_increaseTime", [60 * DAY]);
    await network.provider.send("evm_mine");
    const firstReceipt = await (await project.connect(user).claimUnlocked()).wait();
    const firstClaim = parsedEvent(firstReceipt, project, "UnlockedClaimed").args.tokenAmount;
    expect(firstClaim).to.be.lt(zeroAmount);
    expect(await project.zeroCostBalance(user.address)).to.equal(firstClaim);
    expect(await project.costBasis(user.address)).to.equal(0n);

    await network.provider.send("evm_increaseTime", [60 * DAY]);
    await network.provider.send("evm_mine");
    await project.connect(user).claimUnlocked();
    const nodeAfterCrossing = await project.nodes(user.address);
    const cumulativePaidClaimed = nodeAfterCrossing.claimed - zeroAmount;
    const expectedClaimedCost = basis * cumulativePaidClaimed / (balance - zeroAmount);
    expect(cumulativePaidClaimed).to.be.gt(0n);
    expect(await project.zeroCostBalance(user.address)).to.equal(zeroAmount);
    expect(await project.costBasis(user.address)).to.equal(expectedClaimedCost);
    expect(await project.nodeCostBasisClaimed(user.address)).to.equal(expectedClaimedCost);

    await network.provider.send("evm_increaseTime", [246 * DAY]);
    await network.provider.send("evm_mine");
    await project.connect(user).claimUnlocked();
    expect(await project.balanceOf(user.address)).to.equal(balance);
    expect(await project.zeroCostBalance(user.address)).to.equal(zeroAmount);
    expect(await project.costBasis(user.address)).to.equal(basis);
    expect(await project.nodeCostBasisClaimed(user.address)).to.equal(basis);
  });

  it("releases an all-zero-cost active node without creating paid cost", async function () {
    const { project, user, donor } = await deployNodeFixture();

    await project.connect(user).buy(units("250"), 0);
    await project.connect(user).buy(units("10"), 0);
    const balance = await project.balanceOf(user.address);
    await project.connect(user).transfer(donor.address, balance);
    await project.connect(donor).transfer(user.address, balance);
    expect(await project.costBasis(user.address)).to.equal(0n);
    expect(await project.zeroCostBalance(user.address)).to.equal(balance);

    await project.connect(user).lockNode(balance);
    expect(await project.nodeCostBasisTotal(user.address)).to.equal(0n);

    await network.provider.send("evm_increaseTime", [365 * DAY]);
    await network.provider.send("evm_mine");
    await project.connect(user).claimUnlocked();

    expect(await project.balanceOf(user.address)).to.equal(balance);
    expect(await project.zeroCostBalance(user.address)).to.equal(balance);
    expect(await project.costBasis(user.address)).to.equal(0n);
    expect(await project.nodeCostBasisClaimed(user.address)).to.equal(0n);
  });

  it("prevents active lock below one node unit", async function () {
    const { project, user } = await deployNodeFixture();

    await project.connect(user).buy(units("10"), 0);
    const nodeUnit = await project.nodeTokenUnit();
    await expect(project.connect(user).lockNode(nodeUnit - 1n))
      .to.be.revertedWithCustomError(project, "NodeAmountTooSmall");
  });

  it("preserves exact accounting and applies active-lock vesting at every boundary", async function () {
    const cliff = 1_000;
    const total = 10_000;
    const { project, usdt, user, donor } = await deployNodeFixture({
      nodeVestingCliffDuration: cliff,
      nodeVestingTotalDuration: total
    });
    await project.connect(user).buy(units("250"), 0);
    await project.connect(user).buy(units("10"), 0);

    const nodeUnit = await project.nodeTokenUnit();
    const balanceBefore = await project.balanceOf(user.address);
    const userSupplyBefore = await project.supplyUserTotal();
    const nodeSupplyBefore = await project.supplyNode();
    const totalSupplyBefore = await project.totalSupply();
    const pledgedSupplyBefore = await project.supplyPledged();
    const floorPoolBefore = await project.floorPool();
    const reserveBefore = await project.reserveCash();
    const costBasisBefore = await project.costBasis(user.address);
    const zeroCostBefore = await project.zeroCostBalance(user.address);

    const lockReceipt = await (await project.connect(user).lockNode(nodeUnit)).wait();
    const lockEvent = parsedEvent(lockReceipt, project, "NodeLocked");
    const lockBlock = await ethers.provider.getBlock(lockReceipt.blockNumber);
    expect(lockEvent.args.user).to.equal(user.address);
    expect(lockEvent.args.amount).to.equal(nodeUnit);

    const position = await project.nodes(user.address);
    expect(position.totalLocked).to.equal(nodeUnit);
    expect(position.claimed).to.equal(0n);
    expect(position.lockStart).to.equal(lockBlock.timestamp);
    expect(position.isPresaleNode).to.equal(false);
    expect(await project.balanceOf(user.address)).to.equal(balanceBefore - nodeUnit);
    expect(await project.supplyUserTotal()).to.equal(userSupplyBefore - nodeUnit);
    expect(await project.supplyNode()).to.equal(nodeSupplyBefore + nodeUnit);
    expect(await project.totalSupply()).to.equal(totalSupplyBefore);
    expect(await project.totalSupply() - await project.supplyPledged())
      .to.equal(totalSupplyBefore - pledgedSupplyBefore);
    expect(await project.floorPool()).to.equal(floorPoolBefore);
    expect(await project.reserveCash()).to.equal(reserveBefore);
    expect(await project.costBasis(user.address) + await project.nodeCostBasisTotal(user.address))
      .to.equal(costBasisBefore);
    expect(await project.zeroCostBalance(user.address)).to.equal(0n);
    expect(zeroCostBefore).to.equal(0n);

    for (const [elapsed, expected] of [
      [cliff - 1, 0n],
      [cliff, 0n],
      [cliff + 1, nodeUnit / BigInt(total - cliff)],
      [(cliff + total) / 2, nodeUnit / 2n]
    ]) {
      await network.provider.send("evm_setNextBlockTimestamp", [Number(position.lockStart) + elapsed]);
      await network.provider.send("evm_mine");
      expect(await project.claimableUnlocked(user.address), `active elapsed=${elapsed}`).to.equal(expected);
    }

    const partialReceipt = await (await project.connect(user).claimUnlocked()).wait();
    const partial = parsedEvent(partialReceipt, project, "UnlockedClaimed").args.tokenAmount;
    const partialBlock = await ethers.provider.getBlock(partialReceipt.blockNumber);
    const expectedPartial = nodeUnit
      * BigInt(partialBlock.timestamp - Number(position.lockStart) - cliff)
      / BigInt(total - cliff);
    expect(partial).to.equal(expectedPartial);
    expect((await project.nodes(user.address)).claimed).to.equal(partial);
    expect(await project.supplyNode()).to.equal(nodeSupplyBefore + nodeUnit - partial);

    const transferable = partial / 4n;
    await project.connect(user).transfer(donor.address, transferable);
    expect(await project.balanceOf(donor.address)).to.equal(transferable);

    const sellAmount = partial / 4n;
    const stableBeforeSell = await usdt.balanceOf(user.address);
    await project.connect(user).sell(sellAmount, 0);
    expect(await usdt.balanceOf(user.address)).to.be.gt(stableBeforeSell);

    await network.provider.send("evm_setNextBlockTimestamp", [Number(position.lockStart) + total]);
    const finalReceipt = await (await project.connect(user).claimUnlocked()).wait();
    const finalRelease = parsedEvent(finalReceipt, project, "UnlockedClaimed").args.tokenAmount;
    expect(finalRelease).to.equal(nodeUnit - partial);
    const finalPosition = await project.nodes(user.address);
    expect(finalPosition.claimed).to.equal(finalPosition.totalLocked);
    expect(await project.claimableUnlocked(user.address)).to.equal(0n);
  });

  it("rejects active locks in NodeSale, LaunchFailed, and Graduating states", async function () {
    const unlaunched = await deployNodeFixture({ nodeSaleDuration: 1 }, 0);
    const unlaunchedNodeUnit = await unlaunched.project.nodeTokenUnit();
    await expect(unlaunched.project.connect(unlaunched.user).lockNode(unlaunchedNodeUnit))
      .to.be.revertedWithCustomError(unlaunched.project, "InvalidState");

    const latest = await ethers.provider.getBlock("latest");
    await network.provider.send("evm_setNextBlockTimestamp", [
      Math.max(Number(await unlaunched.project.nodeSaleDeadline()) + 1, latest.timestamp + 1)
    ]);
    await network.provider.send("evm_mine");
    await unlaunched.project.markLaunchFailed();
    await expect(unlaunched.project.connect(unlaunched.user).lockNode(unlaunchedNodeUnit))
      .to.be.revertedWithCustomError(unlaunched.project, "InvalidState");

    const graduating = await deployNodeFixture();
    await graduating.project.connect(graduating.user).buy(units("100"), 0);
    await graduating.project.connect(graduating.user).buy(units("10"), 0);
    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    await graduating.project.triggerGraduation();
    await expect(
      graduating.project.connect(graduating.user).lockNode(await graduating.project.nodeTokenUnit())
    ).to.be.revertedWithCustomError(graduating.project, "InvalidState");
  });

  it("rejects active locks above the wallet balance and duplicate active locks", async function () {
    const { project, user } = await deployNodeFixture();
    const nodeUnit = await project.nodeTokenUnit();

    await expect(project.connect(user).lockNode(nodeUnit))
      .to.be.revertedWithCustomError(project, "InvalidTradeAmount");

    await project.connect(user).buy(units("250"), 0);
    await project.connect(user).buy(units("10"), 0);
    await project.connect(user).lockNode(nodeUnit);
    await expect(project.connect(user).lockNode(nodeUnit))
      .to.be.revertedWithCustomError(project, "ExistingNode");
  });

  it("allows a fully released active node to relock with a fresh position", async function () {
    const { project, user, config } = await deployNodeFixture();
    await project.connect(user).buy(units("250"), 0);
    await project.connect(user).buy(units("10"), 0);
    const nodeUnit = await project.nodeTokenUnit();

    const supplyNodeBeforeFirstLock = await project.supplyNode();
    const firstLockReceipt = await (await project.connect(user).lockNode(nodeUnit)).wait();
    const firstLockBlock = await ethers.provider.getBlock(firstLockReceipt.blockNumber);
    const firstPosition = await project.nodes(user.address);
    expect(firstPosition.totalLocked).to.equal(nodeUnit);
    expect(firstPosition.claimed).to.equal(0n);
    expect(firstPosition.lockStart).to.equal(firstLockBlock.timestamp);
    expect(firstPosition.isPresaleNode).to.equal(false);
    expect(await project.supplyNode()).to.equal(supplyNodeBeforeFirstLock + nodeUnit);

    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(firstPosition.lockStart) + config.nodeVestingTotalDuration
    ]);
    await project.connect(user).claimUnlocked();
    const releasedPosition = await project.nodes(user.address);
    expect(releasedPosition.claimed).to.equal(releasedPosition.totalLocked);
    expect(await project.supplyNode()).to.equal(supplyNodeBeforeFirstLock);

    const supplyUserBeforeRelock = await project.supplyUserTotal();
    const relockReceipt = await (await project.connect(user).lockNode(nodeUnit)).wait();
    const relockBlock = await ethers.provider.getBlock(relockReceipt.blockNumber);
    const relockedPosition = await project.nodes(user.address);
    expect(relockedPosition.totalLocked).to.equal(nodeUnit);
    expect(relockedPosition.claimed).to.equal(0n);
    expect(relockedPosition.lockStart).to.equal(relockBlock.timestamp);
    expect(relockedPosition.lockStart).to.be.gt(firstPosition.lockStart);
    expect(relockedPosition.isPresaleNode).to.equal(false);
    expect(await project.supplyNode()).to.equal(supplyNodeBeforeFirstLock + nodeUnit);
    expect(await project.supplyUserTotal()).to.equal(supplyUserBeforeRelock - nodeUnit);
    expect(await project.totalSupply()).to.equal(
      await project.supplyUserTotal() + await project.supplyNode() + await project.supplyPledged()
    );
  });

  it("requires presale Alt Token to be claimed before relocking", async function () {
    const { project, node } = await deployNodeFixture();

    await network.provider.send("evm_increaseTime", [365 * DAY]);
    await network.provider.send("evm_mine");
    await project.connect(node).claimUnlocked();

    const nodeUnit = await project.nodeTokenUnit();
    expect(await project.claimableAltToken(node.address)).to.equal(units("30"));
    await expect(project.connect(node).lockNode(nodeUnit))
      .to.be.revertedWithCustomError(project, "ExistingNode");

    await project.connect(node).claimAltToken();
    expect(await project.altTokenClaimed(node.address)).to.equal(await project.altTokenLocked(node.address));
    await expect(project.connect(node).lockNode(nodeUnit)).to.emit(project, "NodeLocked");
  });

  it("allows active-node locks initiated by deployed contracts", async function () {
    const { project, node } = await deployNodeFixture();
    await network.provider.send("evm_increaseTime", [365 * DAY]);
    await network.provider.send("evm_mine");
    await project.connect(node).claimUnlocked();

    const Caller = await ethers.getContractFactory("ContractCaller");
    const caller = await Caller.deploy();
    const nodeUnit = await project.nodeTokenUnit();
    await project.connect(node).transfer(await caller.getAddress(), nodeUnit);

    await expect(caller.callTarget(
      await project.getAddress(),
      project.interface.encodeFunctionData("lockNode", [nodeUnit])
    )).to.emit(project, "NodeLocked").withArgs(await caller.getAddress(), nodeUnit);

    const locked = await project.nodes(await caller.getAddress());
    expect(locked.totalLocked).to.equal(nodeUnit);
  });
});
