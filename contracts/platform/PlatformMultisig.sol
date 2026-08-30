// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

contract PlatformMultisig {
    using SafeERC20 for IERC20;

    struct PlatformRevenueClaim {
        address project;
        bool claimFees;
        bool claimTaxes;
    }

    struct Transaction {
        address target;
        uint256 value;
        bytes data;
        uint256 approvalCount;
        uint256 configVersion;
        uint256 createdAt;
        bool executed;
    }

    address[] private _signers;
    mapping(address => bool) public isSigner;
    mapping(uint256 => mapping(address => bool)) public approvedBy;
    mapping(uint256 => Transaction) public transactions;
    uint256 public threshold;
    uint256 public transactionCount;
    uint256 public configVersion;
    address public revenueRecipient;

    uint256 public constant MAX_PLATFORM_REVENUE_CLAIMS = 32;
    bytes4 private constant CLAIM_FEES_SELECTOR = bytes4(keccak256("claimFees()"));
    bytes4 private constant CLAIM_TAXES_SELECTOR = bytes4(keccak256("claimTaxes()"));
    bytes4 private constant STABLE_TOKEN_SELECTOR = bytes4(keccak256("stableToken()"));

    event SignerAdded(address indexed signer);
    event SignerRemoved(address indexed signer);
    event SignerReplaced(address indexed oldSigner, address indexed newSigner);
    event ThresholdUpdated(uint256 oldThreshold, uint256 newThreshold);
    event RevenueRecipientUpdated(address indexed previousRecipient, address indexed newRecipient);
    event TransactionSubmitted(uint256 indexed transactionId, address indexed proposer, address indexed target, uint256 value, bytes data);
    event TransactionApproved(uint256 indexed transactionId, address indexed signer, uint256 approvalCount);
    event TransactionExecuted(uint256 indexed transactionId, address indexed executor, bytes result);
    event NativeReceived(address indexed sender, uint256 amount);
    event PlatformRevenueClaimProcessed(
        uint256 indexed claimIndex,
        address indexed project,
        uint8 indexed revenueType,
        bool success,
        bytes result
    );
    event PlatformRevenueBatchCompleted(uint256 requestedClaims, uint256 successfulClaims, uint256 failedClaims);
    event PlatformRevenueForwarded(
        address indexed project,
        address indexed token,
        address indexed recipient,
        uint8 revenueType,
        uint256 amount
    );

    error ZeroAddress();
    error InvalidSignerSet();
    error InvalidThreshold();
    error NotSigner();
    error OnlySelf();
    error TransactionMissing();
    error AlreadyApproved();
    error AlreadyExecuted();
    error ThresholdNotMet();
    error CallFailed(bytes result);
    error StaleTransaction();
    error InvalidRevenueBatch();
    error InvalidRevenueClaim(uint256 claimIndex);
    error InvalidRevenueRecipient();
    error InvalidRevenueSelector();
    error InvalidRevenueToken();
    error RevenueTransferMismatch();

    modifier onlySigner() {
        if (!isSigner[msg.sender]) revert NotSigner();
        _;
    }

    modifier onlySelf() {
        if (msg.sender != address(this)) revert OnlySelf();
        _;
    }

    constructor(address[] memory initialSigners, uint256 initialThreshold, address initialRevenueRecipient) {
        if (initialSigners.length < 3) revert InvalidSignerSet();
        if (initialRevenueRecipient == address(0)) revert ZeroAddress();
        if (initialRevenueRecipient == address(this)) revert InvalidRevenueRecipient();
        _validateThreshold(initialThreshold, initialSigners.length);

        for (uint256 i = 0; i < initialSigners.length; i++) {
            address signer = initialSigners[i];
            if (signer == address(0) || isSigner[signer]) revert InvalidSignerSet();
            isSigner[signer] = true;
            _signers.push(signer);
            emit SignerAdded(signer);
        }

        threshold = initialThreshold;
        revenueRecipient = initialRevenueRecipient;
        emit ThresholdUpdated(0, initialThreshold);
        emit RevenueRecipientUpdated(address(0), initialRevenueRecipient);
    }

    receive() external payable {
        emit NativeReceived(msg.sender, msg.value);
    }

    function submit(address target, uint256 value, bytes calldata data)
        external
        onlySigner
        returns (uint256 transactionId)
    {
        if (target == address(0)) revert ZeroAddress();

        transactionId = transactionCount++;
        Transaction storage txn = transactions[transactionId];
        txn.target = target;
        txn.value = value;
        txn.data = data;
        txn.configVersion = configVersion;
        txn.createdAt = block.timestamp;

        emit TransactionSubmitted(transactionId, msg.sender, target, value, data);
        _approve(transactionId, msg.sender);
        if (txn.approvalCount >= threshold) {
            _execute(transactionId);
        }
    }

    function approve(uint256 transactionId) external onlySigner {
        _approve(transactionId, msg.sender);
        if (transactions[transactionId].approvalCount >= threshold) {
            _execute(transactionId);
        }
    }

    function execute(uint256 transactionId) external onlySigner {
        Transaction storage txn = transactions[transactionId];
        _requireExisting(txn);
        if (txn.executed) revert AlreadyExecuted();
        if (txn.approvalCount < threshold) revert ThresholdNotMet();
        _execute(transactionId);
    }

    function addSigner(address signer) external onlySelf {
        if (signer == address(0) || isSigner[signer]) revert InvalidSignerSet();
        isSigner[signer] = true;
        _signers.push(signer);
        _validateThreshold(threshold, _signers.length);
        configVersion += 1;
        emit SignerAdded(signer);
    }

    function removeSigner(address signer) external onlySelf {
        if (!isSigner[signer]) revert InvalidSignerSet();
        _validateThreshold(threshold, _signers.length - 1);

        isSigner[signer] = false;
        uint256 last = _signers.length - 1;
        for (uint256 i = 0; i < _signers.length; i++) {
            if (_signers[i] == signer) {
                _signers[i] = _signers[last];
                _signers.pop();
                break;
            }
        }

        configVersion += 1;
        emit SignerRemoved(signer);
    }

    function replaceSigner(address oldSigner, address newSigner) external onlySelf {
        if (!isSigner[oldSigner] || newSigner == address(0) || isSigner[newSigner]) revert InvalidSignerSet();

        isSigner[oldSigner] = false;
        isSigner[newSigner] = true;
        for (uint256 i = 0; i < _signers.length; i++) {
            if (_signers[i] == oldSigner) {
                _signers[i] = newSigner;
                break;
            }
        }

        configVersion += 1;
        emit SignerReplaced(oldSigner, newSigner);
    }

    function updateThreshold(uint256 newThreshold) external onlySelf {
        _validateThreshold(newThreshold, _signers.length);
        uint256 oldThreshold = threshold;
        threshold = newThreshold;
        configVersion += 1;
        emit ThresholdUpdated(oldThreshold, newThreshold);
    }

    function updateRevenueRecipient(address newRecipient) external onlySelf {
        if (
            newRecipient == address(0) || newRecipient == address(this) || newRecipient == revenueRecipient
        ) revert InvalidRevenueRecipient();

        address previousRecipient = revenueRecipient;
        revenueRecipient = newRecipient;
        configVersion += 1;
        emit RevenueRecipientUpdated(previousRecipient, newRecipient);
    }

    function batchClaimPlatformRevenue(PlatformRevenueClaim[] calldata claims)
        external
        onlySelf
        returns (uint256 successfulClaims, uint256 failedClaims)
    {
        uint256 length = claims.length;
        if (length == 0 || length > MAX_PLATFORM_REVENUE_CLAIMS) revert InvalidRevenueBatch();

        uint256 requestedClaims;
        for (uint256 i = 0; i < length; i++) {
            PlatformRevenueClaim calldata claim = claims[i];
            if (
                claim.project == address(0) || claim.project.code.length == 0
                    || (!claim.claimFees && !claim.claimTaxes)
            ) {
                revert InvalidRevenueClaim(i);
            }
            requestedClaims += (claim.claimFees ? 1 : 0) + (claim.claimTaxes ? 1 : 0);
        }

        for (uint256 i = 0; i < length; i++) {
            PlatformRevenueClaim calldata claim = claims[i];
            if (claim.claimFees) {
                bool success = _processRevenueClaim(i, claim.project, 0, CLAIM_FEES_SELECTOR);
                if (success) successfulClaims += 1;
                else failedClaims += 1;
            }
            if (claim.claimTaxes) {
                bool success = _processRevenueClaim(i, claim.project, 1, CLAIM_TAXES_SELECTOR);
                if (success) successfulClaims += 1;
                else failedClaims += 1;
            }
        }

        emit PlatformRevenueBatchCompleted(requestedClaims, successfulClaims, failedClaims);
    }

    function executePlatformRevenueClaim(address project, bytes4 claimSelector)
        external
        onlySelf
        returns (bool success, bytes memory result)
    {
        if (claimSelector != CLAIM_FEES_SELECTOR && claimSelector != CLAIM_TAXES_SELECTOR) {
            revert InvalidRevenueSelector();
        }
        address token = _projectStableToken(project);
        if (token == address(0)) revert InvalidRevenueToken();
        (success, result) = _claimAndForward(project, claimSelector, token);
        if (!success) {
            assembly ("memory-safe") {
                revert(add(result, 0x20), mload(result))
            }
        }
        return (success, result);
    }

    function getSigners() external view returns (address[] memory) {
        return _signers;
    }

    function _approve(uint256 transactionId, address signer) internal {
        Transaction storage txn = transactions[transactionId];
        _requireExisting(txn);
        if (txn.configVersion != configVersion) revert StaleTransaction();
        if (txn.executed) revert AlreadyExecuted();
        if (approvedBy[transactionId][signer]) revert AlreadyApproved();

        approvedBy[transactionId][signer] = true;
        txn.approvalCount += 1;
        emit TransactionApproved(transactionId, signer, txn.approvalCount);
    }

    function _execute(uint256 transactionId) internal {
        Transaction storage txn = transactions[transactionId];
        if (txn.executed) revert AlreadyExecuted();
        if (txn.configVersion != configVersion) revert StaleTransaction();
        if (txn.approvalCount < threshold) revert ThresholdNotMet();

        txn.executed = true;
        bytes memory callData = txn.data;
        bytes4 selector = callData.length == 4 ? bytes4(callData) : bytes4(0);
        address token = txn.value == 0 && (selector == CLAIM_FEES_SELECTOR || selector == CLAIM_TAXES_SELECTOR)
            ? _projectStableToken(txn.target)
            : address(0);

        bool ok;
        bytes memory result;
        if (token == address(0)) {
            (ok, result) = txn.target.call{value: txn.value}(callData);
        } else {
            (ok, result) = _claimAndForward(txn.target, selector, token);
        }
        if (!ok) revert CallFailed(result);

        emit TransactionExecuted(transactionId, msg.sender, result);
    }

    function _processRevenueClaim(uint256 claimIndex, address project, uint8 revenueType, bytes4 claimSelector)
        internal
        returns (bool success)
    {
        bytes memory result;
        if (_projectStableToken(project) == address(0)) {
            (success, result) = project.call(abi.encodeWithSelector(claimSelector));
        } else {
            (bool routed, bytes memory routedResult) = address(this).call(
                abi.encodeWithSelector(this.executePlatformRevenueClaim.selector, project, claimSelector)
            );
            if (routed) {
                (success, result) = abi.decode(routedResult, (bool, bytes));
            } else {
                result = routedResult;
            }
        }
        emit PlatformRevenueClaimProcessed(claimIndex, project, revenueType, success, result);
    }

    function _claimAndForward(address project, bytes4 claimSelector, address token)
        internal
        returns (bool success, bytes memory result)
    {
        IERC20 revenueToken = IERC20(token);
        uint256 balanceBefore = revenueToken.balanceOf(address(this));
        (success, result) = project.call(abi.encodeWithSelector(claimSelector));
        if (!success) return (success, result);

        uint256 balanceAfterClaim = revenueToken.balanceOf(address(this));
        if (balanceAfterClaim < balanceBefore) revert RevenueTransferMismatch();
        uint256 amount = balanceAfterClaim - balanceBefore;
        if (amount == 0) return (success, result);

        address recipient = revenueRecipient;
        uint256 recipientBefore = revenueToken.balanceOf(recipient);
        revenueToken.safeTransfer(recipient, amount);
        uint256 balanceAfterForward = revenueToken.balanceOf(address(this));
        uint256 recipientAfter = revenueToken.balanceOf(recipient);
        if (
            balanceAfterForward > balanceAfterClaim || balanceAfterClaim - balanceAfterForward != amount
                || recipientAfter < recipientBefore || recipientAfter - recipientBefore != amount
        ) revert RevenueTransferMismatch();

        emit PlatformRevenueForwarded(
            project,
            token,
            recipient,
            claimSelector == CLAIM_FEES_SELECTOR ? 0 : 1,
            amount
        );
    }

    function _projectStableToken(address project) internal view returns (address token) {
        (bool success, bytes memory result) = project.staticcall(abi.encodeWithSelector(STABLE_TOKEN_SELECTOR));
        if (success && result.length >= 32) {
            uint256 encodedToken;
            assembly ("memory-safe") {
                encodedToken := mload(add(result, 0x20))
            }
            if (encodedToken >> 160 == 0) token = address(uint160(encodedToken));
        }
    }

    function _requireExisting(Transaction storage txn) internal view {
        if (txn.target == address(0) || txn.createdAt == 0) revert TransactionMissing();
    }

    function _validateThreshold(uint256 candidateThreshold, uint256 signerCount) internal pure {
        if (signerCount < 3) revert InvalidSignerSet();
        uint256 minThreshold = (signerCount * 2 + 2) / 3;
        if (candidateThreshold < minThreshold || candidateThreshold > signerCount) revert InvalidThreshold();
    }
}
