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

async function deployGovernanceFixture(configOverrides = {}) {
  const [issuer, platform, node, outsider, feePayer] = await ethers.getSigners();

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
    altTokenPerNode: 0,
    buyFeeRate: 20_000,
    sellFeeRate: 20_000,
    profitTaxRate: 100_000,
    minSingleBuy: units("1"),
    feeFloorBps: 7_000,
    feeNodeBps: 1_500,
    feeIssuerBps: 750,
    feePlatformBps: 750,
    taxFloorBps: 7_000,
    taxNodeBps: 1_500,
    taxIssuerBps: 750,
    taxPlatformBps: 750,
    curveParamsHash: ethers.keccak256(ethers.toUtf8Bytes("standard")),
    ...configOverrides
  };

  const { project } = await deploySeedXProject();
  await project.initialize(config);

  const nodeCost = config.nodePrice * BigInt(config.nodeCount);
  await usdt.mint(node.address, nodeCost);
  await usdt.connect(node).approve(await project.getAddress(), nodeCost);
  await project.connect(node).subscribeNode(100);
  await project.connect(node).subscribeNode(config.nodeCount - 100);

  await usdt.mint(feePayer.address, units("1000"));
  await usdt.connect(feePayer).approve(await adapter.getAddress(), ethers.MaxUint256);

  return { project, usdt, adapter, issuer, platform, node, outsider, feePayer };
}

async function graduate(fixture) {
  const { project } = fixture;
  await advance(GRADUATION_DELAY + 1);
  await project.triggerGraduation();
  await advance(GRADUATION_DELAY + 1);
  await project.executeGraduation();
  expect(await project.projectState()).to.equal(4n);
  return fixture;
}

async function createProposal(project, node, paramId, newValue) {
  const proposalId = (await project.nextProposalId()) + 1n;
  await expect(project.connect(node).createProposal(paramId, newValue))
    .to.emit(project, "ProposalCreated");
  return proposalId;
}

async function expectInvalidProposal(project, node, paramId, newValue) {
  await expect(project.connect(node).createProposal(paramId, newValue))
    .to.be.revertedWithCustomError(project, "InvalidProposal");
}

async function expectAdjustmentTooLarge(project, node, paramId, newValue) {
  await expect(project.connect(node).createProposal(paramId, newValue))
    .to.be.revertedWithCustomError(project, "AdjustmentTooLarge");
}

async function deployRateMinimumFixture() {
  return deployGovernanceFixture({ buyFeeRate: 100, sellFeeRate: 100, profitTaxRate: 0 });
}

async function deployRateMaximumFixture() {
  return deployGovernanceFixture({ buyFeeRate: 50_000, sellFeeRate: 50_000, profitTaxRate: 300_000 });
}

async function deployFeeFloorMinimumFixture() {
  return deployGovernanceFixture({
    feeFloorBps: 5_000,
    feeNodeBps: 3_500,
    feeIssuerBps: 750,
    feePlatformBps: 750
  });
}

async function deployFeeFloorMaximumFixture() {
  return deployGovernanceFixture({
    feeFloorBps: 9_999,
    feeNodeBps: 0,
    feeIssuerBps: 1,
    feePlatformBps: 0
  });
}

async function deployFeeIssuerMinimumFixture() {
  return deployGovernanceFixture({
    feeFloorBps: 7_000,
    feeNodeBps: 2_250,
    feeIssuerBps: 0,
    feePlatformBps: 750
  });
}

async function deployFeeIssuerMaximumFixture() {
  return deployGovernanceFixture({
    feeFloorBps: 5_000,
    feeNodeBps: 2_500,
    feeIssuerBps: 2_500,
    feePlatformBps: 0
  });
}

async function deployFeePlatformMinimumFixture() {
  return deployGovernanceFixture({
    feeFloorBps: 7_000,
    feeNodeBps: 2_250,
    feeIssuerBps: 750,
    feePlatformBps: 0
  });
}

async function deployFeePlatformMaximumFixture() {
  return deployGovernanceFixture({
    feeFloorBps: 5_000,
    feeNodeBps: 2_500,
    feeIssuerBps: 0,
    feePlatformBps: 2_500
  });
}

async function deployFeeRecipientCapFixture() {
  return deployGovernanceFixture({
    feeFloorBps: 7_000,
    feeNodeBps: 500,
    feeIssuerBps: 1_250,
    feePlatformBps: 1_250
  });
}

async function deployMinimumDerivedLpFixture() {
  return deployGovernanceFixture({
    feeFloorBps: 5_000,
    feeNodeBps: 4_500,
    feeIssuerBps: 250,
    feePlatformBps: 250
  });
}

async function deployTaxFloorMinimumFixture() {
  return deployGovernanceFixture({
    taxFloorBps: 5_000,
    taxNodeBps: 3_500,
    taxIssuerBps: 750,
    taxPlatformBps: 750
  });
}

async function deployTaxFloorMaximumFixture() {
  return deployGovernanceFixture({
    taxFloorBps: 10_000,
    taxNodeBps: 0,
    taxIssuerBps: 0,
    taxPlatformBps: 0
  });
}

async function deployTaxIssuerMaximumFixture() {
  return deployGovernanceFixture({
    taxFloorBps: 5_000,
    taxNodeBps: 2_500,
    taxIssuerBps: 2_500,
    taxPlatformBps: 0
  });
}

async function deployTaxPlatformMaximumFixture() {
  return deployGovernanceFixture({
    taxFloorBps: 5_000,
    taxNodeBps: 2_500,
    taxIssuerBps: 0,
    taxPlatformBps: 2_500
  });
}

async function deployTaxRecipientCapFixture() {
  return deployGovernanceFixture({
    taxFloorBps: 7_000,
    taxNodeBps: 500,
    taxIssuerBps: 1_250,
    taxPlatformBps: 1_250
  });
}

async function deployLpMinimumFixture() {
  return graduate(await deployMinimumDerivedLpFixture());
}

async function deployLpCreatorMaximumFixture() {
  return graduate(await deployGovernanceFixture({
    feeFloorBps: 7_500,
    feeNodeBps: 0,
    feeIssuerBps: 2_500,
    feePlatformBps: 0
  }));
}

async function deployLpPlatformMaximumFixture() {
  return graduate(await deployGovernanceFixture({
    feeFloorBps: 7_500,
    feeNodeBps: 0,
    feeIssuerBps: 0,
    feePlatformBps: 2_500
  }));
}

describe("SeedXProject governance boundaries", function () {
  describe("successful governance", function () {
    it("executes parameters 1-9 and records proposal state plus the effective fee policy", async function () {
      const { project, node } = await loadFixture(deployGovernanceFixture);
      const votingPower = await project.supplyNode();
      const changes = [
        { paramId: 1, newValue: 24_000, policy: [24_000, 20_000, 100_000, 7_000, 1_500, 750, 750] },
        { paramId: 2, newValue: 16_000, policy: [24_000, 16_000, 100_000, 7_000, 1_500, 750, 750] },
        { paramId: 3, newValue: 120_000, policy: [24_000, 16_000, 120_000, 7_000, 1_500, 750, 750] },
        { paramId: 4, newValue: 7_200, policy: [24_000, 16_000, 120_000, 7_200, 1_300, 750, 750] },
        { paramId: 5, newValue: 800, policy: [24_000, 16_000, 120_000, 7_200, 1_250, 800, 750] },
        { paramId: 6, newValue: 700, policy: [24_000, 16_000, 120_000, 7_200, 1_300, 800, 700] },
        { paramId: 7, newValue: 7_200, policy: [24_000, 16_000, 120_000, 7_200, 1_300, 750, 750] },
        { paramId: 8, newValue: 800, policy: [24_000, 16_000, 120_000, 7_200, 1_250, 800, 750] },
        { paramId: 9, newValue: 700, policy: [24_000, 16_000, 120_000, 7_200, 1_300, 800, 700] }
      ];

      for (const change of changes) {
        change.proposalId = await createProposal(project, node, change.paramId, change.newValue);
        const proposal = await project.proposals(change.proposalId);
        expect(proposal.proposer).to.equal(node.address);
        expect(proposal.paramId).to.equal(BigInt(change.paramId));
        expect(proposal.newValue).to.equal(BigInt(change.newValue));
        expect(proposal.voteEndTime - proposal.voteStartTime).to.equal(BigInt(VOTING_PERIOD));
        expect(proposal.snapshotTotalVotingPower).to.equal(votingPower);
        expect(proposal.tallied).to.equal(false);
        expect(proposal.executed).to.equal(false);
      }

      for (const change of changes) {
        await expect(project.connect(node).vote(change.proposalId, true))
          .to.emit(project, "VoteCast")
          .withArgs(change.proposalId, node.address, true, votingPower);
        const proposal = await project.proposals(change.proposalId);
        expect(proposal.yesVotes).to.equal(votingPower);
        expect(proposal.noVotes).to.equal(0n);
      }

      await advance(VOTING_PERIOD + 1);
      for (const change of changes) {
        await expect(project.tallyVotes(change.proposalId))
          .to.emit(project, "ProposalTallied");
        const proposal = await project.proposals(change.proposalId);
        expect(proposal.tallied).to.equal(true);
        expect(proposal.queuedTime).to.be.greaterThan(0n);
      }

      await advance(TIMELOCK + 1);
      for (const change of changes) {
        const execution = await project.executeProposal(change.proposalId);
        await expect(execution).to.emit(project, "ProposalExecuted");
        await expect(execution)
          .to.emit(project, "FeePolicyUpdated")
          .withArgs(...change.policy);
        const proposal = await project.proposals(change.proposalId);
        expect(proposal.executed).to.equal(true);
      }

      expect(await project.buyFeeRate()).to.equal(24_000n);
      expect(await project.sellFeeRate()).to.equal(16_000n);
      expect(await project.profitTaxRate()).to.equal(120_000n);
      expect(await project.feeFloorBps()).to.equal(7_200n);
      expect(await project.feeNodeBps()).to.equal(1_300n);
      expect(await project.feeIssuerBps()).to.equal(800n);
      expect(await project.feePlatformBps()).to.equal(700n);
    });

    it("governs parameters 10/11 only after graduation and proves the 50/30/20 LP split with stable fees", async function () {
      const fixture = await loadFixture(deployGovernanceFixture);
      const { project, usdt, adapter, issuer, platform, node, feePayer } = await graduate(fixture);
      const votingPower = await project.supplyNode();
      const changes = [
        { paramId: 10, newValue: 3_000 },
        { paramId: 11, newValue: 2_000 }
      ];

      for (const change of changes) {
        change.proposalId = await createProposal(project, node, change.paramId, change.newValue);
        await project.connect(node).vote(change.proposalId, true);
        const proposal = await project.proposals(change.proposalId);
        expect(proposal.yesVotes).to.equal(votingPower);
      }

      await advance(VOTING_PERIOD + 1);
      for (const change of changes) {
        await project.tallyVotes(change.proposalId);
        expect((await project.proposals(change.proposalId)).queuedTime).to.be.greaterThan(0n);
      }
      await advance(TIMELOCK + 1);
      for (const change of changes) {
        await expect(project.executeProposal(change.proposalId))
          .to.emit(project, "ProposalExecuted");
        expect((await project.proposals(change.proposalId)).executed).to.equal(true);
      }

      const stableFees = units("100");
      const poolId = await project.graduatedPoolId();
      await adapter.connect(feePayer).setMockFees(poolId, stableFees, 0);

      await expect(project.collectAndDistribute())
        .to.emit(project, "LPFeeDistributed")
        .withArgs(0, stableFees, units("50"), units("30"), units("20"));
      expect(await project.claimableFees(issuer.address)).to.equal(units("30"));
      expect(await project.claimableFees(platform.address)).to.equal(units("20"));

      const nodeClaimable = await project.claimableFees(node.address);
      expect(nodeClaimable).to.be.gte(units("50") - 1n);
      expect(nodeClaimable).to.be.lte(units("50"));
      const nodeBalanceBefore = await usdt.balanceOf(node.address);
      await expect(project.connect(node).claimFees())
        .to.emit(project, "FeesClaimed")
        .withArgs(node.address, nodeClaimable);
      expect(await usdt.balanceOf(node.address)).to.equal(nodeBalanceBefore + nodeClaimable);
    });
  });

  describe("parameter domains", function () {
    it("rejects unknown parameters and LP parameters before graduation", async function () {
      const { project, node } = await loadFixture(deployGovernanceFixture);

      await expectInvalidProposal(project, node, 0, 0);
      await expectInvalidProposal(project, node, 12, 0);
      await expectInvalidProposal(project, node, 255, 0);
      await expectInvalidProposal(project, node, 10, 2_500);
      await expectInvalidProposal(project, node, 11, 2_500);
    });

    it("enforces rate/tax lower and upper bounds plus 100-unit granularity", async function () {
      const minimum = await loadFixture(deployRateMinimumFixture);
      await createProposal(minimum.project, minimum.node, 1, 100);
      await createProposal(minimum.project, minimum.node, 2, 100);
      await createProposal(minimum.project, minimum.node, 3, 0);

      const maximum = await loadFixture(deployRateMaximumFixture);
      await createProposal(maximum.project, maximum.node, 1, 50_000);
      await createProposal(maximum.project, maximum.node, 2, 50_000);
      await createProposal(maximum.project, maximum.node, 3, 300_000);

      const baseline = await loadFixture(deployGovernanceFixture);
      await expectInvalidProposal(baseline.project, baseline.node, 1, 0);
      await expectInvalidProposal(baseline.project, baseline.node, 2, 99);
      await expectInvalidProposal(baseline.project, baseline.node, 1, 50_100);
      await expectInvalidProposal(baseline.project, baseline.node, 2, 50_100);
      await expectInvalidProposal(baseline.project, baseline.node, 3, 300_100);
      await expectInvalidProposal(baseline.project, baseline.node, 1, 20_001);
      await expectInvalidProposal(baseline.project, baseline.node, 2, 20_001);
      await expectInvalidProposal(baseline.project, baseline.node, 3, 100_001);
    });

    it("enforces normal fee four-way boundaries, recipient cap, and derived LP minimum", async function () {
      const floorMinimum = await loadFixture(deployFeeFloorMinimumFixture);
      await createProposal(floorMinimum.project, floorMinimum.node, 4, 5_000);
      await expectInvalidProposal(floorMinimum.project, floorMinimum.node, 4, 4_999);

      const floorMaximum = await loadFixture(deployFeeFloorMaximumFixture);
      await createProposal(floorMaximum.project, floorMaximum.node, 4, 9_999);
      await expectInvalidProposal(floorMaximum.project, floorMaximum.node, 4, 10_000);
      await expectInvalidProposal(floorMaximum.project, floorMaximum.node, 4, 10_001);

      const issuerMinimum = await loadFixture(deployFeeIssuerMinimumFixture);
      await createProposal(issuerMinimum.project, issuerMinimum.node, 5, 0);
      const issuerMaximum = await loadFixture(deployFeeIssuerMaximumFixture);
      await createProposal(issuerMaximum.project, issuerMaximum.node, 5, 2_500);
      await expectInvalidProposal(issuerMaximum.project, issuerMaximum.node, 5, 2_501);

      const platformMinimum = await loadFixture(deployFeePlatformMinimumFixture);
      await createProposal(platformMinimum.project, platformMinimum.node, 6, 0);
      const platformMaximum = await loadFixture(deployFeePlatformMaximumFixture);
      await createProposal(platformMaximum.project, platformMaximum.node, 6, 2_500);
      await expectInvalidProposal(platformMaximum.project, platformMaximum.node, 6, 2_501);

      const recipientCap = await loadFixture(deployFeeRecipientCapFixture);
      await createProposal(recipientCap.project, recipientCap.node, 5, 1_250);
      await createProposal(recipientCap.project, recipientCap.node, 6, 1_250);
      await expectInvalidProposal(recipientCap.project, recipientCap.node, 5, 1_251);
      await expectInvalidProposal(recipientCap.project, recipientCap.node, 6, 1_251);

      const lpMinimum = await loadFixture(deployMinimumDerivedLpFixture);
      await createProposal(lpMinimum.project, lpMinimum.node, 5, 250);
      await createProposal(lpMinimum.project, lpMinimum.node, 6, 250);
      await expectInvalidProposal(lpMinimum.project, lpMinimum.node, 5, 249);
      await expectInvalidProposal(lpMinimum.project, lpMinimum.node, 6, 249);
    });

    it("enforces tax four-way floor, recipient, and exact-sum boundaries", async function () {
      const floorMinimum = await loadFixture(deployTaxFloorMinimumFixture);
      await createProposal(floorMinimum.project, floorMinimum.node, 7, 5_000);
      await expectInvalidProposal(floorMinimum.project, floorMinimum.node, 7, 4_999);

      const floorMaximum = await loadFixture(deployTaxFloorMaximumFixture);
      await createProposal(floorMaximum.project, floorMaximum.node, 7, 10_000);
      await createProposal(floorMaximum.project, floorMaximum.node, 8, 0);
      await createProposal(floorMaximum.project, floorMaximum.node, 9, 0);
      await expectInvalidProposal(floorMaximum.project, floorMaximum.node, 7, 10_001);

      const issuerMaximum = await loadFixture(deployTaxIssuerMaximumFixture);
      await createProposal(issuerMaximum.project, issuerMaximum.node, 8, 2_500);
      await createProposal(issuerMaximum.project, issuerMaximum.node, 9, 0);
      await expectInvalidProposal(issuerMaximum.project, issuerMaximum.node, 8, 2_501);

      const platformMaximum = await loadFixture(deployTaxPlatformMaximumFixture);
      await createProposal(platformMaximum.project, platformMaximum.node, 8, 0);
      await createProposal(platformMaximum.project, platformMaximum.node, 9, 2_500);
      await expectInvalidProposal(platformMaximum.project, platformMaximum.node, 9, 2_501);

      const recipientCap = await loadFixture(deployTaxRecipientCapFixture);
      await createProposal(recipientCap.project, recipientCap.node, 8, 1_250);
      await createProposal(recipientCap.project, recipientCap.node, 9, 1_250);
      await expectInvalidProposal(recipientCap.project, recipientCap.node, 8, 1_251);
      await expectInvalidProposal(recipientCap.project, recipientCap.node, 9, 1_251);
    });

    it("enforces post-graduation LP lower/upper and combined-share boundaries", async function () {
      const minimum = await loadFixture(deployLpMinimumFixture);
      await createProposal(minimum.project, minimum.node, 10, 500);
      await createProposal(minimum.project, minimum.node, 11, 500);
      await expectInvalidProposal(minimum.project, minimum.node, 10, 499);
      await expectInvalidProposal(minimum.project, minimum.node, 11, 499);

      const creatorMaximum = await loadFixture(deployLpCreatorMaximumFixture);
      await createProposal(creatorMaximum.project, creatorMaximum.node, 10, 10_000);
      await createProposal(creatorMaximum.project, creatorMaximum.node, 11, 0);
      await expectInvalidProposal(creatorMaximum.project, creatorMaximum.node, 10, 10_001);
      await expectInvalidProposal(creatorMaximum.project, creatorMaximum.node, 11, 1);

      const platformMaximum = await loadFixture(deployLpPlatformMaximumFixture);
      await createProposal(platformMaximum.project, platformMaximum.node, 10, 0);
      await createProposal(platformMaximum.project, platformMaximum.node, 11, 10_000);
      await expectInvalidProposal(platformMaximum.project, platformMaximum.node, 10, 1);
      await expectInvalidProposal(platformMaximum.project, platformMaximum.node, 11, 10_001);
    });

    it("accepts exactly 20% changes and rejects one unit beyond in both directions for parameters 1-9", async function () {
      const { project, node } = await loadFixture(deployGovernanceFixture);
      const limits = [
        { paramId: 1, upper: 24_000, above: 24_100, lower: 16_000, below: 15_900 },
        { paramId: 2, upper: 24_000, above: 24_100, lower: 16_000, below: 15_900 },
        { paramId: 3, upper: 120_000, above: 120_100, lower: 80_000, below: 79_900 },
        { paramId: 4, upper: 8_400, above: 8_401, lower: 5_600, below: 5_599 },
        { paramId: 5, upper: 900, above: 901, lower: 600, below: 599 },
        { paramId: 6, upper: 900, above: 901, lower: 600, below: 599 },
        { paramId: 7, upper: 8_400, above: 8_401, lower: 5_600, below: 5_599 },
        { paramId: 8, upper: 900, above: 901, lower: 600, below: 599 },
        { paramId: 9, upper: 900, above: 901, lower: 600, below: 599 }
      ];

      for (const limit of limits) {
        await createProposal(project, node, limit.paramId, limit.upper);
        await createProposal(project, node, limit.paramId, limit.lower);
        await expectAdjustmentTooLarge(project, node, limit.paramId, limit.above);
        await expectAdjustmentTooLarge(project, node, limit.paramId, limit.below);
      }
    });

    it("applies the zero-current fallback cap and the 20% LP cap", async function () {
      const zeroTax = await loadFixture(deployRateMinimumFixture);
      await createProposal(zeroTax.project, zeroTax.node, 3, 3_000);
      await expectAdjustmentTooLarge(zeroTax.project, zeroTax.node, 3, 3_100);

      const graduated = await graduate(await deployGovernanceFixture());
      await createProposal(graduated.project, graduated.node, 10, 3_000);
      await createProposal(graduated.project, graduated.node, 10, 2_000);
      await createProposal(graduated.project, graduated.node, 11, 3_000);
      await createProposal(graduated.project, graduated.node, 11, 2_000);
      await expectAdjustmentTooLarge(graduated.project, graduated.node, 10, 3_001);
      await expectAdjustmentTooLarge(graduated.project, graduated.node, 10, 1_999);
      await expectAdjustmentTooLarge(graduated.project, graduated.node, 11, 3_001);
      await expectAdjustmentTooLarge(graduated.project, graduated.node, 11, 1_999);
    });
  });

  describe("proposal lifecycle and execution-time validation", function () {
    it("enforces missing-proposal, voting, tally, pass, timelock, and one-shot transitions", async function () {
      const { project, node } = await loadFixture(deployGovernanceFixture);

      await expect(project.connect(node).vote(999, true))
        .to.be.revertedWithCustomError(project, "InvalidProposal");
      await expect(project.tallyVotes(999))
        .to.be.revertedWithCustomError(project, "InvalidProposal");
      await expect(project.executeProposal(999))
        .to.be.revertedWithCustomError(project, "InvalidProposal");

      const failedId = await createProposal(project, node, 1, 24_000);
      await expect(project.tallyVotes(failedId))
        .to.be.revertedWithCustomError(project, "VotingStillActive");
      await expect(project.executeProposal(failedId))
        .to.be.revertedWithCustomError(project, "InvalidProposal");

      await advance(VOTING_PERIOD + 1);
      await expect(project.connect(node).vote(failedId, true))
        .to.be.revertedWithCustomError(project, "VotingClosed");
      await expect(project.tallyVotes(failedId))
        .to.emit(project, "ProposalTallied")
        .withArgs(failedId, false, 0, 0, 0);
      const failed = await project.proposals(failedId);
      expect(failed.tallied).to.equal(true);
      expect(failed.queuedTime).to.equal(0n);
      expect(failed.executed).to.equal(false);
      await expect(project.tallyVotes(failedId))
        .to.be.revertedWithCustomError(project, "InvalidProposal");
      await expect(project.executeProposal(failedId))
        .to.be.revertedWithCustomError(project, "ProposalNotPassed");

      const passedId = await createProposal(project, node, 2, 24_000);
      await project.connect(node).vote(passedId, true);
      await expect(project.tallyVotes(passedId))
        .to.be.revertedWithCustomError(project, "VotingStillActive");
      await expect(project.executeProposal(passedId))
        .to.be.revertedWithCustomError(project, "InvalidProposal");

      await advance(VOTING_PERIOD + 1);
      await project.tallyVotes(passedId);
      await expect(project.executeProposal(passedId))
        .to.be.revertedWithCustomError(project, "TimelockNotReady");
      await advance(TIMELOCK + 1);
      await expect(project.executeProposal(passedId))
        .to.emit(project, "ProposalExecuted");
      await expect(project.executeProposal(passedId))
        .to.be.revertedWithCustomError(project, "InvalidProposal");
      expect((await project.proposals(passedId)).executed).to.equal(true);
    });

    it("revalidates concurrent proposals at execution and blocks a stale TOCTOU-valid value", async function () {
      const { project, node } = await loadFixture(deployGovernanceFixture);
      const raiseId = await createProposal(project, node, 1, 24_000);
      const lowerId = await createProposal(project, node, 1, 16_000);

      await project.connect(node).vote(raiseId, true);
      await project.connect(node).vote(lowerId, true);
      await advance(VOTING_PERIOD + 1);
      await project.tallyVotes(raiseId);
      await project.tallyVotes(lowerId);

      expect((await project.proposals(raiseId)).queuedTime).to.be.greaterThan(0n);
      expect((await project.proposals(lowerId)).queuedTime).to.be.greaterThan(0n);
      await advance(TIMELOCK + 1);

      await expect(project.executeProposal(raiseId))
        .to.emit(project, "ProposalExecuted");
      expect(await project.buyFeeRate()).to.equal(24_000n);
      await expect(project.executeProposal(lowerId))
        .to.be.revertedWithCustomError(project, "AdjustmentTooLarge");

      const staleProposal = await project.proposals(lowerId);
      expect(staleProposal.tallied).to.equal(true);
      expect(staleProposal.queuedTime).to.be.greaterThan(0n);
      expect(staleProposal.executed).to.equal(false);
      expect(await project.buyFeeRate()).to.equal(24_000n);
    });
  });
});
