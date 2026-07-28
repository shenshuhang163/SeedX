// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SeedXERC20} from "../token/SeedXERC20.sol";

contract SeedXERC20Harness is SeedXERC20 {
    constructor() {
        __SeedXERC20_init("SeedX Harness", "SXH");
    }

    function mintWithCostBasis(address to, uint256 amount, uint256 addedCostBasis) external {
        _mintWithCostBasis(to, amount, addedCostBasis);
    }

    function burnWithCostBasis(address from, uint256 amount) external returns (uint256) {
        return _burnWithCostBasis(from, amount);
    }

    function protocolTransferWithoutCostBasis(address from, address to, uint256 amount) external {
        _protocolTransferWithoutCostBasis(from, to, amount);
    }

    function increaseCostBasis(address user, uint256 amount) external {
        _restoreCostAccounting(user, amount, 0);
    }
}
