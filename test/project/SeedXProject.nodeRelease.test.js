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

async function deployNodeFixture(configOverrides = {}) {
  const [issuer, platform, node, user, donor] = await ethers.getSigners();

  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();
  const alt = await USDT.deploy();

  const CurveTable = await ethers.getContractFactory("CurveTable");
  const curve = await CurveTable.deploy(
    ethers.keccak256(ethers.toUtf8Bytes("standard")),
    [units("0"), units("10000000"), units("20000000"), units("100000000")],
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
    nodeCount: 100,
    nodePrice: units("100"),
    fOpen: units("0.001"),
    nodeSaleDuration: 7 * DAY,
    maxNodePurchaseBps: 200,
    maxSingleTradeBps: 100,
    nodeVestingCliffDuration: 30 * DAY,
    nodeVestingTotalDuration: 365 * DAY,
    governanceVotingPeriod: 7 * DAY,
    governanceTimelock: DAY,
    graduationMinTradingDuration: 180 * DAY,
    graduationNotice: 7 * DAY,
    graduationVolumeWindow: 30 * DAY,
    altTokenPerNode: units("10"),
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
    curveParamsHash: ethers.keccak256(ethers.toUtf8Bytes("standard")),
    ...configOverrides
  };
  const { project } = await deploySeedXProject();
  await project.initialize(config);

  const wallets = [node];
  for (let i = 1; i < 50; i++) wallets.push(ethers.Wallet.createRandom().connect(ethers.provider));
  for (const wallet of wallets) {
    await network.provider.send("hardhat_setBalance", [wallet.address, "0x1000000000000000000"]);
    await usdt.mint(wallet.address, units("1000"));
    await usdt.connect(wallet).approve(await project.getAddress(), ethers.MaxUint256);
    await alt.mint(wallet.address, units("1000"));
    await alt.connect(wallet).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(wallet).subscribeNode(2);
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
    expect(await alt.balanceOf(node.address)).to.be.gt(units("980"));
  });

  it("moves cost basis into and out of the active-node category", async function () {
    const { project, user, donor } = await deployNodeFixture();

    await project.connect(user).buy(units("100"), 0);
    await project.connect(user).buy(units("10"), 0);
    const zeroAmount = units("20000");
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
    expect(await project.supplyNode()).to.be.gt(units("10000000"));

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

    await project.connect(user).buy(units("100"), 0);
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
    await expect(project.connect(user).lockNode(1)).to.be.revertedWithCustomError(project, "NodeAmountTooSmall");
  });

  it("requires presale Alt Token to be claimed before relocking", async function () {
    const { project, node } = await deployNodeFixture();

    await network.provider.send("evm_increaseTime", [365 * DAY]);
    await network.provider.send("evm_mine");
    await project.connect(node).claimUnlocked();

    const nodeUnit = await project.nodeTokenUnit();
    expect(await project.claimableAltToken(node.address)).to.equal(units("20"));
    await expect(project.connect(node).lockNode(nodeUnit))
      .to.be.revertedWithCustomError(project, "ExistingNode");

    await project.connect(node).claimAltToken();
    expect(await project.altTokenClaimed(node.address)).to.equal(await project.altTokenLocked(node.address));
    await expect(project.connect(node).lockNode(nodeUnit)).to.emit(project, "NodeLocked");
  });

  it("rejects active-node locks initiated by deployed contracts", async function () {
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
    )).to.be.revertedWithCustomError(project, "InvalidConfig");
  });
});
