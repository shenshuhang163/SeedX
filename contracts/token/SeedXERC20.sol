// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";

/// @notice ERC20 with SeedX cost-basis accounting hooks.
/// @dev External transfers move tokens but not cost basis to the receiver.
///      Received tokens are tracked separately and consumed before cost-bearing tokens.
abstract contract SeedXERC20 is IERC20, IERC20Metadata {
    string private _name;
    string private _symbol;
    uint256 private _totalSupply;
    bool private _tokenInitialized;

    mapping(address => uint256) private _balances;
    mapping(address => mapping(address => uint256)) private _allowances;
    mapping(address => uint256) public costBasis;
    mapping(address => uint256) public zeroCostBalance;

    event CostBasisUpdated(address indexed user, uint256 costBasis, uint256 balanceForCostBasis);

    error InvalidTransferAmount();
    error InsufficientCostBasisBalance();
    error ERC20NotInitialized();
    error ERC20AlreadyInitialized();
    error ERC20InvalidSender();
    error ERC20InvalidReceiver();
    error ERC20InsufficientBalance();
    error ERC20InsufficientAllowance();

    function __SeedXERC20_init(string memory name_, string memory symbol_) internal {
        if (_tokenInitialized) revert ERC20AlreadyInitialized();
        _name = name_;
        _symbol = symbol_;
        _tokenInitialized = true;
    }

    function name() public view returns (string memory) {
        return _name;
    }

    function symbol() public view returns (string memory) {
        return _symbol;
    }

    function decimals() public pure returns (uint8) {
        return 18;
    }

    function totalSupply() public view returns (uint256) {
        return _totalSupply;
    }

    function balanceOf(address account) public view returns (uint256) {
        return _balances[account];
    }

    function allowance(address owner, address spender) public view returns (uint256) {
        return _allowances[owner][spender];
    }

    function approve(address spender, uint256 value) public returns (bool) {
        address owner = msg.sender;
        _approve(owner, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) public virtual returns (bool) {
        address owner = msg.sender;
        _consumeTransferCostBasis(owner, to, value);
        _transfer(owner, to, value);
        _emitCostBasis(owner);
        if (to != owner) _emitCostBasis(to);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) public virtual returns (bool) {
        address spender = msg.sender;
        uint256 currentAllowance = _allowances[from][spender];
        if (currentAllowance < value) revert ERC20InsufficientAllowance();
        unchecked {
            _approve(from, spender, currentAllowance - value);
        }

        _consumeTransferCostBasis(from, to, value);
        _transfer(from, to, value);
        _emitCostBasis(from);
        if (to != from) _emitCostBasis(to);
        return true;
    }

    function _mintWithCostBasis(address to, uint256 amount, uint256 addedCostBasis) internal {
        _mint(to, amount);
        if (addedCostBasis > 0) {
            costBasis[to] += addedCostBasis;
            _emitCostBasis(to);
        }
    }

    function _burnWithCostBasis(address from, uint256 amount) internal returns (uint256 costBasisPortion) {
        (costBasisPortion,) = _consumeCostAccounting(from, amount);
        _burn(from, amount);
        _emitCostBasis(from);
    }

    /// @dev Used for pledge/lock/claim paths whose cost-basis behavior is defined by Project logic.
    function _protocolTransferWithoutCostBasis(address from, address to, uint256 amount) internal {
        _transfer(from, to, amount);
    }

    function _transfer(address from, address to, uint256 value) internal {
        _requireInitialized();
        if (from == address(0)) revert ERC20InvalidSender();
        if (to == address(0)) revert ERC20InvalidReceiver();

        uint256 fromBalance = _balances[from];
        if (fromBalance < value) revert ERC20InsufficientBalance();
        unchecked {
            _balances[from] = fromBalance - value;
        }
        _balances[to] += value;

        emit Transfer(from, to, value);
    }

    function _mint(address to, uint256 value) internal {
        _requireInitialized();
        if (to == address(0)) revert ERC20InvalidReceiver();

        _totalSupply += value;
        _balances[to] += value;

        emit Transfer(address(0), to, value);
    }

    function _burn(address from, uint256 value) internal {
        _requireInitialized();
        if (from == address(0)) revert ERC20InvalidSender();

        uint256 fromBalance = _balances[from];
        if (fromBalance < value) revert ERC20InsufficientBalance();
        unchecked {
            _balances[from] = fromBalance - value;
            _totalSupply -= value;
        }

        emit Transfer(from, address(0), value);
    }

    function _approve(address owner, address spender, uint256 value) internal {
        _requireInitialized();
        if (owner == address(0)) revert ERC20InvalidSender();
        if (spender == address(0)) revert ERC20InvalidReceiver();

        _allowances[owner][spender] = value;
        emit Approval(owner, spender, value);
    }

    function _consumeTransferCostBasis(address from, address to, uint256 amount) internal {
        if (from == to || amount == 0) return;
        _consumeCostAccounting(from, amount);
        zeroCostBalance[to] += amount;
    }

    function _consumeCostAccounting(address user, uint256 tokenAmount)
        internal
        returns (uint256 costBasisPortion, uint256 zeroCostPortion)
    {
        if (tokenAmount == 0) revert InvalidTransferAmount();

        uint256 balanceBefore = balanceOf(user);
        if (tokenAmount > balanceBefore) revert InsufficientCostBasisBalance();

        uint256 zeroCostBefore = zeroCostBalance[user];
        zeroCostPortion = tokenAmount < zeroCostBefore ? tokenAmount : zeroCostBefore;
        if (zeroCostPortion > 0) {
            zeroCostBalance[user] = zeroCostBefore - zeroCostPortion;
        }

        uint256 paidAmount = tokenAmount - zeroCostPortion;
        if (paidAmount == 0) return (0, zeroCostPortion);

        uint256 currentCostBasis = costBasis[user];
        uint256 paidBalanceBefore = balanceBefore - zeroCostBefore;
        if (paidAmount == paidBalanceBefore) {
            costBasisPortion = currentCostBasis;
            costBasis[user] = 0;
        } else {
            costBasisPortion = currentCostBasis * paidAmount / paidBalanceBefore;
            costBasis[user] = currentCostBasis - costBasisPortion;
        }
    }

    function _restoreCostAccounting(address user, uint256 costAmount, uint256 zeroCostAmount) internal {
        if (costAmount == 0 && zeroCostAmount == 0) return;
        costBasis[user] += costAmount;
        zeroCostBalance[user] += zeroCostAmount;
        _emitCostBasis(user);
    }

    function _emitCostBasis(address user) internal {
        emit CostBasisUpdated(user, costBasis[user], balanceOf(user) - zeroCostBalance[user]);
    }

    function _requireInitialized() internal view {
        if (!_tokenInitialized) revert ERC20NotInitialized();
    }
}
