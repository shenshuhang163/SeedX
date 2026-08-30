const {
  standardProductionCurve,
  standardProductionParamsHash,
  STANDARD_CURVE_MODEL,
  STANDARD_SHOULDER_INTERVALS
} = require("./curve");

const RELEASE_DATE = "20260830";
const PROTOCOL_PREFIX = `seedx_sepolia_${RELEASE_DATE}_`;
const PROGRESS_VERSION = 10;
const SCALE_TIER_NAME = "sepolia-uniswap-v4-production-v2";
const CURVE_MODEL = "seedx-derived-endpoint-normalized-tanh-v2";
const TOKEN_UNIT = 10n ** 18n;
const STABLE_UNIT = 10n ** 6n;
const CURVE_POINT_COUNT = 513;
const FLOOR_ALLOCATION_BPS = 3_482;
const RATCHET_THRESHOLD_BPS = 200;
const RATCHET_LOCAL_TEST_EVIDENCE = Object.freeze({
  mode: "local-contract-tests",
  testFile: "test/project/SeedXProject.ratchetSolvency.test.js",
  command: "npx hardhat test test/project/SeedXProject.ratchetSolvency.test.js",
  covers: Object.freeze([
    "FloorRatchet success",
    "FloorRatchetSkipped unaffordable candidate",
    "retry after reserve coverage",
    "FloorPoolReconciled guarded by I2/I3 with strict I4"
  ])
});
const ECONOMIC_POLICY = Object.freeze({
  buyFeeRate: 30_000,
  sellFeeRate: 50_000,
  profitTaxRate: 200_000,
  floorBps: 6_000,
  platformBps: 1_000,
  flexibleBps: 3_000,
  defaultNodeBps: 2_000,
  defaultIssuerBps: 1_000
});
const DISTRIBUTION_POLICY = Object.freeze({
  floorBps: 6_000,
  nodeBps: 2_000,
  issuerBps: 1_000,
  platformBps: 1_000
});
const DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE = Object.freeze({
  mode: "local-contract-tests",
  testFile: "test/project/SeedXProject.governance.boundaries.test.js",
  command: "npx hardhat test test/project/SeedXProject.governance.boundaries.test.js",
  covers: Object.freeze([
    "fee distribution governance paramIds 4/5/6",
    "tax distribution governance paramIds 7/8/9",
    "derived node share preserves 10000 bps",
    "target and derived-node 20% adjustment bounds",
    "execution-time revalidation after timelock"
  ])
});

function protocolVersionFor(sourceBundleHash) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(sourceBundleHash || "")) {
    throw new Error("sourceBundleHash must be bytes32");
  }
  return `${PROTOCOL_PREFIX}${sourceBundleHash.slice(2, 10).toLowerCase()}`;
}

function canonicalCurve(ethers) {
  if (STANDARD_CURVE_MODEL !== CURVE_MODEL) {
    throw new Error(
      `Sepolia V2 requires curve model ${CURVE_MODEL}; got ${STANDARD_CURVE_MODEL}`
    );
  }
  const curve = standardProductionCurve(TOKEN_UNIT, STABLE_UNIT);
  if (
    curve.supplies.length !== CURVE_POINT_COUNT ||
    curve.prices.length !== CURVE_POINT_COUNT ||
    STANDARD_SHOULDER_INTERVALS !== CURVE_POINT_COUNT - 3 ||
    curve.supplies[0] !== 0n ||
    curve.supplies[1] !== curve.params.x1 ||
    curve.supplies[CURVE_POINT_COUNT - 2] !== curve.params.x2 ||
    curve.supplies[CURVE_POINT_COUNT - 1] !== curve.params.sRef ||
    curve.prices[0] !== curve.params.fOpen ||
    curve.prices[1] !== curve.params.fOpen ||
    curve.prices[CURVE_POINT_COUNT - 1] !== curve.params.pRef
  ) {
    throw new Error("Canonical Sepolia V2 curve anchors or exact point count are invalid");
  }

  const paramsHash = standardProductionParamsHash(ethers, curve.params);
  const pointsHash = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256[]", "uint256[]"],
      [curve.supplies, curve.prices]
    )
  );
  return {
    ...curve,
    paramsHash,
    pointsHash,
    anchors: Object.freeze({
      x1: curve.params.x1,
      priceAtX1: curve.params.fOpen,
      x2: curve.params.x2,
      priceAtX2: curve.prices[CURVE_POINT_COUNT - 2],
      sRef: curve.params.sRef,
      priceAtSRef: curve.params.pRef
    })
  };
}

function validateFlexibleSplit(nodeBps, issuerBps, label = "split") {
  const node = Number(nodeBps);
  const issuer = Number(issuerBps);
  if (
    !Number.isInteger(node) ||
    !Number.isInteger(issuer) ||
    node < 0 ||
    issuer < 0 ||
    node + issuer !== ECONOMIC_POLICY.flexibleBps
  ) {
    throw new Error(`${label} node + issuer must equal ${ECONOMIC_POLICY.flexibleBps} bps`);
  }
  return { nodeBps: node, issuerBps: issuer };
}

function validateDistributionPolicy(policy, label = "distribution policy") {
  const values = ["floorBps", "nodeBps", "issuerBps", "platformBps"].map((key) =>
    Number(policy?.[key])
  );
  if (
    values.some((value) => !Number.isInteger(value) || value < 0 || value > 10_000) ||
    values[0] + values[3] !== 10_000 - ECONOMIC_POLICY.flexibleBps ||
    values[1] + values[2] !== ECONOMIC_POLICY.flexibleBps
  ) {
    throw new Error(
      `${label} must satisfy floor + platform = 7000 bps and node + issuer = 3000 bps`
    );
  }
  const nonFloorBps = values[1] + values[2] + values[3];
  const lpNodeBps = nonFloorBps === 0
    ? 10_000
    : Math.floor(values[1] * 10_000 / nonFloorBps);
  if (
    nonFloorBps === 0 ||
    10_000 - lpNodeBps < 1_000
  ) {
    throw new Error(
      `${label} must derive an LP creator+platform share of at least 1000 bps`
    );
  }
  return {
    floorBps: values[0],
    nodeBps: values[1],
    issuerBps: values[2],
    platformBps: values[3]
  };
}

module.exports = {
  CURVE_MODEL,
  CURVE_POINT_COUNT,
  DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE,
  DISTRIBUTION_POLICY,
  ECONOMIC_POLICY,
  FLOOR_ALLOCATION_BPS,
  PROGRESS_VERSION,
  PROTOCOL_PREFIX,
  RATCHET_LOCAL_TEST_EVIDENCE,
  RATCHET_THRESHOLD_BPS,
  RELEASE_DATE,
  SCALE_TIER_NAME,
  STABLE_UNIT,
  TOKEN_UNIT,
  canonicalCurve,
  protocolVersionFor,
  validateDistributionPolicy,
  validateFlexibleSplit
};
