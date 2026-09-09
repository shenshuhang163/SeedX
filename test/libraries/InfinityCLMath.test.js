const { expect } = require("chai");
const { ethers } = require("hardhat");

const Q96 = 1n << 96n;
const Q192 = 1n << 192n;
const WAD = 10n ** 18n;

function ceilDiv(value, denominator) {
  return value === 0n ? 0n : (value - 1n) / denominator + 1n;
}

describe("InfinityCLMath", function () {
  async function deployHarness() {
    const Harness = await ethers.getContractFactory("InfinityCLMathHarness");
    return Harness.deploy();
  }

  it("derives sqrt prices with the correct orientation and integer bounds", async function () {
    const harness = await deployHarness();
    expect(await harness.sqrtPriceX96(WAD, true)).to.equal(Q96);
    expect(await harness.sqrtPriceX96(WAD, false)).to.equal(Q96);

    for (const price of [1n, 10n ** 12n, 10n ** 15n, WAD, 10n ** 21n, 10n ** 30n]) {
      for (const projectIsCurrency0 of [false, true]) {
        const actual = await harness.sqrtPriceX96(price, projectIsCurrency0);
        const ratioX192 = projectIsCurrency0
          ? price * Q192 / WAD
          : WAD * Q192 / price;
        expect(actual * actual).to.be.lte(ratioX192);
        expect((actual + 1n) * (actual + 1n)).to.be.gt(ratioX192);
      }
    }

    await expect(harness.sqrtPriceX96(0, true))
      .to.be.revertedWithCustomError(harness, "InvalidPrice");
  });

  it("matches official TickMath values and rejects out-of-range ticks", async function () {
    const harness = await deployHarness();
    const references = new Map([
      [-887272, 4295128739n],
      [-1, 79224201403219477170569942574n],
      [0, 79228162514264337593543950336n],
      [1, 79232123823359799118286999568n],
      [887272, 1461446703485210103287273052203988822378723970342n]
    ]);
    for (const [tick, expected] of references) {
      expect(await harness.sqrtRatioAtTick(tick)).to.equal(expected);
    }
    await expect(harness.sqrtRatioAtTick(-887273)).to.be.reverted;
    await expect(harness.sqrtRatioAtTick(887273)).to.be.reverted;
  });

  it("rounds positive and negative ticks to spacing exactly", async function () {
    const harness = await deployHarness();
    expect(await harness.minUsableTick(50)).to.equal(-887250);
    expect(await harness.maxUsableTick(50)).to.equal(887250);

    const cases = [
      { tick: -101, floor: -150, ceil: -100 },
      { tick: -100, floor: -100, ceil: -100 },
      { tick: -1, floor: -50, ceil: 0 },
      { tick: 0, floor: 0, ceil: 0 },
      { tick: 1, floor: 0, ceil: 50 },
      { tick: 100, floor: 100, ceil: 100 },
      { tick: 101, floor: 100, ceil: 150 }
    ];
    for (const sample of cases) {
      expect(await harness.floorToSpacing(sample.tick, 50)).to.equal(sample.floor);
      expect(await harness.ceilToSpacing(sample.tick, 50)).to.equal(sample.ceil);
    }
  });

  it("matches independent liquidity formulas and deterministic maximality samples", async function () {
    const harness = await deployHarness();
    const tickPairs = [[-887250, 0], [-50000, 50000], [0, 887250]];
    const amounts = [1n, 10n ** 6n, ethers.parseUnits("1", 18), ethers.parseUnits("1000000", 18)];

    for (const [lower, upper] of tickPairs) {
      const sqrtA = await harness.sqrtRatioAtTick(lower);
      const sqrtB = await harness.sqrtRatioAtTick(upper);
      const intermediate = sqrtA * sqrtB / Q96;
      for (const amount of amounts) {
        const expectedLiquidity0 = amount * intermediate / (sqrtB - sqrtA);
        if (expectedLiquidity0 > 0n && expectedLiquidity0 <= (1n << 128n) - 1n) {
          const liquidity0 = await harness.liquidityForAmount0(sqrtA, sqrtB, amount);
          expect(liquidity0).to.equal(expectedLiquidity0);
          const used0 = await harness.amount0ForLiquidityRoundingUp(sqrtA, sqrtB, liquidity0);
          expect(used0).to.be.lte(amount);
          if (liquidity0 < (1n << 128n) - 1n) {
            expect(await harness.amount0ForLiquidityRoundingUp(sqrtA, sqrtB, liquidity0 + 1n)).to.be.gt(amount);
          }
          const expectedUsed0 = ceilDiv(
            ceilDiv((liquidity0 << 96n) * (sqrtB - sqrtA), sqrtB),
            sqrtA
          );
          expect(used0).to.equal(expectedUsed0);
        }

        const expectedLiquidity1 = amount * Q96 / (sqrtB - sqrtA);
        if (expectedLiquidity1 > 0n && expectedLiquidity1 <= (1n << 128n) - 1n) {
          const liquidity1 = await harness.liquidityForAmount1(sqrtA, sqrtB, amount);
          expect(liquidity1).to.equal(expectedLiquidity1);
          const used1 = await harness.amount1ForLiquidityRoundingUp(sqrtA, sqrtB, liquidity1);
          expect(used1).to.equal(ceilDiv(liquidity1 * (sqrtB - sqrtA), Q96));
          expect(used1).to.be.lte(amount);
          if (liquidity1 < (1n << 128n) - 1n) {
            expect(await harness.amount1ForLiquidityRoundingUp(sqrtA, sqrtB, liquidity1 + 1n)).to.be.gt(amount);
          }
        }
      }
    }
  });

  it("documents the conservative amount0 result when adjacent liquidity costs are equal", async function () {
    const harness = await deployHarness();
    const sqrtA = await harness.sqrtRatioAtTick(60);
    const sqrtB = await harness.sqrtRatioAtTick(887220);
    const amount0 = 1_414_231_624_255_605_306_763_340n;
    const liquidity = await harness.liquidityForAmount0(sqrtA, sqrtB, amount0);

    expect(liquidity).to.equal(1_418_480_476_781_595_747_093_016n);
    expect(await harness.amount0ForLiquidityRoundingUp(sqrtA, sqrtB, liquidity)).to.equal(amount0);
    expect(await harness.amount0ForLiquidityRoundingUp(sqrtA, sqrtB, liquidity + 1n)).to.equal(amount0);
  });

  it("rejects zero or unrepresentable liquidity", async function () {
    const harness = await deployHarness();
    const sqrtA = await harness.sqrtRatioAtTick(-100);
    const sqrtB = await harness.sqrtRatioAtTick(100);

    await expect(harness.liquidityForAmount0(sqrtA, sqrtB, 0))
      .to.be.revertedWithCustomError(harness, "InvalidPrice");
    await expect(harness.liquidityForAmount1(sqrtA, sqrtB, 0))
      .to.be.revertedWithCustomError(harness, "InvalidPrice");
    await expect(harness.liquidityForAmount0(sqrtA, sqrtB, ethers.MaxUint256)).to.be.reverted;
    await expect(harness.liquidityForAmount1(sqrtA, sqrtB, ethers.MaxUint256)).to.be.reverted;
  });
});
