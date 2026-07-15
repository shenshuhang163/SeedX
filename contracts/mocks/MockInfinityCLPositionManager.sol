// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {InfinityPoolKey, InfinityModifyLiquidityParams} from "../interfaces/IPancakeInfinity.sol";
import {MockPermit2} from "./MockPermit2.sol";
import {MockInfinityCLPoolManager} from "./MockInfinityCLPoolManager.sol";
import {InfinityCLMath} from "../libraries/InfinityCLMath.sol";

contract MockInfinityCLPositionManager {
    struct Position {
        address owner;
        InfinityPoolKey key;
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
    }

    address public immutable clPoolManager;
    MockPermit2 public immutable permit2;
    uint256 public nextTokenId = 1;
    mapping(uint256 => Position) private _positions;
    mapping(uint256 => uint256) public fee0;
    mapping(uint256 => uint256) public fee1;
    bool public reportWrongOwner;
    bool public reportZeroLiquidity;
    uint256 public transferReduction;
    bool public pullExtraWei;
    uint160 public observedPermit2Allowance;
    uint256 public observedTokenAllowance;

    constructor(address poolManager_, address permit2_) {
        clPoolManager = poolManager_;
        permit2 = MockPermit2(permit2_);
    }

    function ownerOf(uint256 tokenId) external view returns (address) {
        if (reportWrongOwner) return address(0);
        return _positions[tokenId].owner;
    }

    function getPositionLiquidity(uint256 tokenId) external view returns (uint128) {
        if (reportZeroLiquidity) return 0;
        return _positions[tokenId].liquidity;
    }

    function configureFaults(bool wrongOwner, bool zeroLiquidity, uint256 reduction) external {
        reportWrongOwner = wrongOwner;
        reportZeroLiquidity = zeroLiquidity;
        transferReduction = reduction;
    }

    function setPullExtraWei(bool enabled) external {
        pullExtraWei = enabled;
    }

    function position(uint256 tokenId)
        external
        view
        returns (address owner, int24 tickLower, int24 tickUpper, uint128 liquidity)
    {
        Position storage stored = _positions[tokenId];
        return (stored.owner, stored.tickLower, stored.tickUpper, stored.liquidity);
    }

    function setFees(uint256 tokenId, uint256 amount0, uint256 amount1) external {
        Position storage stored = _positions[tokenId];
        if (amount0 > 0) require(IERC20(stored.key.currency0).transferFrom(msg.sender, address(this), amount0));
        if (amount1 > 0) require(IERC20(stored.key.currency1).transferFrom(msg.sender, address(this), amount1));
        fee0[tokenId] += amount0;
        fee1[tokenId] += amount1;
    }

    function modifyLiquidities(bytes calldata payload, uint256) external {
        (bytes memory actions, bytes[] memory params) = abi.decode(payload, (bytes, bytes[]));
        if (uint8(actions[0]) == 0x02) {
            _mint(params[0]);
        } else if (uint8(actions[0]) == 0x01) {
            _collect(params[0]);
        } else {
            revert("unsupported action");
        }
    }

    function _mint(bytes memory encoded) private {
        (
            InfinityPoolKey memory key,
            int24 tickLower,
            int24 tickUpper,
            uint256 liquidity,
            uint128 amount0Max,
            uint128 amount1Max,
            address owner,
            bytes memory hookData
        ) = abi.decode(encoded, (InfinityPoolKey, int24, int24, uint256, uint128, uint128, address, bytes));
        uint256 tokenId = nextTokenId++;
        MockInfinityCLPoolManager(clPoolManager).callBeforeAdd(
            address(this),
            key,
            InfinityModifyLiquidityParams({
                tickLower: tickLower,
                tickUpper: tickUpper,
                liquidityDelta: int256(liquidity),
                salt: bytes32(tokenId)
            })
        );
        uint160 sqrtLower = InfinityCLMath.sqrtRatioAtTick(tickLower);
        uint160 sqrtUpper = InfinityCLMath.sqrtRatioAtTick(tickUpper);
        uint256 amount = amount0Max > 0
            ? InfinityCLMath.amount0ForLiquidityRoundingUp(sqrtLower, sqrtUpper, uint128(liquidity))
            : InfinityCLMath.amount1ForLiquidityRoundingUp(sqrtLower, sqrtUpper, uint128(liquidity));
        require(amount <= (amount0Max > 0 ? amount0Max : amount1Max), "max exceeded");
        require(amount > transferReduction, "reduction too large");
        amount -= transferReduction;
        address token = amount0Max > 0 ? key.currency0 : key.currency1;
        observedPermit2Allowance = permit2.allowance(msg.sender, token, address(this));
        observedTokenAllowance = IERC20(token).allowance(msg.sender, address(permit2));
        permit2.transferFrom(msg.sender, address(this), uint160(amount + (pullExtraWei ? 1 : 0)), token);
        _positions[tokenId] = Position({
            owner: owner,
            key: key,
            tickLower: tickLower,
            tickUpper: tickUpper,
            liquidity: uint128(liquidity)
        });
        hookData;
    }

    function _collect(bytes memory encoded) private {
        (uint256 tokenId, uint256 liquidity,,,) = abi.decode(encoded, (uint256, uint256, uint128, uint128, bytes));
        Position storage stored = _positions[tokenId];
        require(stored.owner == msg.sender, "not owner");
        MockInfinityCLPoolManager(clPoolManager).callBeforeRemove(
            address(this),
            stored.key,
            InfinityModifyLiquidityParams({
                tickLower: stored.tickLower,
                tickUpper: stored.tickUpper,
                liquidityDelta: -int256(liquidity),
                salt: bytes32(tokenId)
            })
        );
        uint256 amount0 = fee0[tokenId];
        uint256 amount1 = fee1[tokenId];
        fee0[tokenId] = 0;
        fee1[tokenId] = 0;
        if (amount0 > 0) require(IERC20(stored.key.currency0).transfer(msg.sender, amount0));
        if (amount1 > 0) require(IERC20(stored.key.currency1).transfer(msg.sender, amount1));
    }
}
