// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockFiveDecimalToken is ERC20 {
    constructor() ERC20("Mock Five Decimal", "M5") {}

    function decimals() public pure override returns (uint8) {
        return 5;
    }
}
