// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

struct UniswapV4PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

struct UniswapV4ModifyLiquidityParams {
    int24 tickLower;
    int24 tickUpper;
    int256 liquidityDelta;
    bytes32 salt;
}

interface IUniswapV4PoolManager {
    function initialize(UniswapV4PoolKey calldata key, uint160 sqrtPriceX96) external returns (int24 tick);
}

interface IUniswapV4PositionManager {
    function poolManager() external view returns (address);
    function nextTokenId() external view returns (uint256);
    function ownerOf(uint256 tokenId) external view returns (address);
    function getPositionLiquidity(uint256 tokenId) external view returns (uint128 liquidity);
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
}

interface IUniswapPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

interface ISeedXUniswapV4AdapterState {
    function collecting() external view returns (bool);
    function isLockedPosition(bytes32 poolId, bytes32 salt) external view returns (bool);
}
