const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  CURVE_MODEL,
  DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE,
  DISTRIBUTION_POLICY,
  ECONOMIC_POLICY,
  FLOOR_ALLOCATION_BPS,
  PROGRESS_VERSION,
  RATCHET_LOCAL_TEST_EVIDENCE,
  RATCHET_THRESHOLD_BPS,
  SCALE_TIER_NAME,
  canonicalCurve,
  protocolVersionFor,
  validateDistributionPolicy,
  validateFlexibleSplit
} = require("../../scripts/lib/sepolia-v2");
const {
  buildIntegrationConfig
} = require("../../scripts/generate-sepolia-integration-config");
const { standardProductionCurve } = require("../../scripts/lib/curve");
const {
  validateCallerCompatibility,
  validateDeploymentRecord,
  validateEconomicPolicy
} = require("../../scripts/lib/sepolia-handoff");

function buildCallerCompatibilityFixture() {
  const address = (suffix) => `0x${suffix.toString(16).padStart(40, "0")}`;
  const hash = (suffix) => `0x${suffix.toString(16).padStart(64, "0")}`;
  const sourceBundleHash = hash(1);
  const platform = address(1);
  const actorSpecs = {
    eip7702: {
      address: address(2),
      controller: null,
      subscriptionProject: address(20),
      tradingProject: address(21)
    },
    eoa: {
      address: address(3),
      controller: null,
      subscriptionProject: address(22),
      tradingProject: address(23)
    },
    contract: {
      address: address(4),
      controller: address(5),
      subscriptionProject: address(24),
      tradingProject: address(25)
    }
  };
  const delegateTarget = address(6);
  const actions = {
    createProject: { event: "ProjectCreated", actorField: "issuer" },
    subscribeNode: { event: "NodeSubscribed", actorField: "user" },
    buy: { event: "Buy", actorField: "buyer" },
    sell: { event: "Sell", actorField: "seller" },
    pledgeBuy: { event: "PledgeCreated", actorField: "user" },
    lockNode: { event: "NodeLocked", actorField: "user" }
  };
  const emptyCodeHash = ethers.keccak256("0x");
  const delegatedCode = `0xef0100${delegateTarget.slice(2)}`;
  const delegatedCodeHash = ethers.keccak256(delegatedCode);
  const codeEvidence = (actorType, actorAddress, blockNumber, blockHash) => ({
    address: actorAddress,
    walletType: actorType,
    codeBytes: actorType === "eip7702" ? 23 : actorType === "eoa" ? 0 : 42,
    codeHash:
      actorType === "eip7702"
        ? delegatedCodeHash
        : actorType === "eoa"
          ? emptyCodeHash
          : hash(900 + Number(blockNumber) % 3),
    delegationPrefix: actorType === "eip7702" ? "0xef0100" : null,
    delegateTarget: actorType === "eip7702" ? delegateTarget : null,
    blockNumber,
    blockHash
  });

  const actors = {};
  const transactionActors = {};
  const coverage = Object.fromEntries(
    Object.keys(actions).map((action) => [action, Object.keys(actorSpecs)])
  );
  let transactionIndex = 0;
  let lastVerifiedBlockNumber = 0;
  for (const [actorType, spec] of Object.entries(actorSpecs)) {
    const actorActions = {};
    const actorTransactions = {};
    const stableCodeHashBlock = actorType === "contract" ? 900 + transactionIndex % 3 : 0;
    for (const [action, event] of Object.entries(actions)) {
      const blockNumber = 100 + transactionIndex;
      const blockHash = hash(1000 + transactionIndex);
      const txHash = hash(2000 + transactionIndex);
      const businessTarget =
        action === "createProject"
          ? platform
          : action === "subscribeNode"
            ? spec.subscriptionProject
            : spec.tradingProject;
      const outerFrom = actorType === "contract" ? spec.controller : spec.address;
      const outerTo = actorType === "contract" ? spec.address : businessTarget;
      const actorCode = codeEvidence(actorType, spec.address, blockNumber, blockHash);
      if (actorType === "contract") actorCode.codeHash = hash(stableCodeHashBlock);
      actorActions[action] = {
        method: action,
        businessTarget,
        callMode: actorType === "contract" ? "ContractCaller.callTarget" : "direct",
        txHash,
        transactionType: 2,
        outerFrom,
        outerTo,
        blockNumber,
        blockHash,
        gasUsed: "1",
        event: {
          name: event.event,
          emitter: businessTarget,
          actorField: event.actorField,
          actor: spec.address
        },
        actorCode,
        postState: { verified: true }
      };
      actorTransactions[action] = {
        txHash,
        status: "confirmed",
        submittedAt: "2026-08-30T00:00:00.000Z",
        blockNumber,
        gasUsed: "1",
        actorType,
        actorAddress: spec.address,
        businessTarget,
        method: action,
        outerFrom,
        outerTo,
        transactionType: 2
      };
      lastVerifiedBlockNumber = blockNumber;
      transactionIndex += 1;
    }
    const finalBlockHash = hash(3000 + transactionIndex);
    const initialCode = codeEvidence(actorType, spec.address, 1, hash(4000 + transactionIndex));
    const latestCode = codeEvidence(
      actorType,
      spec.address,
      117,
      finalBlockHash
    );
    if (actorType === "contract") {
      initialCode.codeHash = hash(stableCodeHashBlock);
      latestCode.codeHash = hash(stableCodeHashBlock);
    }
    actors[actorType] = {
      label: actorType,
      address: spec.address,
      walletType: actorType,
      initialCode,
      controller: spec.controller,
      actions: actorActions,
      subscriptionProject: spec.subscriptionProject,
      tradingProject: spec.tradingProject,
      latestCode
    };
    transactionActors[actorType] = actorTransactions;
  }

  return {
    build: { sourceBundleHash },
    contracts: { seedXPlatform: platform },
    verification: {
      callerCompatibility: {
        schemaVersion: 1,
        sourceBundleHash,
        chainId: 11155111,
        completed: true,
        startedAt: "2026-08-30T00:00:00.000Z",
        actors,
        coverage,
        businessTransactionCount: 18,
        completedAt: "2026-08-30T00:10:00.000Z",
        lastVerifiedAt: "2026-08-30T00:10:00.000Z",
        lastVerifiedBlockNumber,
        verifiedReceiptCount: 18
      }
    },
    transactions: { callerCompatibility: { actors: transactionActors } }
  };
}

function buildDistributionEvidenceFixture() {
  const address = (suffix) => `0x${suffix.toString(16).padStart(40, "0")}`;
  const hash = (byte) => `0x${byte.repeat(64)}`;
  const scaleTier = ethers.id("sepolia-script-distribution-fixture");
  const platform = address(1);
  const owner = address(2);
  const nonAdmin = address(3);
  const sxsn = address(4);
  const platformInterface = new ethers.Interface([
    "function setTierEconomicPolicy(bytes32 scaleTier,uint256 buyFeeRate,uint256 sellFeeRate,uint256 profitTaxRate)",
    "function setTierDistributionPolicy(bytes32 scaleTier,uint16 floorBps,uint16 nodeBps,uint16 issuerBps,uint16 platformBps)",
    "function createProject((string tokenName,string tokenSymbol,bytes32 scaleTier,uint256 nodeCount,uint256 nodePrice,uint256 maxNodesPerAddress,address altToken,uint256 altTokenPerNode,uint256 minSingleBuy,uint16 feeNodeBps,uint16 feeIssuerBps,uint16 taxNodeBps,uint16 taxIssuerBps,uint256 maxCreationFee,uint64 expectedTierVersion,uint256 deadline) params) returns (address project)"
  ]);
  const unauthorizedSelector = ethers.id("Unauthorized()").slice(0, 10);
  const invalidConfigSelector = ethers.id("InvalidConfig()").slice(0, 10);
  const economicCalldata = platformInterface.encodeFunctionData(
    "setTierEconomicPolicy",
    [
      scaleTier,
      ECONOMIC_POLICY.buyFeeRate,
      ECONOMIC_POLICY.sellFeeRate,
      ECONOMIC_POLICY.profitTaxRate
    ]
  );
  const distributionCalldata = platformInterface.encodeFunctionData(
    "setTierDistributionPolicy",
    [
      scaleTier,
      DISTRIBUTION_POLICY.floorBps,
      DISTRIBUTION_POLICY.nodeBps,
      DISTRIBUTION_POLICY.issuerBps,
      DISTRIBUTION_POLICY.platformBps
    ]
  );
  const defaultSplit = {
    floorBps: 6_000,
    nodeBps: 2_000,
    issuerBps: 1_000,
    platformBps: 1_000
  };
  const snapshot = (fee, tax, requested, defaulted) => ({
    buyFeeRate: ECONOMIC_POLICY.buyFeeRate,
    sellFeeRate: ECONOMIC_POLICY.sellFeeRate,
    profitTaxRate: ECONOMIC_POLICY.profitTaxRate,
    floorAllocationBps: FLOOR_ALLOCATION_BPS,
    ratchetThresholdBps: RATCHET_THRESHOLD_BPS,
    fee,
    tax,
    requested,
    defaulted
  });
  const customSnapshot = snapshot(
    { floorBps: 6_000, nodeBps: 1_500, issuerBps: 1_500, platformBps: 1_000 },
    { floorBps: 6_000, nodeBps: 2_500, issuerBps: 500, platformBps: 1_000 },
    { feeNodeBps: 1_500, feeIssuerBps: 1_500, taxNodeBps: 2_500, taxIssuerBps: 500 },
    { fee: false, tax: false }
  );
  const sentinelSnapshot = snapshot(
    defaultSplit,
    defaultSplit,
    { feeNodeBps: 0, feeIssuerBps: 0, taxNodeBps: 0, taxIssuerBps: 0 },
    { fee: true, tax: true }
  );
  const explicitDefaultSnapshot = snapshot(
    defaultSplit,
    defaultSplit,
    { feeNodeBps: 2_000, feeIssuerBps: 1_000, taxNodeBps: 2_000, taxIssuerBps: 1_000 },
    { fee: false, tax: false }
  );
  const invalidParams = {
    tokenName: "SeedX Invalid Split Sum Proof",
    tokenSymbol: "SXBPS",
    scaleTier,
    nodeCount: 150,
    nodePrice: 200_000_000,
    maxNodesPerAddress: 150,
    altToken: ethers.ZeroAddress,
    altTokenPerNode: 0,
    minSingleBuy: 1_000_000,
    feeNodeBps: 1_600,
    feeIssuerBps: 1_500,
    taxNodeBps: 2_000,
    taxIssuerBps: 1_000,
    maxCreationFee: 100_000_000,
    expectedTierVersion: 3,
    deadline: 2_000_000_000
  };
  const invalidCalldata = platformInterface.encodeFunctionData("createProject", [invalidParams]);
  const creation = {
    status: "confirmed",
    txHash: hash("4"),
    blockNumber: 31,
    gasUsed: "1"
  };
  return {
    params: {
      scaleTier,
      tierVersion: 3,
      tierVersions: { scaleTier: 1, economicPolicy: 2, distributionPolicy: 3 },
      economicPolicy: ECONOMIC_POLICY,
      distributionPolicy: DISTRIBUTION_POLICY,
      projectConfigs: {
        SXSN: customSnapshot.requested,
        SXSG: sentinelSnapshot.requested,
        SXSR: explicitDefaultSnapshot.requested
      }
    },
    accounts: { owner: { address: owner }, users: [{ address: nonAdmin }] },
    contracts: { seedXPlatform: platform, demoNodeSaleProjectSXSN: sxsn },
    transactions: {
      configureEconomicPolicy: { blockNumber: 10 },
      configureDistributionPolicy: { blockNumber: 20 },
      createNodeSaleProject: { creation }
    },
    verification: {
      liveAcceptance: {
        projectPolicies: {
          SXSN: customSnapshot,
          SXSG: sentinelSnapshot,
          SXSR: explicitDefaultSnapshot
        },
        nonAdminEconomicPolicyProof: {
          callType: "eth_call",
          transactionSent: false,
          from: nonAdmin,
          to: platform,
          blockNumber: 20,
          blockHash: hash("5"),
          calldata: economicCalldata,
          calldataHash: ethers.keccak256(economicCalldata),
          revertData: unauthorizedSelector,
          expectedSelector: unauthorizedSelector,
          scaleTier,
          attemptedPolicy: {
            buyFeeRate: ECONOMIC_POLICY.buyFeeRate,
            sellFeeRate: ECONOMIC_POLICY.sellFeeRate,
            profitTaxRate: ECONOMIC_POLICY.profitTaxRate
          }
        },
        nonAdminDistributionPolicyProof: {
          callType: "eth_call",
          transactionSent: false,
          from: nonAdmin,
          to: platform,
          blockNumber: 20,
          blockHash: hash("6"),
          calldata: distributionCalldata,
          calldataHash: ethers.keccak256(distributionCalldata),
          revertData: unauthorizedSelector,
          expectedSelector: unauthorizedSelector,
          scaleTier,
          attemptedPolicy: DISTRIBUTION_POLICY
        },
        issuerCustomSplitAcceptance: {
          symbol: "SXSN",
          project: sxsn,
          creationTxHash: creation.txHash,
          creationBlockNumber: creation.blockNumber,
          requested: customSnapshot.requested,
          snapshot: customSnapshot
        },
        invalidIssuerSplitSumProof: {
          callType: "eth_call",
          transactionSent: false,
          from: owner,
          to: platform,
          blockNumber: 30,
          blockHash: hash("7"),
          calldata: invalidCalldata,
          calldataHash: ethers.keccak256(invalidCalldata),
          revertData: invalidConfigSelector,
          expectedSelector: invalidConfigSelector,
          scaleTier,
          attemptedSplit: {
            feeNodeBps: 1_600,
            feeIssuerBps: 1_500,
            taxNodeBps: 2_000,
            taxIssuerBps: 1_000
          },
          expectedTierVersion: 3,
          deadline: invalidParams.deadline
        }
      }
    }
  };
}

function buildPlatformRevenueDeploymentFixture() {
  const deployment = structuredClone(require("../../deployments/sepolia.json"));
  const revenue = deployment.verification.liveAcceptance.platformRevenueBatch;
  const recipient = deployment.accounts.users[3].address;
  const recipientBefore = 123n;

  deployment.roles.initialRevenueRecipient = recipient;
  deployment.roles.revenueRecipientAtAcceptance = recipient;
  revenue.revenueRecipient = recipient;
  revenue.multisigStableAfter = revenue.multisigStableBefore;
  revenue.recipientStableBefore = recipientBefore.toString();
  revenue.recipientStableAfter = (
    recipientBefore + BigInt(revenue.expectedStableDelta)
  ).toString();
  return deployment;
}

describe("Sepolia V2 release scripts", function () {
  it("accepts complete three-actor caller-compatibility evidence", function () {
    expect(() => validateCallerCompatibility(buildCallerCompatibilityFixture())).not.to.throw();
  });

  it("requires the caller-compatibility deployment status gate", function () {
    const callerFixture = buildCallerCompatibilityFixture();
    const deployment = {
      network: {
        chainId: 11155111,
        name: "Ethereum Sepolia",
        forkOfChainId: null
      },
      build: callerFixture.build,
      protocolVersion: protocolVersionFor(callerFixture.build.sourceBundleHash),
      deploymentStartBlock: 1,
      deployedAt: "2026-08-30T00:00:00.000Z",
      generatedAt: "2026-08-30T00:00:00.000Z",
      status: {
        platformProjectTestnetReady: true,
        officialUniswapV4OnTestnet: true,
        liveAcceptanceVerified: true,
        curveV2AcceptanceVerified: true,
        economicPolicyVerified: true,
        distributionPolicyVerified: true,
        graduationVerified: true,
        graduationTestedAgainstOfficialUniswapV4: true
      },
      graduationProgress: { completed: true }
    };

    expect(() => validateDeploymentRecord(deployment)).to.throw(
      "Sepolia deployment is not fully integration and graduation verified"
    );
  });

  it("accepts exact platform-revenue forwarding evidence", function () {
    expect(() => validateDeploymentRecord(buildPlatformRevenueDeploymentFixture())).not.to.throw();
  });

  it("rejects a platform-revenue recipient mismatch", function () {
    const deployment = buildPlatformRevenueDeploymentFixture();
    deployment.verification.liveAcceptance.platformRevenueBatch.revenueRecipient =
      deployment.accounts.users[2].address;

    expect(() => validateDeploymentRecord(deployment)).to.throw(
      "Sepolia aggregated platform-revenue acceptance evidence is invalid"
    );
  });

  it("rejects a platform-revenue balance retained by the multisig", function () {
    const deployment = buildPlatformRevenueDeploymentFixture();
    const revenue = deployment.verification.liveAcceptance.platformRevenueBatch;
    revenue.multisigStableAfter = (BigInt(revenue.multisigStableBefore) + 1n).toString();

    expect(() => validateDeploymentRecord(deployment)).to.throw(
      "Sepolia aggregated platform-revenue acceptance evidence is invalid"
    );
  });

  it("rejects an incorrect platform-revenue recipient delta", function () {
    const deployment = buildPlatformRevenueDeploymentFixture();
    const revenue = deployment.verification.liveAcceptance.platformRevenueBatch;
    revenue.recipientStableAfter = (BigInt(revenue.recipientStableAfter) - 1n).toString();

    expect(() => validateDeploymentRecord(deployment)).to.throw(
      "Sepolia aggregated platform-revenue acceptance evidence is invalid"
    );
  });

  it("rejects caller-compatibility evidence with a missing action", function () {
    const deployment = buildCallerCompatibilityFixture();
    delete deployment.verification.callerCompatibility.actors.eoa.actions.lockNode;

    expect(() => validateCallerCompatibility(deployment)).to.throw(
      "verification.callerCompatibility.actors.eoa.actions must contain exactly"
    );
  });

  it("rejects caller-compatibility evidence with the wrong actor code type", function () {
    const deployment = buildCallerCompatibilityFixture();
    deployment.verification.callerCompatibility.actors.eoa.initialCode.codeBytes = 23;

    expect(() => validateCallerCompatibility(deployment)).to.throw(
      "EOA codeBytes must equal zero"
    );
  });

  it("pins the exact canonical V2 curve commitments and anchors", function () {
    const curve = canonicalCurve(ethers);

    expect(CURVE_MODEL).to.equal("seedx-derived-endpoint-normalized-tanh-v2");
    expect(curve.supplies).to.have.length(513);
    expect(curve.paramsHash).to.equal(
      "0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a"
    );
    expect(curve.pointsHash).to.equal(
      "0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62"
    );
    expect(curve.anchors).to.deep.equal({
      x1: ethers.parseUnits("30000000", 18),
      priceAtX1: 1_000n,
      x2: 45_470_513_165_870_116_091_000_250n,
      priceAtX2: 1_389n,
      sRef: ethers.parseUnits("300000000", 18),
      priceAtSRef: 5_000n
    });
  });

  it("pins the new protocol/checkpoint namespace and fee invariants", function () {
    const sourceHash = `0x${"ab".repeat(32)}`;
    expect(protocolVersionFor(sourceHash)).to.equal("seedx_sepolia_20260830_abababab");
    expect(PROGRESS_VERSION).to.equal(10);
    expect(SCALE_TIER_NAME).to.equal("sepolia-uniswap-v4-production-v2");
    expect(FLOOR_ALLOCATION_BPS).to.equal(3_482);
    expect(RATCHET_THRESHOLD_BPS).to.equal(200);
    expect(ECONOMIC_POLICY).to.deep.include({
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000,
      floorBps: 6_000,
      platformBps: 1_000,
      flexibleBps: 3_000
    });
    expect(validateFlexibleSplit(2_000, 1_000)).to.deep.equal({
      nodeBps: 2_000,
      issuerBps: 1_000
    });
    expect(validateFlexibleSplit(1_500, 1_500)).to.deep.equal({
      nodeBps: 1_500,
      issuerBps: 1_500
    });
    expect(validateFlexibleSplit(2_500, 500)).to.deep.equal({
      nodeBps: 2_500,
      issuerBps: 500
    });
    expect(() => validateFlexibleSplit(2_000, 999)).to.throw(
      "node + issuer must equal 3000 bps"
    );
    expect(validateDistributionPolicy(DISTRIBUTION_POLICY)).to.deep.equal({
      floorBps: 6_000,
      nodeBps: 2_000,
      issuerBps: 1_000,
      platformBps: 1_000
    });
    expect(() =>
      validateDistributionPolicy({
        floorBps: 6_000,
        nodeBps: 2_000,
        issuerBps: 1_000,
        platformBps: 999
      })
    ).to.throw("floor + platform = 7000 bps and node + issuer = 3000 bps");
    expect(() =>
      validateDistributionPolicy({
        floorBps: 7_000,
        nodeBps: 3_000,
        issuerBps: 0,
        platformBps: 0
      })
    ).to.throw("LP creator+platform share of at least 1000 bps");
  });

  it("accepts custom, sentinel, and explicit-default Project split evidence", function () {
    expect(() => validateEconomicPolicy(buildDistributionEvidenceFixture())).to.not.throw();
  });

  it("rejects a custom-split acceptance whose frozen snapshot is inconsistent", function () {
    const deployment = buildDistributionEvidenceFixture();
    const acceptance = deployment.verification.liveAcceptance.issuerCustomSplitAcceptance;
    acceptance.snapshot = {
      ...acceptance.snapshot,
      fee: { ...acceptance.snapshot.fee, nodeBps: 1_499 }
    };
    expect(() => validateEconomicPolicy(deployment)).to.throw(
      "issuer custom-split acceptance evidence is invalid"
    );
  });

  it("rejects invalid-sum evidence whose calldata is not the recorded createProject call", function () {
    const deployment = buildDistributionEvidenceFixture();
    const proof = deployment.verification.liveAcceptance.invalidIssuerSplitSumProof;
    proof.calldata = "0x3d5ad431";
    proof.calldataHash = ethers.keccak256(proof.calldata);
    expect(() => validateEconomicPolicy(deployment)).to.throw(
      "invalid issuer-split proof calldata is not createProject"
    );
  });

  it("rejects the removed issuer distribution-override proof field", function () {
    const deployment = buildDistributionEvidenceFixture();
    deployment.verification.liveAcceptance.issuerDistributionOverrideProof = {
      transactionSent: false
    };
    expect(() => validateEconomicPolicy(deployment)).to.throw(
      "Legacy issuer distribution-override rejection evidence must not be retained"
    );
  });

  it("finds a bounded live buy that exercises the theta allocation branch", async function () {
    const [owner] = await ethers.getSigners();
    const canonical = canonicalCurve(ethers);
    const factory = await ethers.getContractFactory("ChunkedCurveTable");
    const table = await factory.deploy(canonical.paramsHash, owner.address);
    for (let start = 0; start < canonical.supplies.length; start += 64) {
      await table.appendPoints(
        canonical.supplies.slice(start, start + 64),
        canonical.prices.slice(start, start + 64)
      );
    }
    await table.finalize();

    const ceilBuyFee = (cashIn) =>
      (cashIn * BigInt(ECONOMIC_POLICY.buyFeeRate) + 999_999n) / 1_000_000n;
    const floorPrice = canonical.params.fOpen;
    const nodeSupply = ethers.parseUnits("30000000", 18);
    const initialCash = ethers.parseUnits("1000", 6);
    const initialNet = initialCash - ceilBuyFee(initialCash);
    const initialTokenOut = await table.tokensForCash(
      nodeSupply,
      initialNet,
      floorPrice
    );
    const supply = nodeSupply + initialTokenOut;

    let accepted = null;
    for (const value of ["25000", "50000", "100000", "250000", "500000", "750000"]) {
      const cashIn = ethers.parseUnits(value, 6);
      const net = cashIn - ceilBuyFee(cashIn);
      const tokenOut = await table.tokensForCash(supply, net, floorPrice);
      const thetaAllocation = net * BigInt(FLOOR_ALLOCATION_BPS) / 10_000n;
      const floorCommitment = tokenOut * floorPrice / 10n ** 18n;
      if (thetaAllocation > floorCommitment) {
        accepted = { cashIn, tokenOut, thetaAllocation, floorCommitment };
        break;
      }
    }

    expect(accepted).to.not.equal(null);
    expect(accepted.thetaAllocation).to.be.greaterThan(accepted.floorCommitment);
  });

  it("ABI-encodes the final V2 Tier policy and cross-network create tuple", async function () {
    const artifact = await ethers.getContractFactory("SeedXPlatform");
    const platformInterface = artifact.interface;
    const createComponents = platformInterface.getFunction("createProject").inputs[0].components;
    expect(createComponents.map((component) => component.name)).to.deep.equal([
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

    const tier = ethers.id("cross-network-v2-encode");
    expect(() => platformInterface.encodeFunctionData("setTierEconomicPolicy", [
      tier,
      ECONOMIC_POLICY.buyFeeRate,
      ECONOMIC_POLICY.sellFeeRate,
      ECONOMIC_POLICY.profitTaxRate
    ])).to.not.throw();
    expect(
      platformInterface.getFunction(
        "setTierDistributionPolicy(bytes32,uint16,uint16,uint16,uint16)"
      ).selector
    ).to.equal("0x3d5ad431");
    expect(
      platformInterface.getFunction("tierDistributionPolicy(bytes32)").selector
    ).to.equal("0x27239b13");
    expect(platformInterface.getFunction("createProject").selector).to.equal(
      "0xb64640a7"
    );
    expect(() => platformInterface.encodeFunctionData("setTierDistributionPolicy", [
      tier,
      DISTRIBUTION_POLICY.floorBps,
      DISTRIBUTION_POLICY.nodeBps,
      DISTRIBUTION_POLICY.issuerBps,
      DISTRIBUTION_POLICY.platformBps
    ])).to.not.throw();

    for (const [stableDecimals, symbol] of [[18, "BSCV2"], [6, "RHCV2"]]) {
      const stableUnit = 10n ** BigInt(stableDecimals);
      expect(standardProductionCurve(10n ** 18n, stableUnit).supplies).to.have.length(513);
      const params = {
        tokenName: `${symbol} ABI Mock`,
        tokenSymbol: symbol,
        scaleTier: tier,
        nodeCount: 0,
        nodePrice: 0,
        maxNodesPerAddress: 150,
        altToken: ethers.ZeroAddress,
        altTokenPerNode: 0,
        minSingleBuy: stableUnit,
        feeNodeBps: 1_500,
        feeIssuerBps: 1_500,
        taxNodeBps: 2_500,
        taxIssuerBps: 500,
        maxCreationFee: 100n * stableUnit,
        expectedTierVersion: 3,
        deadline: 2_000_000_000
      };
      const calldata = platformInterface.encodeFunctionData("createProject", [params]);
      const decoded = platformInterface.decodeFunctionData("createProject", calldata)[0];
      expect(decoded.expectedTierVersion).to.equal(3n);
      expect(decoded.feeNodeBps + decoded.feeIssuerBps).to.equal(3_000n);
      expect(decoded.taxNodeBps + decoded.taxIssuerBps).to.equal(3_000n);
    }
  });

  it("exports the V2 economic policy and acceptance fields to integration config", function () {
    const address = (suffix) => `0x${suffix.toString(16).padStart(40, "0")}`;
    const projectPolicy = (fee, tax, requested, defaulted) => ({
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000,
      floorAllocationBps: 3_482,
      ratchetThresholdBps: 200,
      fee,
      tax,
      requested,
      defaulted
    });
    const defaultSplit = {
      floorBps: 6_000,
      nodeBps: 2_000,
      issuerBps: 1_000,
      platformBps: 1_000
    };
    const customProjectPolicy = projectPolicy(
      { floorBps: 6_000, nodeBps: 1_500, issuerBps: 1_500, platformBps: 1_000 },
      { floorBps: 6_000, nodeBps: 2_500, issuerBps: 500, platformBps: 1_000 },
      { feeNodeBps: 1_500, feeIssuerBps: 1_500, taxNodeBps: 2_500, taxIssuerBps: 500 },
      { fee: false, tax: false }
    );
    const sentinelProjectPolicy = projectPolicy(
      defaultSplit,
      defaultSplit,
      { feeNodeBps: 0, feeIssuerBps: 0, taxNodeBps: 0, taxIssuerBps: 0 },
      { fee: true, tax: true }
    );
    const explicitDefaultProjectPolicy = projectPolicy(
      defaultSplit,
      defaultSplit,
      { feeNodeBps: 2_000, feeIssuerBps: 1_000, taxNodeBps: 2_000, taxIssuerBps: 1_000 },
      { fee: false, tax: false }
    );
    const callerCompatibility =
      buildCallerCompatibilityFixture().verification.callerCompatibility;
    const deployment = {
      protocolVersion: "seedx_sepolia_20260830_deadbeef",
      build: { sourceBundleHash: `0x${"de".repeat(32)}` },
      deploymentStartBlock: 1,
      network: {
        chainId: 11155111,
        name: "Ethereum Sepolia",
        rpc: "https://rpc.example",
        explorer: "https://explorer.example",
        faucet: "https://faucet.example"
      },
      roles: {
        platformAdmin: address(90),
        initialRevenueRecipient: address(94),
        revenueRecipientAtAcceptance: address(95)
      },
      accounts: { owner: { address: address(91) } },
      status: { callerCompatibilityVerified: true },
      contracts: {
        usdGTest: address(1),
        seedXPlatform: address(2),
        platformMultisig: address(3),
        curveTableRegistry: address(4),
        curveTable: address(5),
        seedXProjectImplementation: address(6),
        seedXProjectRules: address(7),
        uniswapV4GraduationAdapter: address(8),
        seedXUniswapV4Hook: address(9),
        demoNodeSaleProjectSXSN: address(10),
        demoGraduationProjectSXSG: address(11),
        demoTradingRevenueProjectSXSR: address(12)
      },
      officialUniswapV4: {
        poolManager: address(20),
        positionManager: address(21),
        permit2: address(22),
        universalRouter: address(23),
        stateView: address(24),
        quoter: address(25)
      },
      params: {
        stableDecimals: 6,
        scaleTierName: SCALE_TIER_NAME,
        scaleTier: ethers.id(SCALE_TIER_NAME),
        nodeRaiseTarget: "30000000000",
        nodeCount: 150,
        nodePrice: "200000000",
        maxNodesPerAddress: 150,
        tierVersion: 3,
        tierVersions: {
          scaleTier: 1,
          economicPolicy: 2,
          distributionPolicy: 3
        },
        economicPolicy: ECONOMIC_POLICY,
        distributionPolicy: DISTRIBUTION_POLICY,
        timeConfig: {
          nodeSaleDuration: 1,
          nodeVestingCliffDuration: 2,
          nodeVestingTotalDuration: 3
        },
        curveModel: CURVE_MODEL,
        curveProductionTable: true,
        curvePointCount: 513,
        curveShoulderIntervals: 510,
        curveTokenUnit: (10n ** 18n).toString(),
        curveStableUnit: (10n ** 6n).toString(),
        curveParamsHash: `0x${"11".repeat(32)}`,
        curvePointsHash: `0x${"22".repeat(32)}`,
        curveParameters: {},
        curveAnchors: {},
        floorAllocationBps: 3_482,
        ratchetThresholdBps: 200,
        nodeSubscriber: address(92),
        revenueNodeSubscriber: address(93),
        projectConfigs: {
          SXSN: {
            nodeCount: 100,
            nodePrice: "300000000",
            maxNodesPerAddress: 100,
            feeNodeBps: 1_500,
            feeIssuerBps: 1_500,
            taxNodeBps: 2_500,
            taxIssuerBps: 500
          },
          SXSG: {
            nodeCount: 150,
            nodePrice: "200000000",
            maxNodesPerAddress: 150,
            feeNodeBps: 0,
            feeIssuerBps: 0,
            taxNodeBps: 0,
            taxIssuerBps: 0
          },
          SXSR: {
            nodeCount: 200,
            nodePrice: "150000000",
            maxNodesPerAddress: 200,
            feeNodeBps: 2_000,
            feeIssuerBps: 1_000,
            taxNodeBps: 2_000,
            taxIssuerBps: 1_000
          }
        }
      },
      verification: {
        callerCompatibility,
        localTestEvidence: {
          ratchet: RATCHET_LOCAL_TEST_EVIDENCE,
          distributionGovernance:
            DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE
        },
        liveAcceptance: {
          projectPolicies: {
            SXSN: customProjectPolicy,
            SXSG: sentinelProjectPolicy,
            SXSR: explicitDefaultProjectPolicy
          },
          sxsrTrade: { cashIn: "1000000000" },
          platformRevenueBatch: {
            claims: [{ project: address(11) }],
            submit: { txHash: `0x${"31".repeat(32)}` },
            approve: { txHash: `0x${"32".repeat(32)}` },
            revenueRecipient: address(95),
            actualStableDelta: "1"
          },
          thetaBuy: {
            project: address(12),
            transaction: { txHash: `0x${"35".repeat(32)}` },
            floorAllocationBps: "3482"
          },
          pledgeNeutrality: {
            project: address(12),
            transaction: { txHash: `0x${"36".repeat(32)}` },
            fullUnpledge: { transaction: { txHash: `0x${"37".repeat(32)}` } }
          },
          nonAdminEconomicPolicyProof: { transactionSent: false },
          nonAdminDistributionPolicyProof: { transactionSent: false },
          issuerCustomSplitAcceptance: {
            symbol: "SXSN",
            project: address(10),
            requested: customProjectPolicy.requested,
            snapshot: customProjectPolicy
          },
          invalidIssuerSplitSumProof: { transactionSent: false }
        }
      },
      graduationVerification: { poolId: `0x${"41".repeat(32)}`, tokenId: "1" }
    };

    const config = buildIntegrationConfig(deployment);
    expect(config.abiCompatibility).to.deep.include({
      relativeToPreviousSepoliaRelease: "platformMultisig_changed",
      platformSchemaChanged: false,
      platformMultisigSchemaChanged: true,
      projectSchemaChanged: false,
      createProjectSelector: "0xb64640a7"
    });
    expect(config.platformRevenue).to.deep.include({
      initialRevenueRecipient: address(94),
      revenueRecipientAtAcceptance: address(95),
      recipientGetter: "PlatformMultisig.revenueRecipient()"
    });
    expect(config.platformRevenue.liveAcceptance).to.deep.include({
      stableDeltaAccount: "revenueRecipient",
      multisigStableDelta: "0"
    });
    expect(config.callerPolicy.checkedEntryPoints).to.deep.equal([
      {
        signature:
          "createProject((string,string,bytes32,uint256,uint256,uint256,address,uint256,uint256,uint16,uint16,uint16,uint16,uint256,uint64,uint256))",
        selector: "0xb64640a7"
      },
      { signature: "subscribeNode(uint256)", selector: "0xc475568c" },
      { signature: "buy(uint256,uint256)", selector: "0xd6febde8" },
      { signature: "sell(uint256,uint256)", selector: "0xd79875eb" },
      {
        signature: "pledgeBuy(uint256,uint256,uint256)",
        selector: "0x45bd87e8"
      },
      { signature: "lockNode(uint256)", selector: "0x643e9943" }
    ]);
    expect(config.callerPolicy.liveEvidence).to.deep.include({
      verified: true,
      receiptCount: 18,
      lastVerifiedBlockNumber: 117
    });
    expect(Object.keys(config.callerPolicy.liveEvidence.actors)).to.have.members([
      "eoa",
      "eip7702",
      "contract"
    ]);
    expect(config.scaleTier.version).to.equal(3);
    expect(config.scaleTier.versions.distributionPolicy).to.equal(3);
    expect(config.scaleTier.economicPolicy.buyFeeRate).to.equal(30_000);
    expect(config.scaleTier.distributionPolicy).to.deep.equal(DISTRIBUTION_POLICY);
    expect(config.scaleTier.distributionPolicySetter).to.equal(
      "setTierDistributionPolicy(bytes32,uint16,uint16,uint16,uint16)"
    );
    expect(config.scaleTier.creatorSplitRules.fee).to.deep.include({
      explicitNodeIssuerTotalBps: 3_000,
      graduationLpSafetyRequired: true,
      normalizedCreatorPlusPlatformMinBps: 1_000
    });
    expect(config.scaleTier.creatorSplitRules.fee.zeroPlatformExample).to.deep.equal({
      maxNodeBps: 2_700,
      minIssuerBps: 300
    });
    expect(config.scaleTier.creatorSplitRules.tax).to.deep.include({
      explicitNodeIssuerTotalBps: 3_000,
      graduationLpSafetyRequired: false
    });
    expect(config.curve.productionTable).to.equal(true);
    expect(config.curve.floorAllocationBps).to.equal(3_482);
    expect(config.contracts).not.to.have.property("ratchetAcceptanceHarness");
    expect(config.projectReadApi.taxPolicy).to.equal(
      "taxPolicy():(uint16,uint16,uint16,uint16)"
    );
    expect(config.curveV2Acceptance.ratchetLocalTests).to.deep.equal(
      RATCHET_LOCAL_TEST_EVIDENCE
    );
    expect(config.curveV2Acceptance.distributionGovernanceLocalTests).to.deep.equal(
      DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE
    );
    expect(config.projectGovernance.paramIds[4]).to.equal("fee.floorBps");
    expect(config.projectGovernance.paramIds[9]).to.equal("tax.platformBps");
    expect(config.projects.nodeSale.economicPolicy.fee.nodeBps).to.equal(1_500);
    expect(config.projects.nodeSale.economicPolicy.tax.nodeBps).to.equal(2_500);
    expect(config.curveV2Acceptance.issuerCustomSplitAcceptance.symbol).to.equal("SXSN");
    expect(config.curveV2Acceptance.invalidIssuerSplitSumProof.transactionSent).to.equal(false);
    expect(config.projects.revenueAcceptance.economicPolicy.fee.floorBps).to.equal(6_000);
  });
});
