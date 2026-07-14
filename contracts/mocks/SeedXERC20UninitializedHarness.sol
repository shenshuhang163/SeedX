// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SeedXERC20} from "../token/SeedXERC20.sol";

contract SeedXERC20UninitializedHarness is SeedXERC20 {
    function initialize(string calldata name_, string calldata symbol_) external {
        __SeedXERC20_init(name_, symbol_);
    }

    function rawMint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function rawBurn(address from, uint256 amount) external {
        _burn(from, amount);
    }
}
