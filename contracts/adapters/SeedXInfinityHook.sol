// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {
    InfinityPoolKey,
    InfinityModifyLiquidityParams,
    ISeedXInfinityAdapterState
} from "../interfaces/IPancakeInfinity.sol";

contract SeedXInfinityHook {
    uint16 public constant HOOK_BITMAP = (1 << 0) | (1 << 2) | (1 << 4);

    address public immutable poolManager;
    address public immutable positionManager;
    address public immutable adapter;

    error NotPoolManager();
    error UnauthorizedInitialization();
    error UnauthorizedLiquidityAddition();
    error LiquidityRemovalLocked();
    error InvalidPoolKey();

    constructor(address poolManager_, address positionManager_, address adapter_) {
        if (poolManager_ == address(0) || positionManager_ == address(0) || adapter_ == address(0)) {
            revert InvalidPoolKey();
        }
        poolManager = poolManager_;
        positionManager = positionManager_;
        adapter = adapter_;
    }

    function getHooksRegistrationBitmap() external pure returns (uint16) {
        return HOOK_BITMAP;
    }

    function beforeInitialize(address sender, InfinityPoolKey calldata key, uint160) external returns (bytes4) {
        _checkPoolManagerAndKey(key);
        if (sender != adapter) revert UnauthorizedInitialization();
        return this.beforeInitialize.selector;
    }

    function beforeAddLiquidity(
        address sender,
        InfinityPoolKey calldata key,
        InfinityModifyLiquidityParams calldata params,
        bytes calldata
    ) external returns (bytes4) {
        _checkPoolManagerAndKey(key);
        if (sender != positionManager || params.liquidityDelta <= 0 || !ISeedXInfinityAdapterState(adapter).minting()) {
            revert UnauthorizedLiquidityAddition();
        }
        return this.beforeAddLiquidity.selector;
    }

    function beforeRemoveLiquidity(
        address sender,
        InfinityPoolKey calldata key,
        InfinityModifyLiquidityParams calldata params,
        bytes calldata
    ) external returns (bytes4) {
        _checkPoolManagerAndKey(key);
        if (params.liquidityDelta < 0) revert LiquidityRemovalLocked();
        if (sender != positionManager || params.liquidityDelta != 0) revert LiquidityRemovalLocked();
        return this.beforeRemoveLiquidity.selector;
    }

    function _checkPoolManagerAndKey(InfinityPoolKey calldata key) private view {
        if (msg.sender != poolManager) revert NotPoolManager();
        if (key.hooks != address(this) || key.poolManager != poolManager || key.currency0 >= key.currency1) {
            revert InvalidPoolKey();
        }
    }
}
