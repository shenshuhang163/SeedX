// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ICurveTable {
    function WAD() external pure returns (uint256);
    function paramsHash() external view returns (bytes32);
    function pointsHash() external view returns (bytes32);
    function productionTable() external view returns (bool);
    function pointCount() external view returns (uint256);
    function pointAt(uint256 index) external view returns (uint256 supply, uint256 price);
    function rawPriceAtSupply(uint256 supply) external view returns (uint256);
    function effectivePriceAtSupply(uint256 supply, uint256 floorPrice) external view returns (uint256);
    function effectiveAreaBetween(uint256 fromSupply, uint256 toSupply, uint256 floorPrice) external view returns (uint256);
    function buyCost(uint256 currentSupply, uint256 tokenAmount, uint256 floorPrice) external view returns (uint256);
    function sellReturn(uint256 currentSupply, uint256 tokenAmount, uint256 floorPrice) external view returns (uint256);
    function tokensForCash(uint256 currentSupply, uint256 cashAmount, uint256 floorPrice) external view returns (uint256);
}
