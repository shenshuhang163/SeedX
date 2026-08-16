const WAD = 10n ** 18n;
const INTERNAL_PRECISION = 10n ** 36n;
// 512 table segments: one flat segment, 510 tanh shoulder segments, one linear-main segment.
const STANDARD_SHOULDER_INTERVALS = 510;
// Solves alpha / (2 * tanh(alpha / 2)) = 2, so the shoulder center slope is 2x the main slope.
const STANDARD_ALPHA_WAD = 3_830_016_096_309_075_000n;
const STANDARD_BETA_WAD = WAD / 2n;
const STANDARD_CURVE_MODEL = "seedx-absolute-endpoint-normalized-tanh-v1";

function divideRoundNearest(numerator, denominator) {
  return (numerator + denominator / 2n) / denominator;
}

function expFixed(value) {
  if (value < 0n) {
    return INTERNAL_PRECISION * INTERNAL_PRECISION / expFixed(-value);
  }

  let sum = INTERNAL_PRECISION;
  let term = INTERNAL_PRECISION;
  for (let divisor = 1n; divisor <= 256n; divisor++) {
    term = term * value / (INTERNAL_PRECISION * divisor);
    if (term === 0n) break;
    sum += term;
  }
  return sum;
}

function tanhFixed(value) {
  if (value === 0n) return 0n;
  if (value < 0n) return -tanhFixed(-value);

  const expDouble = expFixed(value * 2n);
  return (expDouble - INTERNAL_PRECISION) * INTERNAL_PRECISION
    / (expDouble + INTERNAL_PRECISION);
}

// u=(S-x1)/(x2-x1); G(u) normalizes tanh(alpha*(u-beta)) to exact endpoints 0 and 1.
// The shoulder price is F_open + K*G(u), so it is continuous at both x1 and x2.
function endpointNormalizedTanhPrice(supply, params) {
  const { fOpen, k, x1, x2, alphaWad, betaWad } = params;
  if (supply <= x1) return fOpen;
  if (supply >= x2) return fOpen + k;

  const width = x2 - x1;
  const alpha = alphaWad * INTERNAL_PRECISION / WAD;
  const beta = betaWad * INTERNAL_PRECISION / WAD;
  const u = divideRoundNearest((supply - x1) * INTERNAL_PRECISION, width);
  const left = tanhFixed(-alpha * beta / INTERNAL_PRECISION);
  const right = tanhFixed(alpha * (INTERNAL_PRECISION - beta) / INTERNAL_PRECISION);
  const current = tanhFixed(alpha * (u - beta) / INTERNAL_PRECISION);
  const normalized = divideRoundNearest(
    (current - left) * INTERNAL_PRECISION,
    right - left
  );
  return fOpen + divideRoundNearest(k * normalized, INTERNAL_PRECISION);
}

function standardProductionCurve(tokenUnit, stableUnit) {
  if (tokenUnit <= 0n || stableUnit < 1_000n || stableUnit % 1_000n !== 0n) {
    throw new Error("Invalid production curve units");
  }

  // x1 is the largest Standard opening supply: 200 nodes * 150 stable / 0.001.
  // x2=2*x1 and K=F_open make the shoulder end at 2*F_open. S_ref=10*x1,
  // P_ref=10*F_open then define a zero-intercept, unbounded linear main segment.
  const fOpen = stableUnit / 1_000n;
  const x1 = 30_000_000n * tokenUnit;
  const x2 = 60_000_000n * tokenUnit;
  const sRef = 300_000_000n * tokenUnit;
  const params = {
    fOpen,
    pRef: fOpen * 10n,
    sRef,
    alphaWad: STANDARD_ALPHA_WAD,
    betaWad: STANDARD_BETA_WAD,
    c0: 45_000_000n * tokenUnit,
    k: fOpen,
    x1,
    x2
  };

  const supplies = [0n, x1];
  const prices = [fOpen, fOpen];
  const width = x2 - x1;
  const intervals = BigInt(STANDARD_SHOULDER_INTERVALS);
  for (let index = 1n; index <= intervals; index++) {
    const supply = index === intervals ? x2 : x1 + width * index / intervals;
    supplies.push(supply);
    prices.push(endpointNormalizedTanhPrice(supply, params));
  }
  supplies.push(sRef);
  prices.push(params.pRef);

  return { supplies, prices, params };
}

function standardProductionParamsHash(ethers, params) {
  return ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
    [
      "bytes32",
      "uint256",
      "uint256",
      "uint256",
      "uint256",
      "uint256",
      "uint256",
      "uint256",
      "uint256",
      "uint256"
    ],
    [
      ethers.id(STANDARD_CURVE_MODEL),
      params.fOpen,
      params.pRef,
      params.sRef,
      params.alphaWad,
      params.betaWad,
      params.c0,
      params.k,
      params.x1,
      params.x2
    ]
  ));
}

module.exports = {
  endpointNormalizedTanhPrice,
  standardProductionCurve,
  standardProductionParamsHash,
  STANDARD_CURVE_MODEL,
  STANDARD_ALPHA_WAD,
  STANDARD_BETA_WAD,
  STANDARD_SHOULDER_INTERVALS
};
