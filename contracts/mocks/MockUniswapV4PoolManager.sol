// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {UniswapV4PoolKey, UniswapV4ModifyLiquidityParams} from "../interfaces/IUniswapV4.sol";

interface IMockUniswapV4Hook {
    function beforeInitialize(address sender, UniswapV4PoolKey calldata key, uint160 sqrtPriceX96)
        external
        returns (bytes4);

    function beforeRemoveLiquidity(
        address sender,
        UniswapV4PoolKey calldata key,
        UniswapV4ModifyLiquidityParams calldata params,
        bytes calldata hookData
    ) external returns (bytes4);
}

contract MockUniswapV4PoolManager {
    mapping(bytes32 => bool) public initialized;
    int24 public nextInitializeTick;

    function setNextInitializeTick(int24 tick) external {
        nextInitializeTick = tick;
    }

    function initialize(UniswapV4PoolKey calldata key, uint160 sqrtPriceX96) external returns (int24 tick) {
        bytes32 poolId = keccak256(abi.encode(key));
        require(!initialized[poolId], "initialized");
        require(key.currency0 < key.currency1, "currency order");
        IMockUniswapV4Hook(key.hooks).beforeInitialize(msg.sender, key, sqrtPriceX96);
        initialized[poolId] = true;
        tick = nextInitializeTick;
    }

    function callBeforeRemove(
        address sender,
        UniswapV4PoolKey calldata key,
        UniswapV4ModifyLiquidityParams calldata params
    ) external returns (bytes4) {
        return IMockUniswapV4Hook(key.hooks).beforeRemoveLiquidity(sender, key, params, "");
    }
}
