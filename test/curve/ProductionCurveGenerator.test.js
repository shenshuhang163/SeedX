const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  standardProductionCurve,
  standardProductionParamsHash,
  STANDARD_ALPHA_WAD,
  STANDARD_BETA_WAD,
  STANDARD_SPAN_NUM,
  STANDARD_SPAN_DEN
} = require("../../scripts/lib/curve");

const TOKEN_UNIT = 10n ** 18n;
const RHO = 96 / 170;                       // m2 / m1, carried over from the AVM design
const LAMBDA = Math.sqrt(1 / (1 - RHO));    // treasury invariant: x1 == x2 / lambda

// Exact BigInt trapezoid area of the point table, and of the main segment extended back to
// the origin. Values here exceed float64's safe integer range, so everything stays in BigInt
// and only the final ratio is converted.
function treasuryInvariantDeviation(curve) {
  const supplies = curve.supplies;
  const prices = curve.prices;
  const last = supplies.length - 1;

  let doubleArea = 0n;
  for (let index = 1; index <= last; index++) {
    doubleArea += (prices[index] + prices[index - 1]) * (supplies[index] - supplies[index - 1]);
  }

  // main segment: p2(x) = m2*x + b2 through the last two points
  const width = supplies[last] - supplies[last - 1];
  const b2ScaledByWidth = prices[last] * width - (prices[last] - prices[last - 1]) * supplies[last];
  // 2 * width * integral(p2, 0, x3) == x3 * (p3*width + b2*width)
  const doubleMainByWidth = supplies[last] * (prices[last] * width + b2ScaledByWidth);

  const scale = 10n ** 12n;
  const deviation = (doubleArea * width - doubleMainByWidth) * scale / doubleMainByWidth;
  return { deviation: Number(deviation) / Number(scale), doubleArea, b2ScaledByWidth, width };
}

describe("Standard production curve generator", function () {
  it("rejects stable-token precision below six decimals", function () {
    expect(() => standardProductionCurve(TOKEN_UNIT, 10n ** 5n))
      .to.throw("Invalid production curve units");
  });

  it("preserves the exact 5x reference anchor for every supported stable precision", function () {
    for (let stableDecimals = 6; stableDecimals <= 18; stableDecimals++) {
      const stableUnit = 10n ** BigInt(stableDecimals);
      const curve = standardProductionCurve(TOKEN_UNIT, stableUnit);
      expect(curve.params.pRef, `${stableDecimals} decimals params anchor`)
        .to.equal(curve.params.fOpen * STANDARD_SPAN_NUM / STANDARD_SPAN_DEN);
      expect(curve.prices.at(-1), `${stableDecimals} decimals final point`)
        .to.equal(curve.params.pRef);
      let effectiveArea = 0n;
      for (let index = 1; index < curve.prices.length; index++) {
        expect(curve.prices[index], `${stableDecimals} decimals point ${index}`)
          .to.be.gte(curve.prices[index - 1]);
        effectiveArea += (curve.prices[index - 1] + curve.prices[index])
          * (curve.supplies[index] - curve.supplies[index - 1]) / (2n * TOKEN_UNIT);
      }
      const floorArea = curve.params.fOpen * curve.params.sRef / TOKEN_UNIT;
      let thetaBps = floorArea * 10_000n / effectiveArea;
      const remainder = floorArea * 10_000n % effectiveArea;
      if (remainder >= effectiveArea / 2n + effectiveArea % 2n) thetaBps++;
      expect(thetaBps, `${stableDecimals} decimals theta`).to.equal(3_482n);
    }
  });

  for (const [stableDecimals, expectedParamsHash, expectedPointsHash] of [
    [6, "0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a", "0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62"],
    [18, "0xe2d7bd4cdaa23e7c9db7f537b39a6bd295a7d391409bfd702a32e3307d4aaf83", "0xcbab29abc0be8a21d31929215e1a03c32ef3b1cef373c08835a939c826c430d7"]
  ]) {
    it(`derives the ${stableDecimals}-decimal production curve from the design chain`, function () {
      const stableUnit = 10n ** BigInt(stableDecimals);
      const curve = standardProductionCurve(TOKEN_UNIT, stableUnit);
      const fOpen = stableUnit / 1_000n;
      const x1 = 30_000_000n * TOKEN_UNIT;
      const x3 = 300_000_000n * TOKEN_UNIT;

      expect(curve.supplies).to.have.length(513);
      expect(curve.prices).to.have.length(513);
      expect(curve.params.alphaWad).to.equal(STANDARD_ALPHA_WAD);
      expect(curve.params.betaWad).to.equal(STANDARD_BETA_WAD);

      // Flat segment: opening supply is the node raise at the opening price.
      expect(curve.supplies[0]).to.equal(0n);
      expect(curve.prices[0]).to.equal(fOpen);
      expect(curve.supplies[1]).to.equal(x1);
      expect(curve.prices[1]).to.equal(fOpen);

      // x2 is derived, not chosen: the treasury invariant forces x2 == lambda * x1.
      expect(curve.supplies[511]).to.equal(curve.params.x2);
      const lambdaActual = Number(curve.params.x2) / Number(x1);
      expect(lambdaActual).to.be.closeTo(LAMBDA, 1e-9);
      expect(curve.params.c0).to.equal((x1 + curve.params.x2) / 2n);
      expect(curve.supplies[256]).to.equal(curve.params.c0);

      // Shoulder meets the main segment exactly at x2.
      expect(curve.prices[511]).to.equal(fOpen + curve.params.k);

      // Main segment ends at the product's chosen price span.
      expect(curve.supplies[512]).to.equal(x3);
      expect(curve.prices[512]).to.equal(fOpen * STANDARD_SPAN_NUM / STANDARD_SPAN_DEN);
      expect(curve.params.pRef).to.equal(curve.prices[512]);

      // The main segment must not pass through the origin; b2 == 0 was the old defect
      // that broke the treasury invariant and pushed theta down to 19.80%.
      const { deviation, doubleArea, b2ScaledByWidth } = treasuryInvariantDeviation(curve);
      expect(b2ScaledByWidth).to.be.greaterThan(0n);

      // Treasury invariant: the analytical areas are equal. The deterministic discrete
      // table has only bounded quantisation error (about 1.5e-5 relative at 6 decimals and
      // about 2.72e-14 at 18 decimals).
      expect(Math.abs(deviation)).to.be.lessThan(1e-4);

      // Theta, the floor allocation ratio the contract derives from this table.
      const thetaBps = curve.prices[0] * x3 * 2n * 10_000n / doubleArea;
      expect(Number(thetaBps)).to.be.closeTo(3482, 2);

      for (let index = 1; index < curve.supplies.length; index++) {
        expect(curve.supplies[index]).to.be.gt(curve.supplies[index - 1]);
        expect(curve.prices[index]).to.be.gte(curve.prices[index - 1]);
      }

      expect(standardProductionParamsHash(ethers, curve.params)).to.equal(expectedParamsHash);
      expect(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
        ["uint256[]", "uint256[]"],
        [curve.supplies, curve.prices]
      ))).to.equal(expectedPointsHash);
    });
  }

});
