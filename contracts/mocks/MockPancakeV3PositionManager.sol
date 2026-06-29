// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IPancakeV3PositionManager} from "../interfaces/IPancakeV3PositionManager.sol";

contract MockPancakeV3PositionManager is IPancakeV3PositionManager {
    using SafeERC20 for IERC20;

    uint256 public nextTokenId = 1;
    mapping(uint256 => address) public token0Of;
    mapping(uint256 => address) public token1Of;
    mapping(uint256 => uint256) public fee0Of;
    mapping(uint256 => uint256) public fee1Of;

    function createAndInitializePoolIfNecessary(address token0, address token1, uint24 fee, uint160)
        external
        payable
        returns (address pool)
    {
        pool = address(uint160(uint256(keccak256(abi.encode(token0, token1, fee)))));
    }

    function mint(MintParams calldata params)
        external
        payable
        returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)
    {
        tokenId = nextTokenId++;
        liquidity = 1;
        amount0 = params.amount0Desired;
        amount1 = params.amount1Desired;
        token0Of[tokenId] = params.token0;
        token1Of[tokenId] = params.token1;
        if (amount0 > 0) IERC20(params.token0).safeTransferFrom(msg.sender, address(this), amount0);
        if (amount1 > 0) IERC20(params.token1).safeTransferFrom(msg.sender, address(this), amount1);
    }

    function setFees(uint256 tokenId, uint256 amount0, uint256 amount1) external {
        fee0Of[tokenId] += amount0;
        fee1Of[tokenId] += amount1;
        if (amount0 > 0) IERC20(token0Of[tokenId]).safeTransferFrom(msg.sender, address(this), amount0);
        if (amount1 > 0) IERC20(token1Of[tokenId]).safeTransferFrom(msg.sender, address(this), amount1);
    }

    function collect(CollectParams calldata params) external payable returns (uint256 amount0, uint256 amount1) {
        amount0 = fee0Of[params.tokenId];
        amount1 = fee1Of[params.tokenId];
        fee0Of[params.tokenId] = 0;
        fee1Of[params.tokenId] = 0;
        if (amount0 > 0) IERC20(token0Of[params.tokenId]).safeTransfer(params.recipient, amount0);
        if (amount1 > 0) IERC20(token1Of[params.tokenId]).safeTransfer(params.recipient, amount1);
    }
}
