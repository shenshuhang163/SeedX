// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ICurveTable} from "../interfaces/ICurveTable.sol";
import {IGraduationAdapter} from "../interfaces/IGraduationAdapter.sol";
import {SeedXERC20} from "../token/SeedXERC20.sol";

contract SeedXProject is SeedXERC20 {
    using SafeERC20 for IERC20;
    using Math for uint256;

    uint256 public constant WAD = 1e18;
    uint256 public constant RATE_DENOMINATOR = 1e6;
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant RATCHET_NUMERATOR = 120;
    uint256 public constant RATCHET_DENOMINATOR = 100;
    uint256 public constant VOLUME_BUCKET_COUNT = 30;

    enum ProjectState {
        NodeSale,
        LaunchFailed,
        Trading,
        Graduating,
        Graduated
    }

    struct Config {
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
        uint256 fOpen;
        uint256 nodeSaleDuration;
        uint16 maxNodePurchaseBps;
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
        uint256 maxSingleBuy;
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
    uint16 public maxNodePurchaseBps;
    uint256 public altTokenPerNode;
    uint256 public buyFeeRate;
    uint256 public sellFeeRate;
    uint256 public profitTaxRate;
    uint256 public minSingleBuy;
    uint256 public maxSingleBuy;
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
    uint256 public floorPool;
    uint256 public reserveCash;
    uint256 public supplyNode;
    uint256 public supplyUserTotal;
    uint256 public supplyPledged;
    uint256 public accFeePerNode;
    uint256 public accTaxPerNode;
    uint256 public nextProposalId;
    uint256 public tradingStartedAt;
    uint256 public volume30d;
    uint256 public graduationAnnounceTime;
    uint256 public governanceVotingPeriod;
    uint256 public governanceTimelock;
    uint256 public graduationMinTradingDuration;
    uint256 public graduationNotice;
    uint256 public graduationVolumeWindow;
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
    mapping(address => uint256) public claimableFees;
    mapping(address => uint256) public claimableTaxes;
    mapping(address => uint256) public nodeFeeDebt;
    mapping(address => uint256) public nodeTaxDebt;
    mapping(address => uint256) public claimableNodeFees;
    mapping(address => uint256) public claimableNodeTaxes;
    mapping(address => uint256) private _pledgedAmount;
    mapping(address => uint256) private _pledgeDebt;
    uint256 public totalPledgeDebt;
    uint256[VOLUME_BUCKET_COUNT] private _volumeBuckets;
    uint64[VOLUME_BUCKET_COUNT] private _volumeBucketIds;
    mapping(uint256 => Proposal) public proposals;
    mapping(uint256 => mapping(address => bool)) public proposalVoted;
    mapping(uint256 => mapping(address => bool)) public proposalSupport;
    mapping(uint256 => mapping(address => uint256)) public proposalVoteWeight;

    event NodeSubscribed(address indexed user, uint256 nodes, uint256 usdtAmount, uint256 tokenAmount, uint256 altTokenAmount);
    event TradingStarted(uint256 floorPrice, uint256 nodeSupply, uint256 floorPool, uint256 reserveCash);
    event LaunchFailed(uint256 timestamp);
    event RefundClaimed(address indexed user, uint256 usdtAmount, uint256 altTokenAmount);
    event NodeLocked(address indexed user, uint256 amount);
    event UnlockedClaimed(address indexed user, uint256 tokenAmount, uint256 altTokenAmount);
    event Buy(address indexed buyer, uint256 cashIn, uint256 tokenOut, uint256 fee, uint256 floorPrice, uint256 currentPrice, uint256 totalSupply, uint256 floorPool, uint256 reserveCash);
    event Sell(address indexed seller, uint256 tokenIn, uint256 cashOut, uint256 fee, uint256 profitTax, uint256 floorPrice, uint256 currentPrice, uint256 totalSupply, uint256 floorPool, uint256 reserveCash);
    event ProfitTaxCharged(address indexed seller, uint256 gross, uint256 costBasisPortion, uint256 profit, uint256 tax, uint256 floorPart, uint256 nodePart, uint256 issuerPart, uint256 platformPart);
    event FloorRatchet(uint256 oldFloorPrice, uint256 newFloorPrice, uint256 floorPool, uint256 redeemableSupply);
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
    error SingleTradeLimit();
    error InsufficientReserve();
    error InvariantViolation();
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

    modifier onlyEOA() {
        if (msg.sender.code.length != 0) revert InvalidConfig();
        _;
    }

    function initialize(Config memory config) external {
        __SeedXERC20_init(config.tokenName, config.tokenSymbol);
        if (
            config.issuer == address(0) ||
            config.platformPayout == address(0) ||
            config.stableToken == address(0) ||
            config.curveTable == address(0) ||
            config.graduationAdapter == address(0)
        ) {
            revert ZeroAddress();
        }
        if (
            bytes(config.tokenName).length == 0 ||
            bytes(config.tokenSymbol).length == 0 ||
            config.nodeCount < 100 ||
            config.nodePrice < 100 ether ||
            config.fOpen == 0 ||
            config.nodeSaleDuration == 0 ||
            config.maxNodePurchaseBps == 0 ||
            config.maxNodePurchaseBps > BPS_DENOMINATOR ||
            config.nodeCount * config.maxNodePurchaseBps / BPS_DENOMINATOR == 0 ||
            config.governanceVotingPeriod == 0 ||
            config.governanceTimelock == 0 ||
            config.graduationMinTradingDuration == 0 ||
            config.graduationNotice == 0 ||
            config.graduationVolumeWindow == 0 ||
            config.minSingleBuy == 0 ||
            config.maxSingleBuy < config.minSingleBuy ||
            config.buyFeeRate > 50_000 ||
            config.sellFeeRate > 50_000 ||
            config.profitTaxRate > 300_000
        ) {
            revert InvalidConfig();
        }
        _validateFeeSplit(config.feeFloorBps, config.feeNodeBps, config.feeIssuerBps, config.feePlatformBps);
        _validateFeeSplit(config.taxFloorBps, config.taxNodeBps, config.taxIssuerBps, config.taxPlatformBps);
        if ((config.altToken == address(0)) != (config.altTokenPerNode == 0)) {
            revert InvalidConfig();
        }
        if (config.altToken == config.stableToken || config.altToken == address(this)) {
            revert InvalidConfig();
        }
        if (config.altToken != address(0) && config.altToken.code.length == 0) revert InvalidConfig();

        issuer = config.issuer;
        platformPayout = config.platformPayout;
        stableToken = IERC20(config.stableToken);
        curveTable = config.curveTable;
        graduationAdapter = IGraduationAdapter(config.graduationAdapter);
        altToken = IERC20(config.altToken);
        curveParamsHash = config.curveParamsHash;
        nodeCount = config.nodeCount;
        nodePrice = config.nodePrice;
        nodeTarget = config.nodeCount * config.nodePrice;
        nodeTokenUnit = config.nodePrice * WAD / config.fOpen;
        nodeSaleDeadline = block.timestamp + config.nodeSaleDuration;
        maxNodePurchaseBps = config.maxNodePurchaseBps;
        governanceVotingPeriod = config.governanceVotingPeriod;
        governanceTimelock = config.governanceTimelock;
        graduationMinTradingDuration = config.graduationMinTradingDuration;
        graduationNotice = config.graduationNotice;
        graduationVolumeWindow = config.graduationVolumeWindow;
        altTokenPerNode = config.altTokenPerNode;
        buyFeeRate = config.buyFeeRate;
        sellFeeRate = config.sellFeeRate;
        profitTaxRate = config.profitTaxRate;
        minSingleBuy = config.minSingleBuy;
        maxSingleBuy = config.maxSingleBuy;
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

    function subscribeNode(uint256 amount) external onlyEOA {
        if (projectState != ProjectState.NodeSale) revert InvalidState();
        if (block.timestamp > nodeSaleDeadline) revert NodeSaleEnded();
        if (amount == 0 || amount > 100) revert InvalidNodeAmount();
        if (nodeSold + amount > nodeCount) revert NodeSoldOut();

        uint256 maxByAddress = nodeCount * maxNodePurchaseBps / BPS_DENOMINATOR;
        if (nodeSoldBy[msg.sender] + amount > maxByAddress) revert PerAddressNodeLimit();

        uint256 usdtAmount = amount * nodePrice;
        stableToken.safeTransferFrom(msg.sender, address(this), usdtAmount);

        uint256 altAmount = 0;
        if (address(altToken) != address(0)) {
            altAmount = amount * altTokenPerNode;
            uint256 beforeBalance = altToken.balanceOf(address(this));
            altToken.safeTransferFrom(msg.sender, address(this), altAmount);
            uint256 received = altToken.balanceOf(address(this)) - beforeBalance;
            if (received < altAmount) revert AltTokenReceivedTooLittle();
            altTokenLocked[msg.sender] += received;
            totalAltTokenLocked += received;
        }

        uint256 tokenAmount = amount * nodeTokenUnit;
        nodeSold += amount;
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

        stableToken.safeTransfer(msg.sender, usdtAmount);

        uint256 altAmount = altTokenLocked[msg.sender] - altTokenClaimed[msg.sender];
        if (altAmount > 0) {
            totalAltTokenLocked -= altTokenLocked[msg.sender];
            totalAltTokenClaimed -= altTokenClaimed[msg.sender];
            altTokenLocked[msg.sender] = 0;
            altTokenClaimed[msg.sender] = 0;
            altToken.safeTransfer(msg.sender, altAmount);
        }

        emit RefundClaimed(msg.sender, usdtAmount, altAmount);
        _checkAltTokenInvariant();
    }

    function buy(uint256 cashIn, uint256 minTokenOut) external onlyEOA {
        if (projectState != ProjectState.Trading) revert InvalidState();
        if (cashIn < minSingleBuy || cashIn > maxSingleBuy) revert InvalidTradeAmount();

        uint256 fTx = floorPrice;
        uint256 fee = _ceilMul(cashIn, buyFeeRate);
        uint256 net = cashIn - fee;
        uint256 tokenOut = ICurveTable(curveTable).tokensForCash(totalSupply(), net, fTx);
        if (tokenOut == 0) revert InvalidTradeAmount();
        if (tokenOut < minTokenOut) revert SlippageExceeded();
        if (tokenOut > totalSupply() / 100) revert SingleTradeLimit();

        stableToken.safeTransferFrom(msg.sender, address(this), cashIn);

        (uint256 floorPart, uint256 nodePart, uint256 issuerPart, uint256 platformPart) = _splitFeeAmount(fee);
        floorPool += tokenOut * fTx / WAD + floorPart;
        _distributeNodeFees(nodePart);
        claimableFees[issuer] += issuerPart;
        claimableFees[platformPayout] += platformPart;
        reserveCash += cashIn - nodePart - issuerPart - platformPart;

        supplyUserTotal += tokenOut;
        _mintWithCostBasis(msg.sender, tokenOut, cashIn);
        _syncPrice();
        _ratchet();

        emit Buy(msg.sender, cashIn, tokenOut, fee, floorPrice, currentPrice, totalSupply(), floorPool, reserveCash);
        _updateVolume(cashIn);
        _checkCoreInvariant();
    }

    function sell(uint256 tokenIn, uint256 minCashOut) external onlyEOA {
        if (projectState != ProjectState.Trading) revert InvalidState();
        if (tokenIn == 0 || tokenIn > balanceOf(msg.sender)) revert InvalidTradeAmount();
        if (tokenIn > totalSupply() / 100) revert SingleTradeLimit();

        uint256 fTx = floorPrice;
        uint256 gross = ICurveTable(curveTable).sellReturn(totalSupply(), tokenIn, fTx);
        uint256 fee = _ceilMul(gross, sellFeeRate);
        uint256 costBasisPortion = _previewCostBasisPortion(msg.sender, tokenIn);
        uint256 profit = gross > costBasisPortion ? gross - costBasisPortion : 0;
        uint256 tax = _ceilMul(profit, profitTaxRate);
        if (gross < fee + tax) revert InvalidTradeAmount();

        uint256 cashOut = gross - fee - tax;
        if (cashOut < minCashOut) revert SlippageExceeded();
        if (cashOut > reserveCash) revert InsufficientReserve();

        uint256 consumedCostBasis = _burnWithCostBasis(msg.sender, tokenIn);
        supplyUserTotal -= tokenIn;

        (uint256 feeFloorPart, uint256 feeNodePart, uint256 feeIssuerPart, uint256 feePlatformPart) = _splitFeeAmount(fee);
        (uint256 taxFloorPart, uint256 taxNodePart, uint256 taxIssuerPart, uint256 taxPlatformPart) = _splitTaxAmount(tax);

        uint256 floorRelease = tokenIn * fTx / WAD;
        floorPool = floorPool > floorRelease ? floorPool - floorRelease : 0;
        floorPool += feeFloorPart + taxFloorPart;
        _distributeNodeFees(feeNodePart);
        _distributeNodeTaxes(taxNodePart);
        claimableFees[issuer] += feeIssuerPart;
        claimableFees[platformPayout] += feePlatformPart;
        claimableTaxes[issuer] += taxIssuerPart;
        claimableTaxes[platformPayout] += taxPlatformPart;

        uint256 nonReserveParts = feeNodePart + feeIssuerPart + feePlatformPart + taxNodePart + taxIssuerPart + taxPlatformPart;
        if (reserveCash < cashOut + nonReserveParts) revert InsufficientReserve();
        reserveCash -= cashOut + nonReserveParts;
        stableToken.safeTransfer(msg.sender, cashOut);

        _syncPrice();
        _ratchet();

        emit Sell(msg.sender, tokenIn, cashOut, fee, tax, floorPrice, currentPrice, totalSupply(), floorPool, reserveCash);
        emit ProfitTaxCharged(msg.sender, gross, consumedCostBasis, profit, tax, taxFloorPart, taxNodePart, taxIssuerPart, taxPlatformPart);
        _updateVolume(gross);
        _checkCoreInvariant();
    }

    function pledgeBuy(uint256 pledgeToken, uint256 buyToken) external onlyEOA {
        if (projectState != ProjectState.Trading) revert InvalidState();
        if (pledgeToken == 0 || buyToken == 0 || pledgeToken > balanceOf(msg.sender) || pledgeToken > buyToken) {
            revert InvalidPledgeAmount();
        }

        uint256 fTx = floorPrice;
        uint256 curveCost = ICurveTable(curveTable).buyCost(totalSupply(), buyToken, fTx);
        uint256 fee = _ceilMul(curveCost, buyFeeRate);
        uint256 borrowLimit = pledgeToken * fTx / WAD;
        uint256 borrowed = borrowLimit < curveCost ? borrowLimit : curveCost;
        uint256 userPay = curveCost - borrowed + fee;
        if (userPay < curveCost * 20 / 100) revert SelfPayTooLow();

        stableToken.safeTransferFrom(msg.sender, address(this), userPay);
        _protocolTransferWithoutCostBasis(msg.sender, address(this), pledgeToken);

        _pledgedAmount[msg.sender] += pledgeToken;
        _pledgeDebt[msg.sender] += borrowed;
        totalPledgeDebt += borrowed;
        supplyUserTotal -= pledgeToken;
        supplyPledged += pledgeToken;

        (uint256 floorPart, uint256 nodePart, uint256 issuerPart, uint256 platformPart) = _splitFeeAmount(fee);

        floorPool = floorPool > (pledgeToken * fTx / WAD) ? floorPool - (pledgeToken * fTx / WAD) : 0;
        floorPool += buyToken * fTx / WAD + floorPart;
        _distributeNodeFees(nodePart);
        claimableFees[issuer] += issuerPart;
        claimableFees[platformPayout] += platformPart;
        reserveCash += userPay - nodePart - issuerPart - platformPart;

        supplyUserTotal += buyToken;
        _mintWithCostBasis(msg.sender, buyToken, userPay - fee);

        if (supplyPledged * 100 > totalSupply() * 70) revert InvalidPledgeAmount();

        _syncPrice();
        _ratchet();
        emit PledgeCreated(msg.sender, pledgeToken, buyToken, borrowed, userPay, fTx);
        _checkCoreInvariant();
    }

    function unpledge(uint256 tokenAmount) external {
        if (projectState != ProjectState.Trading && projectState != ProjectState.Graduating) revert InvalidState();
        uint256 userPledged = _pledgedAmount[msg.sender];
        if (tokenAmount == 0 || tokenAmount > userPledged) revert InvalidPledgeAmount();

        uint256 unlockCost = _pledgeDebt[msg.sender].mulDiv(tokenAmount, userPledged, Math.Rounding.Ceil);
        uint256 fTx = floorPrice;

        stableToken.safeTransferFrom(msg.sender, address(this), unlockCost);

        _pledgedAmount[msg.sender] = userPledged - tokenAmount;
        _pledgeDebt[msg.sender] -= unlockCost;
        totalPledgeDebt -= unlockCost;
        supplyPledged -= tokenAmount;
        supplyUserTotal += tokenAmount;
        floorPool += tokenAmount * fTx / WAD;
        reserveCash += unlockCost;

        _protocolTransferWithoutCostBasis(address(this), msg.sender, tokenAmount);

        emit Unpledged(msg.sender, tokenAmount, unlockCost, fTx);
        _checkCoreInvariant();
    }

    function pledgedAmount(address user) public view returns (uint256) {
        if (projectState == ProjectState.Graduated) return 0;
        return _pledgedAmount[user];
    }

    function pledgeDebt(address user) public view returns (uint256) {
        if (projectState == ProjectState.Graduated) return 0;
        return _pledgeDebt[user];
    }

    function claimFees() external {
        _updateNodeRewards(msg.sender);
        uint256 amount = claimableFees[msg.sender] + claimableNodeFees[msg.sender];
        if (amount == 0) revert NothingToClaim();
        claimableFees[msg.sender] = 0;
        claimableNodeFees[msg.sender] = 0;
        stableToken.safeTransfer(msg.sender, amount);
        emit FeesClaimed(msg.sender, amount);
    }

    function claimTaxes() external {
        _updateNodeRewards(msg.sender);
        uint256 amount = claimableTaxes[msg.sender] + claimableNodeTaxes[msg.sender];
        if (amount == 0) revert NothingToClaim();
        claimableTaxes[msg.sender] = 0;
        claimableNodeTaxes[msg.sender] = 0;
        stableToken.safeTransfer(msg.sender, amount);
        emit TaxesClaimed(msg.sender, amount);
    }

    function lockNode(uint256 amount) external {
        if (projectState != ProjectState.Trading && projectState != ProjectState.Graduated) revert InvalidState();
        if (amount < nodeTokenUnit) revert NodeAmountTooSmall();
        if (_nodeUnreleased(msg.sender) > 0) revert ExistingNode();
        if (amount > balanceOf(msg.sender)) revert InvalidTradeAmount();

        _updateNodeRewards(msg.sender);

        _protocolTransferWithoutCostBasis(msg.sender, address(this), amount);
        supplyUserTotal -= amount;
        supplyNode += amount;

        NodeInfo storage info = nodes[msg.sender];
        info.totalLocked = amount;
        info.claimed = 0;
        info.lockStart = block.timestamp;
        info.isPresaleNode = false;
        nodeCostBasisTotal[msg.sender] = 0;
        nodeCostBasisClaimed[msg.sender] = 0;
        _syncNodeRewardDebt(msg.sender);

        emit NodeLocked(msg.sender, amount);
        _checkCoreInvariant();
    }

    function claimUnlocked() external {
        uint256 claimable = claimableUnlocked(msg.sender);
        if (claimable == 0) revert NothingToClaim();

        _updateNodeRewards(msg.sender);

        NodeInfo storage info = nodes[msg.sender];
        info.claimed += claimable;
        supplyNode -= claimable;
        supplyUserTotal += claimable;

        uint256 releasedCostBasis = _claimNodeCostBasis(msg.sender, claimable);
        _protocolTransferWithoutCostBasis(address(this), msg.sender, claimable);
        _increaseCostBasis(msg.sender, releasedCostBasis);

        uint256 altAmount = _claimAltToken(msg.sender);
        _syncNodeRewardDebt(msg.sender);

        emit UnlockedClaimed(msg.sender, claimable, altAmount);
        _checkCoreInvariant();
    }

    function claimableUnlocked(address user) public view returns (uint256) {
        NodeInfo memory info = nodes[user];
        uint256 vested = _vestedNodeAmount(user);
        if (vested <= info.claimed) return 0;
        return vested - info.claimed;
    }

    function claimableAltToken(address user) public view returns (uint256) {
        if (address(altToken) == address(0)) return 0;
        NodeInfo memory info = nodes[user];
        if (info.totalLocked == 0 || altTokenLocked[user] == 0) return 0;
        uint256 vested = _vestedNodeAmount(user);
        uint256 cumulative = altTokenLocked[user] * vested / info.totalLocked;
        if (cumulative <= altTokenClaimed[user]) return 0;
        return cumulative - altTokenClaimed[user];
    }

    function createProposal(uint8 paramId, uint256 newValue) external returns (uint256 proposalId) {
        if (projectState != ProjectState.Trading && projectState != ProjectState.Graduated) revert InvalidState();
        if (!_isFullNode(msg.sender)) revert NotFullNode();
        _validateGovernanceParam(paramId, newValue);
        _validateAdjustmentLimit(paramId, newValue);

        proposalId = ++nextProposalId;
        Proposal storage proposal = proposals[proposalId];
        proposal.proposer = msg.sender;
        proposal.paramId = paramId;
        proposal.newValue = newValue;
        proposal.voteStartTime = block.timestamp;
        proposal.voteEndTime = block.timestamp + governanceVotingPeriod;
        proposal.snapshotTotalVotingPower = supplyNode;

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

        _validateGovernanceParam(proposal.paramId, proposal.newValue);
        _validateAdjustmentLimit(proposal.paramId, proposal.newValue);
        _applyGovernanceParam(proposal.paramId, proposal.newValue);
        proposal.executed = true;

        emit ProposalExecuted(proposalId, proposal.paramId, proposal.newValue, block.timestamp);
    }

    function triggerGraduation() external {
        if (projectState != ProjectState.Trading) revert InvalidState();
        if (block.timestamp < tradingStartedAt + graduationMinTradingDuration) revert GraduationNotReady();

        uint256 totalValue = totalSupply() * currentPrice / WAD;
        volume30d = _currentRollingVolume();
        uint256 turnoverRate = totalValue == 0 ? 0 : volume30d * BPS_DENOMINATOR / totalValue;
        if (turnoverRate >= 1_000) revert GraduationNotReady();

        projectState = ProjectState.Graduating;
        graduationAnnounceTime = block.timestamp;
        emit GraduationAnnounced(msg.sender, block.timestamp, block.timestamp + graduationNotice, volume30d, turnoverRate);
    }

    function executeGraduation(uint160 sqrtPriceX96, int24 tickLower, int24 tickUpper) external {
        if (projectState != ProjectState.Graduating) revert InvalidState();
        if (block.timestamp < graduationAnnounceTime + graduationNotice) revert GraduationNotReady();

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

        stableToken.forceApprove(address(graduationAdapter), migratedCash);
        (bytes32 poolId, address hookOrLock) = graduationAdapter.graduate(
            address(this),
            address(this),
            address(stableToken),
            migratedCash,
            0,
            sqrtPriceX96,
            tickLower,
            tickUpper
        );
        graduatedPoolId = poolId;
        graduationHookOrLock = hookOrLock;
        projectState = ProjectState.Graduated;
        _deriveLpFeeSplit();

        emit ExternalPoolMigrationCreated(poolId, address(graduationAdapter), hookOrLock, migratedCash, 0);
        emit GraduationExecuted(poolId, graduationPrice, migratedCash, pledgedBurned);
        _checkCoreInvariant();
    }

    function collectAndDistribute() external {
        if (projectState != ProjectState.Graduated) revert InvalidState();
        (uint256 stableFees, uint256 tokenFees) = graduationAdapter.collectFees(graduatedPoolId);
        if (stableFees == 0 && tokenFees == 0) return;

        if (tokenFees > 0) {
            _burn(address(this), tokenFees);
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
                _distributeNodeFees(nodePart);
            }
            claimableFees[issuer] += creatorPart;
            claimableFees[platformPayout] += platformPart;
        }

        emit LPFeeDistributed(tokenFees, stableFees, nodePart, creatorPart, platformPart);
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

    function _validateFeeSplit(uint16 floorBps, uint16 nodeBps, uint16 issuerBps, uint16 platformBps) internal pure {
        if (floorBps + nodeBps + issuerBps + platformBps != BPS_DENOMINATOR) revert InvalidConfig();
        if (floorBps < 5_000) revert InvalidConfig();
        if (issuerBps + platformBps > 2_500) revert InvalidConfig();
    }

    function _validateLpFeeSplit(uint16 nodeBps, uint16 creatorBps, uint16 platformBps) internal pure {
        if (nodeBps + creatorBps + platformBps != BPS_DENOMINATOR) revert InvalidProposal();
        if (creatorBps + platformBps < 1_000) revert InvalidProposal();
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

    function _previewCostBasisPortion(address user, uint256 tokenAmount) internal view returns (uint256) {
        uint256 balanceBefore = balanceOf(user);
        if (balanceBefore == 0) return 0;
        return costBasis[user] * tokenAmount / balanceBefore;
    }

    function _distributeNodeFees(uint256 amount) internal {
        if (amount == 0) return;
        if (supplyNode == 0) {
            floorPool += amount;
            return;
        }
        accFeePerNode += amount * WAD / supplyNode;
    }

    function _distributeNodeTaxes(uint256 amount) internal {
        if (amount == 0) return;
        if (supplyNode == 0) {
            floorPool += amount;
            return;
        }
        accTaxPerNode += amount * WAD / supplyNode;
    }

    function _updateNodeRewards(address user) internal {
        uint256 balance = _nodeUnreleased(user);
        if (balance > 0) {
            uint256 feeAccrued = balance * accFeePerNode / WAD;
            uint256 taxAccrued = balance * accTaxPerNode / WAD;
            if (feeAccrued > nodeFeeDebt[user]) {
                claimableNodeFees[user] += feeAccrued - nodeFeeDebt[user];
            }
            if (taxAccrued > nodeTaxDebt[user]) {
                claimableNodeTaxes[user] += taxAccrued - nodeTaxDebt[user];
            }
            nodeFeeDebt[user] = feeAccrued;
            nodeTaxDebt[user] = taxAccrued;
        }
    }

    function _syncNodeRewardDebt(address user) internal {
        uint256 balance = _nodeUnreleased(user);
        nodeFeeDebt[user] = balance * accFeePerNode / WAD;
        nodeTaxDebt[user] = balance * accTaxPerNode / WAD;
    }

    function _nodeUnreleased(address user) internal view returns (uint256) {
        NodeInfo memory info = nodes[user];
        if (info.totalLocked <= info.claimed) return 0;
        return info.totalLocked - info.claimed;
    }

    function _vestingStart(address user) internal view returns (uint256) {
        NodeInfo memory info = nodes[user];
        if (info.isPresaleNode) return presaleLockStart;
        return info.lockStart;
    }

    function _vestedNodeAmount(address user) internal view returns (uint256) {
        NodeInfo memory info = nodes[user];
        uint256 start = _vestingStart(user);
        if (info.totalLocked == 0 || start == 0 || block.timestamp < start + 30 days) return 0;
        if (block.timestamp >= start + 365 days) return info.totalLocked;
        return info.totalLocked * (block.timestamp - start - 30 days) / 335 days;
    }

    function _claimNodeCostBasis(address user, uint256 claimAmount) internal returns (uint256 costBasisPortion) {
        NodeInfo memory info = nodes[user];
        uint256 totalCost = nodeCostBasisTotal[user];
        if (info.totalLocked == 0 || totalCost == 0 || claimAmount == 0) return 0;
        uint256 cumulativeClaimed = nodes[user].claimed;
        uint256 cumulativeCost = totalCost * cumulativeClaimed / info.totalLocked;
        uint256 alreadyClaimed = nodeCostBasisClaimed[user];
        if (cumulativeCost <= alreadyClaimed) return 0;
        costBasisPortion = cumulativeCost - alreadyClaimed;
        nodeCostBasisClaimed[user] = cumulativeCost;
    }

    function _claimAltToken(address user) internal returns (uint256 amount) {
        amount = claimableAltToken(user);
        if (amount == 0) return 0;
        altTokenClaimed[user] += amount;
        totalAltTokenClaimed += amount;
        altToken.safeTransfer(user, amount);
    }

    function _updateVolume(uint256 amount) internal {
        uint256 bucketSize = _volumeBucketSize();
        uint256 bucketId = block.timestamp / bucketSize;
        uint256 index = bucketId % VOLUME_BUCKET_COUNT;
        if (_volumeBucketIds[index] != bucketId) {
            _volumeBucketIds[index] = uint64(bucketId);
            _volumeBuckets[index] = 0;
        }
        _volumeBuckets[index] += amount;
        volume30d = _currentRollingVolume();
    }

    function _currentRollingVolume() internal view returns (uint256 rollingVolume) {
        uint256 bucketSize = _volumeBucketSize();
        uint256 earliest = block.timestamp > graduationVolumeWindow ? block.timestamp - graduationVolumeWindow : 0;
        for (uint256 i = 0; i < VOLUME_BUCKET_COUNT; i++) {
            uint256 bucketId = _volumeBucketIds[i];
            if (bucketId == 0 && _volumeBuckets[i] == 0) continue;
            uint256 bucketEnd = (bucketId + 1) * bucketSize;
            if (bucketEnd > earliest) {
                rollingVolume += _volumeBuckets[i];
            }
        }
    }

    function _volumeBucketSize() internal view returns (uint256) {
        uint256 bucketSize = graduationVolumeWindow / VOLUME_BUCKET_COUNT;
        return bucketSize == 0 ? 1 : bucketSize;
    }

    function _deriveLpFeeSplit() internal {
        uint256 nonFloor = uint256(feeNodeBps) + uint256(feeIssuerBps) + uint256(feePlatformBps);
        if (nonFloor == 0) {
            lpFeeNodeBps = 5_000;
            lpFeeCreatorBps = 2_500;
            lpFeePlatformBps = 2_500;
            return;
        }
        lpFeeNodeBps = uint16(uint256(feeNodeBps) * BPS_DENOMINATOR / nonFloor);
        lpFeeCreatorBps = uint16(uint256(feeIssuerBps) * BPS_DENOMINATOR / nonFloor);
        lpFeePlatformBps = uint16(BPS_DENOMINATOR - lpFeeNodeBps - lpFeeCreatorBps);
        _validateLpFeeSplit(lpFeeNodeBps, lpFeeCreatorBps, lpFeePlatformBps);
    }

    function _isFullNode(address user) internal view returns (bool) {
        return _nodeUnreleased(user) >= nodeTokenUnit;
    }

    function _validateGovernanceParam(uint8 paramId, uint256 newValue) internal view {
        if (paramId == 1) {
            if (newValue > 50_000) revert InvalidProposal();
        } else if (paramId == 2) {
            if (newValue > 50_000) revert InvalidProposal();
        } else if (paramId == 3) {
            if (newValue > 300_000) revert InvalidProposal();
        } else if (paramId == 4) {
            if (newValue < 5_000 || newValue > BPS_DENOMINATOR) revert InvalidProposal();
            uint256 nextNode = BPS_DENOMINATOR - newValue - feeIssuerBps - feePlatformBps;
            _validateFeeSplit(uint16(newValue), uint16(nextNode), feeIssuerBps, feePlatformBps);
        } else if (paramId == 5) {
            if (newValue > 2_500) revert InvalidProposal();
            uint256 nextNode = BPS_DENOMINATOR - feeFloorBps - newValue - feePlatformBps;
            _validateFeeSplit(feeFloorBps, uint16(nextNode), uint16(newValue), feePlatformBps);
        } else if (paramId == 6) {
            if (newValue > 2_500) revert InvalidProposal();
            uint256 nextNode = BPS_DENOMINATOR - feeFloorBps - feeIssuerBps - newValue;
            _validateFeeSplit(feeFloorBps, uint16(nextNode), feeIssuerBps, uint16(newValue));
        } else if (paramId >= 7 && paramId <= 9) {
            (uint16 floorBps, uint16 issuerBps, uint16 platformBps) = _previewTaxSplit(paramId, newValue);
            _validateFeeSplit(floorBps, uint16(BPS_DENOMINATOR - floorBps - issuerBps - platformBps), issuerBps, platformBps);
        } else if (paramId == 10) {
            if (projectState != ProjectState.Graduated || newValue > BPS_DENOMINATOR) revert InvalidProposal();
            if (newValue + lpFeePlatformBps > BPS_DENOMINATOR) revert InvalidProposal();
            _validateLpFeeSplit(uint16(BPS_DENOMINATOR - newValue - lpFeePlatformBps), uint16(newValue), lpFeePlatformBps);
        } else if (paramId == 11) {
            if (projectState != ProjectState.Graduated || newValue > BPS_DENOMINATOR) revert InvalidProposal();
            if (newValue + lpFeeCreatorBps > BPS_DENOMINATOR) revert InvalidProposal();
            _validateLpFeeSplit(uint16(BPS_DENOMINATOR - lpFeeCreatorBps - newValue), lpFeeCreatorBps, uint16(newValue));
        } else {
            revert InvalidProposal();
        }
    }

    function _validateAdjustmentLimit(uint8 paramId, uint256 newValue) internal view {
        uint256 current = _currentParamValue(paramId);
        uint256 hardCap = _paramHardCap(paramId);
        uint256 maxChange = current == 0 ? hardCap / 100 : current * 20 / 100;
        if (newValue > current) {
            if (newValue - current > maxChange) revert AdjustmentTooLarge();
        } else if (current - newValue > maxChange) {
            revert AdjustmentTooLarge();
        }
    }

    function _previewTaxSplit(uint8 paramId, uint256 newValue)
        internal
        view
        returns (uint16 floorBps, uint16 issuerBps, uint16 platformBps)
    {
        if (paramId == 7) {
            if (newValue < 5_000 || newValue > BPS_DENOMINATOR) revert InvalidProposal();
            return (uint16(newValue), taxIssuerBps, taxPlatformBps);
        }
        if (newValue > 2_500) revert InvalidProposal();
        if (paramId == 8) return (taxFloorBps, uint16(newValue), taxPlatformBps);
        return (taxFloorBps, taxIssuerBps, uint16(newValue));
    }

    function _currentParamValue(uint8 paramId) internal view returns (uint256) {
        if (paramId == 1) return buyFeeRate;
        if (paramId == 2) return sellFeeRate;
        if (paramId == 3) return profitTaxRate;
        if (paramId == 4) return feeFloorBps;
        if (paramId == 5) return feeIssuerBps;
        if (paramId == 6) return feePlatformBps;
        if (paramId == 7) return taxFloorBps;
        if (paramId == 8) return taxIssuerBps;
        if (paramId == 9) return taxPlatformBps;
        if (paramId == 10) return lpFeeCreatorBps;
        if (paramId == 11) return lpFeePlatformBps;
        revert InvalidProposal();
    }

    function _paramHardCap(uint8 paramId) internal pure returns (uint256) {
        if (paramId == 1) return 50_000;
        if (paramId == 2) return 50_000;
        if (paramId == 3) return 300_000;
        if (paramId == 4) return BPS_DENOMINATOR;
        if (paramId == 5) return 2_500;
        if (paramId == 6) return 2_500;
        if (paramId == 7) return BPS_DENOMINATOR;
        if (paramId == 8) return 2_500;
        if (paramId == 9) return 2_500;
        if (paramId == 10) return BPS_DENOMINATOR;
        if (paramId == 11) return BPS_DENOMINATOR;
        revert InvalidProposal();
    }

    function _applyGovernanceParam(uint8 paramId, uint256 newValue) internal {
        if (paramId == 1) {
            buyFeeRate = newValue;
        } else if (paramId == 2) {
            sellFeeRate = newValue;
        } else if (paramId == 3) {
            profitTaxRate = newValue;
        } else if (paramId == 4) {
            feeFloorBps = uint16(newValue);
            feeNodeBps = uint16(BPS_DENOMINATOR - newValue - feeIssuerBps - feePlatformBps);
        } else if (paramId == 5) {
            feeIssuerBps = uint16(newValue);
            feeNodeBps = uint16(BPS_DENOMINATOR - feeFloorBps - newValue - feePlatformBps);
        } else if (paramId == 6) {
            feePlatformBps = uint16(newValue);
            feeNodeBps = uint16(BPS_DENOMINATOR - feeFloorBps - feeIssuerBps - newValue);
        } else if (paramId >= 7 && paramId <= 9) {
            (taxFloorBps, taxIssuerBps, taxPlatformBps) = _previewTaxSplit(paramId, newValue);
            taxNodeBps = uint16(BPS_DENOMINATOR - taxFloorBps - taxIssuerBps - taxPlatformBps);
        } else if (paramId == 10) {
            lpFeeCreatorBps = uint16(newValue);
            lpFeeNodeBps = uint16(BPS_DENOMINATOR - newValue - lpFeePlatformBps);
        } else if (paramId == 11) {
            lpFeePlatformBps = uint16(newValue);
            lpFeeNodeBps = uint16(BPS_DENOMINATOR - lpFeeCreatorBps - newValue);
        } else {
            revert InvalidProposal();
        }

        if (paramId <= 6) {
            emit FeePolicyUpdated(
                buyFeeRate,
                sellFeeRate,
                profitTaxRate,
                feeFloorBps,
                feeNodeBps,
                feeIssuerBps,
                feePlatformBps
            );
        } else if (paramId <= 9) {
            emit FeePolicyUpdated(
                buyFeeRate,
                sellFeeRate,
                profitTaxRate,
                taxFloorBps,
                taxNodeBps,
                taxIssuerBps,
                taxPlatformBps
            );
        }
    }

    function _syncPrice() internal {
        currentPrice = ICurveTable(curveTable).effectivePriceAtSupply(totalSupply(), floorPrice);
    }

    function _ratchet() internal {
        uint256 redeemable = totalSupply() - supplyPledged;
        if (redeemable == 0) return;

        uint256 candidate = floorPool * WAD / redeemable;
        if (candidate >= floorPrice * RATCHET_NUMERATOR / RATCHET_DENOMINATOR) {
            uint256 old = floorPrice;
            floorPrice = candidate;
            if (currentPrice < candidate) {
                currentPrice = candidate;
            }
            emit FloorRatchet(old, candidate, floorPool, redeemable);
        }
    }

    function _checkCoreInvariant() internal view {
        if (totalSupply() != supplyUserTotal + supplyNode + supplyPledged) {
            revert InvariantViolation();
        }
        if (projectState == ProjectState.LaunchFailed || projectState == ProjectState.Graduated) {
            _checkAltTokenInvariant();
            return;
        }
        uint256 redeemable = totalSupply() - supplyPledged;
        if (redeemable > 0 && floorPool < floorPrice * redeemable / WAD) {
            revert InvariantViolation();
        }
        if (redeemable > 0) {
            uint256 committedFloor = floorPrice * redeemable / WAD;
            uint256 floorRemainder = floorPool - committedFloor;
            uint256 maxRemainder = floorPrice.mulDiv(redeemable, 5 * WAD, Math.Rounding.Floor) + redeemable;
            if (floorRemainder >= maxRemainder) {
                revert InvariantViolation();
            }
        }
        uint256 liability = ICurveTable(curveTable).effectiveAreaBetween(0, totalSupply(), floorPrice);
        uint256 pledgedCredit = floorPrice * supplyPledged / WAD;
        uint256 lCash = liability > pledgedCredit ? liability - pledgedCredit : 0;
        if (reserveCash < lCash) {
            revert InvariantViolation();
        }
        if (supplyPledged * 100 > totalSupply() * 70) {
            revert InvariantViolation();
        }
        _checkAltTokenInvariant();
    }

    function _checkAltTokenInvariant() internal view {
        if (address(altToken) == address(0)) return;
        uint256 outstanding = totalAltTokenLocked - totalAltTokenClaimed;
        if (altToken.balanceOf(address(this)) < outstanding) {
            revert InvariantViolation();
        }
    }
}
