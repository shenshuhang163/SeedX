// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IPlatformRevenueRecipient {
    function revenueRecipient() external view returns (address);
}
