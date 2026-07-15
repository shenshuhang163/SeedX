// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IGraduationAdapter} from "../interfaces/IGraduationAdapter.sol";

contract MockGraduationAdapter is IGraduationAdapter {
    using SafeERC20 for IERC20;

    struct Pool {
        address project;
        address token;
        address stableToken;
        uint256 stableAmount;
        uint256 tokenAmount;
        address hookOrLock;
    }

    mapping(bytes32 => Pool) public pools;
    mapping(bytes32 => uint256) public mockStableFees;
    mapping(bytes32 => uint256) public mockTokenFees;
    uint256 public nextPoolNonce;
    uint8 public graduationMode;

    event MockGraduated(bytes32 indexed poolId, address indexed project, uint256 stableAmount, uint256 tokenAmount);

    function setGraduationMode(uint8 mode) external {
        graduationMode = mode;
    }

    function graduate(
        address project,
        address token,
        address stableToken,
        uint256 stableAmount,
        uint256
    ) external returns (bytes32 poolId, address hookOrLock) {
        poolId = graduationMode == 4
            ? bytes32(0)
            : keccak256(abi.encode(block.chainid, address(this), project, nextPoolNonce++));
        hookOrLock = graduationMode == 5 ? address(0) : address(this);
        pools[poolId] = Pool({
            project: project,
            token: token,
            stableToken: stableToken,
            stableAmount: stableAmount,
            tokenAmount: 0,
            hookOrLock: hookOrLock
        });
        if (graduationMode != 1) {
            uint256 amountToPull = graduationMode == 2 ? stableAmount - 1 : stableAmount;
            IERC20(stableToken).safeTransferFrom(project, address(this), amountToPull);
            if (graduationMode == 3) IERC20(stableToken).safeTransfer(project, 1);
        }
        emit MockGraduated(poolId, project, stableAmount, 0);
    }

    function setMockFees(bytes32 poolId, uint256 stableFees, uint256 tokenFees) external {
        Pool memory pool = pools[poolId];
        if (stableFees > 0) {
            IERC20(pool.stableToken).safeTransferFrom(msg.sender, address(this), stableFees);
        }
        if (tokenFees > 0) {
            IERC20(pool.token).safeTransferFrom(msg.sender, address(this), tokenFees);
        }
        mockStableFees[poolId] += stableFees;
        mockTokenFees[poolId] += tokenFees;
    }

    function collectFees(bytes32 poolId) external returns (uint256 stableFees, uint256 tokenFees) {
        Pool memory pool = pools[poolId];
        require(msg.sender == pool.project, "only project");
        stableFees = mockStableFees[poolId];
        tokenFees = mockTokenFees[poolId];
        mockStableFees[poolId] = 0;
        mockTokenFees[poolId] = 0;
        if (stableFees > 0) IERC20(pool.stableToken).safeTransfer(msg.sender, stableFees);
        if (tokenFees > 0) IERC20(pool.token).safeTransfer(msg.sender, tokenFees);
    }
}
