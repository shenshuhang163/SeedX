const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  standardProductionCurve,
  standardProductionParamsHash,
  STANDARD_ALPHA_WAD,
  STANDARD_BETA_WAD
} = require("../../scripts/lib/curve");

const TOKEN_UNIT = 10n ** 18n;

describe("Standard production curve generator", function () {
  for (const [stableDecimals, expectedParamsHash, expectedPointsHash] of [
    [6, "0xbd23b22ade5f31641d915eb93fc53a8aa8b6f0e8b8d129bcd2c126f27b7b0fa5", "0x93ac31994dc4f06bfb771adad1c31638b80e6148666b0e144b2ce754ffd1258b"],
    [18, "0x5021fba49d40f2ba28d56649865192321f2c88391711496c9830ad7c60c8cda4", "0xeb19d0185869890f218fa8575ff9c049da9cc33ae8d2233ce01f612525b67ecf"]
  ]) {
    it(`reproduces the canonical ${stableDecimals}-decimal curve commitment`, function () {
      const stableUnit = 10n ** BigInt(stableDecimals);
      const curve = standardProductionCurve(TOKEN_UNIT, stableUnit);

      expect(curve.supplies).to.have.length(513);
      expect(curve.prices).to.have.length(513);
      expect(curve.params.alphaWad).to.equal(STANDARD_ALPHA_WAD);
      expect(curve.params.betaWad).to.equal(STANDARD_BETA_WAD);
      expect(curve.params.c0).to.equal(45_000_000n * TOKEN_UNIT);
      expect(curve.supplies[0]).to.equal(0n);
      expect(curve.prices[0]).to.equal(stableUnit / 1_000n);
      expect(curve.supplies[1]).to.equal(30_000_000n * TOKEN_UNIT);
      expect(curve.prices[1]).to.equal(stableUnit / 1_000n);
      expect(curve.supplies[256]).to.equal(curve.params.c0);
      expect(curve.prices[256]).to.equal(15n * stableUnit / 10_000n);
      expect(curve.supplies[511]).to.equal(60_000_000n * TOKEN_UNIT);
      expect(curve.prices[511]).to.equal(2n * stableUnit / 1_000n);
      expect(curve.supplies[512]).to.equal(300_000_000n * TOKEN_UNIT);
      expect(curve.prices[512]).to.equal(stableUnit / 100n);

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
