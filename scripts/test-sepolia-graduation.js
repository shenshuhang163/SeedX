const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { HOOK_FLAGS, ALL_HOOK_MASK } = require("./lib/uniswap-v4-hook");
const { computeSourceBundleHash } = require("./lib/source-bundle");

const { ethers } = hre;

const ROOT = path.join(__dirname, "..");
const ACCOUNT_PATH = path.join(ROOT, "deployments", "sepolia-test-accounts.json");
const LOCAL_FORK = process.env.SEEDX_LOCAL_FORK === "1";
const DEPLOYMENT_PATH = path.join(
  ROOT,
  "deployments",
  LOCAL_FORK ? "sepolia-fork.json" : "sepolia.json"
);
const MIN_ACTOR_BALANCE = ethers.parseEther("0.003");
const OWNER_FUNDING_GAS_BUFFER = ethers.parseEther("0.001");
const MIN_SQRT_PRICE_PLUS_ONE = 4295128740n;
const MAX_SQRT_PRICE_MINUS_ONE =
  1461446703485210103287273052203988822378723970341n;
const V4_SWAP_COMMAND = "0x10";
const V4_ACTIONS = "0x060c0f";
const MINT_POSITION = "02";
const DECREASE_LIQUIDITY = "01";
const CLOSE_CURRENCY = "12";
const LIQUIDITY_REMOVAL_LOCKED_SELECTOR = ethers
  .id("LiquidityRemovalLocked()")
  .slice(0, 10);
const EIP_7825_TRANSACTION_GAS_CAP = 16_777_216n;
const UNLIMITED_TRADE_GAS_LIMIT = 12_000_000n;
const UNLIMITED_TRADE_BALANCE_FLOOR = ethers.parseEther("0.02");

const PERMIT2_ABI = [
  "function approve(address token,address spender,uint160 amount,uint48 expiration)",
  "function allowance(address owner,address token,address spender) view returns (uint160 amount,uint48 expiration,uint48 nonce)"
];
const POSITION_MANAGER_ABI = [
  "event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)",
  "function nextTokenId() view returns (uint256)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)",
  "function modifyLiquidities(bytes unlockData,uint256 deadline) payable"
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

function normalizePrivateKey(privateKey) {
  return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
}

function json(value) {
  return JSON.stringify(
    value,
    (key, item) => (typeof item === "bigint" ? item.toString() : item),
    2
  );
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

function saveDeployment(deployment) {
  deployment.generatedAt = new Date().toISOString();
  fs.writeFileSync(DEPLOYMENT_PATH, `${json(deployment)}\n`);
}

function getNested(object, pathParts) {
  let current = object;
  for (const part of pathParts) {
    if (current == null) return undefined;
    current = current[part];
  }
  return current;
}

function setNested(object, pathParts, value) {
  let current = object;
  for (let i = 0; i < pathParts.length - 1; i++) {
    const part = pathParts[i];
    if (!current[part] || typeof current[part] !== "object") {
      current[part] = {};
    }
    current = current[part];
  }
  current[pathParts[pathParts.length - 1]] = value;
}

function transactionRecord(receipt, extra = {}) {
  return {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    status: "confirmed",
    ...extra
  };
}

async function checkpointedTransaction(
  deployment,
  pathParts,
  label,
  transactionFactory
) {
  let record = getNested(deployment, pathParts);
  let receipt = null;

  if (record?.txHash) {
    receipt = await ethers.provider.getTransactionReceipt(record.txHash);
    if (!receipt) {
      console.log(`${label}: waiting for submitted transaction ${record.txHash}`);
      receipt = await ethers.provider.waitForTransaction(record.txHash, 1, 300_000);
    }
    if (receipt?.status !== 1) {
      const failedAttempt = {
        ...record,
        ...transactionRecord(receipt, { status: "failed" })
      };
      record = {
        failedAttempts: [...(record.failedAttempts || []), failedAttempt]
      };
      setNested(deployment, pathParts, record);
      saveDeployment(deployment);
      console.log(`${label}: retrying after failed transaction ${receipt.hash}`);
      receipt = null;
    }
  }

  if (!receipt) {
    const transaction = await transactionFactory();
    record = {
      ...record,
      txHash: transaction.hash,
      status: "submitted",
      submittedAt: new Date().toISOString()
    };
    setNested(deployment, pathParts, record);
    saveDeployment(deployment);
    console.log(`${label} submitted: ${transaction.hash}`);
    receipt = await transaction.wait(1);
  }

  if (!receipt) throw new Error(`${label} transaction is still pending`);
  if (receipt.status !== 1) {
    setNested(deployment, pathParts, {
      ...record,
      ...transactionRecord(receipt, { status: "failed" })
    });
    saveDeployment(deployment);
    throw new Error(`${label} failed: ${receipt.hash}`);
  }

  const confirmed = {
    ...record,
    ...transactionRecord(receipt)
  };
  setNested(deployment, pathParts, confirmed);
  saveDeployment(deployment);
  console.log(`${label}: ${receipt.hash}`);
  return {
    ...confirmed,
    receipt
  };
}

async function recordRecoveredReceipt(deployment, pathParts, event, label) {
  const receipt = await ethers.provider.getTransactionReceipt(event.transactionHash);
  if (!receipt || receipt.status !== 1) {
    throw new Error(`Cannot recover successful ${label} receipt`);
  }
  const record = transactionRecord(receipt, { recoveredFromChain: true });
  setNested(deployment, pathParts, record);
  saveDeployment(deployment);
  return { ...record, receipt };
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
    console.log(`Waiting ${remaining}s for Sepolia graduation timing`);
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(remaining, 10) * 1000)
    );
  }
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

function findEvent(receipt, contract, eventName) {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== contract.target.toLowerCase()) continue;
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === eventName) return parsed;
    } catch {
      // Ignore unrelated logs.
    }
  }
  return null;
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
  const committedFloor = floorPrice * totalSupply / 10n ** 18n;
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

async function latestEvent(contract, filter, fromBlock, label) {
  const events = await contract.queryFilter(filter, fromBlock, "latest");
  if (events.length === 0) throw new Error(`${label} event not found on chain`);
  return events[events.length - 1];
}

function poolKey(projectAddress, stableAddress, hookAddress, fee, tickSpacing) {
  const [currency0, currency1] =
    BigInt(projectAddress) < BigInt(stableAddress)
      ? [projectAddress, stableAddress]
      : [stableAddress, projectAddress];
  return {
    currency0,
    currency1,
    fee,
    tickSpacing,
    hooks: hookAddress
  };
}

function integerSqrt(value) {
  if (value < 0n) throw new Error("Cannot take square root of a negative value");
  if (value < 2n) return value;
  let x = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
  while (true) {
    const next = (x + value / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}

function expectedSqrtPriceX96(graduationPrice, projectIsCurrency0) {
  const q192 = 1n << 192n;
  const ratioX192 = projectIsCurrency0
    ? graduationPrice * q192 / 10n ** 18n
    : 10n ** 18n * q192 / graduationPrice;
  const sqrtPriceX96 = integerSqrt(ratioX192);
  if (
    sqrtPriceX96 < MIN_SQRT_PRICE_PLUS_ONE ||
    sqrtPriceX96 > MAX_SQRT_PRICE_MINUS_ONE
  ) {
    throw new Error(`Expected sqrtPriceX96 is outside the v4 bounds: ${sqrtPriceX96}`);
  }
  return sqrtPriceX96;
}

function positionManagerPayload(actions, params) {
  return ethers.AbiCoder.defaultAbiCoder().encode(
    ["bytes", "bytes[]"],
    [actions, params]
  );
}

function mintPositionPayload({
  key,
  tickLower,
  tickUpper,
  liquidity,
  amount0Max,
  amount1Max,
  recipient
}) {
  const coder = ethers.AbiCoder.defaultAbiCoder();
  return positionManagerPayload(
    `0x${MINT_POSITION}${CLOSE_CURRENCY}${CLOSE_CURRENCY}`,
    [
      coder.encode(
        [
          "tuple(address,address,uint24,int24,address)",
          "int24",
          "int24",
          "uint256",
          "uint128",
          "uint128",
          "address",
          "bytes"
        ],
        [
          [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
          tickLower,
          tickUpper,
          liquidity,
          amount0Max,
          amount1Max,
          recipient,
          "0x"
        ]
      ),
      coder.encode(["address"], [key.currency0]),
      coder.encode(["address"], [key.currency1])
    ]
  );
}

function decreasePositionPayload({
  key,
  tokenId,
  liquidity,
  amount0Min = 0n,
  amount1Min = 0n
}) {
  const coder = ethers.AbiCoder.defaultAbiCoder();
  return positionManagerPayload(
    `0x${DECREASE_LIQUIDITY}${CLOSE_CURRENCY}${CLOSE_CURRENCY}`,
    [
      coder.encode(
        ["uint256", "uint256", "uint128", "uint128", "bytes"],
        [tokenId, liquidity, amount0Min, amount1Min, "0x"]
      ),
      coder.encode(["address"], [key.currency0]),
      coder.encode(["address"], [key.currency1])
    ]
  );
}

function collectHexPayloads(value, output = [], seen = new Set()) {
  if (typeof value === "string") {
    if (/^0x[0-9a-fA-F]+$/.test(value)) output.push(value);
    return output;
  }
  if (!value || typeof value !== "object" || seen.has(value)) return output;
  seen.add(value);
  for (const key of Object.getOwnPropertyNames(value)) {
    try {
      collectHexPayloads(value[key], output, seen);
    } catch {
      // Some Error properties are getters that may throw.
    }
  }
  return output;
}

async function expectCustomError(action, contract, errorName) {
  let caught;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  if (!caught) throw new Error(`Expected ${errorName} revert`);
  const selector = contract.interface.getError(errorName).selector;
  const revertData = collectHexPayloads(caught).find(
    (payload) => payload.slice(0, 10).toLowerCase() === selector.toLowerCase()
  );
  if (!revertData && caught.revert?.name !== errorName) {
    throw new Error(`${errorName} selector missing from revert`);
  }
  return {
    errorName,
    selector,
    revertData: revertData || selector
  };
}

async function verifyProtocolPositionRemovalLock({
  adapter,
  positionManager,
  key,
  position
}) {
  const latest = await ethers.provider.getBlock("latest");
  const unlockData = decreasePositionPayload({
    key,
    tokenId: position.tokenId,
    liquidity: 1n
  });
  const data = positionManager.interface.encodeFunctionData(
    "modifyLiquidities",
    [unlockData, latest.timestamp + 20 * 60]
  );

  try {
    await ethers.provider.call({
      from: adapter.target,
      to: positionManager.target,
      data
    });
  } catch (error) {
    const payloads = collectHexPayloads(error);
    const selectorBody = LIQUIDITY_REMOVAL_LOCKED_SELECTOR.slice(2).toLowerCase();
    const matchingPayload = payloads.find((payload) =>
      payload.toLowerCase().includes(selectorBody)
    );
    if (!matchingPayload) {
      throw new Error(
        `Protocol removal reverted without LiquidityRemovalLocked selector; payloads=${json(payloads)}`
      );
    }
    return {
      verifiedVia: "PositionManager.modifyLiquidities eth_call from adapter owner",
      selector: LIQUIDITY_REMOVAL_LOCKED_SELECTOR,
      revertData: matchingPayload
    };
  }

  throw new Error("Protocol PositionManager liquidity removal unexpectedly succeeded");
}

function readWallets(deployment) {
  const accounts = JSON.parse(fs.readFileSync(ACCOUNT_PATH, "utf8"));
  if (!accounts.owner || !Array.isArray(accounts.users) || accounts.users.length !== 4) {
    throw new Error(`Invalid Sepolia test account file: ${ACCOUNT_PATH}`);
  }
  if (
    ethers.getAddress(accounts.owner.address) !==
      ethers.getAddress(deployment.accounts.owner.address) ||
    accounts.users.some(
      (account, index) =>
        ethers.getAddress(account.address) !==
        ethers.getAddress(deployment.accounts.users[index].address)
    )
  ) {
    throw new Error("Local Sepolia account file does not match the deployment record");
  }

  return {
    owner: new ethers.Wallet(
      normalizePrivateKey(accounts.owner.privateKey),
      ethers.provider
    ),
    users: accounts.users.map(
      (account) =>
        new ethers.Wallet(normalizePrivateKey(account.privateKey), ethers.provider)
    )
  };
}

async function ensureActorBalance(
  deployment,
  owner,
  actor,
  label,
  key,
  minimumWei = MIN_ACTOR_BALANCE,
  fundingPlan = null
) {
  const observedBlock = await ethers.provider.getBlock("latest");
  const balanceBefore = await ethers.provider.getBalance(
    actor.address,
    observedBlock.number
  );
  const progressPath = ["graduationProgress", "actorFunding", key];
  const baseEvidence = {
    label,
    address: actor.address,
    minimumWei: minimumWei.toString(),
    balanceBefore: balanceBefore.toString(),
    observedAtBlock: observedBlock.number,
    observedBlockHash: observedBlock.hash,
    ...(fundingPlan ? { fundingPlan } : {})
  };
  if (balanceBefore >= minimumWei) {
    const evidence = {
      ...baseEvidence,
      balanceAfter: balanceBefore.toString(),
      skipped: true
    };
    setNested(deployment, progressPath, evidence);
    saveDeployment(deployment);
    return evidence;
  }

  const amount = minimumWei - balanceBefore;
  const ownerBalance = await ethers.provider.getBalance(owner.address);
  if (ownerBalance < amount + OWNER_FUNDING_GAS_BUFFER) {
    throw new Error(
      `Owner cannot top up ${label}: balance=${ownerBalance}, required=${amount + OWNER_FUNDING_GAS_BUFFER}`
    );
  }
  const existingAttempts =
    getNested(deployment, [...progressPath, "attempts"]) || {};
  const attemptKey = `attempt${Object.keys(existingAttempts).length + 1}`;
  const funding = await checkpointedTransaction(
    deployment,
    ["transactions", "graduation", "actorFunding", key, attemptKey],
    `Top up ${label} graduation gas`,
    () => owner.sendTransaction({ to: actor.address, value: amount })
  );
  const balanceAfter = await ethers.provider.getBalance(
    actor.address,
    funding.blockNumber
  );
  if (balanceAfter < minimumWei) {
    throw new Error(`${label} remains below the minimum graduation gas balance`);
  }
  const evidence = {
    ...baseEvidence,
    amount: amount.toString(),
    balanceAfter: balanceAfter.toString(),
    skipped: false,
    attempts: {
      ...existingAttempts,
      [attemptKey]: {
        txHash: funding.txHash,
        blockNumber: funding.blockNumber,
        gasUsed: funding.gasUsed
      }
    }
  };
  setNested(deployment, progressPath, evidence);
  saveDeployment(deployment);
  return evidence;
}

async function ensureTokenApproval({
  deployment,
  progressPath,
  transactionPath,
  label,
  token,
  signer,
  spender,
  amount
}) {
  const current = await token.allowance(signer.address, spender);
  if (current >= amount) return;
  const attempts = getNested(deployment, progressPath) || {};
  const attemptKey = `attempt${Object.keys(attempts).length + 1}`;
  const approval = await checkpointedTransaction(
    deployment,
    [...transactionPath, attemptKey],
    label,
    () => token.connect(signer).approve(spender, amount)
  );
  setNested(deployment, [...progressPath, attemptKey], {
    txHash: approval.txHash,
    blockNumber: approval.blockNumber,
    gasUsed: approval.gasUsed
  });
  saveDeployment(deployment);
}

async function ensurePermit2Approval({
  deployment,
  progressPath,
  transactionPath,
  label,
  permit2,
  signer,
  token,
  spender,
  amount,
  expiration
}) {
  const current = await permit2.allowance(signer.address, token, spender);
  if (current.amount >= amount && Number(current.expiration) >= expiration) return;
  const attempts = getNested(deployment, progressPath) || {};
  const attemptKey = `attempt${Object.keys(attempts).length + 1}`;
  const approval = await checkpointedTransaction(
    deployment,
    [...transactionPath, attemptKey],
    label,
    () => permit2.connect(signer).approve(token, spender, amount, expiration)
  );
  setNested(deployment, [...progressPath, attemptKey], {
    txHash: approval.txHash,
    blockNumber: approval.blockNumber,
    gasUsed: approval.gasUsed
  });
  saveDeployment(deployment);
}

async function executeExactInputSwap({
  deployment,
  keyName,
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
  const progressPath = ["graduationProgress", "swaps", keyName];
  const storedResult = getNested(deployment, [...progressPath, "result"]);
  if (storedResult) return storedResult;

  let plan = getNested(deployment, [...progressPath, "plan"]);
  const latest = await signer.provider.getBlock("latest");
  const executionPath = [
    "transactions",
    "graduation",
    "swaps",
    keyName,
    "execution"
  ];
  const existingExecution = getNested(deployment, executionPath);
  if (!plan || (!existingExecution && latest.timestamp >= plan.deadline)) {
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
      throw new Error(`${label} quote or minimum output is zero`);
    }
    plan = {
      amountIn: amountIn.toString(),
      quote: quotedOut.toString(),
      minimumOut: minimumOut.toString(),
      zeroForOne,
      deadline: latest.timestamp + 20 * 60,
      inputBefore: (await tokenIn.balanceOf(signer.address)).toString(),
      outputBefore: (await tokenOut.balanceOf(signer.address)).toString()
    };
    setNested(deployment, [...progressPath, "plan"], plan);
    saveDeployment(deployment);
  }

  const plannedAmount = BigInt(plan.amountIn);
  const minimumOut = BigInt(plan.minimumOut);
  await ensureTokenApproval({
    deployment,
    progressPath: [...progressPath, "tokenApprovalAttempts"],
    transactionPath: [
      "transactions",
      "graduation",
      "swaps",
      keyName,
      "tokenApprovalAttempts"
    ],
    label: `${label} approve Permit2`,
    token: tokenIn,
    signer,
    spender: permit2.target,
    amount: plannedAmount
  });
  await ensurePermit2Approval({
    deployment,
    progressPath: [...progressPath, "permitApprovalAttempts"],
    transactionPath: [
      "transactions",
      "graduation",
      "swaps",
      keyName,
      "permitApprovalAttempts"
    ],
    label: `${label} approve Universal Router in Permit2`,
    permit2,
    signer,
    token: tokenIn.target,
    spender: router.target,
    amount: plannedAmount,
    expiration: plan.deadline
  });

  const coder = ethers.AbiCoder.defaultAbiCoder();
  const exactInput = coder.encode(
    [
      "tuple(tuple(address,address,uint24,int24,address),bool,uint128,uint128,bytes)"
    ],
    [
      [
        [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
        plan.zeroForOne,
        plannedAmount,
        minimumOut,
        "0x"
      ]
    ]
  );
  const settleAll = coder.encode(
    ["address", "uint256"],
    [tokenIn.target, plannedAmount]
  );
  const takeAll = coder.encode(
    ["address", "uint256"],
    [tokenOut.target, minimumOut]
  );
  const v4SwapInput = coder.encode(
    ["bytes", "bytes[]"],
    [V4_ACTIONS, [exactInput, settleAll, takeAll]]
  );

  const execution = await checkpointedTransaction(
    deployment,
    executionPath,
    label,
    () =>
      router
        .connect(signer)
        .execute(V4_SWAP_COMMAND, [v4SwapInput], plan.deadline)
  );
  const inputAfter = await tokenIn.balanceOf(signer.address);
  const outputAfter = await tokenOut.balanceOf(signer.address);
  const actualInput = BigInt(plan.inputBefore) - inputAfter;
  const actualOutput = outputAfter - BigInt(plan.outputBefore);
  if (actualInput !== plannedAmount || actualOutput < minimumOut) {
    throw new Error(
      `${label} balance mismatch: input ${actualInput}/${plannedAmount}, output ${actualOutput}/${minimumOut}`
    );
  }

  const erc20Allowance = await tokenIn.allowance(
    signer.address,
    permit2.target
  );
  const permitAllowance = await permit2.allowance(
    signer.address,
    tokenIn.target,
    router.target
  );
  if (erc20Allowance !== 0n || permitAllowance.amount !== 0n) {
    throw new Error(`${label} left a non-zero routing allowance`);
  }

  const result = {
    quote: plan.quote,
    minimumOut: plan.minimumOut,
    actualInput: actualInput.toString(),
    actualOutput: actualOutput.toString(),
    zeroForOne: plan.zeroForOne,
    execution: {
      txHash: execution.txHash,
      blockNumber: execution.blockNumber,
      gasUsed: execution.gasUsed
    },
    allowanceAfter: {
      tokenToPermit2: erc20Allowance.toString(),
      permit2ToUniversalRouter: permitAllowance.amount.toString()
    }
  };
  setNested(deployment, [...progressPath, "result"], result);
  saveDeployment(deployment);
  return result;
}

async function ensureThirdPartyPosition({
  deployment,
  signer,
  stable,
  project,
  adapterPosition,
  positionManager,
  permit2,
  key
}) {
  const progressPath = ["graduationProgress", "thirdPartyLp"];
  let result = getNested(deployment, [...progressPath, "mintResult"]);
  if (result) return result;

  let plan = getNested(deployment, [...progressPath, "mintPlan"]);
  const mintPath = [
    "transactions",
    "graduation",
    "thirdPartyLp",
    "mint"
  ];
  const mintRecord = getNested(deployment, mintPath);
  const minimumStableBudget = ethers.parseUnits(
    "10",
    deployment.params.stableDecimals
  );
  if (!plan) {
    const protocolLiquidity = await positionManager.getPositionLiquidity(
      adapterPosition.tokenId
    );
    const liquidity = protocolLiquidity / 20_000n;
    if (liquidity === 0n) throw new Error("Protocol liquidity is too small");
    const latest = await ethers.provider.getBlock("latest");
    plan = {
      liquidity: liquidity.toString(),
      stableBudget: minimumStableBudget.toString(),
      stableBefore: (await stable.balanceOf(signer.address)).toString(),
      tokenBefore: (await project.balanceOf(signer.address)).toString(),
      startedAtBlock: latest.number
    };
    setNested(deployment, [...progressPath, "mintPlan"], plan);
    saveDeployment(deployment);
  } else if (!mintRecord && BigInt(plan.stableBudget) < minimumStableBudget) {
    plan.stableBudget = minimumStableBudget.toString();
    setNested(deployment, [...progressPath, "mintPlan"], plan);
    saveDeployment(deployment);
  }

  const stableBudget = BigInt(plan.stableBudget);
  let deadline = (await ethers.provider.getBlock("latest")).timestamp + 20 * 60;
  if (!mintRecord) {
    await ensureTokenApproval({
      deployment,
      progressPath: [...progressPath, "tokenApprovalAttempts"],
      transactionPath: [
        "transactions",
        "graduation",
        "thirdPartyLp",
        "tokenApprovalAttempts"
      ],
      label: "Third-party LP approve Permit2",
      token: stable,
      signer,
      spender: permit2.target,
      amount: stableBudget
    });
    await ensurePermit2Approval({
      deployment,
      progressPath: [...progressPath, "permitApprovalAttempts"],
      transactionPath: [
        "transactions",
        "graduation",
        "thirdPartyLp",
        "permitApprovalAttempts"
      ],
      label: "Third-party LP approve PositionManager in Permit2",
      permit2,
      signer,
      token: stable.target,
      spender: positionManager.target,
      amount: stableBudget,
      expiration: deadline
    });
  }

  const stableIsCurrency0 =
    stable.target.toLowerCase() === key.currency0.toLowerCase();
  const mintPayload = mintPositionPayload({
    key,
    tickLower: adapterPosition.tickLower,
    tickUpper: adapterPosition.tickUpper,
    liquidity: BigInt(plan.liquidity),
    amount0Max: stableIsCurrency0 ? stableBudget : 0n,
    amount1Max: stableIsCurrency0 ? 0n : stableBudget,
    recipient: signer.address
  });
  const mint = await checkpointedTransaction(
    deployment,
    mintPath,
    "Mint third-party Uniswap v4 position",
    () =>
      positionManager
        .connect(signer)
        .modifyLiquidities(mintPayload, deadline)
  );
  const transfer = parseEvent(mint.receipt, positionManager, "Transfer");
  if (
    transfer.args.from !== ethers.ZeroAddress ||
    transfer.args.to.toLowerCase() !== signer.address.toLowerCase()
  ) {
    throw new Error("Third-party LP NFT transfer event mismatch");
  }
  const tokenId = transfer.args.tokenId;
  const liquidity = await positionManager.getPositionLiquidity(tokenId);
  const stableAfter = await stable.balanceOf(signer.address);
  const tokenAfter = await project.balanceOf(signer.address);
  const stableSpent = BigInt(plan.stableBefore) - stableAfter;
  const tokenSpent = BigInt(plan.tokenBefore) - tokenAfter;
  if (
    await positionManager.ownerOf(tokenId) !== signer.address ||
    liquidity !== BigInt(plan.liquidity) ||
    stableSpent === 0n ||
    stableSpent > stableBudget ||
    tokenSpent !== 0n
  ) {
    throw new Error("Third-party single-sided LP mint verification failed");
  }

  const permitAllowanceBeforeRevoke = await permit2.allowance(
    signer.address,
    stable.target,
    positionManager.target
  );
  if (permitAllowanceBeforeRevoke.amount !== 0n) {
    await checkpointedTransaction(
      deployment,
      ["transactions", "graduation", "thirdPartyLp", "revokePermit2"],
      "Revoke third-party LP Permit2 allowance",
      () =>
        permit2
          .connect(signer)
          .approve(stable.target, positionManager.target, 0, 0)
    );
  }
  const erc20AllowanceBeforeRevoke = await stable.allowance(
    signer.address,
    permit2.target
  );
  if (erc20AllowanceBeforeRevoke !== 0n) {
    await checkpointedTransaction(
      deployment,
      ["transactions", "graduation", "thirdPartyLp", "revokeToken"],
      "Revoke third-party LP token allowance",
      () => stable.connect(signer).approve(permit2.target, 0)
    );
  }
  const permitAllowanceAfter = await permit2.allowance(
    signer.address,
    stable.target,
    positionManager.target
  );
  const erc20AllowanceAfter = await stable.allowance(
    signer.address,
    permit2.target
  );
  if (permitAllowanceAfter.amount !== 0n || erc20AllowanceAfter !== 0n) {
    throw new Error("Third-party LP mint left a non-zero allowance");
  }

  result = {
    tokenId: tokenId.toString(),
    liquidity: liquidity.toString(),
    stableSpent: stableSpent.toString(),
    tokenSpent: tokenSpent.toString(),
    owner: signer.address,
    mint: {
      txHash: mint.txHash,
      blockNumber: mint.blockNumber,
      gasUsed: mint.gasUsed
    },
    allowanceAfterMint: {
      tokenToPermit2: erc20AllowanceAfter.toString(),
      permit2ToPositionManager: permitAllowanceAfter.amount.toString()
    }
  };
  setNested(deployment, [...progressPath, "mintResult"], result);
  saveDeployment(deployment);
  return result;
}

async function removeThirdPartyPosition({
  deployment,
  signer,
  stable,
  project,
  positionManager,
  key,
  mintResult
}) {
  const progressPath = ["graduationProgress", "thirdPartyLp"];
  const storedResult = getNested(deployment, [...progressPath, "removeResult"]);
  if (storedResult) return storedResult;

  let plan = getNested(deployment, [...progressPath, "removePlan"]);
  if (!plan) {
    plan = {
      stableBefore: (await stable.balanceOf(signer.address)).toString(),
      tokenBefore: (await project.balanceOf(signer.address)).toString()
    };
    setNested(deployment, [...progressPath, "removePlan"], plan);
    saveDeployment(deployment);
  }
  const tokenId = BigInt(mintResult.tokenId);
  const liquidity = await positionManager.getPositionLiquidity(tokenId);
  if (liquidity !== 0n) {
    const latest = await ethers.provider.getBlock("latest");
    const payload = decreasePositionPayload({ key, tokenId, liquidity });
    await checkpointedTransaction(
      deployment,
      ["transactions", "graduation", "thirdPartyLp", "remove"],
      "Remove third-party Uniswap v4 position",
      () =>
        positionManager
          .connect(signer)
          .modifyLiquidities(payload, latest.timestamp + 20 * 60)
    );
  }

  const liquidityAfter = await positionManager.getPositionLiquidity(tokenId);
  const stableAfter = await stable.balanceOf(signer.address);
  const tokenAfter = await project.balanceOf(signer.address);
  const stableReceived = stableAfter - BigInt(plan.stableBefore);
  const tokenReceived = tokenAfter - BigInt(plan.tokenBefore);
  if (
    liquidityAfter !== 0n ||
    (stableReceived === 0n && tokenReceived === 0n) ||
    await positionManager.ownerOf(tokenId) !== signer.address
  ) {
    throw new Error("Third-party LP removal verification failed");
  }

  const result = {
    tokenId: tokenId.toString(),
    liquidityRemoved: mintResult.liquidity,
    liquidityAfter: liquidityAfter.toString(),
    stableReceived: stableReceived.toString(),
    tokenReceived: tokenReceived.toString(),
    ownerAfter: signer.address,
    transaction: getNested(deployment, [
      "transactions",
      "graduation",
      "thirdPartyLp",
      "remove"
    ])
  };
  setNested(deployment, [...progressPath, "removeResult"], result);
  saveDeployment(deployment);
  return result;
}

async function verifyContractFixes({
  deployment,
  owner,
  userA,
  userB,
  userC,
  stable,
  project,
  curve
}) {
  const progressPath = ["graduationProgress", "contractFixes"];
  let progress = getNested(deployment, progressPath);
  if (!progress) {
    progress = {};
    setNested(deployment, progressPath, progress);
    saveDeployment(deployment);
  }

  let limitPlan = progress.unlimitedTrade?.plan;
  if (!limitPlan) {
    const supplyBefore = await project.totalSupply();
    // Exceed the pre-trade supply while staying inside the production curve's flat segment.
    const requestedTokenBps = 15_000n;
    const requestedTokenAmount = supplyBefore * requestedTokenBps / 10_000n;
    const userBBalance = await project.balanceOf(userB.address);
    const pledgeToken = userBBalance / 2n < requestedTokenAmount
      ? userBBalance / 2n
      : requestedTokenAmount;
    const floorPrice = await project.floorPrice();
    const curveCost = await curve.buyCost(
      supplyBefore,
      requestedTokenAmount,
      floorPrice
    );
    const buyFeeRate = await project.buyFeeRate();
    const fee = (curveCost * buyFeeRate + 999_999n) / 1_000_000n;
    const borrowLimit = pledgeToken * floorPrice / 10n ** 18n;
    const borrowed = borrowLimit < curveCost ? borrowLimit : curveCost;
    const userPay = curveCost - borrowed + fee;
    if (
      requestedTokenAmount <= supplyBefore ||
      pledgeToken === 0n ||
      pledgeToken > userBBalance ||
      userPay < curveCost * 20n / 100n ||
      userPay > await stable.balanceOf(userB.address)
    ) {
      throw new Error("UserB cannot execute the uncapped-trade proof");
    }
    limitPlan = {
      supplyBefore: supplyBefore.toString(),
      requestedTokenBps: requestedTokenBps.toString(),
      requestedTokenAmount: requestedTokenAmount.toString(),
      pledgeToken: pledgeToken.toString(),
      curveCost: curveCost.toString(),
      fee: fee.toString(),
      borrowed: borrowed.toString(),
      userPay: userPay.toString()
    };
    progress.unlimitedTrade = { plan: limitPlan };
    saveDeployment(deployment);
  }
  const limitApproval = await checkpointedTransaction(
    deployment,
    ["transactions", "graduation", "contractFixes", "unlimitedTradeApproval"],
    "Approve uncapped pledge-buy",
    () =>
      stable
        .connect(userB)
        .approve(project.target, BigInt(limitPlan.userPay))
  );
  const unlimitedTradePath = [
    "transactions",
    "graduation",
    "contractFixes",
    "unlimitedTrade"
  ];
  const unlimitedTradeArgs = [
    BigInt(limitPlan.pledgeToken),
    BigInt(limitPlan.requestedTokenAmount),
    BigInt(limitPlan.userPay)
  ];
  if (!getNested(deployment, unlimitedTradePath)?.txHash) {
    const buyer = project.connect(userB);
    await buyer.pledgeBuy.staticCall(...unlimitedTradeArgs, {
      gasLimit: UNLIMITED_TRADE_GAS_LIMIT
    });
    let rawEstimate;
    let estimateError = null;
    try {
      rawEstimate = await buyer.pledgeBuy.estimateGas(...unlimitedTradeArgs);
    } catch (error) {
      rawEstimate = conservativeEstimateFromError(error);
      if (rawEstimate === null) throw error;
      estimateError = "provider rejected a conservative estimate above the transaction gas cap";
    }
    const fallbackReason =
      rawEstimate >= EIP_7825_TRANSACTION_GAS_CAP
        ? "provider estimate exceeded the EIP-7825 transaction cap; explicit 12,000,000 gas staticCall succeeded"
        : rawEstimate > UNLIMITED_TRADE_GAS_LIMIT
          ? "provider estimate exceeded the explicit limit; explicit 12,000,000 gas staticCall succeeded"
          : "explicit 12,000,000 gas acceptance limit after successful staticCall";
    progress.unlimitedTrade.gas = {
      rawEstimate: rawEstimate.toString(),
      estimateError,
      staticCallSucceeded: true,
      staticCallGasLimit: UNLIMITED_TRADE_GAS_LIMIT.toString(),
      gasLimit: UNLIMITED_TRADE_GAS_LIMIT.toString(),
      transactionGasCap: EIP_7825_TRANSACTION_GAS_CAP.toString(),
      fallbackReason
    };
    saveDeployment(deployment);
  }
  const unlimitedTradeBuy = await checkpointedTransaction(
    deployment,
    unlimitedTradePath,
    "Execute greater-than-100% uncapped pledge-buy",
    () =>
      project.connect(userB).pledgeBuy(...unlimitedTradeArgs, {
        gasLimit: UNLIMITED_TRADE_GAS_LIMIT
      })
  );
  const unlimitedTradePledge = parseEvent(
    unlimitedTradeBuy.receipt,
    project,
    "PledgeCreated"
  );
  const supplyAfterUnlimitedTrade = await project.totalSupply({
    blockTag: unlimitedTradeBuy.blockNumber
  });
  const unlimitedTradeTransaction = await ethers.provider.getTransaction(
    unlimitedTradeBuy.txHash
  );
  const gasEvidence = progress.unlimitedTrade.gas;
  if (
    unlimitedTradePledge.args.boughtToken !==
      BigInt(limitPlan.requestedTokenAmount) ||
    unlimitedTradePledge.args.boughtToken <= BigInt(limitPlan.supplyBefore) ||
    supplyAfterUnlimitedTrade - BigInt(limitPlan.supplyBefore) !==
      BigInt(limitPlan.requestedTokenAmount) ||
    !gasEvidence?.staticCallSucceeded ||
    BigInt(gasEvidence.staticCallGasLimit) !== UNLIMITED_TRADE_GAS_LIMIT ||
    unlimitedTradeTransaction.gasLimit !== UNLIMITED_TRADE_GAS_LIMIT ||
    unlimitedTradeBuy.receipt.gasUsed >= unlimitedTradeTransaction.gasLimit ||
    unlimitedTradeBuy.receipt.gasUsed >= EIP_7825_TRANSACTION_GAS_CAP
  ) {
    throw new Error("Uncapped trade proof failed");
  }
  const unlimitedTradeInvariants = await coreInvariantSnapshot(
    project,
    curve,
    unlimitedTradeBuy.blockNumber,
    "Uncapped pledge-buy"
  );
  progress.unlimitedTrade.executed = {
    supplyAfter: supplyAfterUnlimitedTrade.toString(),
    boughtToken: unlimitedTradePledge.args.boughtToken.toString(),
    pledgedToken: unlimitedTradePledge.args.pledgedToken.toString(),
    userPay: unlimitedTradePledge.args.userPay.toString(),
    approvalTxHash: limitApproval.txHash,
    txHash: unlimitedTradeBuy.txHash,
    blockNumber: unlimitedTradeBuy.blockNumber,
    rawGasEstimate: gasEvidence.rawEstimate,
    gasLimit: unlimitedTradeTransaction.gasLimit.toString(),
    gasUsed: unlimitedTradeBuy.receipt.gasUsed.toString(),
    transactionGasCap: gasEvidence.transactionGasCap,
    staticCallSucceeded: gasEvidence.staticCallSucceeded,
    fallbackReason: gasEvidence.fallbackReason,
    coreInvariants: unlimitedTradeInvariants
  };
  saveDeployment(deployment);

  let taxPlan = progress.profitTax?.plan;
  if (!taxPlan) {
    const userBBalance = await project.balanceOf(userB.address);
    const transferAmount = userBBalance / 10n;
    if (transferAmount < 10n ** 18n) {
      throw new Error("UserB cannot fund the zero-cost profit-tax proof");
    }
    taxPlan = {
      transferAmount: transferAmount.toString(),
      userCZeroCostBefore: (
        await project.zeroCostBalance(userC.address)
      ).toString(),
      userCTokenBefore: (await project.balanceOf(userC.address)).toString()
    };
    progress.profitTax = { plan: taxPlan };
    saveDeployment(deployment);
  }
  const zeroCostTransfer = await checkpointedTransaction(
    deployment,
    ["transactions", "graduation", "contractFixes", "zeroCostTransfer"],
    "Transfer zero-cost SXSG from UserB to UserC",
    () => project.connect(userB).transfer(userC.address, BigInt(taxPlan.transferAmount))
  );
  const userCZeroCostAfterTransfer = await project.zeroCostBalance(userC.address, {
    blockTag: zeroCostTransfer.blockNumber
  });
  const userCTokenAfterTransfer = await project.balanceOf(userC.address, {
    blockTag: zeroCostTransfer.blockNumber
  });
  if (
    userCZeroCostAfterTransfer - BigInt(taxPlan.userCZeroCostBefore) !==
      BigInt(taxPlan.transferAmount) ||
    userCTokenAfterTransfer - BigInt(taxPlan.userCTokenBefore) !==
      BigInt(taxPlan.transferAmount)
  ) {
    throw new Error("Zero-cost transfer accounting proof failed");
  }
  if (!progress.profitTax.beforeSell) {
    progress.profitTax.beforeSell = {
      nodeClaimableTaxes: (
        await project.claimableTaxes(userA.address)
      ).toString(),
      nodeStableBalance: (await stable.balanceOf(userA.address)).toString(),
      projectStableBalance: (await stable.balanceOf(project.target)).toString()
    };
    saveDeployment(deployment);
  }
  let profitTaxSellGas = progress.profitTax.sellGas;
  if (!profitTaxSellGas) {
    const seller = project.connect(userC);
    const amount = BigInt(taxPlan.transferAmount);
    await seller.sell.staticCall(amount, 0, {
      gasLimit: UNLIMITED_TRADE_GAS_LIMIT
    });
    let rawEstimate;
    let estimateError = null;
    try {
      rawEstimate = await seller.sell.estimateGas(amount, 0);
    } catch (error) {
      rawEstimate = conservativeEstimateFromError(error);
      if (rawEstimate === null) throw error;
      estimateError = "provider rejected a conservative estimate above the transaction gas cap";
    }
    profitTaxSellGas = {
      rawEstimate: rawEstimate.toString(),
      estimateError,
      staticCallSucceeded: true,
      staticCallGasLimit: UNLIMITED_TRADE_GAS_LIMIT.toString(),
      gasLimit: UNLIMITED_TRADE_GAS_LIMIT.toString(),
      transactionGasCap: EIP_7825_TRANSACTION_GAS_CAP.toString(),
      fallbackReason: rawEstimate >= EIP_7825_TRANSACTION_GAS_CAP
        ? "provider estimate exceeded the EIP-7825 transaction cap; explicit 12,000,000 gas staticCall succeeded"
        : rawEstimate > UNLIMITED_TRADE_GAS_LIMIT
          ? "provider estimate exceeded the explicit limit; explicit 12,000,000 gas staticCall succeeded"
          : "explicit 12,000,000 gas acceptance limit after successful staticCall"
    };
    progress.profitTax.sellGas = profitTaxSellGas;
    saveDeployment(deployment);
  }
  const taxedSell = await checkpointedTransaction(
    deployment,
    ["transactions", "graduation", "contractFixes", "profitTaxSell"],
    "Sell UserC zero-cost SXSG and charge profit tax",
    () => project.connect(userC).sell(BigInt(taxPlan.transferAmount), 0, {
      gasLimit: BigInt(profitTaxSellGas.gasLimit)
    })
  );
  const profitTaxSellTransaction = await ethers.provider.getTransaction(taxedSell.txHash);
  const profitTax = parseEvent(
    taxedSell.receipt,
    project,
    "ProfitTaxCharged"
  );
  const floorPoolReconciled = findEvent(
    taxedSell.receipt,
    project,
    "FloorPoolReconciled"
  );
  const sellInvariants = await coreInvariantSnapshot(
    project,
    curve,
    taxedSell.blockNumber,
    "Profit-tax sell"
  );
  if (
    ethers.getAddress(profitTax.args.seller) !== ethers.getAddress(userC.address) ||
    profitTax.args.costBasisPortion !== 0n ||
    profitTax.args.profit !== profitTax.args.gross ||
    profitTax.args.tax === 0n ||
    profitTax.args.nodePart === 0n ||
    !profitTaxSellTransaction ||
    profitTaxSellTransaction.gasLimit !== BigInt(profitTaxSellGas.gasLimit) ||
    taxedSell.receipt.gasUsed >= profitTaxSellTransaction.gasLimit ||
    profitTaxSellTransaction.gasLimit >= EIP_7825_TRANSACTION_GAS_CAP ||
    (floorPoolReconciled &&
      (floorPoolReconciled.args.excess === 0n ||
        BigInt(sellInvariants.floorPool) !== BigInt(sellInvariants.reserveCash)))
  ) {
    throw new Error("ProfitTaxCharged zero-cost proof failed");
  }
  let taxClaimPlan = progress.profitTax.beforeClaim;
  if (!taxClaimPlan) {
    taxClaimPlan = {
      claimableTaxes: (await project.claimableTaxes(userA.address)).toString(),
      stableBalance: (await stable.balanceOf(userA.address)).toString(),
      projectStableBalance: (await stable.balanceOf(project.target)).toString()
    };
    const accruedBySell =
      BigInt(taxClaimPlan.claimableTaxes) -
      BigInt(progress.profitTax.beforeSell.nodeClaimableTaxes);
    if (accruedBySell <= 0n || accruedBySell > profitTax.args.nodePart) {
      throw new Error("UserA node profit-tax accrual proof failed");
    }
    taxClaimPlan.accruedBySell = accruedBySell.toString();
    progress.profitTax.beforeClaim = taxClaimPlan;
    saveDeployment(deployment);
  }
  const claimTaxes = await checkpointedTransaction(
    deployment,
    ["transactions", "graduation", "contractFixes", "nodeClaimTaxes"],
    "Claim UserA node profit tax",
    () => project.connect(userA).claimTaxes()
  );
  const taxesClaimed = parseEvent(claimTaxes.receipt, project, "TaxesClaimed");
  // Re-read the post-claim state at the immutable receipt block. Later graduation/LP steps
  // legitimately change both balances, so using latest state would make a resumed verifier
  // reject an already proven and checkpointed claim.
  const claimBlock = { blockTag: claimTaxes.blockNumber };
  const taxClaimableAfter = await project.claimableTaxes(userA.address, claimBlock);
  const taxStableAfter = await stable.balanceOf(userA.address, claimBlock);
  const projectStableAfterTaxClaim = await stable.balanceOf(project.target, claimBlock);
  if (
    ethers.getAddress(taxesClaimed.args.user) !== ethers.getAddress(userA.address) ||
    taxesClaimed.args.amount !== BigInt(taxClaimPlan.claimableTaxes) ||
    taxClaimableAfter !== 0n ||
    taxStableAfter - BigInt(taxClaimPlan.stableBalance) !==
      taxesClaimed.args.amount ||
    BigInt(taxClaimPlan.projectStableBalance) - projectStableAfterTaxClaim !==
      taxesClaimed.args.amount
  ) {
    throw new Error("UserA node profit-tax claim proof failed");
  }
  progress.profitTax.result = {
    transferTxHash: zeroCostTransfer.txHash,
    sellTxHash: taxedSell.txHash,
    claimTxHash: claimTaxes.txHash,
    seller: userC.address,
    gross: profitTax.args.gross.toString(),
    costBasisPortion: profitTax.args.costBasisPortion.toString(),
    profit: profitTax.args.profit.toString(),
    tax: profitTax.args.tax.toString(),
    nodePart: profitTax.args.nodePart.toString(),
    nodeAccruedBySell: taxClaimPlan.accruedBySell,
    nodeClaimed: taxesClaimed.args.amount.toString(),
    nodeClaimableAfter: taxClaimableAfter.toString(),
    nodeStableAfter: taxStableAfter.toString(),
    projectStableAfterClaim: projectStableAfterTaxClaim.toString(),
    gas: {
      ...profitTaxSellGas,
      gasUsed: taxedSell.receipt.gasUsed.toString()
    },
    floorPoolReconciliation: floorPoolReconciled
      ? {
          event: "FloorPoolReconciled",
          excess: floorPoolReconciled.args.excess.toString()
        }
      : null,
    coreInvariantsAfterSell: sellInvariants
  };
  saveDeployment(deployment);

  const beforeCliff = deployment.verification?.contractFixes?.vesting?.beforeCliff;
  const vesting = deployment.verification?.contractFixes?.vesting;
  if (
    !beforeCliff ||
    BigInt(beforeCliff.claimableUnlocked) !== 0n ||
    !vesting?.beforePartialClaim ||
    !vesting?.partialClaim ||
    BigInt(vesting.partialClaim.claimedAmount) <= 0n ||
    BigInt(vesting.partialClaim.claimedAfter) >=
      BigInt(vesting.partialClaim.totalLocked)
  ) {
    throw new Error("Deployment record is missing the accelerated vesting proof");
  }

  deployment.verification.contractFixes = {
    unlimitedTrade: progress.unlimitedTrade,
    profitTax: progress.profitTax,
    config: deployment.verification.contractFixes.config,
    vesting
  };
  saveDeployment(deployment);
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const currentSourceBundleHash = computeSourceBundleHash(ROOT);
  if (
    deployment.build?.sourceBundleHash?.toLowerCase() !==
    currentSourceBundleHash.toLowerCase()
  ) {
    throw new Error("Sepolia deployment source bundle does not match the current contracts");
  }
  if (deployment.status.graduationVerified) {
    console.log(`Graduation is already verified in ${DEPLOYMENT_PATH}`);
    return;
  }

  const expectedChainId = LOCAL_FORK ? 31337n : 11155111n;
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== expectedChainId) {
    throw new Error(`Unexpected chain id ${network.chainId}; expected ${expectedChainId}`);
  }

  const wallets = readWallets(deployment);
  const owner = wallets.owner;
  const users = wallets.users;
  const userA = users[0];
  const userB = users[1];
  const userC = users[2];
  if (
    ethers.getAddress(deployment.params.nodeSubscriber) !==
    ethers.getAddress(userA.address)
  ) {
    throw new Error("SXSG node subscriber must be UserA");
  }
  const feeData = await ethers.provider.getFeeData();
  const unlimitedTradeFeeCap =
    feeData.maxFeePerGas || feeData.gasPrice || ethers.parseUnits("2", "gwei");
  const acceptanceGasTransactionBudget = 3n;
  const acceptanceGasMaxUpfront =
    UNLIMITED_TRADE_GAS_LIMIT *
    unlimitedTradeFeeCap *
    acceptanceGasTransactionBudget;
  const acceptanceActorMinimumBalance =
    acceptanceGasMaxUpfront + MIN_ACTOR_BALANCE;
  const acceptanceFundingPlan = {
    transactionGasLimit: UNLIMITED_TRADE_GAS_LIMIT.toString(),
    transactionCountBudget: acceptanceGasTransactionBudget.toString(),
    feeCapPerGas: unlimitedTradeFeeCap.toString(),
    maxUpfront: acceptanceGasMaxUpfront.toString(),
    postTransactionBuffer: MIN_ACTOR_BALANCE.toString()
  };
  await ensureActorBalance(
    deployment,
    owner,
    userA,
    "UserA",
    "userA",
    acceptanceActorMinimumBalance,
    acceptanceFundingPlan
  );
  await ensureActorBalance(
    deployment,
    owner,
    userB,
    "UserB",
    "userB",
    acceptanceActorMinimumBalance,
    acceptanceFundingPlan
  );
  await ensureActorBalance(
    deployment,
    owner,
    userC,
    "UserC",
    "userC",
    acceptanceActorMinimumBalance,
    acceptanceFundingPlan
  );

  const stable = await ethers.getContractAt(
    "MockSixDecimalToken",
    deployment.contracts.usdGTest,
    owner
  );
  const project = await ethers.getContractAt(
    "SeedXProject",
    deployment.contracts.demoGraduationProjectSXSG,
    owner
  );
  const curve = await ethers.getContractAt(
    "ChunkedCurveTable",
    deployment.contracts.curveTable,
    owner
  );
  const adapter = await ethers.getContractAt(
    "UniswapV4GraduationAdapter",
    deployment.contracts.uniswapV4GraduationAdapter,
    owner
  );
  const positionManager = new ethers.Contract(
    deployment.officialUniswapV4.positionManager,
    POSITION_MANAGER_ABI,
    ethers.provider
  );
  const stateView = new ethers.Contract(
    deployment.officialUniswapV4.stateView,
    STATE_VIEW_ABI,
    ethers.provider
  );
  const permit2 = new ethers.Contract(
    deployment.officialUniswapV4.permit2,
    PERMIT2_ABI,
    ethers.provider
  );
  const quoter = new ethers.Contract(
    deployment.officialUniswapV4.quoter,
    QUOTER_ABI,
    ethers.provider
  );
  const router = new ethers.Contract(
    deployment.officialUniswapV4.universalRouter,
    UNIVERSAL_ROUTER_ABI,
    ethers.provider
  );

  await verifyContractFixes({
    deployment,
    owner,
    userA,
    userB,
    userC,
    stable,
    project,
    curve
  });

  const fromBlock =
    deployment.transactions.createGraduationProject.creation.blockNumber;
  let state = await project.projectState();
  if (state === 2n) {
    const tradingStartedAt = Number(await project.tradingStartedAt());
    const volumeTransactionBlocks = await Promise.all(
      [
        deployment.transactions.preGraduationTrade.buy.blockNumber,
        deployment.transactions.graduation.contractFixes.unlimitedTrade
          .blockNumber,
        deployment.transactions.graduation.contractFixes.profitTaxSell.blockNumber
      ].map((blockNumber) => ethers.provider.getBlock(blockNumber))
    );
    const latestVolumeTimestamp = Math.max(
      ...volumeTransactionBlocks.map((block) => block.timestamp)
    );
    const eligibleAt = Math.max(
      tradingStartedAt + deployment.params.timeConfig.graduationMinTradingDuration,
      latestVolumeTimestamp + deployment.params.timeConfig.graduationVolumeWindow + 2
    );
    await advanceOrWaitUntil(eligibleAt);
    await checkpointedTransaction(
      deployment,
      ["transactions", "graduation", "trigger"],
      "Trigger SXSG graduation",
      () => project.connect(owner).triggerGraduation()
    );
    state = await project.projectState();
  }
  if (state !== 3n && state !== 4n) {
    throw new Error(`SXSG is not resumable from project state ${state}`);
  }

  const announcedEvent = await latestEvent(
    project,
    project.filters.GraduationAnnounced(),
    fromBlock,
    "GraduationAnnounced"
  );
  if (!getNested(deployment, ["transactions", "graduation", "trigger"])) {
    await recordRecoveredReceipt(
      deployment,
      ["transactions", "graduation", "trigger"],
      announcedEvent,
      "graduation trigger"
    );
  }

  if (state === 3n) {
    const announceTime = Number(await project.graduationAnnounceTime());
    await advanceOrWaitUntil(
      announceTime + deployment.params.timeConfig.graduationNotice + 1
    );
    if (!deployment.graduationProgress?.preExecute) {
      deployment.graduationProgress = deployment.graduationProgress || {};
      deployment.graduationProgress.preExecute = {
        reserveCash: (await project.reserveCash()).toString(),
        floorPool: (await project.floorPool()).toString(),
        supplyPledged: (await project.supplyPledged()).toString(),
        totalPledgeDebt: (await project.totalPledgeDebt()).toString(),
        totalSupply: (await project.totalSupply()).toString(),
        currentPrice: (await project.currentPrice()).toString(),
        stableBalance: (await stable.balanceOf(project.target)).toString()
      };
      saveDeployment(deployment);
    }
    await checkpointedTransaction(
      deployment,
      ["transactions", "graduation", "execute"],
      "Execute SXSG graduation into official Uniswap v4",
      () => project.connect(userC).executeGraduation()
    );
    state = await project.projectState();
  }
  if (state !== 4n) throw new Error("SXSG did not enter Graduated");

  const graduationExecutedEvent = await latestEvent(
    project,
    project.filters.GraduationExecuted(),
    fromBlock,
    "GraduationExecuted"
  );
  if (!getNested(deployment, ["transactions", "graduation", "execute"])) {
    await recordRecoveredReceipt(
      deployment,
      ["transactions", "graduation", "execute"],
      graduationExecutedEvent,
      "graduation execution"
    );
  }
  const graduationExecuted = graduationExecutedEvent.args;
  const poolId = await project.graduatedPoolId();
  const graduatedEvents = await adapter.queryFilter(
    adapter.filters.UniswapV4Graduated(poolId, project.target),
    fromBlock,
    "latest"
  );
  if (graduatedEvents.length === 0) {
    throw new Error("UniswapV4Graduated event not found on chain");
  }
  const graduated = graduatedEvents[graduatedEvents.length - 1].args;
  if (
    poolId !== graduated.poolId ||
    poolId !== graduationExecuted.poolId
  ) {
    throw new Error("SXSG graduation pool id mismatch");
  }

  const position = await adapter.positions(poolId);
  const key = poolKey(
    deployment.contracts.demoGraduationProjectSXSG,
    deployment.contracts.usdGTest,
    deployment.contracts.seedXUniswapV4Hook,
    deployment.params.poolFee,
    deployment.params.tickSpacing
  );
  const computedPoolId = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["tuple(address,address,uint24,int24,address)"],
      [[key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]]
    )
  );
  if (computedPoolId !== poolId) throw new Error("Computed Uniswap v4 pool id mismatch");

  const preExecute = deployment.graduationProgress?.preExecute;
  if (preExecute) {
    if (
      graduationExecuted.migratedCash !== BigInt(preExecute.reserveCash) ||
      graduationExecuted.graduationPrice !== BigInt(preExecute.currentPrice) ||
      graduationExecuted.pledgedBurned !== BigInt(preExecute.supplyPledged) ||
      await project.totalSupply() !==
        BigInt(preExecute.totalSupply) - BigInt(preExecute.supplyPledged) ||
      await stable.balanceOf(project.target) !==
        BigInt(preExecute.stableBalance) - BigInt(preExecute.reserveCash)
    ) {
      throw new Error("Graduation pre/post accounting mismatch");
    }
  }
  if (
    await project.reserveCash() !== 0n ||
    await project.floorPool() !== 0n ||
    await project.supplyPledged() !== 0n ||
    await project.totalPledgeDebt() !== 0n
  ) {
    throw new Error("Graduation did not clear reserve/floor/pledge accounting");
  }
  for (const account of [deployment.accounts.owner, ...deployment.accounts.users]) {
    const position = await project.pledgePosition(account.address);
    if (position.amount !== 0n || position.debt !== 0n || position.costBasis !== 0n) {
      throw new Error(`Graduated pledge getter is not zero for ${account.address}`);
    }
  }

  const expectedSqrt = expectedSqrtPriceX96(
    graduationExecuted.graduationPrice,
    project.target.toLowerCase() === key.currency0.toLowerCase()
  );
  if (graduated.sqrtPriceX96 !== expectedSqrt) {
    throw new Error(
      `Graduation sqrtPriceX96 mismatch: ${graduated.sqrtPriceX96}/${expectedSqrt}`
    );
  }
  const nftOwner = await positionManager.ownerOf(position.tokenId);
  const nftLiquidityBeforeFees = await positionManager.getPositionLiquidity(
    position.tokenId
  );
  const slot0AfterGraduation = await stateView.getSlot0(poolId);
  const swapsAlreadyStarted = Boolean(
    getNested(deployment, [
      "transactions",
      "graduation",
      "swaps",
      "tokenToStable",
      "execution"
    ])
  );
  if (
    nftOwner !== deployment.contracts.uniswapV4GraduationAdapter ||
    nftLiquidityBeforeFees === 0n ||
    (!swapsAlreadyStarted &&
      slot0AfterGraduation.sqrtPriceX96 !== expectedSqrt) ||
    position.project !== project.target ||
    position.token !== project.target ||
    position.stableToken !== stable.target
  ) {
    throw new Error("Official Uniswap v4 position verification failed");
  }
  if (
    graduated.stableAmount !== graduationExecuted.migratedCash ||
    graduated.stableUsed + position.stableDust !== graduationExecuted.migratedCash ||
    await stable.balanceOf(adapter.target) !== position.stableDust
  ) {
    throw new Error("Migrated stable accounting mismatch");
  }

  const projectAdapterAllowance = await stable.allowance(
    project.target,
    adapter.target
  );
  const adapterPermit2Allowance = await stable.allowance(
    adapter.target,
    permit2.target
  );
  const permit2PositionAllowance = await permit2.allowance(
    adapter.target,
    stable.target,
    deployment.officialUniswapV4.positionManager
  );
  if (
    projectAdapterAllowance !== 0n ||
    adapterPermit2Allowance !== 0n ||
    permit2PositionAllowance.amount !== 0n
  ) {
    throw new Error("Graduation left a non-zero allowance");
  }

  let protocolPositionLock =
    deployment.graduationProgress?.protocolPositionLock;
  if (!protocolPositionLock) {
    protocolPositionLock = await verifyProtocolPositionRemovalLock({
      adapter,
      positionManager,
      key,
      position
    });
    deployment.graduationProgress.protocolPositionLock =
      protocolPositionLock;
    saveDeployment(deployment);
  }

  const thirdPartyMint = await ensureThirdPartyPosition({
    deployment,
    signer: userB,
    stable,
    project,
    adapterPosition: position,
    positionManager,
    permit2,
    key
  });

  const userBTokenBalance = await project.balanceOf(userB.address);
  const tokenInput =
    userBTokenBalance / 2n < ethers.parseUnits("1000", 18)
      ? userBTokenBalance / 2n
      : ethers.parseUnits("1000", 18);
  if (tokenInput === 0n) throw new Error("UserB has no SXSG for the v4 swap");
  const tokenToStable = await executeExactInputSwap({
    deployment,
    keyName: "tokenToStable",
    label: "Uniswap v4 SXSG -> USDGTest",
    signer: userB,
    tokenIn: project,
    tokenOut: stable,
    key,
    amountIn: tokenInput,
    quoter,
    permit2,
    router
  });

  const stableInput = BigInt(tokenToStable.actualOutput) / 2n;
  if (stableInput === 0n) throw new Error("SXSG -> USDGTest returned too little");
  const stableToToken = await executeExactInputSwap({
    deployment,
    keyName: "stableToToken",
    label: "Uniswap v4 USDGTest -> SXSG",
    signer: userB,
    tokenIn: stable,
    tokenOut: project,
    key,
    amountIn: stableInput,
    quoter,
    permit2,
    router
  });

  const thirdPartyRemoval = await removeThirdPartyPosition({
    deployment,
    signer: userB,
    stable,
    project,
    positionManager,
    key,
    mintResult: thirdPartyMint
  });

  let feeBefore = deployment.graduationProgress?.feeCollection?.before;
  if (!feeBefore) {
    feeBefore = {
      issuerClaimable: (await project.claimableFees(owner.address)).toString(),
      nodeClaimable: (await project.claimableFees(userA.address)).toString(),
      nodeStableBalance: (await stable.balanceOf(userA.address)).toString(),
      platformClaimable: (
        await project.claimableFees(deployment.roles.platformPayout)
      ).toString(),
      projectStableBalance: (await stable.balanceOf(project.target)).toString(),
      totalSupply: (await project.totalSupply()).toString(),
      classifiedSupply: (
        (await project.supplyUserTotal()) +
        (await project.supplyNode()) +
        (await project.supplyPledged())
      ).toString(),
      protocolNftLiquidity: (
        await positionManager.getPositionLiquidity(position.tokenId)
      ).toString()
    };
    deployment.graduationProgress.feeCollection = { before: feeBefore };
    saveDeployment(deployment);
  }
  if (feeBefore.nodeClaimable == null || feeBefore.nodeStableBalance == null) {
    throw new Error("Fee checkpoint is missing UserA node accounting");
  }
  if (BigInt(feeBefore.totalSupply) !== BigInt(feeBefore.classifiedSupply)) {
    throw new Error("Supply classification invariant failed before fee collection");
  }

  const collect = await checkpointedTransaction(
    deployment,
    ["transactions", "graduation", "collectAndDistribute"],
    "Collect and distribute Uniswap v4 LP fees",
    () => project.connect(userC).collectAndDistribute()
  );
  const distributed = parseEvent(
    collect.receipt,
    project,
    "LPFeeDistributed"
  );
  let feeAfter =
    deployment.graduationProgress?.feeCollection?.afterDistribution;
  if (!feeAfter) {
    feeAfter = {
      totalSupply: (await project.totalSupply()).toString(),
      classifiedSupply: (
        (await project.supplyUserTotal()) +
        (await project.supplyNode()) +
        (await project.supplyPledged())
      ).toString(),
      issuerClaimable: (await project.claimableFees(owner.address)).toString(),
      nodeClaimable: (await project.claimableFees(userA.address)).toString(),
      nodeStableBalance: (await stable.balanceOf(userA.address)).toString(),
      platformClaimable: (
        await project.claimableFees(deployment.roles.platformPayout)
      ).toString(),
      projectStableBalance: (await stable.balanceOf(project.target)).toString(),
      protocolNftLiquidity: (
        await positionManager.getPositionLiquidity(position.tokenId)
      ).toString()
    };
    deployment.graduationProgress.feeCollection.afterDistribution = feeAfter;
    saveDeployment(deployment);
  }
  const supplyAfterCollection = BigInt(feeAfter.totalSupply);
  const classifiedAfterCollection = BigInt(feeAfter.classifiedSupply);
  const issuerClaimableAfter = BigInt(feeAfter.issuerClaimable);
  const nodeClaimableAfterDistribution = BigInt(feeAfter.nodeClaimable);
  const platformClaimableAfter = BigInt(feeAfter.platformClaimable);
  const projectStableAfterDistribution = BigInt(feeAfter.projectStableBalance);
  const nftLiquidityAfterFees = await positionManager.getPositionLiquidity(
    position.tokenId
  );
  const positionAfterFees = await adapter.positions(poolId);
  const slot0AfterSwaps = await stateView.getSlot0(poolId);
  const activeLiquidityAfterSwaps = await stateView.getLiquidity(poolId);
  const burnedFromSupply =
    BigInt(feeBefore.totalSupply) - supplyAfterCollection;
  const stableBalanceIncrease =
    projectStableAfterDistribution - BigInt(feeBefore.projectStableBalance);
  const issuerClaimableIncrease =
    issuerClaimableAfter - BigInt(feeBefore.issuerClaimable);
  const nodeClaimableIncrease =
    nodeClaimableAfterDistribution - BigInt(feeBefore.nodeClaimable);
  const platformClaimableIncrease =
    platformClaimableAfter - BigInt(feeBefore.platformClaimable);
  if (
    distributed.args.burnedTokens === 0n ||
    distributed.args.distributedUsdt === 0n ||
    distributed.args.burnedTokens !== burnedFromSupply ||
    distributed.args.distributedUsdt !== stableBalanceIncrease ||
    distributed.args.nodePart +
        distributed.args.creatorPart +
        distributed.args.platformPart !==
      distributed.args.distributedUsdt ||
    issuerClaimableIncrease !== distributed.args.creatorPart ||
    nodeClaimableIncrease !== distributed.args.nodePart ||
    platformClaimableIncrease !== distributed.args.platformPart ||
    supplyAfterCollection !== classifiedAfterCollection ||
    nftLiquidityAfterFees !== BigInt(feeAfter.protocolNftLiquidity) ||
    nftLiquidityAfterFees !== BigInt(feeBefore.protocolNftLiquidity) ||
    positionAfterFees.stableDust !== 0n
  ) {
    throw new Error("LP fee balance, distribution, or supply verification failed");
  }

  if (nodeClaimableAfterDistribution === 0n) {
    throw new Error("UserA has no node fees to claim after LP distribution");
  }
  const claimNodeFees = await checkpointedTransaction(
    deployment,
    ["transactions", "graduation", "nodeClaimFees"],
    "Claim UserA node LP fees",
    () => project.connect(userA).claimFees()
  );
  const feesClaimed = parseEvent(claimNodeFees.receipt, project, "FeesClaimed");
  const nodeStableAfterClaim = await stable.balanceOf(userA.address);
  const nodeClaimableAfterClaim = await project.claimableFees(userA.address);
  const projectStableAfterNodeClaim = await stable.balanceOf(project.target);
  if (
    ethers.getAddress(feesClaimed.args.user) !== ethers.getAddress(userA.address) ||
    feesClaimed.args.amount !== nodeClaimableAfterDistribution ||
    nodeStableAfterClaim - BigInt(feeAfter.nodeStableBalance) !==
      feesClaimed.args.amount ||
    nodeClaimableAfterClaim !== 0n ||
    projectStableAfterDistribution - projectStableAfterNodeClaim !==
      feesClaimed.args.amount
  ) {
    throw new Error("UserA node fee claim verification failed");
  }

  const accountBalances = [];
  for (const account of [
    deployment.accounts.owner,
    ...deployment.accounts.users
  ]) {
    accountBalances.push({
      label: account.label,
      address: account.address,
      nativeWei: (await ethers.provider.getBalance(account.address)).toString(),
      usdGTest: (await stable.balanceOf(account.address)).toString(),
      sxsg: (await project.balanceOf(account.address)).toString()
    });
  }

  deployment.status.graduationVerified = true;
  deployment.status.graduationTestedAgainstOfficialUniswapV4 = true;
  deployment.status.note =
    "Live/fork closure passed with resumable checkpoints: exact graduation accounting and price, official PositionManager LP lock selector, third-party LP add/remove, bidirectional Universal Router swaps, zero temporary allowances, exact LP-fee allocation, and UserA node-fee claim were verified.";
  deployment.accounts.balances = accountBalances;
  deployment.graduationProgress.completed = true;
  deployment.graduationVerification = {
    projectState: Number(await project.projectState()),
    poolId,
    poolKey: key,
    hook: await project.graduationHookOrLock(),
    hookFlags: `0x${HOOK_FLAGS.toString(16)}`,
    hookFlagCheck:
      (BigInt(await project.graduationHookOrLock()) & ALL_HOOK_MASK) ===
      HOOK_FLAGS,
    migratedCash: graduationExecuted.migratedCash.toString(),
    graduationPrice: graduationExecuted.graduationPrice.toString(),
    pledgedBurned: graduationExecuted.pledgedBurned.toString(),
    expectedSqrtPriceX96: expectedSqrt.toString(),
    stableUsed: graduated.stableUsed.toString(),
    stableDustAtMigration: position.stableDust.toString(),
    tokenId: position.tokenId.toString(),
    nftOwner,
    nftLiquidity: nftLiquidityAfterFees.toString(),
    tickLower: Number(position.tickLower),
    tickUpper: Number(position.tickUpper),
    accountingAfterGraduation: {
      reserveCash: (await project.reserveCash()).toString(),
      floorPool: (await project.floorPool()).toString(),
      supplyPledged: (await project.supplyPledged()).toString(),
      totalPledgeDebt: (await project.totalPledgeDebt()).toString(),
      projectToAdapterAllowance: projectAdapterAllowance.toString(),
      adapterToPermit2Allowance: adapterPermit2Allowance.toString(),
      permit2ToPositionManagerAllowance:
        permit2PositionAllowance.amount.toString()
    },
    slot0AfterGraduation: {
      sqrtPriceX96: slot0AfterGraduation.sqrtPriceX96.toString(),
      tick: Number(slot0AfterGraduation.tick),
      protocolFee: Number(slot0AfterGraduation.protocolFee),
      lpFee: Number(slot0AfterGraduation.lpFee)
    },
    slot0AfterSwaps: {
      sqrtPriceX96: slot0AfterSwaps.sqrtPriceX96.toString(),
      tick: Number(slot0AfterSwaps.tick),
      protocolFee: Number(slot0AfterSwaps.protocolFee),
      lpFee: Number(slot0AfterSwaps.lpFee),
      activeLiquidity: activeLiquidityAfterSwaps.toString()
    },
    allowancesAfterGraduation: {
      projectToAdapter: projectAdapterAllowance.toString(),
      adapterToPermit2: adapterPermit2Allowance.toString(),
      permit2ToPositionManager: permit2PositionAllowance.amount.toString()
    },
    protocolPositionLock,
    thirdPartyLp: {
      mint: thirdPartyMint,
      removal: thirdPartyRemoval
    },
    swaps: {
      tokenToStable,
      stableToToken
    },
    lpFeeDistribution: {
      nodeSubscriber: userA.address,
      burnedTokens: distributed.args.burnedTokens.toString(),
      distributedStable: distributed.args.distributedUsdt.toString(),
      nodePart: distributed.args.nodePart.toString(),
      creatorPart: distributed.args.creatorPart.toString(),
      platformPart: distributed.args.platformPart.toString(),
      totalSupplyBefore: feeBefore.totalSupply,
      totalSupplyAfter: supplyAfterCollection.toString(),
      classifiedSupplyAfter: classifiedAfterCollection.toString(),
      issuerClaimableBefore: feeBefore.issuerClaimable,
      issuerClaimableAfter: issuerClaimableAfter.toString(),
      nodeClaimableBefore: feeBefore.nodeClaimable,
      nodeClaimableAfterDistribution:
        nodeClaimableAfterDistribution.toString(),
      platformClaimableBefore: feeBefore.platformClaimable,
      platformClaimableAfter: platformClaimableAfter.toString(),
      projectStableBefore: feeBefore.projectStableBalance,
      projectStableAfterDistribution:
        projectStableAfterDistribution.toString(),
      projectStableAfterNodeClaim: projectStableAfterNodeClaim.toString(),
      nodeClaim: {
        claimedAmount: feesClaimed.args.amount.toString(),
        stableBefore: feeAfter.nodeStableBalance,
        stableAfter: nodeStableAfterClaim.toString(),
        claimableAfter: nodeClaimableAfterClaim.toString(),
        txHash: claimNodeFees.txHash,
        blockNumber: claimNodeFees.blockNumber,
        gasUsed: claimNodeFees.gasUsed
      }
    }
  };
  saveDeployment(deployment);

  console.log(
    json({
      verified: true,
      poolId,
      tokenId: position.tokenId,
      protocolPositionLock,
      thirdPartyLp: deployment.graduationVerification.thirdPartyLp,
      swaps: deployment.graduationVerification.swaps,
      lpFeeDistribution: deployment.graduationVerification.lpFeeDistribution,
      deploymentRecord: DEPLOYMENT_PATH
    })
  );
}

module.exports = { main };

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
