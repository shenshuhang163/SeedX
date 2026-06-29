// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ICurveTable} from "../interfaces/ICurveTable.sol";
import {SeedXProject} from "../project/SeedXProject.sol";

contract SeedXPlatform {
    using SafeERC20 for IERC20;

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
        uint16 maxNodePurchaseBps;
        uint256 governanceVotingPeriod;
        uint256 governanceTimelock;
        uint256 graduationMinTradingDuration;
        uint256 graduationNotice;
        uint256 graduationVolumeWindow;
        bytes32 curveParamsHash;
        bool enabled;
    }

    struct CreateProjectParams {
        string tokenName;
        string tokenSymbol;
        bytes32 scaleTier;
        uint256 nodeCount;
        uint256 nodePrice;
        uint256 nodeSaleDuration;
        address altToken;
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
    }

    IERC20 public immutable stableToken;
    address public immutable platformPayout;
    address public immutable platformAdmin;
    address public immutable projectImplementation;
    uint256 public creationFee;

    mapping(bytes32 => ScaleTierConfig) public scaleTiers;
    mapping(bytes32 => address) public projectBySymbol;
    address[] public allProjects;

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
        uint16 maxNodePurchaseBps,
        uint256 governanceVotingPeriod,
        uint256 governanceTimelock,
        uint256 graduationMinTradingDuration,
        uint256 graduationNotice,
        uint256 graduationVolumeWindow,
        bytes32 curveParamsHash,
        bool enabled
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
    error ContractCaller();

    modifier onlyEOA() {
        if (msg.sender.code.length != 0 || msg.sender != tx.origin) revert ContractCaller();
        _;
    }

    modifier onlyPlatformAdmin() {
        if (msg.sender != platformAdmin) revert Unauthorized();
        _;
    }

    constructor(
        address stableToken_,
        address platformPayout_,
        address platformAdmin_,
        address projectImplementation_,
        uint256 creationFee_
    ) {
        if (
            stableToken_ == address(0) ||
            platformPayout_ == address(0) ||
            platformAdmin_ == address(0) ||
            projectImplementation_ == address(0)
        ) {
            revert ZeroAddress();
        }
        stableToken = IERC20(stableToken_);
        platformPayout = platformPayout_;
        platformAdmin = platformAdmin_;
        projectImplementation = projectImplementation_;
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
        uint16 maxNodePurchaseBps,
        uint256 governanceVotingPeriod,
        uint256 governanceTimelock,
        uint256 graduationMinTradingDuration,
        uint256 graduationNotice,
        uint256 graduationVolumeWindow,
        bytes32 curveParamsHash,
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
                minNodePrice < 100 ether ||
                defaultNodePrice < minNodePrice ||
                defaultNodePrice > maxNodePrice ||
                maxNodePurchaseBps == 0 ||
                maxNodePurchaseBps > 10_000 ||
                minNodeCount * maxNodePurchaseBps / 10_000 == 0 ||
                governanceVotingPeriod == 0 ||
                governanceTimelock == 0 ||
                graduationMinTradingDuration == 0 ||
                graduationNotice == 0 ||
                graduationVolumeWindow == 0 ||
                curveParamsHash == bytes32(0)
            ) {
                revert InvalidConfig();
            }
            _validateLaunchFeasibility(curveTable, fOpen, defaultNodeCount, defaultNodePrice);
            _validateLaunchFeasibility(curveTable, fOpen, maxNodeCount, maxNodePrice);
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
            maxNodePurchaseBps: maxNodePurchaseBps,
            governanceVotingPeriod: governanceVotingPeriod,
            governanceTimelock: governanceTimelock,
            graduationMinTradingDuration: graduationMinTradingDuration,
            graduationNotice: graduationNotice,
            graduationVolumeWindow: graduationVolumeWindow,
            curveParamsHash: curveParamsHash,
            enabled: enabled
        });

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
            maxNodePurchaseBps,
            governanceVotingPeriod,
            governanceTimelock,
            graduationMinTradingDuration,
            graduationNotice,
            graduationVolumeWindow,
            curveParamsHash,
            enabled
        );
    }

    function updateCreationFee(uint256 newFee) external onlyPlatformAdmin {
        uint256 oldFee = creationFee;
        creationFee = newFee;
        emit CreationFeeUpdated(oldFee, newFee);
    }

    function createProject(CreateProjectParams calldata params) external onlyEOA returns (address project) {
        bytes32 symbolKey = _validateAndHashSymbol(params.tokenSymbol);
        if (projectBySymbol[symbolKey] != address(0)) revert SymbolAlreadyUsed();

        ScaleTierConfig memory tier = scaleTiers[params.scaleTier];
        if (!tier.enabled) revert ScaleTierNotEnabled();
        if (params.altToken == address(stableToken)) revert InvalidConfig();
        if ((params.altToken == address(0)) != (params.altTokenPerNode == 0)) revert InvalidConfig();
        if (params.altToken != address(0) && params.altToken.code.length == 0) revert InvalidConfig();

        uint256 nodeCount = params.nodeCount == 0 ? tier.defaultNodeCount : params.nodeCount;
        uint256 nodePrice = params.nodePrice == 0 ? tier.defaultNodePrice : params.nodePrice;
        if (nodeCount < tier.minNodeCount || nodeCount > tier.maxNodeCount) revert InvalidConfig();
        if (nodePrice < tier.minNodePrice || nodePrice > tier.maxNodePrice) revert InvalidConfig();
        _validateLaunchFeasibility(tier.curveTable, tier.fOpen, nodeCount, nodePrice);

        SeedXProject.Config memory config = SeedXProject.Config({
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
            fOpen: tier.fOpen,
            nodeSaleDuration: params.nodeSaleDuration,
            maxNodePurchaseBps: tier.maxNodePurchaseBps,
            governanceVotingPeriod: tier.governanceVotingPeriod,
            governanceTimelock: tier.governanceTimelock,
            graduationMinTradingDuration: tier.graduationMinTradingDuration,
            graduationNotice: tier.graduationNotice,
            graduationVolumeWindow: tier.graduationVolumeWindow,
            altTokenPerNode: params.altTokenPerNode,
            buyFeeRate: params.buyFeeRate,
            sellFeeRate: params.sellFeeRate,
            profitTaxRate: params.profitTaxRate,
            minSingleBuy: params.minSingleBuy,
            maxSingleBuy: params.maxSingleBuy,
            feeFloorBps: params.feeFloorBps,
            feeNodeBps: params.feeNodeBps,
            feeIssuerBps: params.feeIssuerBps,
            feePlatformBps: params.feePlatformBps,
            taxFloorBps: params.taxFloorBps,
            taxNodeBps: params.taxNodeBps,
            taxIssuerBps: params.taxIssuerBps,
            taxPlatformBps: params.taxPlatformBps,
            curveParamsHash: tier.curveParamsHash
        });

        project = Clones.clone(projectImplementation);
        SeedXProject(project).initialize(config);
        projectBySymbol[symbolKey] = project;
        allProjects.push(project);

        if (creationFee > 0) {
            stableToken.safeTransferFrom(msg.sender, platformPayout, creationFee);
            emit PlatformIncomeRecorded(0, project, msg.sender, creationFee, platformPayout);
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
