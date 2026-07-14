// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {InfinityCLMath} from "../libraries/InfinityCLMath.sol";

contract InfinityCLMathHarness {
    function sqrtRatioAtTick(int24 tick) external pure returns (uint160) {
        return InfinityCLMath.sqrtRatioAtTick(tick);
    }

    function sqrtPriceX96(uint256 priceWad, bool projectIsCurrency0) external pure returns (uint160) {
        return InfinityCLMath.sqrtPriceX96(priceWad, projectIsCurrency0);
    }

    function minUsableTick(int24 tickSpacing) external pure returns (int24) {
        return InfinityCLMath.minUsableTick(tickSpacing);
    }

    function maxUsableTick(int24 tickSpacing) external pure returns (int24) {
        return InfinityCLMath.maxUsableTick(tickSpacing);
    }

    function floorToSpacing(int24 tick, int24 tickSpacing) external pure returns (int24) {
        return InfinityCLMath.floorToSpacing(tick, tickSpacing);
    }

    function ceilToSpacing(int24 tick, int24 tickSpacing) external pure returns (int24) {
        return InfinityCLMath.ceilToSpacing(tick, tickSpacing);
    }

    function liquidityForAmount0(uint160 sqrtA, uint160 sqrtB, uint256 amount0) external pure returns (uint128) {
        return InfinityCLMath.liquidityForAmount0(sqrtA, sqrtB, amount0);
    }

    function liquidityForAmount1(uint160 sqrtA, uint160 sqrtB, uint256 amount1) external pure returns (uint128) {
        return InfinityCLMath.liquidityForAmount1(sqrtA, sqrtB, amount1);
    }

    function amount0ForLiquidityRoundingUp(uint160 sqrtA, uint160 sqrtB, uint128 liquidity)
        external
        pure
        returns (uint256)
    {
        return InfinityCLMath.amount0ForLiquidityRoundingUp(sqrtA, sqrtB, liquidity);
    }

    function amount1ForLiquidityRoundingUp(uint160 sqrtA, uint160 sqrtB, uint128 liquidity)
        external
        pure
        returns (uint256)
    {
        return InfinityCLMath.amount1ForLiquidityRoundingUp(sqrtA, sqrtB, liquidity);
    }
}
