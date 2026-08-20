// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ICurveTable} from "../interfaces/ICurveTable.sol";
import {IGraduationAdapter} from "../interfaces/IGraduationAdapter.sol";

library SeedXProjectRules {
    using Math for uint256;
    using SafeERC20 for IERC20;

    struct ProjectConfig {
        address issuer;
        address platformPayout;
        address stableToken;
        address curveTable;
        address graduationAdapter;
        address altToken;
        string tokenName;
        string tokenSymbol;
        uint256 nodeCount;
        uint256 nodePrice;
        uint256 maxNodesPerAddress;
        uint256 fOpen;
        uint256 nodeSaleDuration;
        uint256 nodeVestingCliffDuration;
        uint256 nodeVestingTotalDuration;
        uint256 governanceVotingPeriod;
        uint256 governanceTimelock;
        uint256 graduationMinTradingDuration;
        uint256 graduationNotice;
        uint256 graduationVolumeWindow;
        uint256 altTokenPerNode;
        uint256 buyFeeRate;
        uint256 sellFeeRate;
        uint256 profitTaxRate;
        uint256 minSingleBuy;
        uint16 feeFloorBps;
        uint16 feeNodeBps;
        uint16 feeIssuerBps;
        uint16 feePlatformBps;
        uint16 taxFloorBps;
        uint16 taxNodeBps;
        uint16 taxIssuerBps;
        uint16 taxPlatformBps;
        bytes32 curveParamsHash;
    }

    struct NodeRewardUser {
        uint256 feeCheckpoint;
        uint256 taxCheckpoint;
        uint128 feeRemainder;
        uint128 taxRemainder;
    }

    struct NodeRewardAccounting {
        mapping(address => NodeRewardUser) users;
    }

    uint256 private constant BPS_DENOMINATOR = 10_000;
    /// @dev Ratchet step bounds, shared with SeedXProject so validation and defaults cannot drift.
    uint16 internal constant RATCHET_THRESHOLD_MIN_BPS = 100;   // 1%
    uint16 internal constant RATCHET_THRESHOLD_MAX_BPS = 2_000; // 20%
    uint256 private constant WAD = 1e18;
    uint256 private constant NODE_REWARD_PRECISION = 1e36;
    uint256 private constant VOLUME_BUCKET_COUNT = 30;
    uint256 private constant VOLUME_BUCKET_SLOTS = VOLUME_BUCKET_COUNT + 1;

    error InvalidConfig();
    error InvalidProposal();
    error AdjustmentTooLarge();
    error InvariantViolation(uint8 invariantId);
    error StableTransferMismatch();

    function validateProjectConfig(ProjectConfig memory config) external view {
        if (
            config.issuer == address(0) || config.platformPayout == address(0) || config.stableToken == address(0)
                || config.curveTable == address(0) || config.graduationAdapter == address(0)
                || bytes(config.tokenName).length == 0 || bytes(config.tokenName).length > 32
                || bytes(config.tokenSymbol).length == 0 || config.nodeCount < 100
                || config.maxNodesPerAddress == 0 || config.maxNodesPerAddress > config.nodeCount
                || config.fOpen == 0 || config.nodeSaleDuration == 0
                || config.nodeVestingCliffDuration == 0
                || config.nodeVestingTotalDuration <= config.nodeVestingCliffDuration
                || config.governanceVotingPeriod == 0 || config.governanceTimelock == 0
                || config.graduationMinTradingDuration == 0 || config.graduationNotice == 0
                || config.graduationVolumeWindow == 0
                || config.buyFeeRate < 100
                || config.buyFeeRate > 50_000 || config.buyFeeRate % 100 != 0 || config.sellFeeRate < 100
                || config.sellFeeRate > 50_000 || config.sellFeeRate % 100 != 0
                || config.profitTaxRate > 300_000 || config.profitTaxRate % 100 != 0
        ) revert InvalidConfig();
        if (
            config.stableToken.code.length == 0 || config.curveTable.code.length == 0
                || config.graduationAdapter.code.length == 0
        ) {
            revert InvalidConfig();
        }
        uint8 stableDecimals = IERC20Metadata(config.stableToken).decimals();
        if (stableDecimals > 18) revert InvalidConfig();
        uint256 stableUnit = 10 ** uint256(stableDecimals);
        if (config.nodePrice < 100 * stableUnit || config.minSingleBuy < stableUnit) revert InvalidConfig();
        uint256 nodeRaiseTarget = 30_000 * stableUnit;
        if (nodeRaiseTarget % config.nodeCount != 0 || config.nodePrice != nodeRaiseTarget / config.nodeCount) {
            revert InvalidConfig();
        }
        if (config.nodePrice.mulDiv(WAD, config.fOpen) == 0) revert InvalidConfig();
        if ((config.altToken == address(0)) != (config.altTokenPerNode == 0)) revert InvalidConfig();
        if (config.altToken == config.stableToken || config.altToken == address(this)) revert InvalidConfig();
        if (config.altToken != address(0) && config.altToken.code.length == 0) revert InvalidConfig();
        _validateFeeSplitAndLpForConfig(
            config.feeFloorBps, config.feeNodeBps, config.feeIssuerBps, config.feePlatformBps
        );
        _validateFeeSplitForConfig(
            config.taxFloorBps, config.taxNodeBps, config.taxIssuerBps, config.taxPlatformBps
        );
    }

    /// @notice theta in bps: the share of the curve's total area that sits under its opening floor.
    /// @dev Read straight off the table so it can never be mis-configured by hand. Evaluated once at
    /// project initialize — the integral walks every table segment and is far too costly per trade.
    function deriveFloorAllocationBps(address curve) external view returns (uint16) {
        uint256 lastIndex = ICurveTable(curve).pointCount() - 1;
        (uint256 endSupply,) = ICurveTable(curve).pointAt(lastIndex);
        uint256 openingFloor = ICurveTable(curve).rawPriceAtSupply(0);
        if (endSupply == 0 || openingFloor == 0) revert InvalidConfig();

        uint256 totalArea = ICurveTable(curve).effectiveAreaBetween(0, endSupply, openingFloor);
        if (totalArea == 0) revert InvalidConfig();

        uint256 floorArea = openingFloor * endSupply / WAD;
        uint256 bps = floorArea * BPS_DENOMINATOR / totalArea;
        if (bps == 0 || bps > BPS_DENOMINATOR) revert InvalidConfig();
        return uint16(bps);
    }

    /// @notice Whether the protocol could still honour `R_cash >= L_cash` at `candidateFloor`.
    /// @dev Mirrors invariant 3 in `checkCoreInvariant`, evaluated at a prospective floor instead of
    /// the stored one, so the ratchet can decline an unaffordable raise rather than revert the trade.
    function isFloorAffordable(
        address curve,
        uint256 supply,
        uint256 totalPledgeDebt,
        uint256 reserveCash,
        uint256 candidateFloor
    ) external view returns (bool) {
        if (supply == 0) return true;
        // Same asset definition as invariant 3: cash plus the pledge receivable.
        return reserveCash + totalPledgeDebt
            >= ICurveTable(curve).effectiveAreaBetween(0, supply, candidateFloor);
    }

    function pullStableExact(address stableToken, address from, uint256 amount) external {
        IERC20 token = IERC20(stableToken);
        uint256 senderBefore = token.balanceOf(from);
        uint256 beforeBalance = token.balanceOf(address(this));
        token.safeTransferFrom(from, address(this), amount);
        uint256 senderAfter = token.balanceOf(from);
        uint256 afterBalance = token.balanceOf(address(this));
        if (
            afterBalance < beforeBalance || afterBalance - beforeBalance != amount
                || senderAfter > senderBefore || senderBefore - senderAfter != amount
        ) revert StableTransferMismatch();
    }

    function pushStableExact(address stableToken, address to, uint256 amount) external {
        IERC20 token = IERC20(stableToken);
        uint256 senderBefore = token.balanceOf(address(this));
        uint256 recipientBefore = token.balanceOf(to);
        token.safeTransfer(to, amount);
        uint256 senderAfter = token.balanceOf(address(this));
        uint256 recipientAfter = token.balanceOf(to);
        if (
            senderAfter > senderBefore || senderBefore - senderAfter != amount || recipientAfter < recipientBefore
                || recipientAfter - recipientBefore != amount
        ) {
            revert StableTransferMismatch();
        }
    }

    function executeGraduationExact(
        address stableToken,
        address adapter,
        uint256 migratedCash,
        uint256 graduationPrice
    ) external returns (bytes32 poolId, address hookOrLock) {
        IERC20 token = IERC20(stableToken);
        uint256 balanceBefore = token.balanceOf(address(this));
        token.forceApprove(adapter, migratedCash);
        (poolId, hookOrLock) = IGraduationAdapter(adapter).graduate(
            address(this), address(this), stableToken, migratedCash, graduationPrice
        );
        token.forceApprove(adapter, 0);
        uint256 balanceAfter = token.balanceOf(address(this));
        if (
            balanceAfter > balanceBefore || balanceBefore - balanceAfter != migratedCash
        ) revert StableTransferMismatch();
        if (poolId == bytes32(0) || hookOrLock == address(0)) revert InvalidConfig();
    }

    function distributeNodeReward(uint256 amount, uint256 supply, uint128 scaledDust)
        external
        pure
        returns (uint256 increment, uint128 nextScaledDust, uint256 distributed)
    {
        if (amount == 0 || supply == 0) return (0, scaledDust, 0);
        increment = amount.mulDiv(NODE_REWARD_PRECISION, supply);
        uint256 remainder = mulmod(amount, NODE_REWARD_PRECISION, supply);
        uint256 wholeDust = remainder / NODE_REWARD_PRECISION;
        uint256 combinedDust = uint256(scaledDust) + remainder % NODE_REWARD_PRECISION;
        wholeDust += combinedDust / NODE_REWARD_PRECISION;
        distributed = amount - wholeDust;
        nextScaledDust = uint128(combinedDust % NODE_REWARD_PRECISION);
    }

    function updateNodeRewards(
        NodeRewardAccounting storage accounting,
        address user,
        uint256 balance,
        uint256 feeAccumulator,
        uint256 taxAccumulator
    )
        external
        returns (uint256 feeAccrued, uint256 taxAccrued)
    {
        NodeRewardUser storage rewards = accounting.users[user];
        uint256 accumulator = feeAccumulator;
        if (accumulator > rewards.feeCheckpoint) {
            uint128 remainder;
            (feeAccrued, remainder) =
                _accrueNodeReward(balance, accumulator - rewards.feeCheckpoint, rewards.feeRemainder);
            rewards.feeCheckpoint = accumulator;
            rewards.feeRemainder = remainder;
        }
        accumulator = taxAccumulator;
        if (accumulator > rewards.taxCheckpoint) {
            uint128 remainder;
            (taxAccrued, remainder) =
                _accrueNodeReward(balance, accumulator - rewards.taxCheckpoint, rewards.taxRemainder);
            rewards.taxCheckpoint = accumulator;
            rewards.taxRemainder = remainder;
        }
    }

    function pendingNodeReward(
        NodeRewardAccounting storage accounting,
        address user,
        uint256 balance,
        uint256 accumulator,
        bool taxReward
    ) external view returns (uint256 pending) {
        NodeRewardUser storage rewards = accounting.users[user];
        uint256 checkpoint = taxReward ? rewards.taxCheckpoint : rewards.feeCheckpoint;
        uint128 remainder = taxReward ? rewards.taxRemainder : rewards.feeRemainder;
        if (accumulator <= checkpoint) return 0;
        (pending,) = _accrueNodeReward(balance, accumulator - checkpoint, remainder);
    }

    function _accrueNodeReward(uint256 balance, uint256 accumulatorDelta, uint128 scaledRemainder)
        private
        pure
        returns (uint256 accrued, uint128 nextScaledRemainder)
    {
        if (balance == 0 || accumulatorDelta == 0) return (0, scaledRemainder);
        accrued = balance.mulDiv(accumulatorDelta, NODE_REWARD_PRECISION);
        uint256 combinedRemainder =
            uint256(scaledRemainder) + mulmod(balance, accumulatorDelta, NODE_REWARD_PRECISION);
        accrued += combinedRemainder / NODE_REWARD_PRECISION;
        nextScaledRemainder = uint128(combinedRemainder % NODE_REWARD_PRECISION);
    }

    event FeePolicyUpdated(
        uint256 buyFeeRate,
        uint256 sellFeeRate,
        uint256 profitTaxRate,
        uint256 floorBps,
        uint256 nodeBps,
        uint256 issuerBps,
        uint256 platformBps
    );

    function emitFeePolicyUpdated(
        uint256 buyFeeRate,
        uint256 sellFeeRate,
        uint256 profitTaxRate,
        uint16 floorBps,
        uint16 nodeBps,
        uint16 issuerBps,
        uint16 platformBps
    ) external {
        emit FeePolicyUpdated(
            buyFeeRate, sellFeeRate, profitTaxRate, floorBps, nodeBps, issuerBps, platformBps
        );
    }

    function validateInitialFeeSplits(
        uint16 feeFloorBps,
        uint16 feeNodeBps,
        uint16 feeIssuerBps,
        uint16 feePlatformBps,
        uint16 taxFloorBps,
        uint16 taxNodeBps,
        uint16 taxIssuerBps,
        uint16 taxPlatformBps
    )
        external
        pure
    {
        _validateFeeSplitAndLpForConfig(feeFloorBps, feeNodeBps, feeIssuerBps, feePlatformBps);
        _validateFeeSplitForConfig(taxFloorBps, taxNodeBps, taxIssuerBps, taxPlatformBps);
    }

    function deriveLpFeeSplit(uint16 feeNodeBps, uint16 feeIssuerBps, uint16 feePlatformBps)
        external
        pure
        returns (uint16 nodeBps, uint16 creatorBps, uint16 platformBps)
    {
        bool valid;
        (nodeBps, creatorBps, platformBps, valid) =
            _deriveLpFeeSplit(feeNodeBps, feeIssuerBps, feePlatformBps);
        if (!valid) revert InvalidProposal();
    }

    function updateRollingVolume(
        uint256 amount,
        uint256 window,
        uint64[VOLUME_BUCKET_SLOTS] storage bucketIds,
        uint256[VOLUME_BUCKET_SLOTS] storage buckets
    ) external returns (uint256) {
        uint256 bucketSize = _volumeBucketSize(window);
        uint256 bucketId = block.timestamp / bucketSize;
        uint256 index = bucketId % VOLUME_BUCKET_SLOTS;
        if (bucketIds[index] != bucketId) {
            bucketIds[index] = uint64(bucketId);
            buckets[index] = 0;
        }
        buckets[index] += amount;
        return _currentRollingVolume(window, bucketIds, buckets);
    }

    function currentRollingVolume(
        uint256 window,
        uint64[VOLUME_BUCKET_SLOTS] storage bucketIds,
        uint256[VOLUME_BUCKET_SLOTS] storage buckets
    ) external view returns (uint256) {
        return _currentRollingVolume(window, bucketIds, buckets);
    }

    function checkCoreInvariant(
        bool skipFloorChecks,
        uint256 tokenSupply,
        uint256 supplyUserTotal,
        uint256 supplyNode,
        uint256 supplyPledged,
        uint256 floorPool,
        uint256 totalPledgeDebt,
        uint256 floorPrice,
        uint256 reserveCash,
        address curveTable
    ) external view {
        if (tokenSupply != supplyUserTotal + supplyNode + supplyPledged) revert InvariantViolation(5);
        if (skipFloorChecks) return;

        // Invariant 2 is measured on every minted token against cash plus the pledge receivable:
        // pledging releases `F * C` of cash and records an equal debt, so the accounted pool and
        // the obligation both stay put and locking collateral cannot move the floor.
        uint256 accountedPool = floorPool + totalPledgeDebt;
        if (tokenSupply > 0 && accountedPool < floorPrice * tokenSupply / WAD) revert InvariantViolation(2);
        // Invariant 4: the floor pool is a designated slice of the reserve, so it cannot exceed it.
        //
        // This replaces the former surplus cap on invariant 2
        // (`floorPool - F*S_red < F*S_red/5 + S_red`), which was unsound in two ways. Its shape was
        // wrong: with a solvency-guarded ratchet the floor legitimately freezes while R1 keeps
        // crediting the pool, so surplus over `F * S_redeemable` is unbounded by design (simulation
        // reaches 665% of it). And its units were incoherent: `F*S_red/WAD` is stable wei while the
        // `+ S_red` term is token wei, ~770x larger at production scale, so the `/5` coefficient it
        // appeared to enforce was never what actually bound the check.
        //
        // `floorPool <= reserveCash` needs no calibration constant and is equality at open, where the
        // node raise fully backs the floor. It carries a dust allowance of one stable wei per whole
        // token: `sell()` releases `floor(tokenIn * F / WAD)` from the pool while fees round up, so a
        // sell that drains the market pool can overshoot zero by a few wei (measured: 129 wei). The
        // allowance absorbs that with ~5 orders of magnitude to spare while staying economically nil.
        if (reserveCash + tokenSupply / WAD < floorPool) revert InvariantViolation(4);
        uint256 liability = tokenSupply == 0
            ? 0
            : ICurveTable(curveTable).effectiveAreaBetween(0, tokenSupply, floorPrice);
        // Assets are cash plus the pledge receivable; the obligation is the whole curve area.
        // Repayment moves value from the receivable to cash, so `unpledge` leaves both sides
        // untouched and can never be blocked. A default is covered too: the collateral stays
        // locked forever, cutting the obligation by at least the debt it secured.
        supplyPledged;
        if (reserveCash + totalPledgeDebt < liability) revert InvariantViolation(3);
        if (supplyPledged * 100 > tokenSupply * 70) revert InvariantViolation(7);
    }

    function validateGovernanceParam(
        uint8 paramId,
        uint256 newValue,
        bool graduated,
        uint256 buyFeeRate,
        uint256 sellFeeRate,
        uint256 profitTaxRate,
        uint16 feeFloorBps,
        uint16 feeIssuerBps,
        uint16 feePlatformBps,
        uint16 taxFloorBps,
        uint16 taxIssuerBps,
        uint16 taxPlatformBps,
        uint16 lpFeeCreatorBps,
        uint16 lpFeePlatformBps,
        uint16 ratchetThresholdBps
    ) external pure {
        if (paramId == 1 || paramId == 2) {
            if (newValue < 100 || newValue > 50_000 || newValue % 100 != 0) revert InvalidProposal();
        } else if (paramId == 3) {
            if (newValue > 300_000 || newValue % 100 != 0) revert InvalidProposal();
        } else if (paramId == 4) {
            if (newValue < 5_000 || newValue > BPS_DENOMINATOR) revert InvalidProposal();
            uint256 fixedBps = uint256(feeIssuerBps) + feePlatformBps;
            if (newValue + fixedBps > BPS_DENOMINATOR) revert InvalidProposal();
            _validateFeeSplitAndLpForProposal(
                uint16(newValue), uint16(BPS_DENOMINATOR - newValue - fixedBps), feeIssuerBps, feePlatformBps
            );
        } else if (paramId == 5 || paramId == 6) {
            if (newValue > 2_500) revert InvalidProposal();
            uint16 issuerBps = paramId == 5 ? uint16(newValue) : feeIssuerBps;
            uint16 platformBps = paramId == 6 ? uint16(newValue) : feePlatformBps;
            uint256 fixedBps = uint256(feeFloorBps) + issuerBps + platformBps;
            if (fixedBps > BPS_DENOMINATOR) revert InvalidProposal();
            _validateFeeSplitAndLpForProposal(
                feeFloorBps, uint16(BPS_DENOMINATOR - fixedBps), issuerBps, platformBps
            );
        } else if (paramId >= 7 && paramId <= 9) {
            uint16 floorBps = paramId == 7 ? uint16(newValue) : taxFloorBps;
            uint16 issuerBps = paramId == 8 ? uint16(newValue) : taxIssuerBps;
            uint16 platformBps = paramId == 9 ? uint16(newValue) : taxPlatformBps;
            if (newValue > BPS_DENOMINATOR || (paramId != 7 && newValue > 2_500)) revert InvalidProposal();
            uint256 fixedBps = uint256(floorBps) + issuerBps + platformBps;
            if (fixedBps > BPS_DENOMINATOR) revert InvalidProposal();
            _validateFeeSplitForProposal(
                floorBps, uint16(BPS_DENOMINATOR - fixedBps), issuerBps, platformBps
            );
        } else if (paramId == 10 || paramId == 11) {
            if (!graduated || newValue > BPS_DENOMINATOR) revert InvalidProposal();
            uint16 creatorBps = paramId == 10 ? uint16(newValue) : lpFeeCreatorBps;
            uint16 platformBps = paramId == 11 ? uint16(newValue) : lpFeePlatformBps;
            if (uint256(creatorBps) + platformBps > BPS_DENOMINATOR) revert InvalidProposal();
            _validateLpFeeSplit(
                uint16(BPS_DENOMINATOR - creatorBps - platformBps), creatorBps, platformBps
            );
        } else if (paramId == 12) {
            // 棘轮阈值：过低则地板被尘埃级余额反复推动，过高则费用流入永远够不到门槛
            if (newValue < RATCHET_THRESHOLD_MIN_BPS || newValue > RATCHET_THRESHOLD_MAX_BPS) {
                revert InvalidProposal();
            }
        } else {
            revert InvalidProposal();
        }
        uint256 currentValue;
        uint256 hardCap;
        if (paramId == 1) (currentValue, hardCap) = (buyFeeRate, 50_000);
        else if (paramId == 2) (currentValue, hardCap) = (sellFeeRate, 50_000);
        else if (paramId == 3) (currentValue, hardCap) = (profitTaxRate, 300_000);
        else if (paramId == 4) (currentValue, hardCap) = (feeFloorBps, BPS_DENOMINATOR);
        else if (paramId == 5) (currentValue, hardCap) = (feeIssuerBps, 2_500);
        else if (paramId == 6) (currentValue, hardCap) = (feePlatformBps, 2_500);
        else if (paramId == 7) (currentValue, hardCap) = (taxFloorBps, BPS_DENOMINATOR);
        else if (paramId == 8) (currentValue, hardCap) = (taxIssuerBps, 2_500);
        else if (paramId == 9) (currentValue, hardCap) = (taxPlatformBps, 2_500);
        else if (paramId == 10) (currentValue, hardCap) = (lpFeeCreatorBps, BPS_DENOMINATOR);
        else if (paramId == 11) (currentValue, hardCap) = (lpFeePlatformBps, BPS_DENOMINATOR);
        else if (paramId == 12) (currentValue, hardCap) = (ratchetThresholdBps, RATCHET_THRESHOLD_MAX_BPS);
        else revert InvalidProposal();

        uint256 maxChange = currentValue == 0 ? hardCap / 100 : currentValue * 20 / 100;
        uint256 change = newValue > currentValue ? newValue - currentValue : currentValue - newValue;
        if (change > maxChange) revert AdjustmentTooLarge();
    }

    function _validateFeeSplitForConfig(uint16 floorBps, uint16 nodeBps, uint16 issuerBps, uint16 platformBps)
        private
        pure
    {
        if (!_isValidFeeSplit(floorBps, nodeBps, issuerBps, platformBps)) revert InvalidConfig();
    }

    function _validateFeeSplitAndLpForConfig(
        uint16 floorBps,
        uint16 nodeBps,
        uint16 issuerBps,
        uint16 platformBps
    ) private pure {
        _validateFeeSplitForConfig(floorBps, nodeBps, issuerBps, platformBps);
        (,,, bool valid) = _deriveLpFeeSplit(nodeBps, issuerBps, platformBps);
        if (!valid) revert InvalidConfig();
    }

    function _validateFeeSplitForProposal(
        uint16 floorBps,
        uint16 nodeBps,
        uint16 issuerBps,
        uint16 platformBps
    ) private pure {
        if (!_isValidFeeSplit(floorBps, nodeBps, issuerBps, platformBps)) revert InvalidProposal();
    }

    function _validateFeeSplitAndLpForProposal(
        uint16 floorBps,
        uint16 nodeBps,
        uint16 issuerBps,
        uint16 platformBps
    ) private pure {
        _validateFeeSplitForProposal(floorBps, nodeBps, issuerBps, platformBps);
        (,,, bool valid) = _deriveLpFeeSplit(nodeBps, issuerBps, platformBps);
        if (!valid) revert InvalidProposal();
    }

    function _validateLpFeeSplit(uint16 nodeBps, uint16 creatorBps, uint16 platformBps) private pure {
        if (!_isValidLpFeeSplit(nodeBps, creatorBps, platformBps)) revert InvalidProposal();
    }

    function _deriveLpFeeSplit(uint16 feeNodeBps, uint16 feeIssuerBps, uint16 feePlatformBps)
        private
        pure
        returns (uint16 nodeBps, uint16 creatorBps, uint16 platformBps, bool valid)
    {
        uint256 nonFloor = uint256(feeNodeBps) + feeIssuerBps + feePlatformBps;
        if (nonFloor == 0) return (0, 0, 0, false);
        nodeBps = uint16(uint256(feeNodeBps) * BPS_DENOMINATOR / nonFloor);
        creatorBps = uint16(uint256(feeIssuerBps) * BPS_DENOMINATOR / nonFloor);
        platformBps = uint16(BPS_DENOMINATOR - nodeBps - creatorBps);
        valid = _isValidLpFeeSplit(nodeBps, creatorBps, platformBps);
    }

    function _isValidFeeSplit(uint16 floorBps, uint16 nodeBps, uint16 issuerBps, uint16 platformBps)
        private
        pure
        returns (bool)
    {
        return uint256(floorBps) + nodeBps + issuerBps + platformBps == BPS_DENOMINATOR
            && floorBps >= 5_000 && uint256(issuerBps) + platformBps <= 2_500;
    }

    function _isValidLpFeeSplit(uint16 nodeBps, uint16 creatorBps, uint16 platformBps)
        private
        pure
        returns (bool)
    {
        return uint256(nodeBps) + creatorBps + platformBps == BPS_DENOMINATOR
            && uint256(creatorBps) + platformBps >= 1_000;
    }

    function _currentRollingVolume(
        uint256 window,
        uint64[VOLUME_BUCKET_SLOTS] storage bucketIds,
        uint256[VOLUME_BUCKET_SLOTS] storage buckets
    ) private view returns (uint256 rollingVolume) {
        uint256 bucketSize = _volumeBucketSize(window);
        uint256 earliest = block.timestamp > window ? block.timestamp - window : 0;
        for (uint256 i = 0; i < VOLUME_BUCKET_SLOTS; i++) {
            uint256 bucketId = bucketIds[i];
            if (bucketId == 0 && buckets[i] == 0) continue;
            uint256 bucketStart = bucketId * bucketSize;
            uint256 bucketEnd = bucketStart + bucketSize;
            if (bucketStart >= earliest) {
                rollingVolume += buckets[i];
            } else if (bucketEnd > earliest) {
                rollingVolume += buckets[i] * (bucketEnd - earliest) / bucketSize;
            }
        }
    }

    function _volumeBucketSize(uint256 window) private pure returns (uint256) {
        uint256 bucketSize = window / VOLUME_BUCKET_COUNT;
        return bucketSize + (window % VOLUME_BUCKET_COUNT == 0 ? 0 : 1);
    }
}
