// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockMultisigTarget {
    bool public shouldRevert;
    uint256 public callCount;
    bool public reentrySucceeded;
    bytes public reentryResult;

    error ForcedRevert();

    function setShouldRevert(bool value) external {
        shouldRevert = value;
    }

    function receiveValue() external payable {
        callCount += 1;
        if (shouldRevert) revert ForcedRevert();
    }

    function attemptReentry(address multisig, uint256 transactionId) external {
        callCount += 1;
        (reentrySucceeded, reentryResult) = multisig.call(
            abi.encodeWithSignature("execute(uint256)", transactionId)
        );
    }
}
