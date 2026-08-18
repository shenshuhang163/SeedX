// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockMultisigTarget {
    bool public shouldRevert;
    uint256 public callCount;
    bool public reentrySucceeded;
    bytes public reentryResult;
    bool public shouldRevertFees;
    bool public shouldRevertTaxes;
    uint256 public feeClaimCount;
    uint256 public taxClaimCount;
    address public lastFeeClaimCaller;
    address public lastTaxClaimCaller;

    error ForcedRevert();
    error ForcedFeeRevert();
    error ForcedTaxRevert();

    function setShouldRevert(bool value) external {
        shouldRevert = value;
    }

    function receiveValue() external payable {
        callCount += 1;
        if (shouldRevert) revert ForcedRevert();
    }

    function setRevenueClaimReverts(bool fees, bool taxes) external {
        shouldRevertFees = fees;
        shouldRevertTaxes = taxes;
    }

    function claimFees() external {
        if (shouldRevertFees) revert ForcedFeeRevert();
        feeClaimCount += 1;
        lastFeeClaimCaller = msg.sender;
    }

    function claimTaxes() external {
        if (shouldRevertTaxes) revert ForcedTaxRevert();
        taxClaimCount += 1;
        lastTaxClaimCaller = msg.sender;
    }

    function attemptReentry(address multisig, uint256 transactionId) external {
        callCount += 1;
        (reentrySucceeded, reentryResult) = multisig.call(
            abi.encodeWithSignature("execute(uint256)", transactionId)
        );
    }
}
