// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ICurveTable} from "../interfaces/ICurveTable.sol";

/// @notice Immutable piecewise-linear AVM curve table.
/// @dev Supplies are token wei, prices are stable-token wei per whole token scaled by 1e18.
contract CurveTable is ICurveTable {
    using Math for uint256;

    uint256 public constant WAD = 1e18;
    uint256 public constant MIN_POINTS = 3;
    uint256 public constant PRODUCTION_MIN_POINTS = 513;

    bytes32 public immutable paramsHash;
    bytes32 public immutable pointsHash;
    bool public immutable productionTable;

    uint256[] private _supplies;
    uint256[] private _prices;

    error InvalidPointCount();
    error NonIncreasingSupply();
    error DecreasingPrice();
    error InvalidAmount();
    error InsufficientSupply();

    constructor(
        bytes32 paramsHash_,
        uint256[] memory supplies_,
        uint256[] memory prices_,
        bool productionTable_
    ) {
        if (supplies_.length != prices_.length || supplies_.length < MIN_POINTS) {
            revert InvalidPointCount();
        }
        if (productionTable_ && supplies_.length < PRODUCTION_MIN_POINTS) {
            revert InvalidPointCount();
        }
        if (supplies_[0] != 0) {
            revert NonIncreasingSupply();
        }

        for (uint256 i = 1; i < supplies_.length; i++) {
            if (supplies_[i] <= supplies_[i - 1]) revert NonIncreasingSupply();
            if (prices_[i] < prices_[i - 1]) revert DecreasingPrice();
        }

        paramsHash = paramsHash_;
        pointsHash = keccak256(abi.encode(supplies_, prices_));
        productionTable = productionTable_;
        _supplies = supplies_;
        _prices = prices_;
    }

    function pointCount() external view returns (uint256) {
        return _supplies.length;
    }

    function pointAt(uint256 index) external view returns (uint256 supply, uint256 price) {
        return (_supplies[index], _prices[index]);
    }

    function rawPriceAtSupply(uint256 supply) public view returns (uint256) {
        (uint256 left, uint256 right) = _segmentForSupply(supply);
        return _rawPriceInSegment(supply, left, right);
    }

    function effectivePriceAtSupply(uint256 supply, uint256 floorPrice) external view returns (uint256) {
        uint256 raw = rawPriceAtSupply(supply);
        return raw > floorPrice ? raw : floorPrice;
    }

    function effectiveAreaBetween(
        uint256 fromSupply,
        uint256 toSupply,
        uint256 floorPrice
    ) public view returns (uint256) {
        if (fromSupply >= toSupply) revert InvalidAmount();
        return _effectiveAreaBetween(fromSupply, toSupply, floorPrice, Math.Rounding.Floor);
    }

    function buyCost(uint256 currentSupply, uint256 tokenAmount, uint256 floorPrice) external view returns (uint256) {
        if (tokenAmount == 0) revert InvalidAmount();
        return _effectiveAreaBetween(currentSupply, currentSupply + tokenAmount, floorPrice, Math.Rounding.Ceil);
    }

    function sellReturn(uint256 currentSupply, uint256 tokenAmount, uint256 floorPrice) external view returns (uint256) {
        if (tokenAmount == 0) revert InvalidAmount();
        if (tokenAmount > currentSupply) revert InsufficientSupply();
        return _effectiveAreaBetween(currentSupply - tokenAmount, currentSupply, floorPrice, Math.Rounding.Floor);
    }

    function tokensForCash(uint256 currentSupply, uint256 cashAmount, uint256 floorPrice) external view returns (uint256) {
        if (cashAmount == 0) return 0;

        uint256 low = 0;
        uint256 high = 1;
        uint256 maxTokenAmount = type(uint256).max - currentSupply;
        while (_effectiveAreaBetween(currentSupply, currentSupply + high, floorPrice, Math.Rounding.Ceil) <= cashAmount) {
            if (high >= maxTokenAmount) {
                return maxTokenAmount;
            }
            if (high > maxTokenAmount / 2) {
                high = maxTokenAmount;
                break;
            }
            high *= 2;
        }

        while (low < high) {
            uint256 mid = (low + high + 1) / 2;
            uint256 cost = _effectiveAreaBetween(currentSupply, currentSupply + mid, floorPrice, Math.Rounding.Ceil);
            if (cost <= cashAmount) {
                low = mid;
            } else {
                high = mid - 1;
            }
        }
        return low;
    }

    function _effectiveAreaBetween(
        uint256 fromSupply,
        uint256 toSupply,
        uint256 floorPrice,
        Math.Rounding rounding
    ) internal view returns (uint256 area) {
        uint256 cursor = fromSupply;
        while (cursor < toSupply) {
            (uint256 left, uint256 right) = _segmentForSupply(cursor);
            uint256 segmentEnd = _supplies[right];
            if (segmentEnd <= cursor) {
                segmentEnd = toSupply;
            } else if (segmentEnd > toSupply) {
                segmentEnd = toSupply;
            }

            area += _effectiveAreaInSegment(cursor, segmentEnd, left, right, floorPrice, rounding);
            cursor = segmentEnd;
        }
    }

    function _segmentForSupply(uint256 supply) internal view returns (uint256 left, uint256 right) {
        uint256 length = _supplies.length;
        if (supply >= _supplies[length - 1]) {
            return (length - 2, length - 1);
        }

        uint256 low = 0;
        uint256 high = length - 1;
        while (low + 1 < high) {
            uint256 mid = (low + high) / 2;
            if (_supplies[mid] <= supply) {
                low = mid;
            } else {
                high = mid;
            }
        }
        return (low, high);
    }

    function _rawPriceInSegment(uint256 supply, uint256 left, uint256 right) internal view returns (uint256) {
        uint256 leftSupply = _supplies[left];
        uint256 rightSupply = _supplies[right];
        uint256 leftPrice = _prices[left];
        uint256 rightPrice = _prices[right];
        if (rightPrice == leftPrice) return leftPrice;

        uint256 slopeNumerator = rightPrice - leftPrice;
        uint256 width = rightSupply - leftSupply;
        uint256 offset = supply - leftSupply;
        return leftPrice + slopeNumerator.mulDiv(offset, width, Math.Rounding.Floor);
    }

    function _effectiveAreaInSegment(
        uint256 fromSupply,
        uint256 toSupply,
        uint256 left,
        uint256 right,
        uint256 floorPrice,
        Math.Rounding rounding
    ) internal view returns (uint256) {
        uint256 startPrice = _rawPriceInSegment(fromSupply, left, right);
        uint256 endPrice = _rawPriceInSegment(toSupply, left, right);

        if (floorPrice <= startPrice) {
            return _trapezoidArea(fromSupply, toSupply, startPrice, endPrice, rounding);
        }
        if (floorPrice >= endPrice) {
            return floorPrice.mulDiv(toSupply - fromSupply, WAD, rounding);
        }

        uint256 cross = _crossSupply(left, right, floorPrice);
        if (cross < fromSupply) cross = fromSupply;
        if (cross > toSupply) cross = toSupply;

        uint256 floorArea = floorPrice.mulDiv(cross - fromSupply, WAD, rounding);
        uint256 curveArea = _trapezoidArea(cross, toSupply, floorPrice, endPrice, rounding);
        return floorArea + curveArea;
    }

    function _trapezoidArea(
        uint256 fromSupply,
        uint256 toSupply,
        uint256 startPrice,
        uint256 endPrice,
        Math.Rounding rounding
    ) internal pure returns (uint256) {
        uint256 width = toSupply - fromSupply;
        return (startPrice + endPrice).mulDiv(width, 2 * WAD, rounding);
    }

    function _crossSupply(uint256 left, uint256 right, uint256 price) internal view returns (uint256) {
        uint256 leftSupply = _supplies[left];
        uint256 rightSupply = _supplies[right];
        uint256 leftPrice = _prices[left];
        uint256 rightPrice = _prices[right];
        if (rightPrice <= leftPrice) return rightSupply;

        return leftSupply + (price - leftPrice).mulDiv(rightSupply - leftSupply, rightPrice - leftPrice, Math.Rounding.Ceil);
    }
}
