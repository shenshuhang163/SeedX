const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { computeSourceBundleHash } = require("./lib/source-bundle");
const {
  MAINNET_CONFIG,
  REQUIRED_TRANSACTION_STEPS,
  TIER_KEY,
  TIER_NAME,
  assertMainnetManifest,
  computeReleaseToolingHash,
  rpcEndpointFingerprint,
  writePublicJson
} = require("./lib/robinhood-mainnet-deployment");
const { buildDeploymentPlan } = require("./deploy-robinhood-mainnet");
const {
  ALL_HOOK_MASK,
  CURVE_MODEL,
  CURVE_POINT_COUNT,
  EIP1967_IMPLEMENTATION_SLOT,
  EXPECTED_CHAIN_ID,
  EXTERNAL_CODE_HASHES,
  HOOK_FLAGS,
  assertAddress,
  assertBigInt,
  assertHash,
  canonicalMainnetCurve,
  implementationAddressFromStorage,
  jsonStringify,
  sameAddress,
  sanitizeVerifierError,
  verifyBuildCommitments,
  verifyRuntimeArtifact,
  verifyTransactionRecords
} = require("./lib/robinhood-mainnet-verify");

const { ethers } = hre;
const ROOT = path.join(__dirname, "..");
const DEFAULT_MANIFEST_PATH = path.join(ROOT, "deployments", "robinhood-mainnet.json");
const DEFAULT_REPORT_DIRECTORY = path.join(ROOT, "deployments");
const EXTERNAL_ABI = {
  usdG: [
    "function name() view returns (string)",
    "function symbol() view returns (string)",
    "function decimals() view returns (uint8)",
    "function paused() view returns (bool)"
  ],
  positionManager: [
    "function poolManager() view returns (address)",
    "function permit2() view returns (address)"
  ]
};

function fail(message) {
  throw new Error(message);
}

function sha256Content(content) {
  return `0x${crypto.createHash("sha256").update(content).digest("hex")}`;
}

function rpcLabel() {
  const configured = String(process.env.ROBINHOOD_RPC_LABEL || "primary").toLowerCase();
  return ["primary", "backup", "official", "configured", "fork"].includes(configured)
    ? configured
    : "configured";
}

function assertRpcEndpointIdentity(label, fingerprint, executionMode) {
  if (executionMode === "hardhat-fork") {
    if (label !== "fork") fail("Fork verifier RPC label must be fork");
    return fingerprint;
  }
  const expected = MAINNET_CONFIG.rpcEndpointFingerprints?.[label];
  if (!expected || !/^0x[0-9a-fA-F]{64}$/.test(fingerprint || "") ||
    fingerprint.toLowerCase() !== expected.toLowerCase()) {
    fail(`Mainnet verifier RPC endpoint does not match the frozen ${label} endpoint`);
  }
  return fingerprint;
}

function configuredRpcEndpointFingerprint() {
  const config = hre.network.config || hre.config.networks?.[hre.network.name] || {};
  const endpoint = config.url || config.forking?.url;
  return rpcEndpointFingerprint(endpoint);
}

function assertVerifierProviderClient(executionMode, clientVersion) {
  const hardhat = /hardhat/i.test(String(clientVersion || ""));
  if (executionMode === "mainnet" && hardhat) {
    fail("Mainnet verifier cannot use a Hardhat provider");
  }
  if (executionMode === "hardhat-fork" && !hardhat) {
    fail("Fork verifier requires a Hardhat provider");
  }
  return String(clientVersion);
}

function readManifest(filePath) {
  if (!fs.existsSync(filePath)) fail("Robinhood mainnet deployment manifest is missing");
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    fail("Robinhood mainnet deployment manifest is not valid JSON");
  }
  return assertMainnetManifest(manifest);
}

function assertVerifierExecutionMode(manifest, executionMode, networkName) {
  if (!['mainnet', 'hardhat-fork'].includes(executionMode)) {
    fail("Verifier execution mode must be mainnet or hardhat-fork");
  }
  if (
    executionMode === "mainnet" &&
    (networkName !== "robinhood" ||
      manifest.network?.executionMode !== "mainnet" ||
      manifest.verification?.forkOnly !== false)
  ) {
    fail("Mainnet verifier requires a mainnet manifest and --network robinhood");
  }
  if (
    executionMode === "hardhat-fork" &&
    (networkName !== "hardhat" ||
      manifest.network?.executionMode !== "hardhat-fork" ||
      manifest.verification?.forkOnly !== true)
  ) {
    fail("Fork verifier requires a fork-only manifest and --network hardhat");
  }
  return executionMode;
}

function verifyDeploymentPlanCommitments(manifest, plan) {
  if (JSON.stringify(manifest.deploymentPlan) !== JSON.stringify(plan.publicPlan)) {
    fail("Manifest deploymentPlan does not match the deterministic plan");
  }
  const actualSteps = Object.keys(manifest.transactions || {}).sort();
  const expectedSteps = [...REQUIRED_TRANSACTION_STEPS].sort();
  if (JSON.stringify(actualSteps) !== JSON.stringify(expectedSteps)) {
    fail("Manifest transaction set does not exactly match the deterministic plan");
  }
  for (const item of plan.publicPlan) {
    const record = manifest.transactions[item.step];
    const request = plan.requests[item.step];
    assertAddress(ethers, record.from, MAINNET_CONFIG.deployer, `${item.step}.from`);
    if (record.nonce !== item.nonce || record.calldataHash !== item.calldataHash) {
      fail(`${item.step} nonce or calldata hash does not match the deterministic plan`);
    }
    assertHash(ethers.keccak256(record.calldata), ethers.keccak256(request.data), `${item.step}.calldata`);
    assertBigInt(record.value, request.value || 0n, `${item.step}.value`);
    if (request.to) assertAddress(ethers, record.to, request.to, `${item.step}.to`);
    else if (record.to !== null) fail(`${item.step}.to must be null for contract creation`);
    if (item.predictedAddress) {
      assertAddress(ethers, record.createdAddress, item.predictedAddress, `${item.step}.createdAddress`);
    } else if (record.createdAddress !== null) {
      fail(`${item.step}.createdAddress must be null`);
    }
  }

  const fixedSigners = new Set(MAINNET_CONFIG.roles.signers.map((address) => address.toLowerCase()));
  const submitters = new Set();
  const approvers = new Set();
  for (const call of plan.multisigPlan) {
    const submit = manifest.transactions[`${call.key}-submit`];
    const approve = manifest.transactions[`${call.key}-approve`];
    for (const [label, record, calldata] of [
      ["submit", submit, call.submitCalldata],
      ["approve", approve, call.approveCalldata]
    ]) {
      if (!fixedSigners.has(String(record.from).toLowerCase())) {
        fail(`${call.key}-${label} was not sent by a fixed PlatformMultisig signer`);
      }
      assertAddress(ethers, record.to, manifest.contracts.platformMultisig, `${call.key}-${label}.to`);
      assertHash(ethers.keccak256(record.calldata), ethers.keccak256(calldata), `${call.key}-${label}.calldata`);
      assertBigInt(record.value, 0, `${call.key}-${label}.value`);
    }
    submitters.add(ethers.getAddress(submit.from));
    approvers.add(ethers.getAddress(approve.from));
  }
  if (
    submitters.size !== 1 ||
    approvers.size !== 1 ||
    [...submitters][0] === [...approvers][0]
  ) {
    fail("PlatformMultisig submitter and approver nonce lanes are not consistently bound");
  }
  return {
    ownerTransactionCount: plan.publicPlan.length,
    multisigTransactionCount: plan.multisigPlan.length,
    submitter: [...submitters][0],
    approver: [...approvers][0]
  };
}

function verifyManifestCommitments(manifest, expectedCurve) {
  if (
    manifest.network.name !== MAINNET_CONFIG.networkName ||
    manifest.network.chainId !== MAINNET_CONFIG.chainId ||
    manifest.network.explorer !== MAINNET_CONFIG.explorer ||
    manifest.network.gasToken !== MAINNET_CONFIG.gasToken
  ) {
    fail("Manifest network commitment mismatch");
  }
  if (JSON.stringify(manifest.compiler) !== JSON.stringify(MAINNET_CONFIG.compiler)) {
    fail("Manifest compiler commitment mismatch");
  }
  if (
    manifest.curve.model !== CURVE_MODEL ||
    Number(manifest.curve.pointCount) !== CURVE_POINT_COUNT
  ) {
    fail("Manifest curve model or point count mismatch");
  }
  assertHash(manifest.curve.paramsHash, expectedCurve.paramsHash, "Manifest curve.paramsHash");
  assertHash(manifest.curve.pointsHash, expectedCurve.pointsHash, "Manifest curve.pointsHash");
  for (const [name, expected] of Object.entries(expectedCurve.params)) {
    assertBigInt(manifest.curve.parameters?.[name], expected, `Manifest curve.parameters.${name}`);
  }
  for (const [name, expected] of Object.entries({
    x1: expectedCurve.params.x1,
    priceAtX1: expectedCurve.params.fOpen,
    x2: expectedCurve.params.x2,
    priceAtX2: expectedCurve.prices[expectedCurve.prices.length - 2],
    sRef: expectedCurve.params.sRef,
    priceAtSRef: expectedCurve.params.pRef
  })) {
    assertBigInt(manifest.curve.anchors?.[name], expected, `Manifest curve.anchors.${name}`);
  }
  for (const [name, expected] of Object.entries(MAINNET_CONFIG.dependencies)) {
    assertHash(
      manifest.integrity.dependencyCodeHashes?.[name],
      expected.runtimeCodeHash,
      `Manifest integrity.dependencyCodeHashes.${name}`
    );
  }
  assertAddress(
    ethers,
    manifest.integrity.hookAddress,
    manifest.contracts.seedXUniswapV4Hook,
    "Manifest integrity.hookAddress"
  );
  if (
    manifest.integrity.hookFlags !== "0x2200" ||
    manifest.integrity.noProjectCreated !== true ||
    manifest.verification?.projectCreationPerformed !== false
  ) {
    fail("Manifest Hook flags or no-project commitment mismatch");
  }
}

async function codeEvidence(provider, label, expected, blockTag) {
  const code = await provider.getCode(expected.address, blockTag);
  if (code === "0x") fail(`${label} has no runtime code`);
  const codeHash = ethers.keccak256(code);
  assertHash(codeHash, expected.runtimeCodeHash, `${label}.runtimeCodeHash`);
  const frozenHash = EXTERNAL_CODE_HASHES[label];
  if (frozenHash) assertHash(codeHash, frozenHash, `${label}.frozenRuntimeCodeHash`);
  return {
    address: ethers.getAddress(expected.address),
    runtimeBytes: (code.length - 2) / 2,
    codeHash
  };
}

async function verifyExternalDependencies(provider, manifest, blockTag) {
  const evidence = {};
  for (const [label, expected] of Object.entries(MAINNET_CONFIG.dependencies)) {
    const recorded = manifest.dependencies[label];
    assertAddress(ethers, recorded.address, expected.address, `dependencies.${label}`);
    assertHash(
      recorded.runtimeCodeHash,
      expected.runtimeCodeHash,
      `dependencies.${label}.manifestRuntimeCodeHash`
    );
    evidence[label] = await codeEvidence(provider, label, expected, blockTag);
  }

  const usdGConfig = MAINNET_CONFIG.dependencies.usdG;
  const implementationStorage = await provider.getStorage(
    usdGConfig.address,
    EIP1967_IMPLEMENTATION_SLOT,
    blockTag
  );
  const implementation = implementationAddressFromStorage(ethers, implementationStorage);
  assertAddress(ethers, implementation, usdGConfig.implementation, "USDG implementation");
  const implementationCode = await provider.getCode(implementation, blockTag);
  if (implementationCode === "0x") fail("USDG implementation has no runtime code");
  const implementationCodeHash = ethers.keccak256(implementationCode);
  assertHash(
    implementationCodeHash,
    usdGConfig.implementationCodeHash,
    "USDG implementation runtimeCodeHash"
  );
  assertHash(
    implementationCodeHash,
    EXTERNAL_CODE_HASHES.usdGImplementation,
    "USDG implementation frozenRuntimeCodeHash"
  );

  const usdG = new ethers.Contract(usdGConfig.address, EXTERNAL_ABI.usdG, provider);
  const [name, symbol, decimals, paused] = await Promise.all([
    usdG.name({ blockTag }),
    usdG.symbol({ blockTag }),
    usdG.decimals({ blockTag }),
    usdG.paused({ blockTag })
  ]);
  if (name !== "Global Dollar" || symbol !== "USDG" || decimals !== 6n || paused !== false) {
    fail("USDG metadata or paused state mismatch");
  }
  evidence.usdG = {
    ...evidence.usdG,
    name,
    symbol,
    decimals: Number(decimals),
    paused,
    implementation,
    implementationRuntimeBytes: (implementationCode.length - 2) / 2,
    implementationCodeHash
  };

  const positionManager = new ethers.Contract(
    MAINNET_CONFIG.dependencies.positionManager.address,
    EXTERNAL_ABI.positionManager,
    provider
  );
  const [poolManager, permit2] = await Promise.all([
    positionManager.poolManager({ blockTag }),
    positionManager.permit2({ blockTag })
  ]);
  assertAddress(
    ethers,
    poolManager,
    MAINNET_CONFIG.dependencies.poolManager.address,
    "PositionManager.poolManager"
  );
  assertAddress(
    ethers,
    permit2,
    MAINNET_CONFIG.dependencies.permit2.address,
    "PositionManager.permit2"
  );
  evidence.positionManager.poolManager = ethers.getAddress(poolManager);
  evidence.positionManager.permit2 = ethers.getAddress(permit2);
  return evidence;
}

async function verifySeedXRuntimes(provider, manifest, blockTag) {
  const contracts = manifest.contracts;
  const specs = [
    ["curveTableRegistry", "CurveTableRegistry", {}],
    ["seedXProjectRules", "SeedXProjectRules", { requireLibrarySelfAddress: true }],
    [
      "seedXProjectImplementation",
      "SeedXProject",
      { libraries: { SeedXProjectRules: contracts.seedXProjectRules } }
    ],
    ["platformMultisig", "PlatformMultisig", {}],
    ["seedXPlatform", "SeedXPlatform", {}],
    ["uniswapV4GraduationAdapter", "UniswapV4GraduationAdapter", {}],
    ["seedXUniswapV4Hook", "SeedXUniswapV4Hook", {}],
    ["curveTable", "ChunkedCurveTable", {}]
  ];
  const evidence = {};
  for (const [key, artifactName, options] of specs) {
    evidence[key] = await verifyRuntimeArtifact({
      hre,
      provider,
      ethers,
      label: key,
      address: contracts[key],
      artifactName,
      blockTag,
      ...options
    });
    assertHash(
      evidence[key].codeHash,
      manifest.integrity.runtimeCodeHashes[key],
      `integrity.runtimeCodeHashes.${key}`
    );
  }
  return evidence;
}

async function verifyMultisig(provider, manifest, blockTag, expectedPlan) {
  const multisig = await ethers.getContractAt(
    "PlatformMultisig",
    manifest.contracts.platformMultisig,
    provider
  );
  const [signers, threshold, revenueRecipient, configVersion, transactionCount] = await Promise.all([
    multisig.getSigners({ blockTag }),
    multisig.threshold({ blockTag }),
    multisig.revenueRecipient({ blockTag }),
    multisig.configVersion({ blockTag }),
    multisig.transactionCount({ blockTag })
  ]);
  if (signers.length !== MAINNET_CONFIG.roles.signers.length) {
    fail("PlatformMultisig signer count mismatch");
  }
  for (let index = 0; index < signers.length; index += 1) {
    assertAddress(
      ethers,
      signers[index],
      MAINNET_CONFIG.roles.signers[index],
      `PlatformMultisig.signers[${index}]`
    );
    if (!(await multisig.isSigner(signers[index], { blockTag }))) {
      fail(`PlatformMultisig.signers[${index}] is not active`);
    }
  }
  assertBigInt(threshold, MAINNET_CONFIG.roles.threshold, "PlatformMultisig.threshold");
  assertAddress(
    ethers,
    revenueRecipient,
    MAINNET_CONFIG.roles.revenueRecipient,
    "PlatformMultisig.revenueRecipient"
  );
  assertBigInt(configVersion, 0, "PlatformMultisig.configVersion");
  assertBigInt(
    transactionCount,
    expectedPlan.multisigPlan.length,
    "PlatformMultisig.transactionCount"
  );
  const plannedTransactions = [];
  for (const call of expectedPlan.multisigPlan) {
    const transaction = await multisig.transactions(call.transactionId, { blockTag });
    assertAddress(
      ethers,
      transaction.target,
      call.target,
      `PlatformMultisig.transactions(${call.transactionId}).target`
    );
    assertBigInt(transaction.value, 0, `PlatformMultisig.transactions(${call.transactionId}).value`);
    assertHash(
      ethers.keccak256(transaction.data),
      ethers.keccak256(call.data),
      `PlatformMultisig.transactions(${call.transactionId}).data`
    );
    assertBigInt(
      transaction.approvalCount,
      MAINNET_CONFIG.roles.threshold,
      `PlatformMultisig.transactions(${call.transactionId}).approvalCount`
    );
    assertBigInt(
      transaction.configVersion,
      0,
      `PlatformMultisig.transactions(${call.transactionId}).configVersion`
    );
    if (transaction.createdAt === 0n || transaction.executed !== true) {
      fail(`PlatformMultisig.transactions(${call.transactionId}) is not finalized`);
    }
    const approvals = await Promise.all(
      MAINNET_CONFIG.roles.signers.map((signer) =>
        multisig.approvedBy(call.transactionId, signer, { blockTag })
      )
    );
    if (approvals.filter(Boolean).length !== MAINNET_CONFIG.roles.threshold) {
      fail(`PlatformMultisig.transactions(${call.transactionId}) approval set mismatch`);
    }
    plannedTransactions.push({
      transactionId: call.transactionId,
      target: ethers.getAddress(transaction.target),
      calldataHash: ethers.keccak256(transaction.data),
      approvalCount: Number(transaction.approvalCount),
      executed: transaction.executed
    });
  }
  const recipientCode = await provider.getCode(revenueRecipient, blockTag);
  if (recipientCode === "0x") fail("PlatformMultisig revenueRecipient has no runtime code");
  return {
    address: ethers.getAddress(multisig.target),
    signers: signers.map(ethers.getAddress),
    threshold: Number(threshold),
    revenueRecipient: ethers.getAddress(revenueRecipient),
    revenueRecipientCodeHash: ethers.keccak256(recipientCode),
    configVersion: Number(configVersion),
    transactionCount: transactionCount.toString(),
    plannedTransactions
  };
}

async function verifyPlatform(provider, manifest, runtimes, curve, blockTag) {
  const platform = await ethers.getContractAt(
    "SeedXPlatform",
    manifest.contracts.seedXPlatform,
    provider
  );
  const [
    stableToken,
    stableDecimals,
    stableUnit,
    nodeRaiseTarget,
    platformPayout,
    platformAdmin,
    creationFeeAdmin,
    projectImplementation,
    curveRegistry,
    trustedGraduationAdapter,
    trustedGraduationAdapterCodeHash,
    graduationVenue,
    creationFee,
    projectCount,
    tier,
    tierVersion,
    economicPolicy,
    distributionPolicy,
    curveCodeHash,
    nodeRaiseTargetUnits,
    productionCurvePointCount
  ] = await Promise.all([
    platform.stableToken({ blockTag }),
    platform.stableDecimals({ blockTag }),
    platform.stableUnit({ blockTag }),
    platform.nodeRaiseTarget({ blockTag }),
    platform.platformPayout({ blockTag }),
    platform.platformAdmin({ blockTag }),
    platform.creationFeeAdmin({ blockTag }),
    platform.projectImplementation({ blockTag }),
    platform.curveRegistry({ blockTag }),
    platform.trustedGraduationAdapter({ blockTag }),
    platform.trustedGraduationAdapterCodeHash({ blockTag }),
    platform.graduationVenue({ blockTag }),
    platform.creationFee({ blockTag }),
    platform.projectCount({ blockTag }),
    platform.scaleTiers(TIER_KEY, { blockTag }),
    platform.scaleTierVersion(TIER_KEY, { blockTag }),
    platform.tierEconomicPolicy(TIER_KEY, { blockTag }),
    platform.tierDistributionPolicy(TIER_KEY, { blockTag }),
    platform.curveCodeHashByTier(TIER_KEY, { blockTag }),
    platform.NODE_RAISE_TARGET_UNITS({ blockTag }),
    platform.PRODUCTION_CURVE_POINT_COUNT({ blockTag })
  ]);

  assertAddress(ethers, stableToken, MAINNET_CONFIG.dependencies.usdG.address, "Platform.stableToken");
  assertBigInt(stableDecimals, 6, "Platform.stableDecimals");
  assertBigInt(stableUnit, 1_000_000, "Platform.stableUnit");
  assertBigInt(nodeRaiseTarget, MAINNET_CONFIG.tier.node.raiseTarget, "Platform.nodeRaiseTarget");
  for (const [label, actual] of Object.entries({ platformPayout, platformAdmin, creationFeeAdmin })) {
    assertAddress(ethers, actual, manifest.contracts.platformMultisig, `Platform.${label}`);
  }
  assertAddress(
    ethers,
    projectImplementation,
    manifest.contracts.seedXProjectImplementation,
    "Platform.projectImplementation"
  );
  assertAddress(ethers, curveRegistry, manifest.contracts.curveTableRegistry, "Platform.curveRegistry");
  assertAddress(
    ethers,
    trustedGraduationAdapter,
    manifest.contracts.uniswapV4GraduationAdapter,
    "Platform.trustedGraduationAdapter"
  );
  assertHash(
    trustedGraduationAdapterCodeHash,
    runtimes.uniswapV4GraduationAdapter.codeHash,
    "Platform.trustedGraduationAdapterCodeHash"
  );
  assertBigInt(graduationVenue, MAINNET_CONFIG.platform.graduationVenue, "Platform.graduationVenue");
  assertBigInt(creationFee, MAINNET_CONFIG.platform.creationFee, "Platform.creationFee");
  assertBigInt(projectCount, 0, "Platform.projectCount");
  assertBigInt(nodeRaiseTargetUnits, 30_000, "Platform.NODE_RAISE_TARGET_UNITS");
  assertBigInt(
    productionCurvePointCount,
    CURVE_POINT_COUNT,
    "Platform.PRODUCTION_CURVE_POINT_COUNT"
  );

  const expectedTier = {
    curveTable: manifest.contracts.curveTable,
    graduationAdapter: manifest.contracts.uniswapV4GraduationAdapter,
    fOpen: curve.params.fOpen,
    minNodeCount: MAINNET_CONFIG.tier.node.minCount,
    defaultNodeCount: MAINNET_CONFIG.tier.node.defaultCount,
    maxNodeCount: MAINNET_CONFIG.tier.node.maxCount,
    minNodePrice: MAINNET_CONFIG.tier.node.minPrice,
    defaultNodePrice: MAINNET_CONFIG.tier.node.defaultPrice,
    maxNodePrice: MAINNET_CONFIG.tier.node.maxPrice,
    ...MAINNET_CONFIG.tier.timing,
    curveParamsHash: curve.paramsHash,
    curvePointsHash: curve.pointsHash
  };
  for (const key of ["curveTable", "graduationAdapter"]) {
    assertAddress(ethers, tier[key], expectedTier[key], `Platform.scaleTier.${key}`);
  }
  for (const key of [
    "fOpen",
    "minNodeCount",
    "defaultNodeCount",
    "maxNodeCount",
    "minNodePrice",
    "defaultNodePrice",
    "maxNodePrice",
    "nodeSaleDuration",
    "nodeVestingCliffDuration",
    "nodeVestingTotalDuration",
    "governanceVotingPeriod",
    "governanceTimelock",
    "graduationMinTradingDuration",
    "graduationNotice",
    "graduationVolumeWindow",
    "graduationTurnoverThresholdBps"
  ]) {
    assertBigInt(tier[key], expectedTier[key], `Platform.scaleTier.${key}`);
  }
  assertHash(tier.curveParamsHash, curve.paramsHash, "Platform.scaleTier.curveParamsHash");
  assertHash(tier.curvePointsHash, curve.pointsHash, "Platform.scaleTier.curvePointsHash");
  if (tier.enabled !== true) fail("Platform scale tier is not enabled");
  assertBigInt(tierVersion, 3, "Platform.scaleTierVersion");
  for (const [key, expected] of Object.entries(MAINNET_CONFIG.tier.economicPolicy)) {
    assertBigInt(economicPolicy[key], expected, `Platform.tierEconomicPolicy.${key}`);
  }
  for (const [key, expected] of Object.entries(MAINNET_CONFIG.tier.distributionPolicy)) {
    assertBigInt(distributionPolicy[key], expected, `Platform.tierDistributionPolicy.${key}`);
  }
  assertHash(curveCodeHash, runtimes.curveTable.codeHash, "Platform.curveCodeHashByTier");

  return {
    address: ethers.getAddress(platform.target),
    stableToken: ethers.getAddress(stableToken),
    stableDecimals: Number(stableDecimals),
    stableUnit: stableUnit.toString(),
    nodeRaiseTarget: nodeRaiseTarget.toString(),
    platformPayout: ethers.getAddress(platformPayout),
    platformAdmin: ethers.getAddress(platformAdmin),
    creationFeeAdmin: ethers.getAddress(creationFeeAdmin),
    projectImplementation: ethers.getAddress(projectImplementation),
    curveRegistry: ethers.getAddress(curveRegistry),
    trustedGraduationAdapter: ethers.getAddress(trustedGraduationAdapter),
    trustedGraduationAdapterCodeHash,
    graduationVenue: Number(graduationVenue),
    creationFee: creationFee.toString(),
    projectCount: Number(projectCount),
    tier: {
      name: TIER_NAME,
      key: TIER_KEY,
      enabled: true,
      version: Number(tierVersion)
    }
  };
}

async function verifyAdapterAndHook(provider, manifest, runtimes, blockTag) {
  const adapter = await ethers.getContractAt(
    "UniswapV4GraduationAdapter",
    manifest.contracts.uniswapV4GraduationAdapter,
    provider
  );
  const hook = await ethers.getContractAt(
    "SeedXUniswapV4Hook",
    manifest.contracts.seedXUniswapV4Hook,
    provider
  );
  const [
    positionManager,
    poolManager,
    permit2,
    poolFee,
    tickSpacing,
    hookAddress,
    dependencyCodeHashes,
    collecting,
    hookPoolManager,
    hookPositionManager,
    hookAdapter,
    declaredHookFlags
  ] = await Promise.all([
    adapter.positionManager({ blockTag }),
    adapter.poolManager({ blockTag }),
    adapter.permit2({ blockTag }),
    adapter.poolFee({ blockTag }),
    adapter.tickSpacing({ blockTag }),
    adapter.hook({ blockTag }),
    adapter.dependencyCodeHashes({ blockTag }),
    adapter.collecting({ blockTag }),
    hook.poolManager({ blockTag }),
    hook.positionManager({ blockTag }),
    hook.adapter({ blockTag }),
    hook.HOOK_FLAGS({ blockTag })
  ]);
  const expectedDependencies = {
    positionManager: MAINNET_CONFIG.dependencies.positionManager,
    poolManager: MAINNET_CONFIG.dependencies.poolManager,
    permit2: MAINNET_CONFIG.dependencies.permit2
  };
  for (const [key, actual] of Object.entries({ positionManager, poolManager, permit2 })) {
    assertAddress(ethers, actual, expectedDependencies[key].address, `Adapter.${key}`);
  }
  assertBigInt(poolFee, MAINNET_CONFIG.platform.poolFee, "Adapter.poolFee");
  assertBigInt(tickSpacing, MAINNET_CONFIG.platform.tickSpacing, "Adapter.tickSpacing");
  assertAddress(ethers, hookAddress, manifest.contracts.seedXUniswapV4Hook, "Adapter.hook");
  assertHash(
    dependencyCodeHashes.positionManagerCodeHash,
    expectedDependencies.positionManager.runtimeCodeHash,
    "Adapter.positionManagerCodeHash"
  );
  assertHash(
    dependencyCodeHashes.poolManagerCodeHash,
    expectedDependencies.poolManager.runtimeCodeHash,
    "Adapter.poolManagerCodeHash"
  );
  assertHash(
    dependencyCodeHashes.permit2CodeHash,
    expectedDependencies.permit2.runtimeCodeHash,
    "Adapter.permit2CodeHash"
  );
  if (collecting !== false) fail("Adapter.collecting must be false");

  assertAddress(ethers, hookPoolManager, poolManager, "Hook.poolManager");
  assertAddress(ethers, hookPositionManager, positionManager, "Hook.positionManager");
  assertAddress(ethers, hookAdapter, adapter.target, "Hook.adapter");
  assertBigInt(declaredHookFlags, HOOK_FLAGS, "Hook.HOOK_FLAGS");
  if ((BigInt(hook.target) & ALL_HOOK_MASK) !== HOOK_FLAGS) fail("Hook address flags mismatch");

  const expectedAdapter = ethers.getCreateAddress({
    from: manifest.contracts.seedXPlatform,
    nonce: 1
  });
  assertAddress(ethers, adapter.target, expectedAdapter, "Platform-created Adapter");
  const hookSalt = manifest.integrity?.hookSalt;
  if (!/^0x[0-9a-fA-F]{64}$/.test(hookSalt || "")) fail("Manifest hookSalt is missing");
  const hookArtifact = await hre.artifacts.readArtifact("SeedXUniswapV4Hook");
  const constructorArguments = ethers.AbiCoder.defaultAbiCoder().encode(
    ["address", "address", "address"],
    [poolManager, positionManager, adapter.target]
  );
  const hookInitCodeHash = ethers.keccak256(
    ethers.concat([hookArtifact.bytecode, constructorArguments])
  );
  const expectedHook = ethers.getCreate2Address(adapter.target, hookSalt, hookInitCodeHash);
  assertAddress(ethers, hook.target, expectedHook, "CREATE2 Hook");
  assertHash(runtimes.uniswapV4GraduationAdapter.codeHash, manifest.integrity.runtimeCodeHashes.uniswapV4GraduationAdapter, "Adapter runtime");
  assertHash(runtimes.seedXUniswapV4Hook.codeHash, manifest.integrity.runtimeCodeHashes.seedXUniswapV4Hook, "Hook runtime");

  return {
    address: ethers.getAddress(adapter.target),
    positionManager: ethers.getAddress(positionManager),
    poolManager: ethers.getAddress(poolManager),
    permit2: ethers.getAddress(permit2),
    poolFee: Number(poolFee),
    tickSpacing: Number(tickSpacing),
    collecting,
    hook: ethers.getAddress(hook.target),
    hookSalt: hookSalt.toLowerCase(),
    hookFlags: `0x${HOOK_FLAGS.toString(16)}`,
    create2InitCodeHash: hookInitCodeHash
  };
}

async function readCurvePoints(curveContract, expectedCurve, blockTag) {
  const batchSize = 24;
  for (let start = 0; start < CURVE_POINT_COUNT; start += batchSize) {
    const end = Math.min(start + batchSize, CURVE_POINT_COUNT);
    const points = await Promise.all(
      Array.from({ length: end - start }, (_, offset) =>
        curveContract.pointAt(start + offset, { blockTag })
      )
    );
    for (let offset = 0; offset < points.length; offset += 1) {
      const index = start + offset;
      assertBigInt(points[offset].supply, expectedCurve.supplies[index], `Curve.pointAt(${index}).supply`);
      assertBigInt(points[offset].price, expectedCurve.prices[index], `Curve.pointAt(${index}).price`);
    }
  }
}

async function verifyCurveAndRegistry(provider, manifest, runtimes, expectedCurve, blockTag) {
  const curve = await ethers.getContractAt("ChunkedCurveTable", manifest.contracts.curveTable, provider);
  const registry = await ethers.getContractAt(
    "CurveTableRegistry",
    manifest.contracts.curveTableRegistry,
    provider
  );
  const [
    paramsHash,
    pointsHash,
    owner,
    finalized,
    productionTable,
    pointCount,
    productionMinimum,
    openingPrice,
    factoryCreated,
    registration,
    registered,
    byParams,
    byCommitment
  ] = await Promise.all([
    curve.paramsHash({ blockTag }),
    curve.pointsHash({ blockTag }),
    curve.owner({ blockTag }),
    curve.finalized({ blockTag }),
    curve.productionTable({ blockTag }),
    curve.pointCount({ blockTag }),
    curve.PRODUCTION_MIN_POINTS({ blockTag }),
    curve.rawPriceAtSupply(0, { blockTag }),
    registry.factoryCreated(curve.target, { blockTag }),
    registry.registrations(curve.target, { blockTag }),
    registry.isRegistered(curve.target, expectedCurve.paramsHash, expectedCurve.pointsHash, {
      blockTag
    }),
    registry.tableByParamsHash(expectedCurve.paramsHash, { blockTag }),
    registry.tableByCommitment(
      ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(
          ["bytes32", "bytes32"],
          [expectedCurve.paramsHash, expectedCurve.pointsHash]
        )
      ),
      { blockTag }
    )
  ]);
  assertHash(paramsHash, expectedCurve.paramsHash, "Curve.paramsHash");
  assertHash(pointsHash, expectedCurve.pointsHash, "Curve.pointsHash");
  assertAddress(ethers, owner, MAINNET_CONFIG.deployer, "Curve.owner");
  if (finalized !== true || productionTable !== true || factoryCreated !== true || registered !== true) {
    fail("Curve finalized/production/registry status mismatch");
  }
  assertBigInt(pointCount, CURVE_POINT_COUNT, "Curve.pointCount");
  assertBigInt(productionMinimum, CURVE_POINT_COUNT, "Curve.PRODUCTION_MIN_POINTS");
  assertBigInt(openingPrice, expectedCurve.params.fOpen, "Curve.rawPriceAtSupply(0)");
  assertHash(registration.paramsHash, expectedCurve.paramsHash, "Registry.registration.paramsHash");
  assertHash(registration.pointsHash, expectedCurve.pointsHash, "Registry.registration.pointsHash");
  assertHash(registration.codeHash, runtimes.curveTable.codeHash, "Registry.registration.codeHash");
  if (registration.productionTable !== true) fail("Registry registration is not production");
  assertAddress(ethers, byParams, curve.target, "Registry.tableByParamsHash");
  assertAddress(ethers, byCommitment, curve.target, "Registry.tableByCommitment");
  await readCurvePoints(curve, expectedCurve, blockTag);
  return {
    address: ethers.getAddress(curve.target),
    model: CURVE_MODEL,
    owner: ethers.getAddress(owner),
    finalized,
    productionTable,
    pointCount: Number(pointCount),
    paramsHash,
    pointsHash,
    allPointsMatched: true,
    registry: ethers.getAddress(registry.target),
    registered
  };
}

async function verifyRobinhoodMainnet({
  manifestPath = DEFAULT_MANIFEST_PATH,
  executionMode = null
} = {}) {
  const provider = ethers.provider;
  const network = await provider.getNetwork();
  if (network.chainId !== EXPECTED_CHAIN_ID) {
    fail(`Unexpected chainId ${network.chainId}; expected ${EXPECTED_CHAIN_ID}`);
  }
  const manifestContent = fs.readFileSync(manifestPath);
  const manifest = readManifest(manifestPath);
  const manifestSha256 = sha256Content(manifestContent);
  const resolvedExecutionMode = executionMode ||
    (hre.network.name === "hardhat" ? "hardhat-fork" : "mainnet");
  assertVerifierExecutionMode(manifest, resolvedExecutionMode, hre.network.name);
  const providerClient = assertVerifierProviderClient(
    resolvedExecutionMode,
    await hre.network.provider.send("web3_clientVersion")
  );
  const resolvedRpcLabel = resolvedExecutionMode === "hardhat-fork" ? "fork" : rpcLabel();
  const resolvedRpcFingerprint = assertRpcEndpointIdentity(
    resolvedRpcLabel,
    configuredRpcEndpointFingerprint(),
    resolvedExecutionMode
  );
  if (resolvedExecutionMode === "hardhat-fork" && process.env.SEEDX_ROBINHOOD_FORK !== "1") {
    fail("Fork verifier requires SEEDX_ROBINHOOD_FORK=1");
  }
  const sourceBundleHash = computeSourceBundleHash(ROOT);
  const releaseToolingHash = computeReleaseToolingHash(ROOT);
  const planRunner = new ethers.VoidSigner(MAINNET_CONFIG.deployer, provider);
  const expectedDeploymentPlan = await buildDeploymentPlan(
    planRunner,
    Number(manifest.deployer.startNonce)
  );
  const build = verifyBuildCommitments(manifest, {
    sourceBundleHash,
    releaseToolingHash,
    configCommitment: expectedDeploymentPlan.configCommitment
  });
  for (const [key, expectedAddress] of Object.entries(expectedDeploymentPlan.addresses)) {
    assertAddress(ethers, manifest.contracts[key], expectedAddress, `deploymentPlan.${key}`);
  }
  const deploymentPlan = verifyDeploymentPlanCommitments(manifest, expectedDeploymentPlan);
  assertAddress(ethers, manifest.deployer.address, MAINNET_CONFIG.deployer, "deployer");
  if (manifest.tier.name !== TIER_NAME || manifest.tier.id.toLowerCase() !== TIER_KEY) {
    fail("Manifest Tier identity mismatch");
  }

  const expectedCurve = canonicalMainnetCurve(ethers);
  verifyManifestCommitments(manifest, expectedCurve);
  const blockNumber = await provider.getBlockNumber();
  const block = await provider.getBlock(blockNumber);
  if (!block) fail("Unable to read verifier snapshot block");
  const deploymentCompletedBlock = await provider.getBlock(manifest.deploymentCompletedBlock);
  if (!deploymentCompletedBlock || blockNumber < manifest.deploymentCompletedBlock) {
    fail("Unable to confirm the deployment completion block");
  }
  const dependencies = await verifyExternalDependencies(provider, manifest, blockNumber);
  const runtimes = await verifySeedXRuntimes(provider, manifest, blockNumber);
  const multisig = await verifyMultisig(
    provider,
    manifest,
    blockNumber,
    expectedDeploymentPlan
  );
  const platform = await verifyPlatform(provider, manifest, runtimes, expectedCurve, blockNumber);
  const adapter = await verifyAdapterAndHook(provider, manifest, runtimes, blockNumber);
  const curve = await verifyCurveAndRegistry(
    provider,
    manifest,
    runtimes,
    expectedCurve,
    blockNumber
  );
  const transactions = await verifyTransactionRecords(
    provider,
    ethers,
    manifest.transactions,
    manifest.deployer.startBlock,
    manifest.network.executionMode
  );
  if (transactions.lastBlock > manifest.deploymentCompletedBlock) {
    fail("A deployment transaction is later than deploymentCompletedBlock");
  }

  return {
    schemaVersion: 1,
    verified: true,
    executionMode: resolvedExecutionMode,
    forkOnly: manifest.verification.forkOnly,
    rpcLabel: resolvedRpcLabel,
    rpcEndpointFingerprint: resolvedRpcFingerprint,
    network: {
      name: MAINNET_CONFIG.networkName,
      chainId: Number(network.chainId),
      snapshotBlockNumber: blockNumber,
      snapshotBlockHash: block.hash,
      providerClient,
      deploymentCompletedBlock: manifest.deploymentCompletedBlock,
      deploymentCompletedBlockHash: deploymentCompletedBlock.hash
    },
    build,
    deploymentPlan,
    manifest: {
      schemaVersion: manifest.schemaVersion,
      status: manifest.status,
      executionMode: manifest.network.executionMode,
      forkOnly: manifest.verification.forkOnly,
      verification: { ...manifest.verification },
      sha256: manifestSha256,
      deploymentCompletedBlock: manifest.deploymentCompletedBlock,
      deploymentCompletedBlockHash: deploymentCompletedBlock.hash,
      generatedAt: manifest.generatedAt
    },
    dependencies,
    runtimes,
    multisig,
    platform,
    adapter,
    curve,
    transactions
  };
}

function verifierReportPath(label = rpcLabel()) {
  const safeLabel = ["primary", "backup", "official", "configured", "fork"].includes(label)
    ? label
    : "configured";
  return path.join(DEFAULT_REPORT_DIRECTORY, `robinhood-mainnet-verifier-${safeLabel}.json`);
}

async function main() {
  const manifestPath = process.env.ROBINHOOD_MAINNET_MANIFEST
    ? path.resolve(process.env.ROBINHOOD_MAINNET_MANIFEST)
    : DEFAULT_MANIFEST_PATH;
  const executionMode = process.env.ROBINHOOD_VERIFIER_MODE ||
    (hre.network.name === "hardhat" ? "hardhat-fork" : "mainnet");
  const outputPath = path.resolve(
    process.env.ROBINHOOD_MAINNET_VERIFIER_REPORT || verifierReportPath()
  );
  const secrets = [
    process.env.ROBINHOOD_RPC,
    process.env.ROBINHOOD_BACKUP_RPC,
    process.env.ROBINHOOD_RPC_PRIMARY,
    process.env.ROBINHOOD_RPC_BACKUP,
    process.env.ROBINHOOD_MAINNET_FORK_RPC
  ];
  try {
    const report = await verifyRobinhoodMainnet({ manifestPath, executionMode });
    report.completedAt = new Date().toISOString();
    writePublicJson(outputPath, report, secrets);
    console.log(jsonStringify(report));
    return report;
  } catch (error) {
    const failed = {
      schemaVersion: 1,
      verified: false,
      executionMode,
      forkOnly: executionMode === "hardhat-fork",
      rpcLabel: rpcLabel(),
      rpcEndpointFingerprint: (() => {
        try {
          return configuredRpcEndpointFingerprint();
        } catch {
          return null;
        }
      })(),
      error: sanitizeVerifierError(error, secrets),
      completedAt: new Date().toISOString()
    };
    writePublicJson(outputPath, failed, secrets);
    console.log(jsonStringify(failed));
    process.exitCode = 1;
    return failed;
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  DEFAULT_MANIFEST_PATH,
  assertVerifierProviderClient,
  assertVerifierExecutionMode,
  assertRpcEndpointIdentity,
  configuredRpcEndpointFingerprint,
  readManifest,
  rpcLabel,
  rpcEndpointFingerprint,
  sha256Content,
  verifierReportPath,
  verifyAdapterAndHook,
  verifyCurveAndRegistry,
  verifyExternalDependencies,
  verifyMultisig,
  verifyManifestCommitments,
  verifyDeploymentPlanCommitments,
  verifyPlatform,
  verifyRobinhoodMainnet,
  verifySeedXRuntimes
};
