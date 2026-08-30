// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MockUSDT} from "./MockUSDT.sol";

contract MockBlockableUSDT is MockUSDT {
    address public blockedSender;

    error BlockedSender();

    function setBlockedSender(address sender) external {
        blockedSender = sender;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (blockedSender != address(0) && from == blockedSender) revert BlockedSender();
        super._update(from, to, value);
    }
}
