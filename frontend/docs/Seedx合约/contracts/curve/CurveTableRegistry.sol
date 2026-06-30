// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CurveTable} from "./CurveTable.sol";

contract CurveTableRegistry {
    mapping(bytes32 => address) public tableByParamsHash;

    event CurveTableRegistered(bytes32 indexed paramsHash, address indexed table, bool productionTable);

    error CurveTableAlreadyExists();
    error CurveTableNotFound();

    function register(
        bytes32 paramsHash,
        uint256[] calldata supplies,
        uint256[] calldata prices,
        bool productionTable
    ) external returns (address table) {
        if (tableByParamsHash[paramsHash] != address(0)) revert CurveTableAlreadyExists();
        table = address(new CurveTable(paramsHash, supplies, prices, productionTable));
        tableByParamsHash[paramsHash] = table;
        emit CurveTableRegistered(paramsHash, table, productionTable);
    }

    function get(bytes32 paramsHash) external view returns (address table) {
        table = tableByParamsHash[paramsHash];
        if (table == address(0)) revert CurveTableNotFound();
    }
}
