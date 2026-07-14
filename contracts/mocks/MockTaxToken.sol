// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockTaxToken is ERC20 {
    uint256 public immutable feeBps;
    bool public immutable senderPaysExtra;

    constructor(uint256 feeBps_, bool senderPaysExtra_) ERC20("Mock Tax Token", "MTAX") {
        feeBps = feeBps_;
        senderPaysExtra = senderPaysExtra_;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from == address(0) || to == address(0) || feeBps == 0) {
            super._update(from, to, value);
            return;
        }

        uint256 fee = value * feeBps / 10_000;
        if (senderPaysExtra) {
            super._update(from, to, value);
            super._update(from, address(0), fee);
        } else {
            super._update(from, to, value - fee);
            super._update(from, address(0), fee);
        }
    }
}
