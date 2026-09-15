const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const VOTING_PERIOD = 60;
const TIMELOCK = 10;
const GRADUATION_DELAY = 10;

function units(value) {
  return ethers.parseUnits(value, 18);
}

async function advance(seconds) {
  await network.provider.send("evm_increaseTime", [seconds]);
  await network.provider.send("evm_mine");
}

async function deployGovernanceFixture() {
  const [issuer, platform, node, outsider, feePayer] = await ethers.getSigners();

  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();
  const CurveTable = await ethers.getContractFactory("CurveTable");
  const curve = await CurveTable.deploy(
    ethers.id("governance-fixed-policy"),
    [units("0"), units("30000000"), units("60000000"), units("300000000")],
    [units("0.001"), units("0.001"), units("0.002"), units("0.01")],
    false
  );
  const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
  const adapter = await Adapter.deploy();

  const { project } = await deploySeedXProject();
  await project.initialize({
    issuer: issuer.address,
    platformPayout: platform.address,
    stableToken: await usdt.getAddress(),
    curveTable: await curve.getAddress(),
    graduationAdapter: await adapter.getAddress(),
    altToken: ethers.ZeroAddress,
    tokenName: "SeedX Governance",
    tokenSymbol: "SDXG",
    nodeCount: 150,
    nodePrice: units("200"),
    fOpen: units("0.001"),
    nodeSaleDuration: 7 * 24 * 60 * 60,
    maxNodesPerAddress: 150,
    nodeVestingCliffDuration: 30 * 24 * 60 * 60,
    nodeVestingTotalDuration: 365 * 24 * 60 * 60,
    governanceVotingPeriod: VOTING_PERIOD,
    governanceTimelock: TIMELOCK,
    graduationMinTradingDuration: GRADUATION_DELAY,
    graduationNotice: GRADUATION_DELAY,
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
    curveParamsHash: ethers.id("governance-fixed-policy")
  });

  const nodeCost = units("30000");
  await usdt.mint(node.address, nodeCost);
  await usdt.connect(node).approve(await project.getAddress(), nodeCost);
  await project.connect(node).subscribeNode(100);
  await project.connect(node).subscribeNode(50);

  await usdt.mint(feePayer.address, units("1000"));
  await usdt.connect(feePayer).approve(await adapter.getAddress(), ethers.MaxUint256);

  return { project, usdt, adapter, issuer, platform, node, outsider, feePayer };
}

async function graduate(fixture) {
  await advance(GRADUATION_DELAY + 1);
  await fixture.project.triggerGraduation();
  await advance(GRADUATION_DELAY + 1);
  await fixture.project.executeGraduation();
  expect(await fixture.project.projectState()).to.equal(4n);
  return fixture;
}

async function createProposal(project, node, paramId, newValue) {
  const proposalId = (await project.nextProposalId()) + 1n;
  await expect(project.connect(node).createProposal(paramId, newValue))
    .to.emit(project, "ProposalCreated");
  return proposalId;
}

async function passProposals(project, node, proposalIds) {
  for (const proposalId of proposalIds) await project.connect(node).vote(proposalId, true);
  await advance(VOTING_PERIOD + 1);
  for (const proposalId of proposalIds) await project.tallyVotes(proposalId);
  await advance(TIMELOCK + 1);
}

describe("SeedXProject governance boundaries", function () {
  it("keeps snapshotted rates immutable and rejects unsupported parameter ids", async function () {
    const { project, node } = await loadFixture(deployGovernanceFixture);
    for (const [paramId, value] of [
      [1, 24_000], [2, 16_000], [3, 120_000], [0, 1], [14, 1], [255, 1]
    ]) {
      await expect(project.connect(node).createProposal(paramId, value))
        .to.be.revertedWithCustomError(project, "InvalidProposal");
    }

    expect(await project.buyFeeRate()).to.equal(20_000n);
    expect(await project.sellFeeRate()).to.equal(20_000n);
    expect(await project.profitTaxRate()).to.equal(100_000n);
    expect(await project.feeFloorBps()).to.equal(6_000n);
    expect(await project.feePlatformBps()).to.equal(1_000n);
    expect(await project.taxPolicy()).to.deep.equal([6_000n, 2_000n, 1_000n, 1_000n]);
  });

  it("governs fee/tax issuer shares while node automatically preserves the exact total", async function () {
    const { project, node } = await loadFixture(deployGovernanceFixture);
    const feeId = await createProposal(project, node, 5, 1_200);
    const taxId = await createProposal(project, node, 8, 800);
    await passProposals(project, node, [feeId, taxId]);

    await expect(project.executeProposal(feeId))
      .to.emit(project, "FeePolicyUpdated")
      .withArgs(20_000, 20_000, 100_000, 6_000, 1_800, 1_200, 1_000);
    await expect(project.executeProposal(taxId))
      .to.emit(project, "FeePolicyUpdated")
      .withArgs(20_000, 20_000, 100_000, 6_000, 2_200, 800, 1_000);

    expect(await project.feeFloorBps()).to.equal(6_000n);
    expect(await project.feeNodeBps()).to.equal(1_800n);
    expect(await project.feeIssuerBps()).to.equal(1_200n);
    expect(await project.feePlatformBps()).to.equal(1_000n);
    expect(await project.taxPolicy()).to.deep.equal([6_000n, 2_200n, 800n, 1_000n]);
  });

  it("governs fee/tax floor and platform shares while node atomically takes the remainder", async function () {
    const { project, node } = await loadFixture(deployGovernanceFixture);
    const feeFloorId = await createProposal(project, node, 4, 5_600);
    const feePlatformId = await createProposal(project, node, 6, 1_200);
    const taxFloorId = await createProposal(project, node, 7, 6_400);
    const taxPlatformId = await createProposal(project, node, 9, 800);
    await passProposals(project, node, [feeFloorId, feePlatformId, taxFloorId, taxPlatformId]);

    await expect(project.executeProposal(feeFloorId))
      .to.emit(project, "FeePolicyUpdated")
      .withArgs(20_000, 20_000, 100_000, 5_600, 2_400, 1_000, 1_000);
    await expect(project.executeProposal(feePlatformId))
      .to.emit(project, "FeePolicyUpdated")
      .withArgs(20_000, 20_000, 100_000, 5_600, 2_200, 1_000, 1_200);
    await expect(project.executeProposal(taxFloorId))
      .to.emit(project, "FeePolicyUpdated")
      .withArgs(20_000, 20_000, 100_000, 6_400, 1_600, 1_000, 1_000);
    await expect(project.executeProposal(taxPlatformId))
      .to.emit(project, "FeePolicyUpdated")
      .withArgs(20_000, 20_000, 100_000, 6_400, 1_800, 1_000, 800);

    expect([
      await project.feeFloorBps(),
      await project.feeNodeBps(),
      await project.feeIssuerBps(),
      await project.feePlatformBps()
    ]).to.deep.equal([5_600n, 2_200n, 1_000n, 1_200n]);
    expect(await project.taxPolicy()).to.deep.equal([6_400n, 1_800n, 1_000n, 800n]);
  });

  it("enforces flexible-share, ratchet, lifecycle, and 20 percent adjustment boundaries", async function () {
    const { project, node } = await loadFixture(deployGovernanceFixture);

    for (const [paramId, value] of [
      [4, 5_600], [4, 6_400], [5, 800], [5, 1_200], [6, 800], [6, 1_200],
      [7, 5_600], [7, 6_400], [8, 800], [8, 1_200], [9, 800], [9, 1_200],
      [12, 240], [13, 8], [13, 1]
    ]) {
      await createProposal(project, node, paramId, value);
    }
    for (const [paramId, value] of [
      [4, 10_001], [5, 10_001], [6, 10_001],
      [7, 10_001], [8, 10_001], [9, 10_001], [12, 99], [12, 2_001],
      [13, 0], [13, 10], [13, 11], [14, 1_000]
    ]) {
      await expect(project.connect(node).createProposal(paramId, value))
        .to.be.revertedWithCustomError(project, "InvalidProposal");
    }
    for (const [paramId, value] of [
      [4, 5_599], [4, 6_401], [5, 799], [5, 1_201], [6, 799], [6, 1_201],
      [7, 5_599], [7, 6_401], [8, 799], [8, 1_201], [9, 799], [9, 1_201],
      [12, 241]
    ]) {
      await expect(project.connect(node).createProposal(paramId, value))
        .to.be.revertedWithCustomError(project, "AdjustmentTooLarge");
    }
    for (const paramId of [10, 11]) {
      await expect(project.connect(node).createProposal(paramId, 2_500))
        .to.be.revertedWithCustomError(project, "InvalidProposal");
    }
  });

  it("governs LP parameters 10/11 only after graduation and distributes the resulting 50/30/20 split", async function () {
    const fixture = await graduate(await loadFixture(deployGovernanceFixture));
    const { project, usdt, adapter, issuer, platform, node, feePayer } = fixture;
    await expect(project.connect(node).createProposal(13, 8))
      .to.be.revertedWithCustomError(project, "InvalidProposal");
    await expect(project.connect(node).createProposal(14, 1_000))
      .to.be.revertedWithCustomError(project, "InvalidProposal");
    const creatorId = await createProposal(project, node, 10, 3_000);
    const platformId = await createProposal(project, node, 11, 2_000);
    await passProposals(project, node, [creatorId, platformId]);
    await project.executeProposal(creatorId);
    await project.executeProposal(platformId);

    const stableFees = units("100");
    await adapter.connect(feePayer).setMockFees(await project.graduatedPoolId(), stableFees, 0);
    await expect(project.collectAndDistribute())
      .to.emit(project, "LPFeeDistributed")
      .withArgs(0, stableFees, units("50"), units("30"), units("20"));
    expect(await project.claimableFees(issuer.address)).to.equal(units("30"));
    expect(await project.claimableFees(platform.address)).to.equal(units("20"));

    const nodeClaimable = await project.claimableFees(node.address);
    const nodeBalanceBefore = await usdt.balanceOf(node.address);
    await project.connect(node).claimFees();
    expect(await usdt.balanceOf(node.address)).to.equal(nodeBalanceBefore + nodeClaimable);
  });

  it("enforces proposal lifecycle, timelock, and one-shot execution with an allowed parameter", async function () {
    const { project, node } = await loadFixture(deployGovernanceFixture);
    await expect(project.connect(node).vote(999, true)).to.be.revertedWithCustomError(project, "InvalidProposal");
    await expect(project.tallyVotes(999)).to.be.revertedWithCustomError(project, "InvalidProposal");
    await expect(project.executeProposal(999)).to.be.revertedWithCustomError(project, "InvalidProposal");

    const failedId = await createProposal(project, node, 5, 1_200);
    await expect(project.tallyVotes(failedId)).to.be.revertedWithCustomError(project, "VotingStillActive");
    await advance(VOTING_PERIOD + 1);
    await project.tallyVotes(failedId);
    await expect(project.executeProposal(failedId)).to.be.revertedWithCustomError(project, "ProposalNotPassed");

    const passedId = await createProposal(project, node, 8, 1_200);
    await project.connect(node).vote(passedId, true);
    await advance(VOTING_PERIOD + 1);
    await project.tallyVotes(passedId);
    await expect(project.executeProposal(passedId)).to.be.revertedWithCustomError(project, "TimelockNotReady");
    await advance(TIMELOCK + 1);
    await expect(project.executeProposal(passedId)).to.emit(project, "ProposalExecuted");
    await expect(project.executeProposal(passedId)).to.be.revertedWithCustomError(project, "InvalidProposal");
  });

  it("revalidates a derived node change at execution and rejects a stale proposal", async function () {
    const { project, node } = await loadFixture(deployGovernanceFixture);
    const lowerFloorId = await createProposal(project, node, 4, 5_600);
    const raiseFloorId = await createProposal(project, node, 4, 6_400);
    await passProposals(project, node, [lowerFloorId, raiseFloorId]);

    await project.executeProposal(lowerFloorId);
    expect(await project.feeNodeBps()).to.equal(2_400n);
    // floor 5600 -> 6400 is within 20%, but node 2400 -> 1600 is not.
    await expect(project.executeProposal(raiseFloorId))
      .to.be.revertedWithCustomError(project, "AdjustmentTooLarge");
    expect((await project.proposals(raiseFloorId)).executed).to.equal(false);
  });
});
