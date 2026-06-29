// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IGraduationAdapter {
    function graduate(
        address project,
        address token,
        address stableToken,
        uint256 stableAmount,
        uint256 tokenAmount,
        uint160 sqrtPriceX96,
        int24 tickLower,
        int24 tickUpper
    ) external returns (bytes32 poolId, address hookOrLock);

    function collectFees(bytes32 poolId) external returns (uint256 stableFees, uint256 tokenFees);
}
