const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {
  MAINNET_CONFIG,
  assertMainnetManifest,
  protocolVersionFor,
  stringifyJSON,
  writePublicJson
} = require("./lib/robinhood-mainnet-deployment");

const ROOT = path.join(__dirname, "..");
const DEFAULT_MANIFEST = path.join(ROOT, "deployments", "robinhood-mainnet.json");
const DEFAULT_OUTPUT = path.join(ROOT, "config", "robinhood-mainnet-integration.json");

function sha256(content) {
  return `0x${crypto.createHash("sha256").update(content).digest("hex")}`;
}

function assertProductionMainnetManifest(manifest) {
  assertMainnetManifest(manifest, { allowIncomplete: true });
  const verification = manifest.verification || {};
  if (
    manifest.status !== "completed" ||
    manifest.network?.executionMode !== "mainnet" ||
    verification.forkOnly !== false ||
    verification.curveRegistered !== true ||
    verification.tierVersion !== 3 ||
    verification.rolesVerified !== true ||
    verification.dependenciesVerified !== true ||
    verification.multisigReadSmokeExecuted !== true ||
    verification.projectCreationPerformed !== false ||
    !Number.isInteger(verification.finalBlock) ||
    verification.finalBlock !== manifest.deploymentCompletedBlock
  ) {
    throw new Error("Integration config requires a fully verified completed mainnet manifest");
  }
  for (const [step, record] of Object.entries(manifest.transactions || {})) {
    if (record.receipt.blockNumber > manifest.deploymentCompletedBlock) {
      throw new Error(`${step} is later than deploymentCompletedBlock`);
    }
  }
  assertMainnetManifest(manifest);
  return manifest;
}

function assertProtocolVersion(value) {
  if (!/^[a-z0-9_]+$/.test(value || "")) {
    throw new Error("Robinhood protocolVersion contains unsafe path characters");
  }
  return value;
}

function buildIntegrationConfig(
  manifest,
  manifestContent = stringifyJSON(manifest),
  { releaseEvidenceVerified = false } = {}
) {
  assertProductionMainnetManifest(manifest);
  const sourceBundleHash = manifest.build.sourceBundleHash;
  const contracts = manifest.contracts;
  const protocolVersion = assertProtocolVersion(
    manifest.protocolVersion || protocolVersionFor(sourceBundleHash)
  );
  return {
    schemaVersion: 1,
    status: releaseEvidenceVerified
      ? "PRODUCTION_DEPLOYMENT_VERIFIED"
      : "DEPLOYMENT_MANIFEST_DECLARED",
    protocolVersion,
    generatedAt: new Date().toISOString(),
    network: {
      name: MAINNET_CONFIG.networkName,
      chainId: MAINNET_CONFIG.chainId,
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      explorer: MAINNET_CONFIG.explorer,
      rpcDocumentation:
        "docs/SeedX_Robinhood_Mainnet_Frontend_Backend_Handoff_20260831.md"
    },
    release: {
      sourceBundleHash,
      releaseToolingHash: manifest.build.releaseToolingHash,
      configCommitment: manifest.build.configCommitment,
      gitCommit: manifest.build.gitCommit,
      manifestSha256: sha256(manifestContent),
      deploymentStartBlock: manifest.deployer.startBlock,
      deploymentEndBlock: manifest.deploymentCompletedBlock,
      executionMode: manifest.network.executionMode,
      forkOnly: manifest.verification.forkOnly,
      verification: { ...manifest.verification }
    },
    stableToken: {
      address: MAINNET_CONFIG.dependencies.usdG.address,
      name: "Global Dollar",
      symbol: "USDG",
      decimals: 6,
      unit: "1000000",
      upgradeable: true,
      pausable: true
    },
    contracts: {
      seedXPlatform: contracts.seedXPlatform,
      seedXProjectImplementation: contracts.seedXProjectImplementation,
      seedXProjectRules: contracts.seedXProjectRules,
      platformMultisig: contracts.platformMultisig,
      curveTableRegistry: contracts.curveTableRegistry,
      curveTable: contracts.curveTable,
      uniswapV4GraduationAdapter: contracts.uniswapV4GraduationAdapter,
      seedXUniswapV4Hook: contracts.seedXUniswapV4Hook
    },
    uniswapV4: {
      poolManager: MAINNET_CONFIG.dependencies.poolManager.address,
      positionManager: MAINNET_CONFIG.dependencies.positionManager.address,
      permit2: MAINNET_CONFIG.dependencies.permit2.address,
      stateView: MAINNET_CONFIG.dependencies.stateView.address,
      quoter: MAINNET_CONFIG.dependencies.quoter.address,
      universalRouter: MAINNET_CONFIG.dependencies.universalRouter.address,
      universalRouterVersion: MAINNET_CONFIG.dependencies.universalRouter.version,
      exactInputSingleEncoding:
        MAINNET_CONFIG.dependencies.universalRouter.exactInputSingleEncoding,
      minHopPriceX36: MAINNET_CONFIG.dependencies.universalRouter.minHopPriceX36,
      weth: MAINNET_CONFIG.dependencies.weth.address,
      poolFee: MAINNET_CONFIG.platform.poolFee,
      tickSpacing: MAINNET_CONFIG.platform.tickSpacing,
      venue: MAINNET_CONFIG.platform.graduationVenue
    },
    roles: {
      platformPayout: manifest.roles.platformPayout,
      platformAdmin: manifest.roles.platformAdmin,
      creationFeeAdmin: manifest.roles.creationFeeAdmin,
      revenueRecipient: manifest.roles.initialRevenueRecipient,
      signers: manifest.roles.signers,
      threshold: manifest.roles.threshold
    },
    tier: {
      name: MAINNET_CONFIG.tier.name,
      key: MAINNET_CONFIG.tier.key,
      version: manifest.tier.version,
      enabled: manifest.tier.enabled,
      node: manifest.parameters.node,
      timing: manifest.parameters.timing,
      economicPolicy: manifest.parameters.economicPolicy,
      distributionPolicy: manifest.parameters.distributionPolicy,
      curve: {
        model: manifest.curve.model,
        pointCount: manifest.curve.pointCount,
        paramsHash: manifest.curve.paramsHash,
        pointsHash: manifest.curve.pointsHash,
        floorAllocationBps: manifest.parameters.floorAllocationBps,
        ratchetThresholdBps: manifest.parameters.ratchetThresholdBps
      }
    },
    creation: {
      creationFee: manifest.parameters.creationFee,
      nodeRaiseTarget: manifest.parameters.nodeRaiseTarget,
      expectedTierVersionRequired: true,
      payerCannotEqualRevenueRecipientWhenFeeIsNonZero: true
    },
    abi: {
      platform: "abi/SeedXPlatform.json",
      project: "abi/SeedXProject.json",
      platformMultisig: "abi/PlatformMultisig.json",
      registry: "abi/CurveTableRegistry.json",
      curve: "abi/ChunkedCurveTable.json",
      adapter: "abi/UniswapV4GraduationAdapter.json",
      hook: "abi/SeedXUniswapV4Hook.json"
    },
    callerPolicy: {
      contractLayerCallerTypeRestriction: false,
      supportedApplicationCallers: ["EOA", "EIP-7702 delegated account"],
      safeApplicationSupport: false,
      protocolIdentity: "msg.sender"
    },
    indexer: {
      startBlock: manifest.deployer.startBlock,
      batchPlatformRevenueClaimsMayPartiallySucceed: true,
      decimalsMustBeReadFromStableToken: true
    },
    bridge: {
      seedXBridgeContract: null,
      boundary: "application-layer external integration"
    }
  };
}

function main() {
  const manifestPath = path.resolve(process.env.ROBINHOOD_MAINNET_DEPLOYMENT || DEFAULT_MANIFEST);
  const outputPath = path.resolve(process.env.ROBINHOOD_MAINNET_INTEGRATION_OUTPUT || DEFAULT_OUTPUT);
  const content = fs.readFileSync(manifestPath, "utf8");
  const manifest = JSON.parse(content);
  const config = buildIntegrationConfig(manifest, content);
  writePublicJson(outputPath, config, [process.env.ROBINHOOD_RPC_PRIMARY, process.env.ROBINHOOD_RPC_BACKUP]);
  console.log(`Robinhood mainnet integration config: ${outputPath}`);
}

module.exports = {
  assertProductionMainnetManifest,
  assertProtocolVersion,
  buildIntegrationConfig,
  main
};

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
}
