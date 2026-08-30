// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockMalformedStableTokenTarget {
    uint256 public taxClaimCount;

    error ForcedFeeRevert();

    function stableToken() external pure returns (bytes32) {
        return bytes32(type(uint256).max);
    }

    function claimFees() external pure {
        revert ForcedFeeRevert();
    }

    function claimTaxes() external {
        taxClaimCount += 1;
    }
}
