// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

struct InfinityPoolKey {
    address currency0;
    address currency1;
    address hooks;
    address poolManager;
    uint24 fee;
    bytes32 parameters;
}

struct InfinityModifyLiquidityParams {
    int24 tickLower;
    int24 tickUpper;
    int256 liquidityDelta;
    bytes32 salt;
}

interface IPancakeInfinityCLPoolManager {
    function initialize(InfinityPoolKey calldata key, uint160 sqrtPriceX96) external returns (int24 tick);
}

interface IPancakeInfinityCLPositionManager {
    function clPoolManager() external view returns (address);
    function nextTokenId() external view returns (uint256);
    function ownerOf(uint256 tokenId) external view returns (address);
    function getPositionLiquidity(uint256 tokenId) external view returns (uint128 liquidity);
    function modifyLiquidities(bytes calldata payload, uint256 deadline) external payable;
}

interface IPancakePermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

interface ISeedXInfinityAdapterState {
    function minting() external view returns (bool);
}
