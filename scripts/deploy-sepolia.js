const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const { mineHookSalt, HOOK_FLAGS, ALL_HOOK_MASK } = require("./lib/uniswap-v4-hook");
const {
  CURVE_MODEL,
  CURVE_POINT_COUNT,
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
} = require("./lib/sepolia-v2");

const { ethers } = hre;

const ROOT = path.join(__dirname, "..");
const ACCOUNT_PATH = path.join(ROOT, "deployments", "sepolia-test-accounts.json");
const LOCAL_FORK = process.env.SEEDX_LOCAL_FORK === "1";
const RESUME_LOCAL_FORK = process.env.SEEDX_RESUME_LOCAL_FORK === "1";
const PROGRESS_PATH = path.join(
  ROOT,
  "deployments",
  LOCAL_FORK ? "sepolia-v2-fork-progress.json" : "sepolia-v2-progress.json"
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
const USER_NATIVE_TARGETS = Object.freeze({
  UserA: ethers.parseEther("0.002"),
  UserB: ethers.parseEther("0.005"),
  // UserC executes the explicit 12M-gas theta acceptance transaction. Fund its maximum
  // upfront gas reservation, not only the much smaller expected receipt consumption.
  UserC: ethers.parseEther("0.03"),
  UserD: ethers.parseEther("0.002")
});
const DEPLOYMENT_GAS_UNITS = 60_000_000n;
const MIN_REMAINING_GAS_UNITS = 6_000_000n;
const OWNER_GAS_BUFFER = ethers.parseEther("0.001");
const MAX_RECOVERY_BLOCK_RANGE = 10_000;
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
const PLATFORM_STEP_KEY = "deploy-SeedXPlatform";
const PROJECT_CONFIGS = Object.freeze({
  SXSN: Object.freeze({
    nodeCount: 100,
    nodePrice: "300",
    maxNodesPerAddress: 100,
    feeNodeBps: 1_500,
    feeIssuerBps: 1_500,
    taxNodeBps: 2_500,
    taxIssuerBps: 500
  }),
  SXSG: Object.freeze({
    nodeCount: 150,
    nodePrice: "200",
    maxNodesPerAddress: 150,
    feeNodeBps: 0,
    feeIssuerBps: 0,
    taxNodeBps: 0,
    taxIssuerBps: 0
  }),
  SXSR: Object.freeze({
    nodeCount: 200,
    nodePrice: "150",
    maxNodesPerAddress: 200,
    feeNodeBps: 2_000,
    feeIssuerBps: 1_000,
    taxNodeBps: 2_000,
    taxIssuerBps: 1_000
  })
});
const LIVE_ACCEPTANCE_BUY = "1000";
const MAX_TRANSACTION_GAS = 16_777_216n;
const EXPLICIT_ACCEPTANCE_GAS_LIMIT = 12_000_000n;
let progress;

function tokenUnits(value) {
  return ethers.parseUnits(value, 18);
}

function usd6(value) {
  return ethers.parseUnits(value, 6);
}

function ceilRate(amount, rate) {
  return (amount * BigInt(rate) + 999_999n) / 1_000_000n;
}

async function projectEconomicPolicy(project, requested, symbol) {
  const distribution = validateDistributionPolicy(DISTRIBUTION_POLICY);
  const isSentinel = (nodeBps, issuerBps) => Number(nodeBps) === 0 && Number(issuerBps) === 0;
  const resolveSplit = (nodeBps, issuerBps, label) =>
    isSentinel(nodeBps, issuerBps)
      ? { nodeBps: distribution.nodeBps, issuerBps: distribution.issuerBps }
      : validateFlexibleSplit(nodeBps, issuerBps, `${symbol} ${label}`);
  const expectedFee = resolveSplit(requested.feeNodeBps, requested.feeIssuerBps, "fee split");
  const expectedTax = resolveSplit(requested.taxNodeBps, requested.taxIssuerBps, "tax split");
  const taxPolicy = await project.taxPolicy();
  const snapshot = {
    buyFeeRate: Number(await project.buyFeeRate()),
    sellFeeRate: Number(await project.sellFeeRate()),
    profitTaxRate: Number(await project.profitTaxRate()),
    floorAllocationBps: Number(await project.floorAllocationBps()),
    ratchetThresholdBps: Number(await project.ratchetThresholdBps()),
    fee: {
      floorBps: Number(await project.feeFloorBps()),
      nodeBps: Number(await project.feeNodeBps()),
      issuerBps: Number(await project.feeIssuerBps()),
      platformBps: Number(await project.feePlatformBps())
    },
    tax: {
      floorBps: Number(taxPolicy.floorBps),
      nodeBps: Number(taxPolicy.nodeBps),
      issuerBps: Number(taxPolicy.issuerBps),
      platformBps: Number(taxPolicy.platformBps)
    },
    requested: {
      feeNodeBps: requested.feeNodeBps,
      feeIssuerBps: requested.feeIssuerBps,
      taxNodeBps: requested.taxNodeBps,
      taxIssuerBps: requested.taxIssuerBps
    },
    defaulted: {
      fee: isSentinel(requested.feeNodeBps, requested.feeIssuerBps),
      tax: isSentinel(requested.taxNodeBps, requested.taxIssuerBps)
    }
  };
  if (
    snapshot.buyFeeRate !== ECONOMIC_POLICY.buyFeeRate ||
    snapshot.sellFeeRate !== ECONOMIC_POLICY.sellFeeRate ||
    snapshot.profitTaxRate !== ECONOMIC_POLICY.profitTaxRate ||
    snapshot.floorAllocationBps !== FLOOR_ALLOCATION_BPS ||
    snapshot.ratchetThresholdBps !== RATCHET_THRESHOLD_BPS ||
    snapshot.fee.floorBps !== distribution.floorBps ||
    snapshot.fee.nodeBps !== expectedFee.nodeBps ||
    snapshot.fee.issuerBps !== expectedFee.issuerBps ||
    snapshot.fee.platformBps !== distribution.platformBps ||
    snapshot.tax.floorBps !== distribution.floorBps ||
    snapshot.tax.nodeBps !== expectedTax.nodeBps ||
    snapshot.tax.issuerBps !== expectedTax.issuerBps ||
    snapshot.tax.platformBps !== distribution.platformBps
  ) {
    throw new Error(`${symbol} economic policy does not match its frozen V2 configuration`);
  }
  return snapshot;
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

function completedOutputMatches(identity) {
  try {
    const output = JSON.parse(fs.readFileSync(OUTPUT_PATH, "utf8"));
    assertPublicDeploymentOutput(output);
    const expectedProtocolVersion = protocolVersionFor(identity.sourceBundleHash);
    return (
      output.build?.sourceBundleHash?.toLowerCase() ===
        identity.sourceBundleHash.toLowerCase() &&
      output.protocolVersion === expectedProtocolVersion &&
      ethers.getAddress(output.accounts?.owner?.address) === identity.owner &&
      ethers.getAddress(output.deployer?.owner) === identity.owner &&
      progress.output?.protocolVersion === expectedProtocolVersion &&
      ethers.getAddress(progress.output?.platformAddress) ===
        ethers.getAddress(output.contracts?.seedXPlatform)
    );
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
  if ((!LOCAL_FORK || RESUME_LOCAL_FORK) && fs.existsSync(PROGRESS_PATH)) {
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
    if (!fs.existsSync(OUTPUT_PATH) || !completedOutputMatches(identity)) {
      progress.status = "in_progress";
      progress.completedAt = null;
    } else if (!LOCAL_FORK || !RESUME_LOCAL_FORK) {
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

async function recoverConfirmedCall(label, stepKey, target, data, fromBlock) {
  const existing = await restoreStep(stepKey);
  const targetAddress = ethers.getAddress(target);
  if (existing) {
    const transaction = await ethers.provider.getTransaction(existing.txHash);
    if (
      !transaction ||
      !transaction.to ||
      ethers.getAddress(transaction.to) !== targetAddress ||
      transaction.data.toLowerCase() !== data.toLowerCase() ||
      existing.blockNumber < fromBlock
    ) {
      throw new Error(`${label} checkpoint transaction does not match the expected call`);
    }
    return existing;
  }

  const latestBlock = await ethers.provider.getBlockNumber();
  if (latestBlock - fromBlock > MAX_RECOVERY_BLOCK_RANGE) {
    throw new Error(
      `${label} recovery range exceeds ${MAX_RECOVERY_BLOCK_RANGE} blocks; verify the transaction manually`
    );
  }
  for (let blockNumber = latestBlock; blockNumber >= fromBlock; blockNumber--) {
    const block = await ethers.provider.send("eth_getBlockByNumber", [
      ethers.toQuantity(blockNumber),
      true
    ]);
    for (const transaction of block?.transactions || []) {
      if (
        !transaction.to ||
        ethers.getAddress(transaction.to) !== targetAddress ||
        transaction.input.toLowerCase() !== data.toLowerCase()
      ) continue;
      const receipt = await ethers.provider.getTransactionReceipt(transaction.hash);
      if (!receipt || receipt.status !== 1) continue;
      const record = {
        label,
        status: "confirmed",
        txHash: receipt.hash,
        blockNumber: receipt.blockNumber,
        gasUsed: receipt.gasUsed.toString()
      };
      progress.steps[stepKey] = record;
      saveProgress();
      console.log(`${label}: ${receipt.hash} (recovered)`);
      return record;
    }
  }
  return null;
}

async function assertNoPendingDeploymentTransaction(signer, label) {
  const [latestNonce, pendingNonce] = await Promise.all([
    signer.provider.getTransactionCount(signer.address, "latest"),
    signer.provider.getTransactionCount(signer.address, "pending")
  ]);
  if (pendingNonce !== latestNonce) {
    throw new Error(
      `${label} cannot be retried while deployment account nonce ${latestNonce} has a pending transaction`
    );
  }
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
  if (
    created.args.paramsHash !== paramsHash ||
    ethers.getAddress(created.args.builder) !== owner.address ||
    await table.paramsHash() !== paramsHash ||
    ethers.getAddress(await table.owner()) !== owner.address ||
    !(await table.productionTable())
  ) {
    throw new Error("Recovered Sepolia production curve identity does not match this release");
  }
  const appendTransactions = [];
  let recoveryFromBlock = createReceipt.blockNumber + 1;
  for (let start = 0; start < curve.supplies.length; start += 64) {
    const end = Math.min(start + 64, curve.supplies.length);
    const label = `Append Sepolia production curve points ${start}-${end - 1}`;
    const stepKey = `append-sepolia-production-curve-${start}-${end - 1}`;
    const supplies = curve.supplies.slice(start, end);
    const prices = curve.prices.slice(start, end);
    const data = table.interface.encodeFunctionData("appendPoints", [supplies, prices]);
    const pointCount = Number(await table.pointCount());
    let append = null;
    if (pointCount >= end) {
      append = await recoverConfirmedCall(
        label,
        stepKey,
        curveAddress,
        data,
        recoveryFromBlock
      );
      if (!append) {
        throw new Error(`${label} is on chain but its confirmed transaction was not found`);
      }
    } else {
      if (pointCount !== start) {
        throw new Error(
          `${label} point-count mismatch: expected ${start}, got ${pointCount}`
        );
      }
      await assertNoPendingDeploymentTransaction(owner, label);
      append = await waitFor(label, stepKey, () => table.appendPoints(
        supplies,
        prices,
        { gasLimit: 4_500_000 }
      ));
    }
    appendTransactions.push(append);
    recoveryFromBlock = append.blockNumber;
  }
  const finalPointCount = Number(await table.pointCount());
  if (finalPointCount !== curve.supplies.length) {
    throw new Error(
      `Sepolia production curve point-count mismatch before finalization: expected ${curve.supplies.length}, got ${finalPointCount}`
    );
  }
  const finalizeLabel = "Finalize Sepolia production curve";
  const finalizeStepKey = "finalize-sepolia-production-curve";
  const finalizeData = table.interface.encodeFunctionData("finalize");
  let finalize;
  if (await table.finalized()) {
    finalize = await recoverConfirmedCall(
      finalizeLabel,
      finalizeStepKey,
      curveAddress,
      finalizeData,
      recoveryFromBlock
    );
    if (!finalize) {
      throw new Error(`${finalizeLabel} is on chain but its confirmed transaction was not found`);
    }
  } else {
    await assertNoPendingDeploymentTransaction(owner, finalizeLabel);
    finalize = await waitFor(finalizeLabel, finalizeStepKey, () => table.finalize());
  }
  const finalizedPointsHash = await table.pointsHash();
  if (finalizedPointsHash !== curve.pointsHash) {
    throw new Error(
      `Sepolia production curve pointsHash mismatch before registration: expected ${curve.pointsHash}, got ${finalizedPointsHash}`
    );
  }
  recoveryFromBlock = finalize.blockNumber;

  const registerLabel = "Register Sepolia production curve";
  const registerStepKey = "register-sepolia-production-curve";
  const registerData = registry.interface.encodeFunctionData("registerProductionCurve", [
    curveAddress
  ]);
  const registration = await registry.registrations(curveAddress);
  let register;
  if (registration.codeHash !== ethers.ZeroHash) {
    const registered = await registry.isRegistered(
      curveAddress,
      paramsHash,
      curve.pointsHash
    );
    if (
      registration.paramsHash !== paramsHash ||
      registration.pointsHash !== curve.pointsHash ||
      !registration.productionTable ||
      !registered
    ) {
      throw new Error("Recovered Sepolia production curve registration is invalid");
    }
    register = await recoverConfirmedCall(
      registerLabel,
      registerStepKey,
      await registry.getAddress(),
      registerData,
      recoveryFromBlock
    );
    if (!register) {
      throw new Error(`${registerLabel} is on chain but its confirmed transaction was not found`);
    }
  } else {
    await assertNoPendingDeploymentTransaction(owner, registerLabel);
    register = await waitFor(registerLabel, registerStepKey, () =>
      registry.registerProductionCurve(curveAddress)
    );
  }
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

function parseEvents(receipt, contract, eventName) {
  const events = [];
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== contract.target.toLowerCase()) continue;
    try {
      const event = contract.interface.parseLog(log);
      if (event?.name === eventName) events.push(event);
    } catch {
      // Ignore unrelated logs.
    }
  }
  return events;
}

async function coreInvariantSnapshot(project, curve, blockNumber, label) {
  const [totalSupply, floorPool, totalPledgeDebt, floorPrice, reserveCash] =
    await Promise.all([
      project.totalSupply({ blockTag: blockNumber }),
      project.floorPool({ blockTag: blockNumber }),
      project.totalPledgeDebt({ blockTag: blockNumber }),
      project.floorPrice({ blockTag: blockNumber }),
      project.reserveCash({ blockTag: blockNumber })
    ]);
  const committedFloor = floorPrice * totalSupply / TOKEN_WAD;
  const curveLiability = totalSupply === 0n
    ? 0n
    : await curve.effectiveAreaBetween(0, totalSupply, floorPrice, {
        blockTag: blockNumber
      });
  const accountedFloor = floorPool + totalPledgeDebt;
  const accountedAssets = reserveCash + totalPledgeDebt;
  if (
    accountedFloor < committedFloor ||
    accountedAssets < curveLiability ||
    floorPool > reserveCash
  ) {
    throw new Error(`${label} violates core invariant I2, I3, or I4`);
  }
  return {
    blockNumber,
    totalSupply: totalSupply.toString(),
    floorPool: floorPool.toString(),
    totalPledgeDebt: totalPledgeDebt.toString(),
    floorPrice: floorPrice.toString(),
    reserveCash: reserveCash.toString(),
    committedFloor: committedFloor.toString(),
    curveLiability: curveLiability.toString(),
    i2FloorCommitmentCovered: true,
    i3CurveLiabilityCovered: true,
    i4FloorPoolWithinReserve: true
  };
}

function revertData(error) {
  const candidates = [
    error?.data,
    error?.error?.data,
    error?.info?.error?.data,
    error?.info?.error?.error?.data
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && /^0x[0-9a-fA-F]+$/.test(candidate)) {
      return candidate;
    }
    if (
      candidate &&
      typeof candidate === "object" &&
      typeof candidate.data === "string" &&
      /^0x[0-9a-fA-F]+$/.test(candidate.data)
    ) {
      return candidate.data;
    }
  }
  return null;
}

function dynamicGasLimit(estimate, blockGasLimit) {
  const limit = estimate * 13n / 10n + 50_000n;
  const transactionGasCap =
    blockGasLimit < MAX_TRANSACTION_GAS ? blockGasLimit : MAX_TRANSACTION_GAS;
  if (limit >= transactionGasCap) {
    throw new Error(
      `Dynamic gas limit ${limit} leaves no transaction margin (cap ${transactionGasCap})`
    );
  }
  return limit;
}

function conservativeEstimateFromError(error) {
  const messages = [
    error?.message,
    error?.shortMessage,
    error?.error?.message,
    error?.info?.error?.message,
    error?.info?.error?.error?.message
  ];
  for (const message of messages) {
    const match = String(message || "").match(
      /transaction gas limit \((\d+)\) is greater than (?:the )?cap/i
    );
    if (match) return BigInt(match[1]);
  }
  return null;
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
  if (!LOCAL_FORK || RESUME_LOCAL_FORK) return;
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
    const balance = await owner.provider.getBalance(account.address);
    if (checkpoint && balance >= target) {
      receipts.push({
        label: account.label,
        address: account.address,
        targetWei: target.toString(),
        ...checkpoint
      });
      continue;
    }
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
    const refillCount = Object.keys(progress.steps).filter((key) =>
      key.startsWith(`${stepKey}-refill-`)
    ).length;
    const fundingStepKey = checkpoint
      ? `${stepKey}-refill-${refillCount + 1}`
      : stepKey;
    receipts.push({
      label: account.label,
      address: account.address,
      targetWei: target.toString(),
      amount: amount.toString(),
      ...(await waitFor(
        `Fund ${account.label} with testnet ETH`,
        fundingStepKey,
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
    minSingleBuy: value.minSingleBuy,
    feeNodeBps: Number(value.feeNodeBps),
    feeIssuerBps: Number(value.feeIssuerBps),
    taxNodeBps: Number(value.taxNodeBps),
    taxIssuerBps: Number(value.taxIssuerBps),
    maxCreationFee: value.maxCreationFee,
    expectedTierVersion: Number(value.expectedTierVersion),
    deadline: Number(value.deadline)
  };
}

async function createProject(
  platform,
  owner,
  stable,
  symbol,
  name,
  scaleTier,
  creationFee,
  nodeConfig
) {
  const latest = await owner.provider.getBlock("latest");
  const planKey = `create-project-${symbol.toLowerCase()}`;
  const createCheckpoint = progress.steps[planKey];
  let params = progress.projectPlans[planKey];
  const expectedNodePrice = usd6(nodeConfig.nodePrice);

  if (!params && createCheckpoint?.txHash) {
    params = await recoverProjectPlan(platform, createCheckpoint.txHash);
  }

  const matchesRequest =
    params?.tokenName === name &&
    params?.tokenSymbol === symbol &&
    params?.scaleTier === scaleTier &&
    Number(params?.nodeCount) === nodeConfig.nodeCount &&
    BigInt(params?.nodePrice ?? 0) === expectedNodePrice &&
    Number(params?.maxNodesPerAddress) === nodeConfig.maxNodesPerAddress &&
    Number(params?.feeNodeBps) === nodeConfig.feeNodeBps &&
    Number(params?.feeIssuerBps) === nodeConfig.feeIssuerBps &&
    Number(params?.taxNodeBps) === nodeConfig.taxNodeBps &&
    Number(params?.taxIssuerBps) === nodeConfig.taxIssuerBps &&
    BigInt(params?.maxCreationFee ?? 0) === creationFee;
  if (createCheckpoint?.txHash && !matchesRequest) {
    throw new Error(`${symbol} createProject checkpoint parameters do not match this deployment`);
  }

  if (!matchesRequest || (!createCheckpoint?.txHash && Number(params.deadline) <= latest.timestamp)) {
    params = {
      tokenName: name,
      tokenSymbol: symbol,
      scaleTier,
      nodeCount: nodeConfig.nodeCount,
      nodePrice: expectedNodePrice,
      maxNodesPerAddress: nodeConfig.maxNodesPerAddress,
      altToken: ethers.ZeroAddress,
      altTokenPerNode: 0,
      minSingleBuy: usd6("1"),
      feeNodeBps: nodeConfig.feeNodeBps,
      feeIssuerBps: nodeConfig.feeIssuerBps,
      taxNodeBps: nodeConfig.taxNodeBps,
      taxIssuerBps: nodeConfig.taxIssuerBps,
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

async function proveNonTargetNodeRaiseRejected(platform, owner, scaleTier, creationFee) {
  progress.liveAcceptance ||= {};
  if (progress.liveAcceptance.nonTargetNodeRaiseProof) {
    return progress.liveAcceptance.nonTargetNodeRaiseProof;
  }

  const params = {
    tokenName: "SeedX Invalid Raise Proof",
    tokenSymbol: "SXB30K",
    scaleTier,
    nodeCount: 100,
    nodePrice: usd6("200"),
    maxNodesPerAddress: 100,
    altToken: ethers.ZeroAddress,
    altTokenPerNode: 0,
    minSingleBuy: usd6("1"),
    feeNodeBps: DISTRIBUTION_POLICY.nodeBps,
    feeIssuerBps: DISTRIBUTION_POLICY.issuerBps,
    taxNodeBps: DISTRIBUTION_POLICY.nodeBps,
    taxIssuerBps: DISTRIBUTION_POLICY.issuerBps,
    maxCreationFee: creationFee,
    expectedTierVersion: Number(await platform.scaleTierVersion(scaleTier)),
    deadline: ethers.MaxUint256
  };
  const data = platform.interface.encodeFunctionData("createProject", [params]);
  const block = await owner.provider.getBlock("latest");
  let rejection;
  try {
    await owner.provider.call({
      from: owner.address,
      to: platform.target,
      data,
      blockTag: block.number
    });
  } catch (error) {
    rejection = revertData(error);
  }
  const expectedSelector = platform.interface.getError("InvalidConfig").selector;
  if (!rejection || rejection.slice(0, 10).toLowerCase() !== expectedSelector.toLowerCase()) {
    throw new Error("Non-30,000 node raise was not rejected with InvalidConfig");
  }

  const proof = {
    callType: "eth_call",
    transactionSent: false,
    from: owner.address,
    to: platform.target,
    blockNumber: block.number,
    blockHash: block.hash,
    calldata: data,
    calldataHash: ethers.keccak256(data),
    revertData: rejection,
    expectedSelector,
    nodeCount: params.nodeCount,
    nodePrice: params.nodePrice.toString(),
    attemptedRaise: (BigInt(params.nodeCount) * params.nodePrice).toString(),
    requiredRaise: usd6("30000").toString(),
    deadline: params.deadline.toString()
  };
  progress.liveAcceptance.nonTargetNodeRaiseProof = proof;
  saveProgress();
  return proof;
}

async function proveNonAdminEconomicPolicyRejected(platform, nonAdmin, scaleTier) {
  progress.liveAcceptance ||= {};
  if (progress.liveAcceptance.nonAdminEconomicPolicyProof) {
    return progress.liveAcceptance.nonAdminEconomicPolicyProof;
  }

  const data = platform.interface.encodeFunctionData("setTierEconomicPolicy", [
    scaleTier,
    ECONOMIC_POLICY.buyFeeRate,
    ECONOMIC_POLICY.sellFeeRate,
    ECONOMIC_POLICY.profitTaxRate
  ]);
  const block = await nonAdmin.provider.getBlock("latest");
  let rejection;
  try {
    await nonAdmin.provider.call({
      from: nonAdmin.address,
      to: platform.target,
      data,
      blockTag: block.number
    });
  } catch (error) {
    rejection = revertData(error);
  }
  const expectedSelector = platform.interface.getError("Unauthorized").selector;
  if (!rejection || rejection.slice(0, 10).toLowerCase() !== expectedSelector.toLowerCase()) {
    throw new Error("Non-platform-admin economic policy update was not rejected");
  }

  const proof = {
    callType: "eth_call",
    transactionSent: false,
    from: nonAdmin.address,
    to: platform.target,
    blockNumber: block.number,
    blockHash: block.hash,
    calldata: data,
    calldataHash: ethers.keccak256(data),
    revertData: rejection,
    expectedSelector,
    scaleTier,
    attemptedPolicy: {
      buyFeeRate: ECONOMIC_POLICY.buyFeeRate,
      sellFeeRate: ECONOMIC_POLICY.sellFeeRate,
      profitTaxRate: ECONOMIC_POLICY.profitTaxRate
    }
  };
  progress.liveAcceptance.nonAdminEconomicPolicyProof = proof;
  saveProgress();
  return proof;
}

async function proveNonAdminDistributionPolicyRejected(platform, nonAdmin, scaleTier) {
  progress.liveAcceptance ||= {};
  if (progress.liveAcceptance.nonAdminDistributionPolicyProof) {
    return progress.liveAcceptance.nonAdminDistributionPolicyProof;
  }

  const data = platform.interface.encodeFunctionData("setTierDistributionPolicy", [
    scaleTier,
    DISTRIBUTION_POLICY.floorBps,
    DISTRIBUTION_POLICY.nodeBps,
    DISTRIBUTION_POLICY.issuerBps,
    DISTRIBUTION_POLICY.platformBps
  ]);
  const block = await nonAdmin.provider.getBlock("latest");
  let rejection;
  try {
    await nonAdmin.provider.call({
      from: nonAdmin.address,
      to: platform.target,
      data,
      blockTag: block.number
    });
  } catch (error) {
    rejection = revertData(error);
  }
  const expectedSelector = platform.interface.getError("Unauthorized").selector;
  if (!rejection || rejection.slice(0, 10).toLowerCase() !== expectedSelector.toLowerCase()) {
    throw new Error("Non-platform-admin distribution policy update was not rejected");
  }

  const proof = {
    callType: "eth_call",
    transactionSent: false,
    from: nonAdmin.address,
    to: platform.target,
    blockNumber: block.number,
    blockHash: block.hash,
    calldata: data,
    calldataHash: ethers.keccak256(data),
    revertData: rejection,
    expectedSelector,
    scaleTier,
    attemptedPolicy: { ...DISTRIBUTION_POLICY }
  };
  progress.liveAcceptance.nonAdminDistributionPolicyProof = proof;
  saveProgress();
  return proof;
}

async function proveInvalidIssuerSplitSumRejected(platform, issuer, scaleTier, creationFee) {
  progress.liveAcceptance ||= {};
  if (progress.liveAcceptance.invalidIssuerSplitSumProof) {
    return progress.liveAcceptance.invalidIssuerSplitSumProof;
  }

  const latest = await issuer.provider.getBlock("latest");
  const params = {
    tokenName: "SeedX Invalid Split Sum Proof",
    tokenSymbol: "SXBPS",
    scaleTier,
    nodeCount: 150,
    nodePrice: usd6("200"),
    maxNodesPerAddress: 150,
    altToken: ethers.ZeroAddress,
    altTokenPerNode: 0,
    minSingleBuy: usd6("1"),
    feeNodeBps: 1_600,
    feeIssuerBps: 1_500,
    taxNodeBps: DISTRIBUTION_POLICY.nodeBps,
    taxIssuerBps: DISTRIBUTION_POLICY.issuerBps,
    maxCreationFee: creationFee,
    expectedTierVersion: Number(await platform.scaleTierVersion(scaleTier)),
    deadline: latest.timestamp + 30 * 60
  };
  const data = platform.interface.encodeFunctionData("createProject", [params]);
  let rejection;
  try {
    await issuer.provider.call({
      from: issuer.address,
      to: platform.target,
      data,
      blockTag: latest.number
    });
  } catch (error) {
    rejection = revertData(error);
  }
  const expectedSelector = platform.interface.getError("InvalidConfig").selector;
  if (!rejection || rejection.slice(0, 10).toLowerCase() !== expectedSelector.toLowerCase()) {
    throw new Error("Issuer split whose node + issuer sum is not 3000 was not rejected");
  }

  const proof = {
    callType: "eth_call",
    transactionSent: false,
    from: issuer.address,
    to: platform.target,
    blockNumber: latest.number,
    blockHash: latest.hash,
    calldata: data,
    calldataHash: ethers.keccak256(data),
    revertData: rejection,
    expectedSelector,
    scaleTier,
    attemptedSplit: {
      feeNodeBps: params.feeNodeBps,
      feeIssuerBps: params.feeIssuerBps,
      taxNodeBps: params.taxNodeBps,
      taxIssuerBps: params.taxIssuerBps
    },
    expectedTierVersion: params.expectedTierVersion,
    deadline: params.deadline
  };
  progress.liveAcceptance.invalidIssuerSplitSumProof = proof;
  saveProgress();
  return proof;
}

async function buyWithDynamicGas({
  label,
  stepKey,
  evidenceKey,
  project,
  curve,
  stable,
  buyer,
  cashIn
}) {
  progress.liveAcceptance ||= {};
  progress.liveAcceptance.dynamicGas ||= {};
  let gasPlan = progress.liveAcceptance.dynamicGas[evidenceKey];
  if (
    gasPlan &&
    (gasPlan.project?.toLowerCase() !== project.target.toLowerCase() ||
      gasPlan.buyer?.toLowerCase() !== buyer.address.toLowerCase() ||
      BigInt(gasPlan.cashIn ?? 0) !== cashIn)
  ) {
    throw new Error(`${label} dynamic gas plan does not match project, buyer, or cash amount`);
  }
  if (!gasPlan) {
    if (progress.steps[stepKey]?.txHash) {
      throw new Error(`${label} checkpoint exists without its dynamic gas plan`);
    }
    const block = await buyer.provider.getBlock("latest");
    const connectedProject = project.connect(buyer);
    const transactionGasCap =
      block.gasLimit < MAX_TRANSACTION_GAS ? block.gasLimit : MAX_TRANSACTION_GAS;
    let estimate;
    let estimateError = null;
    try {
      estimate = await connectedProject.buy.estimateGas(cashIn, 0);
    } catch (error) {
      estimate = conservativeEstimateFromError(error);
      if (estimate === null) throw error;
      estimateError = "provider rejected a conservative estimate above the transaction gas cap";
    }

    let gasLimit;
    let staticCallSucceeded = false;
    let staticCallGasLimit = null;
    let fallbackReason = null;
    const bufferedLimit = estimate * 13n / 10n + 50_000n;
    if (bufferedLimit < transactionGasCap) {
      gasLimit = dynamicGasLimit(estimate, block.gasLimit);
    } else {
      if (EXPLICIT_ACCEPTANCE_GAS_LIMIT >= transactionGasCap) {
        throw new Error(
          `${label} explicit gas limit ${EXPLICIT_ACCEPTANCE_GAS_LIMIT} is not below cap ${transactionGasCap}`
        );
      }
      await connectedProject.buy.staticCall(cashIn, 0, {
        gasLimit: EXPLICIT_ACCEPTANCE_GAS_LIMIT
      });
      gasLimit = EXPLICIT_ACCEPTANCE_GAS_LIMIT;
      staticCallSucceeded = true;
      staticCallGasLimit = EXPLICIT_ACCEPTANCE_GAS_LIMIT.toString();
      fallbackReason = estimate >= transactionGasCap
        ? "provider estimate exceeded the EIP-7825 transaction cap; explicit 12,000,000 gas staticCall succeeded"
        : "buffered provider estimate exceeded the transaction cap; explicit 12,000,000 gas staticCall succeeded";
    }
    gasPlan = {
      project: project.target,
      buyer: buyer.address,
      cashIn: cashIn.toString(),
      estimate: estimate.toString(),
      estimateError,
      gasLimit: gasLimit.toString(),
      blockGasLimit: block.gasLimit.toString(),
      transactionGasCap: transactionGasCap.toString(),
      staticCallSucceeded,
      staticCallGasLimit,
      fallbackReason,
      estimatedAtBlock: block.number
    };
    progress.liveAcceptance.dynamicGas[evidenceKey] = gasPlan;
    saveProgress();
  }

  const transactionRecord = await waitFor(label, stepKey, () =>
    project.connect(buyer).buy(cashIn, 0, { gasLimit: BigInt(gasPlan.gasLimit) })
  );
  const receipt = await buyer.provider.getTransactionReceipt(transactionRecord.txHash);
  const transaction = await buyer.provider.getTransaction(transactionRecord.txHash);
  const beforeBlock = transactionRecord.blockNumber - 1;
  const buyEvent = parseEvent(receipt, project, "Buy");
  const platformPayout = await project.platformPayout({ blockTag: beforeBlock });
  const [
    supplyBefore,
    supplyAfter,
    tokenBefore,
    tokenAfter,
    stableBefore,
    stableAfter,
    platformFeesBefore,
    platformFeesAfter,
    floorBps,
    nodeBps,
    issuerBps
  ] = await Promise.all([
    project.totalSupply({ blockTag: beforeBlock }),
    project.totalSupply({ blockTag: transactionRecord.blockNumber }),
    project.balanceOf(buyer.address, { blockTag: beforeBlock }),
    project.balanceOf(buyer.address, { blockTag: transactionRecord.blockNumber }),
    stable.balanceOf(buyer.address, { blockTag: beforeBlock }),
    stable.balanceOf(buyer.address, { blockTag: transactionRecord.blockNumber }),
    project.claimableFees(platformPayout, { blockTag: beforeBlock }),
    project.claimableFees(platformPayout, { blockTag: transactionRecord.blockNumber }),
    project.feeFloorBps({ blockTag: beforeBlock }),
    project.feeNodeBps({ blockTag: beforeBlock }),
    project.feeIssuerBps({ blockTag: beforeBlock })
  ]);
  const fee = buyEvent.args.fee;
  const expectedPlatformFee =
    fee - fee * floorBps / 10_000n - fee * nodeBps / 10_000n - fee * issuerBps / 10_000n;
  if (
    buyEvent.args.cashIn !== cashIn ||
    stableBefore - stableAfter !== cashIn ||
    tokenAfter - tokenBefore !== buyEvent.args.tokenOut ||
    supplyAfter - supplyBefore !== buyEvent.args.tokenOut ||
    platformFeesAfter - platformFeesBefore !== expectedPlatformFee ||
    transaction.gasLimit !== BigInt(gasPlan.gasLimit) ||
    receipt.gasUsed >= transaction.gasLimit
  ) {
    throw new Error(`${label} dynamic-gas acceptance evidence is inconsistent`);
  }
  const coreInvariants = await coreInvariantSnapshot(
    project,
    curve,
    transactionRecord.blockNumber,
    label
  );

  return {
    project: project.target,
    buyer: buyer.address,
    cashIn: cashIn.toString(),
    tokenOut: buyEvent.args.tokenOut.toString(),
    fee: fee.toString(),
    platformFeeIncrease: expectedPlatformFee.toString(),
    supplyBefore: supplyBefore.toString(),
    supplyAfter: supplyAfter.toString(),
    platformClaimableBefore: platformFeesBefore.toString(),
    platformClaimableAfter: platformFeesAfter.toString(),
    gasEstimate: gasPlan.estimate,
    gasEstimateError: gasPlan.estimateError,
    gasLimit: transaction.gasLimit.toString(),
    blockGasLimit: gasPlan.blockGasLimit,
    transactionGasCap: gasPlan.transactionGasCap,
    gasUsed: receipt.gasUsed.toString(),
    staticCallSucceeded: gasPlan.staticCallSucceeded,
    staticCallGasLimit: gasPlan.staticCallGasLimit,
    fallbackReason: gasPlan.fallbackReason,
    coreInvariants,
    transaction: transactionRecord
  };
}

async function runThetaBuyAcceptance({ project, curve, stable, buyer, nodeSubscriber }) {
  progress.liveAcceptance ||= {};
  let plan = progress.liveAcceptance.thetaBuyPlan;
  if (!plan) {
    if (progress.steps["theta-buy"]?.txHash) {
      throw new Error("Theta-buy checkpoint exists without its acceptance plan");
    }
    const [thetaBps, supply, floorPrice, buyFeeRate, stableBalance] = await Promise.all([
      project.floorAllocationBps(),
      project.totalSupply(),
      project.floorPrice(),
      project.buyFeeRate(),
      stable.balanceOf(buyer.address)
    ]);
    if (thetaBps !== BigInt(FLOOR_ALLOCATION_BPS)) {
      throw new Error(`Unexpected V2 floor allocation: ${thetaBps}`);
    }
    for (const candidate of ["25000", "50000", "100000", "250000", "500000", "750000"]) {
      const cashIn = usd6(candidate);
      if (cashIn >= stableBalance) continue;
      const fee = ceilRate(cashIn, buyFeeRate);
      const net = cashIn - fee;
      const tokenOut = await curve.tokensForCash(supply, net, floorPrice);
      const byCurve = net * thetaBps / 10_000n;
      const baseline = tokenOut * floorPrice / TOKEN_WAD;
      if (tokenOut > 0n && byCurve > baseline) {
        plan = {
          project: project.target,
          buyer: buyer.address,
          nodeSubscriber,
          cashIn: cashIn.toString(),
          supplyBefore: supply.toString(),
          floorPriceBefore: floorPrice.toString(),
          buyFeeRate: buyFeeRate.toString(),
          expectedFee: fee.toString(),
          expectedNet: net.toString(),
          expectedTokenOut: tokenOut.toString(),
          thetaBps: thetaBps.toString(),
          thetaAllocation: byCurve.toString(),
          floorCommitment: baseline.toString()
        };
        break;
      }
    }
    if (!plan) {
      throw new Error("Unable to construct a bounded Sepolia buy where theta exceeds the floor commitment");
    }
    progress.liveAcceptance.thetaBuyPlan = plan;
    saveProgress();
  }

  if (
    plan.project.toLowerCase() !== project.target.toLowerCase() ||
    plan.buyer.toLowerCase() !== buyer.address.toLowerCase() ||
    BigInt(plan.thetaBps) !== BigInt(FLOOR_ALLOCATION_BPS) ||
    BigInt(plan.thetaAllocation) <= BigInt(plan.floorCommitment)
  ) {
    throw new Error("Stored theta-buy plan is not valid for this V2 deployment");
  }

  const cashIn = BigInt(plan.cashIn);
  const approval = await waitFor(
    "Approve V2 theta-buy",
    "approve-theta-buy",
    () => stable.connect(buyer).approve(project.target, cashIn)
  );
  const trade = await buyWithDynamicGas({
    label: "Execute V2 theta-buy",
    stepKey: "theta-buy",
    evidenceKey: "thetaBuy",
    project,
    curve,
    stable,
    buyer,
    cashIn
  });
  const blockNumber = trade.transaction.blockNumber;
  const beforeBlock = blockNumber - 1;
  const [
    floorPoolBefore,
    floorPoolAfter,
    reserveCashBefore,
    reserveCashAfter,
    feeFloorBps,
    feeNodeBps,
    feeIssuerBps,
    feePlatformBps,
    buyFeeRate,
    thetaBps,
    nodeClaimableBefore,
    nodeClaimableAfter
  ] = await Promise.all([
    project.floorPool({ blockTag: beforeBlock }),
    project.floorPool({ blockTag: blockNumber }),
    project.reserveCash({ blockTag: beforeBlock }),
    project.reserveCash({ blockTag: blockNumber }),
    project.feeFloorBps({ blockTag: beforeBlock }),
    project.feeNodeBps({ blockTag: beforeBlock }),
    project.feeIssuerBps({ blockTag: beforeBlock }),
    project.feePlatformBps({ blockTag: beforeBlock }),
    project.buyFeeRate({ blockTag: beforeBlock }),
    project.floorAllocationBps({ blockTag: beforeBlock }),
    project.claimableFees(nodeSubscriber, { blockTag: beforeBlock }),
    project.claimableFees(nodeSubscriber, { blockTag: blockNumber })
  ]);
  const fee = BigInt(trade.fee);
  const net = cashIn - fee;
  const thetaAllocation = net * thetaBps / 10_000n;
  const floorCommitment = BigInt(trade.tokenOut) * BigInt(plan.floorPriceBefore) / TOKEN_WAD;
  const floorFeePart = fee * feeFloorBps / 10_000n;
  const nodeFeePart = fee * feeNodeBps / 10_000n;
  const floorPoolDelta = floorPoolAfter - floorPoolBefore;
  if (
    buyFeeRate !== BigInt(ECONOMIC_POLICY.buyFeeRate) ||
    fee !== ceilRate(cashIn, ECONOMIC_POLICY.buyFeeRate) ||
    feeFloorBps !== BigInt(DISTRIBUTION_POLICY.floorBps) ||
    feeNodeBps !== BigInt(DISTRIBUTION_POLICY.nodeBps) ||
    feeIssuerBps !== BigInt(DISTRIBUTION_POLICY.issuerBps) ||
    feePlatformBps !== BigInt(DISTRIBUTION_POLICY.platformBps) ||
    thetaBps !== BigInt(FLOOR_ALLOCATION_BPS) ||
    thetaAllocation <= floorCommitment ||
    floorPoolBefore > reserveCashBefore ||
    floorPoolAfter > reserveCashAfter ||
    floorPoolDelta < thetaAllocation + floorFeePart ||
    floorPoolDelta > thetaAllocation + floorFeePart + nodeFeePart
  ) {
    throw new Error("V2 theta-buy accounting evidence is inconsistent");
  }

  const result = {
    ...plan,
    tokenOut: trade.tokenOut,
    fee: trade.fee,
    net: net.toString(),
    floorAllocationBps: thetaBps.toString(),
    thetaAllocation: thetaAllocation.toString(),
    floorCommitment: floorCommitment.toString(),
    floorPoolBefore: floorPoolBefore.toString(),
    floorPoolAfter: floorPoolAfter.toString(),
    floorPoolDelta: floorPoolDelta.toString(),
    reserveCashBefore: reserveCashBefore.toString(),
    reserveCashAfter: reserveCashAfter.toString(),
    floorFeePart: floorFeePart.toString(),
    nodeFeePart: nodeFeePart.toString(),
    nodeClaimableBefore: nodeClaimableBefore.toString(),
    nodeClaimableAfter: nodeClaimableAfter.toString(),
    feeSplit: {
      floorBps: Number(feeFloorBps),
      nodeBps: Number(feeNodeBps),
      issuerBps: Number(feeIssuerBps),
      platformBps: Number(feePlatformBps)
    },
    approval,
    transaction: trade.transaction,
    gasEstimate: trade.gasEstimate,
    gasEstimateError: trade.gasEstimateError,
    gasLimit: trade.gasLimit,
    gasUsed: trade.gasUsed,
    staticCallSucceeded: trade.staticCallSucceeded,
    staticCallGasLimit: trade.staticCallGasLimit,
    fallbackReason: trade.fallbackReason,
    coreInvariants: trade.coreInvariants
  };
  progress.liveAcceptance.thetaBuy = result;
  saveProgress();
  return result;
}

async function runPledgeNeutralityAcceptance({ project, curve, stable, user, nodeSubscriber }) {
  progress.liveAcceptance ||= {};
  let plan = progress.liveAcceptance.pledgeNeutralityPlan;
  if (!plan) {
    if (progress.steps["v2-pledge-neutrality"]?.txHash) {
      throw new Error("V2 pledge checkpoint exists without its acceptance plan");
    }
    const pledgeToken = tokenUnits("10000");
    const buyToken = tokenUnits("50000");
    const [supply, floorPrice, buyFeeRate, thetaBps] = await Promise.all([
      project.totalSupply(),
      project.floorPrice(),
      project.buyFeeRate(),
      project.floorAllocationBps()
    ]);
    const curveCost = await curve.buyCost(supply, buyToken, floorPrice);
    const fee = ceilRate(curveCost, buyFeeRate);
    const floorRelease = pledgeToken * floorPrice / TOKEN_WAD;
    const borrowed = floorRelease < curveCost ? floorRelease : curveCost;
    const userPay = curveCost - borrowed + fee;
    const thetaAllocation = curveCost * thetaBps / 10_000n;
    const baseline = buyToken * floorPrice / TOKEN_WAD;
    plan = {
      project: project.target,
      user: user.address,
      nodeSubscriber,
      pledgeToken: pledgeToken.toString(),
      buyToken: buyToken.toString(),
      supplyBefore: supply.toString(),
      floorPrice: floorPrice.toString(),
      curveCost: curveCost.toString(),
      fee: fee.toString(),
      borrowed: borrowed.toString(),
      userPay: userPay.toString(),
      floorRelease: floorRelease.toString(),
      floorAllocationBps: thetaBps.toString(),
      curveAllocation: (thetaAllocation > baseline ? thetaAllocation : baseline).toString()
    };
    progress.liveAcceptance.pledgeNeutralityPlan = plan;
    saveProgress();
  }

  const pledgeToken = BigInt(plan.pledgeToken);
  const buyToken = BigInt(plan.buyToken);
  const userPay = BigInt(plan.userPay);
  const pledgeApproval = await waitFor(
    "Approve V2 pledge-buy",
    "approve-v2-pledge-neutrality",
    () => stable.connect(user).approve(project.target, userPay)
  );
  let pledgeGas = progress.liveAcceptance.pledgeNeutralityGas;
  if (!pledgeGas) {
    if (progress.steps["v2-pledge-neutrality"]?.txHash) {
      throw new Error("V2 pledge checkpoint exists without its gas proof");
    }
    const connectedProject = project.connect(user);
    await connectedProject.pledgeBuy.staticCall(pledgeToken, buyToken, userPay, {
      gasLimit: EXPLICIT_ACCEPTANCE_GAS_LIMIT
    });
    let rawEstimate;
    let estimateError = null;
    try {
      rawEstimate = await connectedProject.pledgeBuy.estimateGas(
        pledgeToken,
        buyToken,
        userPay
      );
    } catch (error) {
      rawEstimate = conservativeEstimateFromError(error);
      if (rawEstimate === null) throw error;
      estimateError = "provider rejected a conservative estimate above the transaction gas cap";
    }
    pledgeGas = {
      rawEstimate: rawEstimate.toString(),
      estimateError,
      staticCallSucceeded: true,
      staticCallGasLimit: EXPLICIT_ACCEPTANCE_GAS_LIMIT.toString(),
      gasLimit: EXPLICIT_ACCEPTANCE_GAS_LIMIT.toString(),
      transactionGasCap: MAX_TRANSACTION_GAS.toString(),
      fallbackReason: rawEstimate >= MAX_TRANSACTION_GAS
        ? "provider estimate exceeded the EIP-7825 transaction cap; explicit 12,000,000 gas staticCall succeeded"
        : rawEstimate > EXPLICIT_ACCEPTANCE_GAS_LIMIT
          ? "provider estimate exceeded the explicit limit; explicit 12,000,000 gas staticCall succeeded"
          : "explicit 12,000,000 gas acceptance limit after successful staticCall"
    };
    progress.liveAcceptance.pledgeNeutralityGas = pledgeGas;
    saveProgress();
  }
  const pledgeTransaction = await waitFor(
    "Execute V2 pledge neutrality acceptance",
    "v2-pledge-neutrality",
    () => project.connect(user).pledgeBuy(pledgeToken, buyToken, userPay, {
      gasLimit: BigInt(pledgeGas.gasLimit)
    })
  );
  const pledgeReceipt = await user.provider.getTransactionReceipt(pledgeTransaction.txHash);
  const pledgeChainTransaction = await user.provider.getTransaction(pledgeTransaction.txHash);
  const pledgeEvent = parseEvent(pledgeReceipt, project, "PledgeCreated");
  const pledgeBlock = pledgeTransaction.blockNumber;
  const pledgeBeforeBlock = pledgeBlock - 1;
  const [
    floorPoolBefore,
    floorPoolAfter,
    debtBefore,
    debtAfter,
    supplyPledgedBefore,
    supplyPledgedAfter,
    reserveBefore,
    reserveAfter,
    feeFloorBps,
    feeNodeBps,
    feeIssuerBps,
    feePlatformBps,
    nodeClaimableBefore,
    nodeClaimableAfter
  ] = await Promise.all([
    project.floorPool({ blockTag: pledgeBeforeBlock }),
    project.floorPool({ blockTag: pledgeBlock }),
    project.totalPledgeDebt({ blockTag: pledgeBeforeBlock }),
    project.totalPledgeDebt({ blockTag: pledgeBlock }),
    project.supplyPledged({ blockTag: pledgeBeforeBlock }),
    project.supplyPledged({ blockTag: pledgeBlock }),
    project.reserveCash({ blockTag: pledgeBeforeBlock }),
    project.reserveCash({ blockTag: pledgeBlock }),
    project.feeFloorBps({ blockTag: pledgeBeforeBlock }),
    project.feeNodeBps({ blockTag: pledgeBeforeBlock }),
    project.feeIssuerBps({ blockTag: pledgeBeforeBlock }),
    project.feePlatformBps({ blockTag: pledgeBeforeBlock }),
    project.claimableFees(nodeSubscriber, { blockTag: pledgeBeforeBlock }),
    project.claimableFees(nodeSubscriber, { blockTag: pledgeBlock })
  ]);
  const fee = BigInt(plan.fee);
  const floorFeePart = fee * feeFloorBps / 10_000n;
  const nodeFeePart = fee * feeNodeBps / 10_000n;
  const curveAllocation = BigInt(plan.curveAllocation);
  const floorPoolDelta = floorPoolAfter - floorPoolBefore;
  const debtDelta = debtAfter - debtBefore;
  const accountedPoolBefore = floorPoolBefore + debtBefore;
  const accountedPoolAfter = floorPoolAfter + debtAfter;
  if (
    pledgeEvent.args.user.toLowerCase() !== user.address.toLowerCase() ||
    pledgeEvent.args.pledgedToken !== pledgeToken ||
    pledgeEvent.args.boughtToken !== buyToken ||
    pledgeEvent.args.borrowed !== BigInt(plan.borrowed) ||
    pledgeEvent.args.userPay !== userPay ||
    pledgeEvent.args.floorPrice !== BigInt(plan.floorPrice) ||
    BigInt(plan.borrowed) !== BigInt(plan.floorRelease) ||
    debtDelta !== BigInt(plan.borrowed) ||
    supplyPledgedAfter - supplyPledgedBefore !== pledgeToken ||
    feeFloorBps !== BigInt(DISTRIBUTION_POLICY.floorBps) ||
    feeNodeBps !== BigInt(DISTRIBUTION_POLICY.nodeBps) ||
    feeIssuerBps !== BigInt(DISTRIBUTION_POLICY.issuerBps) ||
    feePlatformBps !== BigInt(DISTRIBUTION_POLICY.platformBps) ||
    floorPoolDelta < curveAllocation + floorFeePart + nodeFeePart - BigInt(plan.floorRelease) - nodeFeePart ||
    floorPoolDelta > curveAllocation + floorFeePart + nodeFeePart - BigInt(plan.floorRelease) ||
    accountedPoolAfter - accountedPoolBefore !== floorPoolDelta + debtDelta ||
    floorPoolBefore > reserveBefore ||
    floorPoolAfter > reserveAfter ||
    reserveAfter <= reserveBefore ||
    !pledgeChainTransaction ||
    pledgeChainTransaction.gasLimit !== BigInt(pledgeGas.gasLimit) ||
    pledgeReceipt.gasUsed >= pledgeChainTransaction.gasLimit ||
    pledgeChainTransaction.gasLimit >= MAX_TRANSACTION_GAS
  ) {
    throw new Error("V2 pledge neutrality accounting evidence is inconsistent");
  }

  const positionBeforeUnpledge = await project.pledgePosition(user.address);
  const unlockCost = positionBeforeUnpledge.debt;
  const unpledgeApproval = await waitFor(
    "Approve full V2 unpledge repayment",
    "approve-v2-full-unpledge",
    () => stable.connect(user).approve(project.target, unlockCost)
  );
  const unpledgeTransaction = await waitFor(
    "Execute full V2 unpledge",
    "v2-full-unpledge",
    () => project.connect(user).unpledge(positionBeforeUnpledge.amount)
  );
  const unpledgeReceipt = await user.provider.getTransactionReceipt(unpledgeTransaction.txHash);
  const unpledgeEvent = parseEvent(unpledgeReceipt, project, "Unpledged");
  const unpledgeBlock = unpledgeTransaction.blockNumber;
  const [
    floorPoolAfterUnpledge,
    reserveAfterUnpledge,
    debtAfterUnpledge,
    supplyPledgedAfterUnpledge,
    finalPosition
  ] = await Promise.all([
    project.floorPool({ blockTag: unpledgeBlock }),
    project.reserveCash({ blockTag: unpledgeBlock }),
    project.totalPledgeDebt({ blockTag: unpledgeBlock }),
    project.supplyPledged({ blockTag: unpledgeBlock }),
    project.pledgePosition(user.address, { blockTag: unpledgeBlock })
  ]);
  if (
    unpledgeEvent.args.user.toLowerCase() !== user.address.toLowerCase() ||
    unpledgeEvent.args.tokenAmount !== positionBeforeUnpledge.amount ||
    unpledgeEvent.args.unlockCost !== unlockCost ||
    floorPoolAfterUnpledge - floorPoolAfter !== unlockCost ||
    reserveAfterUnpledge - reserveAfter !== unlockCost ||
    debtAfter - debtAfterUnpledge !== unlockCost ||
    supplyPledgedAfter - supplyPledgedAfterUnpledge !== positionBeforeUnpledge.amount ||
    floorPoolAfter + debtAfter !== floorPoolAfterUnpledge + debtAfterUnpledge ||
    floorPoolAfterUnpledge > reserveAfterUnpledge ||
    finalPosition.amount !== 0n ||
    finalPosition.debt !== 0n ||
    finalPosition.costBasis !== 0n ||
    debtAfterUnpledge !== debtBefore ||
    supplyPledgedAfterUnpledge !== supplyPledgedBefore
  ) {
    throw new Error("Full V2 unpledge did not restore a neutral, zeroed pledge position");
  }
  const pledgeCoreInvariants = await coreInvariantSnapshot(
    project,
    curve,
    pledgeBlock,
    "V2 pledge-buy"
  );
  const unpledgeCoreInvariants = await coreInvariantSnapshot(
    project,
    curve,
    unpledgeBlock,
    "V2 full unpledge"
  );

  const result = {
    ...plan,
    floorPoolBefore: floorPoolBefore.toString(),
    floorPoolAfterPledge: floorPoolAfter.toString(),
    floorPoolDelta: floorPoolDelta.toString(),
    reserveBefore: reserveBefore.toString(),
    reserveAfterPledge: reserveAfter.toString(),
    totalPledgeDebtBefore: debtBefore.toString(),
    totalPledgeDebtAfterPledge: debtAfter.toString(),
    supplyPledgedBefore: supplyPledgedBefore.toString(),
    supplyPledgedAfterPledge: supplyPledgedAfter.toString(),
    accountedPoolBefore: accountedPoolBefore.toString(),
    accountedPoolAfterPledge: accountedPoolAfter.toString(),
    floorFeePart: floorFeePart.toString(),
    nodeFeePart: nodeFeePart.toString(),
    nodeClaimableBefore: nodeClaimableBefore.toString(),
    nodeClaimableAfter: nodeClaimableAfter.toString(),
    positionBeforeUnpledge: {
      amount: positionBeforeUnpledge.amount.toString(),
      debt: positionBeforeUnpledge.debt.toString(),
      costBasis: positionBeforeUnpledge.costBasis.toString()
    },
    gas: {
      ...pledgeGas,
      gasUsed: pledgeReceipt.gasUsed.toString()
    },
    fullUnpledge: {
      unlockCost: unlockCost.toString(),
      floorPoolAfter: floorPoolAfterUnpledge.toString(),
      reserveCashAfter: reserveAfterUnpledge.toString(),
      totalPledgeDebtAfter: debtAfterUnpledge.toString(),
      supplyPledgedAfter: supplyPledgedAfterUnpledge.toString(),
      positionAfter: {
        amount: finalPosition.amount.toString(),
        debt: finalPosition.debt.toString(),
        costBasis: finalPosition.costBasis.toString()
      },
      coreInvariants: unpledgeCoreInvariants,
      approval: unpledgeApproval,
      transaction: unpledgeTransaction
    },
    feeSplit: {
      floorBps: Number(feeFloorBps),
      nodeBps: Number(feeNodeBps),
      issuerBps: Number(feeIssuerBps),
      platformBps: Number(feePlatformBps)
    },
    coreInvariants: pledgeCoreInvariants,
    approval: pledgeApproval,
    transaction: pledgeTransaction
  };
  progress.liveAcceptance.pledgeNeutrality = result;
  saveProgress();
  return result;
}

async function claimPlatformRevenueBatch({ multisig, stable, owner, approver, projects }) {
  progress.liveAcceptance ||= {};
  let plan = progress.liveAcceptance.platformRevenuePlan;
  const claims = projects.map((project) => ({
    project: project.target,
    claimFees: true,
    claimTaxes: false
  }));
  const data = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);

  if (!plan) {
    if (
      progress.steps["submit-platform-revenue-batch"]?.txHash ||
      progress.steps["approve-platform-revenue-batch"]?.txHash
    ) {
      throw new Error("Platform revenue checkpoint exists without its acceptance plan");
    }
    const feesBefore = [];
    const taxesBefore = [];
    for (const project of projects) {
      feesBefore.push(await project.claimableFees(multisig.target));
      taxesBefore.push(await project.claimableTaxes(multisig.target));
    }
    if (feesBefore.some((amount) => amount === 0n) || taxesBefore.some((amount) => amount !== 0n)) {
      throw new Error("Both live acceptance Projects must have fees and no taxes before aggregation");
    }
    const block = await owner.provider.getBlock("latest");
    const transactionCountBeforeSubmit = await multisig.transactionCount();
    const revenueRecipient = await multisig.revenueRecipient();
    const submitEstimate = await multisig.connect(owner).submit.estimateGas(multisig.target, 0, data);
    const submitGasLimit = dynamicGasLimit(submitEstimate, block.gasLimit);
    plan = {
      transactionCountBeforeSubmit: transactionCountBeforeSubmit.toString(),
      claims,
      calldata: data,
      calldataHash: ethers.keccak256(data),
      feesBefore: feesBefore.map(String),
      taxesBefore: taxesBefore.map(String),
      revenueRecipient,
      multisigStableBefore: (await stable.balanceOf(multisig.target)).toString(),
      recipientStableBefore: (await stable.balanceOf(revenueRecipient)).toString(),
      submitGasEstimate: submitEstimate.toString(),
      submitGasLimit: submitGasLimit.toString(),
      blockGasLimit: block.gasLimit.toString()
    };
    progress.liveAcceptance.platformRevenuePlan = plan;
    saveProgress();
  }
  if (
    plan.calldata.toLowerCase() !== data.toLowerCase() ||
    plan.claims.length !== claims.length ||
    plan.claims.some((claim, index) =>
      claim.project.toLowerCase() !== claims[index].project.toLowerCase()
    )
  ) {
    throw new Error("Platform revenue checkpoint claims do not match this deployment");
  }

  const submit = await waitFor(
    "Submit aggregated platform revenue claim",
    "submit-platform-revenue-batch",
    () =>
      multisig.connect(owner).submit(multisig.target, 0, data, {
        gasLimit: BigInt(plan.submitGasLimit)
      })
  );
  const submitReceipt = await owner.provider.getTransactionReceipt(submit.txHash);
  const submitted = parseEvent(submitReceipt, multisig, "TransactionSubmitted");
  const transactionId = submitted.args.transactionId;
  if (plan.transactionId && BigInt(plan.transactionId) !== transactionId) {
    throw new Error("Platform revenue submit event does not match its recovered transaction id");
  }
  if (!plan.transactionId) {
    plan.transactionId = transactionId.toString();
    progress.liveAcceptance.platformRevenuePlan = plan;
    saveProgress();
  }
  const pending = await multisig.transactions(transactionId);
  const approvalCheckpointExists = Boolean(
    progress.steps["approve-platform-revenue-batch"]?.txHash
  );
  if (
    submitted.args.proposer.toLowerCase() !== owner.address.toLowerCase() ||
    submitted.args.target.toLowerCase() !== multisig.target.toLowerCase() ||
    submitted.args.value !== 0n ||
    submitted.args.data.toLowerCase() !== data.toLowerCase() ||
    pending.target.toLowerCase() !== multisig.target.toLowerCase() ||
    pending.value !== 0n ||
    pending.data.toLowerCase() !== data.toLowerCase() ||
    (!approvalCheckpointExists &&
      (pending.approvalCount !== 1n || pending.executed)) ||
    (approvalCheckpointExists &&
      (pending.approvalCount !== 2n || !pending.executed))
  ) {
    throw new Error("Platform revenue multisig submission evidence is invalid");
  }

  if (!plan.approveGasLimit) {
    const block = await approver.provider.getBlock("latest");
    const estimate = await multisig.connect(approver).approve.estimateGas(transactionId);
    plan.approveGasEstimate = estimate.toString();
    plan.approveGasLimit = dynamicGasLimit(estimate, block.gasLimit).toString();
    progress.liveAcceptance.platformRevenuePlan = plan;
    saveProgress();
  }
  const approve = await waitFor(
    "UserA approve and execute aggregated platform revenue claim",
    "approve-platform-revenue-batch",
    () =>
      multisig.connect(approver).approve(transactionId, {
        gasLimit: BigInt(plan.approveGasLimit)
      })
  );
  const approveReceipt = await approver.provider.getTransactionReceipt(approve.txHash);
  const executed = await multisig.transactions(transactionId);
  const processed = parseEvents(
    approveReceipt,
    multisig,
    "PlatformRevenueClaimProcessed"
  );
  const completed = parseEvent(approveReceipt, multisig, "PlatformRevenueBatchCompleted");
  const executedEvent = parseEvent(approveReceipt, multisig, "TransactionExecuted");
  const forwarded = parseEvents(approveReceipt, multisig, "PlatformRevenueForwarded");
  const feesClaimed = projects.map((project) =>
    parseEvent(approveReceipt, project, "FeesClaimed")
  );
  const feesAfter = [];
  const taxesAfter = [];
  for (const project of projects) {
    feesAfter.push(await project.claimableFees(multisig.target));
    taxesAfter.push(await project.claimableTaxes(multisig.target));
  }
  const multisigStableAfter = await stable.balanceOf(multisig.target);
  const recipientStableAfter = await stable.balanceOf(plan.revenueRecipient);
  const expectedDelta = plan.feesBefore.reduce((sum, amount) => sum + BigInt(amount), 0n);
  if (
    !executed.executed ||
    executed.approvalCount !== 2n ||
    !(await multisig.approvedBy(transactionId, owner.address)) ||
    !(await multisig.approvedBy(transactionId, approver.address)) ||
    processed.length !== projects.length ||
    processed.some((event, index) =>
      event.args.claimIndex !== BigInt(index) ||
      event.args.project.toLowerCase() !== projects[index].target.toLowerCase() ||
      event.args.revenueType !== 0n ||
      event.args.success !== true
    ) ||
    completed.args.requestedClaims !== BigInt(projects.length) ||
    completed.args.successfulClaims !== BigInt(projects.length) ||
    completed.args.failedClaims !== 0n ||
    executedEvent.args.transactionId !== transactionId ||
    (await multisig.revenueRecipient()).toLowerCase() !== plan.revenueRecipient.toLowerCase() ||
    forwarded.length !== projects.length ||
    forwarded.some((event, index) =>
      event.args.project.toLowerCase() !== projects[index].target.toLowerCase() ||
      event.args.token.toLowerCase() !== stable.target.toLowerCase() ||
      event.args.recipient.toLowerCase() !== plan.revenueRecipient.toLowerCase() ||
      event.args.revenueType !== 0n ||
      event.args.amount !== BigInt(plan.feesBefore[index])
    ) ||
    feesClaimed.some((event, index) =>
      event.args.user.toLowerCase() !== multisig.target.toLowerCase() ||
      event.args.amount !== BigInt(plan.feesBefore[index])
    ) ||
    feesAfter.some((amount) => amount !== 0n) ||
    taxesAfter.some((amount) => amount !== 0n) ||
    multisigStableAfter !== BigInt(plan.multisigStableBefore) ||
    recipientStableAfter - BigInt(plan.recipientStableBefore) !== expectedDelta
  ) {
    throw new Error("Aggregated platform revenue acceptance evidence is invalid");
  }

  return {
    transactionId: plan.transactionId,
    proposer: owner.address,
    approver: approver.address,
    claims,
    calldata: data,
    calldataHash: plan.calldataHash,
    feesBefore: plan.feesBefore,
    taxesBefore: plan.taxesBefore,
    feesAfter: feesAfter.map(String),
    taxesAfter: taxesAfter.map(String),
    revenueRecipient: plan.revenueRecipient,
    multisigStableBefore: plan.multisigStableBefore,
    multisigStableAfter: multisigStableAfter.toString(),
    recipientStableBefore: plan.recipientStableBefore,
    recipientStableAfter: recipientStableAfter.toString(),
    expectedStableDelta: expectedDelta.toString(),
    actualStableDelta: (recipientStableAfter - BigInt(plan.recipientStableBefore)).toString(),
    requestedClaims: projects.length,
    successfulClaims: projects.length,
    failedClaims: 0,
    submitGasEstimate: plan.submitGasEstimate,
    submitGasLimit: plan.submitGasLimit,
    approveGasEstimate: plan.approveGasEstimate,
    approveGasLimit: plan.approveGasLimit,
    submit,
    approve
  };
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
  const revenueRecipient = users[3].address;
  const multisig = await deployContract(
    "PlatformMultisig",
    owner,
    [[owner.address, users[0].address, users[1].address], 2, revenueRecipient]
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

  const productionCurve = canonicalCurve(ethers);
  const curveParamsHash = productionCurve.paramsHash;
  const curveDeployment = await deployProductionCurve(
    registry.contract,
    owner,
    curveParamsHash,
    productionCurve
  );
  const curveAddress = curveDeployment.curveAddress;
  const curve = curveDeployment.table;
  const curvePointsHash = await curve.pointsHash();
  const expectedCurvePointsHash = productionCurve.pointsHash;
  if (
    curvePointsHash !== expectedCurvePointsHash ||
    (await curve.paramsHash()) !== curveParamsHash ||
    !(await curve.finalized()) ||
    !(await curve.productionTable()) ||
    (await curve.pointCount()) !== BigInt(CURVE_POINT_COUNT) ||
    (await curve.rawPriceAtSupply(productionCurve.anchors.x1)) !==
      productionCurve.anchors.priceAtX1 ||
    (await curve.rawPriceAtSupply(productionCurve.anchors.x2)) !==
      productionCurve.anchors.priceAtX2 ||
    (await curve.rawPriceAtSupply(productionCurve.anchors.sRef)) !==
      productionCurve.anchors.priceAtSRef
  ) {
    throw new Error("Sepolia V2 production curve exact commitments or anchors mismatch");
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
    graduationVolumeWindow: 30,
    graduationTurnoverThresholdBps: 1_000
  };
  const configureTier = await waitFor(
    "Configure Sepolia V2 production scale tier",
    "configure-sepolia-v2-production-scale-tier",
    () =>
      platformContract.setScaleTier(
        scaleTier,
        curveAddress,
        adapterAddress,
        productionCurve.params.fOpen,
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
        timeConfig.graduationTurnoverThresholdBps,
        curveParamsHash,
        curvePointsHash,
        true
      )
  );
  const configureEconomicPolicy = await waitFor(
    "Configure Sepolia V2 tier economic policy",
    "configure-sepolia-v2-economic-policy",
    () => platformContract.setTierEconomicPolicy(
      scaleTier,
      ECONOMIC_POLICY.buyFeeRate,
      ECONOMIC_POLICY.sellFeeRate,
      ECONOMIC_POLICY.profitTaxRate
    )
  );
  const distributionLabel = "Configure Sepolia V2 tier distribution policy";
  const distributionStepKey = "configure-sepolia-v2-distribution-policy";
  const distributionData = platformContract.interface.encodeFunctionData(
    "setTierDistributionPolicy",
    [
      scaleTier,
      DISTRIBUTION_POLICY.floorBps,
      DISTRIBUTION_POLICY.nodeBps,
      DISTRIBUTION_POLICY.issuerBps,
      DISTRIBUTION_POLICY.platformBps
    ]
  );
  const versionBeforeDistribution = await platformContract.scaleTierVersion(scaleTier);
  const distributionBefore = await platformContract.tierDistributionPolicy(scaleTier);
  const distributionMatches =
    distributionBefore.floorBps === BigInt(DISTRIBUTION_POLICY.floorBps) &&
    distributionBefore.nodeBps === BigInt(DISTRIBUTION_POLICY.nodeBps) &&
    distributionBefore.issuerBps === BigInt(DISTRIBUTION_POLICY.issuerBps) &&
    distributionBefore.platformBps === BigInt(DISTRIBUTION_POLICY.platformBps);
  let configureDistributionPolicy;
  if (versionBeforeDistribution === 3n && distributionMatches) {
    configureDistributionPolicy = await recoverConfirmedCall(
      distributionLabel,
      distributionStepKey,
      platformContract.target,
      distributionData,
      configureEconomicPolicy.blockNumber
    );
    if (!configureDistributionPolicy) {
      throw new Error("Configured Tier distribution transaction could not be recovered");
    }
  } else if (versionBeforeDistribution === 2n && distributionMatches) {
    await assertNoPendingDeploymentTransaction(owner, distributionLabel);
    configureDistributionPolicy = await waitFor(
      distributionLabel,
      distributionStepKey,
      () => platformContract.setTierDistributionPolicy(
        scaleTier,
        DISTRIBUTION_POLICY.floorBps,
        DISTRIBUTION_POLICY.nodeBps,
        DISTRIBUTION_POLICY.issuerBps,
        DISTRIBUTION_POLICY.platformBps
      )
    );
  } else {
    throw new Error("Sepolia Tier distribution state is inconsistent with the release checkpoint");
  }
  const configuredPolicy = await platformContract.tierEconomicPolicy(scaleTier);
  const configuredDistribution = await platformContract.tierDistributionPolicy(scaleTier);
  const configuredTierVersion = await platformContract.scaleTierVersion(scaleTier);
  if (
    configuredPolicy.buyFeeRate !== BigInt(ECONOMIC_POLICY.buyFeeRate) ||
    configuredPolicy.sellFeeRate !== BigInt(ECONOMIC_POLICY.sellFeeRate) ||
    configuredPolicy.profitTaxRate !== BigInt(ECONOMIC_POLICY.profitTaxRate) ||
    configuredDistribution.floorBps !== BigInt(DISTRIBUTION_POLICY.floorBps) ||
    configuredDistribution.nodeBps !== BigInt(DISTRIBUTION_POLICY.nodeBps) ||
    configuredDistribution.issuerBps !== BigInt(DISTRIBUTION_POLICY.issuerBps) ||
    configuredDistribution.platformBps !== BigInt(DISTRIBUTION_POLICY.platformBps) ||
    configuredTierVersion !== 3n
  ) {
    throw new Error("Sepolia V2 Tier economic/distribution policy or version is invalid");
  }
  const nonAdminEconomicPolicyProof = await proveNonAdminEconomicPolicyRejected(
    platformContract,
    users[0],
    scaleTier
  );
  const nonAdminDistributionPolicyProof = await proveNonAdminDistributionPolicyRejected(
    platformContract,
    users[0],
    scaleTier
  );
  const invalidIssuerSplitSumProof = await proveInvalidIssuerSplitSumRejected(
    platformContract,
    owner,
    scaleTier,
    creationFee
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
    creationFee,
    PROJECT_CONFIGS.SXSN
  );
  const tradingProject = await createProject(
    platformContract,
    owner,
    stable.contract,
    "SXSG",
    "SeedX Sepolia Graduate",
    scaleTier,
    creationFee,
    PROJECT_CONFIGS.SXSG
  );
  const revenueProject = await createProject(
    platformContract,
    owner,
    stable.contract,
    "SXSR",
    "SeedX Sepolia Revenue",
    scaleTier,
    creationFee,
    PROJECT_CONFIGS.SXSR
  );
  const nonTargetNodeRaiseProof = await proveNonTargetNodeRaiseRejected(
    platformContract,
    owner,
    scaleTier,
    creationFee
  );
  const nodeSale = await ethers.getContractAt("SeedXProject", nodeSaleProject.address, owner);
  const trading = await ethers.getContractAt("SeedXProject", tradingProject.address, owner);
  const revenue = await ethers.getContractAt("SeedXProject", revenueProject.address, owner);
  const projectPolicies = {
    SXSN: await projectEconomicPolicy(nodeSale, PROJECT_CONFIGS.SXSN, "SXSN"),
    SXSG: await projectEconomicPolicy(trading, PROJECT_CONFIGS.SXSG, "SXSG"),
    SXSR: await projectEconomicPolicy(revenue, PROJECT_CONFIGS.SXSR, "SXSR")
  };
  const issuerCustomSplitAcceptance = {
    symbol: "SXSN",
    project: nodeSaleProject.address,
    creationTxHash: nodeSaleProject.creation.txHash,
    creationBlockNumber: nodeSaleProject.creation.blockNumber,
    requested: {
      feeNodeBps: PROJECT_CONFIGS.SXSN.feeNodeBps,
      feeIssuerBps: PROJECT_CONFIGS.SXSN.feeIssuerBps,
      taxNodeBps: PROJECT_CONFIGS.SXSN.taxNodeBps,
      taxIssuerBps: PROJECT_CONFIGS.SXSN.taxIssuerBps
    },
    snapshot: projectPolicies.SXSN
  };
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
  const revenueNodeSubscriber = users[3];
  const approveRevenueNodes = await waitFor(
    "UserD approve SXSR node subscription",
    "userd-approve-sxsr-node-subscription",
    () => stable.contract.connect(revenueNodeSubscriber).approve(revenueProject.address, usd6("30000"))
  );
  const subscribeRevenueNodesInitial = await waitFor(
    "UserD subscribe first 100 SXSR nodes",
    "userd-subscribe-first-100-sxsr-nodes",
    () => revenue.connect(revenueNodeSubscriber).subscribeNode(100)
  );
  const subscribeRevenueNodes = await waitFor(
    "UserD subscribe final 100 SXSR nodes and start trading",
    "userd-subscribe-final-100-sxsr-nodes",
    () => revenue.connect(revenueNodeSubscriber).subscribeNode(100)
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
    () => stable.contract.connect(userB).approve(tradingProject.address, usd6(LIVE_ACCEPTANCE_BUY))
  );
  const sxsgTrade = await buyWithDynamicGas({
    label: "UserB buy 1000 USDGTest of SXSG",
    stepKey: "userb-buy-sxsg-pre-graduation",
    evidenceKey: "sxsg",
    project: trading,
    curve,
    stable: stable.contract,
    buyer: userB,
    cashIn: usd6(LIVE_ACCEPTANCE_BUY)
  });
  if ((await stable.contract.allowance(userB.address, tradingProject.address)) !== 0n) {
    throw new Error("UserB pre-graduation trade allowance was not fully consumed");
  }
  const boughtBalance = await trading.balanceOf(userB.address);

  const userC = users[2];
  const approveRevenueTrade = await waitFor(
    "UserC approve USDGTest SXSR trading",
    "userc-approve-usdgtest-sxsr-trading",
    () => stable.contract.connect(userC).approve(revenueProject.address, usd6(LIVE_ACCEPTANCE_BUY))
  );
  const sxsrTrade = await buyWithDynamicGas({
    label: "UserC buy 1000 USDGTest of SXSR",
    stepKey: "userc-buy-sxsr-live-acceptance",
    evidenceKey: "sxsr",
    project: revenue,
    curve,
    stable: stable.contract,
    buyer: userC,
    cashIn: usd6(LIVE_ACCEPTANCE_BUY)
  });
  if ((await stable.contract.allowance(userC.address, revenueProject.address)) !== 0n) {
    throw new Error("UserC SXSR trade allowance was not fully consumed");
  }

  const thetaBuy = await runThetaBuyAcceptance({
    project: revenue,
    curve,
    stable: stable.contract,
    buyer: userC,
    nodeSubscriber: revenueNodeSubscriber.address
  });
  const pledgeNeutrality = await runPledgeNeutralityAcceptance({
    project: revenue,
    curve,
    stable: stable.contract,
    user: userC,
    nodeSubscriber: revenueNodeSubscriber.address
  });

  const platformRevenueBatch = await claimPlatformRevenueBatch({
    multisig: multisig.contract,
    stable: stable.contract,
    owner,
    approver: users[0],
    projects: [trading, revenue]
  });
  progress.liveAcceptance.completed = {
    nonTargetNodeRaiseProof,
    nonAdminEconomicPolicyProof,
    nonAdminDistributionPolicyProof,
    issuerCustomSplitAcceptance,
    invalidIssuerSplitSumProof,
    thetaBuy,
    pledgeNeutrality,
    projectPolicies,
    sxsgTrade,
    sxsrTrade,
    platformRevenueBatch
  };
  saveProgress();

  if (await nodeSale.projectState() !== 0n) throw new Error("SXSN is not in NodeSale");
  if (await trading.projectState() !== 2n) throw new Error("SXSG is not in Trading");
  if (await revenue.projectState() !== 2n) throw new Error("SXSR is not in Trading");
  if (
    (await nodeSale.nodeCount()) !== 100n ||
    (await nodeSale.nodePrice()) !== usd6("300") ||
    (await nodeSale.maxNodesPerAddress()) !== 100n ||
    (await trading.nodeCount()) !== 150n ||
    (await trading.nodePrice()) !== usd6("200") ||
    (await trading.maxNodesPerAddress()) !== 150n ||
    (await revenue.nodeCount()) !== 200n ||
    (await revenue.nodePrice()) !== usd6("150") ||
    (await revenue.maxNodesPerAddress()) !== 200n ||
    (await revenue.nodeSoldBy(revenueNodeSubscriber.address)) !== 200n
  ) {
    throw new Error("Sepolia 100x300, 150x200 or 200x150 Project evidence mismatch");
  }
  if (await platformContract.stableDecimals() !== 6n) throw new Error("Platform stable decimals mismatch");
  if (await platformContract.graduationVenue() !== 1n) throw new Error("Platform graduation venue mismatch");

  const dependencyCodeHashes = await adapter.dependencyCodeHashes();
  const officialUniswapV4CodeHashes = {};
  for (const [label, address] of Object.entries(OFFICIAL_UNISWAP_V4)) {
    officialUniswapV4CodeHashes[label] = ethers.keccak256(
      await provider.getCode(address)
    );
  }
  const protocolVersion = protocolVersionFor(sourceBundleHash);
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
      liveAcceptanceVerified: true,
      curveV2AcceptanceVerified: true,
      economicPolicyVerified: true,
      distributionPolicyVerified: true,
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
      initialRevenueRecipient: revenueRecipient,
      revenueRecipientAtAcceptance: platformRevenueBatch.revenueRecipient,
      platformAdmin: owner.address,
      creationFeeAdmin: multisig.address,
      multisigSigners: [owner.address, users[0].address, users[1].address],
      multisigThreshold: 2
    },
    deployer: {
      owner: owner.address,
      platformPayout: multisig.address,
      initialRevenueRecipient: revenueRecipient,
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
      demoGraduationProjectSXSG: tradingProject.address,
      demoTradingRevenueProjectSXSR: revenueProject.address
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
      curveModel: CURVE_MODEL,
      curvePointCount: CURVE_POINT_COUNT,
      curveProductionTable: true,
      curveShoulderIntervals: CURVE_POINT_COUNT - 3,
      curveTokenUnit: TOKEN_WAD.toString(),
      curveStableUnit: (10n ** 6n).toString(),
      curveParameters: Object.fromEntries(
        Object.entries(productionCurve.params).map(([key, value]) => [key, value.toString()])
      ),
      curveAnchors: Object.fromEntries(
        Object.entries(productionCurve.anchors).map(([key, value]) => [key, value.toString()])
      ),
      floorAllocationBps: FLOOR_ALLOCATION_BPS,
      ratchetThresholdBps: RATCHET_THRESHOLD_BPS,
      fOpen: productionCurve.params.fOpen.toString(),
      tierVersion: Number(configuredTierVersion),
      tierVersions: {
        scaleTier: 1,
        economicPolicy: 2,
        distributionPolicy: 3
      },
      economicPolicy: {
        ...ECONOMIC_POLICY
      },
      distributionPolicy: {
        ...DISTRIBUTION_POLICY
      },
      nodeCount: 150,
      nodePrice: usd6("200").toString(),
      maxNodesPerAddress: 150,
      nodeSubscriber: nodeSubscriber.address,
      revenueNodeSubscriber: revenueNodeSubscriber.address,
      projectConfigs: {
        SXSN: {
          nodeCount: PROJECT_CONFIGS.SXSN.nodeCount,
          nodePrice: usd6(PROJECT_CONFIGS.SXSN.nodePrice).toString(),
          maxNodesPerAddress: PROJECT_CONFIGS.SXSN.maxNodesPerAddress,
          feeNodeBps: PROJECT_CONFIGS.SXSN.feeNodeBps,
          feeIssuerBps: PROJECT_CONFIGS.SXSN.feeIssuerBps,
          taxNodeBps: PROJECT_CONFIGS.SXSN.taxNodeBps,
          taxIssuerBps: PROJECT_CONFIGS.SXSN.taxIssuerBps
        },
        SXSG: {
          nodeCount: PROJECT_CONFIGS.SXSG.nodeCount,
          nodePrice: usd6(PROJECT_CONFIGS.SXSG.nodePrice).toString(),
          maxNodesPerAddress: PROJECT_CONFIGS.SXSG.maxNodesPerAddress,
          feeNodeBps: PROJECT_CONFIGS.SXSG.feeNodeBps,
          feeIssuerBps: PROJECT_CONFIGS.SXSG.feeIssuerBps,
          taxNodeBps: PROJECT_CONFIGS.SXSG.taxNodeBps,
          taxIssuerBps: PROJECT_CONFIGS.SXSG.taxIssuerBps
        },
        SXSR: {
          nodeCount: PROJECT_CONFIGS.SXSR.nodeCount,
          nodePrice: usd6(PROJECT_CONFIGS.SXSR.nodePrice).toString(),
          maxNodesPerAddress: PROJECT_CONFIGS.SXSR.maxNodesPerAddress,
          feeNodeBps: PROJECT_CONFIGS.SXSR.feeNodeBps,
          feeIssuerBps: PROJECT_CONFIGS.SXSR.feeIssuerBps,
          taxNodeBps: PROJECT_CONFIGS.SXSR.taxNodeBps,
          taxIssuerBps: PROJECT_CONFIGS.SXSR.taxIssuerBps
        }
      },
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
      revenueProjectState: Number(await revenue.projectState()),
      contractFixes: {
        config: progress.contractFixes.config,
        vesting: progress.contractFixes.vesting
      },
      preGraduationTrade: {
        buyCashIn: usd6(LIVE_ACCEPTANCE_BUY).toString(),
        userBTokenBalance: boughtBalance.toString()
      },
      localTestEvidence: {
        ratchet: RATCHET_LOCAL_TEST_EVIDENCE,
        distributionGovernance: DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE
      },
      liveAcceptance: progress.liveAcceptance.completed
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
      configureEconomicPolicy,
      configureDistributionPolicy,
      mintUsdGTest: mintReceipts,
      createNodeSaleProject: nodeSaleProject,
      createGraduationProject: tradingProject,
      createRevenueProject: revenueProject,
      approveNodes,
      subscribeNodesInitial,
      subscribeNodes,
      revenueNodeSale: {
        approveNodes: approveRevenueNodes,
        subscribeNodesInitial: subscribeRevenueNodesInitial,
        subscribeNodes: subscribeRevenueNodes
      },
      contractFixes: {
        partialNodeUnlock: partialUnlock
      },
      preGraduationTrade: { approveTrade, buy: sxsgTrade.transaction },
      liveAcceptance: {
        approveRevenueTrade,
        revenueTrade: sxsrTrade.transaction,
        thetaBuy: {
          approval: thetaBuy.approval,
          transaction: thetaBuy.transaction
        },
        pledgeNeutrality: {
          approval: pledgeNeutrality.approval,
          transaction: pledgeNeutrality.transaction,
          fullUnpledgeApproval: pledgeNeutrality.fullUnpledge.approval,
          fullUnpledge: pledgeNeutrality.fullUnpledge.transaction
        },
        platformRevenueBatch: {
          submit: platformRevenueBatch.submit,
          approve: platformRevenueBatch.approve
        }
      }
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
