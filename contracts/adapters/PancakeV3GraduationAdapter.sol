// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IGraduationAdapter} from "../interfaces/IGraduationAdapter.sol";
import {IPancakeV3PositionManager} from "../interfaces/IPancakeV3PositionManager.sol";

contract PancakeV3GraduationAdapter is IGraduationAdapter, IERC721Receiver {
    using SafeERC20 for IERC20;

    struct Position {
        address project;
        address token;
        address stableToken;
        uint256 tokenId;
        bool stableIsToken0;
    }

    IPancakeV3PositionManager public immutable positionManager;
    uint24 public immutable poolFee;
    int24 public immutable tickLower;
    int24 public immutable tickUpper;
    uint256 public nextPoolNonce;

    mapping(bytes32 => Position) public positions;

    event PancakeGraduated(
        bytes32 indexed poolId,
        address indexed project,
        address indexed pool,
        uint256 tokenId,
        uint256 stableAmount,
        uint256 tokenAmount
    );

    error InvalidConfig();
    error InvalidPool();

    constructor(address positionManager_, uint24 poolFee_, int24 tickLower_, int24 tickUpper_) {
        if (positionManager_ == address(0) || tickLower_ >= tickUpper_) revert InvalidConfig();
        positionManager = IPancakeV3PositionManager(positionManager_);
        poolFee = poolFee_;
        tickLower = tickLower_;
        tickUpper = tickUpper_;
    }

    function graduate(
        address project,
        address token,
        address stableToken,
        uint256 stableAmount,
        uint256 tokenAmount,
        uint160 sqrtPriceX96,
        int24 tickLower_,
        int24 tickUpper_
    ) external returns (bytes32 poolId, address hookOrLock) {
        if (msg.sender != project || project == address(0) || token == address(0) || stableToken == address(0)) {
            revert InvalidConfig();
        }
        if (tickLower_ >= tickUpper_) revert InvalidConfig();

        (address token0, address token1) = token < stableToken ? (token, stableToken) : (stableToken, token);
        bool stableIsToken0 = stableToken == token0;
        uint256 amount0Desired = stableIsToken0 ? stableAmount : tokenAmount;
        uint256 amount1Desired = stableIsToken0 ? tokenAmount : stableAmount;

        IERC20(stableToken).safeTransferFrom(project, address(this), stableAmount);
        if (tokenAmount > 0) {
            IERC20(token).safeTransferFrom(project, address(this), tokenAmount);
        }

        IERC20(stableToken).forceApprove(address(positionManager), stableAmount);
        if (tokenAmount > 0) {
            IERC20(token).forceApprove(address(positionManager), tokenAmount);
        }

        address pool = positionManager.createAndInitializePoolIfNecessary(token0, token1, poolFee, sqrtPriceX96);
        if (pool == address(0)) revert InvalidPool();

        (uint256 tokenId,, uint256 amount0, uint256 amount1) = positionManager.mint(
            IPancakeV3PositionManager.MintParams({
                token0: token0,
                token1: token1,
                fee: poolFee,
                tickLower: tickLower_,
                tickUpper: tickUpper_,
                amount0Desired: amount0Desired,
                amount1Desired: amount1Desired,
                amount0Min: 0,
                amount1Min: 0,
                recipient: address(this),
                deadline: block.timestamp
            })
        );

        uint256 usedStable = stableIsToken0 ? amount0 : amount1;
        uint256 usedToken = stableIsToken0 ? amount1 : amount0;
        if (stableAmount > usedStable) IERC20(stableToken).safeTransfer(project, stableAmount - usedStable);
        if (tokenAmount > usedToken) IERC20(token).safeTransfer(project, tokenAmount - usedToken);

        poolId = keccak256(abi.encode(block.chainid, address(this), project, tokenId, nextPoolNonce++));
        hookOrLock = address(this);
        positions[poolId] = Position({
            project: project,
            token: token,
            stableToken: stableToken,
            tokenId: tokenId,
            stableIsToken0: stableIsToken0
        });

        emit PancakeGraduated(poolId, project, pool, tokenId, usedStable, usedToken);
    }

    function collectFees(bytes32 poolId) external returns (uint256 stableFees, uint256 tokenFees) {
        Position memory position = positions[poolId];
        if (msg.sender != position.project || position.project == address(0)) revert InvalidConfig();

        (uint256 amount0, uint256 amount1) = positionManager.collect(
            IPancakeV3PositionManager.CollectParams({
                tokenId: position.tokenId,
                recipient: address(this),
                amount0Max: type(uint128).max,
                amount1Max: type(uint128).max
            })
        );

        stableFees = position.stableIsToken0 ? amount0 : amount1;
        tokenFees = position.stableIsToken0 ? amount1 : amount0;
        if (stableFees > 0) IERC20(position.stableToken).safeTransfer(msg.sender, stableFees);
        if (tokenFees > 0) IERC20(position.token).safeTransfer(msg.sender, tokenFees);
    }

    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return IERC721Receiver.onERC721Received.selector;
    }
}
