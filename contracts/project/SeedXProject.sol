// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ICurveTable} from "../interfaces/ICurveTable.sol";
import {IGraduationAdapter} from "../interfaces/IGraduationAdapter.sol";
import {SeedXERC20} from "../token/SeedXERC20.sol";
import {SeedXProjectRules} from "../libraries/SeedXProjectRules.sol";

contract SeedXProject is SeedXERC20 {
    using SafeERC20 for IERC20;
    using Math for uint256;

    uint256 private constant WAD = 1e18;
    uint256 private constant RATE_DENOMINATOR = 1e6;
    uint256 private constant BPS_DENOMINATOR = 10_000;
    /// @dev Ratchet step is now governance-tunable (R2). Bounds keep it meaningful yet safe:
    /// too low and the floor churns on dust, too high and fee inflow can never clear the bar.
    uint16 private constant RATCHET_THRESHOLD_DEFAULT_BPS = 200; // 2%
    uint256 private constant VOLUME_BUCKET_COUNT = 30;
    uint256 private constant VOLUME_BUCKET_SLOTS = VOLUME_BUCKET_COUNT + 1;

    enum ProjectState {
        NodeSale,
        LaunchFailed,
        Trading,
        Graduating,
        Graduated
    }

    struct NodeInfo {
        uint256 totalLocked;
        uint256 claimed;
        uint256 lockStart;
        bool isPresaleNode;
    }

    struct Proposal {
        address proposer;
        uint8 paramId;
        uint256 newValue;
        uint256 voteStartTime;
        uint256 voteEndTime;
        uint256 snapshotTotalVotingPower;
        uint256 yesVotes;
        uint256 noVotes;
        uint256 queuedTime;
        bool tallied;
        bool executed;
    }

    address public issuer;
    address public platformPayout;
    IERC20 public stableToken;
    address public curveTable;
    IGraduationAdapter public graduationAdapter;
    IERC20 public altToken;
    bytes32 public curveParamsHash;

    ProjectState public projectState;
    uint256 public nodeCount;
    uint256 public nodePrice;
    uint256 public nodeTarget;
    uint256 public nodeTokenUnit;
    uint256 public nodeSaleDeadline;
    uint256 public maxNodesPerAddress;
    uint256 private _nodeVestingCliffDuration;
    uint256 private _nodeVestingTotalDuration;
    uint256 public altTokenPerNode;
    uint256 public buyFeeRate;
    uint256 public sellFeeRate;
    uint256 public profitTaxRate;
    uint256 public minSingleBuy;
    uint16 public feeFloorBps;
    uint16 public feeNodeBps;
    uint16 public feeIssuerBps;
    uint16 public feePlatformBps;
    uint16 private taxFloorBps;
    uint16 private taxNodeBps;
    uint16 private taxIssuerBps;
    uint16 private taxPlatformBps;

    uint256 public nodeSold;
    uint256 public presaleLockStart;
    uint256 public floorPrice;
    uint256 public currentPrice;
    /// @notice Ratchet step in bps: the floor only moves once the pool is this far above it.
    uint16 public ratchetThresholdBps;
    /// @notice Share of net buy proceeds routed to the floor pool, in bps (R1).
    /// @dev Derived once at initialize from the curve's own geometry:
    /// `floorAllocationBps = pf * x_last / area(0, x_last, pf)` — the fraction of the curve's
    /// total area that lies under the opening floor. Constant per curve, never set by hand.
    uint16 public floorAllocationBps;
    uint256 public floorPool;
    uint256 public reserveCash;
    uint256 public supplyNode;
    uint256 public supplyUserTotal;
    uint256 public supplyPledged;
    uint256 private _accFeePerNode;
    uint256 private _accTaxPerNode;
    uint128 private _nodeFeeScaledDust;
    uint128 private _nodeTaxScaledDust;
    SeedXProjectRules.NodeRewardAccounting private _nodeRewardAccounting;
    uint256 public nextProposalId;
    uint64 public nodeVotingEpoch;
    uint256 public tradingStartedAt;
    uint256 public volume30d;
    uint256 public graduationAnnounceTime;
    uint256 public governanceVotingPeriod;
    uint256 public governanceTimelock;
    uint256 private graduationMinTradingDuration;
    uint256 private graduationNotice;
    uint256 private graduationVolumeWindow;
    uint256 private graduationTurnoverThresholdBps;
    bytes32 public graduatedPoolId;
    address public graduationHookOrLock;
    uint16 private lpFeeNodeBps;
    uint16 private lpFeeCreatorBps;
    uint16 private lpFeePlatformBps;

    mapping(address => uint256) public nodeSoldBy;
    mapping(address => NodeInfo) public nodes;
    mapping(address => uint256) public altTokenLocked;
    mapping(address => uint256) public altTokenClaimed;
    uint256 private totalAltTokenLocked;
    uint256 private totalAltTokenClaimed;
    mapping(address => uint256) public nodeCostBasisTotal;
    mapping(address => uint256) public nodeCostBasisClaimed;
    mapping(address => uint256) private _nodeZeroCostTotal;
    mapping(address => uint256) private _claimableFees;
    mapping(address => uint256) private _claimableTaxes;
    mapping(address => uint256) private _pledgedAmount;
    mapping(address => uint256) private _pledgeDebt;
    mapping(address => uint256) private _pledgeCostBasis;
    mapping(address => uint256) private _pledgeZeroCostBalance;
    mapping(address => uint256) private _voteLockedUntil;
    mapping(address => uint64) private _nodeEligibilityEpoch;
    uint256 public totalPledgeDebt;
    uint256[VOLUME_BUCKET_SLOTS] private _volumeBuckets;
    uint64[VOLUME_BUCKET_SLOTS] private _volumeBucketIds;
    mapping(uint256 => Proposal) public proposals;
    mapping(uint256 => mapping(address => bool)) public proposalVoted;
    mapping(uint256 => mapping(address => bool)) public proposalSupport;
    mapping(uint256 => mapping(address => uint256)) public proposalVoteWeight;
    mapping(uint256 => uint64) public proposalSnapshotNodeEpoch;
    bytes32 private _curveCodeHash;
    bytes32 private _graduationAdapterCodeHash;
    uint256 private _nodeSubscriptionStatus;

    event NodeSubscribed(address indexed user, uint256 nodes, uint256 usdtAmount, uint256 tokenAmount, uint256 altTokenAmount);
    event TradingStarted(uint256 floorPrice, uint256 nodeSupply, uint256 floorPool, uint256 reserveCash);
    event LaunchFailed(uint256 timestamp);
    event RefundClaimed(address indexed user, uint256 usdtAmount, uint256 altTokenAmount);
    event AltTokenClaimed(address indexed user, uint256 amount);
    event NodeLocked(address indexed user, uint256 amount);
    event UnlockedClaimed(address indexed user, uint256 tokenAmount, uint256 altTokenAmount);
    event Buy(address indexed buyer, uint256 cashIn, uint256 tokenOut, uint256 fee, uint256 floorPrice, uint256 currentPrice, uint256 totalSupply, uint256 floorPool, uint256 reserveCash);
    event Sell(address indexed seller, uint256 tokenIn, uint256 cashOut, uint256 fee, uint256 profitTax, uint256 floorPrice, uint256 currentPrice, uint256 totalSupply, uint256 floorPool, uint256 reserveCash);
    event ProfitTaxCharged(address indexed seller, uint256 gross, uint256 costBasisPortion, uint256 profit, uint256 tax, uint256 floorPart, uint256 nodePart, uint256 issuerPart, uint256 platformPart);
    event FloorRatchet(uint256 oldFloorPrice, uint256 newFloorPrice, uint256 floorPool, uint256 totalSupplyAtRatchet);
    event FloorRatchetSkipped(uint256 floorPrice, uint256 candidateFloorPrice, uint256 floorPool, uint256 totalSupplyAtRatchet);
    /// @notice Emitted when a sell reclassifies a temporary floor-pool accounting excess as reserve.
    /// @param excess Amount removed from floorPool, in the stable token's smallest unit, for this sell.
    event FloorPoolReconciled(uint256 excess);
    event RatchetThresholdUpdated(uint16 oldThresholdBps, uint16 newThresholdBps);
    event PledgeCreated(address indexed user, uint256 pledgedToken, uint256 boughtToken, uint256 borrowed, uint256 userPay, uint256 floorPrice);
    event Unpledged(address indexed user, uint256 tokenAmount, uint256 unlockCost, uint256 floorPrice);
    event FeesClaimed(address indexed user, uint256 amount);
    event TaxesClaimed(address indexed user, uint256 amount);
    event ProposalCreated(uint256 indexed proposalId, address indexed proposer, uint8 paramId, uint256 newValue, uint256 voteStartTime, uint256 voteEndTime, uint256 snapshotTotalVotingPower);
    event VoteCast(uint256 indexed proposalId, address indexed voter, bool support, uint256 weight);
    event ProposalTallied(uint256 indexed proposalId, bool passed, uint256 yesVotes, uint256 noVotes, uint256 queuedTime);
    event ProposalExecuted(uint256 indexed proposalId, uint8 paramId, uint256 newValue, uint256 executedAt);
    event FeePolicyUpdated(uint256 buyFeeRate, uint256 sellFeeRate, uint256 profitTaxRate, uint256 floorBps, uint256 nodeBps, uint256 issuerBps, uint256 platformBps);
    event GraduationAnnounced(address indexed caller, uint256 announceTime, uint256 executableAt, uint256 volume30d, uint256 turnoverRate);
    event GraduationCancelled(address indexed caller);
    event GraduationExecuted(bytes32 indexed poolId, uint256 graduationPrice, uint256 migratedCash, uint256 pledgedBurned);
    event ExternalPoolMigrationCreated(bytes32 indexed poolId, address indexed adapter, address hookOrLock, uint256 stableAmount, uint256 tokenAmount);
    event LPFeeDistributed(uint256 burnedTokens, uint256 distributedUsdt, uint256 nodePart, uint256 creatorPart, uint256 platformPart);

    error ZeroAddress();
    error InvalidConfig();
    error InvalidState();
    error NodeSaleEnded();
    error InvalidNodeAmount();
    error NodeSoldOut();
    error PerAddressNodeLimit();
    error NoRefundAvailable();
    error AltTokenReceivedTooLittle();
    error InvalidTradeAmount();
    error SlippageExceeded();
    error InsufficientReserve();
    error InvariantViolation(uint8 invariantId);
    error AltTokenTransferMismatch();
    error NothingToClaim();
    error InvalidPledgeAmount();
    error SelfPayTooLow();
    error ExistingNode();
    error NodeAmountTooSmall();
    error NotFullNode();
    error InvalidProposal();
    error VotingClosed();
    error VotingStillActive();
    error NoVotingPower();
    error ProposalNotPassed();
    error TimelockNotReady();
    error AdjustmentTooLarge();
    error GraduationNotReady();
    error StableTransferMismatch();
    error Unauthorized();

    modifier nonReentrantNodeSubscription() {
        if (_nodeSubscriptionStatus == 2) revert InvalidConfig();
        _nodeSubscriptionStatus = 2;
        _;
        _nodeSubscriptionStatus = 1;
    }

    function initialize(SeedXProjectRules.ProjectConfig memory config) external {
        SeedXProjectRules.validateProjectConfig(config);
        __SeedXERC20_init(config.tokenName, config.tokenSymbol);

        issuer = config.issuer;
        platformPayout = config.platformPayout;
        stableToken = IERC20(config.stableToken);
        curveTable = config.curveTable;
        graduationAdapter = IGraduationAdapter(config.graduationAdapter);
        _curveCodeHash = config.curveTable.codehash;
        _graduationAdapterCodeHash = config.graduationAdapter.codehash;
        _assertCodeHash(config.curveTable, _curveCodeHash);
        _assertCodeHash(config.graduationAdapter, _graduationAdapterCodeHash);
        altToken = IERC20(config.altToken);
        curveParamsHash = config.curveParamsHash;
        nodeCount = config.nodeCount;
        nodePrice = config.nodePrice;
        nodeTarget = config.nodeCount * config.nodePrice;
        nodeTokenUnit = config.nodePrice.mulDiv(WAD, config.fOpen);
        ratchetThresholdBps = RATCHET_THRESHOLD_DEFAULT_BPS;
        floorAllocationBps = SeedXProjectRules.deriveFloorAllocationBps(config.curveTable);
        nodeSaleDeadline = block.timestamp + config.nodeSaleDuration;
        maxNodesPerAddress = config.maxNodesPerAddress;
        _nodeVestingCliffDuration = config.nodeVestingCliffDuration;
        _nodeVestingTotalDuration = config.nodeVestingTotalDuration;
        governanceVotingPeriod = config.governanceVotingPeriod;
        governanceTimelock = config.governanceTimelock;
        graduationMinTradingDuration = config.graduationMinTradingDuration;
        graduationNotice = config.graduationNotice;
        graduationVolumeWindow = config.graduationVolumeWindow;
        graduationTurnoverThresholdBps = config.graduationTurnoverThresholdBps;
        altTokenPerNode = config.altTokenPerNode;
        buyFeeRate = config.buyFeeRate;
        sellFeeRate = config.sellFeeRate;
        profitTaxRate = config.profitTaxRate;
        minSingleBuy = config.minSingleBuy;
        feeFloorBps = config.feeFloorBps;
        feeNodeBps = config.feeNodeBps;
        feeIssuerBps = config.feeIssuerBps;
        feePlatformBps = config.feePlatformBps;
        taxFloorBps = config.taxFloorBps;
        taxNodeBps = config.taxNodeBps;
        taxIssuerBps = config.taxIssuerBps;
        taxPlatformBps = config.taxPlatformBps;
        projectState = ProjectState.NodeSale;
    }

    function subscribeNode(uint256 amount) external nonReentrantNodeSubscription {
        if (projectState != ProjectState.NodeSale) revert InvalidState();
        if (block.timestamp > nodeSaleDeadline) revert NodeSaleEnded();
        if (amount == 0 || amount > 100) revert InvalidNodeAmount();
        if (nodeSold + amount > nodeCount) revert NodeSoldOut();

        if (nodeSoldBy[msg.sender] + amount > maxNodesPerAddress) revert PerAddressNodeLimit();

        uint256 usdtAmount = amount * nodePrice;
        _pullStable(msg.sender, usdtAmount);

        uint256 altAmount = 0;
        if (address(altToken) != address(0)) {
            uint256 requestedAltAmount = amount * altTokenPerNode;
            uint256 beforeBalance = altToken.balanceOf(address(this));
            altToken.safeTransferFrom(msg.sender, address(this), requestedAltAmount);
            altAmount = altToken.balanceOf(address(this)) - beforeBalance;
            if (altAmount == 0) revert AltTokenReceivedTooLittle();
            altTokenLocked[msg.sender] += altAmount;
            totalAltTokenLocked += altAmount;
        }

        uint256 tokenAmount = amount * nodeTokenUnit;
        nodeSold += amount;
        if (nodeSoldBy[msg.sender] == 0) {
            _nodeEligibilityEpoch[msg.sender] = ++nodeVotingEpoch;
        }
        nodeSoldBy[msg.sender] += amount;

        NodeInfo storage info = nodes[msg.sender];
        info.totalLocked += tokenAmount;
        info.isPresaleNode = true;
        nodeCostBasisTotal[msg.sender] += usdtAmount;

        emit NodeSubscribed(msg.sender, amount, usdtAmount, tokenAmount, altAmount);

        if (nodeSold == nodeCount) {
            _finalizeNodeSale();
        }
    }

    function markLaunchFailed() external {
        if (projectState != ProjectState.NodeSale) revert InvalidState();
        if (block.timestamp <= nodeSaleDeadline || nodeSold == nodeCount) revert InvalidState();
        projectState = ProjectState.LaunchFailed;
        emit LaunchFailed(block.timestamp);
    }

    function claimRefund() external {
        if (projectState != ProjectState.LaunchFailed) revert InvalidState();
        uint256 sold = nodeSoldBy[msg.sender];
        if (sold == 0) revert NoRefundAvailable();

        nodeSoldBy[msg.sender] = 0;
        uint256 usdtAmount = sold * nodePrice;

        NodeInfo storage info = nodes[msg.sender];
        info.totalLocked = 0;
        info.claimed = 0;
        info.lockStart = 0;
        info.isPresaleNode = false;
        nodeCostBasisTotal[msg.sender] = 0;
        nodeCostBasisClaimed[msg.sender] = 0;
        _nodeZeroCostTotal[msg.sender] = 0;

        _pushStable(msg.sender, usdtAmount);
        emit RefundClaimed(msg.sender, usdtAmount, 0);
    }

    function buy(uint256 cashIn, uint256 minTokenOut) external {
        if (projectState != ProjectState.Trading) revert InvalidState();
        if (cashIn < minSingleBuy) revert InvalidTradeAmount();

        uint256 fTx = floorPrice;
        uint256 fee = _ceilMul(cashIn, buyFeeRate);
        uint256 net = cashIn - fee;
        uint256 supplyBefore = totalSupply();
        _assertCodeHash(curveTable, _curveCodeHash);
        uint256 tokenOut = ICurveTable(curveTable).tokensForCash(supplyBefore, net, fTx);
        if (tokenOut == 0) revert InvalidTradeAmount();
        if (tokenOut < minTokenOut) revert SlippageExceeded();

        _pullStable(msg.sender, cashIn);

        (uint256 floorPart, uint256 nodePart, uint256 issuerPart, uint256 platformPart) = _splitFeeAmount(fee);
        uint256 nodeDistributed = _distributeNodeFees(nodePart);
        floorPool +=
            _floorAllocation(net, supplyBefore, tokenOut, fTx) + floorPart + nodePart - nodeDistributed;
        _claimableFees[issuer] += issuerPart;
        _claimableFees[platformPayout] += platformPart;
        reserveCash += cashIn - nodeDistributed - issuerPart - platformPart;

        supplyUserTotal += tokenOut;
        _mintWithCostBasis(msg.sender, tokenOut, cashIn);
        _syncPrice();
        _ratchet();

        emit Buy(msg.sender, cashIn, tokenOut, fee, floorPrice, currentPrice, totalSupply(), floorPool, reserveCash);
        _updateVolume(cashIn);
        _checkCoreInvariant();
    }

    function sell(uint256 tokenIn, uint256 minCashOut) external {
        if (projectState != ProjectState.Trading) revert InvalidState();
        if (tokenIn == 0 || tokenIn > balanceOf(msg.sender)) revert InvalidTradeAmount();
        uint256 supplyBefore = totalSupply();

        uint256 fTx = floorPrice;
        _assertCodeHash(curveTable, _curveCodeHash);
        uint256 gross = ICurveTable(curveTable).sellReturn(supplyBefore, tokenIn, fTx);
        uint256 fee = _ceilMul(gross, sellFeeRate);
        uint256 consumedCostBasis = _burnWithCostBasis(msg.sender, tokenIn);
        uint256 profit = gross > consumedCostBasis ? gross - consumedCostBasis : 0;
        uint256 tax = _ceilMul(profit, profitTaxRate);
        if (gross < fee + tax) revert InvalidTradeAmount();

        uint256 cashOut = gross - fee - tax;
        if (cashOut < minCashOut) revert SlippageExceeded();
        if (cashOut > reserveCash) revert InsufficientReserve();

        supplyUserTotal -= tokenIn;

        (uint256 feeFloorPart, uint256 feeNodePart, uint256 feeIssuerPart, uint256 feePlatformPart) = _splitFeeAmount(fee);
        (uint256 taxFloorPart, uint256 taxNodePart, uint256 taxIssuerPart, uint256 taxPlatformPart) = _splitTaxAmount(tax);

        uint256 floorRelease = _floorCommitment(supplyBefore, fTx)
            - _floorCommitment(supplyBefore - tokenIn, fTx);
        floorPool = floorPool > floorRelease ? floorPool - floorRelease : 0;
        floorPool += feeFloorPart + taxFloorPart;
        uint256 feeNodeDistributed = _distributeNodeFees(feeNodePart);
        uint256 taxNodeDistributed = _distributeNodeTaxes(taxNodePart);
        floorPool += feeNodePart - feeNodeDistributed + taxNodePart - taxNodeDistributed;
        _claimableFees[issuer] += feeIssuerPart;
        _claimableFees[platformPayout] += feePlatformPart;
        _claimableTaxes[issuer] += taxIssuerPart;
        _claimableTaxes[platformPayout] += taxPlatformPart;

        uint256 nonReserveParts = feeNodeDistributed + feeIssuerPart + feePlatformPart + taxNodeDistributed
            + taxIssuerPart + taxPlatformPart;
        if (reserveCash < cashOut + nonReserveParts) revert InsufficientReserve();
        reserveCash -= cashOut + nonReserveParts;
        _reconcileFloorPool(fTx);
        _pushStable(msg.sender, cashOut);

        _syncPrice();
        _ratchet();

        emit Sell(msg.sender, tokenIn, cashOut, fee, tax, floorPrice, currentPrice, totalSupply(), floorPool, reserveCash);
        emit ProfitTaxCharged(msg.sender, gross, consumedCostBasis, profit, tax, taxFloorPart, taxNodePart, taxIssuerPart, taxPlatformPart);
        _updateVolume(gross);
        _checkCoreInvariant();
    }

    /// @dev CurveTable integrates each call from floor-quantised endpoint prices. The resulting
    /// trapezoids are not additive when buys and sells partition the same interval at different
    /// boundaries. Separately, a ratchet quantises `floorPool * WAD / supply` to an integer price.
    /// Either mechanism can leave floorPool temporarily above cash after a sell, and neither is
    /// bounded by point count or transaction count while supply is uncapped. This is therefore an
    /// explicit asset reclassification, not a rounding tolerance: first prove I2 and I3 against
    /// cash plus pledge receivables, then restore strict I4 and emit the exact per-sell amount.
    function _reconcileFloorPool(uint256 fTx) internal {
        if (floorPool > reserveCash) {
            uint256 excess = floorPool - reserveCash;
            uint256 supplyAfter = totalSupply();
            uint256 committedFloor = _floorCommitment(supplyAfter, fTx);
            if (reserveCash < committedFloor && totalPledgeDebt < committedFloor - reserveCash) {
                revert InvariantViolation(2);
            }
            uint256 liability = supplyAfter == 0
                ? 0
                : ICurveTable(curveTable).effectiveAreaBetween(0, supplyAfter, fTx);
            if (reserveCash < liability && totalPledgeDebt < liability - reserveCash) {
                revert InvariantViolation(3);
            }
            floorPool = reserveCash;
            emit FloorPoolReconciled(excess);
        }
    }

    function pledgeBuy(uint256 pledgeToken, uint256 buyToken, uint256 maxUserPay) external {
        if (projectState != ProjectState.Trading) revert InvalidState();
        if (pledgeToken == 0 || buyToken == 0 || pledgeToken > balanceOf(msg.sender) || pledgeToken > buyToken) {
            revert InvalidPledgeAmount();
        }

        uint256 fTx = floorPrice;
        uint256 supplyBefore = totalSupply();
        _assertCodeHash(curveTable, _curveCodeHash);
        uint256 curveCost = ICurveTable(curveTable).buyCost(supplyBefore, buyToken, fTx);
        uint256 fee = _ceilMul(curveCost, buyFeeRate);
        uint256 borrowLimit = pledgeToken.mulDiv(fTx, WAD);
        uint256 borrowed = borrowLimit < curveCost ? borrowLimit : curveCost;
        uint256 userPay = curveCost - borrowed + fee;
        if (userPay < curveCost * 20 / 100) revert SelfPayTooLow();
        if (userPay > maxUserPay) revert SlippageExceeded();
        if (curveCost + fee < minSingleBuy) revert InvalidTradeAmount();

        _pullStable(msg.sender, userPay);
        (uint256 pledgedCost, uint256 pledgedZeroCost) = _consumeCostAccounting(msg.sender, pledgeToken);
        _protocolTransferWithoutCostBasis(msg.sender, address(this), pledgeToken);
        _emitCostBasis(msg.sender);

        _pledgedAmount[msg.sender] += pledgeToken;
        _pledgeDebt[msg.sender] += borrowed;
        _pledgeCostBasis[msg.sender] += pledgedCost;
        _pledgeZeroCostBalance[msg.sender] += pledgedZeroCost;
        totalPledgeDebt += borrowed;
        supplyUserTotal -= pledgeToken;
        supplyPledged += pledgeToken;

        (uint256 floorPart, uint256 nodePart, uint256 issuerPart, uint256 platformPart) = _splitFeeAmount(fee);

        if (borrowed > floorPool) revert InsufficientReserve();
        floorPool -= borrowed;
        uint256 nodeDistributed = _distributeNodeFees(nodePart);
        // R1 applies to every mint path. `curveCost` is pledge-buy's analogue of `net` in buy():
        // both are the curve-side cost of the tokens being minted.
        floorPool += _floorAllocation(curveCost, supplyBefore, buyToken, fTx)
            + floorPart + nodePart - nodeDistributed;
        _claimableFees[issuer] += issuerPart;
        _claimableFees[platformPayout] += platformPart;
        reserveCash += userPay - nodeDistributed - issuerPart - platformPart;

        supplyUserTotal += buyToken;
        _mintWithCostBasis(msg.sender, buyToken, userPay - fee);

        uint256 finalSupply = totalSupply();
        uint256 maxPledged;
        unchecked {
            maxPledged = finalSupply / 10 * 7 + finalSupply % 10 * 7 / 10;
        }
        if (supplyPledged > maxPledged) revert InvalidPledgeAmount();

        _syncPrice();
        _ratchet();
        emit PledgeCreated(msg.sender, pledgeToken, buyToken, borrowed, userPay, fTx);
        _updateVolume(curveCost);
        _checkCoreInvariant();
    }

    function unpledge(uint256 tokenAmount) external {
        if (projectState != ProjectState.Trading && projectState != ProjectState.Graduating) revert InvalidState();
        uint256 userPledged = _pledgedAmount[msg.sender];
        if (tokenAmount == 0 || tokenAmount > userPledged) revert InvalidPledgeAmount();

        uint256 unlockCost = _pledgeDebt[msg.sender].mulDiv(tokenAmount, userPledged, Math.Rounding.Ceil);
        uint256 userPledgeCost = _pledgeCostBasis[msg.sender];
        uint256 userPledgeZeroCost = _pledgeZeroCostBalance[msg.sender];
        uint256 restoredZeroCost = tokenAmount < userPledgeZeroCost ? tokenAmount : userPledgeZeroCost;
        uint256 restoredPaid = tokenAmount - restoredZeroCost;
        uint256 userPledgePaid = userPledged - userPledgeZeroCost;
        uint256 restoredCost = restoredPaid == 0
            ? 0
            : restoredPaid == userPledgePaid
                ? userPledgeCost
                : userPledgeCost.mulDiv(restoredPaid, userPledgePaid);
        uint256 fTx = floorPrice;

        _pullStable(msg.sender, unlockCost);

        _pledgedAmount[msg.sender] = userPledged - tokenAmount;
        _pledgeDebt[msg.sender] -= unlockCost;
        _pledgeCostBasis[msg.sender] = userPledgeCost - restoredCost;
        _pledgeZeroCostBalance[msg.sender] = userPledgeZeroCost - restoredZeroCost;
        totalPledgeDebt -= unlockCost;
        supplyPledged -= tokenAmount;
        supplyUserTotal += tokenAmount;
        // Repayment converts the receivable back into cash; the accounted floor pool is unchanged.
        floorPool += unlockCost;
        reserveCash += unlockCost;

        _protocolTransferWithoutCostBasis(address(this), msg.sender, tokenAmount);
        _restoreCostAccounting(msg.sender, restoredCost, restoredZeroCost);

        emit Unpledged(msg.sender, tokenAmount, unlockCost, fTx);
        _checkCoreInvariant();
    }

    function pledgePosition(address user)
        external
        view
        returns (uint256 amount, uint256 debt, uint256 costBasis)
    {
        if (projectState == ProjectState.Graduated) return (0, 0, 0);
        return (_pledgedAmount[user], _pledgeDebt[user], _pledgeCostBasis[user]);
    }

    function vestingConfig()
        external
        view
        returns (uint256 nodeVestingCliffDuration, uint256 nodeVestingTotalDuration)
    {
        return (_nodeVestingCliffDuration, _nodeVestingTotalDuration);
    }

    function graduationConfig()
        external
        view
        returns (
            uint256 minTradingDuration,
            uint256 notice,
            uint256 volumeWindow,
            uint256 turnoverThresholdBps
        )
    {
        return (
            graduationMinTradingDuration,
            graduationNotice,
            graduationVolumeWindow,
            graduationTurnoverThresholdBps
        );
    }

    function taxPolicy()
        external
        view
        returns (uint16 floorBps, uint16 nodeBps, uint16 issuerBps, uint16 platformBps)
    {
        return (taxFloorBps, taxNodeBps, taxIssuerBps, taxPlatformBps);
    }

    function claimFees() external {
        _updateNodeRewards(msg.sender);
        uint256 amount = _claimableFees[msg.sender];
        if (amount == 0) revert NothingToClaim();
        _claimableFees[msg.sender] = 0;
        _pushStable(msg.sender, amount);
        emit FeesClaimed(msg.sender, amount);
    }

    function claimTaxes() external {
        _updateNodeRewards(msg.sender);
        uint256 amount = _claimableTaxes[msg.sender];
        if (amount == 0) revert NothingToClaim();
        _claimableTaxes[msg.sender] = 0;
        _pushStable(msg.sender, amount);
        emit TaxesClaimed(msg.sender, amount);
    }

    function claimableFees(address user) external view returns (uint256) {
        return _claimableFees[user] + SeedXProjectRules.pendingNodeReward(
            _nodeRewardAccounting, user, _nodeUnreleased(user), _accFeePerNode, false
        );
    }

    function claimableTaxes(address user) external view returns (uint256) {
        return _claimableTaxes[user] + SeedXProjectRules.pendingNodeReward(
            _nodeRewardAccounting, user, _nodeUnreleased(user), _accTaxPerNode, true
        );
    }

    function lockNode(uint256 amount) external {
        if (projectState != ProjectState.Trading && projectState != ProjectState.Graduated) revert InvalidState();
        if (amount < nodeTokenUnit) revert NodeAmountTooSmall();
        if (
            _nodeUnreleased(msg.sender) > 0 || altTokenClaimed[msg.sender] < altTokenLocked[msg.sender]
        ) revert ExistingNode();
        if (amount > balanceOf(msg.sender)) revert InvalidTradeAmount();
        _updateNodeRewards(msg.sender);

        (uint256 lockedCost, uint256 lockedZeroCost) = _consumeCostAccounting(msg.sender, amount);
        _protocolTransferWithoutCostBasis(msg.sender, address(this), amount);
        _emitCostBasis(msg.sender);
        supplyUserTotal -= amount;
        supplyNode += amount;
        _nodeEligibilityEpoch[msg.sender] = ++nodeVotingEpoch;

        NodeInfo storage info = nodes[msg.sender];
        info.totalLocked = amount;
        info.claimed = 0;
        info.lockStart = block.timestamp;
        info.isPresaleNode = false;
        nodeCostBasisTotal[msg.sender] = lockedCost;
        nodeCostBasisClaimed[msg.sender] = 0;
        _nodeZeroCostTotal[msg.sender] = lockedZeroCost;
        emit NodeLocked(msg.sender, amount);
        _checkCoreInvariant();
    }

    function claimUnlocked() external {
        if (block.timestamp < _voteLockedUntil[msg.sender]) revert VotingStillActive();
        uint256 claimable = claimableUnlocked(msg.sender);
        if (claimable == 0) revert NothingToClaim();

        _updateNodeRewards(msg.sender);

        NodeInfo storage info = nodes[msg.sender];
        info.claimed += claimable;
        supplyNode -= claimable;
        supplyUserTotal += claimable;

        (uint256 releasedCostBasis, uint256 releasedZeroCost) = _claimNodeCostAccounting(msg.sender, claimable);
        _protocolTransferWithoutCostBasis(address(this), msg.sender, claimable);
        _restoreCostAccounting(msg.sender, releasedCostBasis, releasedZeroCost);

        emit UnlockedClaimed(msg.sender, claimable, 0);
        _checkCoreInvariant();
    }

    function claimableUnlocked(address user) public view returns (uint256) {
        NodeInfo storage info = nodes[user];
        uint256 vested = _vestedNodeAmount(user);
        if (vested <= info.claimed) return 0;
        return vested - info.claimed;
    }

    function claimableAltToken(address user) public view returns (uint256) {
        if (address(altToken) == address(0)) return 0;
        if (projectState == ProjectState.LaunchFailed) {
            return altTokenLocked[user] - altTokenClaimed[user];
        }
        NodeInfo storage info = nodes[user];
        if (info.totalLocked == 0 || altTokenLocked[user] == 0) return 0;
        uint256 vested = _vestedNodeAmount(user);
        uint256 cumulative = altTokenLocked[user].mulDiv(vested, info.totalLocked);
        if (cumulative <= altTokenClaimed[user]) return 0;
        return cumulative - altTokenClaimed[user];
    }

    function claimAltToken() external {
        uint256 amount = claimableAltToken(msg.sender);
        if (amount == 0) revert NothingToClaim();
        altTokenClaimed[msg.sender] += amount;
        totalAltTokenClaimed += amount;
        _transferAltToken(msg.sender, amount);
        emit AltTokenClaimed(msg.sender, amount);
    }

    function createProposal(uint8 paramId, uint256 newValue) external returns (uint256 proposalId) {
        if (projectState != ProjectState.Trading && projectState != ProjectState.Graduated) revert InvalidState();
        if (!_isFullNode(msg.sender)) revert NotFullNode();
        _validateGovernanceParam(paramId, newValue);

        proposalId = ++nextProposalId;
        Proposal storage proposal = proposals[proposalId];
        proposal.proposer = msg.sender;
        proposal.paramId = paramId;
        proposal.newValue = newValue;
        proposal.voteStartTime = block.timestamp;
        proposal.voteEndTime = block.timestamp + governanceVotingPeriod;
        proposal.snapshotTotalVotingPower = supplyNode;
        proposalSnapshotNodeEpoch[proposalId] = nodeVotingEpoch;

        emit ProposalCreated(
            proposalId,
            msg.sender,
            paramId,
            newValue,
            proposal.voteStartTime,
            proposal.voteEndTime,
            proposal.snapshotTotalVotingPower
        );
    }

    function vote(uint256 proposalId, bool support) external {
        Proposal storage proposal = proposals[proposalId];
        if (proposal.proposer == address(0) || proposal.executed || proposal.tallied) revert InvalidProposal();
        if (block.timestamp >= proposal.voteEndTime) revert VotingClosed();

        if (_nodeEligibilityEpoch[msg.sender] > proposalSnapshotNodeEpoch[proposalId]) revert NoVotingPower();
        uint256 weight = _nodeUnreleased(msg.sender);
        if (weight == 0) revert NoVotingPower();

        if (proposalVoted[proposalId][msg.sender]) {
            uint256 previousWeight = proposalVoteWeight[proposalId][msg.sender];
            if (proposalSupport[proposalId][msg.sender]) {
                proposal.yesVotes -= previousWeight;
            } else {
                proposal.noVotes -= previousWeight;
            }
        } else {
            proposalVoted[proposalId][msg.sender] = true;
        }

        proposalSupport[proposalId][msg.sender] = support;
        proposalVoteWeight[proposalId][msg.sender] = weight;
        if (_voteLockedUntil[msg.sender] < proposal.voteEndTime) {
            _voteLockedUntil[msg.sender] = proposal.voteEndTime;
        }
        if (support) {
            proposal.yesVotes += weight;
        } else {
            proposal.noVotes += weight;
        }

        emit VoteCast(proposalId, msg.sender, support, weight);
    }

    function tallyVotes(uint256 proposalId) external {
        Proposal storage proposal = proposals[proposalId];
        if (proposal.proposer == address(0) || proposal.executed || proposal.tallied) revert InvalidProposal();
        if (block.timestamp < proposal.voteEndTime) revert VotingStillActive();

        bool passed = proposal.snapshotTotalVotingPower > 0
            && proposal.yesVotes * BPS_DENOMINATOR >= proposal.snapshotTotalVotingPower * 5_100;
        proposal.tallied = true;
        if (passed) {
            proposal.queuedTime = block.timestamp;
        }
        emit ProposalTallied(proposalId, passed, proposal.yesVotes, proposal.noVotes, proposal.queuedTime);
    }

    function executeProposal(uint256 proposalId) external {
        Proposal storage proposal = proposals[proposalId];
        if (proposal.proposer == address(0) || proposal.executed || !proposal.tallied) revert InvalidProposal();
        if (proposal.queuedTime == 0) revert ProposalNotPassed();
        if (block.timestamp < proposal.queuedTime + governanceTimelock) revert TimelockNotReady();

        uint64 split = _validateGovernanceParam(proposal.paramId, proposal.newValue);
        _applyGovernanceParam(proposal.paramId, proposal.newValue, split);
        proposal.executed = true;

        emit ProposalExecuted(proposalId, proposal.paramId, proposal.newValue, block.timestamp);
    }

    function triggerGraduation() external {
        if (msg.sender != issuer) revert Unauthorized();
        if (projectState != ProjectState.Trading) revert InvalidState();
        if (block.timestamp < tradingStartedAt + graduationMinTradingDuration) revert GraduationNotReady();

        uint256 totalValue = totalSupply() * currentPrice / WAD;
        volume30d = SeedXProjectRules.currentRollingVolume(
            graduationVolumeWindow, _volumeBucketIds, _volumeBuckets
        );
        uint256 turnoverRate = totalValue == 0 ? 0 : volume30d * BPS_DENOMINATOR / totalValue;
        if (turnoverRate >= graduationTurnoverThresholdBps) revert GraduationNotReady();

        (lpFeeNodeBps, lpFeeCreatorBps, lpFeePlatformBps) =
            SeedXProjectRules.deriveLpFeeSplit(feeNodeBps, feeIssuerBps, feePlatformBps);
        projectState = ProjectState.Graduating;
        graduationAnnounceTime = block.timestamp;
        emit GraduationAnnounced(msg.sender, block.timestamp, block.timestamp + graduationNotice, volume30d, turnoverRate);
    }

    function cancelGraduation() external {
        if (msg.sender != issuer) revert Unauthorized();
        if (projectState != ProjectState.Graduating) revert InvalidState();

        graduationAnnounceTime = 0;
        projectState = ProjectState.Trading;
        emit GraduationCancelled(msg.sender);
    }

    function executeGraduation() external {
        if (projectState != ProjectState.Graduating) revert InvalidState();
        if (block.timestamp < graduationAnnounceTime + graduationNotice) revert GraduationNotReady();
        _assertCodeHash(address(graduationAdapter), _graduationAdapterCodeHash);

        uint256 pledgedBurned = supplyPledged;
        if (pledgedBurned > 0) {
            _burn(address(this), pledgedBurned);
        }
        supplyPledged = 0;
        totalPledgeDebt = 0;

        uint256 migratedCash = reserveCash;
        uint256 graduationPrice = currentPrice;
        reserveCash = 0;
        floorPool = 0;

        (bytes32 poolId, address hookOrLock) = SeedXProjectRules.executeGraduationExact(
            address(stableToken),
            address(graduationAdapter),
            migratedCash,
            graduationPrice
        );
        graduatedPoolId = poolId;
        graduationHookOrLock = hookOrLock;
        projectState = ProjectState.Graduated;

        emit ExternalPoolMigrationCreated(poolId, address(graduationAdapter), hookOrLock, migratedCash, 0);
        emit GraduationExecuted(poolId, graduationPrice, migratedCash, pledgedBurned);
        _checkCoreInvariant();
    }

    function collectAndDistribute() external {
        if (projectState != ProjectState.Graduated) revert InvalidState();
        _assertCodeHash(address(graduationAdapter), _graduationAdapterCodeHash);
        (uint256 stableFees, uint256 tokenFees) = graduationAdapter.collectFees(graduatedPoolId);
        if (stableFees == 0 && tokenFees == 0) return;

        if (tokenFees > 0) {
            _consumeCostAccounting(address(this), tokenFees);
            _burn(address(this), tokenFees);
            supplyUserTotal -= tokenFees;
        }

        uint256 nodePart = 0;
        uint256 creatorPart = 0;
        uint256 platformPart = 0;
        if (stableFees > 0) {
            nodePart = stableFees * lpFeeNodeBps / BPS_DENOMINATOR;
            creatorPart = stableFees * lpFeeCreatorBps / BPS_DENOMINATOR;
            platformPart = stableFees - nodePart - creatorPart;
            if (supplyNode == 0) {
                platformPart += nodePart;
                nodePart = 0;
            } else {
                uint256 nodeDistributed = _distributeNodeFees(nodePart);
                platformPart += nodePart - nodeDistributed;
                nodePart = nodeDistributed;
            }
            _claimableFees[issuer] += creatorPart;
            _claimableFees[platformPayout] += platformPart;
        }

        emit LPFeeDistributed(tokenFees, stableFees, nodePart, creatorPart, platformPart);
        _checkCoreInvariant();
    }

    function _finalizeNodeSale() internal {
        uint256 nodeSupply = nodeCount * nodeTokenUnit;
        supplyNode = nodeSupply;
        presaleLockStart = block.timestamp;
        floorPool = nodeTarget;
        reserveCash = nodeTarget;
        floorPrice = floorPool * WAD / nodeSupply;
        currentPrice = floorPrice;
        projectState = ProjectState.Trading;
        tradingStartedAt = block.timestamp;
        _mint(address(this), nodeSupply);
        emit TradingStarted(floorPrice, nodeSupply, floorPool, reserveCash);
        _checkCoreInvariant();
    }

    function _splitFeeAmount(uint256 amount)
        internal
        view
        returns (uint256 floorPart, uint256 nodePart, uint256 issuerPart, uint256 platformPart)
    {
        floorPart = amount * feeFloorBps / BPS_DENOMINATOR;
        nodePart = amount * feeNodeBps / BPS_DENOMINATOR;
        issuerPart = amount * feeIssuerBps / BPS_DENOMINATOR;
        platformPart = amount - floorPart - nodePart - issuerPart;
    }

    function _splitTaxAmount(uint256 amount)
        internal
        view
        returns (uint256 floorPart, uint256 nodePart, uint256 issuerPart, uint256 platformPart)
    {
        floorPart = amount * taxFloorBps / BPS_DENOMINATOR;
        nodePart = amount * taxNodeBps / BPS_DENOMINATOR;
        issuerPart = amount * taxIssuerBps / BPS_DENOMINATOR;
        platformPart = amount - floorPart - nodePart - issuerPart;
    }

    function _ceilMul(uint256 amount, uint256 rate) internal pure returns (uint256) {
        return amount.mulDiv(rate, RATE_DENOMINATOR, Math.Rounding.Ceil);
    }

    function _distributeNodeFees(uint256 amount) internal returns (uint256 distributed) {
        uint256 increment;
        (increment, _nodeFeeScaledDust, distributed) =
            SeedXProjectRules.distributeNodeReward(amount, supplyNode, _nodeFeeScaledDust);
        _accFeePerNode += increment;
    }

    function _distributeNodeTaxes(uint256 amount) internal returns (uint256 distributed) {
        uint256 increment;
        (increment, _nodeTaxScaledDust, distributed) =
            SeedXProjectRules.distributeNodeReward(amount, supplyNode, _nodeTaxScaledDust);
        _accTaxPerNode += increment;
    }

    function _updateNodeRewards(address user) internal {
        (uint256 fees, uint256 taxes) =
            SeedXProjectRules.updateNodeRewards(
                _nodeRewardAccounting, user, _nodeUnreleased(user), _accFeePerNode, _accTaxPerNode
            );
        _claimableFees[user] += fees;
        _claimableTaxes[user] += taxes;
    }

    function _nodeUnreleased(address user) internal view returns (uint256) {
        NodeInfo storage info = nodes[user];
        if (info.totalLocked <= info.claimed) return 0;
        return info.totalLocked - info.claimed;
    }

    function _vestingStart(address user) internal view returns (uint256) {
        NodeInfo storage info = nodes[user];
        if (info.isPresaleNode) return presaleLockStart;
        return info.lockStart;
    }

    function _vestedNodeAmount(address user) internal view returns (uint256) {
        NodeInfo storage info = nodes[user];
        uint256 start = _vestingStart(user);
        if (info.totalLocked == 0 || start == 0 || block.timestamp < start) return 0;
        uint256 elapsed = block.timestamp - start;
        if (elapsed < _nodeVestingCliffDuration) return 0;
        if (elapsed >= _nodeVestingTotalDuration) return info.totalLocked;
        return info.totalLocked.mulDiv(
            elapsed - _nodeVestingCliffDuration,
            _nodeVestingTotalDuration - _nodeVestingCliffDuration
        );
    }

    function _claimNodeCostAccounting(address user, uint256 claimAmount)
        internal
        returns (uint256 costBasisPortion, uint256 zeroCostPortion)
    {
        NodeInfo storage info = nodes[user];
        uint256 totalZeroCost = _nodeZeroCostTotal[user];
        uint256 claimedBefore = info.claimed - claimAmount;
        uint256 zeroClaimedBefore = claimedBefore < totalZeroCost ? claimedBefore : totalZeroCost;
        uint256 zeroClaimedAfter = info.claimed < totalZeroCost ? info.claimed : totalZeroCost;
        zeroCostPortion = zeroClaimedAfter - zeroClaimedBefore;

        uint256 totalCost = nodeCostBasisTotal[user];
        uint256 totalPaid = info.totalLocked - totalZeroCost;
        if (totalPaid == 0 || totalCost == 0) return (0, zeroCostPortion);
        uint256 cumulativePaidClaimed = info.claimed - zeroClaimedAfter;
        uint256 cumulativeCost = totalCost * cumulativePaidClaimed / totalPaid;
        uint256 alreadyClaimed = nodeCostBasisClaimed[user];
        if (cumulativeCost <= alreadyClaimed) return (0, zeroCostPortion);
        costBasisPortion = cumulativeCost - alreadyClaimed;
        nodeCostBasisClaimed[user] = cumulativeCost;
    }

    function _transferAltToken(address to, uint256 amount) internal {
        uint256 balanceBefore = altToken.balanceOf(address(this));
        altToken.safeTransfer(to, amount);
        uint256 balanceAfter = altToken.balanceOf(address(this));
        if (balanceAfter > balanceBefore || balanceBefore - balanceAfter != amount) {
            revert AltTokenTransferMismatch();
        }
    }

    function _updateVolume(uint256 amount) internal {
        volume30d = SeedXProjectRules.updateRollingVolume(
            amount, graduationVolumeWindow, _volumeBucketIds, _volumeBuckets
        );
    }

    function _isFullNode(address user) internal view returns (bool) {
        return _nodeUnreleased(user) >= nodeTokenUnit;
    }

    function _validateGovernanceParam(uint8 paramId, uint256 newValue) internal view returns (uint64 split) {
        return SeedXProjectRules.validateGovernanceParam(
            paramId,
            newValue,
            projectState == ProjectState.Graduated,
            feeFloorBps,
            feeIssuerBps,
            feePlatformBps,
            taxFloorBps,
            taxIssuerBps,
            taxPlatformBps,
            lpFeeCreatorBps,
            lpFeePlatformBps,
            ratchetThresholdBps,
            graduationMinTradingDuration
        );
    }

    function _applyGovernanceParam(uint8 paramId, uint256 newValue, uint64 split) internal {
        if ((paramId >= 4 && paramId <= 6) || (paramId >= 7 && paramId <= 9)) {
            uint16 floorBps = uint16(split);
            uint16 nodeBps = uint16(split >> 16);
            uint16 issuerBps = uint16(split >> 32);
            uint16 platformBps = uint16(split >> 48);
            bool isTaxPolicy = paramId >= 7;
            if (isTaxPolicy) {
                (taxFloorBps, taxNodeBps, taxIssuerBps, taxPlatformBps) =
                    (floorBps, nodeBps, issuerBps, platformBps);
            } else {
                (feeFloorBps, feeNodeBps, feeIssuerBps, feePlatformBps) =
                    (floorBps, nodeBps, issuerBps, platformBps);
            }
            SeedXProjectRules.emitFeePolicyUpdated(
                buyFeeRate,
                sellFeeRate,
                profitTaxRate,
                floorBps,
                nodeBps,
                issuerBps,
                platformBps
            );
        } else if (paramId == 10) {
            lpFeeCreatorBps = uint16(newValue);
            lpFeeNodeBps = uint16(BPS_DENOMINATOR - newValue - lpFeePlatformBps);
        } else if (paramId == 11) {
            lpFeePlatformBps = uint16(newValue);
            lpFeeNodeBps = uint16(BPS_DENOMINATOR - lpFeeCreatorBps - newValue);
        } else if (paramId == 12) {
            uint16 oldThreshold = ratchetThresholdBps;
            ratchetThresholdBps = uint16(newValue);
            emit RatchetThresholdUpdated(oldThreshold, uint16(newValue));
        } else {
            // Validation immediately before this call restricts the remaining case to paramId 13.
            graduationMinTradingDuration = newValue;
        }
    }

    function _syncPrice() internal {
        _assertCodeHash(curveTable, _curveCodeHash);
        currentPrice = ICurveTable(curveTable).effectivePriceAtSupply(totalSupply(), floorPrice);
    }

    /// @notice Floor-pool credit for a buy: the curve's own floor:total area split (R1), but never
    /// less than the incremental floor obligation the freshly minted tokens carry.
    /// @dev Using the difference between total-supply commitments makes repeated buy/sell rounding
    /// telescope instead of accumulating one stable wei of dust per transaction.
    function _floorAllocation(
        uint256 net,
        uint256 supplyBefore,
        uint256 tokenOut,
        uint256 fTx
    ) internal view returns (uint256) {
        uint256 baseline = _floorCommitment(supplyBefore + tokenOut, fTx)
            - _floorCommitment(supplyBefore, fTx);
        uint256 byCurve = net.mulDiv(floorAllocationBps, BPS_DENOMINATOR);
        return byCurve > baseline ? byCurve : baseline;
    }

    function _floorCommitment(uint256 supply, uint256 price) internal pure returns (uint256) {
        return supply.mulDiv(price, WAD);
    }

    /// @notice Raise the floor when the pool has outgrown it, but only if the protocol can still
    /// honour the resulting liability. A candidate that would push `L_cash` above `R_cash` is
    /// skipped rather than reverted: the floor pool keeps accruing and a later transaction retries.
    /// Reverting here would brick the project, because once the pool crosses the ratchet threshold
    /// every subsequent trade would attempt the same unaffordable raise.
    function _ratchet() internal {
        // The floor pool holds cash plus the pledge debt owed to it: releasing `F * C` to fund a
        // loan records an equal receivable, so pledging moves neither this numerator nor the
        // supply denominator. Both outcomes stay covered -- if the borrower repays, cash returns
        // and every token is redeemable; if not, the collateral stays locked forever and the cash
        // alone still covers what remains redeemable.
        uint256 supply = totalSupply();
        if (supply == 0) return;

        uint256 candidate = (floorPool + totalPledgeDebt).mulDiv(WAD, supply);
        uint256 threshold = floorPrice.mulDiv(BPS_DENOMINATOR + ratchetThresholdBps, BPS_DENOMINATOR);
        if (candidate < threshold) return;
        if (candidate <= floorPrice) return;

        if (!SeedXProjectRules.isFloorAffordable(curveTable, supply, totalPledgeDebt, reserveCash, candidate)) {
            emit FloorRatchetSkipped(floorPrice, candidate, floorPool, supply);
            return;
        }

        uint256 old = floorPrice;
        floorPrice = candidate;
        if (currentPrice < candidate) {
            currentPrice = candidate;
        }
        emit FloorRatchet(old, candidate, floorPool, supply);
    }

    function _checkCoreInvariant() internal view {
        _assertCodeHash(curveTable, _curveCodeHash);
        SeedXProjectRules.checkCoreInvariant(
            projectState == ProjectState.LaunchFailed || projectState == ProjectState.Graduated,
            totalSupply(),
            supplyUserTotal,
            supplyNode,
            supplyPledged,
            floorPool,
            totalPledgeDebt,
            floorPrice,
            reserveCash,
            curveTable
        );
    }

    function _pullStable(address from, uint256 amount) internal {
        SeedXProjectRules.pullStableExact(address(stableToken), from, amount);
    }

    function _pushStable(address to, uint256 amount) internal {
        SeedXProjectRules.pushStableExact(address(stableToken), to, amount);
    }

    function _assertCodeHash(address target, bytes32 expectedCodeHash) private view {
        if (
            expectedCodeHash == bytes32(0) || target.code.length == 0 || target.codehash != expectedCodeHash
        ) revert InvalidConfig();
    }
}
