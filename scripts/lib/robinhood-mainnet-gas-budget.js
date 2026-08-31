const {
  MAINNET_CONFIG,
  REQUIRED_TRANSACTION_STEPS,
  assertMainnetManifest
} = require("./robinhood-mainnet-deployment");

const BUFFER_NUMERATOR = 125n;
const BUFFER_DENOMINATOR = 100n;
const BUFFER_BPS = 2_500;
const NITRO_NODE_INTERFACE = "0x00000000000000000000000000000000000000C8";
const DEPLOYER_RECOVERY_RESERVE = 2_000_000_000_000_000n;
const SIGNER_RECOVERY_RESERVE = 100_000_000_000_000n;
const MIN_DEPLOYER_START_BALANCE = 30_000_000_000_000_000n;
const MIN_SIGNER_START_BALANCE = 500_000_000_000_000n;

function integer(value, label) {
  if (!/^[0-9]+$/.test(String(value ?? ""))) {
    throw new Error(`${label} is not an unsigned integer`);
  }
  return BigInt(value);
}

function sameAddress(ethers, left, right) {
  try {
    return ethers.getAddress(left) === ethers.getAddress(right);
  } catch {
    return false;
  }
}

function requirePassedForkEvidence(
  ethers,
  forkReport,
  forkManifest,
  expectedTestHarnessHash
) {
  assertMainnetManifest(forkManifest);
  if (
    forkManifest.network.executionMode !== "hardhat-fork" ||
    forkManifest.verification?.forkOnly !== true
  ) {
    throw new Error("Gas budget requires an explicitly fork-only completed manifest");
  }
  if (
    forkReport?.schemaVersion !== 1 ||
    forkReport.status !== "passed" ||
    forkReport.safety?.forkOnly !== true ||
    forkReport.safety?.hardhatNetworkRequired !== true ||
    forkReport.safety?.realBroadcastPerformed !== false ||
    !/^0x[0-9a-fA-F]{64}$/.test(forkReport.safety?.testHarnessHash || "") ||
    String(forkReport.safety.testHarnessHash).toLowerCase() !==
      String(expectedTestHarnessHash || "").toLowerCase() ||
    Number(forkReport.network?.chainId) !== MAINNET_CONFIG.chainId
  ) {
    throw new Error("Gas budget requires a passed Robinhood Hardhat-fork report");
  }
  if (
    String(forkReport.deployment?.sourceBundleHash).toLowerCase() !==
      String(forkManifest.build.sourceBundleHash).toLowerCase()
  ) {
    throw new Error("Fork report source bundle does not match its deployment manifest");
  }
  for (const [key, address] of Object.entries(forkManifest.contracts)) {
    if (!sameAddress(ethers, forkReport.deployment?.contracts?.[key], address)) {
      throw new Error(`Fork report contract ${key} does not match its deployment manifest`);
    }
  }

  const records = REQUIRED_TRANSACTION_STEPS.map((step) => ({
    step,
    record: forkManifest.transactions[step]
  }));
  const deploymentGasUsed = records.reduce(
    (total, { record }) => total + integer(record.receipt.gasUsed, "receipt.gasUsed"),
    0n
  );
  if (
    Number(forkReport.deployment?.gas?.transactionCount) !== records.length ||
    integer(forkReport.deployment?.gas?.totalGasUsed, "fork deployment totalGasUsed") !==
      deploymentGasUsed
  ) {
    throw new Error("Fork deployment gas summary does not match the completed manifest");
  }

  const lifecycleTransactions = forkReport.transactions || [];
  const lifecycleGasUsed = lifecycleTransactions.reduce(
    (total, transaction, index) =>
      total + integer(transaction.gasUsed, `fork transactions[${index}].gasUsed`),
    0n
  );
  if (
    integer(forkReport.totalLifecycleGasUsed, "fork totalLifecycleGasUsed") !==
      lifecycleGasUsed ||
    integer(forkReport.totalGasUsed, "fork totalGasUsed") !==
      deploymentGasUsed + lifecycleGasUsed
  ) {
    throw new Error("Fork lifecycle or total gas summary is inconsistent");
  }
  return { records, deploymentGasUsed, lifecycleTransactions, lifecycleGasUsed };
}

function requireCurrentReleaseCommitments(ethers, forkManifest, current) {
  for (const field of ["sourceBundleHash", "releaseToolingHash", "configCommitment"]) {
    if (
      !/^0x[0-9a-fA-F]{64}$/.test(current?.[field] || "") ||
      String(current[field]).toLowerCase() !== String(forkManifest.build[field]).toLowerCase()
    ) {
      throw new Error(`Current ${field} does not match the passed fork deployment`);
    }
  }
  if (
    !Number.isInteger(current.latestNonce) ||
    !Number.isInteger(current.pendingNonce) ||
    current.latestNonce !== current.pendingNonce ||
    current.pendingNonce !== forkManifest.deployer.startNonce
  ) {
    throw new Error("Current deployer nonce no longer matches the passed fork deployment");
  }
  for (const [key, expected] of Object.entries(forkManifest.contracts)) {
    if (!sameAddress(ethers, current.contracts?.[key], expected)) {
      throw new Error(`Current deterministic contract ${key} does not match the passed fork`);
    }
  }
  return current;
}

function validateForkGasRecord(step, record) {
  const gas = record.gas || {};
  const numeric = {};
  for (const field of [
    "rpcEstimate",
    "nitroGasEstimate",
    "gasEstimate",
    "gasEstimateForL1",
    "baseFee",
    "l1BaseFeeEstimate",
    "limit"
  ]) {
    numeric[field] = integer(gas[field], `${step}.gas.${field}`);
  }
  const expectedLimit =
    (numeric.gasEstimate * BUFFER_NUMERATOR + BUFFER_DENOMINATOR - 1n) /
    BUFFER_DENOMINATOR;
  const expectedEstimate = numeric.rpcEstimate > numeric.nitroGasEstimate
    ? numeric.rpcEstimate
    : numeric.nitroGasEstimate;
  if (
    gas.nodeInterface !== NITRO_NODE_INTERFACE ||
    gas.limitBasis !== "max-rpc-nitro" ||
    numeric.gasEstimate !== expectedEstimate ||
    numeric.limit !== expectedLimit ||
    gas.contractCreation !== Boolean(record.createdAddress)
  ) {
    throw new Error(`${step} buffered Nitro gas commitment is invalid`);
  }
  if (gas.nodeInterfaceAvailable === true) {
    if (
      gas.estimationSource !== "nitro-node-interface" ||
      gas.fallbackReason !== null ||
      numeric.nitroGasEstimate === 0n
    ) {
      throw new Error(`${step} Nitro estimation source is invalid`);
    }
  } else if (
    gas.nodeInterfaceAvailable !== false ||
    gas.estimationSource !== "hardhat-rpc-fallback" ||
    gas.fallbackReason !== "no-code-or-empty-return" ||
    numeric.gasEstimate !== numeric.rpcEstimate ||
    numeric.nitroGasEstimate !== 0n ||
    numeric.gasEstimateForL1 !== 0n ||
    numeric.baseFee !== 0n ||
    numeric.l1BaseFeeEstimate !== 0n
  ) {
    throw new Error(`${step} fork-only gas fallback is invalid`);
  }
  return numeric;
}

function actorDefinitions() {
  return [
    {
      role: "deployer",
      address: MAINNET_CONFIG.deployer,
      required: true,
      reserve: DEPLOYER_RECOVERY_RESERVE,
      minimumStartBalance: MIN_DEPLOYER_START_BALANCE
    },
    ...MAINNET_CONFIG.roles.signers.map((address, index) => ({
      role: `platformSigner${index + 1}`,
      address,
      required: true,
      reserve: SIGNER_RECOVERY_RESERVE,
      minimumStartBalance: MIN_SIGNER_START_BALANCE
    }))
  ];
}

function range(values) {
  if (values.length === 0) return { min: "0", max: "0" };
  return {
    min: values.reduce((left, right) => (left < right ? left : right)).toString(),
    max: values.reduce((left, right) => (left > right ? left : right)).toString()
  };
}

function lifecycleSummary(forkReport, transactions) {
  const labelsByAddress = new Map();
  for (const [label, value] of Object.entries(forkReport.actors || {})) {
    if (typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value)) {
      labelsByAddress.set(value.toLowerCase(), label);
    }
  }
  const groups = new Map();
  for (const transaction of transactions) {
    const address = String(transaction.from || "unknown").toLowerCase();
    const existing = groups.get(address) || { transactionCount: 0, gasUsed: 0n };
    existing.transactionCount += 1;
    existing.gasUsed += integer(transaction.gasUsed, "lifecycle transaction gasUsed");
    groups.set(address, existing);
  }
  return [...groups.entries()].map(([address, values]) => ({
    actor: labelsByAddress.get(address) || "unclassified",
    address,
    transactionCount: values.transactionCount,
    gasUsed: values.gasUsed.toString()
  }));
}

function buildGasBudgetReport({
  ethers,
  forkReport,
  forkManifest,
  forkManifestSha256,
  feeData,
  block,
  balances,
  expectedTestHarnessHash,
  currentCommitments,
  observation,
  productionManifestSha256 = null,
  observedAt = new Date().toISOString()
}) {
  const evidence = requirePassedForkEvidence(
    ethers,
    forkReport,
    forkManifest,
    expectedTestHarnessHash
  );
  if (!/^0x[0-9a-fA-F]{64}$/.test(forkManifestSha256 || "")) {
    throw new Error("Fork deployment manifest SHA-256 is invalid");
  }
  requireCurrentReleaseCommitments(ethers, forkManifest, currentCommitments);
  if (
    productionManifestSha256 != null &&
    !/^0x[0-9a-fA-F]{64}$/.test(productionManifestSha256)
  ) {
    throw new Error("Production manifest SHA-256 is invalid");
  }
  if (
    observation?.mode !== "live-mainnet" ||
    observation?.networkName !== "robinhood" ||
    !String(observation?.client || "").trim() ||
    /hardhat/i.test(String(observation?.client || "")) ||
    !["primary", "backup"].includes(observation?.endpointLabel) ||
    String(observation?.rpcEndpointFingerprint || "").toLowerCase() !==
      String(MAINNET_CONFIG.rpcEndpointFingerprints?.[observation?.endpointLabel] || "").toLowerCase()
  ) {
    throw new Error("Gas budget requires an explicit live-mainnet observation label");
  }
  const feeCap = feeData.maxFeePerGas ?? feeData.gasPrice;
  if (feeCap == null || BigInt(feeCap) <= 0n) {
    throw new Error("Current Robinhood fee data has no positive fee cap");
  }
  const currentFeeCap = BigInt(feeCap);
  const actors = actorDefinitions();
  const actorByAddress = new Map(
    actors.map((actor) => [ethers.getAddress(actor.address).toLowerCase(), actor])
  );
  const groups = new Map(
    actors.map((actor) => [actor.role, {
      ...actor,
      transactionCount: 0,
      actualGasUsed: 0n,
      rpcEstimate: 0n,
      nitroGasEstimate: 0n,
      gasEstimate: 0n,
      gasEstimateForL1: 0n,
      bufferedGasLimit: 0n,
      value: 0n
    }])
  );
  const baseFees = [];
  const l1BaseFees = [];
  const sourceCounts = { nitroNodeInterface: 0, hardhatRpcFallback: 0 };
  const gasRecords = [];

  for (const { step, record } of evidence.records) {
    const from = ethers.getAddress(record.from);
    const actor = actorByAddress.get(from.toLowerCase());
    if (!actor) throw new Error(`${step} has an unexpected gas payer ${from}`);
    const numeric = validateForkGasRecord(step, record);
    const group = groups.get(actor.role);
    group.transactionCount += 1;
    group.actualGasUsed += integer(record.receipt.gasUsed, `${step}.receipt.gasUsed`);
    group.rpcEstimate += numeric.rpcEstimate;
    group.nitroGasEstimate += numeric.nitroGasEstimate;
    group.gasEstimate += numeric.gasEstimate;
    group.gasEstimateForL1 += numeric.gasEstimateForL1;
    group.bufferedGasLimit += numeric.limit;
    group.value += integer(record.value || "0", `${step}.value`);
    baseFees.push(numeric.baseFee);
    l1BaseFees.push(numeric.l1BaseFeeEstimate);
    if (record.gas.nodeInterfaceAvailable) sourceCounts.nitroNodeInterface += 1;
    else sourceCounts.hardhatRpcFallback += 1;
    gasRecords.push({
      step,
      payerRole: actor.role,
      payer: from,
      estimationSource: record.gas.estimationSource,
      nodeInterfaceAvailable: record.gas.nodeInterfaceAvailable,
      fallbackReason: record.gas.fallbackReason,
      rpcEstimate: numeric.rpcEstimate.toString(),
      nitroGasEstimate: numeric.nitroGasEstimate.toString(),
      gasEstimate: numeric.gasEstimate.toString(),
      gasEstimateForL1: numeric.gasEstimateForL1.toString(),
      baseFee: numeric.baseFee.toString(),
      l1BaseFeeEstimate: numeric.l1BaseFeeEstimate.toString(),
      bufferedGasLimit: numeric.limit.toString(),
      actualGasUsed: String(record.receipt.gasUsed)
    });
  }

  const signerPreparedGasLimit = actors
    .filter(({ role }) => role.startsWith("platformSigner"))
    .map(({ role }) => groups.get(role).bufferedGasLimit)
    .reduce((left, right) => (left > right ? left : right), 0n);
  const signerPreparedValue = actors
    .filter(({ role }) => role.startsWith("platformSigner"))
    .map(({ role }) => groups.get(role).value)
    .reduce((left, right) => (left > right ? left : right), 0n);
  const balanceChecks = actors.map((actor) => {
    const group = groups.get(actor.role);
    const balance = integer(
      balances[ethers.getAddress(actor.address)] ?? balances[actor.address],
      `${actor.role} current balance`
    );
    const preparedGasLimit = actor.role === "deployer"
      ? group.bufferedGasLimit
      : signerPreparedGasLimit;
    const preparedValue = actor.role === "deployer" ? group.value : signerPreparedValue;
    const bufferedMaximumFee = preparedGasLimit * currentFeeCap + preparedValue;
    const budgetPlusReserve = bufferedMaximumFee + actor.reserve;
    const minimumRequired = actor.required
      ? (budgetPlusReserve > actor.minimumStartBalance
          ? budgetPlusReserve
          : actor.minimumStartBalance)
      : 0n;
    const passed = !actor.required || balance >= minimumRequired;
    return {
      role: actor.role,
      address: ethers.getAddress(actor.address),
      requiredForFixedDeploymentFlow: actor.required,
      transactionCount: group.transactionCount,
      actualForkGasUsed: group.actualGasUsed.toString(),
      forkRpcEstimate: group.rpcEstimate.toString(),
      forkNitroGasEstimate: group.nitroGasEstimate.toString(),
      forkSelectedGasEstimate: group.gasEstimate.toString(),
      forkNitroGasEstimateForL1: group.gasEstimateForL1.toString(),
      bufferedGasLimit: group.bufferedGasLimit.toString(),
      preparedBufferedGasLimit: preparedGasLimit.toString(),
      currentFeeCapWei: currentFeeCap.toString(),
      bufferedMaximumFeeWei: bufferedMaximumFee.toString(),
      recoveryReserveWei: actor.reserve.toString(),
      minimumStartBalanceWei: actor.minimumStartBalance.toString(),
      requiredBalanceWei: minimumRequired.toString(),
      currentBalanceWei: balance.toString(),
      shortfallWei: balance >= minimumRequired ? "0" : (minimumRequired - balance).toString(),
      passed
    };
  });
  const passed = balanceChecks.every((check) => check.passed);

  return {
    schemaVersion: 1,
    status: passed ? "passed" : "failed",
    observation: { ...observation },
    network: {
      name: MAINNET_CONFIG.networkName,
      chainId: MAINNET_CONFIG.chainId,
      blockNumber: Number(block.number),
      blockHash: block.hash,
      blockTimestamp: Number(block.timestamp),
      blockGasLimit: BigInt(block.gasLimit).toString(),
      blockBaseFeePerGas: BigInt(block.baseFeePerGas || 0n).toString()
    },
    observedAt,
    productionManifestSha256,
    dynamicFees: {
      gasPrice: BigInt(feeData.gasPrice || 0n).toString(),
      maxFeePerGas: BigInt(feeData.maxFeePerGas || 0n).toString(),
      maxPriorityFeePerGas: BigInt(feeData.maxPriorityFeePerGas || 0n).toString(),
      selectedFeeCapWei: currentFeeCap.toString()
    },
    policy: {
      perTransactionBufferBps: BUFFER_BPS,
      bufferFormula: "ceil(gasEstimate * 125 / 100)",
      finalMainnetPerTransactionEstimateByDeployScriptRequired: true,
      forkEvidenceDoesNotAuthorizeMainnetBroadcast: true,
      mainnetNitroFallbackAllowed: false
    },
    forkEvidence: {
      executionMode: forkManifest.network.executionMode,
      forkBlockNumber: forkReport.network.forkBlockNumber,
      forkBlockHash: forkReport.network.forkBlockHash,
      sourceBundleHash: forkManifest.build.sourceBundleHash,
      releaseToolingHash: forkManifest.build.releaseToolingHash,
      configCommitment: forkManifest.build.configCommitment,
      manifestSha256: forkManifestSha256,
      testHarnessHash: forkReport.safety.testHarnessHash,
      deploymentTransactionCount: evidence.records.length,
      deploymentGasUsed: evidence.deploymentGasUsed.toString(),
      lifecycleTransactionCount: evidence.lifecycleTransactions.length,
      lifecycleGasUsed: evidence.lifecycleGasUsed.toString(),
      totalGasUsed: (evidence.deploymentGasUsed + evidence.lifecycleGasUsed).toString(),
      lifecycleByActor: lifecycleSummary(forkReport, evidence.lifecycleTransactions)
    },
    nitro: {
      nodeInterface: NITRO_NODE_INTERFACE,
      sourceCounts,
      gasEstimateForL1ExplicitlyRecorded: true,
      baseFeeExplicitlyRecorded: true,
      l1BaseFeeEstimateExplicitlyRecorded: true,
      baseFeeRange: range(baseFees),
      l1BaseFeeEstimateRange: range(l1BaseFees),
      records: gasRecords
    },
    balanceChecks,
    currentRelease: {
      sourceBundleHash: currentCommitments.sourceBundleHash,
      releaseToolingHash: currentCommitments.releaseToolingHash,
      configCommitment: currentCommitments.configCommitment,
      deployerLatestNonce: currentCommitments.latestNonce,
      deployerPendingNonce: currentCommitments.pendingNonce,
      deterministicContracts: { ...currentCommitments.contracts }
    },
    gate: {
      passed,
      signerReadinessPolicy: "all-three-funded-for-any-two-of-three",
      requiredActors: balanceChecks
        .filter((check) => check.requiredForFixedDeploymentFlow)
        .map((check) => check.role),
      blockingShortfalls: balanceChecks
        .filter((check) => !check.passed)
        .map(({ role, address, shortfallWei }) => ({ role, address, shortfallWei }))
    }
  };
}

function sanitizeGasBudgetError(error, secrets = []) {
  let text = String(error?.message || error || "Unknown gas-budget error");
  for (const secret of secrets.filter(Boolean)) text = text.split(secret).join("[redacted]");
  return text
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted-url]")
    .replace(/wss?:\/\/[^\s"'<>]+/gi, "[redacted-url]")
    .slice(0, 4_000);
}

module.exports = {
  BUFFER_BPS,
  BUFFER_DENOMINATOR,
  BUFFER_NUMERATOR,
  DEPLOYER_RECOVERY_RESERVE,
  MIN_DEPLOYER_START_BALANCE,
  MIN_SIGNER_START_BALANCE,
  NITRO_NODE_INTERFACE,
  SIGNER_RECOVERY_RESERVE,
  actorDefinitions,
  buildGasBudgetReport,
  requirePassedForkEvidence,
  requireCurrentReleaseCommitments,
  sanitizeGasBudgetError,
  validateForkGasRecord
};
