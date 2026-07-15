// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CurveTable} from "./CurveTable.sol";
import {ChunkedCurveTable} from "./ChunkedCurveTable.sol";
import {ICurveTable} from "../interfaces/ICurveTable.sol";

contract CurveTableRegistry {
    struct Registration {
        bytes32 paramsHash;
        bytes32 pointsHash;
        bytes32 codeHash;
        bool productionTable;
    }

    mapping(bytes32 => address) public tableByParamsHash;
    mapping(bytes32 => address) public tableByCommitment;
    mapping(address => bool) public factoryCreated;
    mapping(address => Registration) public registrations;

    event CurveTableRegistered(bytes32 indexed paramsHash, address indexed table, bool productionTable);
    event CurveTableCommitmentRegistered(
        bytes32 indexed commitment,
        bytes32 indexed paramsHash,
        address indexed table,
        bytes32 pointsHash,
        bytes32 codeHash,
        bool productionTable
    );
    event ProductionCurveCreated(bytes32 indexed paramsHash, address indexed table, address indexed builder);

    error CurveTableAlreadyExists();
    error CurveTableNotFound();
    error InvalidCurveTable();

    function register(
        bytes32 paramsHash,
        uint256[] calldata supplies,
        uint256[] calldata prices,
        bool productionTable
    ) external returns (address table) {
        if (productionTable) revert InvalidCurveTable();
        table = address(new CurveTable(paramsHash, supplies, prices, false));
        factoryCreated[table] = true;
        _register(table, false);
    }

    function createProductionCurve(bytes32 paramsHash, address builder) external returns (address table) {
        table = address(new ChunkedCurveTable(paramsHash, builder));
        factoryCreated[table] = true;
        emit ProductionCurveCreated(paramsHash, table, builder);
    }

    function registerProductionCurve(address table) external {
        if (!factoryCreated[table]) revert InvalidCurveTable();
        ChunkedCurveTable production = ChunkedCurveTable(table);
        if (!production.finalized() || production.pointCount() < production.PRODUCTION_MIN_POINTS()) {
            revert InvalidCurveTable();
        }
        _register(table, true);
    }

    function isRegistered(address table, bytes32 paramsHash, bytes32 pointsHash) external view returns (bool) {
        Registration memory registration = registrations[table];
        return factoryCreated[table] && registration.paramsHash == paramsHash
            && registration.pointsHash == pointsHash && registration.codeHash != bytes32(0)
            && registration.codeHash == table.codehash
            && tableByCommitment[_commitment(paramsHash, pointsHash)] == table;
    }

    function get(bytes32 paramsHash) external view returns (address table) {
        table = tableByParamsHash[paramsHash];
        if (table == address(0)) revert CurveTableNotFound();
    }

    function getByCommitment(bytes32 paramsHash, bytes32 pointsHash) external view returns (address table) {
        table = tableByCommitment[_commitment(paramsHash, pointsHash)];
        if (table == address(0)) revert CurveTableNotFound();
    }

    function commitment(bytes32 paramsHash, bytes32 pointsHash) external pure returns (bytes32) {
        return _commitment(paramsHash, pointsHash);
    }

    function _register(address table, bool productionTable) private {
        ICurveTable curve = ICurveTable(table);
        bytes32 paramsHash = curve.paramsHash();
        bytes32 pointsHash = curve.pointsHash();
        bytes32 codeHash = table.codehash;
        bytes32 curveCommitment = _commitment(paramsHash, pointsHash);
        if (
            paramsHash == bytes32(0) || pointsHash == bytes32(0) || codeHash == bytes32(0)
                || curve.productionTable() != productionTable || tableByCommitment[curveCommitment] != address(0)
                || registrations[table].codeHash != bytes32(0)
        ) revert CurveTableAlreadyExists();

        registrations[table] = Registration({
            paramsHash: paramsHash,
            pointsHash: pointsHash,
            codeHash: codeHash,
            productionTable: productionTable
        });
        tableByCommitment[curveCommitment] = table;
        if (tableByParamsHash[paramsHash] == address(0)) tableByParamsHash[paramsHash] = table;

        emit CurveTableRegistered(paramsHash, table, productionTable);
        emit CurveTableCommitmentRegistered(
            curveCommitment, paramsHash, table, pointsHash, codeHash, productionTable
        );
    }

    function _commitment(bytes32 paramsHash, bytes32 pointsHash) private pure returns (bytes32) {
        return keccak256(abi.encode(paramsHash, pointsHash));
    }
}
