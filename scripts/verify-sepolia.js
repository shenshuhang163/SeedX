const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const {
  CURVE_MODEL,
  CURVE_POINT_COUNT,
  DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE,
  DISTRIBUTION_POLICY,
  ECONOMIC_POLICY,
  FLOOR_ALLOCATION_BPS,
  RATCHET_LOCAL_TEST_EVIDENCE,
  RATCHET_THRESHOLD_BPS,
  canonicalCurve,
  validateFlexibleSplit
} = require("./lib/sepolia-v2");
const { HOOK_FLAGS, ALL_HOOK_MASK } = require("./lib/uniswap-v4-hook");
const {
  OFFICIAL_UNISWAP_V4,
  sameAddress,
  validateDeploymentRecord
} = require("./lib/sepolia-handoff");

const { ethers } = hre;
const ROOT = path.join(__dirname, "..");
const LOCAL_FORK = process.env.SEEDX_LOCAL_FORK === "1";
const DEPLOYMENT_PATH = path.join(
  ROOT,
  "deployments",
  LOCAL_FORK ? "sepolia-fork.json" : "sepolia.json"
);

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

function linkedRuntime(artifact, libraries) {
  const bytes = artifact.deployedBytecode.slice(2).split("");
  for (const [source, names] of Object.entries(artifact.deployedLinkReferences)) {
    for (const [name, references] of Object.entries(names)) {
      const address = libraries[`${source}:${name}`] || libraries[name];
      if (!address) fail(`Missing linked library ${source}:${name}`);
      const value = address.toLowerCase().replace(/^0x/, "");
      for (const reference of references) {
        bytes.splice(reference.start * 2, reference.length * 2, ...value);
      }
    }
  }
  return `0x${bytes.join("")}`;
}

function maskRuntime(runtime, ranges) {
  const bytes = runtime.slice(2).match(/.{2}/g);
  for (const { start, length } of ranges) {
    for (let index = start; index < start + length; index++) bytes[index] = "00";
  }
  return `0x${bytes.join("")}`;
}

async function immutableRanges(artifact) {
  const buildInfo = await hre.artifacts.getBuildInfo(
    `${artifact.sourceName}:${artifact.contractName}`
  );
  if (!buildInfo) fail(`Missing build info for ${artifact.contractName}`);
  const references =
    buildInfo.output.contracts[artifact.sourceName][artifact.contractName].evm
      .deployedBytecode.immutableReferences;
  return Object.values(references || {}).flat();
}

async function verifyRuntime(label, address, artifactName, libraries = {}) {
  const artifact = await hre.artifacts.readArtifact(artifactName);
  const expected = linkedRuntime(artifact, libraries);
  const actual = await ethers.provider.getCode(address);
  const ranges = await immutableRanges(artifact);
  if (actual === "0x") fail(`${label} has no deployed code`);
  if (actual.length !== expected.length) fail(`${label} runtime length mismatch`);
  const expectedComparable = maskRuntime(expected, ranges);
  const actualComparable = maskRuntime(actual, ranges);
  if (actualComparable.toLowerCase() !== expectedComparable.toLowerCase()) {
    fail(`${label} runtime bytecode mismatch`);
  }
  return {
    address,
    runtimeBytes: (actual.length - 2) / 2,
    immutableSlotsMasked: ranges.length,
    codeHash: ethers.keccak256(actual),
    comparableHash: ethers.keccak256(actualComparable)
  };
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

function optionalEvent(receipt, contract, eventName) {
  for (const log of receipt.logs) {
    if (!sameAddress(log.address, contract.target)) continue;
    try {
      const event = contract.interface.parseLog(log);
      if (event?.name === eventName) return event;
    } catch {
      // Ignore unrelated logs from the same transaction.
    }
  }
  return null;
}

async function verifyCoreInvariantsAt(
  project,
  curve,
  blockNumber,
  label,
  recorded = null
) {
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
  if (
    floorPool + totalPledgeDebt < committedFloor ||
    reserveCash + totalPledgeDebt < curveLiability ||
    floorPool > reserveCash
  ) {
    fail(`${label} violates core invariant I2, I3, or I4`);
  }
  const actual = {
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
  if (recorded) {
    const integerFields = [
      "totalSupply",
      "floorPool",
      "totalPledgeDebt",
      "floorPrice",
      "reserveCash",
      "committedFloor",
      "curveLiability"
    ];
    if (
      Number(recorded.blockNumber) !== blockNumber ||
      integerFields.some((key) => BigInt(recorded[key]) !== BigInt(actual[key])) ||
      recorded.i2FloorCommitmentCovered !== true ||
      recorded.i3CurveLiabilityCovered !== true ||
      recorded.i4FloorPoolWithinReserve !== true
    ) {
      fail(`${label} invariant snapshot does not match the manifest`);
    }
  }
  return actual;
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

async function replayExpectedRevert({ label, transaction, blockNumber, expectedData }) {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let callSucceeded = false;
    try {
      await ethers.provider.call({
        ...transaction,
        blockTag: blockNumber
      });
      callSucceeded = true;
    } catch (error) {
      const actualData = revertData(error);
      if (actualData) {
        if (!equalHash(actualData, expectedData)) {
          fail(`${label} reverted with unexpected data ${actualData}`);
        }
        return;
      }
      if (attempt === maxAttempts) {
        fail(`${label} could not be replayed by the configured historical-state RPC`);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (callSucceeded) fail(`${label} unexpectedly succeeded`);
  }
}

async function main() {
  if (!fs.existsSync(DEPLOYMENT_PATH)) {
    fail(`Missing live Sepolia deployment record: ${DEPLOYMENT_PATH}`);
  }
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const sourceBundleHash = computeSourceBundleHash(ROOT);
  validateDeploymentRecord(deployment, { sourceBundleHash, allowLocalFork: LOCAL_FORK });

  const network = await ethers.provider.getNetwork();
  const expectedChainId = LOCAL_FORK ? 31337n : 11155111n;
  if (network.chainId !== expectedChainId) {
    fail(`Unexpected Sepolia${LOCAL_FORK ? " fork" : ""} chain id: ${network.chainId}`);
  }

  const actualCodeHashes = {};
  for (const [label, address] of Object.entries(deployment.contracts)) {
    actualCodeHashes[label] = await requireCode(label, address);
  }
  const projectRuntimeChecks = {
    platformMultisig: await verifyRuntime(
      "platformMultisig",
      deployment.contracts.platformMultisig,
      "PlatformMultisig"
    ),
    seedXPlatform: await verifyRuntime(
      "seedXPlatform",
      deployment.contracts.seedXPlatform,
      "SeedXPlatform"
    ),
    seedXProjectRules: await verifyRuntime(
      "seedXProjectRules",
      deployment.contracts.seedXProjectRules,
      "SeedXProjectRules"
    ),
    seedXProjectImplementation: await verifyRuntime(
      "seedXProjectImplementation",
      deployment.contracts.seedXProjectImplementation,
      "SeedXProject",
      { SeedXProjectRules: deployment.contracts.seedXProjectRules }
    )
  };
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
  const localRatchetEvidence = deployment.verification.localTestEvidence?.ratchet;
  if (
    localRatchetEvidence?.mode !== RATCHET_LOCAL_TEST_EVIDENCE.mode ||
    localRatchetEvidence?.testFile !== RATCHET_LOCAL_TEST_EVIDENCE.testFile ||
    deployment.transactions?.liveAcceptance?.ratchet !== undefined
  ) {
    fail("Ratchet acceptance must use the pinned local contract tests");
  }
  const localDistributionGovernanceEvidence =
    deployment.verification.localTestEvidence?.distributionGovernance;
  if (
    localDistributionGovernanceEvidence?.mode !==
      DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE.mode ||
    localDistributionGovernanceEvidence?.testFile !==
      DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE.testFile ||
    localDistributionGovernanceEvidence?.command !==
      DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE.command ||
    JSON.stringify(localDistributionGovernanceEvidence?.covers) !==
      JSON.stringify(DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE.covers) ||
    deployment.transactions?.liveAcceptance?.distributionGovernance !== undefined
  ) {
    fail("Distribution-governance acceptance must use the pinned local contract tests");
  }
  const negativeProof = liveAcceptance.nonTargetNodeRaiseProof;
  const negativeProofBlock = await ethers.provider.getBlock(Number(negativeProof.blockNumber));
  if (!negativeProofBlock || !equalHash(negativeProofBlock.hash, negativeProof.blockHash)) {
    fail("Recorded non-30,000 node-raise eth_call block hash is invalid");
  }
  await replayExpectedRevert({
    label: "Recorded non-30,000 node-raise eth_call proof",
    transaction: {
      from: negativeProof.from,
      to: negativeProof.to,
      data: negativeProof.calldata
    },
    blockNumber: Number(negativeProof.blockNumber),
    expectedData: negativeProof.revertData
  });
  const economicPolicyProof = liveAcceptance.nonAdminEconomicPolicyProof;
  const economicPolicyProofBlock = await ethers.provider.getBlock(
    Number(economicPolicyProof.blockNumber)
  );
  if (
    !economicPolicyProofBlock ||
    !equalHash(economicPolicyProofBlock.hash, economicPolicyProof.blockHash)
  ) {
    fail("Recorded non-admin economic-policy eth_call block hash is invalid");
  }
  await replayExpectedRevert({
    label: "Recorded non-admin economic-policy eth_call proof",
    transaction: {
      from: economicPolicyProof.from,
      to: economicPolicyProof.to,
      data: economicPolicyProof.calldata
    },
    blockNumber: Number(economicPolicyProof.blockNumber),
    expectedData: economicPolicyProof.revertData
  });
  for (const [label, proof] of [
    [
      "non-admin distribution-policy",
      liveAcceptance.nonAdminDistributionPolicyProof
    ],
    [
      "invalid issuer split sum",
      liveAcceptance.invalidIssuerSplitSumProof
    ]
  ]) {
    const proofBlock = await ethers.provider.getBlock(Number(proof.blockNumber));
    if (!proofBlock || !equalHash(proofBlock.hash, proof.blockHash)) {
      fail(`Recorded ${label} eth_call block hash is invalid`);
    }
    await replayExpectedRevert({
      label: `Recorded ${label} eth_call proof`,
      transaction: {
        from: proof.from,
        to: proof.to,
        data: proof.calldata
      },
      blockNumber: Number(proof.blockNumber),
      expectedData: proof.revertData
    });
  }

  const revenueApprovalBlock = Number(
    deployment.transactions.liveAcceptance.platformRevenueBatch.approve.blockNumber
  );
  const revenueBeforeBlock = revenueApprovalBlock - 1;
  const revenueRecipient = liveAcceptance.platformRevenueBatch.revenueRecipient;
  const [
    sxsgPlatformFeesBeforeBatch,
    sxsrPlatformFeesBeforeBatch,
    sxsgPlatformTaxesBeforeBatch,
    sxsrPlatformTaxesBeforeBatch,
    multisigStableBeforeBatch,
    recipientStableBeforeBatch,
    sxsgPlatformFeesAfterBatch,
    sxsrPlatformFeesAfterBatch,
    sxsgPlatformTaxesAfterBatch,
    sxsrPlatformTaxesAfterBatch,
    multisigStableAfterBatch,
    recipientStableAfterBatch
  ] = await Promise.all([
    graduated.claimableFees(multisig.target, { blockTag: revenueBeforeBlock }),
    revenueProject.claimableFees(multisig.target, { blockTag: revenueBeforeBlock }),
    graduated.claimableTaxes(multisig.target, { blockTag: revenueBeforeBlock }),
    revenueProject.claimableTaxes(multisig.target, { blockTag: revenueBeforeBlock }),
    stable.balanceOf(multisig.target, { blockTag: revenueBeforeBlock }),
    stable.balanceOf(revenueRecipient, { blockTag: revenueBeforeBlock }),
    graduated.claimableFees(multisig.target, { blockTag: revenueApprovalBlock }),
    revenueProject.claimableFees(multisig.target, { blockTag: revenueApprovalBlock }),
    graduated.claimableTaxes(multisig.target, { blockTag: revenueApprovalBlock }),
    revenueProject.claimableTaxes(multisig.target, { blockTag: revenueApprovalBlock }),
    stable.balanceOf(multisig.target, { blockTag: revenueApprovalBlock }),
    stable.balanceOf(revenueRecipient, { blockTag: revenueApprovalBlock })
  ]);
  const thirdPartyTokenId =
    deployment.graduationVerification.thirdPartyLp.mint.tokenId;
  const expectedCurve = canonicalCurve(ethers);
  const expectedCurveParamsHash = expectedCurve.paramsHash;
  const expectedCurvePointsHash = expectedCurve.pointsHash;
  const tierPolicy = await platform.tierEconomicPolicy(deployment.params.scaleTier);
  const tierDistribution = await platform.tierDistributionPolicy(
    deployment.params.scaleTier
  );
  const [nodeSaleTaxPolicy, graduatedTaxPolicy, revenueTaxPolicy] = await Promise.all([
    nodeSale.taxPolicy(),
    graduated.taxPolicy(),
    revenueProject.taxPolicy()
  ]);
  const policyProjects = [
    ["SXSN", nodeSale, nodeSaleTaxPolicy],
    ["SXSG", graduated, graduatedTaxPolicy],
    ["SXSR", revenueProject, revenueTaxPolicy]
  ];
  const projectPolicyChecks = {};
  for (const [symbol, project, taxPolicy] of policyProjects) {
    projectPolicyChecks[symbol] = {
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
      }
    };
  }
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
    scaleTierVersion: Number(await platform.scaleTierVersion(deployment.params.scaleTier)),
    tierBuyFeeRate: Number(tierPolicy.buyFeeRate),
    tierSellFeeRate: Number(tierPolicy.sellFeeRate),
    tierProfitTaxRate: Number(tierPolicy.profitTaxRate),
    tierDistributionFloorBps: Number(tierDistribution.floorBps),
    tierDistributionNodeBps: Number(tierDistribution.nodeBps),
    tierDistributionIssuerBps: Number(tierDistribution.issuerBps),
    tierDistributionPlatformBps: Number(tierDistribution.platformBps),
    projectPolicies: projectPolicyChecks,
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
    nodeSaleFloorPool: (await nodeSale.floorPool()).toString(),
    nodeSaleReserveCash: (await nodeSale.reserveCash()).toString(),
    revenueProjectNodeCount: Number(await revenueProject.nodeCount()),
    revenueProjectNodePrice: (await revenueProject.nodePrice()).toString(),
    revenueProjectMaxNodesPerAddress: Number(await revenueProject.maxNodesPerAddress()),
    revenueProjectNodeSold: (await revenueProject.nodeSold()).toString(),
    revenueProjectState: Number(await revenueProject.projectState()),
    revenueProjectFloorPool: (await revenueProject.floorPool()).toString(),
    revenueProjectReserveCash: (await revenueProject.reserveCash()).toString(),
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
    recipientStableBeforeBatch: recipientStableBeforeBatch.toString(),
    recipientStableAfterBatch: recipientStableAfterBatch.toString(),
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
    curvePriceAtX1: (
      await curve.rawPriceAtSupply(expectedCurve.anchors.x1)
    ).toString(),
    curvePriceAtX2: (
      await curve.rawPriceAtSupply(expectedCurve.anchors.x2)
    ).toString(),
    curvePriceAtSRef: (
      await curve.rawPriceAtSupply(expectedCurve.anchors.sRef)
    ).toString(),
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

  for (const symbol of ["SXSN", "SXSG", "SXSR"]) {
    const actual = checks.projectPolicies[symbol];
    const recorded = liveAcceptance.projectPolicies[symbol];
    const config = deployment.params.projectConfigs[symbol];
    const resolveSplit = (nodeBps, issuerBps, label) =>
      Number(nodeBps) === 0 && Number(issuerBps) === 0
        ? {
            nodeBps: DISTRIBUTION_POLICY.nodeBps,
            issuerBps: DISTRIBUTION_POLICY.issuerBps
          }
        : validateFlexibleSplit(nodeBps, issuerBps, `${symbol} ${label}`);
    const expectedFee = resolveSplit(config.feeNodeBps, config.feeIssuerBps, "fee split");
    const expectedTax = resolveSplit(config.taxNodeBps, config.taxIssuerBps, "tax split");
    if (
      JSON.stringify(actual) !==
        JSON.stringify({
          buyFeeRate: recorded.buyFeeRate,
          sellFeeRate: recorded.sellFeeRate,
          profitTaxRate: recorded.profitTaxRate,
          floorAllocationBps: recorded.floorAllocationBps,
          ratchetThresholdBps: recorded.ratchetThresholdBps,
          fee: recorded.fee,
          tax: recorded.tax
        }) ||
      actual.buyFeeRate !== ECONOMIC_POLICY.buyFeeRate ||
      actual.sellFeeRate !== ECONOMIC_POLICY.sellFeeRate ||
      actual.profitTaxRate !== ECONOMIC_POLICY.profitTaxRate ||
      actual.floorAllocationBps !== FLOOR_ALLOCATION_BPS ||
      actual.ratchetThresholdBps !== RATCHET_THRESHOLD_BPS ||
      actual.fee.floorBps !== DISTRIBUTION_POLICY.floorBps ||
      actual.fee.nodeBps !== expectedFee.nodeBps ||
      actual.fee.issuerBps !== expectedFee.issuerBps ||
      actual.fee.platformBps !== DISTRIBUTION_POLICY.platformBps ||
      actual.tax.floorBps !== DISTRIBUTION_POLICY.floorBps ||
      actual.tax.nodeBps !== expectedTax.nodeBps ||
      actual.tax.issuerBps !== expectedTax.issuerBps ||
      actual.tax.platformBps !== DISTRIBUTION_POLICY.platformBps
    ) {
      fail(`Sepolia ${symbol} on-chain V2 economic policy does not match the manifest`);
    }
  }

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
    checks.scaleTierVersion !== Number(deployment.params.tierVersion) ||
    checks.tierBuyFeeRate !== ECONOMIC_POLICY.buyFeeRate ||
    checks.tierSellFeeRate !== ECONOMIC_POLICY.sellFeeRate ||
    checks.tierProfitTaxRate !== ECONOMIC_POLICY.profitTaxRate ||
    checks.tierDistributionFloorBps !== DISTRIBUTION_POLICY.floorBps ||
    checks.tierDistributionNodeBps !== DISTRIBUTION_POLICY.nodeBps ||
    checks.tierDistributionIssuerBps !== DISTRIBUTION_POLICY.issuerBps ||
    checks.tierDistributionPlatformBps !== DISTRIBUTION_POLICY.platformBps ||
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
    BigInt(checks.nodeSaleFloorPool) > BigInt(checks.nodeSaleReserveCash) ||
    checks.revenueProjectNodeCount !== 200 ||
    checks.revenueProjectNodePrice !== "150000000" ||
    checks.revenueProjectMaxNodesPerAddress !== 200 ||
    checks.revenueProjectNodeSold !== "200" ||
    checks.revenueProjectState !== 2 ||
    BigInt(checks.revenueProjectFloorPool) > BigInt(checks.revenueProjectReserveCash) ||
    BigInt(checks.graduationFloorPool) > BigInt(checks.graduationReserveCash) ||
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
    checks.multisigStableAfterBatch !== checks.multisigStableBeforeBatch ||
    BigInt(checks.recipientStableAfterBatch) - BigInt(checks.recipientStableBeforeBatch) !==
      BigInt(liveAcceptance.platformRevenueBatch.expectedStableDelta) ||
    checks.scaleTierEnabled !== true ||
    checks.curveRegistered !== true ||
    checks.curveFinalized !== true ||
    checks.curveProductionTable !== true ||
    checks.curvePointCount !== CURVE_POINT_COUNT ||
    checks.curvePriceAtX1 !== expectedCurve.anchors.priceAtX1.toString() ||
    checks.curvePriceAtX2 !== expectedCurve.anchors.priceAtX2.toString() ||
    checks.curvePriceAtSRef !== expectedCurve.anchors.priceAtSRef.toString() ||
    deployment.params.curveModel !== CURVE_MODEL ||
    Number(deployment.params.curveShoulderIntervals) !== CURVE_POINT_COUNT - 3 ||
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
    "transactions.configureEconomicPolicy",
    "transactions.configureDistributionPolicy",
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
    "transactions.liveAcceptance.thetaBuy.approval",
    "transactions.liveAcceptance.thetaBuy.transaction",
    "transactions.liveAcceptance.pledgeNeutrality.approval",
    "transactions.liveAcceptance.pledgeNeutrality.transaction",
    "transactions.liveAcceptance.pledgeNeutrality.fullUnpledgeApproval",
    "transactions.liveAcceptance.pledgeNeutrality.fullUnpledge",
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
  for (const [dottedPath, expectedAddress] of [
    ["transactions.deployments.platformMultisig", deployment.contracts.platformMultisig],
    ["transactions.deployments.seedXPlatform", deployment.contracts.seedXPlatform],
    ["transactions.deployments.seedXProjectRules", deployment.contracts.seedXProjectRules],
    [
      "transactions.deployments.seedXProjectImplementation",
      deployment.contracts.seedXProjectImplementation
    ]
  ]) {
    const deployedAddress = criticalReceipts[dottedPath].contractAddress;
    if (!deployedAddress || !sameAddress(deployedAddress, expectedAddress)) {
      fail(`${dottedPath} deployed address does not match the manifest`);
    }
  }
  const initialRecipientEvent = requireEvent(
    criticalReceipts["transactions.deployments.platformMultisig"],
    multisig,
    "RevenueRecipientUpdated"
  );
  if (
    initialRecipientEvent.args.previousRecipient !== ethers.ZeroAddress ||
    !sameAddress(
      initialRecipientEvent.args.newRecipient,
      deployment.roles.initialRevenueRecipient
    )
  ) {
    fail("PlatformMultisig initial revenue recipient evidence is invalid");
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

  const policyReceipt = criticalReceipts["transactions.configureEconomicPolicy"];
  const policyUpdated = requireEvent(policyReceipt, platform, "TierEconomicPolicyUpdated");
  const policyVersionUpdated = requireEvent(policyReceipt, platform, "ScaleTierVersionUpdated");
  if (
    !equalHash(policyUpdated.args.scaleTier, deployment.params.scaleTier) ||
    policyUpdated.args.buyFeeRate !== BigInt(ECONOMIC_POLICY.buyFeeRate) ||
    policyUpdated.args.sellFeeRate !== BigInt(ECONOMIC_POLICY.sellFeeRate) ||
    policyUpdated.args.profitTaxRate !== BigInt(ECONOMIC_POLICY.profitTaxRate) ||
    policyUpdated.args.version !==
      BigInt(deployment.params.tierVersions.economicPolicy) ||
    !equalHash(policyVersionUpdated.args.scaleTier, deployment.params.scaleTier) ||
    policyVersionUpdated.args.version !==
      BigInt(deployment.params.tierVersions.economicPolicy)
  ) {
    fail("Sepolia TierEconomicPolicyUpdated receipt evidence is invalid");
  }
  const distributionReceipt =
    criticalReceipts["transactions.configureDistributionPolicy"];
  const distributionUpdated = requireEvent(
    distributionReceipt,
    platform,
    "TierDistributionPolicyUpdated"
  );
  const distributionVersionUpdated = requireEvent(
    distributionReceipt,
    platform,
    "ScaleTierVersionUpdated"
  );
  if (
    !equalHash(distributionUpdated.args.scaleTier, deployment.params.scaleTier) ||
    distributionUpdated.args.floorBps !== BigInt(DISTRIBUTION_POLICY.floorBps) ||
    distributionUpdated.args.nodeBps !== BigInt(DISTRIBUTION_POLICY.nodeBps) ||
    distributionUpdated.args.issuerBps !== BigInt(DISTRIBUTION_POLICY.issuerBps) ||
    distributionUpdated.args.platformBps !== BigInt(DISTRIBUTION_POLICY.platformBps) ||
    distributionUpdated.args.version !==
      BigInt(deployment.params.tierVersions.distributionPolicy) ||
    !equalHash(
      distributionVersionUpdated.args.scaleTier,
      deployment.params.scaleTier
    ) ||
    distributionVersionUpdated.args.version !==
      BigInt(deployment.params.tierVersions.distributionPolicy)
  ) {
    fail("Sepolia TierDistributionPolicyUpdated receipt evidence is invalid");
  }

  await verifyCoreInvariantsAt(
    graduated,
    curve,
    criticalReceipts["transactions.preGraduationTrade.buy"].blockNumber,
    "Sepolia SXSG live buy",
    liveAcceptance.sxsgTrade.coreInvariants
  );
  await verifyCoreInvariantsAt(
    revenueProject,
    curve,
    criticalReceipts["transactions.liveAcceptance.revenueTrade"].blockNumber,
    "Sepolia SXSR live buy",
    liveAcceptance.sxsrTrade.coreInvariants
  );

  const thetaEvidence = liveAcceptance.thetaBuy;
  const thetaApprovalReceipt = criticalReceipts["transactions.liveAcceptance.thetaBuy.approval"];
  const thetaReceipt = criticalReceipts["transactions.liveAcceptance.thetaBuy.transaction"];
  const thetaApproval = requireEvent(thetaApprovalReceipt, stable, "Approval");
  const thetaBuyEvent = requireEvent(thetaReceipt, revenueProject, "Buy");
  const thetaTransaction = await ethers.provider.getTransaction(thetaReceipt.hash);
  const [
    thetaPoolBefore,
    thetaPoolAfter,
    thetaReserveBefore,
    thetaReserveAfter,
    thetaBpsAtTrade
  ] = await Promise.all([
    revenueProject.floorPool({ blockTag: thetaReceipt.blockNumber - 1 }),
    revenueProject.floorPool({ blockTag: thetaReceipt.blockNumber }),
    revenueProject.reserveCash({ blockTag: thetaReceipt.blockNumber - 1 }),
    revenueProject.reserveCash({ blockTag: thetaReceipt.blockNumber }),
    revenueProject.floorAllocationBps({ blockTag: thetaReceipt.blockNumber - 1 })
  ]);
  if (
    !sameAddress(thetaApproval.args.owner, deployment.accounts.users[2].address) ||
    !sameAddress(thetaApproval.args.spender, revenueProject.target) ||
    thetaApproval.args.value !== BigInt(thetaEvidence.cashIn) ||
    !sameAddress(thetaBuyEvent.args.buyer, deployment.accounts.users[2].address) ||
    thetaBuyEvent.args.cashIn !== BigInt(thetaEvidence.cashIn) ||
    thetaBuyEvent.args.tokenOut !== BigInt(thetaEvidence.tokenOut) ||
    thetaBuyEvent.args.fee !== BigInt(thetaEvidence.fee) ||
    thetaBpsAtTrade !== BigInt(FLOOR_ALLOCATION_BPS) ||
    thetaPoolBefore !== BigInt(thetaEvidence.floorPoolBefore) ||
    thetaPoolAfter !== BigInt(thetaEvidence.floorPoolAfter) ||
    thetaReserveBefore !== BigInt(thetaEvidence.reserveCashBefore) ||
    thetaReserveAfter !== BigInt(thetaEvidence.reserveCashAfter) ||
    thetaPoolBefore > thetaReserveBefore ||
    thetaPoolAfter > thetaReserveAfter ||
    thetaPoolAfter - thetaPoolBefore !== BigInt(thetaEvidence.floorPoolDelta) ||
    BigInt(thetaEvidence.thetaAllocation) <= BigInt(thetaEvidence.floorCommitment) ||
    BigInt(thetaEvidence.gasEstimate) <= 0n ||
    !thetaTransaction ||
    thetaTransaction.gasLimit !== BigInt(thetaEvidence.gasLimit) ||
    thetaReceipt.gasUsed.toString() !== thetaEvidence.gasUsed ||
    thetaReceipt.gasUsed >= thetaTransaction.gasLimit ||
    thetaTransaction.gasLimit >= 16_777_216n ||
    (thetaEvidence.staticCallSucceeded === true &&
      (BigInt(thetaEvidence.staticCallGasLimit) !== thetaTransaction.gasLimit ||
        typeof thetaEvidence.fallbackReason !== "string" ||
        thetaEvidence.fallbackReason.length === 0)) ||
    (thetaEvidence.staticCallSucceeded !== true &&
      (thetaEvidence.staticCallGasLimit !== null || thetaEvidence.fallbackReason !== null))
  ) {
    fail("Sepolia V2 theta-bound buy receipt evidence is invalid");
  }
  await verifyCoreInvariantsAt(
    revenueProject,
    curve,
    thetaReceipt.blockNumber,
    "Sepolia V2 theta-bound buy",
    thetaEvidence.coreInvariants
  );

  const pledgeEvidence = liveAcceptance.pledgeNeutrality;
  const pledgeReceipt = criticalReceipts["transactions.liveAcceptance.pledgeNeutrality.transaction"];
  const unpledgeReceipt = criticalReceipts["transactions.liveAcceptance.pledgeNeutrality.fullUnpledge"];
  const pledgeCreated = requireEvent(pledgeReceipt, revenueProject, "PledgeCreated");
  const unpledged = requireEvent(unpledgeReceipt, revenueProject, "Unpledged");
  const pledgeChainTransaction = await ethers.provider.getTransaction(pledgeReceipt.hash);
  const pledgeGasEvidence = pledgeEvidence.gas;
  const [
    pledgeFloorBefore,
    pledgeFloorAfter,
    pledgeDebtBefore,
    pledgeDebtAfter,
    pledgeReserveBefore,
    pledgeReserveAfter,
    unpledgeFloorAfter,
    unpledgeReserveAfter,
    unpledgeDebtAfter,
    unpledgeSupplyPledgedAfter,
    unpledgePositionAfter
  ] = await Promise.all([
    revenueProject.floorPool({ blockTag: pledgeReceipt.blockNumber - 1 }),
    revenueProject.floorPool({ blockTag: pledgeReceipt.blockNumber }),
    revenueProject.totalPledgeDebt({ blockTag: pledgeReceipt.blockNumber - 1 }),
    revenueProject.totalPledgeDebt({ blockTag: pledgeReceipt.blockNumber }),
    revenueProject.reserveCash({ blockTag: pledgeReceipt.blockNumber - 1 }),
    revenueProject.reserveCash({ blockTag: pledgeReceipt.blockNumber }),
    revenueProject.floorPool({ blockTag: unpledgeReceipt.blockNumber }),
    revenueProject.reserveCash({ blockTag: unpledgeReceipt.blockNumber }),
    revenueProject.totalPledgeDebt({ blockTag: unpledgeReceipt.blockNumber }),
    revenueProject.supplyPledged({ blockTag: unpledgeReceipt.blockNumber }),
    revenueProject.pledgePosition(deployment.accounts.users[2].address, {
      blockTag: unpledgeReceipt.blockNumber
    })
  ]);
  if (
    !sameAddress(pledgeCreated.args.user, deployment.accounts.users[2].address) ||
    pledgeCreated.args.pledgedToken !== BigInt(pledgeEvidence.pledgeToken) ||
    pledgeCreated.args.boughtToken !== BigInt(pledgeEvidence.buyToken) ||
    pledgeCreated.args.borrowed !== BigInt(pledgeEvidence.borrowed) ||
    pledgeCreated.args.userPay !== BigInt(pledgeEvidence.userPay) ||
    !sameAddress(unpledged.args.user, deployment.accounts.users[2].address) ||
    unpledged.args.tokenAmount !== BigInt(pledgeEvidence.positionBeforeUnpledge.amount) ||
    unpledged.args.unlockCost !== BigInt(pledgeEvidence.fullUnpledge.unlockCost) ||
    pledgeFloorBefore !== BigInt(pledgeEvidence.floorPoolBefore) ||
    pledgeFloorAfter !== BigInt(pledgeEvidence.floorPoolAfterPledge) ||
    pledgeDebtBefore !== BigInt(pledgeEvidence.totalPledgeDebtBefore) ||
    pledgeDebtAfter !== BigInt(pledgeEvidence.totalPledgeDebtAfterPledge) ||
    pledgeReserveBefore !== BigInt(pledgeEvidence.reserveBefore) ||
    pledgeReserveAfter !== BigInt(pledgeEvidence.reserveAfterPledge) ||
    unpledgeFloorAfter !== BigInt(pledgeEvidence.fullUnpledge.floorPoolAfter) ||
    unpledgeReserveAfter !== BigInt(pledgeEvidence.fullUnpledge.reserveCashAfter) ||
    unpledgeDebtAfter !== BigInt(pledgeEvidence.fullUnpledge.totalPledgeDebtAfter) ||
    unpledgeSupplyPledgedAfter !== BigInt(pledgeEvidence.fullUnpledge.supplyPledgedAfter) ||
    unpledgePositionAfter.amount !== 0n ||
    unpledgePositionAfter.debt !== 0n ||
    unpledgePositionAfter.costBasis !== 0n ||
    pledgeFloorBefore > pledgeReserveBefore ||
    pledgeFloorAfter > pledgeReserveAfter ||
    unpledgeFloorAfter > unpledgeReserveAfter ||
    pledgeFloorAfter + pledgeDebtAfter !== unpledgeFloorAfter + unpledgeDebtAfter ||
    !pledgeChainTransaction ||
    pledgeGasEvidence?.staticCallSucceeded !== true ||
    BigInt(pledgeGasEvidence?.rawEstimate ?? 0) <= 0n ||
    BigInt(pledgeGasEvidence?.staticCallGasLimit ?? 0) !== pledgeChainTransaction.gasLimit ||
    BigInt(pledgeGasEvidence?.gasLimit ?? 0) !== pledgeChainTransaction.gasLimit ||
    pledgeReceipt.gasUsed.toString() !== pledgeGasEvidence?.gasUsed ||
    pledgeReceipt.gasUsed >= pledgeChainTransaction.gasLimit ||
    pledgeChainTransaction.gasLimit >= 16_777_216n ||
    typeof pledgeGasEvidence?.fallbackReason !== "string" ||
    pledgeGasEvidence.fallbackReason.length === 0
  ) {
    fail("Sepolia V2 pledge neutrality/full-unpledge receipt evidence is invalid");
  }
  await verifyCoreInvariantsAt(
    revenueProject,
    curve,
    pledgeReceipt.blockNumber,
    "Sepolia V2 pledge-buy",
    pledgeEvidence.coreInvariants
  );
  await verifyCoreInvariantsAt(
    revenueProject,
    curve,
    unpledgeReceipt.blockNumber,
    "Sepolia V2 full unpledge",
    pledgeEvidence.fullUnpledge.coreInvariants
  );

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
  const forwardedEvents = requireEvents(
    revenueApproveReceipt,
    multisig,
    "PlatformRevenueForwarded",
    2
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
    forwardedEvents.some((event, index) =>
      event.args.project.toLowerCase() !== revenueEvidence.claims[index].project.toLowerCase() ||
      event.args.token.toLowerCase() !== stable.target.toLowerCase() ||
      event.args.recipient.toLowerCase() !== revenueRecipient.toLowerCase() ||
      event.args.revenueType !== 0n ||
      event.args.amount !== BigInt(revenueEvidence.feesBefore[index])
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
    !(await multisig.approvedBy(transactionId, deployment.accounts.users[0].address)) ||
    (await multisig.revenueRecipient({ blockTag: revenueApprovalBlock })).toLowerCase() !==
      revenueRecipient.toLowerCase()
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
  const taxSellEvent = requireEvent(
    criticalReceipts["transactions.graduation.contractFixes.profitTaxSell"],
    graduated,
    "Sell"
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
  await verifyCoreInvariantsAt(
    graduated,
    curve,
    unlimitedTradeReceipt.blockNumber,
    "Sepolia uncapped pledge-buy",
    unlimitedTrade.coreInvariants
  );
  const feeClaimEvidence =
    deployment.graduationVerification.lpFeeDistribution.nodeClaim;
  const feeClaimTransaction = deployment.transactions.graduation.nodeClaimFees;
  const expectedProfitTax =
    (taxEvent.args.profit * BigInt(ECONOMIC_POLICY.profitTaxRate) + 999_999n) /
    1_000_000n;
  const expectedTaxFloor =
    expectedProfitTax * BigInt(DISTRIBUTION_POLICY.floorBps) / 10_000n;
  const expectedTaxNode =
    expectedProfitTax * BigInt(DISTRIBUTION_POLICY.nodeBps) / 10_000n;
  const expectedTaxIssuer =
    expectedProfitTax * BigInt(DISTRIBUTION_POLICY.issuerBps) / 10_000n;
  const expectedTaxPlatform =
    expectedProfitTax - expectedTaxFloor - expectedTaxNode - expectedTaxIssuer;
  const expectedSellFee =
    (taxEvent.args.gross * BigInt(ECONOMIC_POLICY.sellFeeRate) + 999_999n) /
    1_000_000n;
  const profitTaxReceipt =
    criticalReceipts["transactions.graduation.contractFixes.profitTaxSell"];
  const profitTaxChainTransaction = await ethers.provider.getTransaction(profitTaxReceipt.hash);
  const profitTaxGasEvidence = fixEvidence.profitTax.result.gas;
  const reconciliationEvent = optionalEvent(
    profitTaxReceipt,
    graduated,
    "FloorPoolReconciled"
  );
  const recordedReconciliation =
    fixEvidence.profitTax.result.floorPoolReconciliation;
  if (
    taxSellEvent.args.fee !== expectedSellFee ||
    taxSellEvent.args.profitTax !== expectedProfitTax ||
    taxEvent.args.costBasisPortion !== 0n ||
    taxEvent.args.tax !== expectedProfitTax ||
    taxEvent.args.floorPart !== expectedTaxFloor ||
    taxEvent.args.nodePart !== expectedTaxNode ||
    taxEvent.args.issuerPart !== expectedTaxIssuer ||
    taxEvent.args.platformPart !== expectedTaxPlatform ||
    Boolean(reconciliationEvent) !== Boolean(recordedReconciliation) ||
    (reconciliationEvent &&
      (recordedReconciliation.event !== "FloorPoolReconciled" ||
        reconciliationEvent.args.excess !== BigInt(recordedReconciliation.excess) ||
        reconciliationEvent.args.excess === 0n ||
        taxSellEvent.args.floorPool !== taxSellEvent.args.reserveCash)) ||
    taxEvent.args.tax !== BigInt(fixEvidence.profitTax.result.tax) ||
    taxEvent.args.nodePart !== BigInt(fixEvidence.profitTax.result.nodePart) ||
    !profitTaxChainTransaction ||
    profitTaxGasEvidence?.staticCallSucceeded !== true ||
    BigInt(profitTaxGasEvidence?.rawEstimate ?? 0) <= 0n ||
    BigInt(profitTaxGasEvidence?.staticCallGasLimit ?? 0) !== profitTaxChainTransaction.gasLimit ||
    BigInt(profitTaxGasEvidence?.gasLimit ?? 0) !== profitTaxChainTransaction.gasLimit ||
    profitTaxReceipt.gasUsed.toString() !== profitTaxGasEvidence?.gasUsed ||
    profitTaxReceipt.gasUsed >= profitTaxChainTransaction.gasLimit ||
    profitTaxChainTransaction.gasLimit >= 16_777_216n ||
    typeof profitTaxGasEvidence?.fallbackReason !== "string" ||
    profitTaxGasEvidence.fallbackReason.length === 0 ||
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
  await verifyCoreInvariantsAt(
    graduated,
    curve,
    profitTaxReceipt.blockNumber,
    "Sepolia profit-tax sell",
    fixEvidence.profitTax.result.coreInvariantsAfterSell
  );

  console.log(
    JSON.stringify(
      {
        verified: true,
        chainId: Number(network.chainId),
        sourceBundleHash,
        protocolVersion: deployment.protocolVersion,
        contracts: deployment.contracts,
        projectRuntimeChecks,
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
