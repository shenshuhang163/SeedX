// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockToggleToken is ERC20 {
    bool public balanceReadsDisabled;

    constructor() ERC20("Mock Toggle Token", "MTOGGLE") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setBalanceReadsDisabled(bool disabled) external {
        balanceReadsDisabled = disabled;
    }

    function balanceOf(address account) public view override returns (uint256) {
        if (balanceReadsDisabled) revert("balance disabled");
        return super.balanceOf(account);
    }
}
