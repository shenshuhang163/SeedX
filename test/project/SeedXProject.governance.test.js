const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;

function units(value) {
  return ethers.parseUnits(value, 18);
}

async function deployGovernanceFixture(configOverrides = {}) {
  const [issuer, platform, node, outsider] = await ethers.getSigners();

  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();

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

  const nodeWallets = [node];
  for (let i = 1; i < 50; i++) nodeWallets.push(ethers.Wallet.createRandom().connect(ethers.provider));
  for (const wallet of nodeWallets) {
    await network.provider.send("hardhat_setBalance", [wallet.address, "0x1000000000000000000"]);
    await usdt.mint(wallet.address, units("1000"));
    await usdt.connect(wallet).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(wallet).subscribeNode(3);
  }

  await usdt.mint(outsider.address, units("1000"));
  await usdt.connect(outsider).approve(await project.getAddress(), ethers.MaxUint256);

  return { project, usdt, issuer, node, outsider, nodeWallets };
}

describe("SeedXProject governance", function () {
  it("allows full nodes to update the flexible fee issuer share after vote and timelock", async function () {
    const { project, node, nodeWallets } = await deployGovernanceFixture();

    await expect(project.connect(node).createProposal(5, 1_200))
      .to.emit(project, "ProposalCreated");

    await expect(project.connect(node).vote(1, true))
      .to.emit(project, "VoteCast")
      .withArgs(1, node.address, true, units("600000"));
    for (const voter of nodeWallets.slice(1, 26)) {
      await project.connect(voter).vote(1, true);
    }

    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");

    await expect(project.tallyVotes(1))
      .to.emit(project, "ProposalTallied");

    await expect(project.executeProposal(1)).to.be.revertedWithCustomError(project, "TimelockNotReady");

    await network.provider.send("evm_increaseTime", [DAY + 1]);
    await network.provider.send("evm_mine");

    await expect(project.executeProposal(1))
      .to.emit(project, "ProposalExecuted");

    expect(await project.feeIssuerBps()).to.equal(1_200n);
    expect(await project.feeNodeBps()).to.equal(1_800n);
    expect(await project.feeFloorBps()).to.equal(6_000n);
    expect(await project.feePlatformBps()).to.equal(1_000n);
  });

  it("治理可调整棘轮阈值 (paramId 12, R2)", async function () {
    const { project, node, nodeWallets } = await deployGovernanceFixture();

    // initialize 写入的默认值
    expect(await project.ratchetThresholdBps()).to.equal(200);

    // 240 = 200 × 1.2，正好落在单次 20% 幅度上限内
    await project.connect(node).createProposal(12, 240);
    await project.connect(node).vote(1, true);
    for (const voter of nodeWallets.slice(1, 26)) {
      await project.connect(voter).vote(1, true);
    }
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.tallyVotes(1);
    await network.provider.send("evm_increaseTime", [DAY + 1]);
    await network.provider.send("evm_mine");

    await expect(project.executeProposal(1))
      .to.emit(project, "RatchetThresholdUpdated")
      .withArgs(200, 240);

    expect(await project.ratchetThresholdBps()).to.equal(240);
  });

  it("棘轮阈值受上下界与单次调整幅度双重约束", async function () {
    const { project, node } = await deployGovernanceFixture();

    // 低于下界 1%（100 bps）
    await expect(project.connect(node).createProposal(12, 99))
      .to.be.revertedWithCustomError(project, "InvalidProposal");

    // 高于上界 20%（2000 bps）
    await expect(project.connect(node).createProposal(12, 2_001))
      .to.be.revertedWithCustomError(project, "InvalidProposal");

    // 界内但单次调整超过当前值的 20%（200 → 241）
    await expect(project.connect(node).createProposal(12, 241))
      .to.be.revertedWithCustomError(project, "AdjustmentTooLarge");
  });

  it("allows trading-state governance to shorten graduation duration while turnover remains fixed", async function () {
    const { project, issuer, node, nodeWallets } = await deployGovernanceFixture();
    const nextDuration = 29 * DAY;

    await project.connect(node).createProposal(13, nextDuration);
    await expect(project.connect(node).createProposal(14, 1_200))
      .to.be.revertedWithCustomError(project, "InvalidProposal");
    await project.connect(node).vote(1, true);
    for (const voter of nodeWallets.slice(1, 26)) {
      await project.connect(voter).vote(1, true);
    }
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.tallyVotes(1);
    await network.provider.send("evm_increaseTime", [DAY + 1]);
    await network.provider.send("evm_mine");

    await expect(project.executeProposal(1))
      .to.emit(project, "ProposalExecuted");

    const graduationConfig = await project.graduationConfig();
    expect(graduationConfig.minTradingDuration).to.equal(nextDuration);
    expect(graduationConfig.turnoverThresholdBps).to.equal(1_000n);
    expect(graduationConfig.volumeWindow).to.equal(30 * DAY);

    const tradingStartedAt = await project.tradingStartedAt();
    await network.provider.send("evm_setNextBlockTimestamp", [Number(tradingStartedAt) + nextDuration]);
    await expect(project.connect(issuer).triggerGraduation())
      .to.emit(project, "GraduationAnnounced");
    const graduationBlock = await ethers.provider.getBlock("latest");
    expect(BigInt(graduationBlock.timestamp)).to.be.lessThan(tradingStartedAt + BigInt(180 * DAY));
  });

  it("rejects non-node proposal and overlarge parameter adjustment", async function () {
    const { project, outsider, node } = await deployGovernanceFixture();

    await expect(project.connect(outsider).createProposal(5, 1_200)).to.be.revertedWithCustomError(project, "NotFullNode");
    await expect(project.connect(node).createProposal(5, 1_201)).to.be.revertedWithCustomError(project, "AdjustmentTooLarge");
  });

  it("rejects governance of platform-snapshotted rates and unsupported parameter ids", async function () {
    const { project, node } = await deployGovernanceFixture();

    for (const [paramId, value] of [
      [1, 20_000], [2, 20_000], [3, 100_000], [0, 1], [14, 1], [255, 1]
    ]) {
      await expect(project.connect(node).createProposal(paramId, value))
        .to.be.revertedWithCustomError(project, "InvalidProposal");
    }
  });

  it("allows voters to recast votes", async function () {
    const { project, node } = await deployGovernanceFixture();

    await project.connect(node).createProposal(8, 1_200);
    await project.connect(node).vote(1, true);
    await project.connect(node).vote(1, false);

    const proposal = await project.proposals(1);
    expect(proposal.yesVotes).to.equal(0n);
    expect(proposal.noVotes).to.equal(units("600000"));
  });

  it("prevents voted node tokens from being released and counted again during the same proposal", async function () {
    const { project, node } = await deployGovernanceFixture();

    await network.provider.send("evm_increaseTime", [365 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(node).createProposal(5, 1_200);
    await project.connect(node).vote(1, true);

    await expect(project.connect(node).claimUnlocked())
      .to.be.revertedWithCustomError(project, "VotingStillActive");

    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await expect(project.connect(node).claimUnlocked()).to.emit(project, "UnlockedClaimed");
  });

  it("excludes node positions created after the proposal snapshot", async function () {
    const { project, outsider, node } = await deployGovernanceFixture();
    const nodeUnit = await project.nodeTokenUnit();

    await project.connect(outsider).buy(units("250"), 0);
    await project.connect(outsider).buy(units("10"), 0);
    await project.connect(node).createProposal(5, 1_200);
    await project.connect(outsider).lockNode(nodeUnit);

    await expect(project.connect(outsider).vote(1, true))
      .to.be.revertedWithCustomError(project, "NoVotingPower");
  });

  it("gives an active lock voting power only for later proposals and removes full-node status after release", async function () {
    const { project, outsider, node } = await deployGovernanceFixture();
    const nodeUnit = await project.nodeTokenUnit();

    await project.connect(outsider).buy(units("250"), 0);
    await project.connect(outsider).buy(units("10"), 0);
    await project.connect(node).createProposal(5, 1_200);
    await project.connect(outsider).lockNode(nodeUnit);

    await expect(project.connect(outsider).vote(1, true))
      .to.be.revertedWithCustomError(project, "NoVotingPower");

    await expect(project.connect(outsider).createProposal(8, 1_200))
      .to.emit(project, "ProposalCreated");
    await expect(project.connect(outsider).vote(2, true))
      .to.emit(project, "VoteCast")
      .withArgs(2, outsider.address, true, nodeUnit);

    await network.provider.send("evm_increaseTime", [30 * DAY + 1]);
    await network.provider.send("evm_mine");
    await expect(project.connect(outsider).claimUnlocked())
      .to.emit(project, "UnlockedClaimed");
    const position = await project.nodes(outsider.address);
    expect(position.totalLocked - position.claimed).to.be.lt(nodeUnit);
    await expect(project.connect(outsider).createProposal(12, 240))
      .to.be.revertedWithCustomError(project, "NotFullNode");
  });
});
