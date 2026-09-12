const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { computeSourceBundleHash } = require("./lib/source-bundle");
const { ECONOMIC_POLICY } = require("./lib/sepolia-v2");

const { ethers } = hre;

const ROOT = path.join(__dirname, "..");
const DOC_PATH = path.join(ROOT, "BSC测试网部署.md");
const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "bsc-testnet.json");
const DEPLOYMENTS_DIR = path.join(ROOT, "deployments");
const BSC_TESTNET_CHAIN_ID = 97n;
const LAUNCH_FAILED_STATE = 1n;
const NODE_COUNT = 150n;
const NODE_PRICE = ethers.parseUnits("200", 18);
const ALT_TOKEN_PER_NODE = ethers.parseUnits("10", 18);
const NODE_SALE_DURATION = 45;
const NODE_VESTING_CLIFF_DURATION = 30 * 24 * 60 * 60;
const NODE_VESTING_TOTAL_DURATION = 365 * 24 * 60 * 60;
const PRODUCTION_SCALE_TIER = ethers.id("standard-production-v2");

function normalizePrivateKey(value) {
  return value.startsWith("0x") ? value : `0x${value}`;
}

function mustMatch(content, regex, label) {
  const match = content.match(regex);
  if (!match) throw new Error(`Missing ${label} in ${DOC_PATH}`);
  return match[1].trim();
}

function readAccount(content, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const section = content.match(new RegExp(`${escaped}[\\s\\S]*?地址：([^\\s]+)[\\s\\S]*?私钥：([^\\s]+)`));
  if (!section) throw new Error(`Missing account ${label} in ${DOC_PATH}`);
  return {
    address: ethers.getAddress(section[1].trim()),
    privateKey: normalizePrivateKey(section[2].trim())
  };
}

function readConfig() {
  const content = fs.readFileSync(DOC_PATH, "utf8");
  return {
    owner: readAccount(content, "合约部署Owner"),
    userA: readAccount(content, "UserA")
  };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${expected.toString()}, got ${actual.toString()}`);
  }
}

function assertAddress(actual, expected, label) {
  const normalizedActual = ethers.getAddress(actual);
  const normalizedExpected = ethers.getAddress(expected);
  if (normalizedActual !== normalizedExpected) {
    throw new Error(`${label}: expected ${normalizedExpected}, got ${normalizedActual}`);
  }
}

function containsSecretKey(value) {
  if (Array.isArray(value)) return value.some(containsSecretKey);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, child]) => {
    const normalized = key.toLowerCase();
    return normalized.includes("privatekey") || normalized.includes("mnemonic") || containsSecretKey(child);
  });
}

function writeEvidence(filePath, evidence) {
  if (containsSecretKey(evidence)) throw new Error("Refusing to persist secret material in launch-failure evidence");
  const temporaryPath = `${filePath}.tmp`;
  const serialized = JSON.stringify(
    evidence,
    (_, value) => typeof value === "bigint" ? value.toString() : value,
    2
  );
  fs.writeFileSync(temporaryPath, `${serialized}\n`);
  fs.renameSync(temporaryPath, filePath);
}

function transactionRecord(tx, receipt, submittedAt) {
  return {
    txHash: tx.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed,
    submittedAt,
    confirmedAt: new Date().toISOString()
  };
}

async function sendAndWait(label, txPromise) {
  const submittedAt = new Date().toISOString();
  const tx = await txPromise;
  console.log(`${label} submitted: ${tx.hash}`);
  const receipt = await tx.wait(1);
  if (!receipt || receipt.status !== 1) throw new Error(`${label} reverted: ${tx.hash}`);
  console.log(`${label} confirmed: ${receipt.hash} block=${receipt.blockNumber} gas=${receipt.gasUsed}`);
  return { tx, receipt, record: transactionRecord(tx, receipt, submittedAt) };
}

async function deployedCodeHash(provider, deployment, key) {
  const address = ethers.getAddress(deployment.contracts?.[key]);
  const code = await provider.getCode(address);
  if (code === "0x") throw new Error(`No deployed code for ${key} at ${address}`);
  const actualHash = ethers.keccak256(code);
  const expectedHash = deployment.deploymentVerification?.runtimeChecks?.[key]?.codeHash;
  if (!expectedHash) throw new Error(`Missing verified runtime code hash for ${key}`);
  if (actualHash.toLowerCase() !== expectedHash.toLowerCase()) {
    throw new Error(`${key} live code hash does not match deployments/bsc-testnet.json`);
  }
  return { address, codeHash: actualHash };
}

async function verifyDeployment(provider, deployment, ownerAddress) {
  assert(deployment.network?.chainId === Number(BSC_TESTNET_CHAIN_ID), "Deployment must target BSC Testnet chain 97");
  assert(deployment.deploymentVerification?.sourceBundleHashMatch === true, "Deployment source verification is missing");
  assert(deployment.deploymentVerification?.implementationBytecodeMatch === true, "Implementation bytecode verification is missing");

  const localSourceBundleHash = computeSourceBundleHash(ROOT);
  if (deployment.build?.sourceBundleHash !== localSourceBundleHash) {
    throw new Error("Local source does not match the current BSC testnet deployment; redeploy before testing");
  }

  const codeChecks = {};
  for (const key of [
    "usdtTest",
    "standardProductionCurveTable",
    "pancakeInfinityCLGraduationAdapter",
    "seedXProjectRules",
    "seedXProjectImplementation",
    "seedXPlatform"
  ]) {
    codeChecks[key] = await deployedCodeHash(provider, deployment, key);
  }

  const platform = await ethers.getContractAt("SeedXPlatform", codeChecks.seedXPlatform.address, provider);
  assertAddress(await platform.stableToken(), codeChecks.usdtTest.address, "Platform stable token");
  assertAddress(await platform.projectImplementation(), codeChecks.seedXProjectImplementation.address, "Platform implementation");
  assertAddress(await platform.platformAdmin(), ownerAddress, "Platform admin");

  const productionTier = await platform.scaleTiers(PRODUCTION_SCALE_TIER);
  assert(productionTier.enabled, "standard-production-v2 tier is not enabled");
  assertAddress(
    productionTier.curveTable,
    codeChecks.standardProductionCurveTable.address,
    "standard-production-v2 curve"
  );
  assertAddress(
    productionTier.graduationAdapter,
    codeChecks.pancakeInfinityCLGraduationAdapter.address,
    "standard-production-v2 graduation adapter"
  );
  const curve = await ethers.getContractAt("ChunkedCurveTable", productionTier.curveTable, provider);
  assertEqual(await curve.paramsHash(), productionTier.curveParamsHash, "Production curve params hash");
  assertEqual(await curve.pointsHash(), productionTier.curvePointsHash, "Production curve points hash");
  assertEqual(await curve.rawPriceAtSupply(0), productionTier.fOpen, "Production curve opening price");

  return {
    platform,
    productionTier,
    sourceBundleHash: localSourceBundleHash,
    codeChecks
  };
}

function uniqueSymbol() {
  return `LF${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

async function unusedSymbol(platform) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const symbol = uniqueSymbol();
    const key = ethers.keccak256(ethers.toUtf8Bytes(symbol));
    if (await platform.projectBySymbol(key) === ethers.ZeroAddress) return { symbol, key };
  }
  throw new Error("Could not generate an unused project symbol");
}

async function waitPastDeadline(provider, deadline) {
  const maximumPolls = 60;
  for (let attempt = 0; attempt < maximumPolls; attempt++) {
    const block = await provider.getBlock("latest");
    if (!block) throw new Error("Cannot read latest BSC testnet block");
    if (BigInt(block.timestamp) > deadline) return block;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`BSC testnet time did not pass node-sale deadline ${deadline} within 60 seconds`);
}

async function waitForCode(provider, address, expectedCode) {
  for (let attempt = 0; attempt < 15; attempt++) {
    const code = await provider.getCode(address);
    if (code.toLowerCase() === expectedCode.toLowerCase()) return code;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`Created project clone code did not become visible at ${address}`);
}

function parseEvent(contract, receipt, eventName) {
  for (const log of receipt.logs) {
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === eventName) return parsed;
    } catch (_) {
      // Ignore logs emitted by other contracts in the transaction.
    }
  }
  return null;
}

async function projectSnapshot(project, stableToken, altToken, userAddress, projectAddress) {
  const node = await project.nodes(userAddress);
  return {
    state: await project.projectState(),
    nodeSold: await project.nodeSold(),
    userNodeSold: await project.nodeSoldBy(userAddress),
    node: {
      totalLocked: node.totalLocked,
      claimed: node.claimed,
      lockStart: node.lockStart,
      isPresaleNode: node.isPresaleNode
    },
    nodeCostBasisTotal: await project.nodeCostBasisTotal(userAddress),
    nodeCostBasisClaimed: await project.nodeCostBasisClaimed(userAddress),
    altTokenLocked: await project.altTokenLocked(userAddress),
    altTokenClaimed: await project.altTokenClaimed(userAddress),
    claimableAltToken: await project.claimableAltToken(userAddress),
    totalSupply: await project.totalSupply(),
    supplyNode: await project.supplyNode(),
    supplyUserTotal: await project.supplyUserTotal(),
    supplyPledged: await project.supplyPledged(),
    floorPool: await project.floorPool(),
    reserveCash: await project.reserveCash(),
    projectStableBalance: await stableToken.balanceOf(projectAddress),
    projectAltBalance: await altToken.balanceOf(projectAddress),
    userStableBalance: await stableToken.balanceOf(userAddress),
    userAltBalance: await altToken.balanceOf(userAddress)
  };
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const accounts = readConfig();
  const rpc = process.env.BSC_TESTNET_RPC || deployment.network?.rpc;
  if (!rpc) throw new Error("Missing BSC testnet RPC");

  const provider = new ethers.JsonRpcProvider(rpc, undefined, { batchMaxCount: 1 });
  const network = await provider.getNetwork();
  if (network.chainId !== BSC_TESTNET_CHAIN_ID) {
    throw new Error(`Unexpected chainId ${network.chainId}; expected ${BSC_TESTNET_CHAIN_ID}`);
  }

  const owner = new ethers.Wallet(accounts.owner.privateKey, provider);
  const userA = new ethers.Wallet(accounts.userA.privateKey, provider);
  assertAddress(owner.address, accounts.owner.address, "Owner private key");
  assertAddress(userA.address, accounts.userA.address, "UserA private key");
  assertAddress(deployment.deployer?.owner, owner.address, "Deployment owner");

  const verified = await verifyDeployment(provider, deployment, owner.address);
  const platformAddress = await verified.platform.getAddress();
  const platform = verified.platform.connect(owner);
  const stableToken = await ethers.getContractAt("MockUSDT", verified.codeChecks.usdtTest.address, provider);
  const stableAsOwner = stableToken.connect(owner);
  const stableAsUser = stableToken.connect(userA);

  const feeData = await provider.getFeeData();
  const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
  const overrides = { gasPrice };

  const { symbol, key: symbolKey } = await unusedSymbol(platform);
  const scaleTier = ethers.id(`launch-failure-alt-${symbol}`);
  assertEqual(await platform.scaleTierVersion(scaleTier), 0n, "Unique scale-tier version");

  const AltToken = await ethers.getContractFactory("MockUSDT", owner);
  const altToken = await AltToken.deploy({ ...overrides, gasLimit: 1_500_000n });
  const altDeployment = await sendAndWait("Deploy Alt Token", altToken.deploymentTransaction());
  const altTokenAddress = await altToken.getAddress();
  const altAsUser = altToken.connect(userA);

  const setTier = await sendAndWait(
    "Configure launch-failure tier",
    platform.setScaleTier(
      scaleTier,
      verified.productionTier.curveTable,
      verified.productionTier.graduationAdapter,
      verified.productionTier.fOpen,
      NODE_COUNT,
      NODE_COUNT,
      NODE_COUNT,
      NODE_PRICE,
      NODE_PRICE,
      NODE_PRICE,
      NODE_SALE_DURATION,
      NODE_VESTING_CLIFF_DURATION,
      NODE_VESTING_TOTAL_DURATION,
      1,
      1,
      1,
      1,
      1,
      1_000,
      verified.productionTier.curveParamsHash,
      verified.productionTier.curvePointsHash,
      true,
      { ...overrides, gasLimit: 3_000_000n }
    )
  );
  assertEqual(await platform.scaleTierVersion(scaleTier), 1n, "Configured scale-tier version");
  const setEconomicPolicy = await sendAndWait(
    "Configure launch-failure tier economic policy",
    platform.setTierEconomicPolicy(
      scaleTier,
      ECONOMIC_POLICY.buyFeeRate,
      ECONOMIC_POLICY.sellFeeRate,
      ECONOMIC_POLICY.profitTaxRate,
      { ...overrides, gasLimit: 500_000n }
    )
  );
  assertEqual(await platform.scaleTierVersion(scaleTier), 2n, "Economic-policy tier version");

  const creationFee = await platform.creationFee();
  const ownerFeeMint = await sendAndWait(
    "Mint creation fee to Owner",
    stableAsOwner.mint(owner.address, creationFee, { ...overrides, gasLimit: 150_000n })
  );
  const ownerFeeApproval = await sendAndWait(
    "Approve creation fee",
    stableAsOwner.approve(platformAddress, creationFee, { ...overrides, gasLimit: 120_000n })
  );

  const userStableMint = await sendAndWait(
    "Mint node stable token to UserA",
    stableAsUser.mint(userA.address, NODE_PRICE, { ...overrides, gasLimit: 150_000n })
  );
  const userAltMint = await sendAndWait(
    "Mint Alt Token to UserA",
    altAsUser.mint(userA.address, ALT_TOKEN_PER_NODE, { ...overrides, gasLimit: 150_000n })
  );

  const platformNonce = await provider.getTransactionCount(platformAddress, "pending");
  const predictedProjectAddress = ethers.getCreateAddress({ from: platformAddress, nonce: platformNonce });
  assert(await provider.getCode(predictedProjectAddress) === "0x", "Predicted project address already has code");

  const userStableApproval = await sendAndWait(
    "Approve project stable custody",
    stableAsUser.approve(predictedProjectAddress, NODE_PRICE, { ...overrides, gasLimit: 120_000n })
  );
  const userAltApproval = await sendAndWait(
    "Approve project Alt custody",
    altAsUser.approve(predictedProjectAddress, ALT_TOKEN_PER_NODE, { ...overrides, gasLimit: 120_000n })
  );

  const latestBlock = await provider.getBlock("latest");
  if (!latestBlock) throw new Error("Cannot read latest BSC testnet block before project creation");
  const createParams = {
    tokenName: `Launch Failure ${symbol}`,
    tokenSymbol: symbol,
    scaleTier,
    nodeCount: NODE_COUNT,
    nodePrice: NODE_PRICE,
    maxNodesPerAddress: NODE_COUNT,
    altToken: altTokenAddress,
    altTokenPerNode: ALT_TOKEN_PER_NODE,
    minSingleBuy: ethers.parseUnits("1", 18),
    feeNodeBps: ECONOMIC_POLICY.defaultNodeBps,
    feeIssuerBps: ECONOMIC_POLICY.defaultIssuerBps,
    taxNodeBps: ECONOMIC_POLICY.defaultNodeBps,
    taxIssuerBps: ECONOMIC_POLICY.defaultIssuerBps,
    maxCreationFee: creationFee,
    expectedTierVersion: 2,
    deadline: BigInt(latestBlock.timestamp + 600)
  };
  const projectCreation = await sendAndWait(
    "Create launch-failure project",
    platform.createProject(createParams, { ...overrides, gasLimit: 4_000_000n })
  );
  const projectAddress = ethers.getAddress(await platform.projectBySymbol(symbolKey));
  assertAddress(projectAddress, predictedProjectAddress, "Predicted project address");

  const implementation = verified.codeChecks.seedXProjectImplementation.address.toLowerCase().slice(2);
  const expectedCloneCode = `0x363d3d373d3d3d363d73${implementation}5af43d82803e903d91602b57fd5bf3`;
  await waitForCode(provider, projectAddress, expectedCloneCode);

  const project = await ethers.getContractAt("SeedXProject", projectAddress, provider);
  assertAddress(await project.issuer(), owner.address, "Project issuer");
  assertAddress(await project.stableToken(), await stableToken.getAddress(), "Project stable token");
  assertAddress(await project.altToken(), altTokenAddress, "Project Alt Token");
  assertEqual(await project.nodeCount(), NODE_COUNT, "Project node count");
  assertEqual(await project.nodePrice(), NODE_PRICE, "Project node price");
  assertEqual(await project.maxNodesPerAddress(), NODE_COUNT, "Project max nodes per address");
  const taxPolicy = await project.taxPolicy();
  assertEqual(await project.buyFeeRate(), BigInt(ECONOMIC_POLICY.buyFeeRate), "Project buy fee");
  assertEqual(await project.sellFeeRate(), BigInt(ECONOMIC_POLICY.sellFeeRate), "Project sell fee");
  assertEqual(await project.profitTaxRate(), BigInt(ECONOMIC_POLICY.profitTaxRate), "Project profit tax");
  assertEqual(await project.feeFloorBps(), BigInt(ECONOMIC_POLICY.floorBps), "Project fee floor split");
  assertEqual(await project.feePlatformBps(), BigInt(ECONOMIC_POLICY.platformBps), "Project fee platform split");
  assertEqual(
    await project.feeNodeBps() + await project.feeIssuerBps(),
    BigInt(ECONOMIC_POLICY.flexibleBps),
    "Project fee flexible split"
  );
  assertEqual(taxPolicy.floorBps, BigInt(ECONOMIC_POLICY.floorBps), "Project tax floor split");
  assertEqual(taxPolicy.platformBps, BigInt(ECONOMIC_POLICY.platformBps), "Project tax platform split");
  assertEqual(
    taxPolicy.nodeBps + taxPolicy.issuerBps,
    BigInt(ECONOMIC_POLICY.flexibleBps),
    "Project tax flexible split"
  );
  assertEqual(
    await project.nodeSaleDeadline(),
    BigInt((await provider.getBlock(projectCreation.receipt.blockNumber)).timestamp + NODE_SALE_DURATION),
    "Node-sale deadline"
  );

  const evidencePath = path.join(
    DEPLOYMENTS_DIR,
    `launch-failure-alt-test-${projectAddress.toLowerCase()}.json`
  );
  const beforeSubscription = await projectSnapshot(
    project,
    stableToken,
    altToken,
    userA.address,
    projectAddress
  );
  const evidence = {
    network: {
      name: "BSC Testnet",
      chainId: Number(BSC_TESTNET_CHAIN_ID),
      explorer: deployment.network?.explorer || null
    },
    deploymentGeneratedAt: deployment.generatedAt || null,
    deploymentVerificationBlock: deployment.deploymentVerification?.blockNumber || null,
    sourceBundleHash: verified.sourceBundleHash,
    dependencyCodeChecks: verified.codeChecks,
    startedAt: new Date().toISOString(),
    stage: "project-created",
    accounts: {
      owner: owner.address,
      userA: userA.address,
      launchFailureCaller: userA.address
    },
    addresses: {
      platform: platformAddress,
      stableToken: await stableToken.getAddress(),
      altToken: altTokenAddress,
      curveTable: verified.productionTier.curveTable,
      graduationAdapter: verified.productionTier.graduationAdapter,
      project: projectAddress,
      projectImplementation: verified.codeChecks.seedXProjectImplementation.address
    },
    tier: {
      id: scaleTier,
      sourceTier: PRODUCTION_SCALE_TIER,
      version: 2,
      economicPolicy: { ...ECONOMIC_POLICY },
      curveParamsHash: verified.productionTier.curveParamsHash,
      curvePointsHash: verified.productionTier.curvePointsHash,
      fOpen: verified.productionTier.fOpen,
      nodeSaleDuration: NODE_SALE_DURATION,
      governanceVotingPeriod: 1,
      governanceTimelock: 1,
      graduationMinTradingDuration: 1,
      graduationNotice: 1,
      graduationVolumeWindow: 1,
      graduationTurnoverThresholdBps: 1_000
    },
    projectParams: createParams,
    expectedRefund: {
      stableToken: NODE_PRICE,
      altToken: ALT_TOKEN_PER_NODE
    },
    snapshots: {
      beforeSubscription
    },
    transactions: {
      deployAltToken: altDeployment.record,
      configureTier: setTier.record,
      configureEconomicPolicy: setEconomicPolicy.record,
      mintOwnerCreationFee: ownerFeeMint.record,
      approveOwnerCreationFee: ownerFeeApproval.record,
      mintUserStable: userStableMint.record,
      mintUserAlt: userAltMint.record,
      approveUserStable: userStableApproval.record,
      approveUserAlt: userAltApproval.record,
      createProject: projectCreation.record,
      subscribeNode: null,
      markLaunchFailed: null,
      claimRefund: null,
      claimAltToken: null
    },
    completedAt: null
  };
  writeEvidence(evidencePath, evidence);

  const subscription = await sendAndWait(
    "UserA subscribe one node",
    project.connect(userA).subscribeNode(1, { ...overrides, gasLimit: 1_500_000n })
  );
  evidence.transactions.subscribeNode = subscription.record;
  evidence.stage = "node-subscribed";
  const afterSubscription = await projectSnapshot(project, stableToken, altToken, userA.address, projectAddress);
  evidence.snapshots.afterSubscription = afterSubscription;
  writeEvidence(evidencePath, evidence);

  assertEqual(
    beforeSubscription.userStableBalance - afterSubscription.userStableBalance,
    NODE_PRICE,
    "Stable custody debit"
  );
  assertEqual(
    beforeSubscription.userAltBalance - afterSubscription.userAltBalance,
    ALT_TOKEN_PER_NODE,
    "Alt custody debit"
  );
  assertEqual(afterSubscription.projectStableBalance, NODE_PRICE, "Project stable custody");
  assertEqual(afterSubscription.projectAltBalance, ALT_TOKEN_PER_NODE, "Project Alt custody");
  assertEqual(afterSubscription.nodeSold, 1n, "Global node sold after subscription");
  assertEqual(afterSubscription.userNodeSold, 1n, "User node sold after subscription");
  assertEqual(afterSubscription.node.totalLocked, await project.nodeTokenUnit(), "Presale node token lock");
  assertEqual(afterSubscription.altTokenLocked, ALT_TOKEN_PER_NODE, "Recorded Alt custody");

  const deadline = await project.nodeSaleDeadline();
  const deadlineBlock = await waitPastDeadline(provider, deadline);
  evidence.deadlineObservedAt = {
    blockNumber: deadlineBlock.number,
    timestamp: deadlineBlock.timestamp,
    nodeSaleDeadline: deadline
  };
  writeEvidence(evidencePath, evidence);

  const launchFailure = await sendAndWait(
    "UserA mark launch failed",
    project.connect(userA).markLaunchFailed({ ...overrides, gasLimit: 250_000n })
  );
  evidence.transactions.markLaunchFailed = launchFailure.record;
  evidence.stage = "launch-failed";
  assertEqual(await project.projectState(), LAUNCH_FAILED_STATE, "Project state after launch failure");
  writeEvidence(evidencePath, evidence);

  const refund = await sendAndWait(
    "UserA claim stable refund",
    project.connect(userA).claimRefund({ ...overrides, gasLimit: 400_000n })
  );
  const refundEvent = parseEvent(project, refund.receipt, "RefundClaimed");
  assert(refundEvent, "claimRefund receipt is missing RefundClaimed");
  assertAddress(refundEvent.args.user, userA.address, "Refund event user");
  assertEqual(refundEvent.args.usdtAmount, NODE_PRICE, "Refund event stable amount");
  assertEqual(refundEvent.args.altTokenAmount, 0n, "Refund event deferred Alt amount");
  evidence.transactions.claimRefund = refund.record;
  evidence.stage = "stable-refunded";
  writeEvidence(evidencePath, evidence);

  const altRefund = await sendAndWait(
    "UserA claim Alt Token refund",
    project.connect(userA).claimAltToken({ ...overrides, gasLimit: 300_000n })
  );
  const altEvent = parseEvent(project, altRefund.receipt, "AltTokenClaimed");
  assert(altEvent, "claimAltToken receipt is missing AltTokenClaimed");
  assertAddress(altEvent.args.user, userA.address, "Alt refund event user");
  assertEqual(altEvent.args.amount, ALT_TOKEN_PER_NODE, "Alt refund event amount");
  evidence.transactions.claimAltToken = altRefund.record;

  const finalSnapshot = await projectSnapshot(project, stableToken, altToken, userA.address, projectAddress);
  evidence.snapshots.final = finalSnapshot;
  assertEqual(finalSnapshot.state, LAUNCH_FAILED_STATE, "Final project state");
  assertEqual(finalSnapshot.userStableBalance, beforeSubscription.userStableBalance, "Final UserA stable balance");
  assertEqual(finalSnapshot.userAltBalance, beforeSubscription.userAltBalance, "Final UserA Alt balance");
  assertEqual(finalSnapshot.userNodeSold, 0n, "Final UserA node subscription");
  assertEqual(finalSnapshot.node.totalLocked, 0n, "Final node lock");
  assertEqual(finalSnapshot.node.claimed, 0n, "Final node claimed amount");
  assertEqual(finalSnapshot.node.lockStart, 0n, "Final node lock start");
  assert(finalSnapshot.node.isPresaleNode === false, "Final node presale flag was not cleared");
  assertEqual(finalSnapshot.nodeCostBasisTotal, 0n, "Final node cost basis");
  assertEqual(finalSnapshot.nodeCostBasisClaimed, 0n, "Final claimed node cost basis");
  assertEqual(finalSnapshot.altTokenLocked, ALT_TOKEN_PER_NODE, "Final recorded Alt lock");
  assertEqual(finalSnapshot.altTokenClaimed, ALT_TOKEN_PER_NODE, "Final claimed Alt amount");
  assertEqual(finalSnapshot.claimableAltToken, 0n, "Final claimable Alt amount");
  assertEqual(finalSnapshot.totalSupply, 0n, "Final total supply");
  assertEqual(finalSnapshot.supplyNode, 0n, "Final node supply");
  assertEqual(finalSnapshot.supplyUserTotal, 0n, "Final user supply");
  assertEqual(finalSnapshot.supplyPledged, 0n, "Final pledged supply");
  assertEqual(finalSnapshot.floorPool, 0n, "Final floor pool");
  assertEqual(finalSnapshot.reserveCash, 0n, "Final reserve cash");
  assertEqual(finalSnapshot.projectStableBalance, 0n, "Residual project stable balance");
  assertEqual(finalSnapshot.projectAltBalance, 0n, "Residual project Alt balance");
  assertEqual(finalSnapshot.nodeSold, 1n, "Historical global nodeSold counter");

  evidence.stage = "completed";
  evidence.invariants = {
    stateLaunchFailed: true,
    stableRefundExact: true,
    altRefundExact: true,
    userNodeAccountingCleared: true,
    tokenSupplyZero: true,
    projectRefundBalancesZero: true,
    globalNodeSoldIsHistoricalCounter: true
  };
  evidence.completedAt = new Date().toISOString();
  writeEvidence(evidencePath, evidence);

  console.log(`Launch-failure Alt custody test passed for ${projectAddress}`);
  console.log(`Evidence: ${evidencePath}`);
}

main().catch((error) => {
  console.error(error.shortMessage || error.message || String(error));
  process.exitCode = 1;
});
