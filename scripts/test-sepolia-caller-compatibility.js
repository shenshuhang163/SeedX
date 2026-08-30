const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");

const { ethers } = hre;

const ROOT = path.join(__dirname, "..");
const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "sepolia.json");
const ACCOUNT_PATH = path.join(ROOT, "deployments", "sepolia-test-accounts.json");
const SEPOLIA_CHAIN_ID = 11155111n;
const ACTION_GAS_LIMIT = 12_000_000n;
const APPROVAL_GAS_LIMIT = 500_000n;
const MIN_NATIVE_BUFFER = ethers.parseEther("0.005");
const STABLE_MINT_UNITS = 100_000n;
const TRADE_STABLE_UNITS = 2_000n;
const NODE_COUNT = 100n;
const EIP_7702_PREFIX = "0xef0100";
const ACTOR_KINDS = Object.freeze(["eip7702", "eoa", "contract"]);
const REQUIRED_ACTIONS = Object.freeze([
  "createProject",
  "subscribeNode",
  "buy",
  "sell",
  "pledgeBuy",
  "lockNode"
]);
const ACTION_EVENTS = Object.freeze({
  createProject: Object.freeze({
    artifact: "SeedXPlatform",
    eventName: "ProjectCreated",
    actorField: "issuer"
  }),
  subscribeNode: Object.freeze({
    artifact: "SeedXProject",
    eventName: "NodeSubscribed",
    actorField: "user"
  }),
  buy: Object.freeze({
    artifact: "SeedXProject",
    eventName: "Buy",
    actorField: "buyer"
  }),
  sell: Object.freeze({
    artifact: "SeedXProject",
    eventName: "Sell",
    actorField: "seller"
  }),
  pledgeBuy: Object.freeze({
    artifact: "SeedXProject",
    eventName: "PledgeCreated",
    actorField: "user"
  }),
  lockNode: Object.freeze({
    artifact: "SeedXProject",
    eventName: "NodeLocked",
    actorField: "user"
  })
});
const CONTRACT_CALLER_INTERFACE = new ethers.Interface([
  "function callTarget(address target, bytes data)"
]);
const forbiddenSecrets = new Set();

function fail(message) {
  throw new Error(message);
}

function json(value) {
  return JSON.stringify(
    value,
    (key, item) => (typeof item === "bigint" ? item.toString() : item),
    2
  );
}

function normalizePrivateKey(privateKey) {
  if (typeof privateKey !== "string" || !/^(?:0x)?[0-9a-fA-F]{64}$/.test(privateKey)) {
    fail("Sepolia test account private key is missing or invalid");
  }
  return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
}

function rememberSecret(privateKey) {
  forbiddenSecrets.add(normalizePrivateKey(privateKey).slice(2).toLowerCase());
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
  for (let index = 0; index < pathParts.length - 1; index += 1) {
    const part = pathParts[index];
    if (!current[part] || typeof current[part] !== "object") current[part] = {};
    current = current[part];
  }
  current[pathParts[pathParts.length - 1]] = value;
}

function saveDeployment(deployment) {
  deployment.generatedAt = new Date().toISOString();
  const serialized = `${json(deployment)}\n`;
  if (/"(?:privateKey|mnemonic|seedPhrase|secret)"\s*:/i.test(serialized)) {
    fail("Caller-compatibility evidence contains a forbidden secret field");
  }
  const lower = serialized.toLowerCase();
  for (const secret of forbiddenSecrets) {
    if (lower.includes(secret)) fail("Caller-compatibility evidence contains private key material");
  }
  fs.writeFileSync(DEPLOYMENT_PATH, serialized);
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
    if (!receipt) fail(`${label} transaction is still pending`);
    if (receipt.status !== 1) {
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
    if (!transaction?.hash) fail(`${label} did not return a submitted transaction`);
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

  if (!receipt) fail(`${label} transaction is still pending`);
  if (receipt.status !== 1) {
    setNested(deployment, pathParts, {
      ...record,
      ...transactionRecord(receipt, { status: "failed" })
    });
    saveDeployment(deployment);
    fail(`${label} failed: ${receipt.hash}`);
  }

  const confirmed = {
    ...record,
    ...transactionRecord(receipt)
  };
  setNested(deployment, pathParts, confirmed);
  saveDeployment(deployment);
  console.log(`${label}: ${receipt.hash}`);
  return { record: confirmed, receipt };
}

function classifyCode(code) {
  const normalized = String(code || "0x").toLowerCase();
  const codeBytes = normalized === "0x" ? 0 : (normalized.length - 2) / 2;
  if (codeBytes === 0) {
    return { walletType: "eoa", codeBytes, delegateTarget: null };
  }
  if (
    codeBytes === 23 &&
    normalized.startsWith(EIP_7702_PREFIX) &&
    /^0xef0100[0-9a-f]{40}$/.test(normalized)
  ) {
    return {
      walletType: "eip7702",
      codeBytes,
      delegateTarget: ethers.getAddress(`0x${normalized.slice(8)}`)
    };
  }
  return { walletType: "contract", codeBytes, delegateTarget: null };
}

async function codeEvidence(address, blockTag = "latest") {
  const requestedBlock =
    blockTag === "latest" ? await ethers.provider.getBlock("latest") : await ethers.provider.getBlock(blockTag);
  if (!requestedBlock) fail(`Code-evidence block is unavailable for ${address}`);
  const code = await ethers.provider.getCode(address, requestedBlock.number);
  const classification = classifyCode(code);
  return {
    address: ethers.getAddress(address),
    walletType: classification.walletType,
    codeBytes: classification.codeBytes,
    codeHash: ethers.keccak256(code),
    delegationPrefix:
      classification.walletType === "eip7702" ? EIP_7702_PREFIX : null,
    delegateTarget: classification.delegateTarget,
    blockNumber: requestedBlock.number,
    blockHash: requestedBlock.hash
  };
}

function requireWalletType(evidence, expected, label) {
  if (evidence.walletType !== expected) {
    fail(`${label} is ${evidence.walletType}, expected ${expected}`);
  }
}

function readTestWallets(deployment) {
  if (!fs.existsSync(ACCOUNT_PATH)) {
    fail(`Missing internal Sepolia test account file: ${ACCOUNT_PATH}`);
  }
  const accounts = JSON.parse(fs.readFileSync(ACCOUNT_PATH, "utf8"));
  if (!accounts.owner || !Array.isArray(accounts.users) || accounts.users.length !== 4) {
    fail(`Invalid Sepolia test account file: ${ACCOUNT_PATH}`);
  }
  const records = [accounts.owner, ...accounts.users];
  const publicRecords = [deployment.accounts?.owner, ...(deployment.accounts?.users || [])];
  if (publicRecords.length !== records.length) {
    fail("Deployment public accounts do not match the internal test account count");
  }

  const wallets = records.map((account, index) => {
    const privateKey = normalizePrivateKey(account.privateKey);
    rememberSecret(privateKey);
    const wallet = new ethers.Wallet(privateKey, ethers.provider);
    const declared = ethers.getAddress(account.address);
    if (wallet.address !== declared) {
      fail(`Sepolia test account ${index} address does not match its private key`);
    }
    if (
      !publicRecords[index] ||
      ethers.getAddress(publicRecords[index].address) !== declared
    ) {
      fail(`Sepolia test account ${index} does not match deployments/sepolia.json`);
    }
    return {
      label: account.label || publicRecords[index].label || `account-${index}`,
      wallet,
      privateKey
    };
  });

  return { owner: wallets[0], users: wallets.slice(1), all: wallets };
}

function deriveTemporaryEoa(ownerPrivateKey, deployment, excludedAddresses) {
  const keyBytes = Buffer.from(normalizePrivateKey(ownerPrivateKey).slice(2), "hex");
  const domain = Buffer.from(
    [
      "SeedX Sepolia caller compatibility temporary EOA v1",
      deployment.build.sourceBundleHash,
      deployment.contracts.seedXPlatform,
      String(deployment.network.chainId)
    ].join(":"),
    "utf8"
  );
  try {
    for (let counter = 0; counter < 256; counter += 1) {
      const digest = crypto
        .createHmac("sha256", keyBytes)
        .update(domain)
        .update(Buffer.from([counter]))
        .digest("hex");
      const privateKey = `0x${digest}`;
      try {
        const wallet = new ethers.Wallet(privateKey, ethers.provider);
        if (!excludedAddresses.has(wallet.address.toLowerCase())) {
          rememberSecret(privateKey);
          return wallet;
        }
      } catch {
        // The probability of an invalid secp256k1 scalar is negligible; try the next domain byte.
      }
    }
  } finally {
    keyBytes.fill(0);
  }
  fail("Unable to derive a valid temporary EOA");
}

async function selectEip7702Wallet(testWallets, deployment) {
  const recordedAddress =
    deployment.verification?.callerCompatibility?.actors?.eip7702?.address;
  const preferredUsers = [...testWallets.users].sort((left, right) => {
    const leftIsUserC = String(left.label).toLowerCase() === "userc";
    const rightIsUserC = String(right.label).toLowerCase() === "userc";
    return Number(rightIsUserC) - Number(leftIsUserC);
  });
  const candidates = recordedAddress
    ? preferredUsers.filter(
        (entry) => entry.wallet.address.toLowerCase() === recordedAddress.toLowerCase()
      )
    : preferredUsers;
  if (candidates.length === 0) {
    fail("Recorded EIP-7702 actor is not a non-owner internal test user");
  }
  for (const entry of candidates) {
    const evidence = await codeEvidence(entry.wallet.address);
    if (evidence.walletType === "eip7702") return { ...entry, evidence };
  }
  fail("No existing Sepolia test account currently has an EIP-7702 delegation designator");
}

async function checkpointedDeployment(deployment, owner) {
  const pathParts = [
    "transactions",
    "callerCompatibility",
    "setup",
    "contractCallerDeployment"
  ];
  const factory = await ethers.getContractFactory("ContractCaller", owner);
  const result = await checkpointedTransaction(
    deployment,
    pathParts,
    "Deploy caller-compatibility ContractCaller",
    async () => {
      const contract = await factory.deploy();
      const transaction = contract.deploymentTransaction();
      if (!transaction) fail("ContractCaller deployment transaction is unavailable");
      return transaction;
    }
  );
  const address = result.receipt.contractAddress;
  if (!address) fail("ContractCaller deployment receipt has no contract address");
  const normalized = ethers.getAddress(address);
  const record = {
    ...getNested(deployment, pathParts),
    contractAddress: normalized
  };
  setNested(deployment, pathParts, record);
  saveDeployment(deployment);
  const evidence = await codeEvidence(normalized, result.receipt.blockNumber);
  requireWalletType(evidence, "contract", "ContractCaller");
  return {
    address: normalized,
    contract: await ethers.getContractAt("ContractCaller", normalized, owner),
    evidence
  };
}

async function ensureNativeBalance(deployment, owner, actor, targetWei) {
  const balanceBefore = await ethers.provider.getBalance(actor.address);
  if (balanceBefore >= targetWei) {
    return {
      targetWei: targetWei.toString(),
      balanceBefore: balanceBefore.toString(),
      balanceAfter: balanceBefore.toString(),
      skipped: true
    };
  }
  if (actor.address.toLowerCase() === owner.address.toLowerCase()) {
    fail("The owner needs more Sepolia ETH to complete caller-compatibility acceptance");
  }
  const amount = targetWei - balanceBefore;
  const ownerBalance = await ethers.provider.getBalance(owner.address);
  if (ownerBalance <= amount + MIN_NATIVE_BUFFER) {
    fail("Owner balance cannot fund the caller-compatibility actor gas budget");
  }
  const attemptsPath = [
    "transactions",
    "callerCompatibility",
    "setup",
    "nativeFunding",
    actor.kind
  ];
  const attempts = getNested(deployment, attemptsPath) || {};
  const attemptKey = `attempt${Object.keys(attempts).length + 1}`;
  const funding = await checkpointedTransaction(
    deployment,
    [...attemptsPath, attemptKey],
    `Fund ${actor.kind} caller-compatibility gas`,
    () => owner.sendTransaction({ to: actor.address, value: amount })
  );
  const balanceAfter = await ethers.provider.getBalance(
    actor.address,
    funding.receipt.blockNumber
  );
  if (balanceAfter < targetWei) fail(`${actor.kind} gas funding target was not reached`);
  return {
    targetWei: targetWei.toString(),
    balanceBefore: balanceBefore.toString(),
    amount: amount.toString(),
    balanceAfter: balanceAfter.toString(),
    skipped: false,
    txHash: funding.receipt.hash,
    blockNumber: funding.receipt.blockNumber
  };
}

async function sendAsActor(actor, target, data, gasLimit = ACTION_GAS_LIMIT) {
  const normalizedTarget = ethers.getAddress(target);
  if (actor.kind === "contract") {
    return actor.contract
      .connect(actor.controller)
      .callTarget(normalizedTarget, data, { gasLimit });
  }
  return actor.signer.sendTransaction({ to: normalizedTarget, data, gasLimit });
}

function findEvent(receipt, contract, eventName) {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== contract.target.toLowerCase()) continue;
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === eventName) return parsed;
    } catch {
      // Ignore unrelated logs emitted by the same contract.
    }
  }
  fail(`${eventName} event is missing from ${receipt.hash}`);
}

async function recordActorAction({
  deployment,
  actor,
  action,
  label,
  target,
  data,
  eventContract,
  eventName,
  eventActorField,
  eventEvidence,
  postState,
  gasLimit = ACTION_GAS_LIMIT
}) {
  const transactionPath = [
    "transactions",
    "callerCompatibility",
    "actors",
    actor.kind,
    action
  ];
  const result = await checkpointedTransaction(
    deployment,
    transactionPath,
    label,
    () => sendAsActor(actor, target, data, gasLimit)
  );
  const transaction = await ethers.provider.getTransaction(result.receipt.hash);
  if (!transaction || !transaction.to) fail(`${label} transaction is unavailable`);

  const expectedOuterFrom =
    actor.kind === "contract" ? actor.controller.address : actor.address;
  const expectedOuterTo = actor.kind === "contract" ? actor.address : target;
  if (
    transaction.from.toLowerCase() !== expectedOuterFrom.toLowerCase() ||
    transaction.to.toLowerCase() !== expectedOuterTo.toLowerCase()
  ) {
    fail(`${label} outer transaction sender or target is invalid`);
  }

  const event = findEvent(result.receipt, eventContract, eventName);
  const eventActor = ethers.getAddress(event.args[eventActorField]);
  if (eventActor !== actor.address) {
    fail(`${label} event actor does not match the expected ${actor.kind} address`);
  }
  const actorCode = await codeEvidence(actor.address, result.receipt.blockNumber);
  requireWalletType(actorCode, actor.kind, `${label} actor`);
  const extractedEvent = eventEvidence ? eventEvidence(event) : {};
  const extractedPostState = postState
    ? await postState(result.receipt.blockNumber, event)
    : {};
  const evidence = {
    method: action,
    businessTarget: ethers.getAddress(target),
    callMode: actor.kind === "contract" ? "ContractCaller.callTarget" : "direct",
    txHash: result.receipt.hash,
    transactionType: Number(transaction.type),
    outerFrom: ethers.getAddress(transaction.from),
    outerTo: ethers.getAddress(transaction.to),
    blockNumber: result.receipt.blockNumber,
    blockHash: result.receipt.blockHash,
    gasUsed: result.receipt.gasUsed.toString(),
    event: {
      name: eventName,
      emitter: ethers.getAddress(eventContract.target),
      actorField: eventActorField,
      actor: eventActor,
      ...extractedEvent
    },
    actorCode,
    postState: extractedPostState
  };
  setNested(
    deployment,
    ["verification", "callerCompatibility", "actors", actor.kind, "actions", action],
    evidence
  );
  setNested(deployment, transactionPath, {
    ...getNested(deployment, transactionPath),
    actorType: actor.kind,
    actorAddress: actor.address,
    businessTarget: ethers.getAddress(target),
    method: action,
    outerFrom: evidence.outerFrom,
    outerTo: evidence.outerTo,
    transactionType: evidence.transactionType
  });
  saveDeployment(deployment);
  return { ...result, event, evidence };
}

async function checkpointedActorCall({
  deployment,
  actor,
  key,
  label,
  target,
  data,
  gasLimit = APPROVAL_GAS_LIMIT
}) {
  const pathParts = [
    "transactions",
    "callerCompatibility",
    "actors",
    actor.kind,
    key
  ];
  const result = await checkpointedTransaction(
    deployment,
    pathParts,
    label,
    () => sendAsActor(actor, target, data, gasLimit)
  );
  setNested(deployment, pathParts, {
    ...getNested(deployment, pathParts),
    actorType: actor.kind,
    actorAddress: actor.address,
    businessTarget: ethers.getAddress(target),
    method: key
  });
  saveDeployment(deployment);
  return result;
}

function compatibilitySymbols(sourceBundleHash) {
  const suffix = sourceBundleHash.slice(2, 10).toUpperCase();
  return {
    eip7702: `E${suffix}`,
    eoa: `O${suffix}`,
    contract: `C${suffix}`
  };
}

function projectName(kind) {
  if (kind === "eip7702") return "Caller Compat EIP7702";
  if (kind === "eoa") return "Caller Compat EOA";
  return "Caller Compat Contract";
}

function projectParamsFromPlan(plan) {
  return {
    tokenName: plan.tokenName,
    tokenSymbol: plan.tokenSymbol,
    scaleTier: plan.scaleTier,
    nodeCount: plan.nodeCount,
    nodePrice: plan.nodePrice,
    maxNodesPerAddress: plan.maxNodesPerAddress,
    altToken: plan.altToken,
    altTokenPerNode: plan.altTokenPerNode,
    minSingleBuy: plan.minSingleBuy,
    feeNodeBps: plan.feeNodeBps,
    feeIssuerBps: plan.feeIssuerBps,
    taxNodeBps: plan.taxNodeBps,
    taxIssuerBps: plan.taxIssuerBps,
    maxCreationFee: plan.maxCreationFee,
    expectedTierVersion: plan.expectedTierVersion,
    deadline: plan.deadline
  };
}

async function mintStableForActor(deployment, stable, owner, actor, amount) {
  const pathParts = [
    "transactions",
    "callerCompatibility",
    "setup",
    "stableMint",
    actor.kind
  ];
  const result = await checkpointedTransaction(
    deployment,
    pathParts,
    `Mint caller-compatibility USDGTest to ${actor.kind}`,
    () => stable.connect(owner).mint(actor.address, amount)
  );
  const balance = await stable.balanceOf(actor.address, {
    blockTag: result.receipt.blockNumber
  });
  if (balance < amount) fail(`${actor.kind} stable-token mint evidence is invalid`);
  setNested(
    deployment,
    ["verification", "callerCompatibility", "setup", "stableMint", actor.kind],
    {
      recipient: actor.address,
      amount: amount.toString(),
      balanceAtBlock: balance.toString(),
      txHash: result.receipt.hash,
      blockNumber: result.receipt.blockNumber
    }
  );
  saveDeployment(deployment);
}

async function createCompatibilityProject({
  deployment,
  actor,
  platform,
  stable,
  symbol,
  stableUnit,
  nodePrice
}) {
  const planPath = [
    "verification",
    "callerCompatibility",
    "plans",
    "projects",
    actor.kind
  ];
  const transactionPath = [
    "transactions",
    "callerCompatibility",
    "actors",
    actor.kind,
    "createProject"
  ];
  const latest = await ethers.provider.getBlock("latest");
  let plan = getNested(deployment, planPath);
  if (!plan) {
    plan = {
      tokenName: projectName(actor.kind),
      tokenSymbol: symbol,
      scaleTier: deployment.params.scaleTier,
      nodeCount: NODE_COUNT.toString(),
      nodePrice: nodePrice.toString(),
      maxNodesPerAddress: NODE_COUNT.toString(),
      altToken: ethers.ZeroAddress,
      altTokenPerNode: "0",
      minSingleBuy: stableUnit.toString(),
      feeNodeBps: 0,
      feeIssuerBps: 0,
      taxNodeBps: 0,
      taxIssuerBps: 0,
      maxCreationFee: (await platform.creationFee()).toString(),
      expectedTierVersion: (
        await platform.scaleTierVersion(deployment.params.scaleTier)
      ).toString(),
      deadline: String(latest.timestamp + 60 * 60)
    };
  } else if (
    !getNested(deployment, transactionPath)?.txHash &&
    BigInt(plan.deadline) <= BigInt(latest.timestamp)
  ) {
    plan.deadline = String(latest.timestamp + 60 * 60);
  }
  if (
    plan.tokenSymbol !== symbol ||
    plan.scaleTier.toLowerCase() !== deployment.params.scaleTier.toLowerCase()
  ) {
    fail(`${actor.kind} caller-compatibility project plan does not match this release`);
  }
  setNested(deployment, planPath, plan);
  saveDeployment(deployment);

  const symbolKey = ethers.id(symbol);
  const recordedCreation = getNested(deployment, transactionPath);
  const existingProject = await platform.projectBySymbol(symbolKey);
  if (!recordedCreation?.txHash && existingProject !== ethers.ZeroAddress) {
    fail(`${symbol} already exists without caller-compatibility transaction evidence`);
  }

  await checkpointedActorCall({
    deployment,
    actor,
    key: "approveCreationFee",
    label: `Approve ${actor.kind} caller-compatibility creation fee`,
    target: stable.target,
    data: stable.interface.encodeFunctionData("approve", [
      platform.target,
      ethers.MaxUint256
    ])
  });

  const creation = await recordActorAction({
    deployment,
    actor,
    action: "createProject",
    label: `Create ${actor.kind} caller-compatibility Project`,
    target: platform.target,
    data: platform.interface.encodeFunctionData("createProject", [
      projectParamsFromPlan(plan)
    ]),
    eventContract: platform,
    eventName: "ProjectCreated",
    eventActorField: "issuer",
    eventEvidence: (event) => ({
      project: ethers.getAddress(event.args.project),
      tokenSymbol: event.args.tokenSymbol,
      scaleTier: event.args.scaleTier
    }),
    postState: async (blockNumber, event) => {
      const project = await ethers.getContractAt(
        "SeedXProject",
        event.args.project,
        ethers.provider
      );
      return {
        project: ethers.getAddress(event.args.project),
        issuer: await project.issuer({ blockTag: blockNumber }),
        projectState: Number(await project.projectState({ blockTag: blockNumber }))
      };
    }
  });
  if (
    creation.event.args.tokenSymbol !== symbol ||
    creation.event.args.scaleTier.toLowerCase() !== deployment.params.scaleTier.toLowerCase()
  ) {
    fail(`${actor.kind} ProjectCreated metadata is invalid`);
  }
  const projectAddress = await platform.projectBySymbol(symbolKey);
  if (
    projectAddress === ethers.ZeroAddress ||
    projectAddress.toLowerCase() !== creation.event.args.project.toLowerCase()
  ) {
    fail(`${actor.kind} caller-compatibility Project address is invalid`);
  }
  const project = await ethers.getContractAt(
    "SeedXProject",
    projectAddress,
    ethers.provider
  );
  if ((await project.issuer()).toLowerCase() !== actor.address.toLowerCase()) {
    fail(`${actor.kind} caller-compatibility Project issuer is invalid`);
  }
  setNested(
    deployment,
    ["verification", "callerCompatibility", "projects", actor.kind],
    {
      symbol,
      address: ethers.getAddress(projectAddress),
      issuerType: actor.kind,
      issuer: actor.address,
      nodeCount: NODE_COUNT.toString(),
      nodePrice: nodePrice.toString()
    }
  );
  saveDeployment(deployment);
  return project;
}

async function subscribeAsActor({ deployment, actor, project, stable }) {
  const existingTransaction = getNested(deployment, [
    "transactions",
    "callerCompatibility",
    "actors",
    actor.kind,
    "subscribeNode"
  ]);
  const currentState = await project.projectState();
  if (!existingTransaction?.txHash && currentState !== 0n) {
    fail(`${actor.kind} subscription target is no longer in NodeSale`);
  }
  await checkpointedActorCall({
    deployment,
    actor,
    key: "approveNodeSubscription",
    label: `Approve ${actor.kind} caller-compatibility node subscription`,
    target: stable.target,
    data: stable.interface.encodeFunctionData("approve", [
      project.target,
      ethers.MaxUint256
    ])
  });
  const subscription = await recordActorAction({
    deployment,
    actor,
    action: "subscribeNode",
    label: `Subscribe ${actor.kind} caller-compatibility nodes`,
    target: project.target,
    data: project.interface.encodeFunctionData("subscribeNode", [NODE_COUNT]),
    eventContract: project,
    eventName: "NodeSubscribed",
    eventActorField: "user",
    eventEvidence: (event) => ({
      nodes: event.args.nodes.toString(),
      stablePaid: event.args.usdtAmount.toString(),
      tokenAmount: event.args.tokenAmount.toString()
    }),
    postState: async (blockNumber) => ({
      projectState: Number(await project.projectState({ blockTag: blockNumber })),
      nodeSold: (await project.nodeSold({ blockTag: blockNumber })).toString(),
      nodeSoldByActor: (
        await project.nodeSoldBy(actor.address, { blockTag: blockNumber })
      ).toString()
    })
  });
  if (
    subscription.event.args.nodes !== NODE_COUNT ||
    (await project.projectState({ blockTag: subscription.receipt.blockNumber })) !== 2n ||
    (await project.nodeSoldBy(actor.address, {
      blockTag: subscription.receipt.blockNumber
    })) !== NODE_COUNT
  ) {
    fail(`${actor.kind} node subscription did not enter Trading with the expected owner`);
  }
}

async function tradeAsActor({ deployment, actor, project, stable, cashIn }) {
  const actorPlanPath = [
    "verification",
    "callerCompatibility",
    "plans",
    "trading",
    actor.kind
  ];
  let plan = getNested(deployment, actorPlanPath);
  if (plan && plan.project.toLowerCase() !== project.target.toLowerCase()) {
    fail(`${actor.kind} trading plan targets a different Project`);
  }
  if (!plan) {
    plan = {
      project: ethers.getAddress(project.target),
      cashIn: cashIn.toString()
    };
    setNested(deployment, actorPlanPath, plan);
    saveDeployment(deployment);
  }

  await checkpointedActorCall({
    deployment,
    actor,
    key: "approveTradingStable",
    label: `Approve ${actor.kind} caller-compatibility trading stable`,
    target: stable.target,
    data: stable.interface.encodeFunctionData("approve", [
      project.target,
      ethers.MaxUint256
    ])
  });

  const buy = await recordActorAction({
    deployment,
    actor,
    action: "buy",
    label: `Execute ${actor.kind} caller-compatibility buy`,
    target: project.target,
    data: project.interface.encodeFunctionData("buy", [plan.cashIn, 0]),
    eventContract: project,
    eventName: "Buy",
    eventActorField: "buyer",
    eventEvidence: (event) => ({
      cashIn: event.args.cashIn.toString(),
      tokenOut: event.args.tokenOut.toString(),
      fee: event.args.fee.toString()
    }),
    postState: async (blockNumber) => ({
      tokenBalance: (
        await project.balanceOf(actor.address, { blockTag: blockNumber })
      ).toString(),
      projectState: Number(await project.projectState({ blockTag: blockNumber }))
    })
  });
  if (buy.event.args.cashIn !== BigInt(plan.cashIn) || buy.event.args.tokenOut === 0n) {
    fail(`${actor.kind} caller-compatibility buy evidence is invalid`);
  }
  const balanceAfterBuy = await project.balanceOf(actor.address, {
    blockTag: buy.receipt.blockNumber
  });
  if (!plan.sellTokenIn) {
    const sellTokenIn = balanceAfterBuy / 10n;
    if (sellTokenIn === 0n) fail(`${actor.kind} buy produced too few tokens to sell`);
    plan.sellTokenIn = sellTokenIn.toString();
    setNested(deployment, actorPlanPath, plan);
    saveDeployment(deployment);
  }

  const sell = await recordActorAction({
    deployment,
    actor,
    action: "sell",
    label: `Execute ${actor.kind} caller-compatibility sell`,
    target: project.target,
    data: project.interface.encodeFunctionData("sell", [plan.sellTokenIn, 0]),
    eventContract: project,
    eventName: "Sell",
    eventActorField: "seller",
    eventEvidence: (event) => ({
      tokenIn: event.args.tokenIn.toString(),
      cashOut: event.args.cashOut.toString(),
      fee: event.args.fee.toString(),
      profitTax: event.args.profitTax.toString()
    }),
    postState: async (blockNumber) => ({
      tokenBalance: (
        await project.balanceOf(actor.address, { blockTag: blockNumber })
      ).toString(),
      stableBalance: (
        await stable.balanceOf(actor.address, { blockTag: blockNumber })
      ).toString()
    })
  });
  if (sell.event.args.tokenIn !== BigInt(plan.sellTokenIn)) {
    fail(`${actor.kind} caller-compatibility sell evidence is invalid`);
  }
  const balanceAfterSell = await project.balanceOf(actor.address, {
    blockTag: sell.receipt.blockNumber
  });
  if (!plan.pledgeToken) {
    const pledgeToken = balanceAfterSell / 10n;
    if (pledgeToken === 0n) fail(`${actor.kind} has too few tokens to pledge`);
    plan.pledgeToken = pledgeToken.toString();
    plan.pledgeBuyToken = (pledgeToken * 5n).toString();
    setNested(deployment, actorPlanPath, plan);
    saveDeployment(deployment);
  }

  const existingPledge = getNested(deployment, [
    "transactions",
    "callerCompatibility",
    "actors",
    actor.kind,
    "pledgeBuy"
  ]);
  if (
    existingPledge?.status !== "confirmed" &&
    BigInt(plan.pledgeBuyToken) <= BigInt(plan.pledgeToken)
  ) {
    plan.pledgeBuyToken = (BigInt(plan.pledgeToken) * 5n).toString();
    setNested(deployment, actorPlanPath, plan);
    saveDeployment(deployment);
  }

  const pledgeData = project.interface.encodeFunctionData("pledgeBuy", [
    plan.pledgeToken,
    plan.pledgeBuyToken,
    ethers.MaxUint256
  ]);
  await ethers.provider.call({
    from: actor.address,
    to: project.target,
    data: pledgeData
  });

  const pledge = await recordActorAction({
    deployment,
    actor,
    action: "pledgeBuy",
    label: `Execute ${actor.kind} caller-compatibility pledge-buy`,
    target: project.target,
    data: pledgeData,
    eventContract: project,
    eventName: "PledgeCreated",
    eventActorField: "user",
    eventEvidence: (event) => ({
      pledgedToken: event.args.pledgedToken.toString(),
      boughtToken: event.args.boughtToken.toString(),
      borrowed: event.args.borrowed.toString(),
      userPay: event.args.userPay.toString()
    }),
    postState: async (blockNumber) => {
      const position = await project.pledgePosition(actor.address, {
        blockTag: blockNumber
      });
      return {
        amount: position.amount.toString(),
        debt: position.debt.toString(),
        costBasis: position.costBasis.toString()
      };
    }
  });
  if (
    pledge.event.args.pledgedToken !== BigInt(plan.pledgeToken) ||
    pledge.event.args.boughtToken !== BigInt(plan.pledgeBuyToken)
  ) {
    fail(`${actor.kind} caller-compatibility pledge-buy evidence is invalid`);
  }

  if (!plan.lockAmount) {
    plan.lockAmount = (await project.nodeTokenUnit()).toString();
    setNested(deployment, actorPlanPath, plan);
    saveDeployment(deployment);
  }
  const lockBalance = await project.balanceOf(actor.address);
  if (
    !getNested(deployment, [
      "transactions",
      "callerCompatibility",
      "actors",
      actor.kind,
      "lockNode"
    ])?.txHash &&
    lockBalance < BigInt(plan.lockAmount)
  ) {
    fail(`${actor.kind} has insufficient Project tokens for lockNode acceptance`);
  }

  const lock = await recordActorAction({
    deployment,
    actor,
    action: "lockNode",
    label: `Execute ${actor.kind} caller-compatibility node lock`,
    target: project.target,
    data: project.interface.encodeFunctionData("lockNode", [plan.lockAmount]),
    eventContract: project,
    eventName: "NodeLocked",
    eventActorField: "user",
    eventEvidence: (event) => ({ amount: event.args.amount.toString() }),
    postState: async (blockNumber) => {
      const node = await project.nodes(actor.address, { blockTag: blockNumber });
      return {
        totalLocked: node.totalLocked.toString(),
        claimed: node.claimed.toString(),
        isPresaleNode: node.isPresaleNode
      };
    }
  });
  const lockedNode = await project.nodes(actor.address, {
    blockTag: lock.receipt.blockNumber
  });
  if (
    lock.event.args.amount !== BigInt(plan.lockAmount) ||
    lockedNode.totalLocked !== BigInt(plan.lockAmount) ||
    lockedNode.isPresaleNode
  ) {
    fail(`${actor.kind} caller-compatibility node-lock evidence is invalid`);
  }
}

function addressesEqual(left, right) {
  try {
    return ethers.getAddress(left) === ethers.getAddress(right);
  } catch {
    return false;
  }
}

function expectedBusinessTarget(deployment, actor, action) {
  if (action === "createProject") return deployment.contracts?.seedXPlatform;
  if (action === "subscribeNode") return actor.subscriptionProject;
  return actor.tradingProject;
}

async function verifyRecordedCallerCompatibility(
  deployment,
  { sourceBundleHash, requireStatus = true } = {}
) {
  const compatibility = deployment.verification?.callerCompatibility;
  if (
    !compatibility ||
    Number(compatibility.schemaVersion) !== 1 ||
    compatibility.completed !== true
  ) {
    fail("Caller-compatibility evidence is missing or incomplete");
  }
  if (
    compatibility.sourceBundleHash?.toLowerCase() !== sourceBundleHash.toLowerCase() ||
    Number(compatibility.chainId) !== 11155111
  ) {
    fail("Caller-compatibility evidence belongs to another release or chain");
  }
  if (requireStatus && deployment.status?.callerCompatibilityVerified !== true) {
    fail("Deployment status does not mark caller compatibility as verified");
  }

  const coverage = Object.fromEntries(
    REQUIRED_ACTIONS.map((action) => [action, []])
  );
  const seenTransactions = new Set();
  let highestBlockNumber = 0;

  for (const kind of ACTOR_KINDS) {
    const actor = compatibility.actors?.[kind];
    if (
      !actor ||
      actor.walletType !== kind ||
      !addressesEqual(actor.address, actor.initialCode?.address)
    ) {
      fail(`${kind} actor metadata is incomplete`);
    }
    if (kind === "contract" && !addressesEqual(actor.controller, deployment.accounts?.owner?.address)) {
      fail("ContractCaller controller does not match the deployment owner");
    }

    for (const action of REQUIRED_ACTIONS) {
      const actionSpec = ACTION_EVENTS[action];
      const evidence = actor.actions?.[action];
      const transactionRecordEntry = getNested(deployment, [
        "transactions",
        "callerCompatibility",
        "actors",
        kind,
        action
      ]);
      if (
        !evidence ||
        evidence.method !== action ||
        !/^0x[0-9a-fA-F]{64}$/.test(evidence.txHash || "") ||
        !transactionRecordEntry ||
        transactionRecordEntry.txHash?.toLowerCase() !== evidence.txHash.toLowerCase()
      ) {
        fail(`${kind} ${action} transaction evidence is incomplete`);
      }
      const transactionKey = evidence.txHash.toLowerCase();
      if (seenTransactions.has(transactionKey)) {
        fail(`Duplicate caller-compatibility transaction: ${evidence.txHash}`);
      }
      seenTransactions.add(transactionKey);

      const receipt = await ethers.provider.getTransactionReceipt(evidence.txHash);
      if (!receipt || receipt.status !== 1) {
        fail(`${kind} ${action} receipt is missing or failed`);
      }
      const transaction = await ethers.provider.getTransaction(evidence.txHash);
      if (!transaction || !transaction.to) {
        fail(`${kind} ${action} transaction is unavailable`);
      }
      if (
        Number(evidence.blockNumber) !== receipt.blockNumber ||
        evidence.blockHash?.toLowerCase() !== receipt.blockHash.toLowerCase() ||
        Number(transactionRecordEntry.blockNumber) !== receipt.blockNumber ||
        transactionRecordEntry.status !== "confirmed"
      ) {
        fail(`${kind} ${action} receipt checkpoint does not match the chain`);
      }
      highestBlockNumber = Math.max(highestBlockNumber, receipt.blockNumber);

      const target = expectedBusinessTarget(deployment, actor, action);
      if (!target || !addressesEqual(evidence.businessTarget, target)) {
        fail(`${kind} ${action} business target does not match the manifest plan`);
      }
      const expectedOuterFrom = kind === "contract" ? actor.controller : actor.address;
      const expectedOuterTo = kind === "contract" ? actor.address : target;
      if (
        !addressesEqual(transaction.from, expectedOuterFrom) ||
        !addressesEqual(transaction.to, expectedOuterTo) ||
        !addressesEqual(evidence.outerFrom, expectedOuterFrom) ||
        !addressesEqual(evidence.outerTo, expectedOuterTo)
      ) {
        fail(`${kind} ${action} outer sender or target does not match the actor model`);
      }

      let businessData = transaction.data;
      if (kind === "contract") {
        let decodedOuter;
        try {
          decodedOuter = CONTRACT_CALLER_INTERFACE.decodeFunctionData(
            "callTarget",
            transaction.data
          );
        } catch {
          fail(`contract ${action} is not a ContractCaller.callTarget transaction`);
        }
        if (!addressesEqual(decodedOuter[0], target)) {
          fail(`contract ${action} inner target does not match the manifest plan`);
        }
        businessData = decodedOuter[1];
      }

      const eventContract = await ethers.getContractAt(
        actionSpec.artifact,
        target,
        ethers.provider
      );
      const functionFragment = eventContract.interface.getFunction(action);
      if (!functionFragment || businessData.slice(0, 10) !== functionFragment.selector) {
        fail(`${kind} ${action} calldata selector is invalid`);
      }
      try {
        eventContract.interface.decodeFunctionData(functionFragment, businessData);
      } catch {
        fail(`${kind} ${action} calldata cannot be decoded by the release ABI`);
      }

      const event = findEvent(receipt, eventContract, actionSpec.eventName);
      const eventActor = event.args[actionSpec.actorField];
      if (
        !addressesEqual(eventActor, actor.address) ||
        evidence.event?.name !== actionSpec.eventName ||
        evidence.event?.actorField !== actionSpec.actorField ||
        !addressesEqual(evidence.event?.emitter, target) ||
        !addressesEqual(evidence.event?.actor, actor.address)
      ) {
        fail(`${kind} ${action} event actor or emitter does not match the manifest`);
      }
      if (
        action === "createProject" &&
        (!addressesEqual(event.args.project, compatibility.projects?.[kind]?.address) ||
          event.args.tokenSymbol !== compatibility.projects?.[kind]?.symbol)
      ) {
        fail(`${kind} createProject event does not match the recorded Project`);
      }

      const actorCode = await codeEvidence(actor.address, receipt.blockNumber);
      if (
        actorCode.walletType !== kind ||
        !addressesEqual(actorCode.address, actor.address) ||
        actorCode.blockHash?.toLowerCase() !== receipt.blockHash.toLowerCase() ||
        evidence.actorCode?.walletType !== kind ||
        evidence.actorCode?.codeHash?.toLowerCase() !== actorCode.codeHash.toLowerCase() ||
        evidence.actorCode?.blockHash?.toLowerCase() !== actorCode.blockHash.toLowerCase()
      ) {
        fail(`${kind} ${action} caller code category does not match its receipt block`);
      }

      coverage[action].push(kind);
    }
  }

  const expectedTransactionCount = ACTOR_KINDS.length * REQUIRED_ACTIONS.length;
  if (
    seenTransactions.size !== expectedTransactionCount ||
    Number(compatibility.businessTransactionCount) !== expectedTransactionCount
  ) {
    fail("Caller-compatibility business transaction count is invalid");
  }
  for (const action of REQUIRED_ACTIONS) {
    if (
      json(coverage[action]) !== json(ACTOR_KINDS) ||
      json(compatibility.coverage?.[action]) !== json(ACTOR_KINDS)
    ) {
      fail(`${action} caller-compatibility coverage is invalid`);
    }
  }

  return {
    verified: true,
    readOnly: true,
    chainId: 11155111,
    sourceBundleHash,
    receiptCount: seenTransactions.size,
    highestBlockNumber,
    actors: Object.fromEntries(
      ACTOR_KINDS.map((kind) => [kind, compatibility.actors[kind].address])
    ),
    coverage
  };
}

function assertCompleteCoverage(deployment) {
  const coverage = {};
  const seenTransactions = new Set();
  for (const action of REQUIRED_ACTIONS) {
    coverage[action] = [];
    for (const kind of ACTOR_KINDS) {
      const evidence = getNested(deployment, [
        "verification",
        "callerCompatibility",
        "actors",
        kind,
        "actions",
        action
      ]);
      if (
        !evidence ||
        evidence.actorCode?.walletType !== kind ||
        !/^0x[0-9a-fA-F]{64}$/.test(evidence.txHash || "") ||
        evidence.event?.actor?.toLowerCase() !==
          deployment.verification.callerCompatibility.actors[kind].address.toLowerCase()
      ) {
        fail(`${kind} ${action} caller-compatibility evidence is incomplete`);
      }
      if (seenTransactions.has(evidence.txHash.toLowerCase())) {
        fail(`Duplicate caller-compatibility transaction: ${evidence.txHash}`);
      }
      seenTransactions.add(evidence.txHash.toLowerCase());
      coverage[action].push(kind);
    }
  }
  return { coverage, businessTransactionCount: seenTransactions.size };
}

function isVerifyOnlyRequested() {
  return (
    process.argv.slice(2).includes("--verify-only") ||
    process.env.CALLER_COMPATIBILITY_VERIFY_ONLY === "1"
  );
}

async function main({ verifyOnly = isVerifyOnlyRequested() } = {}) {
  if (Number(process.versions.node.split(".")[0]) !== 20) {
    fail(`Use Node.js 20.x; current runtime is ${process.version}`);
  }
  if (!fs.existsSync(DEPLOYMENT_PATH)) {
    fail(`Missing fresh Sepolia deployment record: ${DEPLOYMENT_PATH}`);
  }
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== SEPOLIA_CHAIN_ID || deployment.network?.chainId !== 11155111) {
    fail(`Caller compatibility requires live Ethereum Sepolia; chain id is ${network.chainId}`);
  }
  const sourceBundleHash = computeSourceBundleHash(ROOT);
  if (
    deployment.build?.sourceBundleHash?.toLowerCase() !==
    sourceBundleHash.toLowerCase()
  ) {
    fail("Fresh Sepolia deployment source bundle does not match the current contracts");
  }
  if (
    deployment.status?.platformProjectTestnetReady !== true ||
    deployment.status?.liveAcceptanceVerified !== true
  ) {
    fail("Run the full fresh Sepolia deployment before caller-compatibility acceptance");
  }
  for (const key of ["usdGTest", "seedXPlatform"]) {
    if (!deployment.contracts?.[key]) fail(`Deployment is missing contracts.${key}`);
  }
  if (!deployment.params?.scaleTier || !deployment.params?.projectConfigs?.SXSN) {
    fail("Deployment is missing the full Sepolia scale-tier configuration");
  }

  if (verifyOnly) {
    const verification = await verifyRecordedCallerCompatibility(deployment, {
      sourceBundleHash,
      requireStatus: true
    });
    console.log(json({ mode: "verify-only", ...verification }));
    return verification;
  }

  const testWallets = readTestWallets(deployment);
  const owner = testWallets.owner.wallet;
  const eipEntry = await selectEip7702Wallet(testWallets, deployment);
  const excludedAddresses = new Set(
    testWallets.all.map((entry) => entry.wallet.address.toLowerCase())
  );
  const temporaryEoa = deriveTemporaryEoa(
    testWallets.owner.privateKey,
    deployment,
    excludedAddresses
  );
  const temporaryEoaEvidence = await codeEvidence(temporaryEoa.address);
  requireWalletType(temporaryEoaEvidence, "eoa", "Temporary caller-compatibility EOA");

  deployment.verification ||= {};
  deployment.transactions ||= {};
  deployment.verification.callerCompatibility ||= {
    schemaVersion: 1,
    sourceBundleHash,
    chainId: 11155111,
    completed: false,
    startedAt: new Date().toISOString(),
    keyHandling: {
      temporaryEoaPrivateKeyPersisted: false,
      temporaryEoaPrivateKeyPrinted: false,
      derivation: "deterministic in-memory test-only derivation bound to the owner secret and release identity"
    },
    actors: {},
    projects: {},
    plans: {},
    setup: {}
  };
  const compatibility = deployment.verification.callerCompatibility;
  if (
    compatibility.sourceBundleHash.toLowerCase() !== sourceBundleHash.toLowerCase() ||
    Number(compatibility.chainId) !== 11155111
  ) {
    fail("Existing caller-compatibility evidence belongs to another release");
  }
  if (
    compatibility.actors?.eoa?.address &&
    compatibility.actors.eoa.address.toLowerCase() !== temporaryEoa.address.toLowerCase()
  ) {
    fail("Derived temporary EOA does not match the resumable manifest evidence");
  }

  const contractCaller = await checkpointedDeployment(deployment, owner);
  const contractCallerLatestEvidence = await codeEvidence(contractCaller.address);
  requireWalletType(contractCallerLatestEvidence, "contract", "ContractCaller");

  const actors = {
    eip7702: {
      kind: "eip7702",
      label: eipEntry.label,
      address: eipEntry.wallet.address,
      signer: eipEntry.wallet,
      initialCode: eipEntry.evidence
    },
    eoa: {
      kind: "eoa",
      label: "temporary-eoa",
      address: temporaryEoa.address,
      signer: temporaryEoa,
      initialCode: temporaryEoaEvidence
    },
    contract: {
      kind: "contract",
      label: "ContractCaller",
      address: contractCaller.address,
      controller: owner,
      contract: contractCaller.contract,
      initialCode: contractCaller.evidence
    }
  };
  for (const kind of ACTOR_KINDS) {
    const actor = actors[kind];
    compatibility.actors[kind] ||= {};
    compatibility.actors[kind] = {
      ...compatibility.actors[kind],
      label: actor.label,
      address: actor.address,
      walletType: kind,
      initialCode: actor.initialCode,
      controller:
        kind === "contract" ? ethers.getAddress(actor.controller.address) : null,
      actions: compatibility.actors[kind].actions || {}
    };
  }
  saveDeployment(deployment);

  const feeData = await ethers.provider.getFeeData();
  const feeCap =
    feeData.maxFeePerGas || feeData.gasPrice || ethers.parseUnits("2", "gwei");
  const directActorNativeTarget =
    ACTION_GAS_LIMIT * feeCap * 3n + MIN_NATIVE_BUFFER;
  if (!compatibility.completed) {
    compatibility.setup.nativeFunding ||= {};
    for (const kind of ["eip7702", "eoa"]) {
      compatibility.setup.nativeFunding[kind] = await ensureNativeBalance(
        deployment,
        owner,
        actors[kind],
        directActorNativeTarget
      );
    }
    saveDeployment(deployment);
  }

  const stable = await ethers.getContractAt(
    "MockSixDecimalToken",
    deployment.contracts.usdGTest,
    owner
  );
  const platform = await ethers.getContractAt(
    "SeedXPlatform",
    deployment.contracts.seedXPlatform,
    ethers.provider
  );
  if ((await platform.stableToken()).toLowerCase() !== stable.target.toLowerCase()) {
    fail("Caller-compatibility Platform stable token is invalid");
  }
  const stableDecimals = Number(await stable.decimals());
  const stableUnit = 10n ** BigInt(stableDecimals);
  const stableMintAmount = STABLE_MINT_UNITS * stableUnit;
  const tradeCashIn = TRADE_STABLE_UNITS * stableUnit;
  const nodePrice = BigInt(deployment.params.projectConfigs.SXSN.nodePrice);
  if (nodePrice * NODE_COUNT !== BigInt(deployment.params.nodeRaiseTarget)) {
    fail("Caller-compatibility Project does not satisfy the 30,000 stable node raise");
  }

  for (const kind of ACTOR_KINDS) {
    await mintStableForActor(
      deployment,
      stable,
      owner,
      actors[kind],
      stableMintAmount
    );
  }

  const symbols = compatibilitySymbols(sourceBundleHash);
  const projects = {};
  for (const kind of ACTOR_KINDS) {
    projects[kind] = await createCompatibilityProject({
      deployment,
      actor: actors[kind],
      platform,
      stable,
      symbol: symbols[kind],
      stableUnit,
      nodePrice
    });
  }

  const subscriptionProject = {
    eip7702: projects.contract,
    eoa: projects.eip7702,
    contract: projects.eoa
  };
  const tradingProject = {
    eip7702: projects.eoa,
    eoa: projects.contract,
    contract: projects.eip7702
  };
  for (const kind of ACTOR_KINDS) {
    compatibility.actors[kind].subscriptionProject = ethers.getAddress(
      subscriptionProject[kind].target
    );
    compatibility.actors[kind].tradingProject = ethers.getAddress(
      tradingProject[kind].target
    );
  }
  saveDeployment(deployment);

  for (const kind of ACTOR_KINDS) {
    await subscribeAsActor({
      deployment,
      actor: actors[kind],
      project: subscriptionProject[kind],
      stable
    });
  }
  for (const kind of ACTOR_KINDS) {
    await tradeAsActor({
      deployment,
      actor: actors[kind],
      project: tradingProject[kind],
      stable,
      cashIn: tradeCashIn
    });
  }

  const completion = assertCompleteCoverage(deployment);
  for (const kind of ACTOR_KINDS) {
    const latestCode = await codeEvidence(actors[kind].address);
    requireWalletType(latestCode, kind, `${kind} final actor`);
    compatibility.actors[kind].latestCode = latestCode;
  }
  compatibility.coverage = completion.coverage;
  compatibility.businessTransactionCount = completion.businessTransactionCount;
  compatibility.completed = true;
  compatibility.completedAt = new Date().toISOString();
  compatibility.testOnlyWarnings = [
    "The temporary EOA key exists only in process memory and is reproducibly derived for checkpoint recovery.",
    "ContractCaller is an unrestricted test helper, not a Safe or an EIP-1271 acceptance proof.",
    "All balances, Projects, and locked positions created by this script are Sepolia test evidence only."
  ];
  const finalVerification = await verifyRecordedCallerCompatibility(deployment, {
    sourceBundleHash,
    requireStatus: false
  });
  compatibility.lastVerifiedAt = new Date().toISOString();
  compatibility.lastVerifiedBlockNumber = finalVerification.highestBlockNumber;
  compatibility.verifiedReceiptCount = finalVerification.receiptCount;
  deployment.status.callerCompatibilityVerified = true;
  saveDeployment(deployment);

  console.log(
    json({
      verified: true,
      chainId: 11155111,
      sourceBundleHash,
      actors: Object.fromEntries(
        ACTOR_KINDS.map((kind) => [
          kind,
          {
            address: compatibility.actors[kind].address,
            subscriptionProject: compatibility.actors[kind].subscriptionProject,
            tradingProject: compatibility.actors[kind].tradingProject
          }
        ])
      ),
      projects: compatibility.projects,
      coverage: compatibility.coverage,
      businessTransactionCount: compatibility.businessTransactionCount,
      deploymentRecord: DEPLOYMENT_PATH
    })
  );
}

module.exports = { classifyCode, main, verifyRecordedCallerCompatibility };

if (require.main === module) {
  main().catch((error) => {
    console.error(error?.shortMessage || error?.message || String(error));
    process.exitCode = 1;
  });
}
