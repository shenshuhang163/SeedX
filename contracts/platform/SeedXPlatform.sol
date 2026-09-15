// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ICurveTable} from "../interfaces/ICurveTable.sol";
import {IPlatformRevenueRecipient} from "../interfaces/IPlatformRevenueRecipient.sol";
import {CurveTableRegistry} from "../curve/CurveTableRegistry.sol";
import {PancakeInfinityCLGraduationAdapter} from "../adapters/PancakeInfinityCLGraduationAdapter.sol";
import {UniswapV4GraduationAdapter} from "../adapters/UniswapV4GraduationAdapter.sol";
import {SeedXProject} from "../project/SeedXProject.sol";
import {SeedXProjectRules} from "../libraries/SeedXProjectRules.sol";

contract SeedXPlatform {
    using SafeERC20 for IERC20;

    uint8 public constant GRADUATION_VENUE_PANCAKE_INFINITY = 0;
    uint8 public constant GRADUATION_VENUE_UNISWAP_V4 = 1;
    uint256 public constant NODE_RAISE_TARGET_UNITS = 30_000;
    uint256 public constant PRODUCTION_CURVE_POINT_COUNT = 513;
    uint256 public constant DEFAULT_BUY_FEE_RATE = 30_000;
    uint256 public constant DEFAULT_SELL_FEE_RATE = 50_000;
    uint256 public constant DEFAULT_PROFIT_TAX_RATE = 200_000;
    uint16 public constant FIXED_FLOOR_BPS = 6_000;
    uint16 public constant FIXED_PLATFORM_BPS = 1_000;
    uint16 public constant FLEXIBLE_SPLIT_BPS = 3_000;
    uint16 public constant DEFAULT_NODE_BPS = 2_000;
    uint16 public constant DEFAULT_ISSUER_BPS = 1_000;
    uint256 private constant MAX_GRADUATION_MIN_TRADING_DURATION = 180 days;
    uint256 private constant BPS_DENOMINATOR = 10_000;

    struct ScaleTierConfig {
        address curveTable;
        address graduationAdapter;
        uint256 fOpen;
        uint256 minNodeCount;
        uint256 defaultNodeCount;
        uint256 maxNodeCount;
        uint256 minNodePrice;
        uint256 defaultNodePrice;
        uint256 maxNodePrice;
        uint256 nodeSaleDuration;
        uint256 nodeVestingCliffDuration;
        uint256 nodeVestingTotalDuration;
        uint256 governanceVotingPeriod;
        uint256 governanceTimelock;
        uint256 graduationMinTradingDuration;
        uint256 graduationNotice;
        uint256 graduationVolumeWindow;
        uint256 graduationTurnoverThresholdBps;
        bytes32 curveParamsHash;
        bytes32 curvePointsHash;
        bool enabled;
    }

    struct TierEconomicPolicy {
        uint256 buyFeeRate;
        uint256 sellFeeRate;
        uint256 profitTaxRate;
    }

    struct TierDistributionPolicy {
        uint16 floorBps;
        uint16 nodeBps;
        uint16 issuerBps;
        uint16 platformBps;
    }

    struct CreateProjectParams {
        string tokenName;
        string tokenSymbol;
        bytes32 scaleTier;
        uint256 nodeCount;
        uint256 nodePrice;
        uint256 maxNodesPerAddress;
        address altToken;
        uint256 altTokenPerNode;
        uint256 minSingleBuy;
        uint16 feeNodeBps;
        uint16 feeIssuerBps;
        uint16 taxNodeBps;
        uint16 taxIssuerBps;
        uint256 maxCreationFee;
        uint64 expectedTierVersion;
        uint256 deadline;
    }

    IERC20 public immutable stableToken;
    uint8 public immutable stableDecimals;
    uint256 public immutable stableUnit;
    uint256 public immutable nodeRaiseTarget;
    address public immutable platformPayout;
    address public immutable platformAdmin;
    address public immutable creationFeeAdmin;
    address public immutable projectImplementation;
    CurveTableRegistry public immutable curveRegistry;
    address public immutable trustedGraduationAdapter;
    bytes32 public immutable trustedGraduationAdapterCodeHash;
    uint8 public immutable graduationVenue;
    uint256 public creationFee;

    mapping(bytes32 => ScaleTierConfig) public scaleTiers;
    mapping(bytes32 => uint64) public scaleTierVersion;
    mapping(bytes32 => TierEconomicPolicy) private _tierEconomicPolicies;
    mapping(bytes32 => bytes32) public curveCodeHashByTier;
    mapping(bytes32 => address) public projectBySymbol;
    address[] public allProjects;
    mapping(bytes32 => TierDistributionPolicy) private _tierDistributionPolicies;

    event ScaleTierUpdated(
        bytes32 indexed scaleTier,
        address indexed curveTable,
        address indexed graduationAdapter,
        uint256 fOpen,
        uint256 minNodeCount,
        uint256 defaultNodeCount,
        uint256 maxNodeCount,
        uint256 minNodePrice,
        uint256 defaultNodePrice,
        uint256 maxNodePrice,
        uint256 nodeSaleDuration,
        uint256 nodeVestingCliffDuration,
        uint256 nodeVestingTotalDuration,
        uint256 governanceVotingPeriod,
        uint256 governanceTimelock,
        uint256 graduationMinTradingDuration,
        uint256 graduationNotice,
        uint256 graduationVolumeWindow,
        uint256 graduationTurnoverThresholdBps,
        bytes32 curveParamsHash,
        bytes32 curvePointsHash,
        bool enabled
    );
    event ScaleTierVersionUpdated(bytes32 indexed scaleTier, uint64 version);
    event TierEconomicPolicyUpdated(
        bytes32 indexed scaleTier,
        uint256 buyFeeRate,
        uint256 sellFeeRate,
        uint256 profitTaxRate,
        uint64 version
    );
    event TierDistributionPolicyUpdated(
        bytes32 indexed scaleTier,
        uint16 floorBps,
        uint16 nodeBps,
        uint16 issuerBps,
        uint16 platformBps,
        uint64 version
    );
    event CreationFeeUpdated(uint256 oldFee, uint256 newFee);
    event ProjectCreated(
        address indexed project,
        address indexed issuer,
        string tokenName,
        string tokenSymbol,
        bytes32 indexed scaleTier,
        bytes32 curveParamsHash
    );
    event PlatformIncomeRecorded(uint8 indexed source, address indexed project, address indexed payer, uint256 amount, address payout);

    error ZeroAddress();
    error Unauthorized();
    error InvalidConfig();
    error InvalidSymbol();
    error SymbolAlreadyUsed();
    error ScaleTierNotEnabled();
    error LaunchNotFeasible();
    /// @dev Retained in the ABI for compatibility; caller-type restrictions are no longer enforced.
    error ContractCaller();
    error StableTransferMismatch();
    error CreationFeeSlippage();
    error ScaleTierChanged();
    error TransactionExpired();

    modifier onlyPlatformAdmin() {
        if (msg.sender != platformAdmin) revert Unauthorized();
        _;
    }

    modifier onlyCreationFeeAdmin() {
        if (msg.sender != creationFeeAdmin) revert Unauthorized();
        _;
    }

    constructor(
        address stableToken_,
        address platformPayout_,
        address platformAdmin_,
        address creationFeeAdmin_,
        address projectImplementation_,
        uint256 creationFee_,
        address curveRegistry_,
        address positionManager_,
        address poolManager_,
        address permit2_,
        uint24 poolFee_,
        int24 tickSpacing_,
        uint8 graduationVenue_,
        bytes32 uniswapHookSalt_
    ) {
        if (
            stableToken_ == address(0) ||
            platformPayout_ == address(0) ||
            platformAdmin_ == address(0) ||
            creationFeeAdmin_ == address(0) ||
            projectImplementation_ == address(0) ||
            curveRegistry_ == address(0) ||
            positionManager_ == address(0) ||
            poolManager_ == address(0) ||
            permit2_ == address(0)
        ) {
            revert ZeroAddress();
        }
        if (
            stableToken_.code.length == 0 || projectImplementation_.code.length == 0
                || curveRegistry_.code.length == 0
        ) revert InvalidConfig();
        uint8 stableDecimals_ = IERC20Metadata(stableToken_).decimals();
        if (stableDecimals_ < 6 || stableDecimals_ > 18) revert InvalidConfig();

        address adapter;
        if (graduationVenue_ == GRADUATION_VENUE_PANCAKE_INFINITY) {
            adapter = address(new PancakeInfinityCLGraduationAdapter(
                positionManager_, poolManager_, permit2_, poolFee_, tickSpacing_
            ));
        } else if (graduationVenue_ == GRADUATION_VENUE_UNISWAP_V4) {
            adapter = address(new UniswapV4GraduationAdapter(
                positionManager_, poolManager_, permit2_, poolFee_, tickSpacing_, uniswapHookSalt_
            ));
        } else {
            revert InvalidConfig();
        }
        stableToken = IERC20(stableToken_);
        stableDecimals = stableDecimals_;
        stableUnit = 10 ** uint256(stableDecimals_);
        nodeRaiseTarget = NODE_RAISE_TARGET_UNITS * stableUnit;
        platformPayout = platformPayout_;
        platformAdmin = platformAdmin_;
        creationFeeAdmin = creationFeeAdmin_;
        projectImplementation = projectImplementation_;
        curveRegistry = CurveTableRegistry(curveRegistry_);
        trustedGraduationAdapter = adapter;
        trustedGraduationAdapterCodeHash = adapter.codehash;
        graduationVenue = graduationVenue_;
        creationFee = creationFee_;
    }

    function setScaleTier(
        bytes32 scaleTier,
        address curveTable,
        address graduationAdapter,
        uint256 fOpen,
        uint256 minNodeCount,
        uint256 defaultNodeCount,
        uint256 maxNodeCount,
        uint256 minNodePrice,
        uint256 defaultNodePrice,
        uint256 maxNodePrice,
        uint256 nodeSaleDuration,
        uint256 nodeVestingCliffDuration,
        uint256 nodeVestingTotalDuration,
        uint256 governanceVotingPeriod,
        uint256 governanceTimelock,
        uint256 graduationMinTradingDuration,
        uint256 graduationNotice,
        uint256 graduationVolumeWindow,
        uint256 graduationTurnoverThresholdBps,
        bytes32 curveParamsHash,
        bytes32 curvePointsHash,
        bool enabled
    ) external onlyPlatformAdmin {
        if (scaleTier == bytes32(0)) revert InvalidConfig();
        if (enabled) {
            if (
                curveTable == address(0) ||
                graduationAdapter == address(0) ||
                fOpen == 0 ||
                minNodeCount < 100 ||
                defaultNodeCount < minNodeCount ||
                defaultNodeCount > maxNodeCount ||
                minNodePrice < 100 * stableUnit ||
                defaultNodePrice < minNodePrice ||
                defaultNodePrice > maxNodePrice ||
                nodeRaiseTarget % defaultNodeCount != 0 ||
                defaultNodePrice != nodeRaiseTarget / defaultNodeCount ||
                nodeSaleDuration == 0 ||
                nodeVestingCliffDuration == 0 ||
                nodeVestingTotalDuration <= nodeVestingCliffDuration ||
                governanceVotingPeriod == 0 ||
                governanceTimelock == 0 ||
                graduationMinTradingDuration == 0 ||
                graduationMinTradingDuration > MAX_GRADUATION_MIN_TRADING_DURATION ||
                graduationNotice == 0 ||
                graduationVolumeWindow == 0 ||
                graduationTurnoverThresholdBps == 0 ||
                graduationTurnoverThresholdBps > BPS_DENOMINATOR ||
                curveParamsHash == bytes32(0) ||
                curvePointsHash == bytes32(0) ||
                curveTable.code.length == 0 ||
                graduationAdapter != trustedGraduationAdapter ||
                graduationAdapter.codehash != trustedGraduationAdapterCodeHash ||
                !curveRegistry.isRegistered(curveTable, curveParamsHash, curvePointsHash)
            ) {
                revert InvalidConfig();
            }
            if (
                ICurveTable(curveTable).paramsHash() != curveParamsHash ||
                ICurveTable(curveTable).pointsHash() != curvePointsHash ||
                ICurveTable(curveTable).rawPriceAtSupply(0) != fOpen ||
                !ICurveTable(curveTable).productionTable() ||
                ICurveTable(curveTable).pointCount() != PRODUCTION_CURVE_POINT_COUNT
            ) revert InvalidConfig();
            _validateLaunchFeasibility(curveTable, fOpen, defaultNodeCount, defaultNodePrice);
            curveCodeHashByTier[scaleTier] = curveTable.codehash;
        } else {
            delete curveCodeHashByTier[scaleTier];
        }

        scaleTiers[scaleTier] = ScaleTierConfig({
            curveTable: curveTable,
            graduationAdapter: graduationAdapter,
            fOpen: fOpen,
            minNodeCount: minNodeCount,
            defaultNodeCount: defaultNodeCount,
            maxNodeCount: maxNodeCount,
            minNodePrice: minNodePrice,
            defaultNodePrice: defaultNodePrice,
            maxNodePrice: maxNodePrice,
            nodeSaleDuration: nodeSaleDuration,
            nodeVestingCliffDuration: nodeVestingCliffDuration,
            nodeVestingTotalDuration: nodeVestingTotalDuration,
            governanceVotingPeriod: governanceVotingPeriod,
            governanceTimelock: governanceTimelock,
            graduationMinTradingDuration: graduationMinTradingDuration,
            graduationNotice: graduationNotice,
            graduationVolumeWindow: graduationVolumeWindow,
            graduationTurnoverThresholdBps: graduationTurnoverThresholdBps,
            curveParamsHash: curveParamsHash,
            curvePointsHash: curvePointsHash,
            enabled: enabled
        });
        uint64 version = scaleTierVersion[scaleTier] + 1;
        scaleTierVersion[scaleTier] = version;

        emit ScaleTierUpdated(
            scaleTier,
            curveTable,
            graduationAdapter,
            fOpen,
            minNodeCount,
            defaultNodeCount,
            maxNodeCount,
            minNodePrice,
            defaultNodePrice,
            maxNodePrice,
            nodeSaleDuration,
            nodeVestingCliffDuration,
            nodeVestingTotalDuration,
            governanceVotingPeriod,
            governanceTimelock,
            graduationMinTradingDuration,
            graduationNotice,
            graduationVolumeWindow,
            graduationTurnoverThresholdBps,
            curveParamsHash,
            curvePointsHash,
            enabled
        );
        emit ScaleTierVersionUpdated(scaleTier, version);
    }

    function setTierEconomicPolicy(
        bytes32 scaleTier,
        uint256 buyFeeRate,
        uint256 sellFeeRate,
        uint256 profitTaxRate
    ) external onlyPlatformAdmin {
        if (!scaleTiers[scaleTier].enabled) revert ScaleTierNotEnabled();
        _validateTierEconomicPolicy(buyFeeRate, sellFeeRate, profitTaxRate);

        _tierEconomicPolicies[scaleTier] = TierEconomicPolicy({
            buyFeeRate: buyFeeRate,
            sellFeeRate: sellFeeRate,
            profitTaxRate: profitTaxRate
        });
        uint64 version = scaleTierVersion[scaleTier] + 1;
        scaleTierVersion[scaleTier] = version;

        emit TierEconomicPolicyUpdated(scaleTier, buyFeeRate, sellFeeRate, profitTaxRate, version);
        emit ScaleTierVersionUpdated(scaleTier, version);
    }

    function tierEconomicPolicy(bytes32 scaleTier) public view returns (TierEconomicPolicy memory policy) {
        policy = _tierEconomicPolicies[scaleTier];
        if (policy.buyFeeRate == 0) {
            policy = TierEconomicPolicy({
                buyFeeRate: DEFAULT_BUY_FEE_RATE,
                sellFeeRate: DEFAULT_SELL_FEE_RATE,
                profitTaxRate: DEFAULT_PROFIT_TAX_RATE
            });
        }
    }

    function setTierDistributionPolicy(
        bytes32 scaleTier,
        uint16 floorBps,
        uint16 nodeBps,
        uint16 issuerBps,
        uint16 platformBps
    ) external onlyPlatformAdmin {
        if (!scaleTiers[scaleTier].enabled) revert ScaleTierNotEnabled();
        _validateTierDistributionPolicy(floorBps, nodeBps, issuerBps, platformBps);

        _tierDistributionPolicies[scaleTier] = TierDistributionPolicy({
            floorBps: floorBps,
            nodeBps: nodeBps,
            issuerBps: issuerBps,
            platformBps: platformBps
        });
        uint64 version = scaleTierVersion[scaleTier] + 1;
        scaleTierVersion[scaleTier] = version;

        emit TierDistributionPolicyUpdated(
            scaleTier, floorBps, nodeBps, issuerBps, platformBps, version
        );
        emit ScaleTierVersionUpdated(scaleTier, version);
    }

    function tierDistributionPolicy(bytes32 scaleTier)
        public
        view
        returns (TierDistributionPolicy memory policy)
    {
        policy = _tierDistributionPolicies[scaleTier];
        if (uint256(policy.floorBps) + policy.nodeBps + policy.issuerBps + policy.platformBps == 0) {
            policy = TierDistributionPolicy({
                floorBps: FIXED_FLOOR_BPS,
                nodeBps: DEFAULT_NODE_BPS,
                issuerBps: DEFAULT_ISSUER_BPS,
                platformBps: FIXED_PLATFORM_BPS
            });
        }
    }

    function updateCreationFee(uint256 newFee) external onlyCreationFeeAdmin {
        uint256 oldFee = creationFee;
        creationFee = newFee;
        emit CreationFeeUpdated(oldFee, newFee);
    }

    function createProject(CreateProjectParams calldata params) external returns (address project) {
        if (block.timestamp > params.deadline) revert TransactionExpired();
        if (creationFee > params.maxCreationFee) revert CreationFeeSlippage();

        bytes32 symbolKey = _validateAndHashSymbol(params.tokenSymbol);
        if (projectBySymbol[symbolKey] != address(0)) revert SymbolAlreadyUsed();
        if (
            bytes(params.tokenName).length == 0 || bytes(params.tokenName).length > 32
                || params.minSingleBuy < stableUnit
        ) revert InvalidConfig();

        ScaleTierConfig memory tier = scaleTiers[params.scaleTier];
        if (scaleTierVersion[params.scaleTier] != params.expectedTierVersion) revert ScaleTierChanged();
        if (!tier.enabled) revert ScaleTierNotEnabled();
        if (
            !curveRegistry.isRegistered(tier.curveTable, tier.curveParamsHash, tier.curvePointsHash)
                || curveCodeHashByTier[params.scaleTier] == bytes32(0)
                || tier.curveTable.codehash != curveCodeHashByTier[params.scaleTier]
                || tier.graduationAdapter != trustedGraduationAdapter
                || tier.graduationAdapter.codehash != trustedGraduationAdapterCodeHash
        ) revert InvalidConfig();
        if (params.altToken == address(stableToken)) revert InvalidConfig();
        if ((params.altToken == address(0)) != (params.altTokenPerNode == 0)) revert InvalidConfig();
        if (params.altToken != address(0) && params.altToken.code.length == 0) revert InvalidConfig();

        uint256 nodeCount = params.nodeCount == 0 ? tier.defaultNodeCount : params.nodeCount;
        uint256 nodePrice = params.nodePrice == 0 ? tier.defaultNodePrice : params.nodePrice;
        if (nodeCount < tier.minNodeCount || nodeCount > tier.maxNodeCount) revert InvalidConfig();
        if (nodePrice < tier.minNodePrice || nodePrice > tier.maxNodePrice) revert InvalidConfig();
        if (nodeRaiseTarget % nodeCount != 0 || nodePrice != nodeRaiseTarget / nodeCount) revert InvalidConfig();
        if (params.maxNodesPerAddress == 0 || params.maxNodesPerAddress > nodeCount) revert InvalidConfig();
        _validateLaunchFeasibility(tier.curveTable, tier.fOpen, nodeCount, nodePrice);

        TierEconomicPolicy memory policy = tierEconomicPolicy(params.scaleTier);
        TierDistributionPolicy memory distribution = tierDistributionPolicy(params.scaleTier);
        (uint16 feeNodeBps, uint16 feeIssuerBps) = _resolveProjectSplit(
            params.feeNodeBps, params.feeIssuerBps, distribution.nodeBps, distribution.issuerBps
        );
        (uint16 taxNodeBps, uint16 taxIssuerBps) = _resolveProjectSplit(
            params.taxNodeBps, params.taxIssuerBps, distribution.nodeBps, distribution.issuerBps
        );
        _validateTierDistributionPolicy(
            distribution.floorBps, feeNodeBps, feeIssuerBps, distribution.platformBps
        );

        SeedXProjectRules.ProjectConfig memory config = SeedXProjectRules.ProjectConfig({
            issuer: msg.sender,
            platformPayout: platformPayout,
            stableToken: address(stableToken),
            curveTable: tier.curveTable,
            graduationAdapter: tier.graduationAdapter,
            altToken: params.altToken,
            tokenName: params.tokenName,
            tokenSymbol: params.tokenSymbol,
            nodeCount: nodeCount,
            nodePrice: nodePrice,
            maxNodesPerAddress: params.maxNodesPerAddress,
            fOpen: tier.fOpen,
            nodeSaleDuration: tier.nodeSaleDuration,
            nodeVestingCliffDuration: tier.nodeVestingCliffDuration,
            nodeVestingTotalDuration: tier.nodeVestingTotalDuration,
            governanceVotingPeriod: tier.governanceVotingPeriod,
            governanceTimelock: tier.governanceTimelock,
            graduationMinTradingDuration: tier.graduationMinTradingDuration,
            graduationNotice: tier.graduationNotice,
            graduationVolumeWindow: tier.graduationVolumeWindow,
            graduationTurnoverThresholdBps: tier.graduationTurnoverThresholdBps,
            altTokenPerNode: params.altTokenPerNode,
            buyFeeRate: policy.buyFeeRate,
            sellFeeRate: policy.sellFeeRate,
            profitTaxRate: policy.profitTaxRate,
            minSingleBuy: params.minSingleBuy,
            feeFloorBps: distribution.floorBps,
            feeNodeBps: feeNodeBps,
            feeIssuerBps: feeIssuerBps,
            feePlatformBps: distribution.platformBps,
            taxFloorBps: distribution.floorBps,
            taxNodeBps: taxNodeBps,
            taxIssuerBps: taxIssuerBps,
            taxPlatformBps: distribution.platformBps,
            curveParamsHash: tier.curveParamsHash
        });

        project = Clones.clone(projectImplementation);
        SeedXProject(project).initialize(config);
        if (
            SeedXProject(project).issuer() != msg.sender
                || address(SeedXProject(project).stableToken()) != address(stableToken)
                || SeedXProject(project).curveTable() != tier.curveTable
        ) revert InvalidConfig();
        projectBySymbol[symbolKey] = project;
        allProjects.push(project);

        if (creationFee > 0) {
            address revenueRecipient = _platformRevenueRecipient();
            uint256 payerBefore = stableToken.balanceOf(msg.sender);
            uint256 payoutBefore = stableToken.balanceOf(revenueRecipient);
            stableToken.safeTransferFrom(msg.sender, revenueRecipient, creationFee);
            uint256 payerAfter = stableToken.balanceOf(msg.sender);
            uint256 payoutAfter = stableToken.balanceOf(revenueRecipient);
            if (
                payoutAfter < payoutBefore || payoutAfter - payoutBefore != creationFee || payerAfter > payerBefore
                    || payerBefore - payerAfter != creationFee
            ) revert StableTransferMismatch();
            emit PlatformIncomeRecorded(0, project, msg.sender, creationFee, revenueRecipient);
        }

        emit ProjectCreated(
            project,
            msg.sender,
            params.tokenName,
            params.tokenSymbol,
            params.scaleTier,
            tier.curveParamsHash
        );
    }

    function _platformRevenueRecipient() internal view returns (address recipient) {
        recipient = platformPayout;
        (bool success, bytes memory result) = platformPayout.staticcall(
            abi.encodeCall(IPlatformRevenueRecipient.revenueRecipient, ())
        );
        if (success && result.length >= 32) {
            address configuredRecipient = abi.decode(result, (address));
            if (configuredRecipient != address(0) && configuredRecipient != platformPayout) {
                recipient = configuredRecipient;
            }
        }
    }

    function projectCount() external view returns (uint256) {
        return allProjects.length;
    }

    function _validateAndHashSymbol(string calldata symbol) internal pure returns (bytes32) {
        bytes calldata raw = bytes(symbol);
        if (raw.length == 0 || raw.length > 10) revert InvalidSymbol();

        uint8 first = uint8(raw[0]);
        if (first < 65 || first > 90) revert InvalidSymbol();

        for (uint256 i = 1; i < raw.length; i++) {
            uint8 char = uint8(raw[i]);
            bool isUpper = char >= 65 && char <= 90;
            bool isDigit = char >= 48 && char <= 57;
            if (!isUpper && !isDigit) revert InvalidSymbol();
        }

        return keccak256(raw);
    }

    function _validateTierEconomicPolicy(
        uint256 buyFeeRate,
        uint256 sellFeeRate,
        uint256 profitTaxRate
    ) internal pure {
        if (
            buyFeeRate < 100 || buyFeeRate > 50_000 || buyFeeRate % 100 != 0
                || sellFeeRate < 100 || sellFeeRate > 50_000 || sellFeeRate % 100 != 0
                || profitTaxRate > 300_000 || profitTaxRate % 100 != 0
        ) revert InvalidConfig();
    }

    function _validateTierDistributionPolicy(
        uint16 floorBps,
        uint16 nodeBps,
        uint16 issuerBps,
        uint16 platformBps
    ) internal pure {
        if (
            uint256(floorBps) + platformBps != BPS_DENOMINATOR - FLEXIBLE_SPLIT_BPS
                || uint256(nodeBps) + issuerBps != FLEXIBLE_SPLIT_BPS
        ) {
            revert InvalidConfig();
        }

        uint256 nonFloorBps = uint256(nodeBps) + issuerBps + platformBps;
        if (nonFloorBps == 0) revert InvalidConfig();
        uint256 lpNodeBps = uint256(nodeBps) * BPS_DENOMINATOR / nonFloorBps;
        if (BPS_DENOMINATOR - lpNodeBps < 1_000) revert InvalidConfig();
    }

    function _resolveProjectSplit(
        uint16 nodeBps,
        uint16 issuerBps,
        uint16 defaultNodeBps,
        uint16 defaultIssuerBps
    )
        internal
        pure
        returns (uint16 resolvedNodeBps, uint16 resolvedIssuerBps)
    {
        if (nodeBps == 0 && issuerBps == 0) return (defaultNodeBps, defaultIssuerBps);
        if (uint256(nodeBps) + issuerBps != FLEXIBLE_SPLIT_BPS) revert InvalidConfig();
        return (nodeBps, issuerBps);
    }

    function _validateLaunchFeasibility(
        address curveTable,
        uint256 fOpen,
        uint256 nodeCount,
        uint256 nodePrice
    ) internal view {
        uint256 nodeTarget = nodeCount * nodePrice;
        uint256 nodeTokenUnit = nodePrice * 1e18 / fOpen;
        if (nodeTokenUnit == 0) revert InvalidConfig();

        uint256 nodeSupply = nodeCount * nodeTokenUnit;
        uint256 floorPrice = nodeTarget * 1e18 / nodeSupply;
        uint256 liability = ICurveTable(curveTable).effectiveAreaBetween(0, nodeSupply, floorPrice);
        if (nodeTarget < liability) revert LaunchNotFeasible();
    }

}
