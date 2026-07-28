// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockCurveDependency {
    bytes32 public immutable paramsHash;
    bytes32 public immutable pointsHash;
    uint256 public immutable fOpen;

    constructor(bytes32 paramsHash_, bytes32 pointsHash_, uint256 fOpen_) {
        paramsHash = paramsHash_;
        pointsHash = pointsHash_;
        fOpen = fOpen_;
    }

    function productionTable() external pure returns (bool) {
        return false;
    }

    function pointCount() external pure returns (uint256) {
        return 513;
    }

    function rawPriceAtSupply(uint256 supply) external view returns (uint256) {
        return supply == 0 ? fOpen : fOpen * 10;
    }
}

contract MockCurveProxy {
    address private immutable _implementation;

    constructor(address implementation_) {
        _implementation = implementation_;
    }

    fallback() external payable {
        address implementation = _implementation;
        assembly {
            calldatacopy(0, 0, calldatasize())
            let result := delegatecall(gas(), implementation, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            switch result
            case 0 { revert(0, returndatasize()) }
            default { return(0, returndatasize()) }
        }
    }
}
