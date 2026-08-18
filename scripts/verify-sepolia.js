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
const { HOOK_FLAGS, ALL_HOOK_MASK } = require("./lib/uniswap-v4-hook");
const {
  OFFICIAL_UNISWAP_V4,
  sameAddress,
  validateDeploymentRecord
} = require("./lib/sepolia-handoff");

const { ethers } = hre;
const ROOT = path.join(__dirname, "..");
const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "sepolia.json");

const POSITION_MANAGER_ABI = [
  "function poolManager() view returns (address)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)"
];
const PERMIT2_ABI = [
  "function allowance(address owner,address token,address spender) view returns (uint160 amount,uint48 expiration,uint48 nonce)"
];
const STATE_VIEW_ABI = [
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96,int24 tick,uint24 protocolFee,uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)"
];

function fail(message) {
  throw new Error(message);
}

function equalHash(left, right) {
  return String(left).toLowerCase() === String(right).toLowerCase();
}

async function requireCode(label, address) {
  const code = await ethers.provider.getCode(address);
  if (code === "0x") fail(`${label} has no runtime code: ${address}`);
  return ethers.keccak256(code);
}

function poolIdFor(poolKey) {
  const encoded = ethers.AbiCoder.defaultAbiCoder().encode(
    ["tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)"],
    [[
      poolKey.currency0,
      poolKey.currency1,
      poolKey.fee,
      poolKey.tickSpacing,
      poolKey.hooks
    ]]
  );
  return ethers.keccak256(encoded);
}

function getPath(object, dottedPath) {
  return dottedPath.split(".").reduce((value, key) => value?.[key], object);
}

async function requireSuccessfulTransaction(deployment, dottedPath) {
  const record = getPath(deployment, dottedPath);
  const txHash = record?.txHash;
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash || "")) {
    fail(`${dottedPath}.txHash is missing or invalid`);
  }
  const receipt = await ethers.provider.getTransactionReceipt(txHash);
  if (!receipt || receipt.status !== 1) {
    fail(`${dottedPath} is not a successful Sepolia transaction`);
  }
  if (
    deployment.deploymentStartBlock &&
    receipt.blockNumber < Number(deployment.deploymentStartBlock)
  ) {
    fail(`${dottedPath} predates the recorded deployment start block`);
  }
  return receipt;
}

function requireEvent(receipt, contract, eventName) {
  for (const log of receipt.logs) {
    if (!sameAddress(log.address, contract.target)) continue;
    try {
      const event = contract.interface.parseLog(log);
      if (event?.name === eventName) return event;
    } catch {
      // Ignore unrelated logs from the same transaction.
    }
  }
  fail(`${eventName} is missing from ${receipt.hash}`);
}

function requireEvents(receipt, contract, eventName, count) {
  const events = [];
  for (const log of receipt.logs) {
    if (!sameAddress(log.address, contract.target)) continue;
    try {
      const event = contract.interface.parseLog(log);
      if (event?.name === eventName) events.push(event);
    } catch {
      // Ignore unrelated logs from the same transaction.
    }
  }
  if (events.length !== count) {
    fail(`${eventName} count ${events.length} does not match ${count} in ${receipt.hash}`);
  }
  return events;
}

function revertData(error) {
  for (const candidate of [
    error?.data,
    error?.error?.data,
    error?.info?.error?.data,
    error?.info?.error?.error?.data
  ]) {
    if (typeof candidate === "string" && /^0x[0-9a-fA-F]+$/.test(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function main() {
  if (!fs.existsSync(DEPLOYMENT_PATH)) {
    fail(`Missing live Sepolia deployment record: ${DEPLOYMENT_PATH}`);
  }
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const sourceBundleHash = computeSourceBundleHash(ROOT);
  validateDeploymentRecord(deployment, { sourceBundleHash });

  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 11155111n) {
    fail(`Unexpected Sepolia chain id: ${network.chainId}`);
  }

  const actualCodeHashes = {};
  for (const [label, address] of Object.entries(deployment.contracts)) {
    actualCodeHashes[label] = await requireCode(label, address);
  }
  const actualOfficialCodeHashes = {};
  for (const [label, expectedAddress] of Object.entries(OFFICIAL_UNISWAP_V4)) {
    if (!sameAddress(deployment.officialUniswapV4[label], expectedAddress)) {
      fail(`Official Uniswap v4 ${label} address mismatch`);
    }
    actualOfficialCodeHashes[label] = await requireCode(
      `officialUniswapV4.${label}`,
      expectedAddress
    );
    const recorded =
      deployment.dependencyIntegrity?.officialUniswapV4CodeHashes?.[label];
    if (!recorded || !equalHash(recorded, actualOfficialCodeHashes[label])) {
      fail(`Official Uniswap v4 ${label} runtime code hash mismatch`);
    }
  }

  const platform = await ethers.getContractAt(
    "SeedXPlatform",
    deployment.contracts.seedXPlatform,
    ethers.provider
  );
  const stable = await ethers.getContractAt(
    "MockSixDecimalToken",
    deployment.contracts.usdGTest,
    ethers.provider
  );
  const adapter = await ethers.getContractAt(
    "UniswapV4GraduationAdapter",
    deployment.contracts.uniswapV4GraduationAdapter,
    ethers.provider
  );
  const hook = await ethers.getContractAt(
    "SeedXUniswapV4Hook",
    deployment.contracts.seedXUniswapV4Hook,
    ethers.provider
  );
  const registry = await ethers.getContractAt(
    "CurveTableRegistry",
    deployment.contracts.curveTableRegistry,
    ethers.provider
  );
  const curve = await ethers.getContractAt(
    "ChunkedCurveTable",
    deployment.contracts.curveTable,
    ethers.provider
  );
  const nodeSale = await ethers.getContractAt(
    "SeedXProject",
    deployment.contracts.demoNodeSaleProjectSXSN,
    ethers.provider
  );
  const graduated = await ethers.getContractAt(
    "SeedXProject",
    deployment.contracts.demoGraduationProjectSXSG,
    ethers.provider
  );
  const revenueProject = await ethers.getContractAt(
    "SeedXProject",
    deployment.contracts.demoTradingRevenueProjectSXSR,
    ethers.provider
  );
  const multisig = await ethers.getContractAt(
    "PlatformMultisig",
    deployment.contracts.platformMultisig,
    ethers.provider
  );
  const positionManager = new ethers.Contract(
    deployment.officialUniswapV4.positionManager,
    POSITION_MANAGER_ABI,
    ethers.provider
  );
  const permit2 = new ethers.Contract(
    deployment.officialUniswapV4.permit2,
    PERMIT2_ABI,
    ethers.provider
  );
  const stateView = new ethers.Contract(
    deployment.officialUniswapV4.stateView,
    STATE_VIEW_ABI,
    ethers.provider
  );

  const poolId = await graduated.graduatedPoolId();
  const recordedPoolId = deployment.graduationVerification.poolId;
  const derivedPoolId = poolIdFor(deployment.graduationVerification.poolKey);
  if (
    !equalHash(poolId, recordedPoolId) ||
    !equalHash(poolId, derivedPoolId)
  ) {
    fail("Graduated pool ID does not match the recorded pool key");
  }

  const position = await adapter.positions(poolId);
  const slot0 = await stateView.getSlot0(poolId);
  const activeLiquidity = await stateView.getLiquidity(poolId);
  const dependencyCodeHashes = await adapter.dependencyCodeHashes();
  const scaleTier = await platform.scaleTiers(deployment.params.scaleTier);
  const projectVesting = await graduated.vestingConfig();
  const nodeSaleCreationBlock = await ethers.provider.getBlock(
    deployment.transactions.createNodeSaleProject.creation.blockNumber
  );
  if (!nodeSaleCreationBlock) {
    fail("Node-sale Project creation block is unavailable");
  }
  const permit2Allowance = await permit2.allowance(
    adapter.target,
    stable.target,
    positionManager.target
  );
  const nodeSubscriber = deployment.params.nodeSubscriber;
  const nodeSubscriberPosition = await graduated.nodes(nodeSubscriber);
  const ownerNodePosition = await graduated.nodes(deployment.accounts.owner.address);
  const revenueNodeSubscriber = deployment.params.revenueNodeSubscriber;
  const revenueNodePosition = await revenueProject.nodes(revenueNodeSubscriber);
  const liveAcceptance = deployment.verification.liveAcceptance;
  const negativeProof = liveAcceptance.nonTargetNodeRaiseProof;
  const negativeProofBlock = await ethers.provider.getBlock(Number(negativeProof.blockNumber));
  if (!negativeProofBlock || !equalHash(negativeProofBlock.hash, negativeProof.blockHash)) {
    fail("Recorded non-30,000 node-raise eth_call block hash is invalid");
  }
  let replayedRevertData;
  try {
    await ethers.provider.call({
      from: negativeProof.from,
      to: negativeProof.to,
      data: negativeProof.calldata,
      blockTag: Number(negativeProof.blockNumber)
    });
  } catch (error) {
    replayedRevertData = revertData(error);
  }
  if (
    !replayedRevertData ||
    replayedRevertData.toLowerCase() !== negativeProof.revertData.toLowerCase()
  ) {
    fail("Recorded non-30,000 node-raise eth_call proof is not reproducible");
  }

  const revenueApprovalBlock = Number(
    deployment.transactions.liveAcceptance.platformRevenueBatch.approve.blockNumber
  );
  const revenueBeforeBlock = revenueApprovalBlock - 1;
  const [
    sxsgPlatformFeesBeforeBatch,
    sxsrPlatformFeesBeforeBatch,
    sxsgPlatformTaxesBeforeBatch,
    sxsrPlatformTaxesBeforeBatch,
    multisigStableBeforeBatch,
    sxsgPlatformFeesAfterBatch,
    sxsrPlatformFeesAfterBatch,
    sxsgPlatformTaxesAfterBatch,
    sxsrPlatformTaxesAfterBatch,
    multisigStableAfterBatch
  ] = await Promise.all([
    graduated.claimableFees(multisig.target, { blockTag: revenueBeforeBlock }),
    revenueProject.claimableFees(multisig.target, { blockTag: revenueBeforeBlock }),
    graduated.claimableTaxes(multisig.target, { blockTag: revenueBeforeBlock }),
    revenueProject.claimableTaxes(multisig.target, { blockTag: revenueBeforeBlock }),
    stable.balanceOf(multisig.target, { blockTag: revenueBeforeBlock }),
    graduated.claimableFees(multisig.target, { blockTag: revenueApprovalBlock }),
    revenueProject.claimableFees(multisig.target, { blockTag: revenueApprovalBlock }),
    graduated.claimableTaxes(multisig.target, { blockTag: revenueApprovalBlock }),
    revenueProject.claimableTaxes(multisig.target, { blockTag: revenueApprovalBlock }),
    stable.balanceOf(multisig.target, { blockTag: revenueApprovalBlock })
  ]);
  const thirdPartyTokenId =
    deployment.graduationVerification.thirdPartyLp.mint.tokenId;
  const expectedCurve = standardProductionCurve(10n ** 18n, 10n ** 6n);
  const expectedCurveParamsHash = standardProductionParamsHash(ethers, expectedCurve.params);
  const expectedCurvePointsHash = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256[]", "uint256[]"],
      [expectedCurve.supplies, expectedCurve.prices]
    )
  );
  const graduatedTotalSupply = await graduated.totalSupply();
  const classifiedGraduatedSupply =
    (await graduated.supplyUserTotal()) +
    (await graduated.supplyNode()) +
    (await graduated.supplyPledged());
  const checks = {
    stableDecimals: Number(await stable.decimals()),
    platformStable: await platform.stableToken(),
    platformStableDecimals: Number(await platform.stableDecimals()),
    platformStableUnit: (await platform.stableUnit()).toString(),
    platformNodeRaiseTarget: (await platform.nodeRaiseTarget()).toString(),
    graduationVenue: Number(await platform.graduationVenue()),
    trustedGraduationAdapter: await platform.trustedGraduationAdapter(),
    trustedGraduationAdapterCodeHash:
      await platform.trustedGraduationAdapterCodeHash(),
    curveRegistry: await platform.curveRegistry(),
    projectImplementation: await platform.projectImplementation(),
    scaleTierCurve: scaleTier.curveTable,
    scaleTierAdapter: scaleTier.graduationAdapter,
    scaleTierDefaultNodeCount: Number(scaleTier.defaultNodeCount),
    scaleTierDefaultNodePrice: scaleTier.defaultNodePrice.toString(),
    scaleTierNodeSaleDuration: Number(scaleTier.nodeSaleDuration),
    scaleTierNodeVestingCliffDuration: Number(
      scaleTier.nodeVestingCliffDuration
    ),
    scaleTierNodeVestingTotalDuration: Number(
      scaleTier.nodeVestingTotalDuration
    ),
    projectNodeCount: Number(await graduated.nodeCount()),
    projectNodePrice: (await graduated.nodePrice()).toString(),
    projectMaxNodesPerAddress: Number(await graduated.maxNodesPerAddress()),
    projectNodeVestingCliffDuration: Number(
      projectVesting.nodeVestingCliffDuration
    ),
    projectNodeVestingTotalDuration: Number(
      projectVesting.nodeVestingTotalDuration
    ),
    nodeSaleNodeCount: Number(await nodeSale.nodeCount()),
    nodeSaleNodePrice: (await nodeSale.nodePrice()).toString(),
    nodeSaleMaxNodesPerAddress: Number(await nodeSale.maxNodesPerAddress()),
    nodeSaleNodeSold: (await nodeSale.nodeSold()).toString(),
    revenueProjectNodeCount: Number(await revenueProject.nodeCount()),
    revenueProjectNodePrice: (await revenueProject.nodePrice()).toString(),
    revenueProjectMaxNodesPerAddress: Number(await revenueProject.maxNodesPerAddress()),
    revenueProjectNodeSold: (await revenueProject.nodeSold()).toString(),
    revenueProjectState: Number(await revenueProject.projectState()),
    revenueNodeSubscriber,
    revenueNodeSubscriberSold: (
      await revenueProject.nodeSoldBy(revenueNodeSubscriber)
    ).toString(),
    revenueNodeSubscriberLocked: revenueNodePosition.totalLocked.toString(),
    revenueNodeSubscriberIsPresaleNode: revenueNodePosition.isPresaleNode,
    nonTargetNodeRaiseProofReplayed: true,
    sxsgPlatformFeesBeforeBatch: sxsgPlatformFeesBeforeBatch.toString(),
    sxsrPlatformFeesBeforeBatch: sxsrPlatformFeesBeforeBatch.toString(),
    sxsgPlatformTaxesBeforeBatch: sxsgPlatformTaxesBeforeBatch.toString(),
    sxsrPlatformTaxesBeforeBatch: sxsrPlatformTaxesBeforeBatch.toString(),
    sxsgPlatformFeesAfterBatch: sxsgPlatformFeesAfterBatch.toString(),
    sxsrPlatformFeesAfterBatch: sxsrPlatformFeesAfterBatch.toString(),
    sxsgPlatformTaxesAfterBatch: sxsgPlatformTaxesAfterBatch.toString(),
    sxsrPlatformTaxesAfterBatch: sxsrPlatformTaxesAfterBatch.toString(),
    multisigStableBeforeBatch: multisigStableBeforeBatch.toString(),
    multisigStableAfterBatch: multisigStableAfterBatch.toString(),
    scaleTierEnabled: scaleTier.enabled,
    curveRegistered: await registry.isRegistered(
      curve.target,
      deployment.params.curveParamsHash,
      deployment.params.curvePointsHash
    ),
    curveParamsHash: await curve.paramsHash(),
    curvePointsHash: await curve.pointsHash(),
    curveFinalized: await curve.finalized(),
    curveProductionTable: await curve.productionTable(),
    curvePointCount: Number(await curve.pointCount()),
    curvePriceAt30M: (await curve.rawPriceAtSupply(ethers.parseUnits("30000000", 18))).toString(),
    curvePriceAt60M: (await curve.rawPriceAtSupply(ethers.parseUnits("60000000", 18))).toString(),
    curvePriceAt300M: (await curve.rawPriceAtSupply(ethers.parseUnits("300000000", 18))).toString(),
    curvePriceAt600M: (await curve.rawPriceAtSupply(ethers.parseUnits("600000000", 18))).toString(),
    adapterHook: await adapter.hook(),
    adapterPositionManager: await adapter.positionManager(),
    adapterPoolManager: await adapter.poolManager(),
    adapterPermit2: await adapter.permit2(),
    adapterPoolFee: Number(await adapter.poolFee()),
    adapterTickSpacing: Number(await adapter.tickSpacing()),
    hookAdapter: await hook.adapter(),
    hookPoolManager: await hook.poolManager(),
    hookPositionManager: await hook.positionManager(),
    hookFlags: (await hook.HOOK_FLAGS()).toString(),
    hookFlagsValid:
      (BigInt(hook.target) & ALL_HOOK_MASK) === HOOK_FLAGS,
    positionManagerPoolManager: await positionManager.poolManager(),
    nodeSaleProjectState: Number(await nodeSale.projectState()),
    nodeSaleDeadline: (await nodeSale.nodeSaleDeadline()).toString(),
    expectedNodeSaleDeadline: (
      BigInt(nodeSaleCreationBlock.timestamp) +
      BigInt(deployment.params.timeConfig.nodeSaleDuration)
    ).toString(),
    graduationProjectState: Number(await graduated.projectState()),
    graduationIssuer: await graduated.issuer(),
    graduationProjectStable: await graduated.stableToken(),
    graduationProjectAdapter: await graduated.graduationAdapter(),
    graduationProjectHook: await graduated.graduationHookOrLock(),
    graduationReserveCash: (await graduated.reserveCash()).toString(),
    graduationFloorPool: (await graduated.floorPool()).toString(),
    graduationSupplyPledged: (await graduated.supplyPledged()).toString(),
    graduationTotalPledgeDebt: (await graduated.totalPledgeDebt()).toString(),
    graduationTotalSupply: graduatedTotalSupply.toString(),
    graduationClassifiedSupply: classifiedGraduatedSupply.toString(),
    graduationStableBalance: (
      await stable.balanceOf(graduated.target)
    ).toString(),
    nodeSubscriber,
    nodeSubscriberClaimableFees: (
      await graduated.claimableFees(nodeSubscriber)
    ).toString(),
    nodeSubscriberClaimableTaxes: (
      await graduated.claimableTaxes(nodeSubscriber)
    ).toString(),
    nodeSubscriberStableBalance: (
      await stable.balanceOf(nodeSubscriber)
    ).toString(),
    nodeSubscriberLocked: nodeSubscriberPosition.totalLocked.toString(),
    nodeSubscriberClaimed: nodeSubscriberPosition.claimed.toString(),
    nodeSubscriberIsPresaleNode: nodeSubscriberPosition.isPresaleNode,
    ownerNodeLocked: ownerNodePosition.totalLocked.toString(),
    poolId,
    sqrtPriceX96: slot0.sqrtPriceX96.toString(),
    activeLiquidity: activeLiquidity.toString(),
    tokenId: position.tokenId.toString(),
    positionProject: position.project,
    positionToken: position.token,
    positionStable: position.stableToken,
    positionStableDust: position.stableDust.toString(),
    nftOwner: await positionManager.ownerOf(position.tokenId),
    nftLiquidity: (
      await positionManager.getPositionLiquidity(position.tokenId)
    ).toString(),
    thirdPartyNftOwner: await positionManager.ownerOf(thirdPartyTokenId),
    thirdPartyNftLiquidity: (
      await positionManager.getPositionLiquidity(thirdPartyTokenId)
    ).toString(),
    projectAdapterAllowance: (
      await stable.allowance(graduated.target, adapter.target)
    ).toString(),
    adapterPermit2Allowance: (
      await stable.allowance(adapter.target, permit2.target)
    ).toString(),
    permit2PositionAllowance: permit2Allowance.amount.toString(),
    dependencyCodeHashes
  };

  if (
    checks.stableDecimals !== 6 ||
    !sameAddress(checks.platformStable, stable.target) ||
    checks.platformStableDecimals !== 6 ||
    checks.platformStableUnit !== "1000000" ||
    checks.platformNodeRaiseTarget !== "30000000000" ||
    checks.graduationVenue !== 1 ||
    !sameAddress(checks.trustedGraduationAdapter, adapter.target) ||
    !equalHash(
      checks.trustedGraduationAdapterCodeHash,
      deployment.dependencyIntegrity.trustedGraduationAdapterCodeHash
    ) ||
    !equalHash(
      actualCodeHashes.uniswapV4GraduationAdapter,
      deployment.dependencyIntegrity.trustedGraduationAdapterCodeHash
    ) ||
    !sameAddress(checks.curveRegistry, registry.target) ||
    !sameAddress(
      checks.projectImplementation,
      deployment.contracts.seedXProjectImplementation
    ) ||
    !sameAddress(checks.scaleTierCurve, curve.target) ||
    !sameAddress(checks.scaleTierAdapter, adapter.target) ||
    checks.scaleTierDefaultNodeCount !== Number(deployment.params.nodeCount) ||
    checks.scaleTierDefaultNodePrice !== deployment.params.nodePrice ||
    checks.scaleTierNodeSaleDuration !== 7 * 24 * 60 * 60 ||
    checks.scaleTierNodeSaleDuration !==
      Number(deployment.params.timeConfig.nodeSaleDuration) ||
    checks.scaleTierNodeVestingCliffDuration !== 120 ||
    checks.scaleTierNodeVestingCliffDuration !==
      Number(deployment.params.timeConfig.nodeVestingCliffDuration) ||
    checks.scaleTierNodeVestingTotalDuration !== 1200 ||
    checks.scaleTierNodeVestingTotalDuration !==
      Number(deployment.params.timeConfig.nodeVestingTotalDuration) ||
    checks.projectNodeCount !== Number(deployment.params.nodeCount) ||
    checks.projectNodePrice !== deployment.params.nodePrice ||
    checks.projectMaxNodesPerAddress !== Number(deployment.params.maxNodesPerAddress) ||
    checks.projectMaxNodesPerAddress !==
      Number(deployment.verification.contractFixes.config.maxNodesPerAddress) ||
    checks.projectNodeVestingCliffDuration !==
      checks.scaleTierNodeVestingCliffDuration ||
    checks.projectNodeVestingCliffDuration !==
      Number(
        deployment.verification.contractFixes.config
          .nodeVestingCliffDuration
      ) ||
    checks.projectNodeVestingTotalDuration !==
      checks.scaleTierNodeVestingTotalDuration ||
    checks.projectNodeVestingTotalDuration !==
      Number(
        deployment.verification.contractFixes.config
          .nodeVestingTotalDuration
      ) ||
    checks.nodeSaleNodeCount !== 100 ||
    checks.nodeSaleNodePrice !== "300000000" ||
    checks.nodeSaleMaxNodesPerAddress !== 100 ||
    checks.nodeSaleNodeSold !== "0" ||
    checks.revenueProjectNodeCount !== 200 ||
    checks.revenueProjectNodePrice !== "150000000" ||
    checks.revenueProjectMaxNodesPerAddress !== 200 ||
    checks.revenueProjectNodeSold !== "200" ||
    checks.revenueProjectState !== 2 ||
    !sameAddress(checks.revenueNodeSubscriber, deployment.accounts.users[3].address) ||
    checks.revenueNodeSubscriberSold !== "200" ||
    BigInt(checks.revenueNodeSubscriberLocked) === 0n ||
    checks.revenueNodeSubscriberIsPresaleNode !== true ||
    checks.nonTargetNodeRaiseProofReplayed !== true ||
    checks.sxsgPlatformFeesBeforeBatch !== liveAcceptance.platformRevenueBatch.feesBefore[0] ||
    checks.sxsrPlatformFeesBeforeBatch !== liveAcceptance.platformRevenueBatch.feesBefore[1] ||
    checks.sxsgPlatformTaxesBeforeBatch !== "0" ||
    checks.sxsrPlatformTaxesBeforeBatch !== "0" ||
    checks.sxsgPlatformFeesAfterBatch !== "0" ||
    checks.sxsrPlatformFeesAfterBatch !== "0" ||
    checks.sxsgPlatformTaxesAfterBatch !== "0" ||
    checks.sxsrPlatformTaxesAfterBatch !== "0" ||
    BigInt(checks.multisigStableAfterBatch) - BigInt(checks.multisigStableBeforeBatch) !==
      BigInt(liveAcceptance.platformRevenueBatch.expectedStableDelta) ||
    checks.scaleTierEnabled !== true ||
    checks.curveRegistered !== true ||
    checks.curveFinalized !== true ||
    checks.curveProductionTable !== true ||
    checks.curvePointCount !== 513 ||
    checks.curvePriceAt30M !== "1000" ||
    checks.curvePriceAt60M !== "2000" ||
    checks.curvePriceAt300M !== "10000" ||
    checks.curvePriceAt600M !== "20000" ||
    deployment.params.curveModel !== STANDARD_CURVE_MODEL ||
    Number(deployment.params.curveShoulderIntervals) !== STANDARD_SHOULDER_INTERVALS ||
    deployment.params.curveTokenUnit !== (10n ** 18n).toString() ||
    deployment.params.curveStableUnit !== (10n ** 6n).toString() ||
    !equalHash(checks.curveParamsHash, expectedCurveParamsHash) ||
    !equalHash(checks.curvePointsHash, expectedCurvePointsHash) ||
    !equalHash(checks.curveParamsHash, deployment.params.curveParamsHash) ||
    !equalHash(checks.curvePointsHash, deployment.params.curvePointsHash) ||
    !sameAddress(checks.adapterHook, hook.target) ||
    !sameAddress(
      checks.adapterPositionManager,
      deployment.officialUniswapV4.positionManager
    ) ||
    !sameAddress(
      checks.adapterPoolManager,
      deployment.officialUniswapV4.poolManager
    ) ||
    !sameAddress(checks.adapterPermit2, deployment.officialUniswapV4.permit2) ||
    checks.adapterPoolFee !== 3000 ||
    checks.adapterTickSpacing !== 60 ||
    !sameAddress(checks.hookAdapter, adapter.target) ||
    !sameAddress(checks.hookPoolManager, deployment.officialUniswapV4.poolManager) ||
    !sameAddress(
      checks.hookPositionManager,
      deployment.officialUniswapV4.positionManager
    ) ||
    checks.hookFlags !== HOOK_FLAGS.toString() ||
    !checks.hookFlagsValid ||
    !sameAddress(
      checks.positionManagerPoolManager,
      deployment.officialUniswapV4.poolManager
    ) ||
    checks.nodeSaleProjectState !== 0 ||
    checks.nodeSaleDeadline !== checks.expectedNodeSaleDeadline ||
    checks.graduationProjectState !== 4 ||
    !sameAddress(checks.graduationIssuer, deployment.accounts.owner.address) ||
    !sameAddress(checks.graduationProjectStable, stable.target) ||
    !sameAddress(checks.graduationProjectAdapter, adapter.target) ||
    !sameAddress(checks.graduationProjectHook, hook.target) ||
    checks.graduationReserveCash !== "0" ||
    checks.graduationFloorPool !== "0" ||
    checks.graduationSupplyPledged !== "0" ||
    checks.graduationTotalPledgeDebt !== "0" ||
    checks.graduationTotalSupply !==
      deployment.graduationVerification.lpFeeDistribution.totalSupplyAfter ||
    checks.graduationClassifiedSupply !==
      deployment.graduationVerification.lpFeeDistribution.classifiedSupplyAfter ||
    checks.graduationStableBalance !==
      deployment.graduationVerification.lpFeeDistribution
        .projectStableAfterNodeClaim ||
    !sameAddress(checks.nodeSubscriber, deployment.accounts.users[0].address) ||
    !sameAddress(
      checks.nodeSubscriber,
      deployment.graduationVerification.lpFeeDistribution.nodeSubscriber
    ) ||
    checks.nodeSubscriberClaimableFees !==
      deployment.graduationVerification.lpFeeDistribution.nodeClaim
        .claimableAfter ||
    checks.nodeSubscriberClaimableTaxes !== "0" ||
    checks.nodeSubscriberStableBalance !==
      deployment.graduationVerification.lpFeeDistribution.nodeClaim.stableAfter ||
    BigInt(checks.nodeSubscriberLocked) === 0n ||
    checks.nodeSubscriberClaimed !==
      deployment.verification.contractFixes.vesting.partialClaim.claimedAfter ||
    checks.nodeSubscriberIsPresaleNode !== true ||
    checks.ownerNodeLocked !== "0" ||
    slot0.sqrtPriceX96 === 0n ||
    activeLiquidity === 0n ||
    !sameAddress(position.project, graduated.target) ||
    !sameAddress(position.token, graduated.target) ||
    !sameAddress(position.stableToken, stable.target) ||
    position.stableDust !== 0n ||
    !sameAddress(checks.nftOwner, adapter.target) ||
    BigInt(checks.nftLiquidity) === 0n ||
    !sameAddress(
      checks.thirdPartyNftOwner,
      deployment.graduationVerification.thirdPartyLp.mint.owner
    ) ||
    checks.thirdPartyNftLiquidity !== "0" ||
    checks.projectAdapterAllowance !== "0" ||
    checks.adapterPermit2Allowance !== "0" ||
    checks.permit2PositionAllowance !== "0" ||
    !equalHash(
      dependencyCodeHashes.positionManagerCodeHash,
      deployment.dependencyIntegrity.positionManagerCodeHash
    ) ||
    !equalHash(
      dependencyCodeHashes.poolManagerCodeHash,
      deployment.dependencyIntegrity.poolManagerCodeHash
    ) ||
    !equalHash(
      dependencyCodeHashes.permit2CodeHash,
      deployment.dependencyIntegrity.permit2CodeHash
    ) ||
    !equalHash(
      actualOfficialCodeHashes.positionManager,
      dependencyCodeHashes.positionManagerCodeHash
    ) ||
    !equalHash(
      actualOfficialCodeHashes.poolManager,
      dependencyCodeHashes.poolManagerCodeHash
    ) ||
    !equalHash(
      actualOfficialCodeHashes.permit2,
      dependencyCodeHashes.permit2CodeHash
    )
  ) {
    fail(`Sepolia verification failed:\n${JSON.stringify(checks, null, 2)}`);
  }

  const productionCurveAppendTransactions =
    deployment.transactions.productionCurve.appendPoints.map(
      (_, index) => `transactions.productionCurve.appendPoints.${index}`
    );
  const criticalTransactions = [
    "transactions.deployments.usdGTest",
    "transactions.deployments.curveTableRegistry",
    "transactions.deployments.seedXProjectRules",
    "transactions.deployments.seedXProjectImplementation",
    "transactions.deployments.platformMultisig",
    "transactions.deployments.seedXPlatform",
    "transactions.productionCurve.create",
    ...productionCurveAppendTransactions,
    "transactions.productionCurve.finalize",
    "transactions.productionCurve.register",
    "transactions.configureTier",
    "transactions.createNodeSaleProject.creation",
    "transactions.createGraduationProject.creation",
    "transactions.createRevenueProject.creation",
    "transactions.subscribeNodesInitial",
    "transactions.subscribeNodes",
    "transactions.revenueNodeSale.subscribeNodesInitial",
    "transactions.revenueNodeSale.subscribeNodes",
    "transactions.preGraduationTrade.approveTrade",
    "transactions.preGraduationTrade.buy",
    "transactions.liveAcceptance.approveRevenueTrade",
    "transactions.liveAcceptance.revenueTrade",
    "transactions.liveAcceptance.platformRevenueBatch.submit",
    "transactions.liveAcceptance.platformRevenueBatch.approve",
    "transactions.graduation.trigger",
    "transactions.graduation.execute",
    "transactions.graduation.contractFixes.unlimitedTradeApproval",
    "transactions.graduation.contractFixes.unlimitedTrade",
    "transactions.graduation.contractFixes.zeroCostTransfer",
    "transactions.graduation.contractFixes.profitTaxSell",
    "transactions.graduation.contractFixes.nodeClaimTaxes",
    "transactions.contractFixes.partialNodeUnlock",
    "transactions.graduation.thirdPartyLp.mint",
    "transactions.graduation.thirdPartyLp.remove",
    "transactions.graduation.collectAndDistribute",
    "transactions.graduation.nodeClaimFees",
    "graduationVerification.swaps.tokenToStable.execution",
    "graduationVerification.swaps.stableToToken.execution"
  ];
  const criticalReceipts = {};
  for (const dottedPath of criticalTransactions) {
    criticalReceipts[dottedPath] = await requireSuccessfulTransaction(
      deployment,
      dottedPath
    );
  }
  const projectCreationEvidence = [
    ["transactions.createNodeSaleProject.creation", "SXSN", nodeSale.target],
    ["transactions.createGraduationProject.creation", "SXSG", graduated.target],
    ["transactions.createRevenueProject.creation", "SXSR", revenueProject.target]
  ];
  for (const [path, symbol, projectAddress] of projectCreationEvidence) {
    const event = requireEvent(criticalReceipts[path], platform, "ProjectCreated");
    if (
      event.args.project.toLowerCase() !== projectAddress.toLowerCase() ||
      event.args.issuer.toLowerCase() !== deployment.accounts.owner.address.toLowerCase() ||
      event.args.tokenSymbol !== symbol ||
      !equalHash(event.args.scaleTier, deployment.params.scaleTier)
    ) {
      fail(`${symbol} ProjectCreated evidence is invalid`);
    }
  }

  const nodeSubscriptionEvidence = [
    ["transactions.subscribeNodesInitial", graduated, deployment.accounts.users[0].address, 100n, 20_000_000_000n],
    ["transactions.subscribeNodes", graduated, deployment.accounts.users[0].address, 50n, 10_000_000_000n],
    ["transactions.revenueNodeSale.subscribeNodesInitial", revenueProject, deployment.accounts.users[3].address, 100n, 15_000_000_000n],
    ["transactions.revenueNodeSale.subscribeNodes", revenueProject, deployment.accounts.users[3].address, 100n, 15_000_000_000n]
  ];
  for (const [path, project, subscriber, nodes, stablePaid] of nodeSubscriptionEvidence) {
    const event = requireEvent(criticalReceipts[path], project, "NodeSubscribed");
    if (
      event.args.user.toLowerCase() !== subscriber.toLowerCase() ||
      event.args.nodes !== nodes ||
      event.args.usdtAmount !== stablePaid ||
      event.args.tokenAmount <= 0n
    ) {
      fail(`${path} NodeSubscribed evidence is invalid`);
    }
  }

  const tradeEvidence = [
    [
      "transactions.preGraduationTrade.approveTrade",
      "transactions.preGraduationTrade.buy",
      graduated,
      deployment.accounts.users[1].address,
      liveAcceptance.sxsgTrade
    ],
    [
      "transactions.liveAcceptance.approveRevenueTrade",
      "transactions.liveAcceptance.revenueTrade",
      revenueProject,
      deployment.accounts.users[2].address,
      liveAcceptance.sxsrTrade
    ]
  ];
  for (const [approvalPath, buyPath, project, buyer, evidence] of tradeEvidence) {
    const approvalEvent = requireEvent(criticalReceipts[approvalPath], stable, "Approval");
    const buyReceipt = criticalReceipts[buyPath];
    const buyEvent = requireEvent(buyReceipt, project, "Buy");
    const transaction = await ethers.provider.getTransaction(buyReceipt.hash);
    if (
      approvalEvent.args.owner.toLowerCase() !== buyer.toLowerCase() ||
      approvalEvent.args.spender.toLowerCase() !== project.target.toLowerCase() ||
      approvalEvent.args.value !== 1_000_000_000n ||
      buyEvent.args.buyer.toLowerCase() !== buyer.toLowerCase() ||
      buyEvent.args.cashIn !== 1_000_000_000n ||
      buyEvent.args.tokenOut !== BigInt(evidence.tokenOut) ||
      buyEvent.args.fee !== BigInt(evidence.fee) ||
      transaction.gasLimit !== BigInt(evidence.gasLimit) ||
      buyReceipt.gasUsed.toString() !== evidence.gasUsed ||
      buyReceipt.gasUsed >= transaction.gasLimit
    ) {
      fail(`${buyPath} dynamic-gas trade evidence is invalid`);
    }
  }

  const revenueSubmitReceipt =
    criticalReceipts["transactions.liveAcceptance.platformRevenueBatch.submit"];
  const revenueApproveReceipt =
    criticalReceipts["transactions.liveAcceptance.platformRevenueBatch.approve"];
  const revenueEvidence = liveAcceptance.platformRevenueBatch;
  const transactionId = BigInt(revenueEvidence.transactionId);
  const submittedEvent = requireEvent(
    revenueSubmitReceipt,
    multisig,
    "TransactionSubmitted"
  );
  const processedEvents = requireEvents(
    revenueApproveReceipt,
    multisig,
    "PlatformRevenueClaimProcessed",
    2
  );
  const completedEvent = requireEvent(
    revenueApproveReceipt,
    multisig,
    "PlatformRevenueBatchCompleted"
  );
  const executedEvent = requireEvent(revenueApproveReceipt, multisig, "TransactionExecuted");
  const sxsgFeesClaimed = requireEvent(revenueApproveReceipt, graduated, "FeesClaimed");
  const sxsrFeesClaimed = requireEvent(revenueApproveReceipt, revenueProject, "FeesClaimed");
  const multisigTransaction = await multisig.transactions(transactionId);
  if (
    submittedEvent.args.transactionId !== transactionId ||
    submittedEvent.args.proposer.toLowerCase() !== deployment.accounts.owner.address.toLowerCase() ||
    submittedEvent.args.target.toLowerCase() !== multisig.target.toLowerCase() ||
    submittedEvent.args.value !== 0n ||
    submittedEvent.args.data.toLowerCase() !== revenueEvidence.calldata.toLowerCase() ||
    processedEvents.some((event, index) =>
      event.args.claimIndex !== BigInt(index) ||
      event.args.project.toLowerCase() !== revenueEvidence.claims[index].project.toLowerCase() ||
      event.args.revenueType !== 0n ||
      event.args.success !== true
    ) ||
    completedEvent.args.requestedClaims !== 2n ||
    completedEvent.args.successfulClaims !== 2n ||
    completedEvent.args.failedClaims !== 0n ||
    executedEvent.args.transactionId !== transactionId ||
    sxsgFeesClaimed.args.user.toLowerCase() !== multisig.target.toLowerCase() ||
    sxsgFeesClaimed.args.amount !== BigInt(revenueEvidence.feesBefore[0]) ||
    sxsrFeesClaimed.args.user.toLowerCase() !== multisig.target.toLowerCase() ||
    sxsrFeesClaimed.args.amount !== BigInt(revenueEvidence.feesBefore[1]) ||
    multisigTransaction.target.toLowerCase() !== multisig.target.toLowerCase() ||
    multisigTransaction.value !== 0n ||
    multisigTransaction.data.toLowerCase() !== revenueEvidence.calldata.toLowerCase() ||
    multisigTransaction.approvalCount !== 2n ||
    multisigTransaction.executed !== true ||
    !(await multisig.approvedBy(transactionId, deployment.accounts.owner.address)) ||
    !(await multisig.approvedBy(transactionId, deployment.accounts.users[0].address))
  ) {
    fail("Sepolia aggregated platform-revenue receipt/event evidence is invalid");
  }
  const triggerReceipt =
    criticalReceipts["transactions.graduation.trigger"];
  if (!sameAddress(triggerReceipt.from, checks.graduationIssuer)) {
    fail("Graduation trigger transaction was not sent by the Project issuer");
  }
  const executeReceipt =
    criticalReceipts["transactions.graduation.execute"];
  if (
    sameAddress(executeReceipt.from, checks.graduationIssuer) ||
    !sameAddress(executeReceipt.from, deployment.accounts.users[2].address)
  ) {
    fail("Graduation execution was not completed by the recorded non-issuer test account");
  }
  const unlimitedTradeEvent = requireEvent(
    criticalReceipts[
      "transactions.graduation.contractFixes.unlimitedTrade"
    ],
    graduated,
    "PledgeCreated"
  );
  const unlimitedTradeApprovalEvent = requireEvent(
    criticalReceipts[
      "transactions.graduation.contractFixes.unlimitedTradeApproval"
    ],
    stable,
    "Approval"
  );
  const taxEvent = requireEvent(
    criticalReceipts["transactions.graduation.contractFixes.profitTaxSell"],
    graduated,
    "ProfitTaxCharged"
  );
  const taxClaimEvent = requireEvent(
    criticalReceipts["transactions.graduation.contractFixes.nodeClaimTaxes"],
    graduated,
    "TaxesClaimed"
  );
  const unlockEvent = requireEvent(
    criticalReceipts["transactions.contractFixes.partialNodeUnlock"],
    graduated,
    "UnlockedClaimed"
  );
  const feeClaimReceipt =
    criticalReceipts["transactions.graduation.nodeClaimFees"];
  const feeClaimEvent = requireEvent(
    feeClaimReceipt,
    graduated,
    "FeesClaimed"
  );
  const fixEvidence = deployment.verification.contractFixes;
  const unlimitedTradeEvidence = fixEvidence.unlimitedTrade;
  const limitPlan = unlimitedTradeEvidence?.plan;
  const unlimitedTrade = unlimitedTradeEvidence?.executed;
  const unlimitedTradeApprovalReceipt =
    criticalReceipts[
      "transactions.graduation.contractFixes.unlimitedTradeApproval"
    ];
  const unlimitedTradeReceipt =
    criticalReceipts[
      "transactions.graduation.contractFixes.unlimitedTrade"
    ];
  const unlimitedTradeApprovalTransaction = getPath(
    deployment,
    "transactions.graduation.contractFixes.unlimitedTradeApproval"
  );
  const unlimitedTradeTransaction = getPath(
    deployment,
    "transactions.graduation.contractFixes.unlimitedTrade"
  );
  const unlimitedTradeChainTransaction = await ethers.provider.getTransaction(
    unlimitedTradeReceipt.hash
  );
  const unlimitedTradeSupplyAfter = await graduated.totalSupply({
    blockTag: unlimitedTradeReceipt.blockNumber
  });
  const unlimitedTradeSupplyBefore = await graduated.totalSupply({
    blockTag: unlimitedTradeReceipt.blockNumber - 1
  });
  const supplyBeforeUnlimitedTrade = BigInt(limitPlan?.supplyBefore);
  const requestedTokenAmount = BigInt(limitPlan?.requestedTokenAmount);
  const requestedTokenBps = BigInt(limitPlan?.requestedTokenBps);
  const boughtToken = BigInt(unlimitedTrade?.boughtToken);
  const pledgedToken = BigInt(unlimitedTrade?.pledgedToken);
  const userPay = BigInt(unlimitedTrade?.userPay);
  const curveCost = await curve.buyCost(
    unlimitedTradeSupplyBefore,
    requestedTokenAmount,
    unlimitedTradeEvent.args.floorPrice,
    { blockTag: unlimitedTradeReceipt.blockNumber - 1 }
  );
  const buyFeeRate = await graduated.buyFeeRate({
    blockTag: unlimitedTradeReceipt.blockNumber - 1
  });
  const fee = (curveCost * buyFeeRate + 999_999n) / 1_000_000n;
  const borrowLimit = pledgedToken * unlimitedTradeEvent.args.floorPrice / 10n ** 18n;
  const borrowed = borrowLimit < curveCost ? borrowLimit : curveCost;
  const expectedUserPay = curveCost - borrowed + fee;
  const rawGasEstimate = BigInt(unlimitedTrade?.rawGasEstimate);
  const unlimitedTradeGasLimit = BigInt(unlimitedTrade?.gasLimit);
  const unlimitedTradeGasUsed = BigInt(unlimitedTrade?.gasUsed);
  const transactionGasCap = BigInt(unlimitedTrade?.transactionGasCap);
  if (
    unlimitedTradeSupplyBefore !== supplyBeforeUnlimitedTrade ||
    requestedTokenBps !== 15_000n ||
    requestedTokenAmount !==
      supplyBeforeUnlimitedTrade * requestedTokenBps / 10_000n ||
    requestedTokenAmount <= supplyBeforeUnlimitedTrade ||
    boughtToken !== requestedTokenAmount ||
    boughtToken <= supplyBeforeUnlimitedTrade ||
    pledgedToken !== BigInt(limitPlan?.pledgeToken) ||
    userPay !== BigInt(limitPlan?.userPay) ||
    curveCost !== BigInt(limitPlan?.curveCost) ||
    fee !== BigInt(limitPlan?.fee) ||
    borrowed !== BigInt(limitPlan?.borrowed) ||
    expectedUserPay !== userPay ||
    unlimitedTradeEvent.args.boughtToken !== boughtToken ||
    unlimitedTradeEvent.args.pledgedToken !== pledgedToken ||
    unlimitedTradeEvent.args.userPay !== userPay ||
    unlimitedTradeEvent.args.borrowed !== borrowed ||
    unlimitedTradeApprovalEvent.args.value !== userPay ||
    !sameAddress(
      unlimitedTradeApprovalEvent.args.owner,
      deployment.accounts.users[1].address
    ) ||
    !sameAddress(
      unlimitedTradeApprovalEvent.args.spender,
      graduated.target
    ) ||
    !sameAddress(
      unlimitedTradeEvent.args.user,
      deployment.accounts.users[1].address
    ) ||
    BigInt(unlimitedTrade?.supplyAfter) !==
      supplyBeforeUnlimitedTrade + boughtToken ||
    unlimitedTradeSupplyAfter !== BigInt(unlimitedTrade?.supplyAfter) ||
    !equalHash(
      unlimitedTrade?.approvalTxHash,
      unlimitedTradeApprovalReceipt.hash
    ) ||
    !equalHash(unlimitedTrade?.txHash, unlimitedTradeReceipt.hash) ||
    !equalHash(
      unlimitedTradeApprovalTransaction.txHash,
      unlimitedTradeApprovalReceipt.hash
    ) ||
    !equalHash(
      unlimitedTradeTransaction.txHash,
      unlimitedTradeReceipt.hash
    ) ||
    Number(unlimitedTrade?.blockNumber) !== unlimitedTradeReceipt.blockNumber ||
    Number(unlimitedTradeTransaction.blockNumber) !==
      unlimitedTradeReceipt.blockNumber ||
    Number(unlimitedTradeApprovalTransaction.blockNumber) !==
      unlimitedTradeApprovalReceipt.blockNumber ||
    unlimitedTradeApprovalReceipt.blockNumber > unlimitedTradeReceipt.blockNumber ||
    rawGasEstimate <= 0n ||
    unlimitedTradeGasLimit !== 12_000_000n ||
    unlimitedTradeChainTransaction.gasLimit !== unlimitedTradeGasLimit ||
    unlimitedTradeGasUsed !== unlimitedTradeReceipt.gasUsed ||
    unlimitedTradeTransaction.gasUsed !== unlimitedTradeGasUsed.toString() ||
    unlimitedTradeGasUsed >= unlimitedTradeGasLimit ||
    unlimitedTradeGasUsed >= transactionGasCap ||
    transactionGasCap !== 16_777_216n ||
    unlimitedTrade?.staticCallSucceeded !== true ||
    typeof unlimitedTrade?.fallbackReason !== "string" ||
    unlimitedTrade.fallbackReason.length === 0 ||
    (rawGasEstimate >= transactionGasCap &&
      !/estimate exceeded/i.test(unlimitedTrade.fallbackReason))
  ) {
    fail("Sepolia uncapped-trade evidence is invalid");
  }
  const feeClaimEvidence =
    deployment.graduationVerification.lpFeeDistribution.nodeClaim;
  const feeClaimTransaction = deployment.transactions.graduation.nodeClaimFees;
  if (
    taxEvent.args.costBasisPortion !== 0n ||
    taxEvent.args.tax !== BigInt(fixEvidence.profitTax.result.tax) ||
    taxEvent.args.nodePart !== BigInt(fixEvidence.profitTax.result.nodePart) ||
    taxClaimEvent.args.amount !==
      BigInt(fixEvidence.profitTax.result.nodeClaimed) ||
    unlockEvent.args.tokenAmount !==
      BigInt(fixEvidence.vesting.partialClaim.claimedAmount) ||
    !sameAddress(feeClaimEvent.args.user, checks.nodeSubscriber) ||
    feeClaimEvent.args.amount !== BigInt(feeClaimEvidence.claimedAmount) ||
    !equalHash(feeClaimEvidence.txHash, feeClaimReceipt.hash) ||
    !equalHash(feeClaimTransaction.txHash, feeClaimReceipt.hash) ||
    Number(feeClaimEvidence.blockNumber) !== feeClaimReceipt.blockNumber ||
    Number(feeClaimTransaction.blockNumber) !== feeClaimReceipt.blockNumber
  ) {
    fail("Sepolia contract-fix transaction events do not match the manifest");
  }

  console.log(
    JSON.stringify(
      {
        verified: true,
        chainId: Number(network.chainId),
        sourceBundleHash,
        protocolVersion: deployment.protocolVersion,
        contracts: deployment.contracts,
        officialUniswapV4: deployment.officialUniswapV4,
        actualOfficialCodeHashes,
        criticalTransactionsVerified: criticalTransactions.length,
        checks
      },
      (key, value) => (typeof value === "bigint" ? value.toString() : value),
      2
    )
  );
}

module.exports = { main };

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
