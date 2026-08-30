const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

const CALLER_COMPATIBILITY_ACTIONS = Object.freeze([
  "createProject",
  "subscribeNode",
  "buy",
  "sell",
  "pledgeBuy",
  "lockNode"
]);
const CALLER_COMPATIBILITY_ACTORS = Object.freeze([
  "eoa",
  "eip7702",
  "contract"
]);
const CALLER_COMPATIBILITY_ENTRY_POINTS = Object.freeze([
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

function callerCompatibilitySummary(deployment) {
  const evidence = deployment?.verification?.callerCompatibility;
  if (
    deployment?.status?.callerCompatibilityVerified !== true ||
    evidence?.completed !== true
  ) {
    throw new Error("Integration config requires completed caller-compatibility evidence");
  }

  let receiptCount = 0;
  const actors = {};
  for (const actorType of CALLER_COMPATIBILITY_ACTORS) {
    const actor = evidence.actors?.[actorType];
    if (actor?.walletType !== actorType || !actor.address) {
      throw new Error(`Missing ${actorType} caller-compatibility actor`);
    }
    for (const action of CALLER_COMPATIBILITY_ACTIONS) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(actor.actions?.[action]?.txHash || "")) {
        throw new Error(`Missing ${actorType}.${action} caller-compatibility receipt`);
      }
      receiptCount += 1;
    }
    actors[actorType] = {
      address: actor.address,
      walletType: actor.walletType,
      controller: actor.controller || null,
      createdProject: actor.actions.createProject.event?.project,
      subscriptionProject: actor.subscriptionProject,
      tradingProject: actor.tradingProject
    };
  }
  if (receiptCount !== 18) {
    throw new Error(`Caller-compatibility evidence must contain 18 receipts, got ${receiptCount}`);
  }
  for (const action of CALLER_COMPATIBILITY_ACTIONS) {
    const coverage = evidence.coverage?.[action];
    if (
      !Array.isArray(coverage) ||
      coverage.length !== CALLER_COMPATIBILITY_ACTORS.length ||
      !CALLER_COMPATIBILITY_ACTORS.every((actorType) => coverage.includes(actorType))
    ) {
      throw new Error(`Caller-compatibility coverage is incomplete for ${action}`);
    }
  }

  return {
    verified: true,
    receiptCount,
    lastVerifiedBlockNumber: evidence.lastVerifiedBlockNumber,
    actors,
    coverage: evidence.coverage,
    projects: evidence.projects
  };
}

function buildIntegrationConfig(deployment) {
  if (deployment?.network?.chainId !== 11155111) {
    throw new Error("Integration config requires a live Ethereum Sepolia deployment");
  }
  const contracts = deployment.contracts;
  const uniswap = deployment.officialUniswapV4;
  return {
    protocolVersion: deployment.protocolVersion,
    sourceBundleHash: deployment.build.sourceBundleHash,
    deploymentStartBlock: deployment.deploymentStartBlock,
    abiCompatibility: {
      relativeToPreviousSepoliaRelease: "platformMultisig_changed",
      platformSchemaChanged: false,
      platformMultisigSchemaChanged: true,
      projectSchemaChanged: false,
      createProjectSelector: "0xb64640a7",
      integrationChanges: [
        "PlatformMultisig mutable revenue recipient and automatic stable-token forwarding",
        "caller-type restrictions removed on chain",
        "creator split parameter semantics",
        "contract addresses",
        "source bundle hash",
        "integration config"
      ],
      recommendation: "Use the packaged ABI and do not mix release artifacts."
    },
    callerPolicy: {
      chainCallerTypeRestriction: false,
      acceptedCallers: ["EOA", "EIP-7702 delegated account", "contract account"],
      protocolIdentity: "msg.sender",
      checkedEntryPoints: CALLER_COMPATIBILITY_ENTRY_POINTS,
      subscribeNodeReentrancyScope: "function-local",
      frontendBackendChangesIncluded: false,
      integrationRequirement:
        "Application layers must not reject callers by tx.origin, code length or account type. Contract-account message signatures require a separate ERC-1271-aware application flow where applicable.",
      liveEvidence: callerCompatibilitySummary(deployment)
    },
    network: {
      chainId: deployment.network.chainId,
      chainIdHex: "0xaa36a7",
      chainName: deployment.network.name,
      nativeCurrency: {
        name: "Sepolia Ether",
        symbol: "ETH",
        decimals: 18
      },
      rpcUrl: deployment.network.rpc,
      explorerUrl: deployment.network.explorer,
      faucetUrl: deployment.network.faucet
    },
    contracts: {
      stableTokenAddress: contracts.usdGTest,
      stableTokenSymbol: "USDGTest",
      stableTokenDecimals: deployment.params.stableDecimals,
      platformAddress: contracts.seedXPlatform,
      platformMultisig: contracts.platformMultisig,
      curveTableRegistry: contracts.curveTableRegistry,
      curveTable: contracts.curveTable,
      projectImplementation: contracts.seedXProjectImplementation,
      projectRules: contracts.seedXProjectRules,
      graduationAdapter: contracts.uniswapV4GraduationAdapter,
      uniswapV4Hook: contracts.seedXUniswapV4Hook
    },
    scaleTier: {
      name: deployment.params.scaleTierName,
      id: deployment.params.scaleTier,
      nodeRaiseTarget: deployment.params.nodeRaiseTarget,
      defaultNodeCount: deployment.params.nodeCount,
      defaultNodePrice: deployment.params.nodePrice,
      maxNodesPerAddress: deployment.params.maxNodesPerAddress,
      nodeSaleDuration: deployment.params.timeConfig.nodeSaleDuration,
      nodeVestingCliffDuration:
        deployment.params.timeConfig.nodeVestingCliffDuration,
      nodeVestingTotalDuration:
        deployment.params.timeConfig.nodeVestingTotalDuration,
      version: deployment.params.tierVersion,
      versions: deployment.params.tierVersions,
      economicPolicy: deployment.params.economicPolicy,
      economicPolicyAdmin: deployment.roles.platformAdmin,
      economicPolicySetter:
        "setTierEconomicPolicy(bytes32,uint256,uint256,uint256)",
      distributionPolicy: deployment.params.distributionPolicy,
      distributionPolicyAdmin: deployment.roles.platformAdmin,
      distributionPolicySetter:
        "setTierDistributionPolicy(bytes32,uint16,uint16,uint16,uint16)",
      distributionPolicyGetter:
        "tierDistributionPolicy(bytes32):(uint16,uint16,uint16,uint16)",
      creatorAcknowledgement:
        "Each CreateProjectParams fee/tax node+issuer pair may be 0/0 to use the Tier defaults, or an explicit pair summing to 3000 bps; floor/platform always come from the Tier policy. An explicit fee pair must additionally preserve graduation LP safety; tax has no LP-derived constraint.",
      creatorSplitRules: {
        fee: {
          zeroPairUsesTierDefaults: true,
          explicitNodeIssuerTotalBps: 3_000,
          floorAndPlatformSource: "tierDistributionPolicy",
          graduationLpSafetyRequired: true,
          normalizedCreatorPlusPlatformMinBps: 1_000,
          exactSafetyCheck:
            "10000 - floor(nodeBps * 10000 / (nodeBps + issuerBps + tierPlatformBps)) >= 1000",
          zeroPlatformExample: {
            maxNodeBps: 2_700,
            minIssuerBps: 300
          }
        },
        tax: {
          zeroPairUsesTierDefaults: true,
          explicitNodeIssuerTotalBps: 3_000,
          floorAndPlatformSource: "tierDistributionPolicy",
          graduationLpSafetyRequired: false
        }
      }
    },
    curve: {
      model: deployment.params.curveModel,
      productionTable: deployment.params.curveProductionTable,
      pointCount: deployment.params.curvePointCount,
      shoulderIntervals: deployment.params.curveShoulderIntervals,
      tokenUnit: deployment.params.curveTokenUnit,
      stableUnit: deployment.params.curveStableUnit,
      paramsHash: deployment.params.curveParamsHash,
      pointsHash: deployment.params.curvePointsHash,
      parameters: deployment.params.curveParameters,
      anchors: deployment.params.curveAnchors,
      floorAllocationBps: deployment.params.floorAllocationBps,
      ratchetThresholdBps: deployment.params.ratchetThresholdBps
    },
    projects: {
      nodeSale: {
        symbol: "SXSN",
        address: contracts.demoNodeSaleProjectSXSN,
        issuer: deployment.accounts.owner.address,
        nodeCount: deployment.params.projectConfigs.SXSN.nodeCount,
        nodePrice: deployment.params.projectConfigs.SXSN.nodePrice,
        maxNodesPerAddress:
          deployment.params.projectConfigs.SXSN.maxNodesPerAddress,
        economicPolicy:
          deployment.verification.liveAcceptance.projectPolicies.SXSN
      },
      graduation: {
        symbol: "SXSG",
        address: contracts.demoGraduationProjectSXSG,
        issuer: deployment.accounts.owner.address,
        nodeSubscriber: deployment.params.nodeSubscriber,
        nodeCount: deployment.params.projectConfigs.SXSG.nodeCount,
        nodePrice: deployment.params.projectConfigs.SXSG.nodePrice,
        maxNodesPerAddress:
          deployment.params.projectConfigs.SXSG.maxNodesPerAddress,
        economicPolicy:
          deployment.verification.liveAcceptance.projectPolicies.SXSG,
        poolId: deployment.graduationVerification.poolId,
        lpNftTokenId: deployment.graduationVerification.tokenId
      },
      revenueAcceptance: {
        symbol: "SXSR",
        address: contracts.demoTradingRevenueProjectSXSR,
        issuer: deployment.accounts.owner.address,
        nodeSubscriber: deployment.params.revenueNodeSubscriber,
        nodeCount: deployment.params.projectConfigs.SXSR.nodeCount,
        nodePrice: deployment.params.projectConfigs.SXSR.nodePrice,
        maxNodesPerAddress:
          deployment.params.projectConfigs.SXSR.maxNodesPerAddress,
        economicPolicy:
          deployment.verification.liveAcceptance.projectPolicies.SXSR,
        liveBuyCashIn:
          deployment.verification.liveAcceptance.sxsrTrade.cashIn
      }
    },
    projectReadApi: {
      pledgePosition: "pledgePosition(address):(uint256,uint256,uint256)",
      vestingConfig: "vestingConfig():(uint256,uint256)",
      maxNodesPerAddress: "maxNodesPerAddress():uint256",
      currentPrice: "currentPrice():uint256",
      floorAllocationBps: "floorAllocationBps():uint16",
      ratchetThresholdBps: "ratchetThresholdBps():uint16",
      feeFloorBps: "feeFloorBps():uint16",
      feeNodeBps: "feeNodeBps():uint16",
      feeIssuerBps: "feeIssuerBps():uint16",
      feePlatformBps: "feePlatformBps():uint16",
      taxPolicy: "taxPolicy():(uint16,uint16,uint16,uint16)",
      issuer: "issuer():address",
      curveTable: "curveTable():address",
      nodeSaleDeadline: "nodeSaleDeadline():uint256",
      claimableFees: "claimableFees(address):uint256",
      claimableTaxes: "claimableTaxes(address):uint256",
      parameterSource:
        "Read each Project's frozen maxNodesPerAddress and node vesting durations from the Project; use SeedXPlatform.scaleTiers(scaleTier) only for current Tier defaults."
    },
    projectGovernance: {
      distributionNodeRule:
        "nodeBps is derived as 10000 - floorBps - issuerBps - platformBps",
      adjustmentRule:
        "Both the explicitly targeted recipient and the derived node share must remain within the existing 20% per-proposal adjustment bound; execution revalidates after the timelock.",
      paramIds: {
        4: "fee.floorBps",
        5: "fee.issuerBps",
        6: "fee.platformBps",
        7: "tax.floorBps",
        8: "tax.issuerBps",
        9: "tax.platformBps",
        10: "lpFee.creatorBps (unchanged)",
        11: "lpFee.platformBps (unchanged)",
        12: "ratchetThresholdBps (unchanged)"
      }
    },
    platformRevenue: {
      batchMethod:
        "PlatformMultisig.batchClaimPlatformRevenue((address project,bool claimFees,bool claimTaxes)[])",
      initialRevenueRecipient: deployment.roles.initialRevenueRecipient,
      revenueRecipientAtAcceptance: deployment.roles.revenueRecipientAtAcceptance,
      recipientGetter: "PlatformMultisig.revenueRecipient()",
      recipientUpdate: "PlatformMultisig.updateRevenueRecipient(address) via an approved self-call",
      authorization:
        "Submit a PlatformMultisig self-call and reach the existing signer threshold; at most 32 projects per batch.",
      routing:
        "Creation fees and newly claimed Project platform fee/tax revenue are sent to the current revenueRecipient; pre-existing Multisig token balances are not swept.",
      liveAcceptance: {
        projects:
          deployment.verification.liveAcceptance.platformRevenueBatch.claims.map(
            (claim) => claim.project
          ),
        submitTxHash:
          deployment.verification.liveAcceptance.platformRevenueBatch.submit.txHash,
        approveAndExecuteTxHash:
          deployment.verification.liveAcceptance.platformRevenueBatch.approve.txHash,
        stableDeltaAccount: "revenueRecipient",
        multisigStableDelta: "0",
        stableDelta:
          deployment.verification.liveAcceptance.platformRevenueBatch.actualStableDelta
      }
    },
    curveV2Acceptance: {
      ratchetLocalTests: deployment.verification.localTestEvidence.ratchet,
      distributionGovernanceLocalTests:
        deployment.verification.localTestEvidence.distributionGovernance,
      thetaBuy: {
        project: deployment.verification.liveAcceptance.thetaBuy.project,
        txHash: deployment.verification.liveAcceptance.thetaBuy.transaction.txHash,
        floorAllocationBps:
          deployment.verification.liveAcceptance.thetaBuy.floorAllocationBps,
        coreInvariants:
          deployment.verification.liveAcceptance.thetaBuy.coreInvariants
      },
      pledgeNeutrality: {
        project: deployment.verification.liveAcceptance.pledgeNeutrality.project,
        pledgeTxHash:
          deployment.verification.liveAcceptance.pledgeNeutrality.transaction.txHash,
        fullUnpledgeTxHash:
          deployment.verification.liveAcceptance.pledgeNeutrality.fullUnpledge.transaction.txHash,
        coreInvariants:
          deployment.verification.liveAcceptance.pledgeNeutrality.coreInvariants,
        fullUnpledgeCoreInvariants:
          deployment.verification.liveAcceptance.pledgeNeutrality.fullUnpledge.coreInvariants
      },
      sellReconciliation: deployment.verification.contractFixes?.profitTax?.result
        ? {
            txHash:
              deployment.transactions.graduation.contractFixes.profitTaxSell.txHash,
            event:
              deployment.verification.contractFixes.profitTax.result
                .floorPoolReconciliation,
            coreInvariants:
              deployment.verification.contractFixes.profitTax.result
                .coreInvariantsAfterSell
          }
        : null,
      nonAdminEconomicPolicyProof:
        deployment.verification.liveAcceptance.nonAdminEconomicPolicyProof,
      nonAdminDistributionPolicyProof:
        deployment.verification.liveAcceptance.nonAdminDistributionPolicyProof,
      issuerCustomSplitAcceptance:
        deployment.verification.liveAcceptance.issuerCustomSplitAcceptance,
      invalidIssuerSplitSumProof:
        deployment.verification.liveAcceptance.invalidIssuerSplitSumProof
    },
    graduationPermissions: {
      triggerGraduation: "issuer-only",
      executeGraduation: "permissionless-when-ready",
      issuerGetter: "issuer()"
    },
    officialUniswapV4: {
      poolManager: uniswap.poolManager,
      positionManager: uniswap.positionManager,
      permit2: uniswap.permit2,
      universalRouter: uniswap.universalRouter,
      stateView: uniswap.stateView,
      quoter: uniswap.quoter
    },
    features: {
      graduationEnabled: true,
      lpFeeCollectionEnabled: true,
      bridgeEnabled: true,
      bridgeMode: "testnet",
      bridgeScope:
        "Relay testnet route: Sepolia native ETH <-> Base Sepolia native ETH. This is an application feature and does not deploy a SeedX bridge contract."
    }
  };
}

function writeIntegrationConfig(deployment, target) {
  const output =
    target || path.join(ROOT, "config", "sepolia-integration.json");
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(
    output,
    `${JSON.stringify(buildIntegrationConfig(deployment), null, 2)}\n`
  );
  return output;
}

module.exports = { buildIntegrationConfig, writeIntegrationConfig };

if (require.main === module) {
  const deploymentPath =
    process.argv[2] || path.join(ROOT, "deployments", "sepolia.json");
  const target = process.argv[3];
  if (!fs.existsSync(deploymentPath)) {
    throw new Error(`Missing Sepolia deployment record: ${deploymentPath}`);
  }
  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  console.log(writeIntegrationConfig(deployment, target));
}
