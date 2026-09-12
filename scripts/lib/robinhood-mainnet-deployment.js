const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ethers } = require("ethers");
const {
  STANDARD_CURVE_MODEL,
  standardProductionCurve,
  standardProductionParamsHash
} = require("./curve");

const MANIFEST_SCHEMA_VERSION = 1;
const PROGRESS_SCHEMA_VERSION = 2;
const TIER_NAME = "robinhood-uniswap-v4-production";
const TIER_KEY = "0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922";
const TOKEN_UNIT = 10n ** 18n;
const STABLE_UNIT = 10n ** 6n;
const REQUIRED_TRANSACTION_STEPS = Object.freeze([
  "deploy-curve-table-registry",
  "deploy-seedx-project-rules",
  "deploy-seedx-project-implementation",
  "deploy-platform-multisig",
  "deploy-seedx-platform",
  "create-production-curve",
  "append-production-curve-0-63",
  "append-production-curve-64-127",
  "append-production-curve-128-191",
  "append-production-curve-192-255",
  "append-production-curve-256-319",
  "append-production-curve-320-383",
  "append-production-curve-384-447",
  "append-production-curve-448-511",
  "append-production-curve-512-512",
  "finalize-production-curve",
  "register-production-curve",
  "multisig-read-smoke-submit",
  "multisig-read-smoke-approve",
  "configure-scale-tier-submit",
  "configure-scale-tier-approve",
  "configure-economic-policy-submit",
  "configure-economic-policy-approve",
  "configure-distribution-policy-submit",
  "configure-distribution-policy-approve"
]);
const OWNER_TRANSACTION_STEPS = Object.freeze(REQUIRED_TRANSACTION_STEPS.slice(0, 17));
const DEPLOYMENT_STEP_CONTRACT = Object.freeze({
  "deploy-curve-table-registry": "curveTableRegistry",
  "deploy-seedx-project-rules": "seedXProjectRules",
  "deploy-seedx-project-implementation": "seedXProjectImplementation",
  "deploy-platform-multisig": "platformMultisig",
  "deploy-seedx-platform": "seedXPlatform"
});
const RELEASE_TOOLING_FILES = Object.freeze([
  ".npmrc",
  ".nvmrc",
  "hardhat.config.js",
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "scripts/check-release.js",
  "scripts/check-robinhood-mainnet.js",
  "scripts/build-robinhood-mainnet-handoff.js",
  "scripts/check-robinhood-mainnet-gas-budget.js",
  "scripts/create-handoff-zip.py",
  "scripts/deploy-robinhood-mainnet.js",
  "scripts/generate-robinhood-mainnet-integration-config.js",
  "scripts/run-robinhood-mainnet-fork-e2e.js",
  "scripts/test-robinhood-mainnet-fork-e2e.js",
  "scripts/verify-robinhood-mainnet-source.js",
  "scripts/verify-robinhood-mainnet.js",
  "scripts/lib/robinhood-mainnet-deployment.js",
  "scripts/lib/robinhood-mainnet-fork-e2e.js",
  "scripts/lib/robinhood-mainnet-gas-budget.js",
  "scripts/lib/robinhood-mainnet-source-verification.js",
  "scripts/lib/robinhood-mainnet-verify.js",
  "scripts/lib/curve.js",
  "scripts/lib/uniswap-v4-hook.js",
  "scripts/lib/source-bundle.js"
]);

const MAINNET_CONFIG = Object.freeze({
  chainId: 4663,
  networkName: "Robinhood Chain Mainnet",
  explorer: "https://robinhoodchain.blockscout.com",
  gasToken: "ETH",
  rpcEndpointFingerprints: Object.freeze({
    primary: "0xb0add711eb389545148e327648443dd087c0bec8868ca143213ad9671c532cdd",
    backup: "0xcb872dec21f831c37ef75477b283c1210e9da6a9a6df68f3ed23d67db3ae6372"
  }),
  deployer: "0x896f82E06D10C6Ef8889883facF444124374D543",
  roles: Object.freeze({
    signers: Object.freeze([
      "0x922803Ddab6d85F5baad111510ae9258d88E3cb6",
      "0x1e77e0186d619fFDc8F96494BC96BE012e7f6cB4",
      "0xfffA23A8717c7967c8dD936E944BB7EAdB3B6b4C"
    ]),
    threshold: 2,
    revenueRecipient: "0x21B192463bE9Cdf29365bF89211Fd8b7DfAC51Ba"
  }),
  dependencies: Object.freeze({
    usdG: Object.freeze({
      address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
      runtimeCodeHash: "0x864cc9ad53b338b82da1f7cab85ab0b3d5c8861acb422b6fec63cf36234f36a6",
      implementation: "0x68184C449E1a8f34fA18d289737129FD27B66f8F",
      implementationCodeHash: "0x3a551ac5c744af57e68a1d1431ac403c0f516ffd7d224a75746aee11fc4f3baf"
    }),
    poolManager: Object.freeze({
      address: "0x8366a39CC670B4001A1121B8F6A443A643e40951",
      runtimeCodeHash: "0xbd3881180b547f5fe817545743cfb4343e96b1bc6640dcd70c106b0066e95626"
    }),
    positionManager: Object.freeze({
      address: "0x58daec3116aae6D93017bAAea7749052E8a04fA7",
      runtimeCodeHash: "0xc873e135dc9aaec88489cfbad146b4cb49d6a32e0d80326377784b7ba17670b2"
    }),
    permit2: Object.freeze({
      address: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
      runtimeCodeHash: "0x5208783f52488f7d3493e5e38311ab707c1d75457fe472a19b0b4d57d66a7fca"
    }),
    stateView: Object.freeze({
      address: "0xF3334192D15450CdD385c8B70e03f9A6bD9E673b",
      runtimeCodeHash: "0x7d9c591e0956fd89d98feb4ffcfe8bf1f7a62bd485edd979fa21d104b49878a6"
    }),
    quoter: Object.freeze({
      address: "0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94",
      runtimeCodeHash: "0xd707b1da8cb165e5ea35a3b4450d971eb562ec171e23492aa117036b78a868f6"
    }),
    universalRouter: Object.freeze({
      address: "0x8876789976dEcBfCbBbe364623C63652db8C0904",
      runtimeCodeHash: "0x2ce6aaaf9f4151f5e1cbf774668772f17f532ae11b15e9284fd0a072a8b0fbde",
      version: "2.1.1",
      exactInputSingleEncoding:
        "tuple(tuple(address,address,uint24,int24,address),bool,uint128,uint128,uint256,bytes)",
      minHopPriceX36: "0"
    }),
    weth: Object.freeze({
      address: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73",
      runtimeCodeHash: "0x5706be52f64875fee65a2cec0d80e47a23d8793cbe85d214b48445e2d05f5353"
    })
  }),
  tier: Object.freeze({
    name: TIER_NAME,
    key: TIER_KEY,
    node: Object.freeze({
      minCount: 100,
      defaultCount: 150,
      maxCount: 200,
      minPrice: 150n * STABLE_UNIT,
      defaultPrice: 200n * STABLE_UNIT,
      maxPrice: 300n * STABLE_UNIT,
      raiseTarget: 30_000n * STABLE_UNIT
    }),
    timing: Object.freeze({
      nodeSaleDuration: 90 * 24 * 60 * 60,
      nodeVestingCliffDuration: 30 * 24 * 60 * 60,
      nodeVestingTotalDuration: 365 * 24 * 60 * 60,
      governanceVotingPeriod: 7 * 24 * 60 * 60,
      governanceTimelock: 24 * 60 * 60,
      graduationMinTradingDuration: 180 * 24 * 60 * 60,
      graduationNotice: 7 * 24 * 60 * 60,
      graduationVolumeWindow: 30 * 24 * 60 * 60,
      graduationTurnoverThresholdBps: 1_000
    }),
    economicPolicy: Object.freeze({
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000
    }),
    distributionPolicy: Object.freeze({
      floorBps: 6_000,
      nodeBps: 2_000,
      issuerBps: 1_000,
      platformBps: 1_000
    })
  }),
  platform: Object.freeze({
    creationFee: 100n * STABLE_UNIT,
    graduationVenue: 1,
    poolFee: 3_000,
    tickSpacing: 60,
    floorAllocationBps: 3_482,
    ratchetThresholdBps: 200
  }),
  compiler: Object.freeze({
    solc: "0.8.24",
    optimizer: true,
    optimizerRuns: 0,
    viaIR: true,
    evmVersion: "paris"
  })
});

const REGISTRY_INTERFACE = new ethers.Interface([
  "function createProductionCurve(bytes32 paramsHash,address builder) returns (address table)",
  "function registerProductionCurve(address table)"
]);
const CURVE_INTERFACE = new ethers.Interface([
  "function appendPoints(uint256[] supplies,uint256[] prices)",
  "function finalize()"
]);
const MULTISIG_INTERFACE = new ethers.Interface([
  "function submit(address target,uint256 value,bytes data) returns (uint256 transactionId)",
  "function approve(uint256 transactionId)"
]);
const STABLE_INTERFACE = new ethers.Interface([
  "function balanceOf(address account) view returns (uint256)"
]);
const PLATFORM_INTERFACE = new ethers.Interface([
  "function setScaleTier(bytes32 scaleTier,address curveTable,address graduationAdapter,uint256 fOpen,uint256 minNodeCount,uint256 defaultNodeCount,uint256 maxNodeCount,uint256 minNodePrice,uint256 defaultNodePrice,uint256 maxNodePrice,uint256 nodeSaleDuration,uint256 nodeVestingCliffDuration,uint256 nodeVestingTotalDuration,uint256 governanceVotingPeriod,uint256 governanceTimelock,uint256 graduationMinTradingDuration,uint256 graduationNotice,uint256 graduationVolumeWindow,uint256 graduationTurnoverThresholdBps,bytes32 curveParamsHash,bytes32 curvePointsHash,bool enabled)",
  "function setTierEconomicPolicy(bytes32 scaleTier,uint256 buyFeeRate,uint256 sellFeeRate,uint256 profitTaxRate)",
  "function setTierDistributionPolicy(bytes32 scaleTier,uint16 floorBps,uint16 nodeBps,uint16 issuerBps,uint16 platformBps)"
]);

function stringifyJSON(value) {
  return JSON.stringify(
    value,
    (_key, item) => (typeof item === "bigint" ? item.toString() : item),
    2
  );
}

function computeReleaseToolingHash(root) {
  const hash = crypto.createHash("sha256");
  for (const relative of RELEASE_TOOLING_FILES) {
    const file = path.join(root, relative);
    const content = fs.readFileSync(file);
    hash.update(`${relative.length}:${relative}:${content.length}:`);
    hash.update(content);
  }
  return `0x${hash.digest("hex")}`;
}

function canonicalMainnetCurve() {
  const curve = standardProductionCurve(TOKEN_UNIT, STABLE_UNIT);
  const paramsHash = standardProductionParamsHash(ethers, curve.params);
  const pointsHash = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256[]", "uint256[]"],
      [curve.supplies, curve.prices]
    )
  );
  if (
    STANDARD_CURVE_MODEL !== "seedx-derived-endpoint-normalized-tanh-v2" ||
    curve.supplies.length !== 513 ||
    paramsHash !== "0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a" ||
    pointsHash !== "0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62"
  ) {
    throw new Error("Robinhood mainnet canonical curve commitment mismatch");
  }
  return { ...curve, paramsHash, pointsHash };
}

function sanitizeRpc(value) {
  if (!value) return null;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Invalid RPC URL");
  }
  return `${parsed.protocol}//${parsed.hostname}`;
}

function rpcEndpointFingerprint(endpoint) {
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error("RPC endpoint is missing or invalid");
  }
  parsed.hash = "";
  const query = [...parsed.searchParams.entries()].sort(
    ([leftKey, leftValue], [rightKey, rightValue]) =>
      leftKey.localeCompare(rightKey, "en") || leftValue.localeCompare(rightValue, "en")
  );
  parsed.search = "";
  for (const [key, value] of query) parsed.searchParams.append(key, value);
  return `0x${crypto.createHash("sha256").update(parsed.toString()).digest("hex")}`;
}

function assertNoSecrets(value) {
  const forbiddenKeys = new Set([
    "privatekey",
    "mnemonic",
    "secret",
    "rpc",
    "rpcurl",
    "primaryrpc",
    "backuprpc",
    "rawtransaction"
  ]);
  const visit = (item, location) => {
    if (typeof item === "string") {
      if (/quiknode\.pro\/[A-Za-z0-9_-]{8,}/i.test(item)) {
        throw new Error(`Sensitive RPC credential found at ${location}`);
      }
      return;
    }
    if (!item || typeof item !== "object") return;
    for (const [key, child] of Object.entries(item)) {
      if (forbiddenKeys.has(key.toLowerCase())) {
        throw new Error(`Forbidden sensitive field ${location}.${key}`);
      }
      visit(child, `${location}.${key}`);
    }
  };
  visit(value, "manifest");
}

function dependencyAddresses() {
  return Object.fromEntries(
    Object.entries(MAINNET_CONFIG.dependencies).map(([name, dependency]) => [
      name,
      dependency.address
    ])
  );
}

function buildManifestTemplate({
  sourceBundleHash,
  releaseToolingHash = null,
  configCommitment = null,
  gitCommit,
  startBlock,
  startNonce,
  contracts,
  dependencySnapshot,
  deploymentPlan,
  mode = "dry-run",
  executionMode = mode === "broadcast" ? "mainnet" : "mainnet-dry-run"
}) {
  const curve = canonicalMainnetCurve();
  const multisig = contracts.platformMultisig;
  const manifest = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    protocolVersion: protocolVersionFor(sourceBundleHash),
    status: mode === "broadcast" ? "in_progress" : "planned",
    network: {
      name: MAINNET_CONFIG.networkName,
      chainId: MAINNET_CONFIG.chainId,
      explorer: MAINNET_CONFIG.explorer,
      gasToken: MAINNET_CONFIG.gasToken,
      executionMode,
      rpcPolicy: {
        broadcast: "primary-only",
        backup: "read-only-recovery",
        credentialsPersisted: false,
        endpointFingerprints: { ...MAINNET_CONFIG.rpcEndpointFingerprints }
      }
    },
    compiler: MAINNET_CONFIG.compiler,
    build: {
      sourceBundleHash,
      releaseToolingHash,
      configCommitment,
      gitCommit: gitCommit || null,
      nodeVersion: process.version
    },
    deployer: {
      address: MAINNET_CONFIG.deployer,
      startNonce,
      startBlock
    },
    roles: {
      platformPayout: multisig,
      platformAdmin: multisig,
      creationFeeAdmin: multisig,
      initialRevenueRecipient: MAINNET_CONFIG.roles.revenueRecipient,
      signers: [...MAINNET_CONFIG.roles.signers],
      threshold: MAINNET_CONFIG.roles.threshold
    },
    contracts: { ...contracts },
    dependencies: dependencySnapshot || Object.fromEntries(
      Object.entries(MAINNET_CONFIG.dependencies).map(([name, item]) => [name, { ...item }])
    ),
    tier: {
      name: MAINNET_CONFIG.tier.name,
      id: MAINNET_CONFIG.tier.key,
      version: 0,
      enabled: false
    },
    curve: {
      model: STANDARD_CURVE_MODEL,
      pointCount: curve.supplies.length,
      paramsHash: curve.paramsHash,
      pointsHash: curve.pointsHash,
      parameters: Object.fromEntries(
        Object.entries(curve.params).map(([name, value]) => [name, value.toString()])
      ),
      anchors: {
        x1: curve.params.x1.toString(),
        priceAtX1: curve.params.fOpen.toString(),
        x2: curve.params.x2.toString(),
        priceAtX2: curve.prices[curve.prices.length - 2].toString(),
        sRef: curve.params.sRef.toString(),
        priceAtSRef: curve.params.pRef.toString()
      }
    },
    parameters: {
      stableDecimals: 6,
      stableUnit: STABLE_UNIT.toString(),
      creationFee: MAINNET_CONFIG.platform.creationFee.toString(),
      nodeRaiseTarget: MAINNET_CONFIG.tier.node.raiseTarget.toString(),
      node: Object.fromEntries(
        Object.entries(MAINNET_CONFIG.tier.node).map(([name, value]) => [
          name,
          typeof value === "bigint" ? value.toString() : value
        ])
      ),
      timing: { ...MAINNET_CONFIG.tier.timing },
      economicPolicy: { ...MAINNET_CONFIG.tier.economicPolicy },
      distributionPolicy: { ...MAINNET_CONFIG.tier.distributionPolicy },
      graduationVenue: MAINNET_CONFIG.platform.graduationVenue,
      poolFee: MAINNET_CONFIG.platform.poolFee,
      tickSpacing: MAINNET_CONFIG.platform.tickSpacing,
      floorAllocationBps: MAINNET_CONFIG.platform.floorAllocationBps,
      ratchetThresholdBps: MAINNET_CONFIG.platform.ratchetThresholdBps
    },
    deploymentPlan: deploymentPlan || [],
    transactions: {},
    integrity: {
      runtimeCodeHashes: {},
      dependencyCodeHashes: Object.fromEntries(
        Object.entries(MAINNET_CONFIG.dependencies).map(([name, item]) => [
          name,
          item.runtimeCodeHash
        ])
      ),
      hookFlags: "0x2200",
      noProjectCreated: true
    },
    generatedAt: new Date().toISOString()
  };
  assertMainnetManifest(manifest, { allowIncomplete: true });
  return manifest;
}

function assertAddress(value, label) {
  if (!ethers.isAddress(value)) throw new Error(`${label} must be an address`);
  return ethers.getAddress(value);
}

function sameAddress(left, right) {
  if (left == null || right == null) return left == null && right == null;
  try {
    return ethers.getAddress(left) === ethers.getAddress(right);
  } catch {
    return false;
  }
}

function expectedOwnerCallData(manifest) {
  const curve = canonicalMainnetCurve();
  const expected = {
    "create-production-curve": REGISTRY_INTERFACE.encodeFunctionData(
      "createProductionCurve",
      [curve.paramsHash, MAINNET_CONFIG.deployer]
    ),
    "finalize-production-curve": CURVE_INTERFACE.encodeFunctionData("finalize"),
    "register-production-curve": REGISTRY_INTERFACE.encodeFunctionData(
      "registerProductionCurve",
      [manifest.contracts.curveTable]
    )
  };
  for (let start = 0; start < curve.supplies.length; start += 64) {
    const end = Math.min(start + 64, curve.supplies.length);
    expected[`append-production-curve-${start}-${end - 1}`] =
      CURVE_INTERFACE.encodeFunctionData("appendPoints", [
        curve.supplies.slice(start, end),
        curve.prices.slice(start, end)
      ]);
  }
  return expected;
}

function expectedMultisigCalls(manifest) {
  const curve = canonicalMainnetCurve();
  const timing = MAINNET_CONFIG.tier.timing;
  const node = MAINNET_CONFIG.tier.node;
  const economic = MAINNET_CONFIG.tier.economicPolicy;
  const distribution = MAINNET_CONFIG.tier.distributionPolicy;
  const calls = [
    {
      key: "multisig-read-smoke",
      target: MAINNET_CONFIG.dependencies.usdG.address,
      data: STABLE_INTERFACE.encodeFunctionData("balanceOf", [
        manifest.contracts.platformMultisig
      ])
    },
    {
      key: "configure-scale-tier",
      target: manifest.contracts.seedXPlatform,
      data: PLATFORM_INTERFACE.encodeFunctionData("setScaleTier", [
        TIER_KEY,
        manifest.contracts.curveTable,
        manifest.contracts.uniswapV4GraduationAdapter,
        curve.params.fOpen,
        node.minCount,
        node.defaultCount,
        node.maxCount,
        node.minPrice,
        node.defaultPrice,
        node.maxPrice,
        timing.nodeSaleDuration,
        timing.nodeVestingCliffDuration,
        timing.nodeVestingTotalDuration,
        timing.governanceVotingPeriod,
        timing.governanceTimelock,
        timing.graduationMinTradingDuration,
        timing.graduationNotice,
        timing.graduationVolumeWindow,
        timing.graduationTurnoverThresholdBps,
        curve.paramsHash,
        curve.pointsHash,
        true
      ])
    },
    {
      key: "configure-economic-policy",
      target: manifest.contracts.seedXPlatform,
      data: PLATFORM_INTERFACE.encodeFunctionData("setTierEconomicPolicy", [
        TIER_KEY,
        economic.buyFeeRate,
        economic.sellFeeRate,
        economic.profitTaxRate
      ])
    },
    {
      key: "configure-distribution-policy",
      target: manifest.contracts.seedXPlatform,
      data: PLATFORM_INTERFACE.encodeFunctionData("setTierDistributionPolicy", [
        TIER_KEY,
        distribution.floorBps,
        distribution.nodeBps,
        distribution.issuerBps,
        distribution.platformBps
      ])
    }
  ];
  return calls.map((call, transactionId) => ({
    ...call,
    transactionId,
    submitCalldata: MULTISIG_INTERFACE.encodeFunctionData("submit", [
      call.target,
      0,
      call.data
    ]),
    approveCalldata: MULTISIG_INTERFACE.encodeFunctionData("approve", [transactionId])
  }));
}

function assertCompletedTransactionPlan(manifest) {
  const ownerPlan = manifest.deploymentPlan;
  if (!Array.isArray(ownerPlan) || ownerPlan.length !== OWNER_TRANSACTION_STEPS.length) {
    throw new Error("Completed manifest owner deployment plan is incomplete");
  }
  const ownerCallData = expectedOwnerCallData(manifest);
  for (let index = 0; index < OWNER_TRANSACTION_STEPS.length; index += 1) {
    const step = OWNER_TRANSACTION_STEPS[index];
    const planned = ownerPlan[index];
    const record = manifest.transactions?.[step];
    const contractKey = DEPLOYMENT_STEP_CONTRACT[step] || null;
    const expectedTo = contractKey
      ? null
      : step === "create-production-curve" || step === "register-production-curve"
        ? manifest.contracts.curveTableRegistry
        : manifest.contracts.curveTable;
    const expectedCreatedAddress = contractKey ? manifest.contracts[contractKey] : null;
    if (
      planned?.step !== step ||
      planned.type !== (contractKey ? "contract-deployment" : "contract-call") ||
      !sameAddress(planned.from, MAINNET_CONFIG.deployer) ||
      planned.nonce !== Number(manifest.deployer.startNonce) + index ||
      !sameAddress(planned.to, expectedTo) ||
      !sameAddress(planned.predictedAddress, expectedCreatedAddress) ||
      !/^0x[0-9a-fA-F]{64}$/.test(planned.calldataHash || "")
    ) {
      throw new Error(`Frozen owner plan mismatch for ${step}`);
    }
    if (
      record?.step !== step ||
      !sameAddress(record.from, planned.from) ||
      record.nonce !== planned.nonce ||
      !sameAddress(record.to, planned.to) ||
      !sameAddress(record.createdAddress, planned.predictedAddress) ||
      record.calldataHash !== planned.calldataHash ||
      BigInt(record.value || 0) !== 0n
    ) {
      throw new Error(`Transaction ${step} does not match its frozen owner plan`);
    }
    const targetContractKey = step === "create-production-curve" ||
      step === "register-production-curve"
      ? "curveTableRegistry"
      : contractKey ? null : "curveTable";
    if (
      (contractKey && (
        record.runtimeCodeHash !== manifest.integrity.runtimeCodeHashes[contractKey] ||
        !Number.isInteger(record.runtimeCodeBytes) ||
        record.runtimeCodeBytes <= 0 ||
        record.targetCodeHash !== null
      )) ||
      (targetContractKey &&
        record.targetCodeHash !== manifest.integrity.runtimeCodeHashes[targetContractKey])
    ) {
      throw new Error(`Transaction ${step} code hash evidence does not match its target`);
    }
    if (
      ownerCallData[step] &&
      record.calldata.toLowerCase() !== ownerCallData[step].toLowerCase()
    ) {
      throw new Error(`Transaction ${step} calldata does not match production parameters`);
    }
  }

  const multisigCalls = expectedMultisigCalls(manifest);
  const curve = canonicalMainnetCurve();
  const configCommitment = ethers.keccak256(
    ethers.toUtf8Bytes(stringifyJSON({
      mainnetConfig: MAINNET_CONFIG,
      curve: {
        paramsHash: curve.paramsHash,
        pointsHash: curve.pointsHash,
        supplies: curve.supplies,
        prices: curve.prices
      },
      addresses: manifest.contracts,
      hookSalt: manifest.integrity.hookSalt,
      ownerPlan,
      multisigPlan: multisigCalls
    }))
  );
  if (configCommitment !== manifest.build.configCommitment) {
    throw new Error("Completed manifest config commitment does not match its frozen plan");
  }

  const allowedSigners = new Set(
    MAINNET_CONFIG.roles.signers.map((address) => address.toLowerCase())
  );
  let submitter = null;
  let approver = null;
  let submitterStartNonce = null;
  let approverStartNonce = null;
  for (const call of multisigCalls) {
    const submitStep = `${call.key}-submit`;
    const approveStep = `${call.key}-approve`;
    const submit = manifest.transactions?.[submitStep];
    const approve = manifest.transactions?.[approveStep];
    if (!submitter) {
      submitter = assertAddress(submit?.from, `${submitStep}.from`);
      submitterStartNonce = submit?.nonce;
    }
    if (!approver) {
      approver = assertAddress(approve?.from, `${approveStep}.from`);
      approverStartNonce = approve?.nonce;
    }
    if (
      submit?.step !== submitStep ||
      approve?.step !== approveStep ||
      !allowedSigners.has(submitter.toLowerCase()) ||
      !allowedSigners.has(approver.toLowerCase()) ||
      submitter === approver ||
      !sameAddress(submit.from, submitter) ||
      !sameAddress(approve.from, approver) ||
      submit.nonce !== submitterStartNonce + call.transactionId ||
      approve.nonce !== approverStartNonce + call.transactionId ||
      !sameAddress(submit.to, manifest.contracts.platformMultisig) ||
      !sameAddress(approve.to, manifest.contracts.platformMultisig) ||
      submit.createdAddress != null ||
      approve.createdAddress != null ||
      submit.targetCodeHash !== manifest.integrity.runtimeCodeHashes.platformMultisig ||
      approve.targetCodeHash !== manifest.integrity.runtimeCodeHashes.platformMultisig ||
      BigInt(submit.value || 0) !== 0n ||
      BigInt(approve.value || 0) !== 0n ||
      submit.calldata.toLowerCase() !== call.submitCalldata.toLowerCase() ||
      approve.calldata.toLowerCase() !== call.approveCalldata.toLowerCase()
    ) {
      throw new Error(`Multisig transaction plan mismatch for ${call.key}`);
    }
  }
}

function assertRecordedFeeCommitment(record, step) {
  const gas = record.gas || {};
  for (const field of ["feeCap", "maximumCost", "balanceBefore", "reserve"] ) {
    if (!/^[0-9]+$/.test(gas[field] || "")) {
      throw new Error(`Transaction ${step} is missing fee field ${field}`);
    }
  }
  if (BigInt(gas.maximumCost) !== BigInt(gas.limit) * BigInt(gas.feeCap) + BigInt(record.value || 0)) {
    throw new Error(`Transaction ${step} maximum cost commitment is invalid`);
  }
  const fee = record.fee || {};
  if (gas.feeMode === "eip1559") {
    if (
      !/^[0-9]+$/.test(gas.maxFeePerGas || "") ||
      !/^[0-9]+$/.test(gas.maxPriorityFeePerGas || "") ||
      gas.gasPrice !== null ||
      gas.feeCap !== gas.maxFeePerGas ||
      BigInt(gas.maxPriorityFeePerGas) > BigInt(gas.maxFeePerGas) ||
      fee.mode !== "eip1559" ||
      fee.transactionType !== 2 ||
      fee.maxFeePerGas !== gas.maxFeePerGas ||
      fee.maxPriorityFeePerGas !== gas.maxPriorityFeePerGas ||
      fee.gasPrice !== null
    ) {
      throw new Error(`Transaction ${step} EIP-1559 fee commitment is invalid`);
    }
  } else if (gas.feeMode === "legacy") {
    if (
      !/^[0-9]+$/.test(gas.gasPrice || "") ||
      gas.maxFeePerGas !== null ||
      gas.maxPriorityFeePerGas !== null ||
      gas.feeCap !== gas.gasPrice ||
      fee.mode !== "legacy" ||
      ![0, 1].includes(fee.transactionType) ||
      fee.gasPrice !== gas.gasPrice ||
      fee.maxFeePerGas !== null ||
      fee.maxPriorityFeePerGas !== null
    ) {
      throw new Error(`Transaction ${step} legacy fee commitment is invalid`);
    }
  } else {
    throw new Error(`Transaction ${step} fee mode is invalid`);
  }
  if (
    BigInt(record.receipt?.effectiveGasPrice || 0) > BigInt(gas.feeCap) ||
    BigInt(gas.balanceBefore) < BigInt(gas.maximumCost) + BigInt(gas.reserve)
  ) {
    throw new Error(`Transaction ${step} fee or balance evidence is invalid`);
  }
}

function assertMainnetManifest(manifest, { allowIncomplete = false } = {}) {
  assertNoSecrets(manifest);
  if (manifest?.schemaVersion !== MANIFEST_SCHEMA_VERSION) {
    throw new Error("Robinhood mainnet manifest schemaVersion mismatch");
  }
  if (manifest.network?.chainId !== MAINNET_CONFIG.chainId) {
    throw new Error("Robinhood mainnet manifest chainId mismatch");
  }
  if (
    manifest.network?.rpcPolicy?.broadcast !== "primary-only" ||
    manifest.network?.rpcPolicy?.backup !== "read-only-recovery" ||
    manifest.network?.rpcPolicy?.credentialsPersisted !== false ||
    JSON.stringify(manifest.network?.rpcPolicy?.endpointFingerprints) !==
      JSON.stringify(MAINNET_CONFIG.rpcEndpointFingerprints)
  ) {
    throw new Error("Robinhood mainnet RPC policy mismatch");
  }
  if (!['planned', 'in_progress', 'awaiting_multisig', 'completed'].includes(manifest.status)) {
    throw new Error("Robinhood mainnet manifest status is invalid");
  }
  if (!allowIncomplete && manifest.status !== "completed") {
    throw new Error("Robinhood mainnet manifest is not completed");
  }
  if (manifest.tier?.name !== TIER_NAME || manifest.tier?.id !== TIER_KEY) {
    throw new Error("Robinhood mainnet Tier identity mismatch");
  }
  const expectedMultisig = assertAddress(manifest.contracts?.platformMultisig, "platformMultisig");
  for (const role of ["platformPayout", "platformAdmin", "creationFeeAdmin"]) {
    if (assertAddress(manifest.roles?.[role], role) !== expectedMultisig) {
      throw new Error(`${role} must equal PlatformMultisig`);
    }
  }
  if (
    assertAddress(manifest.roles?.initialRevenueRecipient, "initialRevenueRecipient") !==
      MAINNET_CONFIG.roles.revenueRecipient ||
    manifest.roles?.threshold !== MAINNET_CONFIG.roles.threshold ||
    JSON.stringify((manifest.roles?.signers || []).map(ethers.getAddress)) !==
      JSON.stringify(MAINNET_CONFIG.roles.signers.map(ethers.getAddress))
  ) {
    throw new Error("Robinhood mainnet role configuration mismatch");
  }
  if (
    manifest.curve?.paramsHash !==
      "0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a" ||
    manifest.curve?.pointsHash !==
      "0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62" ||
    manifest.curve?.pointCount !== 513
  ) {
    throw new Error("Robinhood mainnet curve commitment mismatch");
  }
  for (const [name, expected] of Object.entries(MAINNET_CONFIG.dependencies)) {
    const actual = manifest.dependencies?.[name];
    if (
      assertAddress(actual?.address, `dependencies.${name}.address`) !== expected.address ||
      actual?.runtimeCodeHash !== expected.runtimeCodeHash
    ) {
      throw new Error(`Robinhood mainnet dependency ${name} mismatch`);
    }
  }
  const expectedParameters = buildManifestTemplateParameters();
  if (JSON.stringify(manifest.parameters) !== JSON.stringify(expectedParameters)) {
    throw new Error("Robinhood mainnet production parameters mismatch");
  }
  if (!allowIncomplete || manifest.status === "completed") {
    const executionMode = manifest.network?.executionMode;
    const forkManifest = executionMode === "hardhat-fork";
    if (
      !["mainnet", "hardhat-fork"].includes(executionMode) ||
      (forkManifest && manifest.verification?.forkOnly !== true) ||
      (!forkManifest && manifest.verification?.forkOnly !== false)
    ) {
      throw new Error("Completed manifest execution mode is invalid");
    }
    for (const [name, value] of Object.entries({
      sourceBundleHash: manifest.build?.sourceBundleHash,
      releaseToolingHash: manifest.build?.releaseToolingHash,
      configCommitment: manifest.build?.configCommitment
    })) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(value || "")) {
        throw new Error(`Missing completed manifest build commitment ${name}`);
      }
    }
    if (!/^[0-9a-f]{40}$/i.test(manifest.build?.gitCommit || "")) {
      throw new Error("Missing completed manifest Git commit");
    }
    if (manifest.protocolVersion !== protocolVersionFor(manifest.build.sourceBundleHash)) {
      throw new Error("Completed manifest protocolVersion does not match sourceBundleHash");
    }
    const contractNames = [
      "curveTableRegistry",
      "curveTable",
      "seedXProjectRules",
      "seedXProjectImplementation",
      "platformMultisig",
      "seedXPlatform",
      "uniswapV4GraduationAdapter",
      "seedXUniswapV4Hook"
    ];
    for (const name of contractNames) {
      assertAddress(manifest.contracts?.[name], `contracts.${name}`);
      if (!/^0x[0-9a-fA-F]{64}$/.test(manifest.integrity?.runtimeCodeHashes?.[name] || "")) {
        throw new Error(`Missing runtime code hash for ${name}`);
      }
    }
    if (manifest.tier?.version !== 3 || manifest.tier?.enabled !== true) {
      throw new Error("Robinhood mainnet Tier is not finalized at version 3");
    }
    if (
      JSON.stringify(Object.keys(manifest.transactions || {}).sort()) !==
      JSON.stringify([...REQUIRED_TRANSACTION_STEPS].sort())
    ) {
      throw new Error("Completed manifest transaction keys do not match the frozen release plan");
    }
    for (const step of REQUIRED_TRANSACTION_STEPS) {
      const record = manifest.transactions?.[step];
      if (
        record?.status !== "confirmed" ||
        record.step !== step ||
        !/^0x[0-9a-fA-F]{64}$/.test(record.txHash || "") ||
        !ethers.isAddress(record.from || "") ||
        !Number.isInteger(record.nonce) ||
        !/^[0-9]+$/.test(record.value || "") ||
        !/^0x[0-9a-fA-F]*$/.test(record.calldata || "") ||
        record.calldataHash !== ethers.keccak256(record.calldata || "0x") ||
        record.receipt?.status !== 1 ||
        !Number.isInteger(record.receipt?.blockNumber) ||
        !record.receipt?.blockHash ||
        !/^[0-9]+$/.test(record.receipt?.gasUsed || "") ||
        !/^[0-9]+$/.test(record.receipt?.effectiveGasPrice || "")
      ) {
        throw new Error(`Transaction ${step} is not confirmed`);
      }
      const gas = record.gas || {};
      for (const field of [
        "rpcEstimate",
        "nitroGasEstimate",
        "gasEstimate",
        "gasEstimateForL1",
        "baseFee",
        "l1BaseFeeEstimate",
        "limit"
      ]) {
        if (!/^[0-9]+$/.test(gas[field] || "")) {
          throw new Error(`Transaction ${step} is missing Nitro gas field ${field}`);
        }
      }
      const minimumBufferedLimit = (BigInt(gas.gasEstimate) * 125n + 99n) / 100n;
      const expectedGasEstimate = BigInt(gas.rpcEstimate) > BigInt(gas.nitroGasEstimate)
        ? BigInt(gas.rpcEstimate)
        : BigInt(gas.nitroGasEstimate);
      if (
        gas.nodeInterface !== "0x00000000000000000000000000000000000000C8" ||
        gas.contractCreation !== Boolean(record.createdAddress) ||
        gas.limitBasis !== "max-rpc-nitro" ||
        BigInt(gas.gasEstimate) !== expectedGasEstimate ||
        BigInt(gas.limit) !== minimumBufferedLimit
      ) {
        throw new Error(`Transaction ${step} Nitro gas commitment is invalid`);
      }
      if (gas.nodeInterfaceAvailable === true) {
        if (
          gas.estimationSource !== "nitro-node-interface" ||
          gas.fallbackReason !== null ||
          BigInt(gas.nitroGasEstimate) === 0n
        ) {
          throw new Error(`Transaction ${step} Nitro estimation source is invalid`);
        }
      } else if (
        !forkManifest ||
        gas.nodeInterfaceAvailable !== false ||
        gas.estimationSource !== "hardhat-rpc-fallback" ||
        gas.fallbackReason !== "no-code-or-empty-return" ||
        gas.gasEstimate !== gas.rpcEstimate ||
        gas.nitroGasEstimate !== "0" ||
        gas.gasEstimateForL1 !== "0" ||
        gas.baseFee !== "0" ||
        gas.l1BaseFeeEstimate !== "0"
      ) {
        throw new Error(`Transaction ${step} uses a forbidden gas estimation fallback`);
      }
      assertRecordedFeeCommitment(record, step);
    }
    assertCompletedTransactionPlan(manifest);
    if (
      manifest.integrity?.noProjectCreated !== true ||
      manifest.verification?.projectCreationPerformed !== false
    ) {
      throw new Error("Mainnet deployment must not create a Project");
    }
    if (
      !/^0x[0-9a-fA-F]{64}$/.test(manifest.integrity?.hookSalt || "") ||
      assertAddress(manifest.integrity?.hookAddress, "integrity.hookAddress") !==
        assertAddress(manifest.contracts?.seedXUniswapV4Hook, "seedXUniswapV4Hook") ||
      manifest.integrity?.hookFlags !== "0x2200"
    ) {
      throw new Error("Robinhood mainnet Hook commitment mismatch");
    }
  }
  return manifest;
}

function buildManifestTemplateParameters() {
  return {
    stableDecimals: 6,
    stableUnit: STABLE_UNIT.toString(),
    creationFee: MAINNET_CONFIG.platform.creationFee.toString(),
    nodeRaiseTarget: MAINNET_CONFIG.tier.node.raiseTarget.toString(),
    node: Object.fromEntries(
      Object.entries(MAINNET_CONFIG.tier.node).map(([name, value]) => [
        name,
        typeof value === "bigint" ? value.toString() : value
      ])
    ),
    timing: { ...MAINNET_CONFIG.tier.timing },
    economicPolicy: { ...MAINNET_CONFIG.tier.economicPolicy },
    distributionPolicy: { ...MAINNET_CONFIG.tier.distributionPolicy },
    graduationVenue: MAINNET_CONFIG.platform.graduationVenue,
    poolFee: MAINNET_CONFIG.platform.poolFee,
    tickSpacing: MAINNET_CONFIG.platform.tickSpacing,
    floorAllocationBps: MAINNET_CONFIG.platform.floorAllocationBps,
    ratchetThresholdBps: MAINNET_CONFIG.platform.ratchetThresholdBps
  };
}

function writePublicJson(filePath, value, configuredRpcValues = []) {
  assertNoSecrets(value);
  const serialized = stringifyJSON(value);
  for (const rpc of configuredRpcValues.filter(Boolean)) {
    if (serialized.includes(rpc)) {
      throw new Error("Deployment output contains a configured RPC URL");
    }
    try {
      const parsed = new URL(rpc);
      if (parsed.pathname !== "/" && serialized.includes(parsed.pathname)) {
        throw new Error("Deployment output contains RPC credential material");
      }
    } catch (error) {
      if (error.message.includes("credential material")) throw error;
    }
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  let descriptor;
  try {
    descriptor = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(descriptor, `${serialized}\n`);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    fs.renameSync(temporary, filePath);
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    throw error;
  }
  fs.chmodSync(filePath, 0o600);
}

function transactionRecord({
  step,
  label,
  status,
  txHash = null,
  from,
  to = null,
  nonce,
  value = 0n,
  calldata,
  preparedAtBlock,
  submittedAt = null,
  receipt = null,
  createdAddress = null,
  runtimeCodeHash = null,
  runtimeCodeBytes = null,
  targetCodeHash = null,
  gas = null,
  fee = null
}) {
  return {
    step,
    label,
    status,
    txHash,
    from: ethers.getAddress(from),
    to: to ? ethers.getAddress(to) : null,
    nonce: Number(nonce),
    value: BigInt(value || 0).toString(),
    calldata,
    calldataHash: ethers.keccak256(calldata),
    preparedAtBlock,
    submittedAt,
    receipt,
    createdAddress,
    runtimeCodeHash,
    runtimeCodeBytes,
    targetCodeHash,
    gas,
    fee
  };
}

function protocolVersionFor(sourceBundleHash) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(sourceBundleHash || "")) {
    throw new Error("sourceBundleHash must be bytes32");
  }
  return `seedx_robinhood_mainnet_20260831_${sourceBundleHash.slice(2, 10).toLowerCase()}`;
}

module.exports = {
  MAINNET_CONFIG,
  OWNER_TRANSACTION_STEPS,
  MANIFEST_SCHEMA_VERSION,
  PROGRESS_SCHEMA_VERSION,
  REQUIRED_TRANSACTION_STEPS,
  RELEASE_TOOLING_FILES,
  STABLE_UNIT,
  TIER_KEY,
  TIER_NAME,
  TOKEN_UNIT,
  assertMainnetManifest,
  assertCompletedTransactionPlan,
  assertNoSecrets,
  buildManifestTemplate,
  buildManifestTemplateParameters,
  canonicalMainnetCurve,
  computeReleaseToolingHash,
  dependencyAddresses,
  protocolVersionFor,
  rpcEndpointFingerprint,
  sanitizeRpc,
  stringifyJSON,
  transactionRecord,
  writePublicJson
};
