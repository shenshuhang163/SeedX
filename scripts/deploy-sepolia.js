const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const {
  standardProductionCurve,
  standardProductionParamsHash,
  STANDARD_CURVE_MODEL,
  STANDARD_SHOULDER_INTERVALS
} = require("./lib/curve");
const { mineHookSalt, HOOK_FLAGS, ALL_HOOK_MASK } = require("./lib/uniswap-v4-hook");

const { ethers } = hre;

const ROOT = path.join(__dirname, "..");
const ACCOUNT_PATH = path.join(ROOT, "deployments", "sepolia-test-accounts.json");
const LOCAL_FORK = process.env.SEEDX_LOCAL_FORK === "1";
const PROGRESS_PATH = path.join(
  ROOT,
  "deployments",
  LOCAL_FORK ? "sepolia-fork-progress.json" : "sepolia-progress.json"
);
const OUTPUT_PATH = path.join(
  ROOT,
  "deployments",
  LOCAL_FORK ? "sepolia-fork.json" : "sepolia.json"
);
const RPC = process.env.SEPOLIA_RPC || "https://ethereum-sepolia-rpc.publicnode.com";
const EXPLORER = "https://sepolia.etherscan.io";
const FAUCET = "https://cloud.google.com/application/web3/faucet/ethereum/sepolia";
const CHAIN_ID = 11155111n;
const TOKEN_WAD = 10n ** 18n;
const GRADUATION_VENUE_UNISWAP_V4 = 1;
const POOL_FEE = 3000;
const TICK_SPACING = 60;
const SCALE_TIER_NAME = "sepolia-uniswap-v4-production-v1";
const USER_NATIVE_TARGETS = Object.freeze({
  UserA: ethers.parseEther("0.002"),
  UserB: ethers.parseEther("0.005"),
  UserC: ethers.parseEther("0.005"),
  UserD: ethers.parseEther("0.002")
});
const DEPLOYMENT_GAS_UNITS = 60_000_000n;
const MIN_REMAINING_GAS_UNITS = 6_000_000n;
const OWNER_GAS_BUFFER = ethers.parseEther("0.001");
const FAUCET_TX_HASH = process.env.SEPOLIA_FAUCET_TX_HASH || null;
const PUBLIC_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const OFFICIAL_UNISWAP_V4 = Object.freeze({
  poolManager: "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543",
  positionManager: "0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  universalRouter: "0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b",
  stateView: "0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c",
  quoter: "0x61b3f2011a92d183c7dbadbda940a7555ccf9227",
  poolSwapTest: "0x9B6b46e2c869aa39918Db7f52f5557FE577B6eEe",
  poolModifyLiquidityTest: "0x0C478023803a644c94c4CE1C1e7b9A087e411B0A"
});
const PROGRESS_VERSION = 5;
const PLATFORM_STEP_KEY = "deploy-SeedXPlatform";
let progress;

function tokenUnits(value) {
  return ethers.parseUnits(value, 18);
}

function usd6(value) {
  return ethers.parseUnits(value, 6);
}

function nativeFundingTarget(account) {
  const target = USER_NATIVE_TARGETS[account.label];
  if (target === undefined) {
    throw new Error(`Missing native funding target for ${account.label}`);
  }
  return target;
}

function confirmedGasUsed() {
  return Object.values(progress?.steps || {}).reduce((total, step) => {
    if (step.status !== "confirmed" || step.gasUsed === undefined) return total;
    return total + BigInt(step.gasUsed);
  }, 0n);
}

function remainingGasUnitsBudget() {
  const remaining = DEPLOYMENT_GAS_UNITS - confirmedGasUsed();
  return remaining > MIN_REMAINING_GAS_UNITS ? remaining : MIN_REMAINING_GAS_UNITS;
}

function readAccounts() {
  const accounts = JSON.parse(fs.readFileSync(ACCOUNT_PATH, "utf8"));
  if (!accounts.owner || !Array.isArray(accounts.users) || accounts.users.length !== 4) {
    throw new Error(`Invalid Sepolia test account file: ${ACCOUNT_PATH}`);
  }
  return accounts;
}

function publicAccount(account) {
  return {
    label: account.label,
    address: ethers.getAddress(account.address)
  };
}

function stringifyJSON(value) {
  return JSON.stringify(
    value,
    (key, item) => (typeof item === "bigint" ? item.toString() : item),
    2
  );
}

function assertPublicDeploymentOutput(output, accounts = null) {
  const sensitiveKeys = new Set(["privatekey", "mnemonic", "secret"]);
  const serialized = stringifyJSON(output);
  const serializedOutput = JSON.parse(serialized);
  const visit = (value) => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (sensitiveKeys.has(key.toLowerCase())) {
        throw new Error(`Deployment output contains forbidden sensitive field: ${key}`);
      }
      visit(child);
    }
  };
  visit(serializedOutput);

  if (serializedOutput?.network?.rpc !== PUBLIC_RPC) {
    throw new Error("Deployment output must contain only the approved public Sepolia RPC");
  }
  if (RPC !== PUBLIC_RPC && serialized.includes(RPC)) {
    throw new Error("Deployment output contains the configured Sepolia RPC");
  }
  if (accounts) {
    for (const account of [accounts.owner, ...accounts.users]) {
      const privateKey = account.privateKey?.replace(/^0x/, "");
      if (privateKey && serialized.toLowerCase().includes(privateKey.toLowerCase())) {
        throw new Error("Deployment output contains test account private key material");
      }
    }
  }
}

function completedOutputIsPublic() {
  try {
    const output = JSON.parse(fs.readFileSync(OUTPUT_PATH, "utf8"));
    assertPublicDeploymentOutput(output);
    return true;
  } catch {
    return false;
  }
}

function saveProgress() {
  if (!progress) return;
  progress.updatedAt = new Date().toISOString();
  const serialized = stringifyJSON(progress);
  if (RPC !== PUBLIC_RPC && serialized.includes(RPC)) {
    throw new Error("Deployment progress contains the configured Sepolia RPC");
  }
  fs.mkdirSync(path.dirname(PROGRESS_PATH), { recursive: true });
  fs.writeFileSync(PROGRESS_PATH, `${serialized}\n`);
}

function initializeProgress(network, ownerAddress, sourceBundleHash) {
  const identity = {
    version: PROGRESS_VERSION,
    mode: LOCAL_FORK ? "sepolia-fork" : "sepolia",
    chainId: Number(network.chainId),
    forkOfChainId: LOCAL_FORK ? Number(CHAIN_ID) : null,
    owner: ethers.getAddress(ownerAddress),
    sourceBundleHash
  };

  let restored = null;
  if (!LOCAL_FORK && fs.existsSync(PROGRESS_PATH)) {
    restored = JSON.parse(fs.readFileSync(PROGRESS_PATH, "utf8"));
    for (const [field, expected] of Object.entries(identity)) {
      if (restored[field] !== expected) {
        throw new Error(
          `Sepolia checkpoint ${field} mismatch: expected ${expected}, got ${restored[field]}`
        );
      }
    }
  }

  progress = restored || {
    ...identity,
    status: "in_progress",
    startedAt: new Date().toISOString(),
    completedAt: null,
    steps: {},
    platformPlan: null,
    projectPlans: {}
  };
  progress.steps ||= {};
  progress.projectPlans ||= {};
  progress.contractFixes ||= {};

  if (progress.status === "completed") {
    if (!fs.existsSync(OUTPUT_PATH) || !completedOutputIsPublic()) {
      progress.status = "in_progress";
      progress.completedAt = null;
    } else {
      return true;
    }
  }

  progress.status = "in_progress";
  progress.completedAt = null;
  saveProgress();
  return false;
}

async function restoreStep(stepKey) {
  const step = progress?.steps?.[stepKey];
  if (!step?.txHash) return null;
  let receipt = await ethers.provider.getTransactionReceipt(step.txHash);
  if (!receipt) {
    const transaction = await ethers.provider.getTransaction(step.txHash);
    if (!transaction) {
      delete progress.steps[stepKey];
      saveProgress();
      return null;
    }
    receipt = await transaction.wait(1);
  }
  if (receipt.status !== 1) {
    throw new Error(`${stepKey} failed on chain: ${step.txHash}`);
  }
  const restored = {
    ...step,
    status: "confirmed",
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
  progress.steps[stepKey] = restored;
  saveProgress();
  return restored;
}

async function refreshProgressReceipts() {
  for (const stepKey of Object.keys(progress?.steps || {})) {
    await restoreStep(stepKey);
  }
}

async function waitFor(label, stepKey, transactionFactory) {
  if (!progress?.steps) throw new Error("Deployment progress is not initialized");
  if (!stepKey || typeof stepKey !== "string") {
    throw new Error(`${label} requires a stable checkpoint key`);
  }
  if (typeof transactionFactory !== "function") {
    throw new Error(`${label} requires a lazy transaction factory`);
  }
  const existing = await restoreStep(stepKey);
  if (existing) {
    console.log(`${label}: ${existing.txHash} (checkpoint)`);
    return existing;
  }
  const transaction = await transactionFactory();
  progress.steps[stepKey] = {
    label,
    status: "submitted",
    txHash: transaction.hash
  };
  saveProgress();
  const receipt = await transaction.wait(1);
  if (receipt.status !== 1) throw new Error(`${label} failed: ${receipt.hash}`);
  console.log(`${label}: ${receipt.hash}`);
  const record = {
    label,
    status: "confirmed",
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
  progress.steps[stepKey] = record;
  saveProgress();
  return record;
}

async function deployProductionCurve(registry, owner, paramsHash, curve) {
  const create = await waitFor(
    "Create Sepolia production curve",
    "create-sepolia-production-curve",
    () => registry.createProductionCurve(paramsHash, owner.address)
  );
  const createReceipt = await ethers.provider.getTransactionReceipt(create.txHash);
  const created = parseEvent(createReceipt, registry, "ProductionCurveCreated");
  const curveAddress = created.args.table;
  const table = await ethers.getContractAt("ChunkedCurveTable", curveAddress, owner);
  const appendTransactions = [];
  for (let start = 0; start < curve.supplies.length; start += 64) {
    const end = Math.min(start + 64, curve.supplies.length);
    appendTransactions.push(await waitFor(
      `Append Sepolia production curve points ${start}-${end - 1}`,
      `append-sepolia-production-curve-${start}-${end - 1}`,
      () => table.appendPoints(
        curve.supplies.slice(start, end),
        curve.prices.slice(start, end),
        { gasLimit: 4_500_000 }
      )
    ));
  }
  const finalize = await waitFor(
    "Finalize Sepolia production curve",
    "finalize-sepolia-production-curve",
    () => table.finalize()
  );
  const register = await waitFor(
    "Register Sepolia production curve",
    "register-sepolia-production-curve",
    () => registry.registerProductionCurve(curveAddress)
  );
  return { table, curveAddress, create, appendTransactions, finalize, register };
}

async function deployContract(name, signer, args = [], stepKey = `deploy-${name}`) {
  if (!progress?.steps) throw new Error("Deployment progress is not initialized");
  const Factory = await ethers.getContractFactory(name, signer);
  const existing = await restoreStep(stepKey);
  if (existing?.address) {
    if (await ethers.provider.getCode(existing.address) === "0x") {
      throw new Error(`${name} checkpoint has no runtime code: ${existing.address}`);
    }
    console.log(`${name}: ${existing.address} (${existing.txHash}, checkpoint)`);
    return {
      contract: Factory.attach(existing.address),
      address: existing.address,
      txHash: existing.txHash,
      blockNumber: existing.blockNumber,
      gasUsed: existing.gasUsed
    };
  }
  const contract = await Factory.deploy(...args);
  const address = await contract.getAddress();
  const transaction = contract.deploymentTransaction();
  progress.steps[stepKey] = {
    label: `Deploy ${name}`,
    status: "submitted",
    address,
    txHash: transaction.hash
  };
  saveProgress();
  const receipt = await transaction.wait(1);
  if (receipt.status !== 1) throw new Error(`${name} deployment failed: ${receipt.hash}`);
  console.log(`${name}: ${address} (${receipt.hash})`);
  const record = {
    label: `Deploy ${name}`,
    status: "confirmed",
    address,
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
  progress.steps[stepKey] = record;
  saveProgress();
  return {
    contract,
    address,
    txHash: record.txHash,
    blockNumber: record.blockNumber,
    gasUsed: record.gasUsed
  };
}

async function deployLinkedContract(
  name,
  signer,
  libraries,
  args = [],
  stepKey = `deploy-${name}`
) {
  if (!progress?.steps) throw new Error("Deployment progress is not initialized");
  const Factory = await ethers.getContractFactory(name, { signer, libraries });
  const existing = await restoreStep(stepKey);
  if (existing?.address) {
    if (await ethers.provider.getCode(existing.address) === "0x") {
      throw new Error(`${name} checkpoint has no runtime code: ${existing.address}`);
    }
    console.log(`${name}: ${existing.address} (${existing.txHash}, checkpoint)`);
    return {
      contract: Factory.attach(existing.address),
      address: existing.address,
      txHash: existing.txHash,
      blockNumber: existing.blockNumber,
      gasUsed: existing.gasUsed
    };
  }
  const contract = await Factory.deploy(...args);
  const address = await contract.getAddress();
  const transaction = contract.deploymentTransaction();
  progress.steps[stepKey] = {
    label: `Deploy ${name}`,
    status: "submitted",
    address,
    txHash: transaction.hash
  };
  saveProgress();
  const receipt = await transaction.wait(1);
  if (receipt.status !== 1) throw new Error(`${name} deployment failed: ${receipt.hash}`);
  console.log(`${name}: ${address} (${receipt.hash})`);
  const record = {
    label: `Deploy ${name}`,
    status: "confirmed",
    address,
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
  progress.steps[stepKey] = record;
  saveProgress();
  return {
    contract,
    address,
    txHash: record.txHash,
    blockNumber: record.blockNumber,
    gasUsed: record.gasUsed
  };
}

async function buildPlatformPlan(owner, platformNonce) {
  const predictedPlatformAddress = ethers.getCreateAddress({
    from: owner.address,
    nonce: platformNonce
  });
  const predictedAdapterAddress = ethers.getCreateAddress({
    from: predictedPlatformAddress,
    nonce: 1
  });
  const Hook = await ethers.getContractFactory("SeedXUniswapV4Hook", owner);
  const hookDeployment = await Hook.getDeployTransaction(
    OFFICIAL_UNISWAP_V4.poolManager,
    OFFICIAL_UNISWAP_V4.positionManager,
    predictedAdapterAddress
  );
  const minedHook = mineHookSalt(predictedAdapterAddress, hookDeployment.data);
  return {
    owner: owner.address,
    platformNonce,
    predictedPlatformAddress,
    predictedAdapterAddress,
    hookSalt: minedHook.salt,
    hookAddress: minedHook.hookAddress
  };
}

async function restorePlatformPlan(owner, dependencies) {
  const checkpoint = progress.steps[PLATFORM_STEP_KEY];
  let platformNonce;

  if (progress.platformPlan) {
    if (ethers.getAddress(progress.platformPlan.owner) !== owner.address) {
      throw new Error("Platform prediction owner does not match the deployment owner");
    }
    platformNonce = Number(progress.platformPlan.platformNonce);
  } else if (checkpoint?.txHash) {
    const transaction = await owner.provider.getTransaction(checkpoint.txHash);
    if (!transaction) {
      throw new Error(`Cannot recover Platform prediction transaction: ${checkpoint.txHash}`);
    }
    platformNonce = transaction.nonce;
  } else {
    platformNonce = await owner.provider.getTransactionCount(owner.address, "pending");
  }

  const calculated = await buildPlatformPlan(owner, platformNonce);
  const expectedDependencies = {
    stableToken: dependencies.stableToken,
    platformMultisig: dependencies.platformMultisig,
    projectImplementation: dependencies.projectImplementation,
    curveTableRegistry: dependencies.curveTableRegistry,
    positionManager: OFFICIAL_UNISWAP_V4.positionManager,
    poolManager: OFFICIAL_UNISWAP_V4.poolManager,
    permit2: OFFICIAL_UNISWAP_V4.permit2
  };

  if (progress.platformPlan) {
    for (const field of [
      "predictedPlatformAddress",
      "predictedAdapterAddress",
      "hookSalt",
      "hookAddress"
    ]) {
      if (progress.platformPlan[field] !== calculated[field]) {
        throw new Error(`Platform prediction checkpoint ${field} mismatch`);
      }
    }
    for (const [field, expected] of Object.entries(expectedDependencies)) {
      if (progress.platformPlan.dependencies?.[field] !== expected) {
        throw new Error(`Platform prediction dependency ${field} mismatch`);
      }
    }
  }

  if (checkpoint?.address && checkpoint.address !== calculated.predictedPlatformAddress) {
    throw new Error(
      `Platform checkpoint address mismatch: ${checkpoint.address} != ${calculated.predictedPlatformAddress}`
    );
  }
  if (checkpoint?.txHash) {
    const transaction = await owner.provider.getTransaction(checkpoint.txHash);
    if (transaction && transaction.nonce !== platformNonce) {
      throw new Error(`Platform checkpoint nonce mismatch: ${transaction.nonce} != ${platformNonce}`);
    }
  } else {
    const pendingNonce = await owner.provider.getTransactionCount(owner.address, "pending");
    if (pendingNonce !== platformNonce) {
      throw new Error(
        `Owner nonce advanced after Platform prediction: ${platformNonce} -> ${pendingNonce}`
      );
    }
  }

  progress.platformPlan = {
    ...calculated,
    dependencies: expectedDependencies
  };
  saveProgress();
  return calculated;
}

function deploymentRecord(deployment) {
  return {
    address: deployment.address,
    txHash: deployment.txHash,
    blockNumber: deployment.blockNumber,
    gasUsed: deployment.gasUsed
  };
}

async function advanceOrWaitUntil(timestamp) {
  while (true) {
    const latest = await ethers.provider.getBlock("latest");
    if (latest.timestamp >= timestamp) return latest.timestamp;
    if (LOCAL_FORK) {
      await hre.network.provider.send("evm_setNextBlockTimestamp", [timestamp]);
      await hre.network.provider.send("evm_mine");
      continue;
    }
    const remaining = timestamp - latest.timestamp;
    console.log(`Waiting ${remaining}s for accelerated node cliff`);
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(remaining, 10) * 1000)
    );
  }
}

function parseEvent(receipt, contract, eventName) {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== contract.target.toLowerCase()) continue;
    try {
      const event = contract.interface.parseLog(log);
      if (event?.name === eventName) return event;
    } catch {
      // Ignore unrelated logs.
    }
  }
  throw new Error(`${eventName} event missing from ${receipt.hash}`);
}

async function ensureWallet(account, provider) {
  const privateKey = account.privateKey.startsWith("0x")
    ? account.privateKey
    : `0x${account.privateKey}`;
  const wallet = new ethers.Wallet(privateKey, provider);
  if (ethers.getAddress(wallet.address) !== account.address) {
    throw new Error(`${account.label} private key does not match ${account.address}`);
  }
  return wallet;
}

async function prepareLocalFork(accounts) {
  if (!LOCAL_FORK) return;
  await hre.network.provider.send("hardhat_setBalance", [
    accounts.owner.address,
    ethers.toBeHex(ethers.parseEther("10"))
  ]);
  for (const account of accounts.users) {
    await hre.network.provider.send("hardhat_setBalance", [account.address, "0x0"]);
  }
}

async function assertOfficialUniswap(provider) {
  for (const [label, address] of Object.entries(OFFICIAL_UNISWAP_V4)) {
    if (await provider.getCode(address) === "0x") {
      throw new Error(`Official Uniswap v4 ${label} has no code: ${address}`);
    }
  }
  const positionManager = new ethers.Contract(
    OFFICIAL_UNISWAP_V4.positionManager,
    ["function poolManager() view returns (address)"],
    provider
  );
  const linkedPoolManager = await positionManager.poolManager();
  if (linkedPoolManager !== OFFICIAL_UNISWAP_V4.poolManager) {
    throw new Error(`PositionManager PoolManager mismatch: ${linkedPoolManager}`);
  }
}

async function fundUsers(owner, userAccounts) {
  const receipts = [];
  for (const account of userAccounts) {
    const stepKey = `fund-native-${account.address.toLowerCase()}`;
    const target = nativeFundingTarget(account);
    const checkpoint = await restoreStep(stepKey);
    if (checkpoint) {
      receipts.push({
        label: account.label,
        address: account.address,
        targetWei: target.toString(),
        ...checkpoint
      });
      continue;
    }
    const balance = await owner.provider.getBalance(account.address);
    if (balance >= target) {
      receipts.push({
        label: account.label,
        address: account.address,
        targetWei: target.toString(),
        skipped: true,
        balance: balance.toString()
      });
      continue;
    }
    const amount = target - balance;
    receipts.push({
      label: account.label,
      address: account.address,
      targetWei: target.toString(),
      amount: amount.toString(),
      ...(await waitFor(
        `Fund ${account.label} with testnet ETH`,
        stepKey,
        () => owner.sendTransaction({ to: account.address, value: amount })
      ))
    });
  }
  return receipts;
}

async function recoverProjectPlan(platform, transactionHash) {
  const transaction = await platform.runner.provider.getTransaction(transactionHash);
  if (!transaction) {
    throw new Error(`Cannot recover createProject parameters from ${transactionHash}`);
  }
  const decoded = platform.interface.parseTransaction({
    data: transaction.data,
    value: transaction.value
  });
  if (!decoded || decoded.name !== "createProject") {
    throw new Error(`Checkpoint transaction is not createProject: ${transactionHash}`);
  }
  const value = decoded.args[0];
  return {
    tokenName: value.tokenName,
    tokenSymbol: value.tokenSymbol,
    scaleTier: value.scaleTier,
    nodeCount: Number(value.nodeCount),
    nodePrice: value.nodePrice,
    maxNodesPerAddress: Number(value.maxNodesPerAddress),
    altToken: value.altToken,
    altTokenPerNode: value.altTokenPerNode,
    buyFeeRate: Number(value.buyFeeRate),
    sellFeeRate: Number(value.sellFeeRate),
    profitTaxRate: Number(value.profitTaxRate),
    minSingleBuy: value.minSingleBuy,
    feeFloorBps: Number(value.feeFloorBps),
    feeNodeBps: Number(value.feeNodeBps),
    feeIssuerBps: Number(value.feeIssuerBps),
    feePlatformBps: Number(value.feePlatformBps),
    taxFloorBps: Number(value.taxFloorBps),
    taxNodeBps: Number(value.taxNodeBps),
    taxIssuerBps: Number(value.taxIssuerBps),
    taxPlatformBps: Number(value.taxPlatformBps),
    maxCreationFee: value.maxCreationFee,
    expectedTierVersion: Number(value.expectedTierVersion),
    deadline: Number(value.deadline)
  };
}

async function createProject(platform, owner, stable, symbol, name, scaleTier, creationFee) {
  const latest = await owner.provider.getBlock("latest");
  const planKey = `create-project-${symbol.toLowerCase()}`;
  const createCheckpoint = progress.steps[planKey];
  let params = progress.projectPlans[planKey];

  if (!params && createCheckpoint?.txHash) {
    params = await recoverProjectPlan(platform, createCheckpoint.txHash);
  }

  const matchesRequest =
    params?.tokenName === name &&
    params?.tokenSymbol === symbol &&
    params?.scaleTier === scaleTier &&
    BigInt(params?.maxCreationFee ?? 0) === creationFee;
  if (createCheckpoint?.txHash && !matchesRequest) {
    throw new Error(`${symbol} createProject checkpoint parameters do not match this deployment`);
  }

  if (!matchesRequest || (!createCheckpoint?.txHash && Number(params.deadline) <= latest.timestamp)) {
    params = {
      tokenName: name,
      tokenSymbol: symbol,
      scaleTier,
      nodeCount: 0,
      nodePrice: 0,
      maxNodesPerAddress: 150,
      altToken: ethers.ZeroAddress,
      altTokenPerNode: 0,
      buyFeeRate: 20_000,
      sellFeeRate: 20_000,
      profitTaxRate: 100_000,
      minSingleBuy: usd6("1"),
      feeFloorBps: 7_000,
      feeNodeBps: 1_500,
      feeIssuerBps: 750,
      feePlatformBps: 750,
      taxFloorBps: 7_000,
      taxNodeBps: 1_500,
      taxIssuerBps: 750,
      taxPlatformBps: 750,
      maxCreationFee: creationFee,
      expectedTierVersion: Number(await platform.scaleTierVersion(scaleTier)),
      deadline: latest.timestamp + 30 * 60
    };
  }
  progress.projectPlans[planKey] = JSON.parse(stringifyJSON(params));
  params = progress.projectPlans[planKey];
  saveProgress();

  const approval = await waitFor(
    `Approve creation fee for ${symbol}`,
    `approve-creation-fee-${symbol.toLowerCase()}`,
    () => stable.connect(owner).approve(platform.target, creationFee)
  );
  const creation = await waitFor(
    `Create ${symbol}`,
    planKey,
    () => platform.connect(owner).createProject(params)
  );
  const symbolKey = ethers.keccak256(ethers.toUtf8Bytes(symbol));
  const address = await platform.projectBySymbol(symbolKey);
  if (address === ethers.ZeroAddress) throw new Error(`${symbol} project address missing`);
  return { address, params, approval, creation };
}

async function main() {
  if (process.versions.node.split(".")[0] !== "20") {
    throw new Error(`Use Node.js 20.x; current runtime is ${process.version}`);
  }

  const provider = ethers.provider;
  const network = await provider.getNetwork();
  const expectedChainId = LOCAL_FORK ? 31337n : CHAIN_ID;
  if (network.chainId !== expectedChainId) {
    throw new Error(`Unexpected chain id ${network.chainId}; expected ${expectedChainId}`);
  }

  const accounts = readAccounts();
  await prepareLocalFork(accounts);
  const owner = await ensureWallet(accounts.owner, provider);
  const sourceBundleHash = computeSourceBundleHash(ROOT);
  if (initializeProgress(network, owner.address, sourceBundleHash)) {
    console.log(`Deployment already completed: ${OUTPUT_PATH}`);
    return;
  }
  const users = [];
  for (const account of accounts.users) users.push(await ensureWallet(account, provider));
  await assertOfficialUniswap(provider);
  await refreshProgressReceipts();

  const ownerBalanceBefore = await provider.getBalance(owner.address);
  let userFundingRequired = 0n;
  for (const account of accounts.users) {
    const balance = await provider.getBalance(account.address);
    const target = nativeFundingTarget(account);
    if (balance < target) {
      userFundingRequired += target - balance;
    }
  }
  const feeData = await provider.getFeeData();
  const deploymentGasPrice =
    feeData.gasPrice || feeData.maxFeePerGas || ethers.parseUnits("2", "gwei");
  const completedGasUnits = confirmedGasUsed();
  const remainingGasUnits = remainingGasUnitsBudget();
  const requiredOwnerBalance =
    userFundingRequired +
    remainingGasUnits * deploymentGasPrice +
    OWNER_GAS_BUFFER;
  if (ownerBalanceBefore < requiredOwnerBalance) {
    throw new Error(
      `Owner needs at least ${ethers.formatEther(requiredOwnerBalance)} testnet ETH at the current fee cap; current balance is ${ethers.formatEther(ownerBalanceBefore)}`
    );
  }

  console.log(`${LOCAL_FORK ? "Sepolia fork" : "Sepolia"} chainId: ${network.chainId}`);
  console.log(`Owner: ${owner.address}`);
  console.log(`Owner balance: ${ethers.formatEther(ownerBalanceBefore)} ETH`);

  const nativeFunding = await fundUsers(owner, accounts.users);

  const stable = await deployContract("MockSixDecimalToken", owner);
  const registry = await deployContract("CurveTableRegistry", owner);
  const projectRules = await deployContract("SeedXProjectRules", owner);
  const projectImplementation = await deployLinkedContract(
    "SeedXProject",
    owner,
    { SeedXProjectRules: projectRules.address }
  );
  const multisig = await deployContract(
    "PlatformMultisig",
    owner,
    [[owner.address, users[0].address, users[1].address], 2]
  );

  const platformPlan = await restorePlatformPlan(owner, {
    stableToken: stable.address,
    platformMultisig: multisig.address,
    projectImplementation: projectImplementation.address,
    curveTableRegistry: registry.address
  });

  const creationFee = usd6("100");
  const platform = await deployContract(
    "SeedXPlatform",
    owner,
    [
      stable.address,
      multisig.address,
      owner.address,
      multisig.address,
      projectImplementation.address,
      creationFee,
      registry.address,
      OFFICIAL_UNISWAP_V4.positionManager,
      OFFICIAL_UNISWAP_V4.poolManager,
      OFFICIAL_UNISWAP_V4.permit2,
      POOL_FEE,
      TICK_SPACING,
      GRADUATION_VENUE_UNISWAP_V4,
      platformPlan.hookSalt
    ],
    PLATFORM_STEP_KEY
  );
  if (platform.address !== platformPlan.predictedPlatformAddress) {
    throw new Error(
      `Platform prediction mismatch: ${platformPlan.predictedPlatformAddress} != ${platform.address}`
    );
  }

  const platformContract = await ethers.getContractAt("SeedXPlatform", platform.address, owner);
  const adapterAddress = await platformContract.trustedGraduationAdapter();
  const adapter = await ethers.getContractAt("UniswapV4GraduationAdapter", adapterAddress, owner);
  const hookAddress = await adapter.hook();
  if (
    adapterAddress !== platformPlan.predictedAdapterAddress ||
    hookAddress !== platformPlan.hookAddress
  ) {
    throw new Error("Adapter or Hook CREATE/CREATE2 prediction mismatch");
  }
  if ((BigInt(hookAddress) & ALL_HOOK_MASK) !== HOOK_FLAGS) {
    throw new Error(`Invalid Hook flags for ${hookAddress}`);
  }

  const productionCurve = standardProductionCurve(TOKEN_WAD, 10n ** 6n);
  const curveParamsHash = standardProductionParamsHash(ethers, productionCurve.params);
  const curveDeployment = await deployProductionCurve(
    registry.contract,
    owner,
    curveParamsHash,
    productionCurve
  );
  const curveAddress = curveDeployment.curveAddress;
  const curve = curveDeployment.table;
  const curvePointsHash = await curve.pointsHash();
  const expectedCurvePointsHash = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256[]", "uint256[]"],
      [productionCurve.supplies, productionCurve.prices]
    )
  );
  if (
    curvePointsHash !== expectedCurvePointsHash ||
    !(await curve.finalized()) ||
    !(await curve.productionTable()) ||
    (await curve.pointCount()) !== 513n ||
    (await curve.rawPriceAtSupply(tokenUnits("30000000"))) !== usd6("0.001") ||
    (await curve.rawPriceAtSupply(tokenUnits("60000000"))) !== usd6("0.002") ||
    (await curve.rawPriceAtSupply(tokenUnits("300000000"))) !== usd6("0.01") ||
    (await curve.rawPriceAtSupply(tokenUnits("600000000"))) !== usd6("0.02")
  ) {
    throw new Error("Sepolia production curve commitment or anchors mismatch");
  }
  const scaleTier = ethers.id(SCALE_TIER_NAME);
  const timeConfig = {
    nodeSaleDuration: 7 * 24 * 60 * 60,
    nodeVestingCliffDuration: 120,
    nodeVestingTotalDuration: 1_200,
    governanceVotingPeriod: 60,
    governanceTimelock: 60,
    graduationMinTradingDuration: 1,
    graduationNotice: 1,
    graduationVolumeWindow: 30
  };
  const configureTier = await waitFor(
    "Configure Sepolia production scale tier",
    "configure-sepolia-production-scale-tier",
    () =>
      platformContract.setScaleTier(
        scaleTier,
        curveAddress,
        adapterAddress,
        usd6("0.001"),
        100,
        150,
        200,
        usd6("150"),
        usd6("200"),
        usd6("300"),
        timeConfig.nodeSaleDuration,
        timeConfig.nodeVestingCliffDuration,
        timeConfig.nodeVestingTotalDuration,
        timeConfig.governanceVotingPeriod,
        timeConfig.governanceTimelock,
        timeConfig.graduationMinTradingDuration,
        timeConfig.graduationNotice,
        timeConfig.graduationVolumeWindow,
        curveParamsHash,
        curvePointsHash,
        true
      )
  );

  const mintReceipts = [];
  for (const account of [accounts.owner, ...accounts.users]) {
    mintReceipts.push({
      label: account.label,
      address: account.address,
      ...(await waitFor(
        `Mint USDGTest to ${account.label}`,
        `mint-usdgtest-${account.address.toLowerCase()}`,
        () => stable.contract.mint(account.address, usd6("1000000"))
      ))
    });
  }

  const nodeSaleProject = await createProject(
    platformContract,
    owner,
    stable.contract,
    "SXSN",
    "SeedX Sepolia Node",
    scaleTier,
    creationFee
  );
  const tradingProject = await createProject(
    platformContract,
    owner,
    stable.contract,
    "SXSG",
    "SeedX Sepolia Graduate",
    scaleTier,
    creationFee
  );
  const trading = await ethers.getContractAt("SeedXProject", tradingProject.address, owner);
  const nodeSubscriber = users[0];
  const approveNodes = await waitFor(
    "Approve USDGTest node subscription",
    "approve-usdgtest-node-subscription",
    () => stable.contract.connect(nodeSubscriber).approve(tradingProject.address, usd6("30000"))
  );
  const subscribeNodesInitial = await waitFor(
    "Subscribe first 100 nodes",
    "subscribe-first-100-nodes",
    () => trading.connect(nodeSubscriber).subscribeNode(100)
  );
  const subscribeNodes = await waitFor(
    "Subscribe final 50 nodes and start trading",
    "subscribe-final-50-nodes",
    () => trading.connect(nodeSubscriber).subscribeNode(50)
  );
  const nodePositionAtSubscription = await trading.nodes(nodeSubscriber.address, {
    blockTag: subscribeNodes.blockNumber
  });
  const claimableAtSubscription = await trading.claimableUnlocked(
    nodeSubscriber.address,
    { blockTag: subscribeNodes.blockNumber }
  );
  const presaleLockStartAtSubscription = await trading.presaleLockStart({
    blockTag: subscribeNodes.blockNumber
  });
  const subscriptionBlock = await provider.getBlock(subscribeNodes.blockNumber);
  const frozenVesting = await trading.vestingConfig();
  if (
    claimableAtSubscription !== 0n ||
    nodePositionAtSubscription.totalLocked === 0n ||
    nodePositionAtSubscription.isPresaleNode !== true ||
    subscriptionBlock.timestamp !== Number(presaleLockStartAtSubscription) ||
    subscriptionBlock.timestamp >=
      Number(presaleLockStartAtSubscription) +
        timeConfig.nodeVestingCliffDuration
  ) {
    throw new Error("UserA node vesting is not zero at the subscription block");
  }
  if (
    frozenVesting.nodeVestingCliffDuration !==
      BigInt(timeConfig.nodeVestingCliffDuration) ||
    frozenVesting.nodeVestingTotalDuration !==
      BigInt(timeConfig.nodeVestingTotalDuration)
  ) {
    throw new Error("SXSG frozen vesting config mismatch");
  }
  progress.contractFixes.config = {
    maxNodesPerAddress: (await trading.maxNodesPerAddress()).toString(),
    nodeVestingCliffDuration:
      frozenVesting.nodeVestingCliffDuration.toString(),
    nodeVestingTotalDuration:
      frozenVesting.nodeVestingTotalDuration.toString()
  };
  progress.contractFixes.vesting ||= {};
  progress.contractFixes.vesting.beforeCliff ||= {
    nodeSubscriber: nodeSubscriber.address,
    blockNumber: subscribeNodes.blockNumber,
    blockTimestamp: subscriptionBlock.timestamp,
    lockStart: presaleLockStartAtSubscription.toString(),
    totalLocked: nodePositionAtSubscription.totalLocked.toString(),
    claimableUnlocked: claimableAtSubscription.toString(),
    cliffDuration: timeConfig.nodeVestingCliffDuration,
    totalDuration: timeConfig.nodeVestingTotalDuration
  };
  saveProgress();

  let partialVestingPlan =
    progress.contractFixes.vesting.beforePartialClaim;
  if (!partialVestingPlan) {
    const cliffEnds =
      Number(presaleLockStartAtSubscription) +
      timeConfig.nodeVestingCliffDuration;
    const partialClaimTarget =
      cliffEnds +
      Math.floor(
        (timeConfig.nodeVestingTotalDuration -
          timeConfig.nodeVestingCliffDuration) /
          10
      );
    const vestingEnds =
      Number(presaleLockStartAtSubscription) +
      timeConfig.nodeVestingTotalDuration;
    const latest = await provider.getBlock("latest");
    if (latest.timestamp >= vestingEnds) {
      throw new Error(
        "Accelerated node vesting is already complete; use a fresh deployment"
      );
    }
    await advanceOrWaitUntil(partialClaimTarget);
    const positionBeforeClaim = await trading.nodes(nodeSubscriber.address);
    const claimableBeforeClaim = await trading.claimableUnlocked(
      nodeSubscriber.address
    );
    if (
      claimableBeforeClaim === 0n ||
      claimableBeforeClaim >=
        positionBeforeClaim.totalLocked - positionBeforeClaim.claimed
    ) {
      throw new Error("UserA does not have a partial vesting amount after cliff");
    }
    partialVestingPlan = {
      lockStart: presaleLockStartAtSubscription.toString(),
      totalLocked: positionBeforeClaim.totalLocked.toString(),
      claimedBefore: positionBeforeClaim.claimed.toString(),
      observedClaimable: claimableBeforeClaim.toString(),
      tokenBalanceBefore: (
        await trading.balanceOf(nodeSubscriber.address)
      ).toString(),
      supplyNodeBefore: (await trading.supplyNode()).toString()
    };
    progress.contractFixes.vesting.beforePartialClaim = partialVestingPlan;
    saveProgress();
  }
  if (!progress.steps["claim-partial-usera-node-vesting"]?.txHash) {
    const latest = await provider.getBlock("latest");
    if (
      latest.timestamp >=
      Number(partialVestingPlan.lockStart) +
        timeConfig.nodeVestingTotalDuration
    ) {
      throw new Error(
        "Accelerated node vesting completed before partial claim; use a fresh deployment"
      );
    }
  }
  const partialUnlock = await waitFor(
    "Claim partial UserA node vesting",
    "claim-partial-usera-node-vesting",
    () => trading.connect(nodeSubscriber).claimUnlocked()
  );
  const partialUnlockReceipt = await provider.getTransactionReceipt(
    partialUnlock.txHash
  );
  const partialUnlockBlock = await provider.getBlock(partialUnlock.blockNumber);
  const unlocked = parseEvent(
    partialUnlockReceipt,
    trading,
    "UnlockedClaimed"
  );
  const elapsed =
    BigInt(partialUnlockBlock.timestamp) - BigInt(partialVestingPlan.lockStart);
  const expectedVested =
    BigInt(partialVestingPlan.totalLocked) *
    (elapsed - BigInt(timeConfig.nodeVestingCliffDuration)) /
    BigInt(
      timeConfig.nodeVestingTotalDuration -
        timeConfig.nodeVestingCliffDuration
    );
  const expectedPartialClaim =
    expectedVested - BigInt(partialVestingPlan.claimedBefore);
  const positionAfterPartialClaim = await trading.nodes(nodeSubscriber.address, {
    blockTag: partialUnlock.blockNumber
  });
  const tokenBalanceAfterPartialClaim = await trading.balanceOf(
    nodeSubscriber.address,
    { blockTag: partialUnlock.blockNumber }
  );
  const supplyNodeAfterPartialClaim = await trading.supplyNode({
    blockTag: partialUnlock.blockNumber
  });
  if (
    expectedPartialClaim <= 0n ||
    expectedVested >= BigInt(partialVestingPlan.totalLocked) ||
    unlocked.args.tokenAmount !== expectedPartialClaim ||
    positionAfterPartialClaim.claimed -
        BigInt(partialVestingPlan.claimedBefore) !==
      expectedPartialClaim ||
    tokenBalanceAfterPartialClaim -
        BigInt(partialVestingPlan.tokenBalanceBefore) !==
      expectedPartialClaim ||
    BigInt(partialVestingPlan.supplyNodeBefore) -
        supplyNodeAfterPartialClaim !==
      expectedPartialClaim
  ) {
    throw new Error("Partial UserA node vesting verification failed");
  }
  progress.contractFixes.vesting.partialClaim = {
    txHash: partialUnlock.txHash,
    blockNumber: partialUnlock.blockNumber,
    blockTimestamp: partialUnlockBlock.timestamp,
    claimedAmount: expectedPartialClaim.toString(),
    claimedAfter: positionAfterPartialClaim.claimed.toString(),
    totalLocked: positionAfterPartialClaim.totalLocked.toString(),
    tokenBalanceAfter: tokenBalanceAfterPartialClaim.toString(),
    supplyNodeAfter: supplyNodeAfterPartialClaim.toString()
  };
  saveProgress();

  const userB = users[1];
  const approveTrade = await waitFor(
    "UserB approve USDGTest trading",
    "userb-approve-usdgtest-trading",
    () => stable.contract.connect(userB).approve(tradingProject.address, usd6("10"))
  );
  const buy = await waitFor(
    "UserB buy SXSG for post-graduation swap",
    "userb-buy-sxsg-pre-graduation",
    () => trading.connect(userB).buy(usd6("10"), 0)
  );
  if ((await stable.contract.allowance(userB.address, tradingProject.address)) !== 0n) {
    throw new Error("UserB pre-graduation trade allowance was not fully consumed");
  }
  const boughtBalance = await trading.balanceOf(userB.address);

  const nodeSale = await ethers.getContractAt("SeedXProject", nodeSaleProject.address, owner);
  if (await nodeSale.projectState() !== 0n) throw new Error("SXSN is not in NodeSale");
  if (await trading.projectState() !== 2n) throw new Error("SXSG is not in Trading");
  if (await platformContract.stableDecimals() !== 6n) throw new Error("Platform stable decimals mismatch");
  if (await platformContract.graduationVenue() !== 1n) throw new Error("Platform graduation venue mismatch");

  const dependencyCodeHashes = await adapter.dependencyCodeHashes();
  const officialUniswapV4CodeHashes = {};
  for (const [label, address] of Object.entries(OFFICIAL_UNISWAP_V4)) {
    officialUniswapV4CodeHashes[label] = ethers.keccak256(
      await provider.getCode(address)
    );
  }
  const protocolVersion = `seedx_sepolia_20260818_${sourceBundleHash.slice(2, 10)}`;
  const ownerBalanceAfter = await provider.getBalance(owner.address);
  const accountBalances = [];
  for (const account of [accounts.owner, ...accounts.users]) {
    accountBalances.push({
      label: account.label,
      address: account.address,
      nativeWei: (await provider.getBalance(account.address)).toString(),
      usdGTest: (await stable.contract.balanceOf(account.address)).toString()
    });
  }

  const output = {
    network: {
      name: LOCAL_FORK ? "Ethereum Sepolia fork" : "Ethereum Sepolia",
      chainId: Number(network.chainId),
      forkOfChainId: LOCAL_FORK ? Number(CHAIN_ID) : null,
      rpc: PUBLIC_RPC,
      explorer: EXPLORER,
      faucet: FAUCET,
      gasToken: "ETH"
    },
    compiler: {
      solc: "0.8.24",
      optimizer: true,
      optimizerRuns: 0,
      viaIR: true,
      evmVersion: "paris"
    },
    build: {
      sourceBundleHash,
      nodeVersion: process.version
    },
    protocolVersion,
    deploymentStartBlock: stable.blockNumber,
    deployedAt: new Date().toISOString(),
    status: {
      platformProjectTestnetReady: true,
      officialUsdGOnTestnet: false,
      stableTokenMode: "Mock USDG, symbol USDGTest, 6 decimals",
      officialUniswapV4OnTestnet: true,
      graduationVerified: false,
      testOnlyShortGraduationTiming: true,
      note: "SeedX contracts use the official Ethereum Sepolia Uniswap v4 PoolManager, PositionManager and Permit2. Run test:sepolia-graduation to complete the live graduation closure."
    },
    accounts: {
      warning: "TESTNET KEYS ONLY. Private keys are stored separately in deployments/sepolia-test-accounts.json.",
      owner: publicAccount(accounts.owner),
      users: accounts.users.map(publicAccount),
      balances: accountBalances
    },
    roles: {
      platformPayout: multisig.address,
      platformAdmin: owner.address,
      creationFeeAdmin: multisig.address,
      multisigSigners: [owner.address, users[0].address, users[1].address],
      multisigThreshold: 2
    },
    deployer: {
      owner: owner.address,
      platformPayout: multisig.address,
      platformAdmin: owner.address,
      creationFeeAdmin: multisig.address
    },
    contracts: {
      usdGTest: stable.address,
      curveTableRegistry: registry.address,
      curveTable: curveAddress,
      seedXProjectRules: projectRules.address,
      seedXProjectImplementation: projectImplementation.address,
      platformMultisig: multisig.address,
      seedXPlatform: platform.address,
      uniswapV4GraduationAdapter: adapterAddress,
      seedXUniswapV4Hook: hookAddress,
      demoNodeSaleProjectSXSN: nodeSaleProject.address,
      demoGraduationProjectSXSG: tradingProject.address
    },
    officialUniswapV4: OFFICIAL_UNISWAP_V4,
    scaleTiers: [
      {
        name: SCALE_TIER_NAME,
        id: scaleTier
      }
    ],
    latestProject: tradingProject.address,
    latestProjectSymbol: "SXSG",
    params: {
      stableDecimals: 6,
      stableUnit: "1000000",
      nodeRaiseTarget: usd6("30000").toString(),
      creationFee: creationFee.toString(),
      scaleTierName: SCALE_TIER_NAME,
      scaleTier,
      curveParamsHash,
      curvePointsHash,
      curveModel: STANDARD_CURVE_MODEL,
      curvePointCount: 513,
      curveProductionTable: true,
      curveShoulderIntervals: STANDARD_SHOULDER_INTERVALS,
      curveTokenUnit: TOKEN_WAD.toString(),
      curveStableUnit: (10n ** 6n).toString(),
      curveParameters: Object.fromEntries(
        Object.entries(productionCurve.params).map(([key, value]) => [key, value.toString()])
      ),
      fOpen: usd6("0.001").toString(),
      nodeCount: 150,
      nodePrice: usd6("200").toString(),
      maxNodesPerAddress: 150,
      nodeSubscriber: nodeSubscriber.address,
      timeConfig,
      graduationVenue: GRADUATION_VENUE_UNISWAP_V4,
      poolFee: POOL_FEE,
      tickSpacing: TICK_SPACING,
      hookSalt: platformPlan.hookSalt,
      hookFlags: `0x${HOOK_FLAGS.toString(16)}`
    },
    dependencyIntegrity: {
      trustedGraduationAdapterCodeHash: await platformContract.trustedGraduationAdapterCodeHash(),
      positionManagerCodeHash: dependencyCodeHashes.positionManagerCodeHash,
      poolManagerCodeHash: dependencyCodeHashes.poolManagerCodeHash,
      permit2CodeHash: dependencyCodeHashes.permit2CodeHash,
      officialUniswapV4CodeHashes
    },
    verification: {
      nodeSaleProjectState: Number(await nodeSale.projectState()),
      tradingProjectState: Number(await trading.projectState()),
      contractFixes: {
        config: progress.contractFixes.config,
        vesting: progress.contractFixes.vesting
      },
      preGraduationTrade: {
        buyCashIn: usd6("10").toString(),
        userBTokenBalance: boughtBalance.toString()
      }
    },
    transactions: {
      faucet: FAUCET_TX_HASH,
      nativeFunding,
      deployments: {
        usdGTest: deploymentRecord(stable),
        curveTableRegistry: deploymentRecord(registry),
        seedXProjectRules: deploymentRecord(projectRules),
        seedXProjectImplementation: deploymentRecord(projectImplementation),
        platformMultisig: deploymentRecord(multisig),
        seedXPlatform: deploymentRecord(platform)
      },
      productionCurve: {
        create: curveDeployment.create,
        appendPoints: curveDeployment.appendTransactions,
        finalize: curveDeployment.finalize,
        register: curveDeployment.register
      },
      configureTier,
      mintUsdGTest: mintReceipts,
      createNodeSaleProject: nodeSaleProject,
      createGraduationProject: tradingProject,
      approveNodes,
      subscribeNodesInitial,
      subscribeNodes,
      contractFixes: {
        partialNodeUnlock: partialUnlock
      },
      preGraduationTrade: { approveTrade, buy }
    },
    nativeBalance: {
      ownerBefore: ownerBalanceBefore.toString(),
      ownerAfter: ownerBalanceAfter.toString(),
      userFundingTargets: accounts.users.map((account) => ({
        label: account.label,
        address: account.address,
        targetWei: nativeFundingTarget(account).toString()
      })),
      userFundingRequired: userFundingRequired.toString(),
      confirmedGasUsedBeforeRun: completedGasUnits.toString(),
      remainingGasUnitsBudget: remainingGasUnits.toString(),
      minimumRemainingGasUnits: MIN_REMAINING_GAS_UNITS.toString(),
      deploymentGasPriceBudget: deploymentGasPrice.toString(),
      requiredOwnerBalance: requiredOwnerBalance.toString()
    },
    generatedAt: new Date().toISOString()
  };

  assertPublicDeploymentOutput(output, accounts);
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, `${stringifyJSON(output)}\n`);
  progress.status = "completed";
  progress.completedAt = new Date().toISOString();
  progress.output = {
    file: path.basename(OUTPUT_PATH),
    protocolVersion,
    platformAddress: platform.address
  };
  saveProgress();
  console.log(`Deployment record: ${OUTPUT_PATH}`);
}

module.exports = { main };

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
