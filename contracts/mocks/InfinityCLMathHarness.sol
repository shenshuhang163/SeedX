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
}
