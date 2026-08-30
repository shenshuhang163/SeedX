const ethers = require("ethers");
const { Wallet, ZeroAddress, getAddress } = ethers;
const {
  CURVE_MODEL,
  CURVE_POINT_COUNT,
  DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE,
  DISTRIBUTION_POLICY,
  ECONOMIC_POLICY,
  FLOOR_ALLOCATION_BPS,
  RATCHET_LOCAL_TEST_EVIDENCE,
  RATCHET_THRESHOLD_BPS,
  SCALE_TIER_NAME,
  STABLE_UNIT,
  TOKEN_UNIT,
  canonicalCurve,
  protocolVersionFor
} = require("./sepolia-v2");

const SEPOLIA_CHAIN_ID = 11155111;
const EXPECTED_HOOK_FLAGS = 0x2200n;
const CALLER_COMPATIBILITY_ACTORS = Object.freeze([
  "eip7702",
  "eoa",
  "contract"
]);
const CALLER_COMPATIBILITY_ACTIONS = Object.freeze({
  createProject: Object.freeze({ event: "ProjectCreated", actorField: "issuer" }),
  subscribeNode: Object.freeze({ event: "NodeSubscribed", actorField: "user" }),
  buy: Object.freeze({ event: "Buy", actorField: "buyer" }),
  sell: Object.freeze({ event: "Sell", actorField: "seller" }),
  pledgeBuy: Object.freeze({ event: "PledgeCreated", actorField: "user" }),
  lockNode: Object.freeze({ event: "NodeLocked", actorField: "user" })
});
const CALLER_COMPATIBILITY_TRANSACTION_COUNT =
  CALLER_COMPATIBILITY_ACTORS.length *
  Object.keys(CALLER_COMPATIBILITY_ACTIONS).length;
const REQUIRED_CONTRACTS = Object.freeze([
  "usdGTest",
  "curveTableRegistry",
  "curveTable",
  "seedXProjectRules",
  "seedXProjectImplementation",
  "platformMultisig",
  "seedXPlatform",
  "uniswapV4GraduationAdapter",
  "seedXUniswapV4Hook",
  "demoNodeSaleProjectSXSN",
  "demoGraduationProjectSXSG",
  "demoTradingRevenueProjectSXSR"
]);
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

function fail(message) {
  throw new Error(message);
}

function asBigInt(value, label) {
  try {
    return BigInt(value);
  } catch {
    fail(`${label} must be an integer`);
  }
}

function requirePositive(value, label) {
  if (asBigInt(value, label) <= 0n) fail(`${label} must be positive`);
}

function requireZero(value, label) {
  if (asBigInt(value, label) !== 0n) fail(`${label} must be zero`);
}

function requireHash(value, label) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(value || "") || /^0x0{64}$/i.test(value)) {
    fail(`${label} must be a non-zero bytes32 value`);
  }
}

function requireConfirmedTransaction(record, label) {
  requireHash(record?.txHash, `${label}.txHash`);
  if (
    record?.status !== "confirmed" ||
    asBigInt(record?.blockNumber, `${label}.blockNumber`) <= 0n ||
    asBigInt(record?.gasUsed, `${label}.gasUsed`) <= 0n
  ) {
    fail(`${label} must be a confirmed Sepolia transaction`);
  }
  return asBigInt(record.blockNumber, `${label}.blockNumber`);
}

function validateCoreInvariantSnapshot(snapshot, label) {
  const blockNumber = asBigInt(snapshot?.blockNumber, `${label}.blockNumber`);
  const totalSupply = asBigInt(snapshot?.totalSupply, `${label}.totalSupply`);
  const floorPool = asBigInt(snapshot?.floorPool, `${label}.floorPool`);
  const totalPledgeDebt = asBigInt(
    snapshot?.totalPledgeDebt,
    `${label}.totalPledgeDebt`
  );
  const floorPrice = asBigInt(snapshot?.floorPrice, `${label}.floorPrice`);
  const reserveCash = asBigInt(snapshot?.reserveCash, `${label}.reserveCash`);
  const committedFloor = asBigInt(snapshot?.committedFloor, `${label}.committedFloor`);
  const curveLiability = asBigInt(snapshot?.curveLiability, `${label}.curveLiability`);
  if (
    blockNumber <= 0n ||
    totalSupply < 0n ||
    floorPool < 0n ||
    totalPledgeDebt < 0n ||
    floorPrice <= 0n ||
    reserveCash < 0n ||
    committedFloor !== floorPrice * totalSupply / TOKEN_UNIT ||
    curveLiability < 0n ||
    floorPool + totalPledgeDebt < committedFloor ||
    reserveCash + totalPledgeDebt < curveLiability ||
    floorPool > reserveCash ||
    snapshot?.i2FloorCommitmentCovered !== true ||
    snapshot?.i3CurveLiabilityCovered !== true ||
    snapshot?.i4FloorPoolWithinReserve !== true
  ) {
    fail(`${label} does not prove core invariants I2, I3, and I4`);
  }
}

function validateProductionCurve(deployment) {
  const expectedCurve = canonicalCurve(ethers);
  const expectedParamsHash = expectedCurve.paramsHash;
  const expectedPointsHash = expectedCurve.pointsHash;
  const params = deployment.params || {};
  if (
    params.scaleTierName !== SCALE_TIER_NAME ||
    String(params.scaleTier || "").toLowerCase() !==
      ethers.id(SCALE_TIER_NAME).toLowerCase() ||
    params.curveModel !== CURVE_MODEL ||
    Number(params.curvePointCount) !== CURVE_POINT_COUNT ||
    params.curveProductionTable !== true ||
    Number(params.curveShoulderIntervals) !== CURVE_POINT_COUNT - 3 ||
    asBigInt(params.curveTokenUnit, "params.curveTokenUnit") !== TOKEN_UNIT ||
    asBigInt(params.curveStableUnit, "params.curveStableUnit") !== STABLE_UNIT ||
    asBigInt(params.fOpen, "params.fOpen") !== expectedCurve.params.fOpen ||
    String(params.curveParamsHash || "").toLowerCase() !== expectedParamsHash.toLowerCase() ||
    String(params.curvePointsHash || "").toLowerCase() !== expectedPointsHash.toLowerCase()
  ) {
    fail("Sepolia production curve metadata does not match the canonical 513-point curve");
  }
  for (const [key, expected] of Object.entries(expectedCurve.params)) {
    if (
      asBigInt(params.curveParameters?.[key], `params.curveParameters.${key}`) !== expected
    ) {
      fail(`params.curveParameters.${key} does not match the canonical curve`);
    }
  }
  for (const [key, expected] of Object.entries(expectedCurve.anchors)) {
    if (asBigInt(params.curveAnchors?.[key], `params.curveAnchors.${key}`) !== expected) {
      fail(`params.curveAnchors.${key} does not match the canonical V2 curve`);
    }
  }
  if (
    Number(params.floorAllocationBps) !== FLOOR_ALLOCATION_BPS ||
    Number(params.ratchetThresholdBps) !== RATCHET_THRESHOLD_BPS
  ) {
    fail("Sepolia V2 floor allocation or ratchet threshold metadata is invalid");
  }

  const productionCurve = deployment.transactions?.productionCurve;
  if (!Array.isArray(productionCurve?.appendPoints) || productionCurve.appendPoints.length !== 9) {
    fail("transactions.productionCurve must contain exactly nine append transactions");
  }
  const transactionRecords = [
    [productionCurve.create, "transactions.productionCurve.create"],
    ...productionCurve.appendPoints.map((record, index) => [
      record,
      `transactions.productionCurve.appendPoints[${index}]`
    ]),
    [productionCurve.finalize, "transactions.productionCurve.finalize"],
    [productionCurve.register, "transactions.productionCurve.register"],
    [deployment.transactions?.configureTier, "transactions.configureTier"],
    [deployment.transactions?.configureEconomicPolicy, "transactions.configureEconomicPolicy"],
    [
      deployment.transactions?.configureDistributionPolicy,
      "transactions.configureDistributionPolicy"
    ]
  ];
  let previousBlock = 0n;
  for (const [record, label] of transactionRecords) {
    const blockNumber = requireConfirmedTransaction(record, label);
    if (blockNumber < previousBlock) {
      fail(`${label} predates the preceding production-curve transaction`);
    }
    previousBlock = blockNumber;
  }
}

function resolvedProjectSplit(config, prefix) {
  const node = Number(config?.[`${prefix}NodeBps`]);
  const issuer = Number(config?.[`${prefix}IssuerBps`]);
  if (node === 0 && issuer === 0) {
    return [DISTRIBUTION_POLICY.nodeBps, DISTRIBUTION_POLICY.issuerBps, true];
  }
  if (
    !Number.isInteger(node) ||
    !Number.isInteger(issuer) ||
    node < 0 ||
    issuer < 0 ||
    node + issuer !== ECONOMIC_POLICY.flexibleBps
  ) {
    fail(`${prefix} node and issuer values must sum to ${ECONOMIC_POLICY.flexibleBps} bps`);
  }
  return [node, issuer, false];
}

function validateEconomicPolicy(deployment) {
  const policy = deployment.params?.economicPolicy;
  for (const [key, expected] of Object.entries(ECONOMIC_POLICY)) {
    if (Number(policy?.[key]) !== expected) {
      fail(`params.economicPolicy.${key} must equal ${expected}`);
    }
  }
  const distribution = deployment.params?.distributionPolicy;
  for (const [key, expected] of Object.entries(DISTRIBUTION_POLICY)) {
    if (Number(distribution?.[key]) !== expected) {
      fail(`params.distributionPolicy.${key} must equal ${expected}`);
    }
  }
  if (
    Number(deployment.params?.tierVersion) !== 3 ||
    Number(deployment.params?.tierVersions?.scaleTier) !== 1 ||
    Number(deployment.params?.tierVersions?.economicPolicy) !== 2 ||
    Number(deployment.params?.tierVersions?.distributionPolicy) !== 3
  ) {
    fail("Sepolia Tier versions must record scale=1, economic=2, distribution=3");
  }

  const snapshots = deployment.verification?.liveAcceptance?.projectPolicies;
  for (const symbol of ["SXSN", "SXSG", "SXSR"]) {
    const config = deployment.params?.projectConfigs?.[symbol];
    const snapshot = snapshots?.[symbol];
    const [feeNode, feeIssuer, feeDefaulted] = resolvedProjectSplit(config, "fee");
    const [taxNode, taxIssuer, taxDefaulted] = resolvedProjectSplit(config, "tax");
    if (
      Number(snapshot?.buyFeeRate) !== ECONOMIC_POLICY.buyFeeRate ||
      Number(snapshot?.sellFeeRate) !== ECONOMIC_POLICY.sellFeeRate ||
      Number(snapshot?.profitTaxRate) !== ECONOMIC_POLICY.profitTaxRate ||
      Number(snapshot?.fee?.floorBps) !== DISTRIBUTION_POLICY.floorBps ||
      Number(snapshot?.fee?.nodeBps) !== feeNode ||
      Number(snapshot?.fee?.issuerBps) !== feeIssuer ||
      Number(snapshot?.fee?.platformBps) !== DISTRIBUTION_POLICY.platformBps ||
      Number(snapshot?.tax?.floorBps) !== DISTRIBUTION_POLICY.floorBps ||
      Number(snapshot?.tax?.nodeBps) !== taxNode ||
      Number(snapshot?.tax?.issuerBps) !== taxIssuer ||
      Number(snapshot?.tax?.platformBps) !== DISTRIBUTION_POLICY.platformBps ||
      snapshot?.defaulted?.fee !== feeDefaulted ||
      snapshot?.defaulted?.tax !== taxDefaulted ||
      Number(snapshot?.floorAllocationBps) !== FLOOR_ALLOCATION_BPS ||
      Number(snapshot?.ratchetThresholdBps) !== RATCHET_THRESHOLD_BPS
    ) {
      fail(`Sepolia ${symbol} frozen V2 economic policy is invalid`);
    }
  }

  const proof = deployment.verification?.liveAcceptance?.nonAdminEconomicPolicyProof;
  const unauthorizedSelector = ethers.id("Unauthorized()").slice(0, 10);
  const expectedCalldata = new ethers.Interface([
    "function setTierEconomicPolicy(bytes32 scaleTier,uint256 buyFeeRate,uint256 sellFeeRate,uint256 profitTaxRate)"
  ]).encodeFunctionData("setTierEconomicPolicy", [
    deployment.params?.scaleTier,
    ECONOMIC_POLICY.buyFeeRate,
    ECONOMIC_POLICY.sellFeeRate,
    ECONOMIC_POLICY.profitTaxRate
  ]);
  if (
    proof?.callType !== "eth_call" ||
    proof?.transactionSent !== false ||
    !sameAddress(proof?.from, deployment.accounts?.users?.[0]?.address) ||
    !sameAddress(proof?.to, deployment.contracts?.seedXPlatform) ||
    asBigInt(proof?.blockNumber, "nonAdminEconomicPolicyProof.blockNumber") <= 0n ||
    !/^0x[0-9a-fA-F]{64}$/.test(proof?.blockHash || "") ||
    asBigInt(proof?.blockNumber, "nonAdminEconomicPolicyProof.blockNumber") <
      asBigInt(
        deployment.transactions?.configureEconomicPolicy?.blockNumber,
        "transactions.configureEconomicPolicy.blockNumber"
      ) ||
    String(proof?.calldata || "").toLowerCase() !== expectedCalldata.toLowerCase() ||
    ethers.keccak256(proof?.calldata || "0x") !== proof?.calldataHash ||
    String(proof?.expectedSelector || "").toLowerCase() !== unauthorizedSelector.toLowerCase() ||
    String(proof?.revertData || "").slice(0, 10).toLowerCase() !==
      unauthorizedSelector.toLowerCase() ||
    String(proof?.scaleTier || "").toLowerCase() !==
      String(deployment.params?.scaleTier || "").toLowerCase()
  ) {
    fail("Sepolia non-admin Tier economic-policy eth_call proof is invalid");
  }
  for (const key of ["buyFeeRate", "sellFeeRate", "profitTaxRate"]) {
    if (Number(proof.attemptedPolicy?.[key]) !== ECONOMIC_POLICY[key]) {
      fail(`nonAdminEconomicPolicyProof.attemptedPolicy.${key} is invalid`);
    }
  }

  const distributionProof = deployment.verification?.liveAcceptance?.nonAdminDistributionPolicyProof;
  const expectedDistributionCalldata = new ethers.Interface([
    "function setTierDistributionPolicy(bytes32 scaleTier,uint16 floorBps,uint16 nodeBps,uint16 issuerBps,uint16 platformBps)"
  ]).encodeFunctionData("setTierDistributionPolicy", [
    deployment.params?.scaleTier,
    DISTRIBUTION_POLICY.floorBps,
    DISTRIBUTION_POLICY.nodeBps,
    DISTRIBUTION_POLICY.issuerBps,
    DISTRIBUTION_POLICY.platformBps
  ]);
  if (
    distributionProof?.callType !== "eth_call" ||
    distributionProof?.transactionSent !== false ||
    !sameAddress(distributionProof?.from, deployment.accounts?.users?.[0]?.address) ||
    !sameAddress(distributionProof?.to, deployment.contracts?.seedXPlatform) ||
    asBigInt(distributionProof?.blockNumber, "nonAdminDistributionPolicyProof.blockNumber") <= 0n ||
    !/^0x[0-9a-fA-F]{64}$/.test(distributionProof?.blockHash || "") ||
    asBigInt(distributionProof?.blockNumber, "nonAdminDistributionPolicyProof.blockNumber") <
      asBigInt(
        deployment.transactions?.configureDistributionPolicy?.blockNumber,
        "transactions.configureDistributionPolicy.blockNumber"
      ) ||
    String(distributionProof?.calldata || "").toLowerCase() !==
      expectedDistributionCalldata.toLowerCase() ||
    ethers.keccak256(distributionProof?.calldata || "0x") !==
      distributionProof?.calldataHash ||
    String(distributionProof?.expectedSelector || "").toLowerCase() !==
      unauthorizedSelector.toLowerCase() ||
    String(distributionProof?.revertData || "").slice(0, 10).toLowerCase() !==
      unauthorizedSelector.toLowerCase()
  ) {
    fail("Sepolia non-admin Tier distribution-policy eth_call proof is invalid");
  }
  for (const [key, expected] of Object.entries(DISTRIBUTION_POLICY)) {
    if (Number(distributionProof.attemptedPolicy?.[key]) !== expected) {
      fail(`nonAdminDistributionPolicyProof.attemptedPolicy.${key} is invalid`);
    }
  }

  const customAcceptance =
    deployment.verification?.liveAcceptance?.issuerCustomSplitAcceptance;
  const sxsnConfig = deployment.params?.projectConfigs?.SXSN;
  const sxsnSnapshot = snapshots?.SXSN;
  const sxsnCreation = deployment.transactions?.createNodeSaleProject?.creation;
  const customCreationBlock = requireConfirmedTransaction(
    sxsnCreation,
    "transactions.createNodeSaleProject.creation"
  );
  if (
    customAcceptance?.symbol !== "SXSN" ||
    !sameAddress(
      customAcceptance?.project,
      deployment.contracts?.demoNodeSaleProjectSXSN
    ) ||
    String(customAcceptance?.creationTxHash || "").toLowerCase() !==
      String(sxsnCreation?.txHash || "").toLowerCase() ||
    asBigInt(
      customAcceptance?.creationBlockNumber,
      "issuerCustomSplitAcceptance.creationBlockNumber"
    ) !== customCreationBlock ||
    Number(customAcceptance?.requested?.feeNodeBps) !== 1_500 ||
    Number(customAcceptance?.requested?.feeIssuerBps) !== 1_500 ||
    Number(customAcceptance?.requested?.taxNodeBps) !== 2_500 ||
    Number(customAcceptance?.requested?.taxIssuerBps) !== 500 ||
    Number(sxsnConfig?.feeNodeBps) !== 1_500 ||
    Number(sxsnConfig?.feeIssuerBps) !== 1_500 ||
    Number(sxsnConfig?.taxNodeBps) !== 2_500 ||
    Number(sxsnConfig?.taxIssuerBps) !== 500 ||
    JSON.stringify(customAcceptance?.snapshot) !== JSON.stringify(sxsnSnapshot)
  ) {
    fail("Sepolia issuer custom-split acceptance evidence is invalid");
  }

  if (
    deployment.verification?.liveAcceptance?.issuerDistributionOverrideProof !==
    undefined
  ) {
    fail("Legacy issuer distribution-override rejection evidence must not be retained");
  }
  const invalidSplitProof =
    deployment.verification?.liveAcceptance?.invalidIssuerSplitSumProof;
  const invalidConfigSelector = ethers.id("InvalidConfig()").slice(0, 10);
  const createInterface = new ethers.Interface([
    "function createProject((string tokenName,string tokenSymbol,bytes32 scaleTier,uint256 nodeCount,uint256 nodePrice,uint256 maxNodesPerAddress,address altToken,uint256 altTokenPerNode,uint256 minSingleBuy,uint16 feeNodeBps,uint16 feeIssuerBps,uint16 taxNodeBps,uint16 taxIssuerBps,uint256 maxCreationFee,uint64 expectedTierVersion,uint256 deadline) params) returns (address project)"
  ]);
  let invalidSplitParams;
  try {
    invalidSplitParams = createInterface.decodeFunctionData(
      "createProject",
      invalidSplitProof?.calldata
    )[0];
  } catch {
    fail("Sepolia invalid issuer-split proof calldata is not createProject");
  }
  if (
    invalidSplitProof?.callType !== "eth_call" ||
    invalidSplitProof?.transactionSent !== false ||
    !sameAddress(invalidSplitProof?.from, deployment.accounts?.owner?.address) ||
    !sameAddress(invalidSplitProof?.to, deployment.contracts?.seedXPlatform) ||
    asBigInt(invalidSplitProof?.blockNumber, "invalidIssuerSplitSumProof.blockNumber") <= 0n ||
    asBigInt(invalidSplitProof?.blockNumber, "invalidIssuerSplitSumProof.blockNumber") <
      asBigInt(
        deployment.transactions?.configureDistributionPolicy?.blockNumber,
        "transactions.configureDistributionPolicy.blockNumber"
      ) ||
    !/^0x[0-9a-fA-F]{64}$/.test(invalidSplitProof?.blockHash || "") ||
    ethers.keccak256(invalidSplitProof?.calldata || "0x") !==
      invalidSplitProof?.calldataHash ||
    String(invalidSplitProof?.expectedSelector || "").toLowerCase() !==
      invalidConfigSelector ||
    String(invalidSplitProof?.revertData || "").slice(0, 10).toLowerCase() !==
      invalidConfigSelector ||
    invalidSplitParams.tokenSymbol !== "SXBPS" ||
    String(invalidSplitParams.scaleTier).toLowerCase() !==
      String(deployment.params?.scaleTier).toLowerCase() ||
    Number(invalidSplitParams.feeNodeBps) !== 1_600 ||
    Number(invalidSplitParams.feeIssuerBps) !== 1_500 ||
    Number(invalidSplitParams.feeNodeBps + invalidSplitParams.feeIssuerBps) ===
      ECONOMIC_POLICY.flexibleBps ||
    Number(invalidSplitParams.taxNodeBps + invalidSplitParams.taxIssuerBps) !==
      ECONOMIC_POLICY.flexibleBps ||
    Number(invalidSplitProof?.attemptedSplit?.feeNodeBps) !==
      Number(invalidSplitParams.feeNodeBps) ||
    Number(invalidSplitProof?.attemptedSplit?.feeIssuerBps) !==
      Number(invalidSplitParams.feeIssuerBps) ||
    Number(invalidSplitProof?.attemptedSplit?.taxNodeBps) !==
      Number(invalidSplitParams.taxNodeBps) ||
    Number(invalidSplitProof?.attemptedSplit?.taxIssuerBps) !==
      Number(invalidSplitParams.taxIssuerBps) ||
    Number(invalidSplitProof?.expectedTierVersion) !== 3 ||
    Number(invalidSplitParams.expectedTierVersion) !== 3 ||
    Number(invalidSplitProof?.deadline) !== Number(invalidSplitParams.deadline)
  ) {
    fail("Sepolia invalid issuer split-sum eth_call proof is invalid");
  }
}

function validateV2Acceptance(deployment) {
  const acceptance = deployment.verification?.liveAcceptance;
  const transactions = deployment.transactions?.liveAcceptance;
  const ratchet = deployment.verification?.localTestEvidence?.ratchet;
  if (
    ratchet?.mode !== RATCHET_LOCAL_TEST_EVIDENCE.mode ||
    ratchet?.testFile !== RATCHET_LOCAL_TEST_EVIDENCE.testFile ||
    ratchet?.command !== RATCHET_LOCAL_TEST_EVIDENCE.command ||
    JSON.stringify(ratchet?.covers) !==
      JSON.stringify(RATCHET_LOCAL_TEST_EVIDENCE.covers) ||
    transactions?.ratchet !== undefined
  ) {
    fail("Sepolia V2 ratchet evidence must come from the pinned local contract tests");
  }
  const distributionGovernance =
    deployment.verification?.localTestEvidence?.distributionGovernance;
  if (
    distributionGovernance?.mode !==
      DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE.mode ||
    distributionGovernance?.testFile !==
      DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE.testFile ||
    distributionGovernance?.command !==
      DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE.command ||
    JSON.stringify(distributionGovernance?.covers) !==
      JSON.stringify(DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE.covers) ||
    transactions?.distributionGovernance !== undefined
  ) {
    fail(
      "Distribution-governance evidence must come from the pinned local contract tests"
    );
  }

  const theta = acceptance?.thetaBuy;
  const thetaFee = asBigInt(theta?.fee, "liveAcceptance.thetaBuy.fee");
  const thetaCashIn = asBigInt(theta?.cashIn, "liveAcceptance.thetaBuy.cashIn");
  const thetaAllocation = asBigInt(
    theta?.thetaAllocation,
    "liveAcceptance.thetaBuy.thetaAllocation"
  );
  const floorCommitment = asBigInt(
    theta?.floorCommitment,
    "liveAcceptance.thetaBuy.floorCommitment"
  );
  const thetaFloorPart = asBigInt(theta?.floorFeePart, "liveAcceptance.thetaBuy.floorFeePart");
  const thetaNodePart = asBigInt(theta?.nodeFeePart, "liveAcceptance.thetaBuy.nodeFeePart");
  const thetaPoolDelta = asBigInt(theta?.floorPoolDelta, "liveAcceptance.thetaBuy.floorPoolDelta");
  if (
    !sameAddress(theta?.project, deployment.contracts?.demoTradingRevenueProjectSXSR) ||
    !sameAddress(theta?.buyer, deployment.accounts?.users?.[2]?.address) ||
    asBigInt(theta?.net) !== thetaCashIn - thetaFee ||
    thetaFee !== (thetaCashIn * BigInt(ECONOMIC_POLICY.buyFeeRate) + 999_999n) / 1_000_000n ||
    Number(theta?.floorAllocationBps) !== FLOOR_ALLOCATION_BPS ||
    thetaAllocation <= floorCommitment ||
    Number(theta?.feeSplit?.floorBps) !== DISTRIBUTION_POLICY.floorBps ||
    Number(theta?.feeSplit?.nodeBps) !== DISTRIBUTION_POLICY.nodeBps ||
    Number(theta?.feeSplit?.issuerBps) !== DISTRIBUTION_POLICY.issuerBps ||
    Number(theta?.feeSplit?.platformBps) !== DISTRIBUTION_POLICY.platformBps ||
    thetaPoolDelta < thetaAllocation + thetaFloorPart ||
    thetaPoolDelta > thetaAllocation + thetaFloorPart + thetaNodePart ||
    asBigInt(theta?.floorPoolAfter) - asBigInt(theta?.floorPoolBefore) !== thetaPoolDelta ||
    asBigInt(theta?.floorPoolBefore) > asBigInt(theta?.reserveCashBefore) ||
    asBigInt(theta?.floorPoolAfter) > asBigInt(theta?.reserveCashAfter) ||
    asBigInt(theta?.gasEstimate, "liveAcceptance.thetaBuy.gasEstimate") <= 0n ||
    asBigInt(theta?.gasUsed, "liveAcceptance.thetaBuy.gasUsed") <= 0n ||
    asBigInt(theta?.gasUsed) >= asBigInt(theta?.gasLimit, "liveAcceptance.thetaBuy.gasLimit") ||
    asBigInt(theta?.gasLimit) >= 16_777_216n ||
    (theta?.staticCallSucceeded === true &&
      (asBigInt(theta?.staticCallGasLimit, "liveAcceptance.thetaBuy.staticCallGasLimit") !==
        asBigInt(theta?.gasLimit) ||
        typeof theta?.fallbackReason !== "string" ||
        theta.fallbackReason.length === 0)) ||
    (theta?.staticCallSucceeded !== true &&
      (theta?.staticCallGasLimit !== null || theta?.fallbackReason !== null))
  ) {
    fail("Sepolia V2 theta-bound buy acceptance evidence is invalid");
  }
  validateCoreInvariantSnapshot(theta?.coreInvariants, "liveAcceptance.thetaBuy.coreInvariants");
  for (const [evidence, manifest, label] of [
    [theta?.approval, transactions?.thetaBuy?.approval, "thetaBuy.approval"],
    [theta?.transaction, transactions?.thetaBuy?.transaction, "thetaBuy.transaction"]
  ]) {
    requireConfirmedTransaction(manifest, `transactions.liveAcceptance.${label}`);
    if (String(evidence?.txHash || "").toLowerCase() !== String(manifest?.txHash || "").toLowerCase()) {
      fail(`${label} evidence does not match its transaction manifest`);
    }
  }

  const pledge = acceptance?.pledgeNeutrality;
  const pledgedToken = asBigInt(pledge?.pledgeToken, "pledgeNeutrality.pledgeToken");
  const borrowed = asBigInt(pledge?.borrowed, "pledgeNeutrality.borrowed");
  const floorRelease = asBigInt(pledge?.floorRelease, "pledgeNeutrality.floorRelease");
  const debtBefore = asBigInt(pledge?.totalPledgeDebtBefore);
  const debtAfter = asBigInt(pledge?.totalPledgeDebtAfterPledge);
  const pledgedBefore = asBigInt(pledge?.supplyPledgedBefore);
  const pledgedAfter = asBigInt(pledge?.supplyPledgedAfterPledge);
  const unpledge = pledge?.fullUnpledge;
  const pledgeGas = pledge?.gas;
  if (
    !sameAddress(pledge?.project, deployment.contracts?.demoTradingRevenueProjectSXSR) ||
    !sameAddress(pledge?.user, deployment.accounts?.users?.[2]?.address) ||
    pledgedToken <= 0n ||
    borrowed !== floorRelease ||
    asBigInt(pledge?.userPay) !== asBigInt(pledge?.curveCost) - borrowed + asBigInt(pledge?.fee) ||
    debtAfter - debtBefore !== borrowed ||
    pledgedAfter - pledgedBefore !== pledgedToken ||
    asBigInt(pledge?.accountedPoolAfterPledge) - asBigInt(pledge?.accountedPoolBefore) !==
      asBigInt(pledge?.floorPoolDelta) + borrowed ||
    asBigInt(unpledge?.unlockCost) !== borrowed ||
    asBigInt(unpledge?.floorPoolAfter) + asBigInt(unpledge?.totalPledgeDebtAfter) !==
      asBigInt(pledge?.floorPoolAfterPledge) + debtAfter ||
    asBigInt(unpledge?.totalPledgeDebtAfter) !== debtBefore ||
    asBigInt(unpledge?.supplyPledgedAfter) !== pledgedBefore ||
    asBigInt(unpledge?.positionAfter?.amount) !== 0n ||
    asBigInt(unpledge?.positionAfter?.debt) !== 0n ||
    asBigInt(unpledge?.positionAfter?.costBasis) !== 0n ||
    asBigInt(pledge?.floorPoolBefore) > asBigInt(pledge?.reserveBefore) ||
    asBigInt(pledge?.floorPoolAfterPledge) > asBigInt(pledge?.reserveAfterPledge) ||
    asBigInt(unpledge?.floorPoolAfter) > asBigInt(unpledge?.reserveCashAfter) ||
    pledgeGas?.staticCallSucceeded !== true ||
    asBigInt(pledgeGas?.rawEstimate, "pledgeNeutrality.gas.rawEstimate") <= 0n ||
    asBigInt(pledgeGas?.staticCallGasLimit, "pledgeNeutrality.gas.staticCallGasLimit") !==
      asBigInt(pledgeGas?.gasLimit, "pledgeNeutrality.gas.gasLimit") ||
    asBigInt(pledgeGas?.gasUsed, "pledgeNeutrality.gas.gasUsed") <= 0n ||
    asBigInt(pledgeGas?.gasUsed) >= asBigInt(pledgeGas?.gasLimit) ||
    asBigInt(pledgeGas?.gasLimit) >= 16_777_216n ||
    typeof pledgeGas?.fallbackReason !== "string" ||
    pledgeGas.fallbackReason.length === 0
  ) {
    fail("Sepolia V2 pledge neutrality or full-unpledge evidence is invalid");
  }
  validateCoreInvariantSnapshot(
    pledge?.coreInvariants,
    "liveAcceptance.pledgeNeutrality.coreInvariants"
  );
  validateCoreInvariantSnapshot(
    unpledge?.coreInvariants,
    "liveAcceptance.pledgeNeutrality.fullUnpledge.coreInvariants"
  );
  for (const [evidence, manifest, label] of [
    [pledge?.approval, transactions?.pledgeNeutrality?.approval, "pledgeNeutrality.approval"],
    [pledge?.transaction, transactions?.pledgeNeutrality?.transaction, "pledgeNeutrality.transaction"],
    [unpledge?.approval, transactions?.pledgeNeutrality?.fullUnpledgeApproval, "pledgeNeutrality.fullUnpledgeApproval"],
    [unpledge?.transaction, transactions?.pledgeNeutrality?.fullUnpledge, "pledgeNeutrality.fullUnpledge"]
  ]) {
    requireConfirmedTransaction(manifest, `transactions.liveAcceptance.${label}`);
    if (String(evidence?.txHash || "").toLowerCase() !== String(manifest?.txHash || "").toLowerCase()) {
      fail(`${label} evidence does not match its transaction manifest`);
    }
  }
}

function normalizedAddress(value, label) {
  try {
    const address = getAddress(value);
    if (address === ZeroAddress) fail(`${label} must not be the zero address`);
    return address;
  } catch {
    fail(`${label} must be a valid non-zero address`);
  }
}

function sameAddress(left, right) {
  return getAddress(left) === getAddress(right);
}

function requireExactKeys(value, expectedKeys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(`${label} must be an object`);
  }
  const actual = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    fail(`${label} must contain exactly: ${expectedKeys.join(", ")}`);
  }
}

function validateCallerCodeEvidence(code, actorType, actorAddress, label) {
  if (!code || typeof code !== "object" || Array.isArray(code)) {
    fail(`${label} must be an object`);
  }
  if (code.walletType !== actorType) {
    fail(`${label}.walletType must equal ${actorType}`);
  }
  if (!sameAddress(normalizedAddress(code.address, `${label}.address`), actorAddress)) {
    fail(`${label}.address does not match the actor`);
  }
  if (!Number.isInteger(Number(code.codeBytes)) || Number(code.codeBytes) < 0) {
    fail(`${label}.codeBytes must be a non-negative integer`);
  }
  const codeBytes = Number(code.codeBytes);
  requireHash(code.codeHash, `${label}.codeHash`);
  requirePositive(code.blockNumber, `${label}.blockNumber`);
  requireHash(code.blockHash, `${label}.blockHash`);

  if (actorType === "eip7702") {
    if (codeBytes !== 23) {
      fail(`${label} EIP-7702 codeBytes must equal 23`);
    }
    if (String(code.delegationPrefix || "").toLowerCase() !== "0xef0100") {
      fail(`${label} EIP-7702 delegationPrefix must equal 0xef0100`);
    }
    const delegateTarget = normalizedAddress(
      code.delegateTarget,
      `${label}.delegateTarget`
    );
    const delegationCode = `0xef0100${delegateTarget.slice(2).toLowerCase()}`;
    if (String(code.codeHash).toLowerCase() !== ethers.keccak256(delegationCode)) {
      fail(`${label}.codeHash does not match its EIP-7702 delegation designator`);
    }
  } else {
    if (code.delegationPrefix !== null || code.delegateTarget !== null) {
      fail(`${label} non-EIP-7702 code must not declare delegation metadata`);
    }
    if (actorType === "eoa") {
      if (codeBytes !== 0) fail(`${label} EOA codeBytes must equal zero`);
      if (String(code.codeHash).toLowerCase() !== ethers.keccak256("0x")) {
        fail(`${label}.codeHash is not the empty EOA bytecode hash`);
      }
    } else if (codeBytes === 0) {
      fail(`${label} contract codeBytes must be positive`);
    }
  }

  return {
    blockNumber: asBigInt(code.blockNumber, `${label}.blockNumber`),
    blockHash: code.blockHash.toLowerCase(),
    codeHash: code.codeHash.toLowerCase()
  };
}

function validateCallerCompatibility(deployment) {
  const evidence = deployment?.verification?.callerCompatibility;
  const transactions = deployment?.transactions?.callerCompatibility;
  const buildSourceHash = deployment?.build?.sourceBundleHash;
  requireHash(buildSourceHash, "build.sourceBundleHash");
  requireHash(
    evidence?.sourceBundleHash,
    "verification.callerCompatibility.sourceBundleHash"
  );
  if (
    evidence.sourceBundleHash.toLowerCase() !== buildSourceHash.toLowerCase() ||
    Number(evidence.schemaVersion) !== 1 ||
    Number(evidence.chainId) !== SEPOLIA_CHAIN_ID ||
    evidence.completed !== true
  ) {
    fail("Caller-compatibility provenance, schema, chain, or completion is invalid");
  }
  if (
    Number.isNaN(Date.parse(evidence.startedAt || "")) ||
    Number.isNaN(Date.parse(evidence.completedAt || "")) ||
    Number.isNaN(Date.parse(evidence.lastVerifiedAt || ""))
  ) {
    fail("Caller-compatibility timestamps are invalid");
  }
  if (
    Number(evidence.businessTransactionCount) !==
      CALLER_COMPATIBILITY_TRANSACTION_COUNT ||
    Number(evidence.verifiedReceiptCount) !==
      CALLER_COMPATIBILITY_TRANSACTION_COUNT
  ) {
    fail("Caller compatibility must record exactly 18 verified business transactions");
  }
  const lastVerifiedBlockNumber = asBigInt(
    evidence.lastVerifiedBlockNumber,
    "verification.callerCompatibility.lastVerifiedBlockNumber"
  );
  if (lastVerifiedBlockNumber <= 0n) {
    fail("verification.callerCompatibility.lastVerifiedBlockNumber must be positive");
  }

  requireExactKeys(
    evidence.actors,
    CALLER_COMPATIBILITY_ACTORS,
    "verification.callerCompatibility.actors"
  );
  requireExactKeys(
    transactions?.actors,
    CALLER_COMPATIBILITY_ACTORS,
    "transactions.callerCompatibility.actors"
  );
  requireExactKeys(
    evidence.coverage,
    Object.keys(CALLER_COMPATIBILITY_ACTIONS),
    "verification.callerCompatibility.coverage"
  );
  for (const action of Object.keys(CALLER_COMPATIBILITY_ACTIONS)) {
    const coverage = evidence.coverage[action];
    if (
      !Array.isArray(coverage) ||
      coverage.length !== CALLER_COMPATIBILITY_ACTORS.length ||
      new Set(coverage).size !== CALLER_COMPATIBILITY_ACTORS.length ||
      CALLER_COMPATIBILITY_ACTORS.some((actorType) => !coverage.includes(actorType))
    ) {
      fail(`Caller-compatibility coverage for ${action} is incomplete`);
    }
  }

  const platform = normalizedAddress(
    deployment?.contracts?.seedXPlatform,
    "contracts.seedXPlatform"
  );
  const actorAddresses = new Set();
  const transactionHashes = new Set();
  let greatestBusinessBlock = 0n;

  for (const actorType of CALLER_COMPATIBILITY_ACTORS) {
    const actor = evidence.actors[actorType];
    const actorLabel = `verification.callerCompatibility.actors.${actorType}`;
    if (actor?.walletType !== actorType) {
      fail(`${actorLabel}.walletType must equal ${actorType}`);
    }
    const actorAddress = normalizedAddress(actor.address, `${actorLabel}.address`);
    if (actorAddresses.has(actorAddress)) {
      fail(`Caller-compatibility actor address is duplicated: ${actorAddress}`);
    }
    actorAddresses.add(actorAddress);

    let controller = null;
    if (actorType === "contract") {
      controller = normalizedAddress(actor.controller, `${actorLabel}.controller`);
    } else if (actor.controller !== null) {
      fail(`${actorLabel}.controller must be null for a direct caller`);
    }
    const subscriptionProject = normalizedAddress(
      actor.subscriptionProject,
      `${actorLabel}.subscriptionProject`
    );
    const tradingProject = normalizedAddress(
      actor.tradingProject,
      `${actorLabel}.tradingProject`
    );
    const initialCode = validateCallerCodeEvidence(
      actor.initialCode,
      actorType,
      actorAddress,
      `${actorLabel}.initialCode`
    );
    const latestCode = validateCallerCodeEvidence(
      actor.latestCode,
      actorType,
      actorAddress,
      `${actorLabel}.latestCode`
    );
    if (
      latestCode.codeHash !== initialCode.codeHash ||
      latestCode.blockNumber !== lastVerifiedBlockNumber
    ) {
      fail(`${actorLabel} code identity or final verification block is inconsistent`);
    }

    requireExactKeys(
      actor.actions,
      Object.keys(CALLER_COMPATIBILITY_ACTIONS),
      `${actorLabel}.actions`
    );
    for (const [action, expectedEvent] of Object.entries(
      CALLER_COMPATIBILITY_ACTIONS
    )) {
      const actionLabel = `${actorLabel}.actions.${action}`;
      const actionEvidence = actor.actions[action];
      const transactionLabel = `transactions.callerCompatibility.actors.${actorType}.${action}`;
      const transaction = transactions.actors[actorType]?.[action];
      if (!actionEvidence || typeof actionEvidence !== "object") {
        fail(`${actionLabel} is missing`);
      }
      if (actionEvidence.method !== action) {
        fail(`${actionLabel}.method must equal ${action}`);
      }
      const businessTarget = normalizedAddress(
        actionEvidence.businessTarget,
        `${actionLabel}.businessTarget`
      );
      const expectedBusinessTarget =
        action === "createProject"
          ? platform
          : action === "subscribeNode"
            ? subscriptionProject
            : tradingProject;
      if (!sameAddress(businessTarget, expectedBusinessTarget)) {
        fail(`${actionLabel}.businessTarget does not match the actor's recorded project`);
      }
      requireHash(actionEvidence.txHash, `${actionLabel}.txHash`);
      requireHash(actionEvidence.blockHash, `${actionLabel}.blockHash`);
      requirePositive(actionEvidence.blockNumber, `${actionLabel}.blockNumber`);
      requirePositive(actionEvidence.gasUsed, `${actionLabel}.gasUsed`);
      const transactionType = Number(actionEvidence.transactionType);
      if (!Number.isInteger(transactionType) || transactionType < 0) {
        fail(`${actionLabel}.transactionType must be a non-negative integer`);
      }
      const expectedOuterFrom = actorType === "contract" ? controller : actorAddress;
      const expectedOuterTo = actorType === "contract" ? actorAddress : businessTarget;
      const expectedCallMode =
        actorType === "contract" ? "ContractCaller.callTarget" : "direct";
      if (
        actionEvidence.callMode !== expectedCallMode ||
        !sameAddress(
          normalizedAddress(actionEvidence.outerFrom, `${actionLabel}.outerFrom`),
          expectedOuterFrom
        ) ||
        !sameAddress(
          normalizedAddress(actionEvidence.outerTo, `${actionLabel}.outerTo`),
          expectedOuterTo
        )
      ) {
        fail(`${actionLabel} does not match the required outer-call model`);
      }
      if (
        actionEvidence.event?.name !== expectedEvent.event ||
        actionEvidence.event?.actorField !== expectedEvent.actorField ||
        !sameAddress(
          normalizedAddress(actionEvidence.event?.emitter, `${actionLabel}.event.emitter`),
          businessTarget
        ) ||
        !sameAddress(
          normalizedAddress(actionEvidence.event?.actor, `${actionLabel}.event.actor`),
          actorAddress
        ) ||
        !actionEvidence.postState ||
        typeof actionEvidence.postState !== "object" ||
        Object.keys(actionEvidence.postState).length === 0
      ) {
        fail(`${actionLabel} event or post-state evidence is incomplete`);
      }

      const actionCode = validateCallerCodeEvidence(
        actionEvidence.actorCode,
        actorType,
        actorAddress,
        `${actionLabel}.actorCode`
      );
      const actionBlockNumber = asBigInt(
        actionEvidence.blockNumber,
        `${actionLabel}.blockNumber`
      );
      if (
        actionCode.codeHash !== initialCode.codeHash ||
        actionCode.blockNumber !== actionBlockNumber ||
        actionCode.blockHash !== actionEvidence.blockHash.toLowerCase()
      ) {
        fail(`${actionLabel}.actorCode is not anchored to the business transaction block`);
      }

      const manifestBlockNumber = requireConfirmedTransaction(
        transaction,
        transactionLabel
      );
      if (
        String(transaction.txHash).toLowerCase() !==
          actionEvidence.txHash.toLowerCase() ||
        manifestBlockNumber !== actionBlockNumber ||
        asBigInt(transaction.gasUsed, `${transactionLabel}.gasUsed`) !==
          asBigInt(actionEvidence.gasUsed, `${actionLabel}.gasUsed`) ||
        transaction.actorType !== actorType ||
        !sameAddress(
          normalizedAddress(transaction.actorAddress, `${transactionLabel}.actorAddress`),
          actorAddress
        ) ||
        !sameAddress(
          normalizedAddress(transaction.businessTarget, `${transactionLabel}.businessTarget`),
          businessTarget
        ) ||
        transaction.method !== action ||
        !sameAddress(
          normalizedAddress(transaction.outerFrom, `${transactionLabel}.outerFrom`),
          expectedOuterFrom
        ) ||
        !sameAddress(
          normalizedAddress(transaction.outerTo, `${transactionLabel}.outerTo`),
          expectedOuterTo
        ) ||
        Number(transaction.transactionType) !== transactionType
      ) {
        fail(`${actionLabel} evidence does not match its confirmed transaction manifest`);
      }
      const transactionHash = actionEvidence.txHash.toLowerCase();
      if (transactionHashes.has(transactionHash)) {
        fail(`Caller-compatibility business transaction is duplicated: ${transactionHash}`);
      }
      transactionHashes.add(transactionHash);
      if (actionBlockNumber > greatestBusinessBlock) {
        greatestBusinessBlock = actionBlockNumber;
      }
    }
  }

  if (
    transactionHashes.size !== CALLER_COMPATIBILITY_TRANSACTION_COUNT ||
    greatestBusinessBlock > lastVerifiedBlockNumber
  ) {
    fail("Caller compatibility does not contain 18 unique finalized business transactions");
  }
}

function containsSecretField(value) {
  if (Array.isArray(value)) return value.some(containsSecretField);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, child]) =>
      /^(privateKey|mnemonic|secret)$/i.test(key) || containsSecretField(child)
  );
}

function withoutSecrets(value) {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !/^(privateKey|mnemonic|secret)$/i.test(key))
      .map(([key, child]) => [key, withoutSecrets(child)])
  );
}

function publicAccounts(accounts) {
  return {
    owner: {
      label: accounts.owner.label,
      address: normalizedAddress(accounts.owner.address, "accounts.owner.address")
    },
    users: accounts.users.map((account, index) => ({
      label: account.label,
      address: normalizedAddress(
        account.address,
        `accounts.users[${index}].address`
      )
    }))
  };
}

function validateTestAccounts(accounts) {
  if (
    !accounts ||
    !accounts.owner ||
    !Array.isArray(accounts.users) ||
    accounts.users.length !== 4
  ) {
    fail("Sepolia test accounts must contain one owner and four users");
  }
  const all = [accounts.owner, ...accounts.users];
  const addresses = new Set();
  const privateKeys = new Set();
  for (const [index, account] of all.entries()) {
    const label = index === 0 ? "owner" : `users[${index - 1}]`;
    if (!account.label || typeof account.privateKey !== "string") {
      fail(`${label} is missing label or privateKey`);
    }
    const declared = normalizedAddress(account.address, `${label}.address`);
    let derived;
    try {
      derived = getAddress(new Wallet(account.privateKey).address);
    } catch {
      fail(`${label}.privateKey is invalid`);
    }
    if (declared !== derived) fail(`${label}.privateKey does not match its address`);
    const key = account.privateKey.toLowerCase();
    if (addresses.has(declared)) fail(`Duplicate Sepolia test address: ${declared}`);
    if (privateKeys.has(key)) fail(`Duplicate Sepolia test private key at ${label}`);
    addresses.add(declared);
    privateKeys.add(key);
  }
  return { accounts: all, public: publicAccounts(accounts) };
}

function validatePublicAccounts(deploymentAccounts, testAccounts) {
  if (!deploymentAccounts || containsSecretField(deploymentAccounts)) {
    fail("deployments/sepolia.json must contain public account metadata only");
  }
  const expected = publicAccounts(testAccounts);
  if (
    !deploymentAccounts.owner ||
    !Array.isArray(deploymentAccounts.users) ||
    deploymentAccounts.users.length !== expected.users.length
  ) {
    fail("Deployment account metadata is incomplete");
  }
  if (
    deploymentAccounts.owner.label !== expected.owner.label ||
    !sameAddress(deploymentAccounts.owner.address, expected.owner.address)
  ) {
    fail("Deployment owner metadata does not match sepolia-test-accounts.json");
  }
  for (const [index, account] of expected.users.entries()) {
    const actual = deploymentAccounts.users[index];
    if (
      actual.label !== account.label ||
      !sameAddress(actual.address, account.address)
    ) {
      fail(
        `Deployment user ${index} metadata does not match sepolia-test-accounts.json`
      );
    }
  }
}

function validateDeploymentRecord(deployment, options = {}) {
  const { sourceBundleHash, testAccounts, allowLocalFork = false } = options;
  if (!deployment || typeof deployment !== "object") {
    fail("Sepolia deployment record is not an object");
  }
  const invalidLiveSepolia =
    deployment.network?.chainId !== SEPOLIA_CHAIN_ID ||
    !/Ethereum Sepolia/i.test(deployment.network?.name || "") ||
    (deployment.network?.forkOfChainId !== null &&
      deployment.network?.forkOfChainId !== undefined);
  const localFork =
    allowLocalFork &&
    deployment.network?.chainId === 31337 &&
    deployment.network?.forkOfChainId === SEPOLIA_CHAIN_ID &&
    /Ethereum Sepolia fork/i.test(deployment.network?.name || "");
  if (invalidLiveSepolia && !localFork) {
    fail("Handoff requires a live Ethereum Sepolia deployment record");
  }
  requireHash(deployment.build?.sourceBundleHash, "build.sourceBundleHash");
  if (
    sourceBundleHash &&
    deployment.build.sourceBundleHash.toLowerCase() !== sourceBundleHash.toLowerCase()
  ) {
    fail("Current source bundle does not match deployments/sepolia.json");
  }
  const expectedProtocolVersion = protocolVersionFor(deployment.build.sourceBundleHash);
  if (
    deployment.protocolVersion !== expectedProtocolVersion ||
    asBigInt(deployment.deploymentStartBlock, "deploymentStartBlock") <= 0n ||
    Number.isNaN(Date.parse(deployment.deployedAt || "")) ||
    Number.isNaN(Date.parse(deployment.generatedAt || ""))
  ) {
    fail("Sepolia protocol version or deployment provenance is invalid");
  }
  if (
    deployment.status?.platformProjectTestnetReady !== true ||
    deployment.status?.officialUniswapV4OnTestnet !== true ||
    deployment.status?.liveAcceptanceVerified !== true ||
    deployment.status?.curveV2AcceptanceVerified !== true ||
    deployment.status?.economicPolicyVerified !== true ||
    deployment.status?.distributionPolicyVerified !== true ||
    deployment.status?.callerCompatibilityVerified !== true ||
    deployment.status?.graduationVerified !== true ||
    deployment.status?.graduationTestedAgainstOfficialUniswapV4 !== true
  ) {
    fail("Sepolia deployment is not fully integration and graduation verified");
  }
  if (deployment.graduationProgress?.completed !== true) {
    fail("Sepolia graduation checkpoint is not complete");
  }
  validateCallerCompatibility(deployment);
  if (containsSecretField(deployment)) {
    fail("deployments/sepolia.json must not contain private keys or mnemonics");
  }
  if (testAccounts) validatePublicAccounts(deployment.accounts, testAccounts);

  if (
    Number(deployment.params?.stableDecimals) !== 6 ||
    Number(deployment.params?.stableUnit) !== 1_000_000 ||
    asBigInt(deployment.params?.nodeRaiseTarget, "params.nodeRaiseTarget") !== 30_000_000_000n ||
    Number(deployment.params?.nodeCount) !== 150 ||
    asBigInt(deployment.params?.nodePrice, "params.nodePrice") !== 200_000_000n ||
    Number(deployment.params?.maxNodesPerAddress) !== 150 ||
    Number(deployment.params?.timeConfig?.nodeVestingCliffDuration) !== 120 ||
    Number(deployment.params?.timeConfig?.nodeVestingTotalDuration) !== 1200 ||
    Number(deployment.params?.graduationVenue) !== 1 ||
    Number(deployment.params?.poolFee) !== 3000 ||
    Number(deployment.params?.tickSpacing) !== 60
  ) {
    fail("Sepolia stable-token or Uniswap v4 parameters are unexpected");
  }
  const expectedProjectConfigs = {
    SXSN: [100, 300_000_000n, 100],
    SXSG: [150, 200_000_000n, 150],
    SXSR: [200, 150_000_000n, 200]
  };
  for (const [symbol, [nodeCount, nodePrice, maxNodesPerAddress]] of Object.entries(
    expectedProjectConfigs
  )) {
    const config = deployment.params?.projectConfigs?.[symbol];
    if (
      Number(config?.nodeCount) !== nodeCount ||
      asBigInt(config?.nodePrice, `params.projectConfigs.${symbol}.nodePrice`) !== nodePrice ||
      Number(config?.maxNodesPerAddress) !== maxNodesPerAddress ||
      BigInt(nodeCount) * nodePrice !== 30_000_000_000n
    ) {
      fail(`Sepolia ${symbol} node configuration is invalid`);
    }
  }
  validateProductionCurve(deployment);
  validateEconomicPolicy(deployment);
  validateV2Acceptance(deployment);
  const nodeSubscriber = normalizedAddress(
    deployment.params?.nodeSubscriber,
    "params.nodeSubscriber"
  );
  if (
    !Array.isArray(deployment.accounts?.users) ||
    deployment.accounts.users.length !== 4 ||
    !sameAddress(nodeSubscriber, deployment.accounts.users[0]?.address)
  ) {
    fail("Sepolia node subscriber must be deployment UserA");
  }
  if (
    !sameAddress(
      normalizedAddress(
        deployment.params?.revenueNodeSubscriber,
        "params.revenueNodeSubscriber"
      ),
      deployment.accounts.users[3]?.address
    )
  ) {
    fail("Sepolia SXSR node subscriber must be deployment UserD");
  }
  if (asBigInt(deployment.params?.hookFlags, "params.hookFlags") !== EXPECTED_HOOK_FLAGS) {
    fail("params.hookFlags is not the required Uniswap v4 hook mask");
  }

  const fixes = deployment.verification?.contractFixes;
  if (
    Number(fixes?.config?.maxNodesPerAddress) !== 150 ||
    Number(fixes?.config?.nodeVestingCliffDuration) !== 120 ||
    Number(fixes?.config?.nodeVestingTotalDuration) !== 1200
  ) {
    fail("Sepolia Project frozen vesting config evidence is invalid");
  }
  const unlimitedTrade = fixes?.unlimitedTrade;
  const limitPlan = unlimitedTrade?.plan;
  const executed = unlimitedTrade?.executed;
  const unlimitedTradeTransactions =
    deployment.transactions?.graduation?.contractFixes;
  const unlimitedTradeApproval = unlimitedTradeTransactions?.unlimitedTradeApproval;
  const unlimitedTradeTransaction = unlimitedTradeTransactions?.unlimitedTrade;
  const supplyBefore = asBigInt(
    limitPlan?.supplyBefore,
    "contractFixes.unlimitedTrade.plan.supplyBefore"
  );
  const requestedTokenBps = asBigInt(
    limitPlan?.requestedTokenBps,
    "contractFixes.unlimitedTrade.plan.requestedTokenBps"
  );
  const requestedTokenAmount = asBigInt(
    limitPlan?.requestedTokenAmount,
    "contractFixes.unlimitedTrade.plan.requestedTokenAmount"
  );
  const boughtToken = asBigInt(
    executed?.boughtToken,
    "contractFixes.unlimitedTrade.executed.boughtToken"
  );
  const pledgeToken = asBigInt(
    limitPlan?.pledgeToken,
    "contractFixes.unlimitedTrade.plan.pledgeToken"
  );
  const curveCost = asBigInt(
    limitPlan?.curveCost,
    "contractFixes.unlimitedTrade.plan.curveCost"
  );
  const fee = asBigInt(
    limitPlan?.fee,
    "contractFixes.unlimitedTrade.plan.fee"
  );
  const borrowed = asBigInt(
    limitPlan?.borrowed,
    "contractFixes.unlimitedTrade.plan.borrowed"
  );
  const userPay = asBigInt(
    limitPlan?.userPay,
    "contractFixes.unlimitedTrade.plan.userPay"
  );
  const supplyAfter = asBigInt(
    executed?.supplyAfter,
    "contractFixes.unlimitedTrade.executed.supplyAfter"
  );
  const executedBlockNumber = asBigInt(
    executed?.blockNumber,
    "contractFixes.unlimitedTrade.executed.blockNumber"
  );
  const approvalBlockNumber = asBigInt(
    unlimitedTradeApproval?.blockNumber,
    "transactions.graduation.contractFixes.unlimitedTradeApproval.blockNumber"
  );
  const tradeBlockNumber = asBigInt(
    unlimitedTradeTransaction?.blockNumber,
    "transactions.graduation.contractFixes.unlimitedTrade.blockNumber"
  );
  const rawGasEstimate = asBigInt(
    executed?.rawGasEstimate,
    "contractFixes.unlimitedTrade.executed.rawGasEstimate"
  );
  const unlimitedTradeGasLimit = asBigInt(
    executed?.gasLimit,
    "contractFixes.unlimitedTrade.executed.gasLimit"
  );
  const unlimitedTradeGasUsed = asBigInt(
    executed?.gasUsed,
    "contractFixes.unlimitedTrade.executed.gasUsed"
  );
  const transactionGasCap = asBigInt(
    executed?.transactionGasCap,
    "contractFixes.unlimitedTrade.executed.transactionGasCap"
  );
  requireHash(
    executed?.approvalTxHash,
    "contractFixes.unlimitedTrade.executed.approvalTxHash"
  );
  requireHash(executed?.txHash, "contractFixes.unlimitedTrade.executed.txHash");
  requireHash(
    unlimitedTradeApproval?.txHash,
    "transactions.graduation.contractFixes.unlimitedTradeApproval.txHash"
  );
  requireHash(
    unlimitedTradeTransaction?.txHash,
    "transactions.graduation.contractFixes.unlimitedTrade.txHash"
  );
  if (
    supplyBefore <= 0n ||
    requestedTokenBps !== 15_000n ||
    requestedTokenAmount !== supplyBefore * requestedTokenBps / 10_000n ||
    requestedTokenAmount <= supplyBefore ||
    boughtToken !== requestedTokenAmount ||
    boughtToken <= supplyBefore ||
    pledgeToken <= 0n ||
    curveCost <= 0n ||
    fee <= 0n ||
    borrowed < 0n ||
    borrowed > curveCost ||
    userPay !== curveCost - borrowed + fee ||
    asBigInt(executed?.pledgedToken, "contractFixes.unlimitedTrade.executed.pledgedToken") !==
      pledgeToken ||
    asBigInt(executed?.userPay, "contractFixes.unlimitedTrade.executed.userPay") !== userPay ||
    supplyAfter !== supplyBefore + boughtToken ||
    executedBlockNumber <= 0n ||
    approvalBlockNumber <= 0n ||
    tradeBlockNumber <= 0n ||
    approvalBlockNumber > tradeBlockNumber ||
    executedBlockNumber !== tradeBlockNumber ||
    rawGasEstimate <= 0n ||
    unlimitedTradeGasLimit !== 12_000_000n ||
    unlimitedTradeGasUsed <= 0n ||
    unlimitedTradeGasUsed >= unlimitedTradeGasLimit ||
    unlimitedTradeGasUsed >= transactionGasCap ||
    transactionGasCap !== 16_777_216n ||
    executed?.staticCallSucceeded !== true ||
    typeof executed?.fallbackReason !== "string" ||
    executed.fallbackReason.length === 0 ||
    (rawGasEstimate >= transactionGasCap &&
      !/estimate exceeded/i.test(executed.fallbackReason)) ||
    asBigInt(
      unlimitedTradeTransaction?.gasUsed,
      "transactions.graduation.contractFixes.unlimitedTrade.gasUsed"
    ) !== unlimitedTradeGasUsed ||
    executed.approvalTxHash.toLowerCase() !==
      unlimitedTradeApproval.txHash.toLowerCase() ||
    executed.txHash.toLowerCase() !== unlimitedTradeTransaction.txHash.toLowerCase()
  ) {
    fail("Sepolia uncapped-trade evidence is invalid");
  }
  validateCoreInvariantSnapshot(
    executed?.coreInvariants,
    "contractFixes.unlimitedTrade.executed.coreInvariants"
  );
  const profitTax = fixes?.profitTax;
  const taxResult = profitTax?.result;
  const taxSellGas = taxResult?.gas;
  requirePositive(taxResult?.gross, "contractFixes.profitTax.gross");
  requirePositive(taxResult?.tax, "contractFixes.profitTax.tax");
  requirePositive(taxResult?.nodePart, "contractFixes.profitTax.nodePart");
  requirePositive(taxResult?.nodeClaimed, "contractFixes.profitTax.nodeClaimed");
  if (
    asBigInt(taxResult.costBasisPortion) !== 0n ||
    asBigInt(taxResult.profit) !== asBigInt(taxResult.gross) ||
    asBigInt(taxResult.nodeClaimed) > asBigInt(taxResult.nodePart) ||
    asBigInt(taxResult.nodeClaimableAfter) !== 0n ||
    !sameAddress(taxResult.seller, deployment.accounts.users[2].address) ||
    taxSellGas?.staticCallSucceeded !== true ||
    asBigInt(taxSellGas?.rawEstimate, "contractFixes.profitTax.gas.rawEstimate") <= 0n ||
    asBigInt(taxSellGas?.staticCallGasLimit, "contractFixes.profitTax.gas.staticCallGasLimit") !==
      asBigInt(taxSellGas?.gasLimit, "contractFixes.profitTax.gas.gasLimit") ||
    asBigInt(taxSellGas?.gasUsed, "contractFixes.profitTax.gas.gasUsed") <= 0n ||
    asBigInt(taxSellGas?.gasUsed) >= asBigInt(taxSellGas?.gasLimit) ||
    asBigInt(taxSellGas?.gasLimit) >= 16_777_216n ||
    typeof taxSellGas?.fallbackReason !== "string" ||
    taxSellGas.fallbackReason.length === 0
  ) {
    fail("Sepolia zero-cost transfer profit-tax evidence is invalid");
  }
  const reconciliation = taxResult?.floorPoolReconciliation;
  if (
    reconciliation !== null &&
    (reconciliation?.event !== "FloorPoolReconciled" ||
      asBigInt(reconciliation?.excess, "contractFixes.profitTax.floorPoolReconciliation.excess") <= 0n ||
      asBigInt(taxResult?.coreInvariantsAfterSell?.floorPool) !==
        asBigInt(taxResult?.coreInvariantsAfterSell?.reserveCash))
  ) {
    fail("Sepolia FloorPoolReconciled evidence is invalid");
  }
  validateCoreInvariantSnapshot(
    taxResult?.coreInvariantsAfterSell,
    "contractFixes.profitTax.coreInvariantsAfterSell"
  );
  const vesting = fixes?.vesting;
  const beforeCliff = vesting?.beforeCliff;
  const beforePartial = vesting?.beforePartialClaim;
  const partialClaim = vesting?.partialClaim;
  if (
    !sameAddress(beforeCliff?.nodeSubscriber, nodeSubscriber) ||
    asBigInt(beforeCliff?.claimableUnlocked) !== 0n ||
    Number(beforeCliff?.cliffDuration) !== 120 ||
    Number(beforeCliff?.totalDuration) !== 1200 ||
    asBigInt(beforeCliff?.blockTimestamp) >=
      asBigInt(beforeCliff?.lockStart) + 120n ||
    asBigInt(partialClaim?.claimedAmount) <= 0n ||
    asBigInt(partialClaim?.claimedAfter) -
        asBigInt(beforePartial?.claimedBefore) !==
      asBigInt(partialClaim?.claimedAmount) ||
    asBigInt(beforePartial?.supplyNodeBefore) -
        asBigInt(partialClaim?.supplyNodeAfter) !==
      asBigInt(partialClaim?.claimedAmount) ||
    asBigInt(partialClaim?.claimedAfter) >=
      asBigInt(partialClaim?.totalLocked)
  ) {
    fail("Sepolia accelerated node-vesting evidence is invalid");
  }

  const liveAcceptance = deployment.verification?.liveAcceptance;
  const negativeProof = liveAcceptance?.nonTargetNodeRaiseProof;
  const invalidConfigSelector = ethers.id("InvalidConfig()").slice(0, 10);
  if (
    negativeProof?.callType !== "eth_call" ||
    negativeProof?.transactionSent !== false ||
    !sameAddress(negativeProof?.from, deployment.accounts.owner.address) ||
    !sameAddress(negativeProof?.to, deployment.contracts.seedXPlatform) ||
    asBigInt(negativeProof?.blockNumber, "liveAcceptance.nonTargetNodeRaiseProof.blockNumber") <= 0n ||
    !/^0x[0-9a-fA-F]{64}$/.test(negativeProof?.blockHash || "") ||
    ethers.keccak256(negativeProof?.calldata || "0x") !== negativeProof?.calldataHash ||
    String(negativeProof?.expectedSelector).toLowerCase() !== invalidConfigSelector.toLowerCase() ||
    String(negativeProof?.revertData || "").slice(0, 10).toLowerCase() !==
      invalidConfigSelector.toLowerCase() ||
    Number(negativeProof?.nodeCount) !== 100 ||
    asBigInt(negativeProof?.nodePrice, "negativeProof.nodePrice") !== 200_000_000n ||
    asBigInt(negativeProof?.attemptedRaise, "negativeProof.attemptedRaise") !== 20_000_000_000n ||
    asBigInt(negativeProof?.requiredRaise, "negativeProof.requiredRaise") !== 30_000_000_000n
  ) {
    fail("Sepolia non-30,000 node-raise eth_call proof is invalid");
  }

  const liveTransactions = deployment.transactions?.liveAcceptance;
  const acceptanceTransactionRecords = [
    [deployment.transactions?.createNodeSaleProject?.creation, "transactions.createNodeSaleProject.creation"],
    [deployment.transactions?.createGraduationProject?.creation, "transactions.createGraduationProject.creation"],
    [deployment.transactions?.createRevenueProject?.creation, "transactions.createRevenueProject.creation"],
    [deployment.transactions?.subscribeNodesInitial, "transactions.subscribeNodesInitial"],
    [deployment.transactions?.subscribeNodes, "transactions.subscribeNodes"],
    [deployment.transactions?.revenueNodeSale?.subscribeNodesInitial, "transactions.revenueNodeSale.subscribeNodesInitial"],
    [deployment.transactions?.revenueNodeSale?.subscribeNodes, "transactions.revenueNodeSale.subscribeNodes"],
    [deployment.transactions?.preGraduationTrade?.approveTrade, "transactions.preGraduationTrade.approveTrade"],
    [deployment.transactions?.preGraduationTrade?.buy, "transactions.preGraduationTrade.buy"],
    [liveTransactions?.approveRevenueTrade, "transactions.liveAcceptance.approveRevenueTrade"],
    [liveTransactions?.revenueTrade, "transactions.liveAcceptance.revenueTrade"],
    [liveTransactions?.platformRevenueBatch?.submit, "transactions.liveAcceptance.platformRevenueBatch.submit"],
    [liveTransactions?.platformRevenueBatch?.approve, "transactions.liveAcceptance.platformRevenueBatch.approve"]
  ];
  for (const [record, label] of acceptanceTransactionRecords) {
    requireConfirmedTransaction(record, label);
  }

  const sxsgTrade = liveAcceptance?.sxsgTrade;
  const sxsrTrade = liveAcceptance?.sxsrTrade;
  const expectedTrades = [
    [
      sxsgTrade,
      deployment.contracts.demoGraduationProjectSXSG,
      deployment.accounts.users[1].address,
      deployment.transactions.preGraduationTrade.buy
    ],
    [
      sxsrTrade,
      deployment.contracts.demoTradingRevenueProjectSXSR,
      deployment.accounts.users[2].address,
      liveTransactions?.revenueTrade
    ]
  ];
  for (const [trade, project, buyer, transaction] of expectedTrades) {
    if (
      !sameAddress(trade?.project, project) ||
      !sameAddress(trade?.buyer, buyer) ||
      asBigInt(trade?.cashIn, "liveAcceptance.trade.cashIn") !== 1_000_000_000n ||
      asBigInt(trade?.tokenOut, "liveAcceptance.trade.tokenOut") <= 0n ||
      asBigInt(trade?.fee, "liveAcceptance.trade.fee") <= 0n ||
      asBigInt(trade?.platformFeeIncrease, "liveAcceptance.trade.platformFeeIncrease") <= 0n ||
      asBigInt(trade?.supplyAfter) - asBigInt(trade?.supplyBefore) !== asBigInt(trade?.tokenOut) ||
      asBigInt(trade?.platformClaimableAfter) - asBigInt(trade?.platformClaimableBefore) !==
        asBigInt(trade?.platformFeeIncrease) ||
      asBigInt(trade?.gasEstimate, "liveAcceptance.trade.gasEstimate") <= 0n ||
      asBigInt(trade?.gasUsed, "liveAcceptance.trade.gasUsed") <= 0n ||
      asBigInt(trade?.gasUsed) >= asBigInt(trade?.gasLimit, "liveAcceptance.trade.gasLimit") ||
      asBigInt(trade?.gasLimit) >= asBigInt(trade?.blockGasLimit, "liveAcceptance.trade.blockGasLimit") ||
      asBigInt(trade?.gasLimit) >=
        asBigInt(trade?.transactionGasCap, "liveAcceptance.trade.transactionGasCap") ||
      asBigInt(trade?.transactionGasCap) > 16_777_216n ||
      String(trade?.transaction?.txHash || "").toLowerCase() !==
        String(transaction?.txHash || "").toLowerCase()
    ) {
      fail("Sepolia dynamic-gas 1,000 stable trade evidence is invalid");
    }
    validateCoreInvariantSnapshot(
      trade?.coreInvariants,
      `liveAcceptance.${trade === sxsgTrade ? "sxsgTrade" : "sxsrTrade"}.coreInvariants`
    );
  }

  const revenue = liveAcceptance?.platformRevenueBatch;
  const expectedClaimProjects = [
    getAddress(deployment.contracts.demoGraduationProjectSXSG),
    getAddress(deployment.contracts.demoTradingRevenueProjectSXSR)
  ];
  const feesBefore = (revenue?.feesBefore || []).map((value) => asBigInt(value));
  const taxesBefore = (revenue?.taxesBefore || []).map((value) => asBigInt(value));
  const feesAfter = (revenue?.feesAfter || []).map((value) => asBigInt(value));
  const taxesAfter = (revenue?.taxesAfter || []).map((value) => asBigInt(value));
  const platformFeeShare = (record, label) => {
    const amount = asBigInt(record?.fee, `${label}.fee`);
    const split = record?.feeSplit;
    const floor = amount * asBigInt(split?.floorBps, `${label}.feeSplit.floorBps`) / 10_000n;
    const node = amount * asBigInt(split?.nodeBps, `${label}.feeSplit.nodeBps`) / 10_000n;
    const issuer = amount * asBigInt(split?.issuerBps, `${label}.feeSplit.issuerBps`) / 10_000n;
    return amount - floor - node - issuer;
  };
  const expectedRevenueProjectFees =
    asBigInt(sxsrTrade?.platformClaimableAfter) +
    platformFeeShare(liveAcceptance?.thetaBuy, "liveAcceptance.thetaBuy") +
    platformFeeShare(liveAcceptance?.pledgeNeutrality, "liveAcceptance.pledgeNeutrality");
  if (
    !sameAddress(revenue?.proposer, deployment.accounts.owner.address) ||
    !sameAddress(revenue?.approver, deployment.accounts.users[0].address) ||
    !Array.isArray(revenue?.claims) ||
    revenue.claims.length !== 2 ||
    revenue.claims.some(
      (claim, index) =>
        !sameAddress(claim.project, expectedClaimProjects[index]) ||
        claim.claimFees !== true ||
        claim.claimTaxes !== false
    ) ||
    ethers.keccak256(revenue?.calldata || "0x") !== revenue?.calldataHash ||
    feesBefore.length !== 2 ||
    feesBefore.some((amount) => amount <= 0n) ||
    feesBefore[0] !== asBigInt(sxsgTrade?.platformClaimableAfter) ||
    feesBefore[1] !== expectedRevenueProjectFees ||
    taxesBefore.length !== 2 ||
    taxesBefore.some((amount) => amount !== 0n) ||
    feesAfter.length !== 2 ||
    feesAfter.some((amount) => amount !== 0n) ||
    taxesAfter.length !== 2 ||
    taxesAfter.some((amount) => amount !== 0n) ||
    !ethers.isAddress(deployment.roles?.initialRevenueRecipient || "") ||
    !ethers.isAddress(deployment.roles?.revenueRecipientAtAcceptance || "") ||
    !ethers.isAddress(revenue?.revenueRecipient || "") ||
    !sameAddress(revenue.revenueRecipient, deployment.roles.revenueRecipientAtAcceptance) ||
    asBigInt(revenue?.expectedStableDelta) !== feesBefore[0] + feesBefore[1] ||
    asBigInt(revenue?.actualStableDelta) !== asBigInt(revenue?.expectedStableDelta) ||
    asBigInt(revenue?.multisigStableAfter) !== asBigInt(revenue?.multisigStableBefore) ||
    asBigInt(revenue?.recipientStableAfter) - asBigInt(revenue?.recipientStableBefore) !==
      asBigInt(revenue?.expectedStableDelta) ||
    Number(revenue?.requestedClaims) !== 2 ||
    Number(revenue?.successfulClaims) !== 2 ||
    Number(revenue?.failedClaims) !== 0 ||
    asBigInt(revenue?.submitGasEstimate) <= 0n ||
    asBigInt(revenue?.submitGasLimit) <= asBigInt(revenue?.submitGasEstimate) ||
    asBigInt(revenue?.approveGasEstimate) <= 0n ||
    asBigInt(revenue?.approveGasLimit) <= asBigInt(revenue?.approveGasEstimate) ||
    String(revenue?.submit?.txHash || "").toLowerCase() !==
      String(liveTransactions?.platformRevenueBatch?.submit?.txHash || "").toLowerCase() ||
    String(revenue?.approve?.txHash || "").toLowerCase() !==
      String(liveTransactions?.platformRevenueBatch?.approve?.txHash || "").toLowerCase()
  ) {
    fail("Sepolia aggregated platform-revenue acceptance evidence is invalid");
  }

  if (Object.keys(deployment.contracts || {}).length !== REQUIRED_CONTRACTS.length) {
    fail("Sepolia deployment contract manifest does not match the exact V2 release set");
  }
  const seenContracts = new Set();
  for (const key of REQUIRED_CONTRACTS) {
    const address = normalizedAddress(deployment.contracts?.[key], `contracts.${key}`);
    if (seenContracts.has(address)) fail(`Duplicate deployed contract address: ${address}`);
    seenContracts.add(address);
  }
  for (const [key, expected] of Object.entries(OFFICIAL_UNISWAP_V4)) {
    const actual = normalizedAddress(
      deployment.officialUniswapV4?.[key],
      `officialUniswapV4.${key}`
    );
    if (!sameAddress(actual, expected)) {
      fail(`officialUniswapV4.${key} does not match the official Sepolia address`);
    }
  }

  for (const key of [
    "trustedGraduationAdapterCodeHash",
    "positionManagerCodeHash",
    "poolManagerCodeHash",
    "permit2CodeHash"
  ]) {
    requireHash(deployment.dependencyIntegrity?.[key], `dependencyIntegrity.${key}`);
  }

  const graduation = deployment.graduationVerification;
  if (!graduation || Number(graduation.projectState) !== 4) {
    fail("Graduation verification must record project state 4");
  }
  requireHash(graduation.poolId, "graduationVerification.poolId");
  if (
    graduation.hookFlagCheck !== true ||
    asBigInt(graduation.hookFlags, "graduationVerification.hookFlags") !==
      EXPECTED_HOOK_FLAGS ||
    !sameAddress(graduation.hook, deployment.contracts.seedXUniswapV4Hook)
  ) {
    fail("Graduation Hook evidence is invalid");
  }

  const poolKey = graduation.poolKey;
  const currency0 = normalizedAddress(
    poolKey?.currency0,
    "graduationVerification.poolKey.currency0"
  );
  const currency1 = normalizedAddress(
    poolKey?.currency1,
    "graduationVerification.poolKey.currency1"
  );
  const expectedCurrencies = new Set([
    getAddress(deployment.contracts.demoGraduationProjectSXSG),
    getAddress(deployment.contracts.usdGTest)
  ]);
  if (
    BigInt(currency0) >= BigInt(currency1) ||
    !expectedCurrencies.has(currency0) ||
    !expectedCurrencies.has(currency1) ||
    Number(poolKey.fee) !== Number(deployment.params.poolFee) ||
    Number(poolKey.tickSpacing) !== Number(deployment.params.tickSpacing) ||
    !sameAddress(poolKey.hooks, deployment.contracts.seedXUniswapV4Hook)
  ) {
    fail("Graduation pool key does not match the deployed SeedX/Uniswap configuration");
  }

  requirePositive(graduation.migratedCash, "graduationVerification.migratedCash");
  requirePositive(graduation.stableUsed, "graduationVerification.stableUsed");
  if (asBigInt(graduation.migratedCash) !== asBigInt(graduation.stableUsed)) {
    fail("Graduation migratedCash and stableUsed must match");
  }
  requireZero(
    graduation.stableDustAtMigration,
    "graduationVerification.stableDustAtMigration"
  );
  requirePositive(graduation.tokenId, "graduationVerification.tokenId");
  requirePositive(graduation.nftLiquidity, "graduationVerification.nftLiquidity");
  if (!sameAddress(graduation.nftOwner, deployment.contracts.uniswapV4GraduationAdapter)) {
    fail("Graduation LP NFT is not owned by the locked adapter");
  }
  for (const [key, value] of Object.entries(
    graduation.allowancesAfterGraduation || {}
  )) {
    requireZero(value, `graduationVerification.allowancesAfterGraduation.${key}`);
  }
  if (
    Object.keys(graduation.allowancesAfterGraduation || {}).length !== 3
  ) {
    fail("Graduation evidence must include all three zero-allowance checks");
  }

  for (const direction of ["tokenToStable", "stableToToken"]) {
    const swap = graduation.swaps?.[direction];
    requirePositive(
      swap?.actualInput,
      `graduationVerification.swaps.${direction}.actualInput`
    );
    requirePositive(
      swap?.actualOutput,
      `graduationVerification.swaps.${direction}.actualOutput`
    );
    for (const [key, value] of Object.entries(swap?.allowanceAfter || {})) {
      requireZero(
        value,
        `graduationVerification.swaps.${direction}.allowanceAfter.${key}`
      );
    }
    if (Object.keys(swap?.allowanceAfter || {}).length !== 2) {
      fail(`Graduation ${direction} swap is missing zero-allowance evidence`);
    }
  }

  const fees = graduation.lpFeeDistribution;
  requirePositive(fees?.burnedTokens, "graduationVerification.lpFeeDistribution.burnedTokens");
  requirePositive(
    fees?.distributedStable,
    "graduationVerification.lpFeeDistribution.distributedStable"
  );
  const distributed =
    asBigInt(fees.nodePart, "lpFeeDistribution.nodePart") +
    asBigInt(fees.creatorPart, "lpFeeDistribution.creatorPart") +
    asBigInt(fees.platformPart, "lpFeeDistribution.platformPart");
  if (distributed !== asBigInt(fees.distributedStable)) {
    fail("LP fee split does not sum to distributedStable");
  }
  if (
    asBigInt(fees.totalSupplyBefore) - asBigInt(fees.totalSupplyAfter) !==
    asBigInt(fees.burnedTokens)
  ) {
    fail("LP fee burn evidence does not match the total-supply delta");
  }
  if (
    asBigInt(fees.projectStableAfterDistribution) -
        asBigInt(fees.projectStableBefore) !==
    asBigInt(fees.distributedStable)
  ) {
    fail("LP fee stable distribution does not match the Project balance delta");
  }
  if (
    !sameAddress(fees.nodeSubscriber, nodeSubscriber) ||
    asBigInt(fees.issuerClaimableAfter) -
        asBigInt(fees.issuerClaimableBefore) !==
      asBigInt(fees.creatorPart) ||
    asBigInt(fees.nodeClaimableAfterDistribution) -
        asBigInt(fees.nodeClaimableBefore) !==
      asBigInt(fees.nodePart) ||
    asBigInt(fees.platformClaimableAfter) -
        asBigInt(fees.platformClaimableBefore) !==
      asBigInt(fees.platformPart)
  ) {
    fail("LP fee recipient deltas do not match creator, node and platform parts");
  }
  const nodeClaim = fees.nodeClaim;
  const nodeClaimTransaction = deployment.transactions?.graduation?.nodeClaimFees;
  requirePositive(nodeClaim?.claimedAmount, "lpFeeDistribution.nodeClaim.claimedAmount");
  requireZero(nodeClaim?.claimableAfter, "lpFeeDistribution.nodeClaim.claimableAfter");
  if (
    asBigInt(nodeClaim.claimedAmount) !==
      asBigInt(fees.nodeClaimableAfterDistribution) ||
    asBigInt(nodeClaim.stableAfter) - asBigInt(nodeClaim.stableBefore) !==
      asBigInt(nodeClaim.claimedAmount) ||
    asBigInt(fees.projectStableAfterDistribution) -
        asBigInt(fees.projectStableAfterNodeClaim) !==
      asBigInt(nodeClaim.claimedAmount) ||
    !/^0x[0-9a-fA-F]{64}$/.test(nodeClaim.txHash || "") ||
    nodeClaim.txHash.toLowerCase() !==
      String(nodeClaimTransaction?.txHash || "").toLowerCase() ||
    asBigInt(nodeClaim.blockNumber, "lpFeeDistribution.nodeClaim.blockNumber") <= 0n ||
    asBigInt(nodeClaim.blockNumber) !==
      asBigInt(
        nodeClaimTransaction?.blockNumber,
        "transactions.graduation.nodeClaimFees.blockNumber"
      )
  ) {
    fail("UserA node fee claim evidence is invalid");
  }

  const accounting = graduation.accountingAfterGraduation;
  for (const key of [
    "reserveCash",
    "floorPool",
    "supplyPledged",
    "totalPledgeDebt",
    "projectToAdapterAllowance",
    "adapterToPermit2Allowance",
    "permit2ToPositionManagerAllowance"
  ]) {
    requireZero(accounting?.[key], `graduationVerification.accountingAfterGraduation.${key}`);
  }
  if (
    asBigInt(graduation.expectedSqrtPriceX96) !==
      asBigInt(graduation.slot0AfterGraduation?.sqrtPriceX96) ||
    asBigInt(graduation.slot0AfterSwaps?.activeLiquidity) <= 0n
  ) {
    fail("Graduation pool price or active-liquidity evidence is invalid");
  }

  const protocolLock = graduation.protocolPositionLock;
  if (
    protocolLock?.selector !== "0x585bc29e" ||
    !/^0x[0-9a-fA-F]{8,}$/.test(protocolLock?.revertData || "") ||
    !/PositionManager\.modifyLiquidities/.test(protocolLock?.verifiedVia || "")
  ) {
    fail("Protocol LP position removal must be proven to revert through PositionManager");
  }

  const thirdPartyMint = graduation.thirdPartyLp?.mint;
  const thirdPartyRemoval = graduation.thirdPartyLp?.removal;
  requirePositive(thirdPartyMint?.tokenId, "graduationVerification.thirdPartyLp.mint.tokenId");
  requirePositive(
    thirdPartyMint?.liquidity,
    "graduationVerification.thirdPartyLp.mint.liquidity"
  );
  requirePositive(
    thirdPartyMint?.stableSpent,
    "graduationVerification.thirdPartyLp.mint.stableSpent"
  );
  for (const [key, value] of Object.entries(
    thirdPartyMint?.allowanceAfterMint || {}
  )) {
    requireZero(
      value,
      `graduationVerification.thirdPartyLp.mint.allowanceAfterMint.${key}`
    );
  }
  if (Object.keys(thirdPartyMint?.allowanceAfterMint || {}).length !== 2) {
    fail("Third-party LP mint is missing zero-allowance evidence");
  }
  if (
    String(thirdPartyRemoval?.tokenId) !== String(thirdPartyMint?.tokenId) ||
    asBigInt(thirdPartyRemoval?.liquidityRemoved) !==
      asBigInt(thirdPartyMint?.liquidity) ||
    asBigInt(thirdPartyRemoval?.liquidityAfter) !== 0n ||
    !sameAddress(thirdPartyRemoval?.ownerAfter, thirdPartyMint?.owner) ||
    asBigInt(thirdPartyRemoval?.stableReceived) <= 0n
  ) {
    fail("Third-party Uniswap v4 LP add/remove evidence is invalid");
  }
}

module.exports = {
  EXPECTED_HOOK_FLAGS,
  OFFICIAL_UNISWAP_V4,
  REQUIRED_CONTRACTS,
  SEPOLIA_CHAIN_ID,
  containsSecretField,
  sameAddress,
  validateCallerCompatibility,
  validateDeploymentRecord,
  validateEconomicPolicy,
  validatePublicAccounts,
  validateTestAccounts,
  withoutSecrets
};
