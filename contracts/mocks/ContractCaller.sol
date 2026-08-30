// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract ContractCaller {
    function callTarget(address target, bytes calldata data) external returns (bytes memory result) {
        return _callTarget(target, data);
    }

    function callTargetTwice(address target, bytes calldata first, bytes calldata second) external {
        _callTarget(target, first);
        _callTarget(target, second);
    }

    function _callTarget(address target, bytes memory data) private returns (bytes memory result) {
        (bool ok, bytes memory response) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(response, 0x20), mload(response))
            }
        }
        return response;
    }
}
