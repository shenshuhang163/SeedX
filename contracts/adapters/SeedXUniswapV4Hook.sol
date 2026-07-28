// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {
    UniswapV4PoolKey,
    UniswapV4ModifyLiquidityParams,
    ISeedXUniswapV4AdapterState
} from "../interfaces/IUniswapV4.sol";

/// @notice Restricts SeedX pool initialization and locks only the protocol-owned LP position.
contract SeedXUniswapV4Hook {
    uint160 public constant HOOK_FLAGS = (1 << 13) | (1 << 9);
    uint160 private constant ALL_HOOK_MASK = (1 << 14) - 1;

    address public immutable poolManager;
    address public immutable positionManager;
    ISeedXUniswapV4AdapterState public immutable adapter;

    error InvalidConfig();
    error InvalidCaller();
    error UnauthorizedInitialization();
    error LiquidityRemovalLocked();

    constructor(address poolManager_, address positionManager_, address adapter_) {
        if (poolManager_ == address(0) || positionManager_ == address(0) || adapter_ == address(0)) {
            revert InvalidConfig();
        }
        if (uint160(address(this)) & ALL_HOOK_MASK != HOOK_FLAGS) revert InvalidConfig();
        poolManager = poolManager_;
        positionManager = positionManager_;
        adapter = ISeedXUniswapV4AdapterState(adapter_);
    }

    function beforeInitialize(address sender, UniswapV4PoolKey calldata, uint160)
        external
        view
        returns (bytes4)
    {
        if (msg.sender != poolManager) revert InvalidCaller();
        if (sender != address(adapter)) revert UnauthorizedInitialization();
        return this.beforeInitialize.selector;
    }

    function beforeRemoveLiquidity(
        address sender,
        UniswapV4PoolKey calldata key,
        UniswapV4ModifyLiquidityParams calldata params,
        bytes calldata
    ) external view returns (bytes4) {
        if (msg.sender != poolManager) revert InvalidCaller();
        bytes32 poolId = keccak256(abi.encode(key));
        if (adapter.isLockedPosition(poolId, params.salt)) {
            if (sender != positionManager) revert InvalidCaller();
            if (params.liquidityDelta < 0) revert LiquidityRemovalLocked();
            if (params.liquidityDelta == 0 && !adapter.collecting()) revert InvalidCaller();
        }
        return this.beforeRemoveLiquidity.selector;
    }
}
