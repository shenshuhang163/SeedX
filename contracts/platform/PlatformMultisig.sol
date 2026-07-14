// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract PlatformMultisig {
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

    event SignerAdded(address indexed signer);
    event SignerRemoved(address indexed signer);
    event SignerReplaced(address indexed oldSigner, address indexed newSigner);
    event ThresholdUpdated(uint256 oldThreshold, uint256 newThreshold);
    event TransactionSubmitted(uint256 indexed transactionId, address indexed proposer, address indexed target, uint256 value, bytes data);
    event TransactionApproved(uint256 indexed transactionId, address indexed signer, uint256 approvalCount);
    event TransactionExecuted(uint256 indexed transactionId, address indexed executor, bytes result);
    event NativeReceived(address indexed sender, uint256 amount);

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

    modifier onlySigner() {
        if (!isSigner[msg.sender]) revert NotSigner();
        _;
    }

    modifier onlySelf() {
        if (msg.sender != address(this)) revert OnlySelf();
        _;
    }

    constructor(address[] memory initialSigners, uint256 initialThreshold) {
        if (initialSigners.length < 3) revert InvalidSignerSet();
        _validateThreshold(initialThreshold, initialSigners.length);

        for (uint256 i = 0; i < initialSigners.length; i++) {
            address signer = initialSigners[i];
            if (signer == address(0) || isSigner[signer]) revert InvalidSignerSet();
            isSigner[signer] = true;
            _signers.push(signer);
            emit SignerAdded(signer);
        }

        threshold = initialThreshold;
        emit ThresholdUpdated(0, initialThreshold);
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
        (bool ok, bytes memory result) = txn.target.call{value: txn.value}(txn.data);
        if (!ok) revert CallFailed(result);

        emit TransactionExecuted(transactionId, msg.sender, result);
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
