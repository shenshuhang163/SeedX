// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

contract MockRevenueClaimProject {
    using SafeERC20 for IERC20;

    address public immutable stableToken;
    uint256 public immutable claimAmount;

    constructor(address stableToken_, uint256 claimAmount_) {
        stableToken = stableToken_;
        claimAmount = claimAmount_;
    }

    function claimFees() external {
        IERC20(stableToken).safeTransfer(msg.sender, claimAmount);
    }

    function claimTaxes() external {
        IERC20(stableToken).safeTransfer(msg.sender, claimAmount);
    }
}
