// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockEightDecimalToken is ERC20 {
    constructor() ERC20("Mock Eight Decimal", "M8") {}

    function decimals() public pure override returns (uint8) {
        return 8;
    }
}
