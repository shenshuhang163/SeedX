// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MockReentrantAltToken is ERC20 {
    address public callbackTarget;
    bytes public callbackData;
    bool public callbackEnabled;
    bool public callbackAttempted;
    bool public callbackSucceeded;
    bytes4 public callbackError;
    bool private _insideCallback;

    constructor() ERC20("Mock Reentrant Alt", "MRALT") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function configureCallback(address target, bytes calldata data, bool enabled) external {
        callbackTarget = target;
        callbackData = data;
        callbackEnabled = enabled;
    }

    function approveExternal(address token, address spender, uint256 amount) external {
        IERC20(token).approve(spender, amount);
    }

    function approveSelf(address spender, uint256 amount) external {
        _approve(address(this), spender, amount);
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        bool transferred = super.transferFrom(from, to, value);
        if (callbackEnabled && !_insideCallback && msg.sender == callbackTarget) {
            _insideCallback = true;
            callbackAttempted = true;
            bytes memory result;
            (callbackSucceeded, result) = callbackTarget.call(callbackData);
            if (!callbackSucceeded && result.length >= 4) {
                bytes4 selector;
                assembly ("memory-safe") {
                    selector := mload(add(result, 0x20))
                }
                callbackError = selector;
            }
            _insideCallback = false;
        }
        return transferred;
    }
}
