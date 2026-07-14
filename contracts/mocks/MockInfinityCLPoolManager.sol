// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {InfinityPoolKey, InfinityModifyLiquidityParams} from "../interfaces/IPancakeInfinity.sol";

interface IMockInfinityHook {
    function beforeInitialize(address sender, InfinityPoolKey calldata key, uint160 sqrtPriceX96)
        external
        returns (bytes4);

    function beforeAddLiquidity(
        address sender,
        InfinityPoolKey calldata key,
        InfinityModifyLiquidityParams calldata params,
        bytes calldata hookData
    ) external returns (bytes4);

    function beforeRemoveLiquidity(
        address sender,
        InfinityPoolKey calldata key,
        InfinityModifyLiquidityParams calldata params,
        bytes calldata hookData
    ) external returns (bytes4);
}

contract MockInfinityCLPoolManager {
    mapping(bytes32 => bool) public initialized;
    int24 public nextInitializeTick;

    function setNextInitializeTick(int24 tick) external {
        nextInitializeTick = tick;
    }

    function initialize(InfinityPoolKey calldata key, uint160 sqrtPriceX96) external returns (int24 tick) {
        bytes32 poolId = keccak256(abi.encode(key));
        require(!initialized[poolId], "initialized");
        IMockInfinityHook(key.hooks).beforeInitialize(msg.sender, key, sqrtPriceX96);
        initialized[poolId] = true;
        tick = nextInitializeTick;
    }

    function callBeforeAdd(
        address sender,
        InfinityPoolKey calldata key,
        InfinityModifyLiquidityParams calldata params
    ) external returns (bytes4) {
        return IMockInfinityHook(key.hooks).beforeAddLiquidity(sender, key, params, "");
    }

    function callBeforeRemove(
        address sender,
        InfinityPoolKey calldata key,
        InfinityModifyLiquidityParams calldata params
    ) external returns (bytes4) {
        return IMockInfinityHook(key.hooks).beforeRemoveLiquidity(sender, key, params, "");
    }
}
