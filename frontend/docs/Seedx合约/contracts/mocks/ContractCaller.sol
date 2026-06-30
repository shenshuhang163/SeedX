// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract ContractCaller {
    function callTarget(address target, bytes calldata data) external returns (bytes memory result) {
        (bool ok, bytes memory response) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(response, 0x20), mload(response))
            }
        }
        return response;
    }
}
