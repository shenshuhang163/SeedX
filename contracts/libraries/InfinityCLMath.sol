// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {PancakeInfinityTickMath} from "./PancakeInfinityTickMath.sol";

library InfinityCLMath {
    uint256 internal constant Q96 = 1 << 96;
    uint256 internal constant Q192 = 1 << 192;
    int24 internal constant MIN_TICK = -887272;
    int24 internal constant MAX_TICK = 887272;

    error InvalidTick();
    error InvalidPrice();

    function sqrtPriceX96(uint256 priceWad, bool projectIsCurrency0) internal pure returns (uint160 result) {
        if (priceWad == 0) revert InvalidPrice();
        uint256 ratioX192 = projectIsCurrency0
            ? Math.mulDiv(priceWad, Q192, 1e18)
            : Math.mulDiv(1e18, Q192, priceWad);
        uint256 sqrtRatio = Math.sqrt(ratioX192);
        if (sqrtRatio == 0 || sqrtRatio > type(uint160).max) revert InvalidPrice();
        result = uint160(sqrtRatio);
    }

    function sqrtRatioAtTick(int24 tick) internal pure returns (uint160 result) {
        return PancakeInfinityTickMath.getSqrtRatioAtTick(tick);
    }

    function minUsableTick(int24 tickSpacing) internal pure returns (int24) {
        return (MIN_TICK / tickSpacing) * tickSpacing;
    }

    function maxUsableTick(int24 tickSpacing) internal pure returns (int24) {
        return (MAX_TICK / tickSpacing) * tickSpacing;
    }

    function floorToSpacing(int24 tick, int24 tickSpacing) internal pure returns (int24) {
        int24 quotient = tick / tickSpacing;
        if (tick < 0 && tick % tickSpacing != 0) quotient--;
        return quotient * tickSpacing;
    }

    function ceilToSpacing(int24 tick, int24 tickSpacing) internal pure returns (int24) {
        int24 quotient = tick / tickSpacing;
        if (tick > 0 && tick % tickSpacing != 0) quotient++;
        return quotient * tickSpacing;
    }

    function liquidityForAmount0(uint160 sqrtA, uint160 sqrtB, uint256 amount0)
        internal
        pure
        returns (uint128)
    {
        uint256 intermediate = Math.mulDiv(sqrtA, sqrtB, Q96);
        return _toUint128(Math.mulDiv(amount0, intermediate, sqrtB - sqrtA));
    }

    function liquidityForAmount1(uint160 sqrtA, uint160 sqrtB, uint256 amount1)
        internal
        pure
        returns (uint128)
    {
        return _toUint128(Math.mulDiv(amount1, Q96, sqrtB - sqrtA));
    }

    function amount0ForLiquidityRoundingUp(uint160 sqrtA, uint160 sqrtB, uint128 liquidity)
        internal
        pure
        returns (uint256)
    {
        uint256 numerator = Math.mulDiv(
            uint256(liquidity) << 96, sqrtB - sqrtA, sqrtB, Math.Rounding.Ceil
        );
        return Math.ceilDiv(numerator, sqrtA);
    }

    function amount1ForLiquidityRoundingUp(uint160 sqrtA, uint160 sqrtB, uint128 liquidity)
        internal
        pure
        returns (uint256)
    {
        return Math.mulDiv(liquidity, sqrtB - sqrtA, Q96, Math.Rounding.Ceil);
    }

    function _toUint128(uint256 value) private pure returns (uint128) {
        if (value == 0 || value > type(uint128).max) revert InvalidPrice();
        return uint128(value);
    }
}
