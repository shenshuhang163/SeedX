const WAD = 10n ** 18n;
const INTERNAL_PRECISION = 10n ** 36n;
// 512 table segments: one flat segment, 510 tanh shoulder segments, one linear-main segment.
const STANDARD_SHOULDER_INTERVALS = 510;
// Solves alpha / (2 * tanh(alpha / 2)) = 2, so the tanh center slope is 2x the
// shoulder's endpoint-to-endpoint average slope.
const STANDARD_ALPHA_WAD = 3_830_016_096_309_075_000n;
const STANDARD_BETA_WAD = WAD / 2n;
const STANDARD_CURVE_MODEL = "seedx-derived-endpoint-normalized-tanh-v2";
// Product parameter: the price span p(x3)/F_open. The B tier ships span 5.
const STANDARD_SPAN_NUM = 5n;
const STANDARD_SPAN_DEN = 1n;
// Shape ratio rho = m2/m1, carried over from the original AVM design (0.096 / 0.17).
// Theta is nearly insensitive to it: rho 0.40..0.70 moves theta by only 0.22pp.
const STANDARD_RHO_NUM = 96n;
const STANDARD_RHO_DEN = 170n;

// Integer square root at INTERNAL_PRECISION scale: sqrtFixed(a) ~= sqrt(a / P) * P.
function sqrtFixed(value) {
  if (value <= 0n) return 0n;
  const scaled = value * INTERNAL_PRECISION;
  let x = scaled;
  let next = (x + 1n) / 2n;
  while (next < x) {
    x = next;
    next = (x + scaled / x) / 2n;
  }
  return x;
}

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

// Derives every curve parameter from the design's chain instead of hardcoding them.
//
//   lambda = sqrt(1 / (1 - rho)),  x2 = lambda * x1
//   m1     = (span - 1) * pf / (rho * x3 - x1 * (1 - sqrt(1 - rho)))
//   m2     = rho * m1,  b1 = pf - m1 * x1,  b2 = b1 + m1 * (1 - rho) * x2
//
// In the continuous model, the treasury invariant
// `integral(P, 0, x3) == integral(p2, 0, x3)` is equivalent to `x1 == x2 / lambda`, so
// deriving x2 this way makes the analytical model exact. Deterministic point/price
// quantisation introduces only the separately tested bounded discretisation error. The previous version
// hardcoded `x2 = 2 * x1` and forced a zero-intercept main segment (b2 = 0); both broke the
// invariant (measured deviation +1.000%) and pushed theta down to 19.80% at span 10.
function deriveStandardCurveParams(tokenUnit, stableUnit) {
  const fOpen = stableUnit / 1_000n;
  const x1 = 30_000_000n * tokenUnit;
  const x3 = 300_000_000n * tokenUnit;

  const rho = STANDARD_RHO_NUM * INTERNAL_PRECISION / STANDARD_RHO_DEN;
  const oneMinusRho = INTERNAL_PRECISION - rho;
  const sqrtOneMinusRho = sqrtFixed(oneMinusRho);
  const lambda = INTERNAL_PRECISION * INTERNAL_PRECISION / sqrtOneMinusRho;

  const x2 = x1 * lambda / INTERNAL_PRECISION;
  const spanMinusOnePf = fOpen * (STANDARD_SPAN_NUM - STANDARD_SPAN_DEN) / STANDARD_SPAN_DEN;
  const denominator = rho * x3 / INTERNAL_PRECISION
    - x1 * (INTERNAL_PRECISION - sqrtOneMinusRho) / INTERNAL_PRECISION;
  const m1 = spanMinusOnePf * INTERNAL_PRECISION / denominator;
  const m2 = m1 * rho / INTERNAL_PRECISION;

  const b1 = fOpen - m1 * x1 / INTERNAL_PRECISION;
  const b2 = b1 + m1 * oneMinusRho / INTERNAL_PRECISION * x2 / INTERNAL_PRECISION;
  const priceAtX2 = m2 * x2 / INTERNAL_PRECISION + b2;
  // The span is a product anchor, not an approximate output of fixed-point slope arithmetic.
  // Pin it exactly so every supported stable-token precision has P(x3) == 5 * F_open.
  const priceAtX3 = fOpen * STANDARD_SPAN_NUM / STANDARD_SPAN_DEN;

  return {
    fOpen,
    pRef: priceAtX3,
    sRef: x3,
    alphaWad: STANDARD_ALPHA_WAD,
    betaWad: STANDARD_BETA_WAD,
    c0: (x1 + x2) / 2n,
    k: priceAtX2 - fOpen,
    x1,
    x2
  };
}

function standardProductionCurve(tokenUnit, stableUnit) {
  if (tokenUnit <= 0n || stableUnit < 1_000_000n || stableUnit % 1_000n !== 0n) {
    throw new Error("Invalid production curve units");
  }

  const params = deriveStandardCurveParams(tokenUnit, stableUnit);
  const supplies = [0n, params.x1];
  const prices = [params.fOpen, params.fOpen];
  const width = params.x2 - params.x1;
  const intervals = BigInt(STANDARD_SHOULDER_INTERVALS);
  for (let index = 1n; index <= intervals; index++) {
    const supply = index === intervals ? params.x2 : params.x1 + width * index / intervals;
    supplies.push(supply);
    prices.push(endpointNormalizedTanhPrice(supply, params));
  }
  supplies.push(params.sRef);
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
  STANDARD_SHOULDER_INTERVALS,
  STANDARD_SPAN_NUM,
  STANDARD_SPAN_DEN,
  deriveStandardCurveParams
};
