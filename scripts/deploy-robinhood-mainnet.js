const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const { mineHookSalt, HOOK_FLAGS, ALL_HOOK_MASK } = require("./lib/uniswap-v4-hook");
const {
  MAINNET_CONFIG,
  PROGRESS_SCHEMA_VERSION,
  assertMainnetManifest,
  buildManifestTemplate,
  canonicalMainnetCurve,
  computeReleaseToolingHash,
  protocolVersionFor,
  rpcEndpointFingerprint,
  stringifyJSON,
  transactionRecord,
  writePublicJson
} = require("./lib/robinhood-mainnet-deployment");

const { ethers } = hre;

const ROOT = path.join(__dirname, "..");
const DEPLOYMENTS_DIRECTORY = path.join(ROOT, "deployments");
const DEFAULT_PROGRESS_PATH = path.join(
  DEPLOYMENTS_DIRECTORY,
  "robinhood-mainnet-progress.json"
);
const DEFAULT_OUTPUT_PATH = path.join(
  DEPLOYMENTS_DIRECTORY,
  "robinhood-mainnet.json"
);
const DEFAULT_PLAN_OUTPUT_PATH = path.join(
  DEPLOYMENTS_DIRECTORY,
  "robinhood-mainnet-plan.json"
);
const FORK_PROGRESS_PATH = path.join(
  DEPLOYMENTS_DIRECTORY,
  "robinhood-mainnet-fork-e2e-progress.json.log"
);
const FORK_OUTPUT_PATH = path.join(
  DEPLOYMENTS_DIRECTORY,
  "robinhood-mainnet-fork-e2e-deployment.json.log"
);
const RELEASE_LOCK_PATH = path.join(
  DEPLOYMENTS_DIRECTORY,
  "robinhood-mainnet-release.lock"
);
const PROGRESS_PATH = process.env.SEEDX_ROBINHOOD_PROGRESS_PATH ||
  DEFAULT_PROGRESS_PATH;
const OUTPUT_PATH = process.env.SEEDX_ROBINHOOD_OUTPUT_PATH ||
  DEFAULT_OUTPUT_PATH;
const PLAN_OUTPUT_PATH = process.env.SEEDX_ROBINHOOD_PLAN_OUTPUT_PATH ||
  DEFAULT_PLAN_OUTPUT_PATH;
const PRIMARY_RPC = process.env.ROBINHOOD_RPC || null;
const BACKUP_RPC = process.env.ROBINHOOD_BACKUP_RPC || null;
const FORK_MODE = process.env.SEEDX_ROBINHOOD_FORK === "1";
const BROADCAST_FLAG = process.env.SEEDX_ROBINHOOD_BROADCAST || "";
const RPC_ROLE = process.env.SEEDX_ROBINHOOD_RPC_ROLE || "";
const RETRY_DROPPED_STEP = process.env.SEEDX_ROBINHOOD_RETRY_DROPPED_STEP || "";
const ADMIN_ONLY = process.env.SEEDX_ROBINHOOD_ADMIN_ONLY === "1";
const PLATFORM_STEP_KEY = "deploy-seedx-platform";
const MAX_RECOVERY_BLOCK_RANGE = 10_000;
const WAIT_TIMEOUT_MS = 60_000;
const OWNER_GAS_RESERVE = ethers.parseEther("0.002");
const SIGNER_GAS_RESERVE = ethers.parseEther("0.0001");
const MIN_OWNER_START_BALANCE = ethers.parseEther("0.03");
const MIN_ADMIN_SIGNER_BALANCE = ethers.parseEther("0.0005");
const EIP1967_IMPLEMENTATION_SLOT =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const NITRO_NODE_INTERFACE = "0x00000000000000000000000000000000000000C8";
const NITRO_GAS_INTERFACE = new ethers.Interface([
  "function gasEstimateComponents(address to,bool contractCreation,bytes data) payable returns (uint64 gasEstimate,uint256 gasEstimateForL1,uint256 baseFee,uint256 l1BaseFeeEstimate)"
]);
const OWNER_STEP_ORDER = Object.freeze([
  "deploy-curve-table-registry",
  "deploy-seedx-project-rules",
  "deploy-seedx-project-implementation",
  "deploy-platform-multisig",
  PLATFORM_STEP_KEY,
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
  "register-production-curve"
]);
const MULTISIG_CALL_KEYS = Object.freeze([
  "multisig-read-smoke",
  "configure-scale-tier",
  "configure-economic-policy",
  "configure-distribution-policy"
]);

let progress;
let backupProvider;

function broadcastMode() {
  if (FORK_MODE) return BROADCAST_FLAG === "I_UNDERSTAND_FORK";
  return BROADCAST_FLAG === "I_UNDERSTAND_MAINNET";
}

function assertRpcEndpointPolicy(
  primaryEndpoint,
  backupEndpoint,
  expectedFingerprints = MAINNET_CONFIG.rpcEndpointFingerprints
) {
  const primaryFingerprint = rpcEndpointFingerprint(primaryEndpoint);
  const backupFingerprint = rpcEndpointFingerprint(backupEndpoint);
  if (primaryFingerprint === backupFingerprint) {
    throw new Error("Mainnet broadcast requires distinct primary and backup RPC endpoints");
  }
  if (primaryFingerprint !== expectedFingerprints.primary) {
    throw new Error("Mainnet primary RPC endpoint fingerprint mismatch");
  }
  if (backupFingerprint !== expectedFingerprints.backup) {
    throw new Error("Mainnet backup RPC endpoint fingerprint mismatch");
  }
  return {
    primary: primaryFingerprint,
    backup: backupFingerprint
  };
}

function isGitTrackedPath(root, filePath) {
  const relative = path.relative(root, path.resolve(filePath));
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return true;
  try {
    execFileSync("git", ["ls-files", "--error-unmatch", "--", relative], {
      cwd: root,
      stdio: ["ignore", "ignore", "ignore"]
    });
    return true;
  } catch {
    return false;
  }
}

function assertReleasePaths({
  mode,
  root = ROOT,
  progressPath = PROGRESS_PATH,
  outputPath = OUTPUT_PATH,
  planOutputPath = PLAN_OUTPUT_PATH,
  isTracked = (filePath) => isGitTrackedPath(root, filePath)
}) {
  const deploymentsDirectory = path.join(path.resolve(root), "deployments");
  const productionPaths = {
    progress: path.join(deploymentsDirectory, "robinhood-mainnet-progress.json"),
    output: path.join(deploymentsDirectory, "robinhood-mainnet.json"),
    plan: path.join(deploymentsDirectory, "robinhood-mainnet-plan.json")
  };
  const forkPaths = {
    progress: path.join(
      deploymentsDirectory,
      "robinhood-mainnet-fork-e2e-progress.json.log"
    ),
    output: path.join(
      deploymentsDirectory,
      "robinhood-mainnet-fork-e2e-deployment.json.log"
    ),
    plan: productionPaths.plan
  };
  const actual = {
    progress: progressPath,
    output: outputPath,
    plan: planOutputPath
  };
  const allowed = {
    progress: new Set([productionPaths.progress, forkPaths.progress]),
    output: new Set([productionPaths.output, forkPaths.output]),
    plan: new Set([productionPaths.plan])
  };
  const expected = mode === "mainnet-broadcast"
    ? productionPaths
    : mode === "fork-broadcast"
      ? forkPaths
      : null;

  if (fs.existsSync(deploymentsDirectory)) {
    const directoryStat = fs.lstatSync(deploymentsDirectory);
    if (
      directoryStat.isSymbolicLink() ||
      fs.realpathSync(deploymentsDirectory) !== deploymentsDirectory
    ) {
      throw new Error("Robinhood deployments directory must not be a symlink");
    }
  }
  const resolved = {};
  for (const [name, filePath] of Object.entries(actual)) {
    if (!path.isAbsolute(filePath)) {
      throw new Error(`Robinhood ${name} path must be absolute`);
    }
    resolved[name] = path.resolve(filePath);
    if (
      path.dirname(resolved[name]) !== deploymentsDirectory ||
      !allowed[name].has(resolved[name]) ||
      (expected && resolved[name] !== expected[name])
    ) {
      throw new Error(`Robinhood ${name} path is not an allowed deployments path`);
    }
    if (fs.existsSync(resolved[name])) {
      const fileStat = fs.lstatSync(resolved[name]);
      if (fileStat.isSymbolicLink()) {
        throw new Error(`Robinhood ${name} path must not be a symlink`);
      }
      if (!fileStat.isFile()) throw new Error(`Robinhood ${name} path must be a regular file`);
    }
    if (isTracked(resolved[name])) {
      throw new Error(`Robinhood ${name} path must not overwrite a tracked file`);
    }
  }
  if (new Set(Object.values(resolved)).size !== Object.keys(resolved).length) {
    throw new Error("Robinhood output, progress, and plan paths must be distinct");
  }
  return resolved;
}

function readCheckpointJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    throw new Error(`${label} is missing or invalid JSON`);
  }
}

function assertCheckpointPairing({
  progressPath = PROGRESS_PATH,
  outputPath = OUTPUT_PATH
} = {}) {
  const progressExists = fs.existsSync(progressPath);
  const outputExists = fs.existsSync(outputPath);
  if (outputExists && !progressExists) {
    throw new Error("Formal deployment output exists without its progress checkpoint");
  }
  if (!progressExists) return { progress: null, output: null };
  const restoredProgress = readCheckpointJson(progressPath, "Progress checkpoint");
  if (
    ["awaiting_multisig", "completed"].includes(restoredProgress.status) &&
    !outputExists
  ) {
    throw new Error(`${restoredProgress.status} checkpoint is missing its formal output`);
  }
  if (!outputExists) return { progress: restoredProgress, output: null };
  const output = readCheckpointJson(outputPath, "Formal deployment output");
  if (!["awaiting_multisig", "completed"].includes(output.status)) {
    throw new Error("Formal deployment output status is invalid");
  }
  assertMainnetManifest(output, { allowIncomplete: true });
  const pairs = [
    [restoredProgress.sourceBundleHash, output.build?.sourceBundleHash],
    [restoredProgress.releaseToolingHash, output.build?.releaseToolingHash],
    [restoredProgress.configCommitment, output.build?.configCommitment],
    [restoredProgress.gitCommit, output.build?.gitCommit],
    [restoredProgress.startBlock, output.deployer?.startBlock],
    [restoredProgress.startNonce, output.deployer?.startNonce],
    [restoredProgress.protocolVersion, output.protocolVersion]
  ];
  if (pairs.some(([left, right]) => left !== right)) {
    throw new Error("Formal deployment output does not match its progress checkpoint");
  }
  return { progress: restoredProgress, output };
}

function acquireReleaseLock(lockPath = RELEASE_LOCK_PATH) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  let descriptor;
  try {
    descriptor = fs.openSync(lockPath, "wx", 0o600);
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new Error(
        "Robinhood mainnet release lock already exists. Confirm no deployment process is active, then remove the stale lock manually."
      );
    }
    throw error;
  }
  try {
    fs.writeFileSync(descriptor, `${stringifyJSON({
      pid: process.pid,
      startedAt: new Date().toISOString(),
      mode: "mainnet-broadcast"
    })}\n`);
    fs.fsyncSync(descriptor);
    const stat = fs.fstatSync(descriptor);
    return { descriptor, lockPath, dev: stat.dev, ino: stat.ino };
  } catch (error) {
    fs.closeSync(descriptor);
    fs.unlinkSync(lockPath);
    throw error;
  }
}

function releaseReleaseLock(lock) {
  if (!lock) return;
  const stat = fs.lstatSync(lock.lockPath);
  if (stat.dev !== lock.dev || stat.ino !== lock.ino || stat.isSymbolicLink()) {
    fs.closeSync(lock.descriptor);
    throw new Error("Robinhood mainnet release lock identity changed; remove it manually");
  }
  fs.closeSync(lock.descriptor);
  fs.unlinkSync(lock.lockPath);
}

function assertExecutionPolicy(network) {
  if (network.chainId !== BigInt(MAINNET_CONFIG.chainId)) {
    throw new Error(
      `Unexpected chain id ${network.chainId}; expected ${MAINNET_CONFIG.chainId}`
    );
  }
  if (!broadcastMode()) return "dry-run";
  if (FORK_MODE) {
    if (hre.network.name !== "hardhat") {
      throw new Error("Fork broadcast is allowed only on the hardhat network");
    }
    return "fork-broadcast";
  }
  if (hre.network.name !== "robinhood") {
    throw new Error("Mainnet broadcast is allowed only with --network robinhood");
  }
  if (RPC_ROLE !== "PRIMARY") {
    throw new Error("Mainnet broadcast requires SEEDX_ROBINHOOD_RPC_ROLE=PRIMARY");
  }
  if (!PRIMARY_RPC) {
    throw new Error("Mainnet broadcast requires ROBINHOOD_RPC");
  }
  if (!BACKUP_RPC) {
    throw new Error("Mainnet broadcast requires ROBINHOOD_BACKUP_RPC");
  }
  assertRpcEndpointPolicy(PRIMARY_RPC, BACKUP_RPC);
  return "mainnet-broadcast";
}

function configuredRpcValues() {
  return [PRIMARY_RPC, BACKUP_RPC].filter(Boolean);
}

function safeErrorMessage(error) {
  let message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const sensitiveValues = [
    ...configuredRpcValues(),
    process.env.DEPLOYER_PRIVATE_KEY,
    process.env.PLATFORM_SIGNER_PRIVATE_KEY
  ].filter(Boolean);
  for (const value of sensitiveValues) message = message.replaceAll(value, "[REDACTED]");
  return message
    .replace(/\b(?:DEPLOYER|PLATFORM_SIGNER)_PRIVATE_KEY\s*[:=]\s*["']?0x[0-9a-f]{64}["']?/gi, "[REDACTED_PRIVATE_KEY]")
    .replace(/\b(?:raw(?:Signed)?Transaction|signedTransaction)\s*[:=]\s*["']?0x[0-9a-f]+["']?/gi, "[REDACTED_RAW_TRANSACTION]")
    .replace(/\b0x(?:[0-9a-f]{2}){96,}\b/gi, "[REDACTED_RAW_TRANSACTION]")
    .replace(/(?:https?|wss?):\/\/[^\s"'<>]+/gi, "[REDACTED_RPC]");
}

function gitCommit() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return null;
  }
}

function assertReleaseGitState() {
  const commit = gitCommit();
  if (!commit) throw new Error("Mainnet broadcast requires a Git commit");
  try {
    execFileSync("git", ["fetch", "--quiet", "--no-tags", "origin", "main"], {
      cwd: ROOT,
      stdio: ["ignore", "ignore", "ignore"]
    });
  } catch {
    throw new Error("Mainnet broadcast requires a successful fresh fetch of origin/main");
  }
  const branch = execFileSync("git", ["branch", "--show-current"], {
    cwd: ROOT,
    encoding: "utf8"
  }).trim();
  const originMain = execFileSync("git", ["rev-parse", "FETCH_HEAD"], {
    cwd: ROOT,
    encoding: "utf8"
  }).trim();
  if (branch !== "main" || commit !== originMain) {
    throw new Error("Mainnet broadcast requires local main at the exact origin/main commit");
  }
  const allowed = new Set(
    [PROGRESS_PATH, OUTPUT_PATH, PLAN_OUTPUT_PATH, RELEASE_LOCK_PATH]
      .map((file) => path.relative(ROOT, file))
      .filter((file) => file && !file.startsWith(".."))
  );
  const dirty = execFileSync(
    "git",
    ["status", "--porcelain", "--untracked-files=all"],
    { cwd: ROOT, encoding: "utf8" }
  )
    .split("\n")
    .filter(Boolean)
    .filter((line) => !allowed.has(line.slice(3)));
  if (dirty.length > 0) {
    throw new Error(`Mainnet broadcast requires a clean worktree: ${dirty[0]}`);
  }
  return commit;
}

function saveProgress() {
  if (!progress) return;
  progress.updatedAt = new Date().toISOString();
  writePublicJson(PROGRESS_PATH, progress, configuredRpcValues());
}

function receiptRecord(receipt) {
  return {
    status: Number(receipt.status),
    blockNumber: receipt.blockNumber,
    blockHash: receipt.blockHash,
    transactionIndex: receipt.index,
    gasUsed: receipt.gasUsed.toString(),
    effectiveGasPrice: (receipt.gasPrice || 0n).toString(),
    cumulativeGasUsed: receipt.cumulativeGasUsed.toString()
  };
}

function requestIdentity(request) {
  return {
    to: request.to ? ethers.getAddress(request.to) : null,
    value: BigInt(request.value || 0),
    data: request.data || "0x"
  };
}

function validateRecoveredTransaction(transaction, record) {
  if (
    ethers.getAddress(transaction.from) !== record.from ||
    (transaction.to ? ethers.getAddress(transaction.to) : null) !== record.to ||
    transaction.nonce !== record.nonce ||
    BigInt(transaction.value) !== BigInt(record.value) ||
    transaction.data.toLowerCase() !== record.calldata.toLowerCase() ||
    (record.gas?.limit != null && BigInt(transaction.gasLimit) !== BigInt(record.gas.limit))
  ) {
    throw new Error(`${record.step} recovered transaction does not match its checkpoint`);
  }
  return validateTransactionFeeCommitment(transaction, record);
}

async function providersForRecovery() {
  const providers = [ethers.provider];
  if (BACKUP_RPC && !FORK_MODE) {
    backupProvider ||= new ethers.JsonRpcProvider(BACKUP_RPC, MAINNET_CONFIG.chainId, {
      staticNetwork: true
    });
    const network = await backupProvider.getNetwork();
    if (network.chainId !== BigInt(MAINNET_CONFIG.chainId)) {
      throw new Error("Backup RPC chainId mismatch");
    }
    providers.push(backupProvider);
  }
  return providers;
}

async function queryReceipt(txHash) {
  for (const provider of await providersForRecovery()) {
    const receipt = await provider.getTransactionReceipt(txHash);
    if (receipt) return { receipt, provider };
  }
  return null;
}

async function queryTransaction(txHash) {
  for (const provider of await providersForRecovery()) {
    const transaction = await provider.getTransaction(txHash);
    if (transaction) return { transaction, provider };
  }
  return null;
}

async function findTransactionBySenderNonce(record) {
  for (const provider of await providersForRecovery()) {
    const latestBlock = await provider.getBlockNumber();
    const fromBlock = Number(record.preparedAtBlock);
    if (latestBlock - fromBlock > MAX_RECOVERY_BLOCK_RANGE) {
      throw new Error(
        `${record.step} recovery range exceeds ${MAX_RECOVERY_BLOCK_RANGE} blocks`
      );
    }
    for (let blockNumber = latestBlock; blockNumber >= fromBlock; blockNumber--) {
      const block = await provider.send("eth_getBlockByNumber", [
        ethers.toQuantity(blockNumber),
        true
      ]);
      for (const transaction of block?.transactions || []) {
        if (
          transaction.from?.toLowerCase() === record.from.toLowerCase() &&
          Number(transaction.nonce) === record.nonce
        ) {
          return transaction.hash;
        }
      }
    }
  }
  return null;
}

async function checkpointCanBeExplicitlyRetried(record) {
  if (RETRY_DROPPED_STEP !== record.step) return false;
  if (!FORK_MODE && !BACKUP_RPC) {
    throw new Error("Explicit mainnet retry requires ROBINHOOD_BACKUP_RPC");
  }
  if (!FORK_MODE && BACKUP_RPC === PRIMARY_RPC) {
    throw new Error("Explicit mainnet retry requires a distinct backup RPC");
  }
  for (const provider of await providersForRecovery()) {
    const [latestNonce, pendingNonce] = await Promise.all([
      provider.getTransactionCount(record.from, "latest"),
      provider.getTransactionCount(record.from, "pending")
    ]);
    if (latestNonce !== record.nonce || pendingNonce !== record.nonce) return false;
  }
  return true;
}

async function codeRecord(address) {
  const code = await ethers.provider.getCode(address);
  if (code === "0x") throw new Error(`No runtime code at ${address}`);
  return {
    runtimeCodeHash: ethers.keccak256(code),
    runtimeCodeBytes: (code.length - 2) / 2
  };
}

async function confirmRecord(record, receipt) {
  if (Number(receipt.status) !== 1) {
    throw new Error(`${record.step} failed on chain: ${receipt.hash}`);
  }
  if (
    record.createdAddress &&
    (!receipt.contractAddress ||
      ethers.getAddress(receipt.contractAddress) !== record.createdAddress)
  ) {
    throw new Error(
      `${record.step} receipt contractAddress does not match ${record.createdAddress}`
    );
  }
  let runtime = {};
  if (record.createdAddress) runtime = await codeRecord(record.createdAddress);
  const targetCodeHash = record.to
    ? ethers.keccak256(await ethers.provider.getCode(record.to))
    : null;
  const confirmed = {
    ...record,
    status: "confirmed",
    txHash: receipt.hash,
    submittedAt: record.submittedAt || new Date().toISOString(),
    receipt: receiptRecord(receipt),
    ...runtime,
    targetCodeHash
  };
  progress.steps[record.step] = confirmed;
  saveProgress();
  return confirmed;
}

async function restoreStep(
  step,
  expectedRequest,
  expectedCreatedAddress = null,
  expectedNonce = null
) {
  const record = progress?.steps?.[step];
  if (!record) return null;
  const expected = requestIdentity(expectedRequest);
  if (
    record.to !== expected.to ||
    BigInt(record.value) !== expected.value ||
    record.calldata.toLowerCase() !== expected.data.toLowerCase() ||
    record.nonce !== expectedNonce ||
    (expectedCreatedAddress && record.createdAddress !== expectedCreatedAddress)
  ) {
    throw new Error(`${step} checkpoint intent does not match this release`);
  }

  if (!record.txHash) {
    const recoveredHash = await findTransactionBySenderNonce(record);
    if (recoveredHash) {
      record.txHash = recoveredHash;
      record.status = "submitted";
      record.submittedAt ||= new Date().toISOString();
      saveProgress();
    } else if (await checkpointCanBeExplicitlyRetried(record)) {
      delete progress.steps[step];
      saveProgress();
      return null;
    } else {
      throw new Error(
        `${step} has an uncertain prepared transaction. Do not re-sign. Confirm both RPC nonces, then explicitly set SEEDX_ROBINHOOD_RETRY_DROPPED_STEP=${step}.`
      );
    }
  }

  const foundTransaction = await queryTransaction(record.txHash);
  if (foundTransaction) {
    record.fee = validateRecoveredTransaction(foundTransaction.transaction, record);
    saveProgress();
  }
  let foundReceipt = await queryReceipt(record.txHash);
  if (!foundReceipt && foundTransaction) {
    const receipt = await foundTransaction.provider.waitForTransaction(
      record.txHash,
      1,
      WAIT_TIMEOUT_MS
    );
    if (receipt) foundReceipt = { receipt, provider: foundTransaction.provider };
  }
  if (!foundReceipt) {
    if (!foundTransaction && await checkpointCanBeExplicitlyRetried(record)) {
      delete progress.steps[step];
      saveProgress();
      return null;
    }
    throw new Error(
      `${step} transaction ${record.txHash} is unconfirmed or uncertain. It will not be re-signed.`
    );
  }
  if (!foundTransaction) {
    const transaction = await foundReceipt.provider.getTransaction(record.txHash);
    if (!transaction) throw new Error(`${step} receipt exists but transaction is unavailable`);
    record.fee = validateRecoveredTransaction(transaction, record);
    saveProgress();
  }
  return confirmRecord(record, foundReceipt.receipt);
}

async function nitroGasEstimateComponents(from, request) {
  const contractCreation = !request.to;
  const to = request.to || ethers.ZeroAddress;
  const calldata = NITRO_GAS_INTERFACE.encodeFunctionData("gasEstimateComponents", [
    to,
    contractCreation,
    request.data || "0x"
  ]);
  const result = await ethers.provider.call({
    from,
    to: NITRO_NODE_INTERFACE,
    data: calldata,
    value: request.value || 0n
  });
  if (result === "0x") {
    if (FORK_MODE && hre.network.name === "hardhat") {
      return {
        available: false,
        reason: "no-code-or-empty-return",
        nodeInterface: NITRO_NODE_INTERFACE,
        contractCreation
      };
    }
    throw new Error("Nitro NodeInterface returned empty data on mainnet");
  }
  if ((result.length - 2) / 2 < 128) {
    throw new Error("Nitro NodeInterface returned truncated component data");
  }
  const decoded = NITRO_GAS_INTERFACE.decodeFunctionResult(
    "gasEstimateComponents",
    result
  );
  const components = {
    available: true,
    reason: null,
    nodeInterface: NITRO_NODE_INTERFACE,
    contractCreation,
    gasEstimate: decoded.gasEstimate,
    gasEstimateForL1: decoded.gasEstimateForL1,
    baseFee: decoded.baseFee,
    l1BaseFeeEstimate: decoded.l1BaseFeeEstimate
  };
  if (components.gasEstimate === 0n) {
    throw new Error("Nitro NodeInterface returned a zero total gas estimate");
  }
  return components;
}

function buildFeePlan(feeData) {
  if (feeData.maxFeePerGas != null) {
    const maxFeePerGas = BigInt(feeData.maxFeePerGas);
    const maxPriorityFeePerGas = BigInt(feeData.maxPriorityFeePerGas || 0n);
    if (maxFeePerGas <= 0n || maxPriorityFeePerGas > maxFeePerGas) {
      throw new Error("RPC returned invalid EIP-1559 fee data");
    }
    return {
      feeMode: "eip1559",
      feeCap: maxFeePerGas,
      maxFeePerGas,
      maxPriorityFeePerGas,
      gasPrice: null
    };
  }
  if (feeData.gasPrice != null && BigInt(feeData.gasPrice) > 0n) {
    const gasPrice = BigInt(feeData.gasPrice);
    return {
      feeMode: "legacy",
      feeCap: gasPrice,
      maxFeePerGas: null,
      maxPriorityFeePerGas: null,
      gasPrice
    };
  }
  throw new Error("RPC did not return a usable gas price");
}

function feeOverridesFromGasPlan(gas) {
  if (gas.feeMode === "eip1559") {
    return {
      type: 2,
      maxFeePerGas: BigInt(gas.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(gas.maxPriorityFeePerGas)
    };
  }
  if (gas.feeMode === "legacy") {
    return { type: 0, gasPrice: BigInt(gas.gasPrice) };
  }
  throw new Error("Transaction gas plan has no supported fee mode");
}

function transactionFeeRecord(transaction) {
  if (transaction.maxFeePerGas != null) {
    return {
      mode: "eip1559",
      transactionType: Number(transaction.type),
      maxFeePerGas: BigInt(transaction.maxFeePerGas).toString(),
      maxPriorityFeePerGas: BigInt(transaction.maxPriorityFeePerGas || 0n).toString(),
      gasPrice: null
    };
  }
  return {
    mode: "legacy",
    transactionType: Number(transaction.type || 0),
    maxFeePerGas: null,
    maxPriorityFeePerGas: null,
    gasPrice: BigInt(transaction.gasPrice).toString()
  };
}

function validateTransactionFeeCommitment(transaction, record) {
  if (!record.gas) throw new Error(`${record.step} checkpoint is missing its gas plan`);
  const actual = transactionFeeRecord(transaction);
  const gas = record.gas;
  if (
    actual.mode !== gas.feeMode ||
    (actual.mode === "eip1559" && actual.transactionType !== 2) ||
    (actual.mode === "legacy" && ![0, 1].includes(actual.transactionType)) ||
    actual.maxFeePerGas !== gas.maxFeePerGas ||
    actual.maxPriorityFeePerGas !== gas.maxPriorityFeePerGas ||
    actual.gasPrice !== gas.gasPrice
  ) {
    throw new Error(`${record.step} transaction fee fields do not match its checkpoint`);
  }
  if (record.fee && stringifyJSON(record.fee) !== stringifyJSON(actual)) {
    throw new Error(`${record.step} signed fee evidence does not match its checkpoint`);
  }
  return actual;
}

async function gasPlan(signer, request, reserve) {
  const from = ethers.getAddress(await signer.getAddress());
  const [rpcEstimate, nitro] = await Promise.all([
    ethers.provider.estimateGas({ ...request, from }),
    nitroGasEstimateComponents(from, request)
  ]);
  const nitroEstimate = nitro.available ? nitro.gasEstimate : 0n;
  const totalEstimate = rpcEstimate > nitroEstimate ? rpcEstimate : nitroEstimate;
  const latest = await ethers.provider.getBlock("latest");
  const gasLimit = (totalEstimate * 125n + 99n) / 100n;
  if (gasLimit >= latest.gasLimit) {
    throw new Error(`Estimated gas ${gasLimit} exceeds the current block gas limit`);
  }
  const fee = buildFeePlan(await ethers.provider.getFeeData());
  const maximumCost = gasLimit * fee.feeCap + BigInt(request.value || 0);
  const balance = await ethers.provider.getBalance(from);
  if (balance < maximumCost + reserve) {
    throw new Error(
      `${from} lacks the per-transaction gas reserve: need ${maximumCost + reserve}, have ${balance}`
    );
  }
  return {
    estimationSource: nitro.available
      ? "nitro-node-interface"
      : "hardhat-rpc-fallback",
    nodeInterfaceAvailable: nitro.available,
    fallbackReason: nitro.reason,
    rpcEstimate: rpcEstimate.toString(),
    nitroGasEstimate: nitroEstimate.toString(),
    gasEstimate: totalEstimate.toString(),
    gasEstimateForL1: (nitro.gasEstimateForL1 || 0n).toString(),
    baseFee: (nitro.baseFee || 0n).toString(),
    l1BaseFeeEstimate: (nitro.l1BaseFeeEstimate || 0n).toString(),
    nodeInterface: nitro.nodeInterface,
    contractCreation: nitro.contractCreation,
    limitBasis: "max-rpc-nitro",
    limit: gasLimit.toString(),
    feeMode: fee.feeMode,
    feeCap: fee.feeCap.toString(),
    maxFeePerGas: fee.maxFeePerGas == null ? null : fee.maxFeePerGas.toString(),
    maxPriorityFeePerGas:
      fee.maxPriorityFeePerGas == null ? null : fee.maxPriorityFeePerGas.toString(),
    gasPrice: fee.gasPrice == null ? null : fee.gasPrice.toString(),
    maximumCost: maximumCost.toString(),
    balanceBefore: balance.toString(),
    reserve: reserve.toString()
  };
}

async function executeStep({
  step,
  label,
  signer,
  request,
  expectedNonce,
  expectedCreatedAddress = null,
  reserve = OWNER_GAS_RESERVE
}) {
  if (!Number.isInteger(expectedNonce) || expectedNonce < 0) {
    throw new Error(`${label} requires a frozen expected nonce`);
  }
  const ownerStepInAdminProcess = ADMIN_ONLY && OWNER_STEP_ORDER.includes(step);
  if (ownerStepInAdminProcess && !progress?.steps?.[step]) {
    throw new Error(`ADMIN_ONLY cannot create or sign missing owner step ${step}`);
  }
  const existing = await restoreStep(
    step,
    request,
    expectedCreatedAddress,
    expectedNonce
  );
  if (existing) {
    console.log(`${label}: ${existing.txHash} (checkpoint)`);
    return existing;
  }
  if (ownerStepInAdminProcess) {
    throw new Error(`ADMIN_ONLY cannot retry or sign owner step ${step}`);
  }

  const from = ethers.getAddress(await signer.getAddress());
  const [latestNonce, pendingNonce] = await Promise.all([
    ethers.provider.getTransactionCount(from, "latest"),
    ethers.provider.getTransactionCount(from, "pending")
  ]);
  if (latestNonce !== pendingNonce || pendingNonce !== expectedNonce) {
    throw new Error(
      `${label} nonce drift: expected ${expectedNonce}, latest/pending ${latestNonce}/${pendingNonce}`
    );
  }
  const identity = requestIdentity(request);
  const gas = await gasPlan(signer, identity, reserve);
  const preparedAtBlock = await ethers.provider.getBlockNumber();
  const prepared = transactionRecord({
    step,
    label,
    status: "prepared",
    from,
    to: identity.to,
    nonce: expectedNonce,
    value: identity.value,
    calldata: identity.data,
    preparedAtBlock,
    createdAddress: expectedCreatedAddress,
    gas
  });
  progress.steps[step] = prepared;
  saveProgress();

  let transaction;
  try {
    transaction = await signer.sendTransaction({
      ...identity,
      nonce: expectedNonce,
      gasLimit: BigInt(gas.limit),
      ...feeOverridesFromGasPlan(gas)
    });
  } catch (error) {
    throw new Error(
      `${label} send result is uncertain; checkpoint retained and no retry will occur: ${safeErrorMessage(error)}`
    );
  }
  prepared.fee = validateTransactionFeeCommitment(transaction, prepared);
  prepared.status = "submitted";
  prepared.txHash = transaction.hash;
  prepared.submittedAt = new Date().toISOString();
  progress.steps[step] = prepared;
  saveProgress();

  const receipt = await transaction.wait(1);
  const confirmed = await confirmRecord(prepared, receipt);
  console.log(`${label}: ${confirmed.txHash}`);
  return confirmed;
}

function initializeProgress({
  sourceBundleHash,
  releaseToolingHash,
  releaseGitCommit,
  startBlock,
  startNonce,
  plan
}) {
  const identity = {
    schemaVersion: PROGRESS_SCHEMA_VERSION,
    mode: FORK_MODE ? "robinhood-mainnet-fork" : "robinhood-mainnet",
    chainId: MAINNET_CONFIG.chainId,
    deployer: MAINNET_CONFIG.deployer,
    sourceBundleHash,
    releaseToolingHash,
    gitCommit: releaseGitCommit,
    configCommitment: plan.configCommitment,
    tierName: MAINNET_CONFIG.tier.name,
    tierKey: MAINNET_CONFIG.tier.key
  };
  if (fs.existsSync(PROGRESS_PATH)) {
    const restored = JSON.parse(fs.readFileSync(PROGRESS_PATH, "utf8"));
    for (const [name, expected] of Object.entries(identity)) {
      if (restored[name] !== expected) {
        throw new Error(`Robinhood checkpoint ${name} mismatch`);
      }
    }
    progress = restored;
    if (JSON.stringify(progress.plan) !== JSON.stringify(plan.publicPlan)) {
      throw new Error("Robinhood checkpoint deployment plan mismatch");
    }
    progress.steps ||= {};
    progress.multisigCalls ||= {};
    return;
  }
  progress = {
    ...identity,
    status: "in_progress",
    startedAt: new Date().toISOString(),
    completedAt: null,
    startBlock,
    startNonce,
    protocolVersion: protocolVersionFor(sourceBundleHash),
    plan: plan.publicPlan,
    steps: {},
    multisigCalls: {}
  };
  saveProgress();
}

function assertAdminOnlyCheckpoint(restoredProgress) {
  if (!restoredProgress || restoredProgress.status !== "awaiting_multisig") {
    throw new Error("ADMIN_ONLY requires an existing awaiting_multisig checkpoint");
  }
  if (
    !Array.isArray(restoredProgress.plan) ||
    restoredProgress.plan.length !== OWNER_STEP_ORDER.length
  ) {
    throw new Error("ADMIN_ONLY requires the complete frozen owner plan");
  }
  for (let index = 0; index < OWNER_STEP_ORDER.length; index += 1) {
    const step = OWNER_STEP_ORDER[index];
    const planned = restoredProgress.plan[index];
    const record = restoredProgress.steps?.[step];
    if (
      planned?.step !== step ||
      record?.status !== "confirmed" ||
      record.step !== step ||
      ethers.getAddress(record.from) !== MAINNET_CONFIG.deployer ||
      record.nonce !== planned.nonce ||
      record.calldataHash !== planned.calldataHash
    ) {
      throw new Error(`ADMIN_ONLY owner checkpoint ${step} is not confirmed`);
    }
  }
  for (let index = 0; index < MULTISIG_CALL_KEYS.length; index += 1) {
    const key = MULTISIG_CALL_KEYS[index];
    const call = restoredProgress.multisigCalls?.[key];
    const submit = restoredProgress.steps?.[`${key}-submit`];
    if (
      call?.transactionId !== String(index) ||
      submit?.status !== "confirmed" ||
      submit.step !== `${key}-submit`
    ) {
      throw new Error(`ADMIN_ONLY requires the existing ${key} submission`);
    }
  }
  if (!restoredProgress.multisigNonceLanes?.submitter?.address) {
    throw new Error("ADMIN_ONLY requires the frozen Multisig submitter nonce lane");
  }
  return restoredProgress;
}

function assertCompletedResumeIdentity(completed, restoredProgress, plan) {
  assertMainnetManifest(completed);
  const expected = {
    sourceBundleHash: restoredProgress.sourceBundleHash,
    releaseToolingHash: restoredProgress.releaseToolingHash,
    configCommitment: restoredProgress.configCommitment,
    gitCommit: restoredProgress.gitCommit,
    startBlock: restoredProgress.startBlock,
    startNonce: restoredProgress.startNonce,
    protocolVersion: restoredProgress.protocolVersion
  };
  const actual = {
    sourceBundleHash: completed.build?.sourceBundleHash,
    releaseToolingHash: completed.build?.releaseToolingHash,
    configCommitment: completed.build?.configCommitment,
    gitCommit: completed.build?.gitCommit,
    startBlock: completed.deployer?.startBlock,
    startNonce: completed.deployer?.startNonce,
    protocolVersion: completed.protocolVersion
  };
  if (
    restoredProgress.status !== "completed" ||
    stringifyJSON(actual) !== stringifyJSON(expected) ||
    stringifyJSON(completed.contracts) !== stringifyJSON(plan.addresses) ||
    stringifyJSON(completed.deploymentPlan) !== stringifyJSON(restoredProgress.plan) ||
    stringifyJSON(completed.transactions) !== stringifyJSON(restoredProgress.steps) ||
    completed.network.executionMode !== (FORK_MODE ? "hardhat-fork" : "mainnet") ||
    completed.verification?.forkOnly !== FORK_MODE ||
    completed.integrity?.hookSalt !== plan.hookSalt ||
    ethers.getAddress(completed.integrity?.hookAddress) !== ethers.getAddress(plan.hookAddress)
  ) {
    throw new Error("Completed manifest does not match its frozen progress checkpoint");
  }
  return completed;
}

async function preflightDependencies(provider) {
  const snapshot = {};
  for (const [name, expected] of Object.entries(MAINNET_CONFIG.dependencies)) {
    const code = await provider.getCode(expected.address);
    if (code === "0x") throw new Error(`${name} has no runtime code`);
    const runtimeCodeHash = ethers.keccak256(code);
    if (runtimeCodeHash !== expected.runtimeCodeHash) {
      throw new Error(`${name} runtime code hash mismatch`);
    }
    snapshot[name] = {
      ...expected,
      runtimeCodeHash,
      runtimeCodeBytes: (code.length - 2) / 2
    };
  }

  const usdG = new ethers.Contract(
    MAINNET_CONFIG.dependencies.usdG.address,
    [
      "function decimals() view returns (uint8)",
      "function symbol() view returns (string)",
      "function paused() view returns (bool)"
    ],
    provider
  );
  const [decimals, symbol, paused, implementationWord] = await Promise.all([
    usdG.decimals(),
    usdG.symbol(),
    usdG.paused(),
    provider.getStorage(MAINNET_CONFIG.dependencies.usdG.address, EIP1967_IMPLEMENTATION_SLOT)
  ]);
  const implementation = ethers.getAddress(`0x${implementationWord.slice(-40)}`);
  if (
    decimals !== 6n ||
    symbol !== "USDG" ||
    paused ||
    implementation !== MAINNET_CONFIG.dependencies.usdG.implementation
  ) {
    throw new Error("USDG metadata, pause state, or implementation mismatch");
  }
  const implementationCode = await provider.getCode(implementation);
  if (
    implementationCode === "0x" ||
    ethers.keccak256(implementationCode) !==
      MAINNET_CONFIG.dependencies.usdG.implementationCodeHash
  ) {
    throw new Error("USDG implementation code hash mismatch");
  }
  snapshot.usdG.decimals = Number(decimals);
  snapshot.usdG.symbol = symbol;
  snapshot.usdG.paused = paused;

  const positionManager = new ethers.Contract(
    MAINNET_CONFIG.dependencies.positionManager.address,
    [
      "function poolManager() view returns (address)",
      "function permit2() view returns (address)"
    ],
    provider
  );
  const [poolManager, permit2] = await Promise.all([
    positionManager.poolManager(),
    positionManager.permit2()
  ]);
  if (
    ethers.getAddress(poolManager) !== MAINNET_CONFIG.dependencies.poolManager.address ||
    ethers.getAddress(permit2) !== MAINNET_CONFIG.dependencies.permit2.address
  ) {
    throw new Error("PositionManager dependency binding mismatch");
  }
  const recipientCode = await provider.getCode(MAINNET_CONFIG.roles.revenueRecipient);
  if (recipientCode === "0x") {
    throw new Error("Configured revenueRecipient has no runtime code");
  }
  snapshot.revenueRecipient = {
    address: MAINNET_CONFIG.roles.revenueRecipient,
    runtimeCodeHash: ethers.keccak256(recipientCode),
    runtimeCodeBytes: (recipientCode.length - 2) / 2
  };
  return snapshot;
}

async function providerPreflight(provider, addresses, endpointLabel, endpointFingerprint) {
  const network = await provider.getNetwork();
  if (network.chainId !== BigInt(MAINNET_CONFIG.chainId)) {
    throw new Error(`RPC chainId ${network.chainId} does not match ${MAINNET_CONFIG.chainId}`);
  }
  const dependencies = await preflightDependencies(provider);
  const nonces = {};
  for (const address of addresses.map(ethers.getAddress)) {
    const [latest, pending] = await Promise.all([
      provider.getTransactionCount(address, "latest"),
      provider.getTransactionCount(address, "pending")
    ]);
    nonces[address] = { latest, pending };
  }
  return {
    endpointLabel,
    endpointFingerprint,
    chainId: Number(network.chainId),
    dependencies,
    nonces
  };
}

function assertRpcPreflightAgreement(primary, backup) {
  if (
    primary.endpointLabel !== "primary" ||
    primary.endpointFingerprint !== MAINNET_CONFIG.rpcEndpointFingerprints.primary
  ) {
    throw new Error("Primary RPC preflight label or endpoint fingerprint mismatch");
  }
  if (
    backup.endpointLabel !== "backup" ||
    backup.endpointFingerprint !== MAINNET_CONFIG.rpcEndpointFingerprints.backup
  ) {
    throw new Error("Backup RPC preflight label or endpoint fingerprint mismatch");
  }
  if (
    primary.chainId !== MAINNET_CONFIG.chainId ||
    backup.chainId !== MAINNET_CONFIG.chainId ||
    stringifyJSON(primary.dependencies) !== stringifyJSON(backup.dependencies)
  ) {
    throw new Error("Primary and backup RPC dependency snapshots do not match");
  }
  const primaryAddresses = Object.keys(primary.nonces || {}).sort();
  const backupAddresses = Object.keys(backup.nonces || {}).sort();
  if (JSON.stringify(primaryAddresses) !== JSON.stringify(backupAddresses)) {
    throw new Error("Primary and backup RPC nonce account sets do not match");
  }
  for (const address of primaryAddresses) {
    const left = primary.nonces[address];
    const right = backup.nonces[address];
    if (
      !Number.isInteger(left?.latest) ||
      !Number.isInteger(left?.pending) ||
      left.latest !== right?.latest ||
      left.pending !== right?.pending
    ) {
      throw new Error(`Primary and backup RPC nonce mismatch for ${address}`);
    }
  }
  return primary;
}

async function preflightMainnetRpcPair(primaryProvider, secondaryProvider) {
  const criticalAccounts = [MAINNET_CONFIG.deployer, ...MAINNET_CONFIG.roles.signers];
  const [primary, backup] = await Promise.all([
    providerPreflight(
      primaryProvider,
      criticalAccounts,
      "primary",
      MAINNET_CONFIG.rpcEndpointFingerprints.primary
    ),
    providerPreflight(
      secondaryProvider,
      criticalAccounts,
      "backup",
      MAINNET_CONFIG.rpcEndpointFingerprints.backup
    )
  ]);
  return assertRpcPreflightAgreement(primary, backup);
}

async function factoryFor(name, runner, libraries = null) {
  if (libraries) return ethers.getContractFactory(name, { signer: runner, libraries });
  return ethers.getContractFactory(name, runner);
}

async function buildDeploymentPlan(owner, startNonce) {
  const addresses = {
    curveTableRegistry: ethers.getCreateAddress({
      from: MAINNET_CONFIG.deployer,
      nonce: startNonce
    }),
    seedXProjectRules: ethers.getCreateAddress({
      from: MAINNET_CONFIG.deployer,
      nonce: startNonce + 1
    }),
    seedXProjectImplementation: ethers.getCreateAddress({
      from: MAINNET_CONFIG.deployer,
      nonce: startNonce + 2
    }),
    platformMultisig: ethers.getCreateAddress({
      from: MAINNET_CONFIG.deployer,
      nonce: startNonce + 3
    }),
    seedXPlatform: ethers.getCreateAddress({
      from: MAINNET_CONFIG.deployer,
      nonce: startNonce + 4
    })
  };
  addresses.uniswapV4GraduationAdapter = ethers.getCreateAddress({
    from: addresses.seedXPlatform,
    nonce: 1
  });
  addresses.curveTable = ethers.getCreateAddress({
    from: addresses.curveTableRegistry,
    nonce: 1
  });

  const registryFactory = await factoryFor("CurveTableRegistry", owner);
  const rulesFactory = await factoryFor("SeedXProjectRules", owner);
  const projectFactory = await factoryFor("SeedXProject", owner, {
    SeedXProjectRules: addresses.seedXProjectRules
  });
  const multisigFactory = await factoryFor("PlatformMultisig", owner);
  const hookFactory = await factoryFor("SeedXUniswapV4Hook", owner);
  const hookDeployment = await hookFactory.getDeployTransaction(
    MAINNET_CONFIG.dependencies.poolManager.address,
    MAINNET_CONFIG.dependencies.positionManager.address,
    addresses.uniswapV4GraduationAdapter
  );
  const minedHook = mineHookSalt(
    addresses.uniswapV4GraduationAdapter,
    hookDeployment.data
  );
  addresses.seedXUniswapV4Hook = minedHook.hookAddress;

  const platformFactory = await factoryFor("SeedXPlatform", owner);
  const tableFactory = await factoryFor("ChunkedCurveTable", owner);
  const curve = canonicalMainnetCurve();
  const requests = {
    "deploy-curve-table-registry": await registryFactory.getDeployTransaction(),
    "deploy-seedx-project-rules": await rulesFactory.getDeployTransaction(),
    "deploy-seedx-project-implementation": await projectFactory.getDeployTransaction(),
    "deploy-platform-multisig": await multisigFactory.getDeployTransaction(
      [...MAINNET_CONFIG.roles.signers],
      MAINNET_CONFIG.roles.threshold,
      MAINNET_CONFIG.roles.revenueRecipient
    ),
    [PLATFORM_STEP_KEY]: await platformFactory.getDeployTransaction(
      MAINNET_CONFIG.dependencies.usdG.address,
      addresses.platformMultisig,
      addresses.platformMultisig,
      addresses.platformMultisig,
      addresses.seedXProjectImplementation,
      MAINNET_CONFIG.platform.creationFee,
      addresses.curveTableRegistry,
      MAINNET_CONFIG.dependencies.positionManager.address,
      MAINNET_CONFIG.dependencies.poolManager.address,
      MAINNET_CONFIG.dependencies.permit2.address,
      MAINNET_CONFIG.platform.poolFee,
      MAINNET_CONFIG.platform.tickSpacing,
      MAINNET_CONFIG.platform.graduationVenue,
      minedHook.salt
    )
  };
  requests["create-production-curve"] = {
    to: addresses.curveTableRegistry,
    data: registryFactory.interface.encodeFunctionData("createProductionCurve", [
      curve.paramsHash,
      MAINNET_CONFIG.deployer
    ]),
    value: 0n
  };
  for (let start = 0; start < curve.supplies.length; start += 64) {
    const end = Math.min(start + 64, curve.supplies.length);
    requests[`append-production-curve-${start}-${end - 1}`] = {
      to: addresses.curveTable,
      data: tableFactory.interface.encodeFunctionData("appendPoints", [
        curve.supplies.slice(start, end),
        curve.prices.slice(start, end)
      ]),
      value: 0n
    };
  }
  requests["finalize-production-curve"] = {
    to: addresses.curveTable,
    data: tableFactory.interface.encodeFunctionData("finalize"),
    value: 0n
  };
  requests["register-production-curve"] = {
    to: addresses.curveTableRegistry,
    data: registryFactory.interface.encodeFunctionData("registerProductionCurve", [
      addresses.curveTable
    ]),
    value: 0n
  };

  const ownerNonces = Object.fromEntries(
    OWNER_STEP_ORDER.map((step, index) => [step, startNonce + index])
  );
  const deploymentAddressByStep = {
    "deploy-curve-table-registry": "curveTableRegistry",
    "deploy-seedx-project-rules": "seedXProjectRules",
    "deploy-seedx-project-implementation": "seedXProjectImplementation",
    "deploy-platform-multisig": "platformMultisig",
    [PLATFORM_STEP_KEY]: "seedXPlatform"
  };
  const publicPlan = OWNER_STEP_ORDER.map((step) => ({
    step,
    type: deploymentAddressByStep[step] ? "contract-deployment" : "contract-call",
    from: MAINNET_CONFIG.deployer,
    nonce: ownerNonces[step],
    to: requests[step].to ? ethers.getAddress(requests[step].to) : null,
    predictedAddress: deploymentAddressByStep[step]
      ? addresses[deploymentAddressByStep[step]]
      : null,
    calldataHash: ethers.keccak256(requests[step].data)
  }));

  const platform = platformFactory.attach(addresses.seedXPlatform);
  const innerTierCalldata = tierCalldata(
    platform,
    addresses.curveTable,
    addresses.uniswapV4GraduationAdapter,
    curve
  );
  const stableInterface = new ethers.Interface(["function balanceOf(address) view returns (uint256)"]);
  const multisigPlan = [
    {
      key: "multisig-read-smoke",
      target: MAINNET_CONFIG.dependencies.usdG.address,
      data: stableInterface.encodeFunctionData("balanceOf", [addresses.platformMultisig])
    },
    {
      key: "configure-scale-tier",
      target: addresses.seedXPlatform,
      data: innerTierCalldata.scaleTier
    },
    {
      key: "configure-economic-policy",
      target: addresses.seedXPlatform,
      data: innerTierCalldata.economicPolicy
    },
    {
      key: "configure-distribution-policy",
      target: addresses.seedXPlatform,
      data: innerTierCalldata.distributionPolicy
    }
  ].map((call, transactionId) => ({
    ...call,
    transactionId,
    submitCalldata: multisigFactory.interface.encodeFunctionData("submit", [
      call.target,
      0,
      call.data
    ]),
    approveCalldata: multisigFactory.interface.encodeFunctionData("approve", [transactionId])
  }));
  const configCommitment = ethers.keccak256(
    ethers.toUtf8Bytes(stringifyJSON({
      mainnetConfig: MAINNET_CONFIG,
      curve: {
        paramsHash: curve.paramsHash,
        pointsHash: curve.pointsHash,
        supplies: curve.supplies,
        prices: curve.prices
      },
      addresses,
      hookSalt: minedHook.salt,
      ownerPlan: publicPlan,
      multisigPlan
    }))
  );
  return {
    addresses,
    hookSalt: minedHook.salt,
    hookAddress: minedHook.hookAddress,
    requests,
    ownerNonces,
    publicPlan,
    multisigPlan,
    configCommitment
  };
}

async function assertPlanAddressesAvailable(plan) {
  for (const [name, address] of Object.entries(plan.addresses)) {
    if (await ethers.provider.getCode(address) !== "0x") {
      throw new Error(`Planned ${name} address already contains code: ${address}`);
    }
  }
}

async function resolveActors(mode) {
  if (mode === "dry-run") {
    return {
      owner: new ethers.VoidSigner(MAINNET_CONFIG.deployer, ethers.provider),
      adminSigners: []
    };
  }
  if (FORK_MODE) {
    const owner = await ethers.getSigner(MAINNET_CONFIG.deployer);
    const adminSigners = await Promise.all(
      MAINNET_CONFIG.roles.signers.slice(0, 2).map((address) => ethers.getSigner(address))
    );
    for (const signer of [owner, ...adminSigners]) {
      await signer.provider.getBalance(await signer.getAddress());
    }
    return { owner, adminSigners };
  }

  const hardhatSigners = await ethers.getSigners();
  const configuredOwner = hardhatSigners.find(
    (signer) => signer.address.toLowerCase() === MAINNET_CONFIG.deployer.toLowerCase()
  );
  if (!configuredOwner && !ADMIN_ONLY) {
    throw new Error("DEPLOYER_PRIVATE_KEY does not match the fixed deployer address");
  }
  const owner = configuredOwner ||
    new ethers.VoidSigner(MAINNET_CONFIG.deployer, ethers.provider);
  const signerPrivateKey = process.env.PLATFORM_SIGNER_PRIVATE_KEY;
  if (!signerPrivateKey) {
    throw new Error(
      "Mainnet Tier configuration requires exactly one PLATFORM_SIGNER_PRIVATE_KEY per process"
    );
  }
  const adminSigner = new ethers.Wallet(signerPrivateKey, ethers.provider);
  const allowed = new Set(MAINNET_CONFIG.roles.signers.map((address) => address.toLowerCase()));
  if (!allowed.has(adminSigner.address.toLowerCase())) {
    throw new Error("Platform signer key must match one fixed Multisig signer");
  }
  return { owner, adminSigners: [adminSigner] };
}

function parseEvent(receipt, contract, eventName) {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== contract.target.toLowerCase()) continue;
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === eventName) return parsed;
    } catch {
      // Ignore unrelated logs.
    }
  }
  throw new Error(`${eventName} event missing from ${receipt.hash}`);
}

function multisigPhaseAction({
  submitted,
  executed,
  currentSignerApproved,
  alternateSignerAvailable
}) {
  if (!submitted) return "submit";
  if (executed) return "complete";
  if (!currentSignerApproved) return "approve-current";
  if (alternateSignerAvailable) return "approve-alternate";
  return "awaiting-multisig";
}

async function deployProductionCurve(registry, owner, curve, plan) {
  const expectedAddress = plan.addresses.curveTable;
  const create = await executeStep({
    step: "create-production-curve",
    label: "Create Robinhood production curve",
    signer: owner,
    request: plan.requests["create-production-curve"],
    expectedNonce: plan.ownerNonces["create-production-curve"]
  });
  const createReceipt = await ethers.provider.getTransactionReceipt(create.txHash);
  const created = parseEvent(createReceipt, registry, "ProductionCurveCreated");
  if (
    ethers.getAddress(created.args.table) !== expectedAddress ||
    created.args.paramsHash !== curve.paramsHash ||
    ethers.getAddress(created.args.builder) !== MAINNET_CONFIG.deployer
  ) {
    throw new Error("Production curve creation identity mismatch");
  }
  const table = await ethers.getContractAt("ChunkedCurveTable", expectedAddress, owner);
  let pointCount = Number(await table.pointCount());
  for (let start = 0; start < curve.supplies.length; start += 64) {
    const end = Math.min(start + 64, curve.supplies.length);
    if (pointCount !== start && pointCount < end) {
      throw new Error(`Curve point count ${pointCount} is inconsistent with batch ${start}-${end - 1}`);
    }
    const step = `append-production-curve-${start}-${end - 1}`;
    await executeStep({
      step,
      label: `Append production curve points ${start}-${end - 1}`,
      signer: owner,
      request: plan.requests[step],
      expectedNonce: plan.ownerNonces[step]
    });
    pointCount = Number(await table.pointCount());
    if (pointCount !== end) throw new Error(`Curve point count mismatch after batch ${start}`);
  }
  await executeStep({
    step: "finalize-production-curve",
    label: "Finalize Robinhood production curve",
    signer: owner,
    request: plan.requests["finalize-production-curve"],
    expectedNonce: plan.ownerNonces["finalize-production-curve"]
  });
  if (
    !(await table.finalized()) ||
    (await table.pointCount()) !== BigInt(curve.supplies.length) ||
    (await table.pointsHash()) !== curve.pointsHash
  ) {
    throw new Error("Finalized production curve mismatch");
  }
  await executeStep({
    step: "register-production-curve",
    label: "Register Robinhood production curve",
    signer: owner,
    request: plan.requests["register-production-curve"],
    expectedNonce: plan.ownerNonces["register-production-curve"]
  });
  if (!(await registry.isRegistered(expectedAddress, curve.paramsHash, curve.pointsHash))) {
    throw new Error("Production curve registration mismatch");
  }
  return table;
}

async function multisigCall({
  key,
  label,
  multisig,
  signers,
  phase,
  transactionIndex,
  target,
  data
}) {
  const submitStep = `${key}-submit`;
  const existingCall = progress.multisigCalls[key];
  if (existingCall && !progress.steps[submitStep]) {
    throw new Error(`${label} has Multisig metadata without a submit checkpoint`);
  }
  if (phase === "approve" && !existingCall) {
    throw new Error(`${label} approval phase cannot submit a missing transaction`);
  }
  let submitter = signers[0];
  if (existingCall) {
    const submitterAddress = progress.multisigNonceLanes?.submitter?.address;
    if (!submitterAddress) throw new Error(`${label} is missing its frozen submitter nonce lane`);
    submitter = new ethers.VoidSigner(submitterAddress, ethers.provider);
  }
  const submitLane = await ensureMultisigNonceLane("submitter", submitter, {
    allowCreate: !existingCall
  });
  const submit = await executeStep({
    step: submitStep,
    label: `${label}: submit`,
    signer: submitter,
    request: {
      to: multisig.target,
      data: multisig.interface.encodeFunctionData("submit", [target, 0, data]),
      value: 0n
    },
    expectedNonce: submitLane.startNonce + transactionIndex,
    reserve: SIGNER_GAS_RESERVE
  });
  const submitReceipt = await ethers.provider.getTransactionReceipt(submit.txHash);
  const submitted = parseEvent(submitReceipt, multisig, "TransactionSubmitted");
  const transactionId = submitted.args.transactionId;
  if (
    transactionId !== BigInt(transactionIndex) ||
    ethers.getAddress(submitted.args.target) !== ethers.getAddress(target) ||
    submitted.args.value !== 0n ||
    submitted.args.data.toLowerCase() !== data.toLowerCase()
  ) {
    throw new Error(`${label} Multisig submission mismatch`);
  }
  progress.multisigCalls[key] = {
    transactionId: transactionId.toString(),
    target: ethers.getAddress(target),
    calldata: data,
    calldataHash: ethers.keccak256(data)
  };
  saveProgress();

  let transaction = await multisig.transactions(transactionId);
  const currentSigner = phase === "fork-complete" ? signers[0] : signers[0];
  const currentAddress = ethers.getAddress(await currentSigner.getAddress());
  const currentSignerApproved = await multisig.approvedBy(transactionId, currentAddress);
  let alternateSigner = null;
  for (const signer of signers.slice(1)) {
    const address = ethers.getAddress(await signer.getAddress());
    if (!(await multisig.approvedBy(transactionId, address))) {
      alternateSigner = signer;
      break;
    }
  }
  let action = multisigPhaseAction({
    submitted: true,
    executed: transaction.executed,
    currentSignerApproved,
    alternateSignerAvailable: Boolean(alternateSigner)
  });
  if (action === "complete") {
    return {
      completed: true,
      transactionId: transactionId.toString(),
      submitStep,
      approveStep: `${key}-approve`
    };
  }
  if (phase === "submit" || action === "awaiting-multisig") {
    return {
      completed: false,
      transactionId: transactionId.toString(),
      submitStep,
      approveStep: null
    };
  }
  if (phase === "approve" && action === "approve-alternate") {
    throw new Error(`${label} approval phase received an unexpected alternate signer`);
  }
  const approvingSigner = action === "approve-alternate" ? alternateSigner : currentSigner;
  const approveLane = await ensureMultisigNonceLane("approver", approvingSigner, {
    allowCreate: true
  });
  if (approveLane.address === submitLane.address) {
    throw new Error("Multisig submitter and approver must be different fixed signers");
  }
  await executeStep({
    step: `${key}-approve`,
    label: `${label}: approve and execute`,
    signer: approvingSigner,
    request: {
      to: multisig.target,
      data: multisig.interface.encodeFunctionData("approve", [transactionId]),
      value: 0n
    },
    expectedNonce: approveLane.startNonce + transactionIndex,
    reserve: SIGNER_GAS_RESERVE
  });
  transaction = await multisig.transactions(transactionId);
  if (
    !transaction.executed ||
    ethers.getAddress(transaction.target) !== ethers.getAddress(target) ||
    transaction.value !== 0n ||
    transaction.data.toLowerCase() !== data.toLowerCase()
  ) {
    throw new Error(`${label} Multisig execution mismatch`);
  }
  return {
    completed: true,
    transactionId: transactionId.toString(),
    submitStep,
    approveStep: `${key}-approve`
  };
}

async function ensureMultisigNonceLane(name, signer, { allowCreate }) {
  progress.multisigNonceLanes ||= {};
  const address = ethers.getAddress(await signer.getAddress());
  const existing = progress.multisigNonceLanes[name];
  if (existing) {
    if (existing.address !== address) {
      throw new Error(
        `Multisig ${name} is frozen to ${existing.address}, not ${address}`
      );
    }
    return existing;
  }
  if (!allowCreate) throw new Error(`Missing frozen Multisig ${name} nonce lane`);
  if (!MAINNET_CONFIG.roles.signers.includes(address)) {
    throw new Error(`Multisig ${name} is not a fixed signer`);
  }
  const [latestNonce, pendingNonce] = await Promise.all([
    ethers.provider.getTransactionCount(address, "latest"),
    ethers.provider.getTransactionCount(address, "pending")
  ]);
  if (latestNonce !== pendingNonce) {
    throw new Error(`Multisig ${name} has a pending nonce ${latestNonce}/${pendingNonce}`);
  }
  const lane = { address, startNonce: pendingNonce };
  progress.multisigNonceLanes[name] = lane;
  saveProgress();
  return lane;
}

function tierCalldata(platform, curveAddress, adapterAddress, curve) {
  const timing = MAINNET_CONFIG.tier.timing;
  const node = MAINNET_CONFIG.tier.node;
  return {
    scaleTier: platform.interface.encodeFunctionData("setScaleTier", [
      MAINNET_CONFIG.tier.key,
      curveAddress,
      adapterAddress,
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
    ]),
    economicPolicy: platform.interface.encodeFunctionData("setTierEconomicPolicy", [
      MAINNET_CONFIG.tier.key,
      MAINNET_CONFIG.tier.economicPolicy.buyFeeRate,
      MAINNET_CONFIG.tier.economicPolicy.sellFeeRate,
      MAINNET_CONFIG.tier.economicPolicy.profitTaxRate
    ]),
    distributionPolicy: platform.interface.encodeFunctionData("setTierDistributionPolicy", [
      MAINNET_CONFIG.tier.key,
      MAINNET_CONFIG.tier.distributionPolicy.floorBps,
      MAINNET_CONFIG.tier.distributionPolicy.nodeBps,
      MAINNET_CONFIG.tier.distributionPolicy.issuerBps,
      MAINNET_CONFIG.tier.distributionPolicy.platformBps
    ])
  };
}

async function configureTier(platform, multisig, signers, plan) {
  const allSubmitted = plan.multisigPlan.every(
    (call) => Boolean(progress.multisigCalls[call.key])
  );
  const phase = FORK_MODE ? "fork-complete" : allSubmitted ? "approve" : "submit";
  const labels = {
    "multisig-read-smoke": "PlatformMultisig 2/3 read-only smoke",
    "configure-scale-tier": "Configure Robinhood production scale Tier",
    "configure-economic-policy": "Configure Robinhood Tier economic policy",
    "configure-distribution-policy": "Configure Robinhood Tier distribution policy"
  };
  const results = [];
  for (const call of plan.multisigPlan) {
    results.push(await multisigCall({
      key: call.key,
      label: labels[call.key],
      multisig,
      signers,
      phase,
      transactionIndex: call.transactionId,
      target: call.target,
      data: call.data
    }));
  }
  return {
    completed: results.every((result) => result.completed),
    pendingTransactionIds: results
      .filter((result) => !result.completed)
      .map((result) => result.transactionId)
  };
}

async function buildAwaitingMultisigManifest({
  plan,
  dependencySnapshot,
  sourceBundleHash,
  pendingTransactionIds
}) {
  const runtimeCodeHashes = {};
  for (const [name, address] of Object.entries(plan.addresses)) {
    runtimeCodeHashes[name] = (await codeRecord(address)).runtimeCodeHash;
  }
  const manifest = buildManifestTemplate({
    sourceBundleHash,
    releaseToolingHash: progress.releaseToolingHash,
    configCommitment: progress.configCommitment,
    gitCommit: progress.gitCommit,
    startBlock: progress.startBlock,
    startNonce: progress.startNonce,
    contracts: plan.addresses,
    dependencySnapshot,
    deploymentPlan: progress.plan,
    mode: "broadcast",
    executionMode: FORK_MODE ? "hardhat-fork" : "mainnet"
  });
  manifest.status = "awaiting_multisig";
  manifest.protocolVersion = progress.protocolVersion;
  manifest.transactions = structuredClone(progress.steps);
  manifest.integrity.runtimeCodeHashes = runtimeCodeHashes;
  manifest.integrity.hookSalt = plan.hookSalt;
  manifest.integrity.hookAddress = plan.hookAddress;
  manifest.verification = {
    forkOnly: FORK_MODE,
    finalBlock: null,
    curveRegistered: true,
    tierVersion: 0,
    rolesVerified: true,
    dependenciesVerified: true,
    multisigReadSmokeExecuted: false,
    projectCreationPerformed: false,
    pendingMultisigTransactionIds: pendingTransactionIds
  };
  assertMainnetManifest(manifest, { allowIncomplete: true });
  return manifest;
}

async function verifyFinalState({ plan, curve, dependencySnapshot, sourceBundleHash }) {
  const { addresses } = plan;
  const platform = await ethers.getContractAt("SeedXPlatform", addresses.seedXPlatform);
  const multisig = await ethers.getContractAt("PlatformMultisig", addresses.platformMultisig);
  const registry = await ethers.getContractAt(
    "CurveTableRegistry",
    addresses.curveTableRegistry
  );
  const table = await ethers.getContractAt("ChunkedCurveTable", addresses.curveTable);
  const adapterAddress = ethers.getAddress(await platform.trustedGraduationAdapter());
  const adapter = await ethers.getContractAt("UniswapV4GraduationAdapter", adapterAddress);
  const hookAddress = ethers.getAddress(await adapter.hook());
  if (
    adapterAddress !== addresses.uniswapV4GraduationAdapter ||
    hookAddress !== addresses.seedXUniswapV4Hook ||
    (BigInt(hookAddress) & ALL_HOOK_MASK) !== HOOK_FLAGS
  ) {
    throw new Error("Platform adapter or Hook address mismatch");
  }
  if (
    ethers.getAddress(await platform.stableToken()) !== MAINNET_CONFIG.dependencies.usdG.address ||
    ethers.getAddress(await platform.platformPayout()) !== addresses.platformMultisig ||
    ethers.getAddress(await platform.platformAdmin()) !== addresses.platformMultisig ||
    ethers.getAddress(await platform.creationFeeAdmin()) !== addresses.platformMultisig ||
    ethers.getAddress(await platform.projectImplementation()) !==
      addresses.seedXProjectImplementation ||
    ethers.getAddress(await platform.curveRegistry()) !== addresses.curveTableRegistry ||
    (await platform.creationFee()) !== MAINNET_CONFIG.platform.creationFee ||
    (await platform.graduationVenue()) !== BigInt(MAINNET_CONFIG.platform.graduationVenue)
  ) {
    throw new Error("SeedXPlatform immutable or role binding mismatch");
  }
  const signers = (await multisig.getSigners()).map(ethers.getAddress);
  if (
    JSON.stringify(signers) !== JSON.stringify(MAINNET_CONFIG.roles.signers) ||
    (await multisig.threshold()) !== BigInt(MAINNET_CONFIG.roles.threshold) ||
    ethers.getAddress(await multisig.revenueRecipient()) !==
      MAINNET_CONFIG.roles.revenueRecipient
  ) {
    throw new Error("PlatformMultisig final configuration mismatch");
  }
  if (
    !(await registry.isRegistered(addresses.curveTable, curve.paramsHash, curve.pointsHash)) ||
    !(await table.finalized()) ||
    (await table.pointCount()) !== 513n ||
    (await table.paramsHash()) !== curve.paramsHash ||
    (await table.pointsHash()) !== curve.pointsHash
  ) {
    throw new Error("Production curve final state mismatch");
  }
  const tier = await platform.scaleTiers(MAINNET_CONFIG.tier.key);
  const economic = await platform.tierEconomicPolicy(MAINNET_CONFIG.tier.key);
  const distribution = await platform.tierDistributionPolicy(MAINNET_CONFIG.tier.key);
  const version = await platform.scaleTierVersion(MAINNET_CONFIG.tier.key);
  if (
    !tier.enabled ||
    ethers.getAddress(tier.curveTable) !== addresses.curveTable ||
    ethers.getAddress(tier.graduationAdapter) !== adapterAddress ||
    tier.fOpen !== curve.params.fOpen ||
    tier.minNodeCount !== BigInt(MAINNET_CONFIG.tier.node.minCount) ||
    tier.defaultNodeCount !== BigInt(MAINNET_CONFIG.tier.node.defaultCount) ||
    tier.maxNodeCount !== BigInt(MAINNET_CONFIG.tier.node.maxCount) ||
    tier.minNodePrice !== MAINNET_CONFIG.tier.node.minPrice ||
    tier.defaultNodePrice !== MAINNET_CONFIG.tier.node.defaultPrice ||
    tier.maxNodePrice !== MAINNET_CONFIG.tier.node.maxPrice ||
    tier.nodeSaleDuration !== BigInt(MAINNET_CONFIG.tier.timing.nodeSaleDuration) ||
    tier.nodeVestingCliffDuration !==
      BigInt(MAINNET_CONFIG.tier.timing.nodeVestingCliffDuration) ||
    tier.nodeVestingTotalDuration !==
      BigInt(MAINNET_CONFIG.tier.timing.nodeVestingTotalDuration) ||
    tier.governanceVotingPeriod !==
      BigInt(MAINNET_CONFIG.tier.timing.governanceVotingPeriod) ||
    tier.governanceTimelock !== BigInt(MAINNET_CONFIG.tier.timing.governanceTimelock) ||
    tier.graduationMinTradingDuration !==
      BigInt(MAINNET_CONFIG.tier.timing.graduationMinTradingDuration) ||
    tier.graduationNotice !== BigInt(MAINNET_CONFIG.tier.timing.graduationNotice) ||
    tier.graduationVolumeWindow !==
      BigInt(MAINNET_CONFIG.tier.timing.graduationVolumeWindow) ||
    tier.graduationTurnoverThresholdBps !==
      BigInt(MAINNET_CONFIG.tier.timing.graduationTurnoverThresholdBps) ||
    tier.curveParamsHash !== curve.paramsHash ||
    tier.curvePointsHash !== curve.pointsHash ||
    economic.buyFeeRate !== BigInt(MAINNET_CONFIG.tier.economicPolicy.buyFeeRate) ||
    economic.sellFeeRate !== BigInt(MAINNET_CONFIG.tier.economicPolicy.sellFeeRate) ||
    economic.profitTaxRate !== BigInt(MAINNET_CONFIG.tier.economicPolicy.profitTaxRate) ||
    distribution.floorBps !== BigInt(MAINNET_CONFIG.tier.distributionPolicy.floorBps) ||
    distribution.nodeBps !== BigInt(MAINNET_CONFIG.tier.distributionPolicy.nodeBps) ||
    distribution.issuerBps !== BigInt(MAINNET_CONFIG.tier.distributionPolicy.issuerBps) ||
    distribution.platformBps !== BigInt(MAINNET_CONFIG.tier.distributionPolicy.platformBps) ||
    version !== 3n
  ) {
    throw new Error("Robinhood production Tier final state mismatch");
  }

  const contracts = { ...addresses };
  const runtimeCodeHashes = {};
  for (const [name, address] of Object.entries(contracts)) {
    runtimeCodeHashes[name] = (await codeRecord(address)).runtimeCodeHash;
  }
  const manifest = buildManifestTemplate({
    sourceBundleHash,
    releaseToolingHash: progress.releaseToolingHash,
    configCommitment: progress.configCommitment,
    gitCommit: progress.gitCommit,
    startBlock: progress.startBlock,
    startNonce: progress.startNonce,
    contracts,
    dependencySnapshot,
    deploymentPlan: progress.plan,
    mode: "broadcast",
    executionMode: FORK_MODE ? "hardhat-fork" : "mainnet"
  });
  manifest.status = "completed";
  manifest.protocolVersion = progress.protocolVersion;
  manifest.deployedAt = new Date().toISOString();
  manifest.deploymentCompletedBlock = await ethers.provider.getBlockNumber();
  manifest.tier.version = Number(version);
  manifest.tier.enabled = tier.enabled;
  manifest.transactions = structuredClone(progress.steps);
  manifest.integrity.runtimeCodeHashes = runtimeCodeHashes;
  manifest.integrity.hookSalt = plan.hookSalt;
  manifest.integrity.hookAddress = hookAddress;
  manifest.verification = {
    forkOnly: FORK_MODE,
    finalBlock: manifest.deploymentCompletedBlock,
    curveRegistered: true,
    tierVersion: Number(version),
    rolesVerified: true,
    dependenciesVerified: true,
    multisigReadSmokeExecuted: true,
    projectCreationPerformed: false
  };
  assertMainnetManifest(manifest);
  return manifest;
}

async function runDeployment(network, mode, pairedCheckpoint) {
  if (mode === "mainnet-broadcast") assertReleaseGitState();
  if (ADMIN_ONLY) {
    if (mode !== "mainnet-broadcast") {
      throw new Error("ADMIN_ONLY is supported only for the mainnet approval process");
    }
    assertAdminOnlyCheckpoint(pairedCheckpoint.progress);
  }
  const actors = await resolveActors(mode);
  if (ethers.getAddress(await actors.owner.getAddress()) !== MAINNET_CONFIG.deployer) {
    throw new Error("Deployment signer address mismatch");
  }
  let dependencySnapshot;
  if (mode === "mainnet-broadcast") {
    const recoveryProviders = await providersForRecovery();
    if (recoveryProviders.length !== 2) {
      throw new Error("Mainnet broadcast requires primary and backup RPC preflight");
    }
    const agreed = await preflightMainnetRpcPair(
      recoveryProviders[0],
      recoveryProviders[1]
    );
    dependencySnapshot = agreed.dependencies;
  } else {
    dependencySnapshot = await preflightDependencies(ethers.provider);
  }
  const sourceBundleHash = computeSourceBundleHash(ROOT);
  const releaseToolingHash = computeReleaseToolingHash(ROOT);
  const releaseGitCommit = gitCommit();
  const startBlock = await ethers.provider.getBlockNumber();

  let startNonce;
  if (mode !== "dry-run" && fs.existsSync(PROGRESS_PATH)) {
    const restored = JSON.parse(fs.readFileSync(PROGRESS_PATH, "utf8"));
    startNonce = Number(restored.startNonce);
  } else {
    const [latestNonce, pendingNonce] = await Promise.all([
      ethers.provider.getTransactionCount(MAINNET_CONFIG.deployer, "latest"),
      ethers.provider.getTransactionCount(MAINNET_CONFIG.deployer, "pending")
    ]);
    if (mode !== "dry-run" && latestNonce !== pendingNonce) {
      throw new Error(`Deployer has a pending nonce ${latestNonce}/${pendingNonce}`);
    }
    startNonce = pendingNonce;
  }
  const plan = await buildDeploymentPlan(actors.owner, startNonce);

  if (mode === "dry-run") {
    if (path.resolve(PLAN_OUTPUT_PATH) === path.resolve(OUTPUT_PATH)) {
      throw new Error("Dry-run plan output must be separate from the final manifest");
    }
    await assertPlanAddressesAvailable(plan);
    const manifest = buildManifestTemplate({
      sourceBundleHash,
      releaseToolingHash,
      configCommitment: plan.configCommitment,
      gitCommit: releaseGitCommit,
      startBlock,
      startNonce,
      contracts: plan.addresses,
      dependencySnapshot,
      deploymentPlan: plan.publicPlan,
      mode,
      executionMode: "mainnet-dry-run"
    });
    writePublicJson(PLAN_OUTPUT_PATH, manifest, configuredRpcValues());
    console.log("DRY RUN ONLY: no transaction was signed or broadcast.");
    console.log(`Planned deployment manifest: ${PLAN_OUTPUT_PATH}`);
    return manifest;
  }

  if (!fs.existsSync(PROGRESS_PATH)) {
    await assertPlanAddressesAvailable(plan);
    const ownerBalance = await ethers.provider.getBalance(MAINNET_CONFIG.deployer);
    if (ownerBalance < MIN_OWNER_START_BALANCE) {
      throw new Error(
        `Deployer needs at least ${ethers.formatEther(MIN_OWNER_START_BALANCE)} ETH before starting; current balance is ${ethers.formatEther(ownerBalance)}`
      );
    }
    for (const signer of actors.adminSigners) {
      const address = ethers.getAddress(await signer.getAddress());
      const balance = await ethers.provider.getBalance(address);
      if (balance < MIN_ADMIN_SIGNER_BALANCE) {
        throw new Error(
          `Platform signer ${address} needs at least ${ethers.formatEther(MIN_ADMIN_SIGNER_BALANCE)} ETH; current balance is ${ethers.formatEther(balance)}`
        );
      }
    }
  }
  initializeProgress({
    sourceBundleHash,
    releaseToolingHash,
    releaseGitCommit,
    startBlock,
    startNonce,
    plan
  });
  if (progress.status === "completed") {
    if (fs.existsSync(OUTPUT_PATH)) {
      const completed = JSON.parse(fs.readFileSync(OUTPUT_PATH, "utf8"));
      assertCompletedResumeIdentity(completed, progress, plan);
    }
    console.log("Completed checkpoint found; revalidating every receipt and final on-chain state.");
  }

  const deploymentSteps = [
    ["deploy-curve-table-registry", "Deploy CurveTableRegistry", "curveTableRegistry"],
    ["deploy-seedx-project-rules", "Deploy SeedXProjectRules", "seedXProjectRules"],
    [
      "deploy-seedx-project-implementation",
      "Deploy linked SeedXProject implementation",
      "seedXProjectImplementation"
    ],
    ["deploy-platform-multisig", "Deploy PlatformMultisig", "platformMultisig"],
    [PLATFORM_STEP_KEY, "Deploy SeedXPlatform", "seedXPlatform"]
  ];
  for (const [step, label, addressKey] of deploymentSteps) {
    await executeStep({
      step,
      label,
      signer: actors.owner,
      request: plan.requests[step],
      expectedNonce: plan.ownerNonces[step],
      expectedCreatedAddress: plan.addresses[addressKey]
    });
  }

  const registry = await ethers.getContractAt(
    "CurveTableRegistry",
    plan.addresses.curveTableRegistry,
    actors.owner
  );
  const platform = await ethers.getContractAt(
    "SeedXPlatform",
    plan.addresses.seedXPlatform,
    actors.owner
  );
  const multisig = await ethers.getContractAt(
    "PlatformMultisig",
    plan.addresses.platformMultisig,
    actors.adminSigners[0]
  );
  const adapterAddress = ethers.getAddress(await platform.trustedGraduationAdapter());
  const adapter = await ethers.getContractAt("UniswapV4GraduationAdapter", adapterAddress);
  if (
    adapterAddress !== plan.addresses.uniswapV4GraduationAdapter ||
    ethers.getAddress(await adapter.hook()) !== plan.addresses.seedXUniswapV4Hook
  ) {
    throw new Error("SeedXPlatform internal CREATE/CREATE2 plan mismatch");
  }

  const curve = canonicalMainnetCurve();
  await deployProductionCurve(
    registry,
    actors.owner,
    curve,
    plan
  );
  const tierConfiguration = await configureTier(
    platform,
    multisig,
    actors.adminSigners,
    plan
  );
  if (!tierConfiguration.completed) {
    const awaiting = await buildAwaitingMultisigManifest({
      plan,
      dependencySnapshot,
      sourceBundleHash,
      pendingTransactionIds: tierConfiguration.pendingTransactionIds
    });
    writePublicJson(OUTPUT_PATH, awaiting, configuredRpcValues());
    progress.status = "awaiting_multisig";
    progress.pendingMultisigTransactionIds = tierConfiguration.pendingTransactionIds;
    saveProgress();
    console.log("AWAITING MULTISIG: no approval was sent by the submitting signer.");
    console.log(
      "Restart in a separate process with a different fixed PLATFORM_SIGNER_PRIVATE_KEY and SEEDX_ROBINHOOD_ADMIN_ONLY=1."
    );
    return awaiting;
  }

  const manifest = await verifyFinalState({
    plan,
    curve,
    dependencySnapshot,
    sourceBundleHash
  });
  writePublicJson(OUTPUT_PATH, manifest, configuredRpcValues());
  progress.status = "completed";
  progress.completedAt = new Date().toISOString();
  progress.output = {
    file: path.basename(OUTPUT_PATH),
    platform: plan.addresses.seedXPlatform,
    sourceBundleHash,
    protocolVersion: progress.protocolVersion
  };
  saveProgress();
  console.log(`Robinhood mainnet deployment manifest: ${OUTPUT_PATH}`);
  return manifest;
}

async function main() {
  if (Number(process.versions.node.split(".")[0]) !== 20) {
    throw new Error(`Use Node.js 20.x; current runtime is ${process.version}`);
  }
  const network = await ethers.provider.getNetwork();
  const mode = assertExecutionPolicy(network);
  assertReleasePaths({ mode });
  const releaseLock = mode === "mainnet-broadcast" ? acquireReleaseLock() : null;
  try {
    const pairedCheckpoint = assertCheckpointPairing();
    return await runDeployment(network, mode, pairedCheckpoint);
  } finally {
    releaseReleaseLock(releaseLock);
  }
}

module.exports = {
  DEFAULT_OUTPUT_PATH,
  DEFAULT_PLAN_OUTPUT_PATH,
  DEFAULT_PROGRESS_PATH,
  FORK_OUTPUT_PATH,
  FORK_PROGRESS_PATH,
  MAINNET_CONFIG,
  OUTPUT_PATH,
  PLAN_OUTPUT_PATH,
  PLATFORM_STEP_KEY,
  PROGRESS_PATH,
  RELEASE_LOCK_PATH,
  acquireReleaseLock,
  assertAdminOnlyCheckpoint,
  assertCheckpointPairing,
  assertExecutionPolicy,
  assertCompletedResumeIdentity,
  assertReleasePaths,
  assertRpcEndpointPolicy,
  assertRpcPreflightAgreement,
  assertReleaseGitState,
  assertPlanAddressesAvailable,
  buildAwaitingMultisigManifest,
  buildDeploymentPlan,
  buildFeePlan,
  broadcastMode,
  main,
  multisigPhaseAction,
  nitroGasEstimateComponents,
  preflightDependencies,
  preflightMainnetRpcPair,
  receiptRecord,
  requestIdentity,
  releaseReleaseLock,
  safeErrorMessage,
  tierCalldata,
  transactionFeeRecord,
  validateRecoveredTransaction,
  validateTransactionFeeCommitment
};

if (require.main === module) {
  main().catch((error) => {
    console.error(safeErrorMessage(error));
    process.exitCode = 1;
  });
}
