// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ICurveTable} from "../interfaces/ICurveTable.sol";

contract ChunkedCurveTable is ICurveTable {
    using Math for uint256;

    uint256 public constant WAD = 1e18;
    uint256 public constant PRODUCTION_MIN_POINTS = 513;

    bytes32 public immutable paramsHash;
    bytes32 public pointsHash;
    address public immutable owner;
    bool public finalized;
    bool public immutable productionTable = true;

    uint256[] private _supplies;
    uint256[] private _prices;

    error Unauthorized();
    error Finalized();
    error NotFinalized();
    error InvalidPointCount();
    error NonIncreasingSupply();
    error DecreasingPrice();
    error InvalidAmount();
    error InsufficientSupply();

    constructor(bytes32 paramsHash_, address owner_) {
        if (paramsHash_ == bytes32(0) || owner_ == address(0)) revert InvalidAmount();
        paramsHash = paramsHash_;
        owner = owner_;
    }

    function appendPoints(uint256[] calldata supplies, uint256[] calldata prices) external {
        if (msg.sender != owner) revert Unauthorized();
        if (finalized) revert Finalized();
        if (supplies.length != prices.length || supplies.length == 0) revert InvalidPointCount();

        uint256 length = _supplies.length;
        if (length == 0) {
            if (supplies[0] != 0) revert NonIncreasingSupply();
        } else {
            if (supplies[0] <= _supplies[length - 1]) revert NonIncreasingSupply();
            if (prices[0] < _prices[length - 1]) revert DecreasingPrice();
        }

        for (uint256 i = 1; i < supplies.length; i++) {
            if (supplies[i] <= supplies[i - 1]) revert NonIncreasingSupply();
            if (prices[i] < prices[i - 1]) revert DecreasingPrice();
        }

        for (uint256 i = 0; i < supplies.length; i++) {
            _supplies.push(supplies[i]);
            _prices.push(prices[i]);
        }
    }

    function finalize() external {
        if (msg.sender != owner) revert Unauthorized();
        if (finalized) revert Finalized();
        if (_supplies.length < PRODUCTION_MIN_POINTS) revert InvalidPointCount();
        pointsHash = keccak256(abi.encode(_supplies, _prices));
        finalized = true;
    }

    function pointCount() external view returns (uint256) {
        return _supplies.length;
    }

    function pointAt(uint256 index) external view returns (uint256 supply, uint256 price) {
        return (_supplies[index], _prices[index]);
    }

    function rawPriceAtSupply(uint256 supply) public view returns (uint256) {
        if (!finalized) revert NotFinalized();
        (uint256 left, uint256 right) = _segmentForSupply(supply);
        return _rawPriceInSegment(supply, left, right);
    }

    function effectivePriceAtSupply(uint256 supply, uint256 floorPrice) external view returns (uint256) {
        uint256 raw = rawPriceAtSupply(supply);
        return raw > floorPrice ? raw : floorPrice;
    }

    function effectiveAreaBetween(uint256 fromSupply, uint256 toSupply, uint256 floorPrice)
        public
        view
        returns (uint256)
    {
        if (!finalized) revert NotFinalized();
        if (fromSupply >= toSupply) revert InvalidAmount();
        return _effectiveAreaBetween(fromSupply, toSupply, floorPrice, Math.Rounding.Floor);
    }

    function buyCost(uint256 currentSupply, uint256 tokenAmount, uint256 floorPrice) external view returns (uint256) {
        if (!finalized) revert NotFinalized();
        if (tokenAmount == 0) revert InvalidAmount();
        return _effectiveAreaBetween(currentSupply, currentSupply + tokenAmount, floorPrice, Math.Rounding.Ceil);
    }

    function sellReturn(uint256 currentSupply, uint256 tokenAmount, uint256 floorPrice) external view returns (uint256) {
        if (!finalized) revert NotFinalized();
        if (tokenAmount == 0) revert InvalidAmount();
        if (tokenAmount > currentSupply) revert InsufficientSupply();
        return _effectiveAreaBetween(currentSupply - tokenAmount, currentSupply, floorPrice, Math.Rounding.Floor);
    }

    function tokensForCash(uint256 currentSupply, uint256 cashAmount, uint256 floorPrice) external view returns (uint256) {
        if (!finalized) revert NotFinalized();
        if (cashAmount == 0) return 0;

        uint256 maxTokenAmount = type(uint256).max - currentSupply;
        if (maxTokenAmount == 0) return 0;

        uint256 cursor = currentSupply;
        uint256 remainingCash = cashAmount;
        uint256 length = _supplies.length;
        (uint256 left, uint256 right) = _segmentForSupply(cursor);

        // Consume complete segments once, preserving buyCost's per-segment ceil rounding,
        // then binary-search only the first segment that the remaining cash cannot cover.
        while (true) {
            uint256 segmentEnd = _supplies[right];
            if (segmentEnd <= cursor) {
                uint256 tailAmount = _maxAffordableTailAmount(
                    cursor,
                    type(uint256).max - cursor,
                    remainingCash,
                    left,
                    right,
                    floorPrice
                );
                return cursor - currentSupply + tailAmount;
            }

            (bool segmentCostFits, uint256 segmentCost) = _tryEffectiveAreaInSegment(
                cursor,
                segmentEnd,
                left,
                right,
                floorPrice
            );
            if (!segmentCostFits || segmentCost > remainingCash) {
                return _maxAffordableEndInSegment(
                    cursor,
                    segmentEnd,
                    remainingCash,
                    left,
                    right,
                    floorPrice
                ) - currentSupply;
            }

            remainingCash -= segmentCost;
            cursor = segmentEnd;
            if (right < length - 1) {
                left = right;
                right++;
            }
        }
        revert InvalidAmount();
    }

    function _maxAffordableTailAmount(
        uint256 fromSupply,
        uint256 maxAmount,
        uint256 cashAmount,
        uint256 left,
        uint256 right,
        uint256 floorPrice
    ) internal view returns (uint256) {
        if (maxAmount == 0) return 0;

        (bool rawPriceFits, uint256 rawPrice) = _tryRawPriceInSegment(fromSupply, left, right);
        if (!rawPriceFits) return 0;
        uint256 effectivePrice = rawPrice > floorPrice ? rawPrice : floorPrice;
        if (effectivePrice == 0) return maxAmount;

        // Effective prices are nondecreasing, so the constant start price gives a safe upper bound.
        uint256 constantPriceBound = _constantPriceTokenBound(cashAmount, effectivePrice, maxAmount);
        uint256 highAmount = constantPriceBound < maxAmount ? constantPriceBound + 1 : maxAmount;
        uint256 endSupply = fromSupply + highAmount;
        return _maxAffordableEndInSegment(
            fromSupply,
            endSupply,
            cashAmount,
            left,
            right,
            floorPrice
        ) - fromSupply;
    }

    function _constantPriceTokenBound(uint256 cashAmount, uint256 price, uint256 cap)
        internal
        pure
        returns (uint256)
    {
        // Split the quotient so cashAmount * WAD never has to fit in uint256.
        uint256 wholeTokens = cashAmount / price;
        if (wholeTokens > cap / WAD) return cap;

        uint256 base = wholeTokens * WAD;
        uint256 fractional = (cashAmount % price).mulDiv(WAD, price, Math.Rounding.Floor);
        uint256 remaining = cap - base;
        return fractional >= remaining ? cap : base + fractional;
    }

    function _maxAffordableEndInSegment(
        uint256 fromSupply,
        uint256 toSupply,
        uint256 cashAmount,
        uint256 left,
        uint256 right,
        uint256 floorPrice
    ) internal view returns (uint256) {
        uint256 low = fromSupply;
        uint256 high = toSupply;
        while (low < high) {
            uint256 mid = low + (high - low + 1) / 2;
            (bool costFits, uint256 cost) = _tryEffectiveAreaInSegment(
                fromSupply,
                mid,
                left,
                right,
                floorPrice
            );
            if (costFits && cost <= cashAmount) low = mid;
            else high = mid - 1;
        }
        return low;
    }

    /// @dev Returns false when the exact ceil-rounded area is larger than uint256.
    ///      An unrepresentable cost is unaffordable for every uint256 cash input.
    function _tryEffectiveAreaInSegment(
        uint256 fromSupply,
        uint256 toSupply,
        uint256 left,
        uint256 right,
        uint256 floorPrice
    ) internal view returns (bool fits, uint256 area) {
        if (fromSupply == toSupply) return (true, 0);

        (bool startFits, uint256 startPrice) = _tryRawPriceInSegment(fromSupply, left, right);
        if (!startFits) return (false, 0);
        (bool endFits, uint256 endPrice) = _tryRawPriceInSegment(toSupply, left, right);
        if (!endFits) return (false, 0);

        if (floorPrice <= startPrice) {
            return _tryTrapezoidArea(fromSupply, toSupply, startPrice, endPrice);
        }
        if (floorPrice >= endPrice) {
            return _tryMulDivCeil(floorPrice, toSupply - fromSupply, WAD);
        }

        uint256 cross = _crossSupply(left, right, floorPrice);
        if (cross < fromSupply) cross = fromSupply;
        if (cross > toSupply) cross = toSupply;

        (bool floorFits, uint256 floorArea) = _tryMulDivCeil(floorPrice, cross - fromSupply, WAD);
        if (!floorFits) return (false, 0);
        (bool curveFits, uint256 curveArea) = _tryTrapezoidArea(cross, toSupply, floorPrice, endPrice);
        if (!curveFits) return (false, 0);
        return Math.tryAdd(floorArea, curveArea);
    }

    function _tryTrapezoidArea(
        uint256 fromSupply,
        uint256 toSupply,
        uint256 startPrice,
        uint256 endPrice
    ) internal pure returns (bool fits, uint256 area) {
        uint256 width = toSupply - fromSupply;
        uint256 denominator = 2 * WAD;

        (bool startFits, uint256 startQuotient, uint256 startRemainder) =
            _tryMulDivFloorWithRemainder(startPrice, width, denominator);
        if (!startFits) return (false, 0);
        (bool endFits, uint256 endQuotient, uint256 endRemainder) =
            _tryMulDivFloorWithRemainder(endPrice, width, denominator);
        if (!endFits) return (false, 0);

        (bool quotientFits, uint256 quotient) = Math.tryAdd(startQuotient, endQuotient);
        if (!quotientFits) return (false, 0);

        uint256 remainder = startRemainder + endRemainder;
        uint256 roundedRemainder = remainder == 0 ? 0 : (remainder - 1) / denominator + 1;
        return Math.tryAdd(quotient, roundedRemainder);
    }

    function _tryMulDivCeil(uint256 x, uint256 y, uint256 denominator)
        internal
        pure
        returns (bool fits, uint256 result)
    {
        (bool quotientFits, uint256 quotient, uint256 remainder) =
            _tryMulDivFloorWithRemainder(x, y, denominator);
        if (!quotientFits) return (false, 0);
        if (remainder == 0) return (true, quotient);
        return Math.tryAdd(quotient, 1);
    }

    function _tryMulDivFloorWithRemainder(uint256 x, uint256 y, uint256 denominator)
        internal
        pure
        returns (bool fits, uint256 quotient, uint256 remainder)
    {
        if (denominator == 0) return (false, 0, 0);
        (uint256 high,) = Math.mul512(x, y);
        if (high >= denominator) return (false, 0, 0);
        quotient = x.mulDiv(y, denominator, Math.Rounding.Floor);
        remainder = mulmod(x, y, denominator);
        return (true, quotient, remainder);
    }

    function _tryRawPriceInSegment(uint256 supply, uint256 left, uint256 right)
        internal
        view
        returns (bool fits, uint256 price)
    {
        uint256 leftSupply = _supplies[left];
        uint256 rightSupply = _supplies[right];
        uint256 leftPrice = _prices[left];
        uint256 rightPrice = _prices[right];
        if (rightPrice == leftPrice) return (true, leftPrice);

        (bool slopeFits, uint256 increment,) = _tryMulDivFloorWithRemainder(
            rightPrice - leftPrice,
            supply - leftSupply,
            rightSupply - leftSupply
        );
        if (!slopeFits) return (false, 0);
        return Math.tryAdd(leftPrice, increment);
    }

    function _effectiveAreaBetween(uint256 fromSupply, uint256 toSupply, uint256 floorPrice, Math.Rounding rounding)
        internal
        view
        returns (uint256 area)
    {
        uint256 cursor = fromSupply;
        uint256 length = _supplies.length;
        (uint256 left, uint256 right) = _segmentForSupply(cursor);
        while (cursor < toSupply) {
            uint256 segmentEnd = _supplies[right];
            if (segmentEnd <= cursor || segmentEnd > toSupply) segmentEnd = toSupply;
            area += _effectiveAreaInSegment(cursor, segmentEnd, left, right, floorPrice, rounding);
            cursor = segmentEnd;
            if (cursor < toSupply && right < length - 1) {
                left = right;
                right++;
            }
        }
    }

    function _segmentForSupply(uint256 supply) internal view returns (uint256 left, uint256 right) {
        uint256 length = _supplies.length;
        if (supply >= _supplies[length - 1]) return (length - 2, length - 1);

        uint256 low = 0;
        uint256 high = length - 1;
        while (low + 1 < high) {
            uint256 mid = (low + high) / 2;
            if (_supplies[mid] <= supply) low = mid;
            else high = mid;
        }
        return (low, high);
    }

    function _rawPriceInSegment(uint256 supply, uint256 left, uint256 right) internal view returns (uint256) {
        uint256 leftSupply = _supplies[left];
        uint256 rightSupply = _supplies[right];
        uint256 leftPrice = _prices[left];
        uint256 rightPrice = _prices[right];
        if (rightPrice == leftPrice) return leftPrice;
        return leftPrice + (rightPrice - leftPrice).mulDiv(supply - leftSupply, rightSupply - leftSupply, Math.Rounding.Floor);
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
        if (floorPrice <= startPrice) return _trapezoidArea(fromSupply, toSupply, startPrice, endPrice, rounding);
        if (floorPrice >= endPrice) return floorPrice.mulDiv(toSupply - fromSupply, WAD, rounding);

        uint256 cross = _crossSupply(left, right, floorPrice);
        if (cross < fromSupply) cross = fromSupply;
        if (cross > toSupply) cross = toSupply;
        return floorPrice.mulDiv(cross - fromSupply, WAD, rounding)
            + _trapezoidArea(cross, toSupply, floorPrice, endPrice, rounding);
    }

    function _trapezoidArea(uint256 fromSupply, uint256 toSupply, uint256 startPrice, uint256 endPrice, Math.Rounding rounding)
        internal
        pure
        returns (uint256)
    {
        return (startPrice + endPrice).mulDiv(toSupply - fromSupply, 2 * WAD, rounding);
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
