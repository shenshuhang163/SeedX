const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const {
  MAINNET_CONFIG,
  writePublicJson
} = require("./robinhood-mainnet-deployment");

const V4_SWAP_COMMAND = "0x10";
const V4_ACTIONS = "0x060c0f";
const V4_SWAP_GAS_LIMIT = 12_000_000n;
const LOCAL_NATIVE_BALANCE = ethers.parseEther("100");
const FORK_HARNESS_FILES = Object.freeze([
  "scripts/run-robinhood-mainnet-fork-e2e.js",
  "scripts/test-robinhood-mainnet-fork-e2e.js",
  "scripts/lib/robinhood-mainnet-fork-e2e.js"
]);

const ERC20_ABI = [
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner,address spender) view returns (uint256)",
  "function approve(address spender,uint256 amount) returns (bool)",
  "function transfer(address to,uint256 amount) returns (bool)"
];
const PERMIT2_ABI = [
  "function approve(address token,address spender,uint160 amount,uint48 expiration)",
  "function allowance(address owner,address token,address spender) view returns (uint160 amount,uint48 expiration,uint48 nonce)"
];
const POSITION_MANAGER_ABI = [
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)"
];
const STATE_VIEW_ABI = [
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96,int24 tick,uint24 protocolFee,uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)"
];
const QUOTER_ABI = [
  "function quoteExactInputSingle(((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData) params) returns (uint256 amountOut,uint256 gasEstimate)"
];
const UNIVERSAL_ROUTER_ABI = [
  "function execute(bytes commands,bytes[] inputs,uint256 deadline) payable"
];

function computeForkHarnessHash(root = path.join(__dirname, "..", "..")) {
  const hash = crypto.createHash("sha256");
  for (const relative of FORK_HARNESS_FILES) {
    const content = fs.readFileSync(path.join(root, relative));
    hash.update(`${relative.length}:${relative}:${content.length}:`);
    hash.update(content);
  }
  return `0x${hash.digest("hex")}`;
}

function json(value) {
  return JSON.stringify(
    value,
    (_key, item) => (typeof item === "bigint" ? item.toString() : item),
    2
  );
}

function sanitizeError(error) {
  return String(error?.stack || error?.message || error)
    .replace(/https?:\/\/[^\s)'"\]]+/gi, "[redacted-url]")
    .replace(/wss?:\/\/[^\s)'"\]]+/gi, "[redacted-url]")
    .slice(0, 8_000);
}

function parseEvent(receipt, contract, eventName) {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== contract.target.toLowerCase()) continue;
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === eventName) return parsed;
    } catch {
      // Ignore logs emitted by nested calls.
    }
  }
  throw new Error(`${eventName} event missing from ${receipt.hash}`);
}

function findEvent(receipt, contract, eventName) {
  try {
    return parseEvent(receipt, contract, eventName);
  } catch {
    return null;
  }
}

async function sendAndRecord(evidence, label, transactionPromise) {
  const transaction = await transactionPromise;
  const receipt = await transaction.wait();
  if (!receipt || receipt.status !== 1) {
    throw new Error(`${label} did not produce a successful receipt`);
  }
  const record = {
    label,
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    from: transaction.from,
    to: transaction.to
  };
  evidence.transactions.push(record);
  evidence.totalLifecycleGasUsed = (
    BigInt(evidence.totalLifecycleGasUsed || 0) + receipt.gasUsed
  ).toString();
  return { transaction, receipt, record };
}

async function impersonate(hre, address, balance = LOCAL_NATIVE_BALANCE) {
  const normalized = ethers.getAddress(address);
  await hre.network.provider.send("hardhat_impersonateAccount", [normalized]);
  await hre.network.provider.send("hardhat_setBalance", [
    normalized,
    ethers.toQuantity(balance)
  ]);
  return hre.ethers.getSigner(normalized);
}

async function setNextTimestamp(hre, timestamp) {
  const latest = await hre.ethers.provider.getBlock("latest");
  const target = Math.max(Number(timestamp), latest.timestamp + 1);
  await hre.network.provider.send("evm_setNextBlockTimestamp", [target]);
  await hre.network.provider.send("evm_mine");
  return target;
}

function poolKey(projectAddress, stableAddress, hookAddress) {
  const [currency0, currency1] =
    BigInt(projectAddress) < BigInt(stableAddress)
      ? [projectAddress, stableAddress]
      : [stableAddress, projectAddress];
  return {
    currency0,
    currency1,
    fee: MAINNET_CONFIG.platform.poolFee,
    tickSpacing: MAINNET_CONFIG.platform.tickSpacing,
    hooks: hookAddress
  };
}

function poolIdFor(key) {
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["tuple(address,address,uint24,int24,address)"],
      [[key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]]
    )
  );
}

async function exactInputSwap({
  evidence,
  label,
  signer,
  tokenIn,
  tokenOut,
  key,
  amountIn,
  quoter,
  permit2,
  router
}) {
  const latest = await signer.provider.getBlock("latest");
  const deadline = latest.timestamp + 20 * 60;
  const zeroForOne =
    tokenIn.target.toLowerCase() === key.currency0.toLowerCase();
  const quote = await quoter.quoteExactInputSingle.staticCall({
    poolKey: key,
    zeroForOne,
    exactAmount: amountIn,
    hookData: "0x"
  });
  const quotedOut = quote.amountOut;
  const minimumOut = quotedOut * 99n / 100n;
  if (quotedOut === 0n || minimumOut === 0n) {
    throw new Error(`${label} returned a zero quote`);
  }

  const inputBefore = await tokenIn.balanceOf(signer.address);
  const outputBefore = await tokenOut.balanceOf(signer.address);
  await sendAndRecord(
    evidence,
    `${label}: approve token to Permit2`,
    tokenIn.connect(signer).approve(permit2.target, amountIn)
  );
  await sendAndRecord(
    evidence,
    `${label}: approve UniversalRouter in Permit2`,
    permit2
      .connect(signer)
      .approve(tokenIn.target, router.target, amountIn, deadline)
  );

  const coder = ethers.AbiCoder.defaultAbiCoder();
  const exactInput = coder.encode(
    [
      "tuple(tuple(address,address,uint24,int24,address),bool,uint128,uint128,uint256,bytes)"
    ],
    [
      [
        [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
        zeroForOne,
        amountIn,
        minimumOut,
        0,
        "0x"
      ]
    ]
  );
  const settleAll = coder.encode(["address", "uint256"], [tokenIn.target, amountIn]);
  const takeAll = coder.encode(["address", "uint256"], [tokenOut.target, minimumOut]);
  const v4SwapInput = coder.encode(
    ["bytes", "bytes[]"],
    [V4_ACTIONS, [exactInput, settleAll, takeAll]]
  );
  await router
    .connect(signer)
    .execute.staticCall(V4_SWAP_COMMAND, [v4SwapInput], deadline, {
      gasLimit: V4_SWAP_GAS_LIMIT
    });
  const execution = await sendAndRecord(
    evidence,
    label,
    router.connect(signer).execute(V4_SWAP_COMMAND, [v4SwapInput], deadline, {
      gasLimit: V4_SWAP_GAS_LIMIT
    })
  );

  const inputAfter = await tokenIn.balanceOf(signer.address);
  const outputAfter = await tokenOut.balanceOf(signer.address);
  const actualInput = inputBefore - inputAfter;
  const actualOutput = outputAfter - outputBefore;
  const erc20Allowance = await tokenIn.allowance(signer.address, permit2.target);
  const permitAllowance = await permit2.allowance(
    signer.address,
    tokenIn.target,
    router.target
  );
  if (
    actualInput !== amountIn ||
    actualOutput < minimumOut ||
    erc20Allowance !== 0n ||
    permitAllowance.amount !== 0n
  ) {
    throw new Error(`${label} balance or post-swap allowance invariant failed`);
  }
  return {
    quote: quotedOut.toString(),
    minimumOut: minimumOut.toString(),
    actualInput: actualInput.toString(),
    actualOutput: actualOutput.toString(),
    zeroForOne,
    routerEncoding: "v2.1.1-minHopPriceX36=0",
    routePreflight: "static-call-passed",
    txHash: execution.receipt.hash,
    gasUsed: execution.receipt.gasUsed.toString(),
    allowancesAfter: {
      tokenToPermit2: erc20Allowance.toString(),
      permit2ToRouter: permitAllowance.amount.toString()
    }
  };
}

function deploymentGasSummary(manifest) {
  const records = [];
  const seen = new Set();
  const visit = (value, location) => {
    if (!value || typeof value !== "object") return;
    if (
      typeof value.txHash === "string" &&
      value.receipt &&
      value.receipt.gasUsed != null &&
      !seen.has(value.txHash.toLowerCase())
    ) {
      seen.add(value.txHash.toLowerCase());
      records.push({
        path: location,
        step: value.step || null,
        label: value.label || null,
        txHash: value.txHash,
        from: value.from || null,
        nonce: value.nonce ?? null,
        gasUsed: String(value.receipt.gasUsed),
        gasPlan: value.gas ? {
          estimationSource: value.gas.estimationSource,
          nodeInterfaceAvailable: value.gas.nodeInterfaceAvailable,
          fallbackReason: value.gas.fallbackReason,
          rpcEstimate: value.gas.rpcEstimate,
          gasEstimate: value.gas.gasEstimate,
          gasEstimateForL1: value.gas.gasEstimateForL1,
          baseFee: value.gas.baseFee,
          l1BaseFeeEstimate: value.gas.l1BaseFeeEstimate,
          limit: value.gas.limit,
          feeCap: value.gas.feeCap,
          maximumCost: value.gas.maximumCost
        } : null
      });
    }
    for (const [key, child] of Object.entries(value)) {
      visit(child, location ? `${location}.${key}` : key);
    }
  };
  visit(manifest.transactions, "transactions");
  return {
    transactionCount: records.length,
    totalGasUsed: records
      .reduce((total, record) => total + BigInt(record.gasUsed), 0n)
      .toString(),
    records
  };
}

function writeForkReport(filePath, report) {
  writePublicJson(filePath, report, [
    process.env.ROBINHOOD_MAINNET_FORK_RPC,
    process.env.ROBINHOOD_RPC,
    process.env.ROBINHOOD_BACKUP_RPC
  ]);
}

module.exports = {
  ERC20_ABI,
  PERMIT2_ABI,
  POSITION_MANAGER_ABI,
  QUOTER_ABI,
  STATE_VIEW_ABI,
  UNIVERSAL_ROUTER_ABI,
  computeForkHarnessHash,
  deploymentGasSummary,
  exactInputSwap,
  findEvent,
  impersonate,
  json,
  parseEvent,
  poolIdFor,
  poolKey,
  sanitizeError,
  sendAndRecord,
  setNextTimestamp,
  writeForkReport
};
