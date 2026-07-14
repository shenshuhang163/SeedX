// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract ConstructorCaller {
    constructor(address target, bytes memory data) {
        (bool ok, bytes memory response) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(response, 0x20), mload(response))
            }
        }
    }
}
