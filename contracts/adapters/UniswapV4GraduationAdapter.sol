// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {
    UniswapV4PoolKey,
    IUniswapV4PoolManager,
    IUniswapV4PositionManager,
    IUniswapPermit2
} from "../interfaces/IUniswapV4.sol";
import {IGraduationAdapter} from "../interfaces/IGraduationAdapter.sol";
import {InfinityCLMath} from "../libraries/InfinityCLMath.sol";
import {SeedXUniswapV4Hook} from "./SeedXUniswapV4Hook.sol";

/// @notice Graduates a SeedX project into a permanently adapter-owned Uniswap v4 position.
contract UniswapV4GraduationAdapter is IGraduationAdapter {
    using SafeERC20 for IERC20;

    uint8 private constant DECREASE_LIQUIDITY = 0x01;
    uint8 private constant MINT_POSITION = 0x02;
    uint8 private constant CLOSE_CURRENCY = 0x12;

    struct Position {
        address project;
        address token;
        address stableToken;
        uint256 tokenId;
        bool stableIsCurrency0;
        int24 tickLower;
        int24 tickUpper;
        uint256 stableDust;
    }

    IUniswapV4PositionManager public immutable positionManager;
    IUniswapV4PoolManager public immutable poolManager;
    IUniswapPermit2 public immutable permit2;
    SeedXUniswapV4Hook public immutable hook;
    uint24 public immutable poolFee;
    int24 public immutable tickSpacing;
    bytes32 private immutable _positionManagerCodeHash;
    bytes32 private immutable _poolManagerCodeHash;
    bytes32 private immutable _permit2CodeHash;
    bool public collecting;

    mapping(bytes32 => Position) public positions;

    event UniswapV4Graduated(
        bytes32 indexed poolId,
        address indexed project,
        uint256 indexed tokenId,
        uint256 stableAmount,
        uint256 stableUsed,
        uint160 sqrtPriceX96,
        int24 tickLower,
        int24 tickUpper
    );

    error InvalidConfig();
    error InvalidCaller();
    error InvalidPosition();
    error StableAmountMismatch(uint256 expected, uint256 actual);
    error NonMaximalLiquidity();

    constructor(
        address positionManager_,
        address poolManager_,
        address permit2_,
        uint24 poolFee_,
        int24 tickSpacing_,
        bytes32 hookSalt_
    ) {
        if (
            positionManager_ == address(0) || poolManager_ == address(0) || permit2_ == address(0)
                || poolFee_ > 1_000_000 || tickSpacing_ <= 0 || tickSpacing_ > type(int16).max
        ) revert InvalidConfig();
        if (positionManager_.code.length == 0 || poolManager_.code.length == 0 || permit2_.code.length == 0) {
            revert InvalidConfig();
        }

        positionManager = IUniswapV4PositionManager(positionManager_);
        poolManager = IUniswapV4PoolManager(poolManager_);
        permit2 = IUniswapPermit2(permit2_);
        if (positionManager.poolManager() != poolManager_) revert InvalidConfig();
        _positionManagerCodeHash = positionManager_.codehash;
        _poolManagerCodeHash = poolManager_.codehash;
        _permit2CodeHash = permit2_.codehash;
        poolFee = poolFee_;
        tickSpacing = tickSpacing_;
        hook = new SeedXUniswapV4Hook{salt: hookSalt_}(poolManager_, positionManager_, address(this));
    }

    function graduate(
        address project,
        address token,
        address stableToken,
        uint256 stableAmount,
        uint256 graduationPrice
    ) external returns (bytes32 poolId, address hookOrLock) {
        if (msg.sender != project) revert InvalidCaller();
        if (
            project == address(0) || token != project || stableToken == address(0) || token == stableToken
                || stableAmount == 0 || graduationPrice == 0 || stableAmount > type(uint128).max
        ) revert InvalidConfig();
        _assertDependencies();

        bool stableIsCurrency0 = stableToken < token;
        uint160 sqrtPriceX96 = InfinityCLMath.sqrtPriceX96(graduationPrice, token < stableToken);
        UniswapV4PoolKey memory key = _poolKey(token, stableToken);
        poolId = keccak256(abi.encode(key));
        if (positions[poolId].project != address(0)) revert InvalidPosition();

        uint256 projectBalanceBefore = IERC20(stableToken).balanceOf(project);
        uint256 adapterBalanceBefore = IERC20(stableToken).balanceOf(address(this));
        IERC20(stableToken).safeTransferFrom(project, address(this), stableAmount);
        uint256 projectBalanceAfter = IERC20(stableToken).balanceOf(project);
        uint256 adapterBalanceAfter = IERC20(stableToken).balanceOf(address(this));
        if (
            adapterBalanceAfter < adapterBalanceBefore || adapterBalanceAfter - adapterBalanceBefore != stableAmount
                || projectBalanceAfter > projectBalanceBefore || projectBalanceBefore - projectBalanceAfter != stableAmount
        ) {
            uint256 received = adapterBalanceAfter > adapterBalanceBefore ? adapterBalanceAfter - adapterBalanceBefore : 0;
            revert StableAmountMismatch(stableAmount, received);
        }

        int24 initializedTick = poolManager.initialize(key, sqrtPriceX96);
        (int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 expectedStableUsed) =
            _singleSidedPosition(initializedTick, stableIsCurrency0, stableAmount);
        if (
            expectedStableUsed == 0 || expectedStableUsed > stableAmount || expectedStableUsed > type(uint160).max
        ) revert InvalidPosition();

        IERC20(stableToken).forceApprove(address(permit2), expectedStableUsed);
        permit2.approve(stableToken, address(positionManager), uint160(expectedStableUsed), 0);

        uint256 tokenId = positionManager.nextTokenId();
        uint256 balanceBeforeMint = IERC20(stableToken).balanceOf(address(this));
        positionManager.modifyLiquidities(
            _mintPayload(key, tickLower, tickUpper, liquidity, stableIsCurrency0, uint128(expectedStableUsed)),
            block.timestamp
        );
        permit2.approve(stableToken, address(positionManager), 0, 0);
        IERC20(stableToken).forceApprove(address(permit2), 0);

        if (positionManager.ownerOf(tokenId) != address(this) || positionManager.getPositionLiquidity(tokenId) == 0) {
            revert InvalidPosition();
        }
        uint256 stableUsed = balanceBeforeMint - IERC20(stableToken).balanceOf(address(this));
        if (stableUsed != expectedStableUsed) revert StableAmountMismatch(expectedStableUsed, stableUsed);
        uint256 remaining = stableAmount - stableUsed;

        positions[poolId] = Position({
            project: project,
            token: token,
            stableToken: stableToken,
            tokenId: tokenId,
            stableIsCurrency0: stableIsCurrency0,
            tickLower: tickLower,
            tickUpper: tickUpper,
            stableDust: remaining
        });
        hookOrLock = address(hook);
        emit UniswapV4Graduated(
            poolId, project, tokenId, stableAmount, stableUsed, sqrtPriceX96, tickLower, tickUpper
        );
    }

    function collectFees(bytes32 poolId) external returns (uint256 stableFees, uint256 tokenFees) {
        Position memory position = positions[poolId];
        if (position.project == address(0) || msg.sender != position.project) revert InvalidCaller();
        _assertDependencies();

        uint256 stableBefore = IERC20(position.stableToken).balanceOf(address(this));
        uint256 tokenBefore = IERC20(position.token).balanceOf(address(this));
        collecting = true;
        positionManager.modifyLiquidities(_collectPayload(position), block.timestamp);
        collecting = false;
        stableFees = IERC20(position.stableToken).balanceOf(address(this)) - stableBefore + position.stableDust;
        tokenFees = IERC20(position.token).balanceOf(address(this)) - tokenBefore;
        if (position.stableDust > 0) positions[poolId].stableDust = 0;

        if (stableFees > 0) IERC20(position.stableToken).safeTransfer(msg.sender, stableFees);
        if (tokenFees > 0) IERC20(position.token).safeTransfer(msg.sender, tokenFees);
    }

    function dependencyCodeHashes()
        external
        view
        returns (bytes32 positionManagerCodeHash, bytes32 poolManagerCodeHash, bytes32 permit2CodeHash)
    {
        return (_positionManagerCodeHash, _poolManagerCodeHash, _permit2CodeHash);
    }

    function isLockedPosition(bytes32 poolId, bytes32 salt) external view returns (bool) {
        Position storage position = positions[poolId];
        return position.project != address(0) && bytes32(position.tokenId) == salt;
    }

    function _assertDependencies() private view {
        if (
            address(positionManager).codehash != _positionManagerCodeHash
                || address(poolManager).codehash != _poolManagerCodeHash
                || address(permit2).codehash != _permit2CodeHash
        ) revert InvalidConfig();
    }

    function _poolKey(address token, address stableToken)
        private
        view
        returns (UniswapV4PoolKey memory key)
    {
        (address currency0, address currency1) = token < stableToken ? (token, stableToken) : (stableToken, token);
        key = UniswapV4PoolKey({
            currency0: currency0,
            currency1: currency1,
            fee: poolFee,
            tickSpacing: tickSpacing,
            hooks: address(hook)
        });
    }

    function _singleSidedPosition(int24 currentTick, bool stableIsCurrency0, uint256 stableAmount)
        private
        view
        returns (int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 stableUsed)
    {
        if (stableIsCurrency0) {
            tickLower = InfinityCLMath.floorToSpacing(currentTick, tickSpacing) + tickSpacing;
            tickUpper = InfinityCLMath.maxUsableTick(tickSpacing);
            if (tickLower >= tickUpper) revert InvalidPosition();
            uint160 sqrtLower = InfinityCLMath.sqrtRatioAtTick(tickLower);
            uint160 sqrtUpper = InfinityCLMath.sqrtRatioAtTick(tickUpper);
            liquidity = InfinityCLMath.liquidityForAmount0(sqrtLower, sqrtUpper, stableAmount);
            stableUsed = InfinityCLMath.amount0ForLiquidityRoundingUp(sqrtLower, sqrtUpper, liquidity);
            // The standard amount0 formula is conservative because it floors an intermediate
            // product. Any resulting remainder is accounted as stableDust; maximal integer
            // liquidity is not a safety condition and must not make graduation fail.
        } else {
            tickLower = InfinityCLMath.minUsableTick(tickSpacing);
            tickUpper = InfinityCLMath.floorToSpacing(currentTick, tickSpacing);
            if (tickLower >= tickUpper) revert InvalidPosition();
            uint160 sqrtLower = InfinityCLMath.sqrtRatioAtTick(tickLower);
            uint160 sqrtUpper = InfinityCLMath.sqrtRatioAtTick(tickUpper);
            liquidity = InfinityCLMath.liquidityForAmount1(sqrtLower, sqrtUpper, stableAmount);
            stableUsed = InfinityCLMath.amount1ForLiquidityRoundingUp(sqrtLower, sqrtUpper, liquidity);
            if (
                liquidity < type(uint128).max
                    && InfinityCLMath.amount1ForLiquidityRoundingUp(sqrtLower, sqrtUpper, liquidity + 1) <= stableAmount
            ) revert NonMaximalLiquidity();
        }
    }

    function _mintPayload(
        UniswapV4PoolKey memory key,
        int24 tickLower,
        int24 tickUpper,
        uint128 liquidity,
        bool stableIsCurrency0,
        uint128 stableAmount
    ) private view returns (bytes memory) {
        bytes memory actions = abi.encodePacked(MINT_POSITION, CLOSE_CURRENCY, CLOSE_CURRENCY);
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(
            key,
            tickLower,
            tickUpper,
            uint256(liquidity),
            stableIsCurrency0 ? stableAmount : 0,
            stableIsCurrency0 ? 0 : stableAmount,
            address(this),
            bytes("")
        );
        params[1] = abi.encode(key.currency0);
        params[2] = abi.encode(key.currency1);
        return abi.encode(actions, params);
    }

    function _collectPayload(Position memory position) private view returns (bytes memory) {
        bytes memory actions = abi.encodePacked(DECREASE_LIQUIDITY, CLOSE_CURRENCY, CLOSE_CURRENCY);
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(position.tokenId, uint256(0), uint128(0), uint128(0), bytes(""));
        UniswapV4PoolKey memory key = _poolKey(position.token, position.stableToken);
        params[1] = abi.encode(key.currency0);
        params[2] = abi.encode(key.currency1);
        return abi.encode(actions, params);
    }
}
