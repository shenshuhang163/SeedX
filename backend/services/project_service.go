package services

import (
	"context"
	"errors"
	"fmt"
	"math/big"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
	"golang.org/x/sync/singleflight"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

var zeroHexAddress = "0x0000000000000000000000000000000000000000"
var (
	erc20MetadataFlight       singleflight.Group
	platformCreationFeeFlight singleflight.Group
	lpFeeCollectPreviewFlight singleflight.Group
)

const erc20MetadataABI = `[
	{"inputs":[],"name":"name","outputs":[{"internalType":"string","name":"","type":"string"}],"stateMutability":"view","type":"function"},
	{"inputs":[],"name":"symbol","outputs":[{"internalType":"string","name":"","type":"string"}],"stateMutability":"view","type":"function"},
	{"inputs":[],"name":"decimals","outputs":[{"internalType":"uint8","name":"","type":"uint8"}],"stateMutability":"view","type":"function"},
	{"inputs":[{"internalType":"address","name":"owner","type":"address"}],"name":"balanceOf","outputs":[{"internalType":"uint256","name":"","type":"uint256"}],"stateMutability":"view","type":"function"},
	{"inputs":[{"internalType":"address","name":"owner","type":"address"},{"internalType":"address","name":"spender","type":"address"}],"name":"allowance","outputs":[{"internalType":"uint256","name":"","type":"uint256"}],"stateMutability":"view","type":"function"}
]`

type createProjectABIParams struct {
	TokenName           string
	TokenSymbol         string
	ScaleTier           [32]byte
	NodeCount           *big.Int
	NodePrice           *big.Int
	MaxNodesPerAddress  *big.Int
	AltToken            common.Address
	AltTokenPerNode     *big.Int
	MinSingleBuy        *big.Int
	FeeNodeBps          uint16
	FeeIssuerBps        uint16
	TaxNodeBps          uint16
	TaxIssuerBps        uint16
	MaxCreationFee      *big.Int
	ExpectedTierVersion uint64
	Deadline            *big.Int
}

const createProjectDeadlineSeconds uint64 = 30 * 60

type createProjectGuardSnapshot struct {
	MaxCreationFee      *big.Int
	ExpectedTierVersion uint64
	Deadline            uint64
	SnapshotBlock       uint64
}

type ProjectService struct{}

func NewProjectService() *ProjectService {
	return &ProjectService{}
}

func (s *ProjectService) repo() *repositories.ProjectRepository {
	return repositories.NewProjectRepository(app.Store())
}

func (s *ProjectService) unavailableWithoutPersistentStore() error {
	return errors.New("persistent project data unavailable; MySQL indexing is required for Robinhood mainnet")
}

func normalizeTokenSymbol(symbol string) string {
	return strings.ToUpper(strings.TrimSpace(symbol))
}

func validateTokenSymbol(symbol string) error {
	symbol = normalizeTokenSymbol(symbol)
	if symbol == "" {
		return errors.New("token symbol must not be empty")
	}
	// 合约 SeedXPlatform._validateAndHashSymbol 限制最多 10 字符
	// 后台必须与合约保持一致，避免用户支付创建费后链上 revert
	if len([]rune(symbol)) > 10 {
		return errors.New("token symbol must be 1-10 characters")
	}
	first := symbol[0]
	if first < 'A' || first > 'Z' {
		return errors.New("token symbol must start with an uppercase letter")
	}
	for i := 1; i < len(symbol); i++ {
		ch := symbol[i]
		isUpper := ch >= 'A' && ch <= 'Z'
		isDigit := ch >= '0' && ch <= '9'
		if !isUpper && !isDigit {
			return errors.New("token symbol may only contain uppercase letters and digits")
		}
	}
	return nil
}

func (s *ProjectService) IsSymbolAvailable(symbol string) (bool, error) {
	symbol = normalizeTokenSymbol(symbol)
	if err := validateTokenSymbol(symbol); err != nil {
		return false, err
	}

	repo := s.repo()
	if repo.IsAvailable() {
		return repo.IsSymbolAvailable(symbol)
	}

	if chainEnabled() {
		client, err := chain.GetSharedClient(chainRPCURL(), chainID())
		if err == nil {
			parsedABI, err := abi.JSON(strings.NewReader(`[{"inputs":[{"internalType":"bytes32","name":"","type":"bytes32"}],"name":"projectBySymbol","outputs":[{"internalType":"address","name":"","type":"address"}],"stateMutability":"view","type":"function"}]`))
			if err == nil {
				symbolKey := crypto.Keccak256([]byte(symbol))
				var symbolKeyBytes32 [32]byte
				copy(symbolKeyBytes32[:], symbolKey)

				data, err := parsedABI.Pack("projectBySymbol", symbolKeyBytes32)
				if err == nil {
					to := common.HexToAddress(chainPlatformContract())
					ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
					defer cancel()
					output, err := client.CallContract(ctx, ethereum.CallMsg{
						To:   &to,
						Data: data,
					}, nil)
					if err == nil {
						var projectAddr common.Address
						err = parsedABI.UnpackIntoInterface(&projectAddr, "projectBySymbol", output)
						if err == nil && projectAddr != (common.Address{}) {
							return false, nil // Taken!
						}
					}
				}
			}
		}
	}
	return true, nil
}

func (s *ProjectService) Preview(req models.ProjectPreviewRequest) (*models.ProjectPreviewResponse, error) {
	req.TokenName = strings.TrimSpace(req.TokenName)
	req.TokenSymbol = normalizeTokenSymbol(req.TokenSymbol)
	req.ScaleTier = strings.ToLower(strings.TrimSpace(req.ScaleTier))
	req.AltTokenAddress = normalizeOptionalAddress(req.AltTokenAddress)
	req.Twitter = strings.TrimSpace(req.Twitter)
	req.Telegram = strings.TrimSpace(req.Telegram)
	if len(req.TokenName) == 0 || len(req.TokenName) > 32 {
		return nil, errors.New("token name must be 1-32 characters")
	}
	if err := validateTokenSymbol(req.TokenSymbol); err != nil {
		return nil, err
	}
	if err := validateCommunityURL(req.Twitter, "twitter"); err != nil {
		return nil, err
	}
	if err := validateCommunityURL(req.Telegram, "telegram"); err != nil {
		return nil, err
	}
	tier, ok := loadScaleTierConfig(req.ScaleTier)
	if !ok {
		return nil, errors.New("scaleTier must be an enabled on-chain bytes32 tier")
	}
	tier.TierName = canonicalScaleTierName(req.ScaleTier)
	feeNodeBps, feeIssuerBps, err := resolveProjectCreationSplit(
		req.FeeNodeBps, req.FeeIssuerBps, tier.FeeNodeBps, tier.FeeIssuerBps, tier.FeePlatformBps, true,
	)
	if err != nil {
		return nil, fmt.Errorf("invalid fee distribution: %w", err)
	}
	taxNodeBps, taxIssuerBps, err := resolveProjectCreationSplit(
		req.TaxNodeBps, req.TaxIssuerBps, tier.TaxNodeBps, tier.TaxIssuerBps, tier.TaxPlatformBps, false,
	)
	if err != nil {
		return nil, fmt.Errorf("invalid tax distribution: %w", err)
	}
	nodeCount := req.NodeCount
	if nodeCount == 0 {
		nodeCount, _ = strconv.ParseInt(tier.DefaultNodeCount, 10, 64)
	}
	minNodeCount, _ := strconv.ParseInt(defaultString(tier.MinNodeCount, "0"), 10, 64)
	maxNodeCount, _ := strconv.ParseInt(defaultString(tier.MaxNodeCount, "0"), 10, 64)
	if minNodeCount > 0 && nodeCount < minNodeCount {
		return nil, errors.New("nodeCount is below scale tier minimum")
	}
	if maxNodeCount > 0 && nodeCount > maxNodeCount {
		return nil, errors.New("nodeCount exceeds scale tier maximum")
	}
	if req.MaxNodesPerAddress <= 0 || req.MaxNodesPerAddress > nodeCount {
		return nil, errors.New("maxNodesPerAddress must be between 1 and nodeCount")
	}
	nodePriceText := strings.TrimSpace(req.NodePrice)
	if nodePriceText == "" || nodePriceText == "0" {
		nodePriceText = tier.DefaultNodePrice
	}
	nodePrice, err := parseDecimalToStable(nodePriceText)
	if err != nil || nodePrice.Cmp(new(big.Int).Mul(big.NewInt(100), stableUnit())) < 0 {
		return nil, errors.New("nodePrice must be at least 100")
	}
	minNodePrice, _ := parseDecimalToStable(defaultString(tier.MinNodePrice, "0"))
	maxNodePrice, _ := parseDecimalToStable(defaultString(tier.MaxNodePrice, "0"))
	if minNodePrice.Sign() > 0 && nodePrice.Cmp(minNodePrice) < 0 {
		return nil, errors.New("nodePrice is below scale tier minimum")
	}
	if maxNodePrice.Sign() > 0 && nodePrice.Cmp(maxNodePrice) > 0 {
		return nil, errors.New("nodePrice exceeds scale tier maximum")
	}
	minSingleBuy, err := parseDecimalToStable(req.MinSingleBuy)
	if err != nil || minSingleBuy.Cmp(stableUnit()) < 0 {
		return nil, errors.New("minSingleBuy must be at least 1")
	}
	altTokenSnapshot, err := buildAltTokenConfigSnapshot(req.AltTokenAddress, req.AltTokenPerNode)
	if err != nil {
		return nil, err
	}
	fOpen, err := parseDecimalToStable(tier.FOpen)
	if err != nil || fOpen.Sign() <= 0 {
		return nil, errors.New("invalid on-chain scale tier fOpen")
	}
	nodeTarget := new(big.Int).Mul(nodePrice, big.NewInt(nodeCount))
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	expectedNodeTarget := mustPositiveInteger(deployment.Params.NodeRaiseTarget)
	if expectedNodeTarget.Sign() <= 0 || nodeTarget.Cmp(expectedNodeTarget) != 0 {
		return nil, errors.New("nodeCount multiplied by nodePrice must equal the platform node raise target")
	}
	nodeTokenUnit := new(big.Int).Div(new(big.Int).Mul(nodePrice, quoteWAD), fOpen)
	if nodeTokenUnit.Sign() <= 0 {
		return nil, errors.New("nodePrice and scale tier fOpen produce a zero node token unit")
	}
	nodeSupply := new(big.Int).Mul(nodeTokenUnit, big.NewInt(nodeCount))
	openingFloorPrice := new(big.Int).Div(new(big.Int).Mul(nodeTarget, quoteWAD), nodeSupply)
	shoulderSupply := mustPositiveInteger(deployment.Params.CurveAnchors.X2)
	referenceSupply := mustPositiveInteger(deployment.Params.CurveAnchors.SRef)
	expectedShoulderPrice := mustPositiveInteger(deployment.Params.CurveAnchors.PriceAtX2)
	expectedReferencePrice := mustPositiveInteger(deployment.Params.CurveAnchors.PriceAtSRef)
	if shoulderSupply.Sign() <= 0 || referenceSupply.Cmp(shoulderSupply) <= 0 || expectedShoulderPrice.Sign() <= 0 || expectedReferencePrice.Sign() <= 0 {
		return nil, errors.New("canonical curve anchors are invalid")
	}
	curveProjection, err := fetchCurveProjectionSnapshot(tier.CurveTableAddress, nodeSupply, shoulderSupply, referenceSupply, openingFloorPrice)
	if err != nil {
		return nil, fmt.Errorf("cannot verify scale tier projection against CurveTable: %w", err)
	}
	if nodeTarget.Cmp(curveProjection.OpeningLiability) < 0 {
		return nil, errors.New("node sizing is not launch-feasible for the selected CurveTable")
	}
	if curveProjection.ShoulderMarketPrice.Cmp(expectedShoulderPrice) != 0 || curveProjection.ReferenceMarketPrice.Cmp(expectedReferencePrice) != 0 {
		return nil, errors.New("CurveTable shoulder/reference anchors do not match the canonical deployment")
	}

	referenceDeltaSupply := new(big.Int).Sub(referenceSupply, nodeSupply)
	if referenceDeltaSupply.Sign() < 0 {
		referenceDeltaSupply.SetInt64(0)
	}
	referenceFloorPool := new(big.Int).Add(
		new(big.Int).Set(nodeTarget),
		new(big.Int).Div(new(big.Int).Mul(openingFloorPrice, referenceDeltaSupply), quoteWAD),
	)
	referenceReserveCash := new(big.Int).Add(new(big.Int).Set(nodeTarget), curveProjection.ReferenceCurveCost)
	if referenceReserveCash.Cmp(referenceFloorPool) < 0 {
		return nil, errors.New("CurveTable projection produces a negative market pool")
	}
	referenceMarketPool := new(big.Int).Sub(referenceReserveCash, referenceFloorPool)
	referenceMarketCap := new(big.Int).Div(new(big.Int).Mul(curveProjection.ReferenceMarketPrice, referenceSupply), quoteWAD)
	referenceFloorToPriceRatio := new(big.Int).Div(new(big.Int).Mul(openingFloorPrice, quoteWAD), curveProjection.ReferenceMarketPrice)

	maxPledgedAtReference := new(big.Int).Div(new(big.Int).Mul(referenceSupply, big.NewInt(70)), big.NewInt(100))
	if maxPledgedAtReference.Cmp(referenceDeltaSupply) > 0 {
		maxPledgedAtReference.Set(referenceDeltaSupply)
	}
	borrowCapacity := new(big.Int).Div(new(big.Int).Mul(maxPledgedAtReference, openingFloorPrice), quoteWAD)
	if borrowCapacity.Cmp(curveProjection.ReferenceCurveCost) > 0 {
		borrowCapacity.Set(curveProjection.ReferenceCurveCost)
	}
	referenceExternalStableWithPledge := new(big.Int).Sub(curveProjection.ReferenceCurveCost, borrowCapacity)
	minimumSelfPay := new(big.Int).Div(new(big.Int).Mul(curveProjection.ReferenceCurveCost, big.NewInt(20)), big.NewInt(100))
	if referenceExternalStableWithPledge.Cmp(minimumSelfPay) < 0 {
		referenceExternalStableWithPledge.Set(minimumSelfPay)
	}
	symbolAvailable, err := s.IsSymbolAvailable(req.TokenSymbol)
	if err != nil {
		return nil, err
	}
	warnings := []string{}
	if !symbolAvailable {
		warnings = append(warnings, "Token symbol is already occupied by another project.")
	}
	if altTokenSnapshot.Enabled {
		warnings = append(warnings, "Alt token custody is enabled and every node subscription must escrow the configured alt token amount.")
	}

	return &models.ProjectPreviewResponse{
		Valid:           true,
		SymbolAvailable: symbolAvailable,
		Warnings:        warnings,
		NormalizedConfig: models.NormalizedProjectConfig{
			TokenName: req.TokenName, TokenSymbol: req.TokenSymbol, ScaleTier: req.ScaleTier,
			NodeCount: nodeCount, NodePrice: formatDecimalUnits(nodePrice, protocolStableDecimals()), MaxNodesPerAddress: req.MaxNodesPerAddress,
			BuyFeeRatePPM: tier.BuyFeeRatePPM, SellFeeRatePPM: tier.SellFeeRatePPM, ProfitTaxRatePPM: tier.ProfitTaxRatePPM,
			MinSingleBuy: formatDecimalUnits(minSingleBuy, protocolStableDecimals()),
			FeeFloorBps:  tier.FeeFloorBps, FeeNodeBps: feeNodeBps, FeeIssuerBps: feeIssuerBps, FeePlatformBps: tier.FeePlatformBps,
			TaxFloorBps: tier.TaxFloorBps, TaxNodeBps: taxNodeBps, TaxIssuerBps: taxIssuerBps, TaxPlatformBps: tier.TaxPlatformBps,
			EconomicRatesMutable: false, EconomicPolicyMutable: true, EconomicPolicyScope: "future_projects", FloorShareMutable: true, PlatformShareMutable: true,
			DistributionPolicyMutable: true, DistributionPolicyScope: "future_projects",
			AllowedGovernanceParamIDs: []int{4, 5, 6, 7, 8, 9, 10, 11, 12, 13},
			AltToken:                  altTokenSnapshot,
		},
		ScaleTierSnapshot: models.ScaleTierSnapshot{
			ScaleTier: tier.ScaleTier, TierName: tier.TierName, Version: tier.Version, CurveTableAddress: tier.CurveTableAddress, GraduationAdapter: tier.GraduationAdapter,
			FOpen: tier.FOpen, MinNodeCount: tier.MinNodeCount, DefaultNodeCount: tier.DefaultNodeCount, MaxNodeCount: tier.MaxNodeCount,
			MinNodePrice: tier.MinNodePrice, DefaultNodePrice: tier.DefaultNodePrice, MaxNodePrice: tier.MaxNodePrice,
			NodeSaleDuration:         tier.NodeSaleDuration,
			NodeVestingCliffDuration: tier.NodeVestingCliffDuration, NodeVestingTotalDuration: tier.NodeVestingTotalDuration,
			GovernanceVotingPeriod: tier.GovernanceVotingPeriod, GovernanceTimelock: tier.GovernanceTimelock,
			GraduationMinTradingDuration: tier.GraduationMinTradingDuration, GraduationNotice: tier.GraduationNotice, GraduationVolumeWindow: tier.GraduationVolumeWindow,
			CurveParamsHash: tier.CurveParamsHash, CurvePointsHash: tier.CurvePointsHash, CurveCodeHash: tier.CurveCodeHash, CurveRuntimeCodeHash: tier.CurveRuntimeCodeHash,
			CurveFactoryCreated: tier.CurveFactoryCreated, CurveRegistered: tier.CurveRegistered, CurveProductionTable: tier.CurveProductionTable,
			CurveFinalized: tier.CurveFinalized, CurveModel: tier.CurveModel, CurvePointCount: tier.CurvePointCount,
			CurveX1: tier.CurveX1, CurveX2: tier.CurveX2, CurveReferenceSupply: tier.CurveReferenceSupply, CurveReferencePrice: tier.CurveReferencePrice,
			BuyFeeRatePPM: tier.BuyFeeRatePPM, SellFeeRatePPM: tier.SellFeeRatePPM, ProfitTaxRatePPM: tier.ProfitTaxRatePPM,
			FeeFloorBps: tier.FeeFloorBps, FeeNodeBps: tier.FeeNodeBps, FeeIssuerBps: tier.FeeIssuerBps, FeePlatformBps: tier.FeePlatformBps,
			TaxFloorBps: tier.TaxFloorBps, TaxNodeBps: tier.TaxNodeBps, TaxIssuerBps: tier.TaxIssuerBps, TaxPlatformBps: tier.TaxPlatformBps,
			EconomicRatesMutable: false, EconomicPolicyMutable: true, EconomicPolicyScope: "future_projects", FloorShareMutable: true, PlatformShareMutable: true,
			DistributionPolicyMutable: true, DistributionPolicyScope: "future_projects",
			AllowedGovernanceParamIDs:   []int{4, 5, 6, 7, 8, 9, 10, 11, 12, 13},
			DependencyIntegrityVerified: tier.DependencyIntegrityVerified, IntegritySnapshotBlock: tier.IntegritySnapshotBlock, Enabled: tier.Enabled,
		},
		Projection: models.ProjectionSummary{
			NodeCount: strconv.FormatInt(nodeCount, 10), NodePrice: formatDecimalUnits(nodePrice, protocolStableDecimals()), MaxNodesPerAddress: strconv.FormatInt(req.MaxNodesPerAddress, 10),
			NodeTargetStable: formatDecimalUnits(nodeTarget, protocolStableDecimals()), OpeningTotalSupply: formatDecimalUnits(nodeSupply, 18),
			ShoulderMarketPrice: formatDecimalUnits(curveProjection.ShoulderMarketPrice, protocolStableDecimals()), ShoulderTotalSupply: formatDecimalUnits(shoulderSupply, 18),
			ShoulderAdditionalStable: formatDecimalUnits(curveProjection.ShoulderCurveCost, protocolStableDecimals()),
			ReferenceMarketPrice:     formatDecimalUnits(curveProjection.ReferenceMarketPrice, protocolStableDecimals()), ReferenceTotalSupply: formatDecimalUnits(referenceSupply, 18),
			ReferenceMarketCap: formatDecimalUnits(referenceMarketCap, protocolStableDecimals()), ReferenceAdditionalStable: formatDecimalUnits(curveProjection.ReferenceCurveCost, protocolStableDecimals()),
			ReferenceFloorPrice: formatDecimalUnits(openingFloorPrice, protocolStableDecimals()), ReferenceFloorPool: formatDecimalUnits(referenceFloorPool, protocolStableDecimals()),
			ReferenceMarketPool: formatDecimalUnits(referenceMarketPool, protocolStableDecimals()), ReferenceFloorToPriceRatio: formatDecimalUnits(referenceFloorToPriceRatio, 18),
			ReferenceExternalStableWithPledge: formatDecimalUnits(referenceExternalStableWithPledge, protocolStableDecimals()),
			NodeTokenUnit:                     formatDecimalUnits(nodeTokenUnit, 18), NodeSupply: formatDecimalUnits(nodeSupply, 18), FloorPrice: formatDecimalUnits(openingFloorPrice, protocolStableDecimals()),
			MinSingleBuy: formatDecimalUnits(minSingleBuy, protocolStableDecimals()), NodeSaleDuration: tier.NodeSaleDuration,
			CurveSnapshotBlock: curveProjection.BlockNumber, CurveTableVerified: true, ProjectionModel: "derived_endpoint_normalized_tanh_v2",
		},
	}, nil
}

func (s *ProjectService) BuildCreateTxParams(req models.CreateTxParamsRequest) (*models.CreateTxParamsResponse, error) {
	return nil, errors.New("authenticated wallet is required")
}

func (s *ProjectService) BuildCreateTxParamsForUser(userAddress string, req models.CreateTxParamsRequest) (*models.CreateTxParamsResponse, error) {
	preview, err := s.Preview(req.ProjectPreviewRequest)
	if err != nil {
		return nil, err
	}
	req.NodeCount = preview.NormalizedConfig.NodeCount
	req.NodePrice = preview.NormalizedConfig.NodePrice
	req.MaxNodesPerAddress = preview.NormalizedConfig.MaxNodesPerAddress
	req.MinSingleBuy = preview.NormalizedConfig.MinSingleBuy
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	if !common.IsHexAddress(userAddress) || common.HexToAddress(userAddress) == (common.Address{}) {
		return nil, errors.New("authenticated wallet address is required")
	}
	guards, err := loadCreateProjectGuardSnapshot(req.ScaleTier)
	if err != nil {
		return nil, err
	}
	if preview.ScaleTierSnapshot.Version != guards.ExpectedTierVersion {
		return nil, errors.New("scale tier changed while preparing the transaction; refresh and retry")
	}
	creationFeeWei := guards.MaxCreationFee
	creationFee := formatDecimalUnits(creationFeeWei, protocolStableDecimals())

	target := strings.ToLower(chainPlatformContract())
	data, err := buildCreateProjectCalldata(req, creationFeeWei, guards.ExpectedTierVersion, guards.Deadline)
	if err != nil {
		return nil, err
	}
	if err := s.repo().SavePendingCreateMetadata(userAddress, req.ProjectPreviewRequest); err != nil {
		return nil, err
	}
	approvals := []models.RequiredApproval{{
		TokenAddress: chainStableToken(), Spender: target, Amount: creationFee, AmountWei: creationFeeWei.String(), Reason: "project creation fee",
	}}
	checks := []models.BalanceCheck{{
		TokenAddress: chainStableToken(), Owner: userAddress, Amount: creationFee, AmountWei: creationFeeWei.String(), Reason: "project creation fee balance",
	}}
	preflight, err := evaluateTxPreflight(userAddress, target, data, approvals, checks)
	if err != nil {
		return nil, err
	}
	return &models.CreateTxParamsResponse{
		Target: target, Method: "createProject", Value: "0", ChainID: chainID(), Calldata: data,
		Args: map[string]string{
			"tokenName":          req.TokenName,
			"tokenSymbol":        normalizeTokenSymbol(req.TokenSymbol),
			"scaleTier":          strings.ToLower(strings.TrimSpace(req.ScaleTier)),
			"nodeCount":          formatInt64(req.NodeCount),
			"maxNodesPerAddress": formatInt64(req.MaxNodesPerAddress),
			"nodePrice":          req.NodePrice,
			"minSingleBuy":       req.MinSingleBuy,
			"altTokenAddress":    req.AltTokenAddress,
			"altTokenPerNode":    req.AltTokenPerNode,
			"feeNodeBps":         "0", "feeIssuerBps": "0", "taxNodeBps": "0", "taxIssuerBps": "0",
			"maxCreationFee": creationFeeWei.String(), "expectedTierVersion": strconv.FormatUint(guards.ExpectedTierVersion, 10),
			"deadline": strconv.FormatUint(guards.Deadline, 10),
		},
		MaxCreationFee: creationFee, MaxCreationFeeWei: creationFeeWei.String(), ExpectedTierVersion: guards.ExpectedTierVersion, Deadline: guards.Deadline,
		NormalizedConfig:  preview.NormalizedConfig,
		ScaleTierSnapshot: preview.ScaleTierSnapshot,
		RequiredApprovals: approvals, BalanceChecks: checks,
		Warnings: preview.Warnings, SnapshotBlock: guards.SnapshotBlock, Preflight: preflight,
	}, nil
}

func loadCreateProjectGuardSnapshot(tierID string) (createProjectGuardSnapshot, error) {
	tierID = strings.TrimSpace(tierID)
	if !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(tierID) {
		return createProjectGuardSnapshot{}, errors.New("scaleTier must be a bytes32 hex value")
	}
	if !chainEnabled() || strings.TrimSpace(chainRPCURL()) == "" || !common.IsHexAddress(chainPlatformContract()) {
		return createProjectGuardSnapshot{}, errors.New("platform create guards are unavailable from chain")
	}
	parsedABI, err := chainabi.Platform()
	if err != nil {
		return createProjectGuardSnapshot{}, err
	}
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return createProjectGuardSnapshot{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	header, err := client.HeaderByNumber(ctx, nil)
	if err != nil || header == nil || header.Number == nil {
		return createProjectGuardSnapshot{}, errors.New("latest chain block is unavailable")
	}
	target := common.HexToAddress(chainPlatformContract())
	var tier [32]byte
	copy(tier[:], common.HexToHash(tierID).Bytes())
	type guardCall struct {
		method string
		args   []interface{}
	}
	calls := []guardCall{{method: "creationFee"}, {method: "scaleTierVersion", args: []interface{}{tier}}}
	contractCalls := make([]chain.ContractCall, len(calls))
	for index, call := range calls {
		data, packErr := parsedABI.Pack(call.method, call.args...)
		if packErr != nil {
			return createProjectGuardSnapshot{}, packErr
		}
		contractCalls[index] = chain.ContractCall{Target: target, Data: data}
	}
	results, err := chain.BatchContractCalls(ctx, client, chainID(), header.Number, contractCalls)
	if err != nil || results[0].Err != nil || results[1].Err != nil {
		return createProjectGuardSnapshot{}, errors.New("platform create guards are unavailable from chain")
	}
	feeValues, err := parsedABI.Unpack("creationFee", results[0].Data)
	if err != nil || len(feeValues) != 1 {
		return createProjectGuardSnapshot{}, errors.New("platform creation fee is unavailable from chain")
	}
	fee, ok := feeValues[0].(*big.Int)
	if !ok || fee.Sign() < 0 {
		return createProjectGuardSnapshot{}, errors.New("platform creation fee has an invalid chain value")
	}
	versionValues, err := parsedABI.Unpack("scaleTierVersion", results[1].Data)
	if err != nil || len(versionValues) != 1 {
		return createProjectGuardSnapshot{}, errors.New("scale tier version is unavailable from chain")
	}
	version, ok := versionValues[0].(uint64)
	if !ok || version == 0 {
		return createProjectGuardSnapshot{}, errors.New("scale tier version has an invalid chain value")
	}
	return createProjectGuardSnapshot{
		MaxCreationFee: new(big.Int).Set(fee), ExpectedTierVersion: version,
		Deadline: header.Time + createProjectDeadlineSeconds, SnapshotBlock: header.Number.Uint64(),
	}, nil
}

func currentPlatformCreationFee() (*big.Int, error) {
	const cacheKey = "platform-creation-fee"
	if cached, ok := GlobalCache.Get(cacheKey); ok {
		if fee, ok := cached.(*big.Int); ok && fee != nil {
			return new(big.Int).Set(fee), nil
		}
	}
	value, err, _ := platformCreationFeeFlight.Do(cacheKey, func() (interface{}, error) {
		if cached, ok := GlobalCache.Get(cacheKey); ok {
			if fee, ok := cached.(*big.Int); ok && fee != nil {
				return new(big.Int).Set(fee), nil
			}
		}
		fee, readErr := fetchPlatformCreationFee()
		if readErr != nil {
			return nil, readErr
		}
		stored := new(big.Int).Set(fee)
		GlobalCache.Set(cacheKey, stored, 5*time.Second)
		return stored, nil
	})
	if err != nil {
		return nil, err
	}
	return new(big.Int).Set(value.(*big.Int)), nil
}

func fetchPlatformCreationFee() (*big.Int, error) {
	platform := chainPlatformContract()
	if chainEnabled() && common.IsHexAddress(platform) && strings.TrimSpace(chainRPCURL()) != "" {
		parsedABI, err := chainabi.Platform()
		if err == nil {
			data, packErr := parsedABI.Pack("creationFee")
			if packErr == nil {
				ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
				defer cancel()
				client, dialErr := chain.GetSharedClient(chainRPCURL(), chainID())
				if dialErr == nil {
					output, callErr := client.CallContract(ctx, ethereum.CallMsg{To: ptrAddress(common.HexToAddress(platform)), Data: data}, nil)
					if callErr == nil {
						values, unpackErr := parsedABI.Unpack("creationFee", output)
						if unpackErr == nil && len(values) > 0 {
							if fee, ok := values[0].(*big.Int); ok && fee.Sign() >= 0 {
								return fee, nil
							}
						}
					}
				}
			}
		}
	}
	return nil, errors.New("platform creation fee is unavailable from chain")
}

func ptrAddress(value common.Address) *common.Address { return &value }

func formatDecimalUnits(value *big.Int, decimals int) string {
	if value == nil {
		return "0"
	}
	negative := value.Sign() < 0
	abs := new(big.Int).Abs(new(big.Int).Set(value))
	base := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(decimals)), nil)
	whole, fraction := new(big.Int).QuoRem(abs, base, new(big.Int))
	if fraction.Sign() == 0 {
		if negative {
			return "-" + whole.String()
		}
		return whole.String()
	}
	fractionText := fraction.String()
	if len(fractionText) < decimals {
		fractionText = strings.Repeat("0", decimals-len(fractionText)) + fractionText
	}
	fractionText = strings.TrimRight(fractionText, "0")
	result := whole.String() + "." + fractionText
	if negative {
		return "-" + result
	}
	return result
}

func (s *ProjectService) BuildProjectActionTxParams(projectAddress string, req models.ProjectActionTxParamsRequest) (*models.ProjectActionTxParamsResponse, error) {
	return s.BuildProjectActionTxParamsForUser(projectAddress, "", req)
}

func (s *ProjectService) BuildProjectActionTxParamsForUser(projectAddress string, userAddress string, req models.ProjectActionTxParamsRequest) (*models.ProjectActionTxParamsResponse, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	if userAddress != "" && !common.IsHexAddress(userAddress) {
		return nil, errors.New("invalid authenticated wallet address")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, s.unavailableWithoutPersistentStore()
	}
	if _, err := repo.GetProject(projectAddress); err != nil {
		return nil, errors.New("project is not registered in the active SeedX deployment")
	}
	if graduationDisabledOnCurrentNetwork() && isGraduationAction(req.Action) {
		return nil, errors.New("graduation actions are disabled for the active network profile")
	}
	if err := normalizeProjectActionStableAmounts(&req); err != nil {
		return nil, err
	}

	method, data, args, err := buildProjectActionCalldata(req)
	if err != nil {
		return nil, err
	}
	var collectPreview *models.LPFeeCollectPreview
	if method == "collectAndDistribute" {
		collectPreview, err = s.previewLPFeeCollection(projectAddress, false)
		if err != nil {
			return nil, errors.New("check external pool fees failed: " + err.Error())
		}
		if !collectPreview.CanCollect {
			return nil, errors.New(defaultString(collectPreview.UnavailableReason, "no external pool fees are currently available to collect and distribute"))
		}
	}
	requiredApprovals, balanceChecks, warnings, err := s.projectActionPreflight(projectAddress, userAddress, req, method)
	if err != nil {
		return nil, err
	}
	preflight, err := evaluateTxPreflight(userAddress, projectAddress, data, requiredApprovals, balanceChecks)
	if err != nil {
		return nil, err
	}
	snapshotBlock := currentRPCBlock()
	if collectPreview != nil {
		snapshotBlock = collectPreview.SnapshotBlock
	}
	return &models.ProjectActionTxParamsResponse{
		Target:            projectAddress,
		Method:            method,
		Value:             "0",
		ChainID:           chainID(),
		Calldata:          data,
		Args:              args,
		RequiredApprovals: requiredApprovals,
		BalanceChecks:     balanceChecks,
		Warnings:          warnings,
		SnapshotBlock:     snapshotBlock,
		Preflight:         preflight,
		CollectPreview:    collectPreview,
	}, nil
}

func currentRPCBlock() uint64 {
	if !chainEnabled() || strings.TrimSpace(chainRPCURL()) == "" {
		return 0
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return 0
	}
	block, _ := chain.LatestBlockNumber(ctx, client)
	return block
}

func readNodeSubscriptionLimits(projectAddress, userAddress string) (*big.Int, *big.Int, error) {
	projectABI, err := chainabi.Project()
	if err != nil {
		return nil, nil, err
	}
	maxData, err := projectABI.Pack("maxNodesPerAddress")
	if err != nil {
		return nil, nil, err
	}
	soldData, err := projectABI.Pack("nodeSoldBy", common.HexToAddress(userAddress))
	if err != nil {
		return nil, nil, err
	}
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return nil, nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	block, err := chain.LatestBlockNumber(ctx, client)
	if err != nil {
		return nil, nil, err
	}
	target := common.HexToAddress(projectAddress)
	results, err := chain.BatchContractCalls(ctx, client, chainID(), new(big.Int).SetUint64(block), []chain.ContractCall{
		{Target: target, Data: maxData},
		{Target: target, Data: soldData},
	})
	if err != nil || results[0].Err != nil || results[1].Err != nil {
		return nil, nil, errors.New("cannot read project node subscription limits")
	}
	maxValues, err := projectABI.Unpack("maxNodesPerAddress", results[0].Data)
	if err != nil || len(maxValues) != 1 {
		return nil, nil, errors.New("invalid maxNodesPerAddress response")
	}
	soldValues, err := projectABI.Unpack("nodeSoldBy", results[1].Data)
	if err != nil || len(soldValues) != 1 {
		return nil, nil, errors.New("invalid nodeSoldBy response")
	}
	maxPerAddress, maxOK := maxValues[0].(*big.Int)
	soldByAddress, soldOK := soldValues[0].(*big.Int)
	if !maxOK || !soldOK || maxPerAddress.Sign() <= 0 || soldByAddress.Sign() < 0 {
		return nil, nil, errors.New("invalid project node subscription limits")
	}
	return new(big.Int).Set(maxPerAddress), new(big.Int).Set(soldByAddress), nil
}

// PreviewLPFeeCollection simulates the adapter collection without changing chain state.
// The short cache is only for display endpoints; transaction generation always bypasses it.
func (s *ProjectService) PreviewLPFeeCollection(projectAddress string) (*models.LPFeeCollectPreview, error) {
	if graduationDisabledOnCurrentNetwork() {
		return &models.LPFeeCollectPreview{UnavailableReason: "LP fee collection is unavailable while graduation is disabled for the active network profile"}, nil
	}
	return s.previewLPFeeCollection(projectAddress, true)
}

func graduationDisabledOnCurrentNetwork() bool {
	enabled, err := web.AppConfig.Bool("chain_graduation_enabled")
	return err != nil || !enabled
}

func isGraduationAction(action string) bool {
	switch strings.ToLower(strings.TrimSpace(action)) {
	case "trigger_graduation", "execute_graduation", "collect_and_distribute":
		return true
	default:
		return false
	}
}

func (s *ProjectService) previewLPFeeCollection(projectAddress string, useCache bool) (*models.LPFeeCollectPreview, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	if !chainEnabled() || strings.TrimSpace(chainRPCURL()) == "" {
		return nil, errors.New("live chain RPC is required")
	}
	if !useCache {
		return s.fetchLPFeeCollectionPreview(projectAddress)
	}

	cacheKey := fmt.Sprintf("lp-fee-collect-preview:%d:%s", chainID(), projectAddress)
	if cached, ok := GlobalCache.Get(cacheKey); ok {
		if preview, ok := cached.(models.LPFeeCollectPreview); ok {
			return cloneLPFeeCollectPreview(&preview), nil
		}
	}
	value, err, _ := lpFeeCollectPreviewFlight.Do(cacheKey, func() (interface{}, error) {
		if cached, ok := GlobalCache.Get(cacheKey); ok {
			if preview, ok := cached.(models.LPFeeCollectPreview); ok {
				return &preview, nil
			}
		}
		preview, fetchErr := s.fetchLPFeeCollectionPreview(projectAddress)
		if fetchErr != nil {
			return nil, fetchErr
		}
		GlobalCache.Set(cacheKey, *preview, 2*time.Second)
		return preview, nil
	})
	if err != nil {
		return nil, err
	}
	return cloneLPFeeCollectPreview(value.(*models.LPFeeCollectPreview)), nil
}

func (s *ProjectService) fetchLPFeeCollectionPreview(projectAddress string) (*models.LPFeeCollectPreview, error) {
	reader, err := chain.NewRPCProjectChainReader(chainRPCURL(), chainID(), chainUniswapV4StateView())
	if err != nil {
		return nil, err
	}
	state, err := reader.GetProjectState(projectAddress)
	if err != nil {
		return nil, err
	}
	stableToken := strings.ToLower(strings.TrimSpace(state.StableToken))
	if !common.IsHexAddress(stableToken) || strings.EqualFold(stableToken, zeroHexAddress) {
		stableToken = chainStableToken()
	}
	preview := &models.LPFeeCollectPreview{
		StableFees:          "0",
		StableFeesWei:       "0",
		TokenFees:           "0",
		TokenFeesWei:        "0",
		StableTokenAddress:  stableToken,
		ProjectTokenAddress: projectAddress,
		SnapshotBlock:       state.BlockNumber,
		DataSource:          "chain_state",
	}
	if !strings.EqualFold(strings.TrimSpace(state.ProjectState), "graduated") {
		preview.UnavailableReason = "collectAndDistribute requires project state graduated"
		return preview, nil
	}
	if !common.IsHexAddress(state.GraduationAdapter) || strings.EqualFold(state.GraduationAdapter, zeroHexAddress) {
		return nil, errors.New("graduation adapter is unavailable")
	}
	poolID, err := parsePoolID(state.GraduatedPoolID)
	if err != nil {
		return nil, err
	}
	adapterABI, err := chainabi.GraduationAdapter()
	if err != nil {
		return nil, err
	}
	data, err := adapterABI.Pack("collectFees", poolID)
	if err != nil {
		return nil, err
	}
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	target := common.HexToAddress(state.GraduationAdapter)
	output, err := client.CallContract(ctx, ethereum.CallMsg{
		From: common.HexToAddress(projectAddress),
		To:   &target,
		Data: data,
	}, new(big.Int).SetUint64(state.BlockNumber))
	if err != nil {
		return nil, errors.New("adapter collectFees simulation failed: " + chain.DecodeCallError(err))
	}
	stableFees, tokenFees, err := decodeLPFeeCollectionOutput(adapterABI, output)
	if err != nil {
		return nil, err
	}
	stableMetadata, err := readERC20Metadata(stableToken)
	if err != nil {
		return nil, errors.New("stable token metadata is unavailable")
	}
	projectMetadata, err := readERC20Metadata(projectAddress)
	if err != nil {
		return nil, errors.New("project token metadata is unavailable")
	}
	preview.StableFees = formatDecimalUnits(stableFees, int(stableMetadata.Decimals))
	preview.StableFeesWei = stableFees.String()
	preview.TokenFees = formatDecimalUnits(tokenFees, int(projectMetadata.Decimals))
	preview.TokenFeesWei = tokenFees.String()
	preview.StableTokenSymbol = stableMetadata.Symbol
	preview.StableTokenDecimals = stableMetadata.Decimals
	preview.ProjectTokenSymbol = projectMetadata.Symbol
	preview.ProjectTokenDecimals = projectMetadata.Decimals
	preview.DataSource = "chain_eth_call"
	preview.CanCollect = hasCollectibleLPFees(stableFees, tokenFees)
	if !preview.CanCollect {
		preview.UnavailableReason = "no external pool fees are currently available to collect and distribute"
	}
	return preview, nil
}

func parsePoolID(value string) ([32]byte, error) {
	var poolID [32]byte
	decoded := common.FromHex(strings.TrimSpace(value))
	if len(decoded) != len(poolID) {
		return poolID, errors.New("graduated pool ID is unavailable")
	}
	copy(poolID[:], decoded)
	if poolID == ([32]byte{}) {
		return poolID, errors.New("graduated pool ID is unavailable")
	}
	return poolID, nil
}

func decodeLPFeeCollectionOutput(adapterABI abi.ABI, output []byte) (*big.Int, *big.Int, error) {
	values, err := adapterABI.Unpack("collectFees", output)
	if err != nil || len(values) != 2 {
		return nil, nil, errors.New("decode adapter collectFees result failed")
	}
	stableFees, stableOK := values[0].(*big.Int)
	tokenFees, tokenOK := values[1].(*big.Int)
	if !stableOK || !tokenOK || stableFees.Sign() < 0 || tokenFees.Sign() < 0 {
		return nil, nil, errors.New("adapter collectFees returned invalid amounts")
	}
	return new(big.Int).Set(stableFees), new(big.Int).Set(tokenFees), nil
}

func hasCollectibleLPFees(stableFees, tokenFees *big.Int) bool {
	return (stableFees != nil && stableFees.Sign() > 0) || (tokenFees != nil && tokenFees.Sign() > 0)
}

func cloneLPFeeCollectPreview(preview *models.LPFeeCollectPreview) *models.LPFeeCollectPreview {
	if preview == nil {
		return nil
	}
	cloned := *preview
	return &cloned
}

func (s *ProjectService) projectActionPreflight(projectAddress string, userAddress string, req models.ProjectActionTxParamsRequest, method string) ([]models.RequiredApproval, []models.BalanceCheck, []string, error) {
	stableToken := chainStableToken()
	requiredApprovals := []models.RequiredApproval{}
	balanceChecks := []models.BalanceCheck{}
	warnings := []string{}
	addApproval := func(tokenAddress string, amount string, reason string) error {
		if strings.TrimSpace(amount) == "" {
			amount = "0"
		}
		metadata, err := readERC20Metadata(tokenAddress)
		if err != nil {
			return errors.New("cannot read " + reason + " token metadata")
		}
		amountWei, err := parseDecimalToUnits(amount, int(metadata.Decimals))
		if err != nil || amountWei.Sign() < 0 {
			return errors.New("cannot calculate " + reason + " approval amount")
		}
		requiredApprovals = append(requiredApprovals, models.RequiredApproval{
			TokenAddress:  tokenAddress,
			TokenSymbol:   metadata.Symbol,
			TokenDecimals: metadata.Decimals,
			Spender:       projectAddress,
			Amount:        amount,
			AmountWei:     amountWei.String(),
			Reason:        reason,
		})
		balanceChecks = append(balanceChecks, models.BalanceCheck{
			TokenAddress:  tokenAddress,
			TokenSymbol:   metadata.Symbol,
			TokenDecimals: metadata.Decimals,
			Owner:         userAddress,
			Amount:        amount,
			AmountWei:     amountWei.String(),
			Reason:        reason,
		})
		return nil
	}
	addStableApproval := func(amount string, reason string) error {
		return addApproval(stableToken, amount, reason)
	}
	addProjectTokenBalance := func(amount string, reason string) error {
		metadata, err := readERC20Metadata(projectAddress)
		if err != nil {
			return errors.New("cannot read project token metadata")
		}
		amountWei, err := parseDecimalToUnits(amount, int(metadata.Decimals))
		if err != nil || amountWei.Sign() <= 0 {
			return errors.New("cannot calculate " + reason + " amount")
		}
		balanceChecks = append(balanceChecks, models.BalanceCheck{
			TokenAddress:  projectAddress,
			TokenSymbol:   metadata.Symbol,
			TokenDecimals: metadata.Decimals,
			Owner:         userAddress,
			Amount:        amount,
			AmountWei:     amountWei.String(),
			Reason:        reason,
		})
		return nil
	}
	requireProjectState := func(expected ...string) error {
		state, err := s.GetOnChainState(projectAddress)
		if err != nil {
			return errors.New("load project state failed: " + err.Error())
		}
		actual := strings.ToLower(strings.TrimSpace(state.ProjectState))
		for _, candidate := range expected {
			if actual == candidate {
				return nil
			}
		}
		return fmt.Errorf("%s requires project state %s; current state is %s", method, strings.Join(expected, " or "), actual)
	}

	switch method {
	case "subscribeNode":
		if err := requireProjectState("node_sale"); err != nil {
			return nil, nil, nil, err
		}
		project, err := s.GetProject(projectAddress)
		if err != nil {
			return nil, nil, nil, errors.New("load project node subscription config failed: " + err.Error())
		}
		amount, err := multiplyDecimalByInt(projectNodePriceForSubscription(project), req.NodeAmount)
		if err != nil {
			return nil, nil, nil, errors.New("invalid project node price")
		}
		if err := addStableApproval(amount, "node subscription payment"); err != nil {
			return nil, nil, nil, err
		}
		if userAddress == "" {
			return nil, nil, nil, errors.New("authenticated wallet is required for node subscription")
		}
		maxPerAddress, soldByAddress, err := readNodeSubscriptionLimits(projectAddress, userAddress)
		if err != nil {
			return nil, nil, nil, err
		}
		requested := new(big.Int).SetInt64(req.NodeAmount)
		if new(big.Int).Add(soldByAddress, requested).Cmp(maxPerAddress) > 0 {
			remaining := new(big.Int).Sub(maxPerAddress, soldByAddress)
			if remaining.Sign() < 0 {
				remaining.SetInt64(0)
			}
			return nil, nil, nil, fmt.Errorf("node subscription exceeds maxNodesPerAddress; remaining allowance is %s", remaining.String())
		}
		altTokenAddress := firstNonEmptyProject(project.OnChainState.AltToken, project.AltTokenAddress)
		if common.IsHexAddress(altTokenAddress) && !strings.EqualFold(altTokenAddress, zeroHexAddress) {
			metadata, metadataErr := readERC20Metadata(altTokenAddress)
			if metadataErr != nil {
				return nil, nil, nil, errors.New("invalid project alternative token metadata")
			}
			perNodeWei, ok := new(big.Int).SetString(defaultString(project.OnChainState.AltTokenPerNodeWei, "0"), 10)
			if !ok || perNodeWei.Sign() <= 0 {
				return nil, nil, nil, errors.New("invalid project alternative token amount")
			}
			altAmountWei := new(big.Int).Mul(perNodeWei, big.NewInt(req.NodeAmount))
			altAmount := formatDecimalUnits(altAmountWei, int(metadata.Decimals))
			if err := addApproval(strings.ToLower(altTokenAddress), altAmount, "node subscription alternative token"); err != nil {
				return nil, nil, nil, err
			}
		}
	case "markLaunchFailed":
		if err := requireProjectState("node_sale"); err != nil {
			return nil, nil, nil, err
		}
	case "claimRefund":
		if err := requireProjectState("launch_failed"); err != nil {
			return nil, nil, nil, err
		}
	case "buy":
		if err := requireProjectState("trading"); err != nil {
			return nil, nil, nil, err
		}
		if err := addStableApproval(req.CashIn, "buy cashIn"); err != nil {
			return nil, nil, nil, err
		}
	case "triggerGraduation":
		if userAddress == "" {
			return nil, nil, nil, errors.New("authenticated wallet is required to trigger graduation")
		}
		state, err := s.GetOnChainState(projectAddress)
		if err != nil {
			return nil, nil, nil, errors.New("load project graduation state failed: " + err.Error())
		}
		if err := validateGraduationTriggerCaller(state, userAddress); err != nil {
			return nil, nil, nil, err
		}
	case "executeGraduation":
		if err := requireProjectState("graduating"); err != nil {
			return nil, nil, nil, err
		}
	case "pledgeBuy":
		if err := requireProjectState("trading"); err != nil {
			return nil, nil, nil, err
		}
		quote, quoteErr := NewQuoteService().PreviewPledge(models.PledgeQuoteRequest{
			ProjectAddress: projectAddress, PledgeToken: req.PledgeToken, BuyToken: req.BuyToken,
		})
		if quoteErr != nil {
			return nil, nil, nil, fmt.Errorf("calculate pledgeBuy user self-pay failed: %w", quoteErr)
		}
		userPay := quote.UserPayStable
		maxUserPay, parseErr := parseDecimalToStable(req.MaxUserPay)
		quotedUserPay, quoteParseErr := parseDecimalToStable(userPay)
		if parseErr != nil || maxUserPay.Sign() <= 0 {
			return nil, nil, nil, errors.New("maxUserPay must be positive")
		}
		if quoteParseErr != nil || maxUserPay.Cmp(quotedUserPay) < 0 {
			return nil, nil, nil, errors.New("maxUserPay is below the current quoted user payment")
		}
		if err := addStableApproval(req.MaxUserPay, "pledgeBuy maximum user self-pay"); err != nil {
			return nil, nil, nil, err
		}
		if err := addProjectTokenBalance(req.PledgeToken, "pledgeBuy collateral token balance"); err != nil {
			return nil, nil, nil, err
		}
	case "unpledge":
		if err := requireProjectState("trading", "graduating"); err != nil {
			return nil, nil, nil, err
		}
		if userAddress == "" {
			return nil, nil, nil, errors.New("authenticated wallet is required to calculate unpledge repayment")
		}
		position, err := s.GetUserPosition(projectAddress, userAddress)
		if err != nil {
			return nil, nil, nil, errors.New("load pledge position failed: " + err.Error())
		}
		repayment, err := proportionalRepayment(position.PledgeDebtStable, position.PledgedAmount, req.TokenAmount)
		if err != nil {
			return nil, nil, nil, err
		}
		if err := addStableApproval(repayment, "unpledge debt repayment"); err != nil {
			return nil, nil, nil, err
		}
	case "sell":
		if err := requireProjectState("trading"); err != nil {
			return nil, nil, nil, err
		}
		if err := addProjectTokenBalance(req.TokenIn, "sell token balance"); err != nil {
			return nil, nil, nil, err
		}
	case "lockNode":
		if err := requireProjectState("trading", "graduated"); err != nil {
			return nil, nil, nil, err
		}
		if err := addProjectTokenBalance(req.TokenAmount, "lockNode token balance"); err != nil {
			return nil, nil, nil, err
		}
	case "createProposal":
		project, err := s.GetProject(projectAddress)
		if err != nil {
			return nil, nil, nil, errors.New("load project governance state failed: " + err.Error())
		}
		state := strings.ToLower(strings.TrimSpace(firstNonEmptyProject(project.OnChainState.ProjectState, project.State)))
		allowedParamIDs, _ := governanceParamIDsForState(state)
		if len(allowedParamIDs) == 0 {
			return nil, nil, nil, errors.New("only trading or graduated projects can create proposals")
		}
		if !containsGovernanceParamID(allowedParamIDs, req.ParamID) {
			return nil, nil, nil, errors.New("paramId is not available in the current project state")
		}
		if err := validateGovernanceProposalValue(project.OnChainState, req.ParamID, req.NewValue); err != nil {
			return nil, nil, nil, err
		}
		repo := s.repo()
		if repo.IsAvailable() {
			exists, err := repo.HasOpenProposalForParam(projectAddress, req.ParamID)
			if err != nil {
				return nil, nil, nil, errors.New("check existing governance proposals failed: " + err.Error())
			}
			if exists {
				return nil, nil, nil, errors.New("an open proposal for this parameter already exists")
			}
		}
		if userAddress == "" {
			return nil, nil, nil, errors.New("authenticated wallet is required to create a proposal")
		}
		position, err := s.GetUserPosition(projectAddress, userAddress)
		if err != nil {
			return nil, nil, nil, errors.New("load governance proposer position failed: " + err.Error())
		}
		if position == nil || !position.IsFullNode {
			return nil, nil, nil, errors.New("only full nodes can create proposals")
		}
	case "collectAndDistribute":
		warnings = append(warnings, "collectAndDistribute collects and distributes all currently available external pool fees")
	}
	if stableToken == zeroHexAddress {
		warnings = append(warnings, "chain_stable_token is not configured")
	}
	return requiredApprovals, balanceChecks, warnings, nil
}

func validateGraduationTriggerCaller(state *models.OnChainProjectState, userAddress string) error {
	if state == nil {
		return errors.New("project graduation state is unavailable")
	}
	actualState := strings.ToLower(strings.TrimSpace(state.ProjectState))
	if actualState != "trading" {
		return fmt.Errorf("triggerGraduation requires project state trading; current state is %s", actualState)
	}
	issuer := strings.ToLower(strings.TrimSpace(state.Issuer))
	if !common.IsHexAddress(issuer) || !common.IsHexAddress(userAddress) || !strings.EqualFold(userAddress, issuer) {
		return errors.New("only the project issuer can trigger graduation")
	}
	return nil
}

func validateGovernanceProposalValue(state models.OnChainProjectState, paramID uint8, rawNewValue string) error {
	newValue, ok := new(big.Int).SetString(strings.TrimSpace(rawNewValue), 10)
	if !ok || newValue.Sign() < 0 {
		return errors.New("newValue must be a non-negative integer")
	}
	current, hardCap, err := governanceParamCurrentAndCap(state, paramID)
	if err != nil {
		return err
	}
	if newValue.Cmp(hardCap) > 0 {
		return fmt.Errorf("newValue exceeds paramId %d hard cap %s", paramID, hardCap.String())
	}
	value := func(raw string, name string) (*big.Int, error) {
		parsed, ok := new(big.Int).SetString(strings.TrimSpace(raw), 10)
		if !ok || parsed.Sign() < 0 {
			return nil, errors.New("current " + name + " is unavailable")
		}
		return parsed, nil
	}
	switch paramID {
	case 4, 5, 6, 7, 8, 9:
		isTax := paramID >= 7
		floorRaw, nodeRaw, issuerRaw, platformRaw := state.FeeFloorBps, state.FeeNodeBps, state.FeeIssuerBps, state.FeePlatformBps
		if isTax {
			floorRaw, nodeRaw, issuerRaw, platformRaw = state.TaxFloorBps, state.TaxNodeBps, state.TaxIssuerBps, state.TaxPlatformBps
		}
		floor, err := value(floorRaw, "floorBps")
		if err != nil {
			return err
		}
		oldNode, err := value(nodeRaw, "nodeBps")
		if err != nil {
			return err
		}
		issuer, err := value(issuerRaw, "issuerBps")
		if err != nil {
			return err
		}
		platform, err := value(platformRaw, "platformBps")
		if err != nil {
			return err
		}
		switch paramID {
		case 4, 7:
			floor = newValue
		case 5, 8:
			issuer = newValue
		case 6, 9:
			platform = newValue
		}
		fixed := new(big.Int).Add(new(big.Int).Add(new(big.Int).Set(floor), issuer), platform)
		if fixed.Cmp(big.NewInt(10_000)) > 0 {
			return errors.New("distribution floor, issuer and platform shares exceed 10000 bps")
		}
		derivedNode := new(big.Int).Sub(big.NewInt(10_000), fixed)
		if !isTax {
			nonFloor := new(big.Int).Add(new(big.Int).Add(new(big.Int).Set(derivedNode), issuer), platform)
			if nonFloor.Sign() <= 0 {
				return errors.New("fee distribution non-floor share must be positive")
			}
			lpNode := new(big.Int).Quo(new(big.Int).Mul(new(big.Int).Set(derivedNode), big.NewInt(10_000)), nonFloor)
			if new(big.Int).Sub(big.NewInt(10_000), lpNode).Cmp(big.NewInt(1_000)) < 0 {
				return errors.New("derived creator and platform LP share must total at least 1000 bps")
			}
		}
		if err := validateGovernanceAdjustment(oldNode, derivedNode, big.NewInt(10_000)); err != nil {
			return fmt.Errorf("derived node share adjustment exceeds contract limit: %w", err)
		}
	case 10, 11:
		creator, err := value(state.LPFeeCreatorBps, "lpFeeCreatorBps")
		if err != nil {
			return err
		}
		platform, err := value(state.LPFeePlatformBps, "lpFeePlatformBps")
		if err != nil {
			return err
		}
		if paramID == 10 {
			creator = newValue
		} else {
			platform = newValue
		}
		creatorAndPlatform := new(big.Int).Add(creator, platform)
		if creatorAndPlatform.Cmp(big.NewInt(1_000)) < 0 || creatorAndPlatform.Cmp(big.NewInt(10_000)) > 0 {
			return errors.New("invalid LP fee split: creator plus platform must be between 1000 and 10000 bps")
		}
	case 12:
		if newValue.Cmp(big.NewInt(100)) < 0 || newValue.Cmp(big.NewInt(2_000)) > 0 {
			return errors.New("ratchetThresholdBps must be between 100 and 2000")
		}
	case 13:
		if newValue.Sign() == 0 {
			return errors.New("graduation minimum trading duration must be greater than zero")
		}
		if newValue.Cmp(current) >= 0 {
			return errors.New("graduation minimum trading duration can only be shortened")
		}
		return nil
	}

	return validateGovernanceAdjustment(current, newValue, hardCap)
}

func validateGovernanceAdjustment(current, newValue, hardCap *big.Int) error {
	maxChange := new(big.Int)
	if current.Sign() == 0 {
		maxChange.Quo(new(big.Int).Set(hardCap), big.NewInt(100))
	} else {
		maxChange.Quo(new(big.Int).Mul(new(big.Int).Set(current), big.NewInt(20)), big.NewInt(100))
	}
	delta := new(big.Int).Sub(new(big.Int).Set(newValue), current)
	delta.Abs(delta)
	if delta.Cmp(maxChange) > 0 {
		return fmt.Errorf("current=%s maxChange=%s", current.String(), maxChange.String())
	}
	return nil
}

func governanceParamIDsForState(state string) ([]uint8, []uint8) {
	switch strings.ToLower(strings.TrimSpace(state)) {
	case "trading":
		allowed := []uint8{4, 5, 6, 7, 8, 9, 12, 13}
		return allowed, append([]uint8{}, allowed...)
	case "graduated":
		return []uint8{4, 5, 6, 7, 8, 9, 10, 11, 12}, []uint8{10, 11}
	default:
		return []uint8{}, []uint8{}
	}
}

func containsGovernanceParamID(allowed []uint8, paramID uint8) bool {
	for _, allowedParamID := range allowed {
		if allowedParamID == paramID {
			return true
		}
	}
	return false
}

func governanceParamCurrentAndCap(state models.OnChainProjectState, paramID uint8) (*big.Int, *big.Int, error) {
	var raw string
	var capValue int64
	switch paramID {
	case 4:
		raw, capValue = state.FeeFloorBps, 10_000
	case 5:
		raw, capValue = state.FeeIssuerBps, 10_000
	case 6:
		raw, capValue = state.FeePlatformBps, 10_000
	case 7:
		raw, capValue = state.TaxFloorBps, 10_000
	case 8:
		raw, capValue = state.TaxIssuerBps, 10_000
	case 9:
		raw, capValue = state.TaxPlatformBps, 10_000
	case 10:
		raw, capValue = state.LPFeeCreatorBps, 10_000
	case 11:
		raw, capValue = state.LPFeePlatformBps, 10_000
	case 12:
		raw, capValue = state.RatchetThresholdBps, 2_000
	case 13:
		raw = strconv.FormatUint(state.GraduationTradingDuration, 10)
		current, ok := new(big.Int).SetString(raw, 10)
		if !ok || current.Sign() <= 0 {
			return nil, nil, errors.New("current graduation trading duration is unavailable")
		}
		return current, big.NewInt(180 * 24 * 60 * 60), nil
	default:
		return nil, nil, errors.New("unsupported governance paramId")
	}
	current, ok := new(big.Int).SetString(strings.TrimSpace(raw), 10)
	if !ok || current.Sign() < 0 {
		return nil, nil, fmt.Errorf("current value for paramId %d is unavailable", paramID)
	}
	return current, big.NewInt(capValue), nil
}

func multiplyDecimalByInt(value string, multiplier int64) (string, error) {
	amount, err := parseDecimalToStable(value)
	if err != nil || amount.Sign() < 0 || multiplier <= 0 {
		return "", errors.New("invalid decimal multiplication")
	}
	amount.Mul(amount, big.NewInt(multiplier))
	return formatDecimalUnits(amount, protocolStableDecimals()), nil
}

// projectNodePriceForSubscription favors the current chain snapshot. Older
// database rows may retain a display value from a prior stable-token precision.
func projectNodePriceForSubscription(project *models.ProjectDetail) string {
	if project == nil {
		return ""
	}
	return firstNonEmptyProject(project.OnChainState.NodePriceStable, project.NodePriceStable)
}

func proportionalRepayment(debt string, pledged string, requested string) (string, error) {
	debtStable, debtErr := parseDecimalToStable(debt)
	pledgedToken, pledgedErr := parseDecimalToWei(pledged)
	requestedToken, requestedErr := parseDecimalToWei(requested)
	if debtErr != nil || pledgedErr != nil || requestedErr != nil || pledgedToken.Sign() <= 0 || requestedToken.Sign() <= 0 {
		return "", errors.New("invalid pledge position or unpledge amount")
	}
	if requestedToken.Cmp(pledgedToken) > 0 {
		return "", errors.New("unpledge amount exceeds pledged position")
	}
	numerator := new(big.Int).Mul(debtStable, requestedToken)
	repayment := new(big.Int).Quo(numerator, pledgedToken)
	if new(big.Int).Mod(numerator, pledgedToken).Sign() > 0 {
		repayment.Add(repayment, big.NewInt(1))
	}
	return formatDecimalUnits(repayment, protocolStableDecimals()), nil
}

func (s *ProjectService) ListProjects() ([]models.ProjectListItem, error) {
	return s.ListProjectsFiltered("", "", 100)
}

func (s *ProjectService) ListProjectsFiltered(keyword string, status string, limit int) ([]models.ProjectListItem, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		items, err := repo.ListProjectsFiltered(keyword, status, limit)
		if err != nil {
			return nil, err
		}
		return items, nil
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) ListProjectsPage(keyword, status string, limit, offset int) (*models.ProjectListResponse, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListProjectsPage(keyword, status, limit, offset)
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetProject(projectAddress string) (*models.ProjectDetail, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		project, err := repo.GetProject(projectAddress)
		if err == nil {
			if state, stateErr := s.GetOnChainState(projectAddress); stateErr == nil && state != nil {
				project.OnChainState = *state
				if strings.TrimSpace(state.NodePriceStable) != "" {
					project.NodePriceStable = state.NodePriceStable
				}
				project.MaxNodesPerAddress = int64(state.MaxNodesPerAddress)
			}
			project.ScaleTierSnapshot = s.getScaleTierSnapshot(project.ScaleTier)
			s.enrichProjectTradingConfig(project)
			return project, nil
		}
		return nil, err
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetProjectMetrics(projectAddress string) (*models.ProjectMetrics, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		metrics, err := repo.GetProjectMetrics(projectAddress)
		if err != nil {
			return nil, err
		}
		s.attachMarketHealthSummary(&metrics)
		return &metrics, nil
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetOnChainState(projectAddress string) (*models.OnChainProjectState, error) {
	if chainEnabled() {
		reader, err := chain.NewRPCProjectChainReader(chainRPCURL(), chainID(), chainUniswapV4StateView())
		if err == nil {
			state, err := reader.GetProjectState(projectAddress)
			if err == nil {
				repo := s.repo()
				if repo.IsAvailable() {
					repo.HydrateProjectedState(state)
				}
				s.applyProjectTradingLimits(projectAddress, state)
				return state, nil
			}
		}
	}

	repo := s.repo()
	if repo.IsAvailable() {
		state, err := repo.GetOnChainState(projectAddress)
		if err != nil {
			return nil, err
		}
		s.applyProjectTradingLimits(projectAddress, &state)
		return &state, nil
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetUserPosition(projectAddress, address string) (*models.UserPosition, error) {
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	if chainEnabled() {
		reader, err := chain.NewRPCProjectChainReader(chainRPCURL(), chainID(), chainUniswapV4StateView())
		if err == nil {
			position, err := reader.GetUserPosition(projectAddress, address)
			if err == nil && position != nil {
				repo := s.repo()
				if repo.IsAvailable() {
					enrichment, enrichmentErr := repo.GetUserPositionEnrichment(projectAddress, address)
					if enrichmentErr != nil {
						return nil, fmt.Errorf("load user position enrichment: %w", enrichmentErr)
					}
					mergeUserPositionEnrichment(position, enrichment)
					_ = repo.CacheUserClaimables(projectAddress, address, position.ClaimableFeeStable, position.ClaimableTaxStable, position.ClaimableUnlockedToken, position.ClaimableAltToken, position.PledgeCostBasisStable)
				}
				return position, nil
			}
		}
	}

	repo := s.repo()
	if repo.IsAvailable() {
		return repo.GetUserPosition(projectAddress, address)
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func mergeUserPositionEnrichment(position, enrichment *models.UserPosition) {
	if position == nil || enrichment == nil {
		return
	}
	position.Points = enrichment.Points
	position.ReferrerAddress = enrichment.ReferrerAddress
}

func (s *ProjectService) GetUserPortfolio(address string) (*models.UserPortfolioSummary, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		if err := repo.EnsureIssuerPositions(address); err != nil {
			return nil, err
		}
		portfolio, err := repo.GetUserPortfolio(address)
		if err != nil {
			return nil, err
		}
		if portfolio != nil && chainEnabled() && len(portfolio.Positions) > 0 {
			reader, readerErr := chain.NewRPCProjectChainReader(chainRPCURL(), chainID(), chainUniswapV4StateView())
			if readerErr != nil {
				return nil, readerErr
			}
			ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
			snapshotBlock, blockErr := reader.LatestBlock(ctx)
			cancel()
			if blockErr != nil {
				return nil, blockErr
			}
			for i := range portfolio.Positions {
				live, readErr := reader.GetUserPositionAtBlock(portfolio.Positions[i].ProjectAddress, address, snapshotBlock)
				if readErr != nil {
					return nil, fmt.Errorf("refresh portfolio claimables for %s: %w", portfolio.Positions[i].ProjectAddress, readErr)
				}
				applyLivePositionToPortfolioItem(&portfolio.Positions[i], live)
				_ = repo.CacheUserClaimables(portfolio.Positions[i].ProjectAddress, address, live.ClaimableFeeStable, live.ClaimableTaxStable, live.ClaimableUnlockedToken, live.ClaimableAltToken, live.PledgeCostBasisStable)
			}
			recalculatePortfolioClaimables(portfolio)
		}
		return portfolio, nil
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetCreatedProjects(address string, limit int, offset int) (*models.CreatedProjectsSummary, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		result, err := repo.GetCreatedProjects(address, limit, offset)
		if err != nil || result == nil || !chainEnabled() {
			return result, err
		}
		reader, err := chain.NewRPCProjectChainReader(chainRPCURL(), chainID(), chainUniswapV4StateView())
		if err != nil {
			return nil, err
		}
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		snapshotBlock, blockErr := reader.LatestBlock(ctx)
		cancel()
		if blockErr != nil {
			return nil, blockErr
		}
		projectAddresses, err := repo.ListCreatedProjectAddresses(address)
		if err != nil {
			return nil, err
		}
		pageItems := make(map[string]*models.CreatedProjectItem, len(result.Items))
		for i := range result.Items {
			pageItems[strings.ToLower(result.Items[i].ProjectAddress)] = &result.Items[i]
		}
		result.TotalClaimableFeeStable = "0"
		result.TotalClaimableTaxStable = "0"
		for _, projectAddress := range projectAddresses {
			live, readErr := reader.GetUserPositionAtBlock(projectAddress, address, snapshotBlock)
			if readErr != nil {
				return nil, fmt.Errorf("refresh issuer claimables for %s: %w", projectAddress, readErr)
			}
			if item := pageItems[projectAddress]; item != nil {
				item.ClaimableFeeStable = live.ClaimableFeeStable
				item.ClaimableTaxStable = live.ClaimableTaxStable
				item.ClaimableTotalStable = decimalAdd(item.ClaimableFeeStable, item.ClaimableTaxStable)
				item.TotalEarnedFeeStable = decimalAdd(item.ClaimableFeeStable, item.ClaimedFeeStable)
				item.TotalEarnedTaxStable = decimalAdd(item.ClaimableTaxStable, item.ClaimedTaxStable)
				item.TotalEarnedStable = decimalAdd(item.TotalEarnedFeeStable, item.TotalEarnedTaxStable)
			}
			result.TotalClaimableFeeStable = decimalAdd(result.TotalClaimableFeeStable, live.ClaimableFeeStable)
			result.TotalClaimableTaxStable = decimalAdd(result.TotalClaimableTaxStable, live.ClaimableTaxStable)
			_ = repo.CacheUserClaimables(projectAddress, address, live.ClaimableFeeStable, live.ClaimableTaxStable, live.ClaimableUnlockedToken, live.ClaimableAltToken, live.PledgeCostBasisStable)
		}
		result.TotalClaimableStable = decimalAdd(result.TotalClaimableFeeStable, result.TotalClaimableTaxStable)
		result.TotalEarnedFeeStable = decimalAdd(result.TotalClaimableFeeStable, result.TotalClaimedFeeStable)
		result.TotalEarnedTaxStable = decimalAdd(result.TotalClaimableTaxStable, result.TotalClaimedTaxStable)
		result.TotalEarnedStable = decimalAdd(result.TotalEarnedFeeStable, result.TotalEarnedTaxStable)
		return result, nil
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func applyLivePositionToPortfolioItem(item *models.PortfolioItem, live *models.UserPosition) {
	if item == nil || live == nil {
		return
	}
	item.TokenBalance = live.TokenBalance
	item.CostBasisStable = live.CostBasisStable
	item.NodeTokenAmount = live.NodeTokenAmount
	item.NodeLockedTotal = live.NodeLockedTotal
	item.UnreleasedNodeToken = live.UnreleasedNodeToken
	item.NodeReleaseProgressPct = live.NodeReleaseProgressPct
	item.NodeStartedAt = live.NodeStartedAt
	item.VotingPower = live.VotingPower
	item.IsFullNode = live.IsFullNode
	item.NodeCount = live.NodeCount
	item.PledgedAmount = live.PledgedAmount
	item.PledgeDebtStable = live.PledgeDebtStable
	item.PledgeCostBasisStable = live.PledgeCostBasisStable
	item.ClaimableFeeStable = live.ClaimableFeeStable
	item.ClaimableTaxStable = live.ClaimableTaxStable
	item.ClaimableUnlockedToken = live.ClaimableUnlockedToken
	item.ClaimableAltToken = live.ClaimableAltToken
	item.AltTokenLocked = live.AltTokenLocked
	item.AltTokenClaimed = live.AltTokenClaimed
	item.NodeCostBasisTotal = live.NodeCostBasisTotal
	item.NodeCostBasisClaimed = live.NodeCostBasisClaimed
}

func recalculatePortfolioClaimables(portfolio *models.UserPortfolioSummary) {
	if portfolio == nil {
		return
	}
	portfolio.TotalClaimableFeesStable = "0"
	portfolio.TotalClaimableTaxesStable = "0"
	portfolio.TotalClaimableUnlockedToken = "0"
	portfolio.TotalAltClaimable = "0"
	portfolio.TotalPledgeCostBasisStable = "0"
	for _, item := range portfolio.Positions {
		portfolio.TotalClaimableFeesStable = decimalAdd(portfolio.TotalClaimableFeesStable, item.ClaimableFeeStable)
		portfolio.TotalClaimableTaxesStable = decimalAdd(portfolio.TotalClaimableTaxesStable, item.ClaimableTaxStable)
		portfolio.TotalClaimableUnlockedToken = decimalAdd(portfolio.TotalClaimableUnlockedToken, item.ClaimableUnlockedToken)
		portfolio.TotalAltClaimable = decimalAdd(portfolio.TotalAltClaimable, item.ClaimableAltToken)
		portfolio.TotalPledgeCostBasisStable = decimalAdd(portfolio.TotalPledgeCostBasisStable, item.PledgeCostBasisStable)
	}
	portfolio.TotalClaimable = decimalAdd(portfolio.TotalClaimableFeesStable, portfolio.TotalClaimableTaxesStable)
}

func (s *ProjectService) GetProjectHistory(projectAddress string, query models.ProjectHistoryQuery) (*models.PagedResponse[models.ProjectHistoryItem], error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.GetProjectHistory(projectAddress, query)
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetUserPledgeHistory(projectAddress string, address string, query models.PledgeHistoryQuery) (*models.PagedResponse[models.PledgeHistoryItem], error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	address = strings.ToLower(strings.TrimSpace(address))
	if !common.IsHexAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		return repo.GetUserPledgeHistory(projectAddress, address, query)
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetProjectGovernance(projectAddress string, limit int, offset int) (*models.ProjectGovernanceResponse, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	repo := s.repo()
	if repo.IsAvailable() {
		resp, err := repo.GetProjectGovernance(projectAddress, limit, offset)
		if err != nil || resp == nil {
			return resp, err
		}
		if governanceNodeTokenUnitMissing(resp.NodeTokenUnit) && chainEnabled() {
			if reader, readerErr := chain.NewRPCProjectChainReader(chainRPCURL(), chainID(), chainUniswapV4StateView()); readerErr == nil {
				if nodeTokenUnit, unitErr := reader.GetNodeTokenUnit(projectAddress); unitErr == nil && !governanceNodeTokenUnitMissing(nodeTokenUnit) {
					rewrapGovernanceVotingDisplay(resp, nodeTokenUnit)
				}
			}
		}
		if state, stateErr := s.GetOnChainState(projectAddress); stateErr == nil && state != nil {
			resp.AllowedParamIDs, resp.RecommendedParamIDs = governanceParamIDsForState(state.ProjectState)
		}
		open := map[uint8]bool{}
		for _, proposal := range resp.Items {
			if proposal.Status == "active" || proposal.Status == "pending_tally" || proposal.Status == "passed" {
				open[proposal.ParamID] = true
			}
		}
		resp.UnavailableParamIDs = []uint8{}
		for _, paramID := range resp.AllowedParamIDs {
			if open[paramID] {
				resp.UnavailableParamIDs = append(resp.UnavailableParamIDs, paramID)
			}
		}
		return resp, nil
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetProjectIndexingStatus(projectAddress string) (*models.ProjectIndexingStatus, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.GetProjectIndexingStatus(projectAddress, chainID(), chainPlatformContract())
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetTransactionStatus(txHash string) (*models.TransactionStatusResponse, error) {
	txHash = strings.ToLower(strings.TrimSpace(txHash))
	if !isLikelyTxHash(txHash) {
		return nil, errors.New("invalid transaction hash")
	}

	resp := &models.TransactionStatusResponse{
		TxHash:     txHash,
		ChainID:    chainID(),
		Status:     "unknown",
		Events:     []models.TransactionIndexedEvent{},
		DataSource: "rpc-unavailable",
	}

	if chainEnabled() {
		reader, err := chain.NewRPCTransactionReader(chainRPCURL(), chainID())
		if err == nil {
			if chainResp, err := reader.GetTransactionStatus(txHash); err == nil {
				resp = chainResp
			}
		}
	}

	repo := s.repo()
	if repo.IsAvailable() {
		if indexedResp, err := repo.GetTransactionIndexStatus(txHash, chainID()); err == nil {
			resp.Indexed = indexedResp.Indexed
			resp.IndexedBlockNumber = indexedResp.IndexedBlockNumber
			resp.IndexedAt = indexedResp.IndexedAt
			resp.CheckpointBlock = indexedResp.CheckpointBlock
			resp.CheckpointLag = indexedResp.CheckpointLag
			resp.Events = indexedResp.Events
			if resp.BlockNumber == 0 {
				resp.BlockNumber = indexedResp.BlockNumber
			}
			if resp.Indexed && resp.ReceiptStatus != "reverted" {
				resp.Status = "indexed"
			}
			if resp.DataSource == "" || resp.DataSource == "rpc-unavailable" {
				resp.DataSource = indexedResp.DataSource
			} else if indexedResp.Indexed || indexedResp.CheckpointBlock > 0 {
				resp.DataSource = resp.DataSource + "+mysql-indexer"
			}
		}
	} else {
		if resp.Status == "confirmed" && resp.ReceiptStatus != "reverted" {
			resp.Indexed = true
			resp.Status = "indexed"
		}
	}

	if resp.Indexed && resp.ReceiptStatus == "" {
		resp.ReceiptStatus = "success"
	}
	if !resp.Indexed && resp.Status == "confirmed" && resp.CheckpointBlock > 0 && resp.BlockNumber > 0 && resp.CheckpointBlock >= resp.BlockNumber {
		resp.Status = "confirmed_no_indexed_events"
	}

	return resp, nil
}

type scaleTierConfig struct {
	ScaleTier                    string
	TierName                     string
	Version                      uint64
	CurveTableAddress            string
	GraduationAdapter            string
	FOpen                        string
	MinNodeCount                 string
	DefaultNodeCount             string
	MaxNodeCount                 string
	MinNodePrice                 string
	DefaultNodePrice             string
	MaxNodePrice                 string
	NodeSaleDuration             uint64
	NodeVestingCliffDuration     uint64
	NodeVestingTotalDuration     uint64
	GovernanceVotingPeriod       uint64
	GovernanceTimelock           uint64
	GraduationMinTradingDuration uint64
	GraduationNotice             uint64
	GraduationVolumeWindow       uint64
	GraduationTurnoverBps        uint64
	CurveParamsHash              string
	CurvePointsHash              string
	CurveCodeHash                string
	CurveRuntimeCodeHash         string
	CurveFactoryCreated          bool
	CurveRegistered              bool
	CurveProductionTable         bool
	CurveFinalized               bool
	CurveModel                   string
	CurvePointCount              uint64
	CurveX1                      string
	CurveX2                      string
	CurveReferenceSupply         string
	CurveReferencePrice          string
	BuyFeeRatePPM                uint64
	SellFeeRatePPM               uint64
	ProfitTaxRatePPM             uint64
	FeeFloorBps                  uint16
	FeeNodeBps                   uint16
	FeeIssuerBps                 uint16
	FeePlatformBps               uint16
	TaxFloorBps                  uint16
	TaxNodeBps                   uint16
	TaxIssuerBps                 uint16
	TaxPlatformBps               uint16
	DependencyIntegrityVerified  bool
	IntegritySnapshotBlock       uint64
	Enabled                      bool
}

func chainEnabled() bool {
	enabled, err := web.AppConfig.Bool("chain_enabled")
	return err == nil && enabled
}

func chainRPCURL() string {
	return strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_url", ""))
}

func chainUniswapV4StateView() string {
	return strings.TrimSpace(web.AppConfig.DefaultString("chain_uniswap_v4_state_view", ""))
}

func chainPlatformContract() string {
	return strings.TrimSpace(web.AppConfig.DefaultString("chain_platform_contract", "0x0000000000000000000000000000000000000000"))
}

func chainStableToken() string {
	value := strings.TrimSpace(web.AppConfig.DefaultString("chain_stable_token", zeroHexAddress))
	if !common.IsHexAddress(value) {
		return zeroHexAddress
	}
	return strings.ToLower(value)
}

func chainID() int64 {
	id, err := web.AppConfig.Int64("chain_id")
	if err != nil || id == 0 {
		// Never choose a network default when generating a wallet transaction.
		panic("chain_id is required; configure the active deployment network explicitly")
	}
	return id
}

func (s *ProjectService) enrichProjectTradingConfig(project *models.ProjectDetail) {
	if project == nil {
		return
	}
	s.applyProjectTradingLimits(project.ProjectAddress, &project.OnChainState)
	s.attachMarketHealthSummary(&project.Metrics)
	s.attachMarketHealthSummaryFromState(&project.OnChainState, &project.Metrics)
	if strings.TrimSpace(project.BuyFeeRate) == "" {
		project.BuyFeeRate = project.OnChainState.BuyFeeRate
	}
	if strings.TrimSpace(project.SellFeeRate) == "" {
		project.SellFeeRate = project.OnChainState.SellFeeRate
	}
	if strings.TrimSpace(project.ProfitTaxRate) == "" {
		project.ProfitTaxRate = project.OnChainState.ProfitTaxRate
	}
}

func (s *ProjectService) attachMarketHealthSummary(metrics *models.ProjectMetrics) {
	if metrics == nil {
		return
	}
	availableReserve, redeemableValue, floorCoverageRatio, maxSafeFloor, isSolvent := deriveMarketHealthValues(
		metrics.ReserveCash,
		metrics.FloorPool,
		metrics.MarketPool,
		metrics.FloorPrice,
		metrics.SupplyTotal,
	)
	metrics.AvailableReserve = formatFloat64(availableReserve, 6)
	metrics.RedeemableValue = formatFloat64(redeemableValue, 6)
	metrics.FloorCoverageRatio = formatFloat64(floorCoverageRatio, 6)
	metrics.MaxSafeFloor = formatFloat64(maxSafeFloor, 6)
	metrics.IsFloorSolvent = isSolvent
}

func (s *ProjectService) attachMarketHealthSummaryFromState(state *models.OnChainProjectState, metrics *models.ProjectMetrics) {
	if state == nil || metrics == nil {
		return
	}
	if strings.TrimSpace(metrics.CurrentPrice) == "" {
		metrics.CurrentPrice = state.CurrentPrice
	}
	if strings.TrimSpace(metrics.FloorPrice) == "" {
		metrics.FloorPrice = state.FloorPrice
	}
	if strings.TrimSpace(metrics.SupplyTotal) == "" {
		metrics.SupplyTotal = state.SupplyTotal
	}
	if strings.TrimSpace(metrics.FloorPool) == "" {
		metrics.FloorPool = state.FloorPool
	}
	if strings.TrimSpace(metrics.MarketPool) == "" {
		metrics.MarketPool = state.MarketPool
	}
	if strings.TrimSpace(metrics.ReserveCash) == "" {
		metrics.ReserveCash = state.ReserveCash
	}
}

func deriveMarketHealthValues(reserveCash, floorPool, marketPool, floorPrice, supplyTotal string) (availableReserve float64, redeemableValue float64, floorCoverageRatio float64, maxSafeFloor float64, isSolvent bool) {
	reserve := parseDecimalOrZero(reserveCash)
	floor := parseDecimalOrZero(floorPool)
	market := parseDecimalOrZero(marketPool)
	price := parseDecimalOrZero(floorPrice)
	supply := parseDecimalOrZero(supplyTotal)
	if reserve > market {
		availableReserve = reserve - market
	}
	redeemableValue = price * supply
	if redeemableValue > 0 {
		floorCoverageRatio = floor / redeemableValue
	}
	if supply > 0 {
		maxSafeFloor = availableReserve / supply
	}
	isSolvent = floor+1e-12 >= redeemableValue
	return
}

func (s *ProjectService) applyProjectTradingLimits(projectAddress string, state *models.OnChainProjectState) {
	if state == nil {
		return
	}
	if strings.TrimSpace(state.MinSingleBuyStable) == "" {
		state.MinSingleBuyStable = "1"
	}
}

func (s *ProjectService) getScaleTierSnapshot(scaleTier string) models.ScaleTierSnapshot {
	cfg, _ := loadScaleTierConfig(strings.ToLower(strings.TrimSpace(scaleTier)))
	cfg.TierName = canonicalScaleTierName(scaleTier)
	return models.ScaleTierSnapshot{
		ScaleTier: cfg.ScaleTier, TierName: cfg.TierName, Version: cfg.Version, CurveTableAddress: cfg.CurveTableAddress, GraduationAdapter: cfg.GraduationAdapter,
		FOpen: cfg.FOpen, MinNodeCount: cfg.MinNodeCount, DefaultNodeCount: cfg.DefaultNodeCount, MaxNodeCount: cfg.MaxNodeCount,
		MinNodePrice: cfg.MinNodePrice, DefaultNodePrice: cfg.DefaultNodePrice, MaxNodePrice: cfg.MaxNodePrice, NodeSaleDuration: cfg.NodeSaleDuration,
		NodeVestingCliffDuration: cfg.NodeVestingCliffDuration, NodeVestingTotalDuration: cfg.NodeVestingTotalDuration,
		GovernanceVotingPeriod: cfg.GovernanceVotingPeriod, GovernanceTimelock: cfg.GovernanceTimelock,
		GraduationMinTradingDuration: cfg.GraduationMinTradingDuration, GraduationNotice: cfg.GraduationNotice, GraduationVolumeWindow: cfg.GraduationVolumeWindow,
		CurveParamsHash: cfg.CurveParamsHash, CurvePointsHash: cfg.CurvePointsHash, CurveCodeHash: cfg.CurveCodeHash, CurveRuntimeCodeHash: cfg.CurveRuntimeCodeHash,
		CurveFactoryCreated: cfg.CurveFactoryCreated, CurveRegistered: cfg.CurveRegistered, CurveProductionTable: cfg.CurveProductionTable,
		CurveFinalized: cfg.CurveFinalized, CurveModel: cfg.CurveModel, CurvePointCount: cfg.CurvePointCount,
		CurveX1: cfg.CurveX1, CurveX2: cfg.CurveX2, CurveReferenceSupply: cfg.CurveReferenceSupply, CurveReferencePrice: cfg.CurveReferencePrice,
		BuyFeeRatePPM: cfg.BuyFeeRatePPM, SellFeeRatePPM: cfg.SellFeeRatePPM, ProfitTaxRatePPM: cfg.ProfitTaxRatePPM,
		FeeFloorBps: cfg.FeeFloorBps, FeeNodeBps: cfg.FeeNodeBps, FeeIssuerBps: cfg.FeeIssuerBps, FeePlatformBps: cfg.FeePlatformBps,
		TaxFloorBps: cfg.TaxFloorBps, TaxNodeBps: cfg.TaxNodeBps, TaxIssuerBps: cfg.TaxIssuerBps, TaxPlatformBps: cfg.TaxPlatformBps,
		EconomicRatesMutable: false, EconomicPolicyMutable: true, EconomicPolicyScope: "future_projects", FloorShareMutable: true, PlatformShareMutable: true,
		DistributionPolicyMutable: true, DistributionPolicyScope: "future_projects",
		AllowedGovernanceParamIDs:   []int{4, 5, 6, 7, 8, 9, 10, 11, 12, 13},
		DependencyIntegrityVerified: cfg.DependencyIntegrityVerified, IntegritySnapshotBlock: cfg.IntegritySnapshotBlock, Enabled: cfg.Enabled,
	}
}

func isLikelyTxHash(value string) bool {
	value = strings.TrimSpace(value)
	if len(value) != 66 || !strings.HasPrefix(value, "0x") {
		return false
	}
	for _, ch := range value[2:] {
		if (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F') {
			continue
		}
		return false
	}
	return true
}

func buildCreateProjectCalldata(req models.CreateTxParamsRequest, maxCreationFee *big.Int, expectedTierVersion uint64, deadline uint64) (string, error) {
	parsedABI, err := chainabi.Platform()
	if err != nil {
		return "", err
	}
	if maxCreationFee == nil || maxCreationFee.Sign() < 0 || expectedTierVersion == 0 || deadline == 0 {
		return "", errors.New("invalid createProject chain guards")
	}
	if err := validateRawProjectCreationSplit(req.FeeNodeBps, req.FeeIssuerBps); err != nil {
		return "", fmt.Errorf("invalid fee distribution: %w", err)
	}
	if err := validateRawProjectCreationSplit(req.TaxNodeBps, req.TaxIssuerBps); err != nil {
		return "", fmt.Errorf("invalid tax distribution: %w", err)
	}
	nodePriceText := strings.TrimSpace(req.NodePrice)
	if nodePriceText == "" {
		nodePriceText = "0"
	}
	nodePrice, err := parseDecimalToStable(nodePriceText)
	if err != nil {
		return "", errors.New("invalid nodePrice")
	}
	minBuy, err := parseDecimalToStable(req.MinSingleBuy)
	if err != nil {
		return "", errors.New("invalid minSingleBuy")
	}
	if req.MaxNodesPerAddress <= 0 || req.MaxNodesPerAddress > req.NodeCount {
		return "", errors.New("maxNodesPerAddress must be between 1 and nodeCount")
	}
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return "", err
	}
	nodeRaiseTarget := mustPositiveInteger(deployment.Params.NodeRaiseTarget)
	nodeCount := big.NewInt(req.NodeCount)
	if nodeCount.Sign() <= 0 || nodePrice.Sign() <= 0 || nodeRaiseTarget.Sign() <= 0 ||
		new(big.Int).Mul(nodeCount, nodePrice).Cmp(nodeRaiseTarget) != 0 {
		return "", errors.New("nodeCount multiplied by nodePrice must equal nodeRaiseTarget")
	}
	altTokenAddress := normalizeOptionalAddress(req.AltTokenAddress)
	altToken := common.Address{}
	if altTokenAddress != "" {
		if !common.IsHexAddress(altTokenAddress) {
			return "", errors.New("invalid altTokenAddress")
		}
		altToken = common.HexToAddress(altTokenAddress)
	}
	altTokenPerNode := big.NewInt(0)
	if altTokenAddress != "" && strings.TrimSpace(req.AltTokenPerNode) != "" {
		metadata, metadataErr := readERC20Metadata(altTokenAddress)
		if metadataErr != nil {
			return "", errors.New("cannot read altToken metadata")
		}
		parsed, err := parseDecimalToUnits(req.AltTokenPerNode, int(metadata.Decimals))
		if err != nil {
			return "", errors.New("invalid altTokenPerNode")
		}
		altTokenPerNode = parsed
	}
	scaleTierHex := strings.TrimSpace(req.ScaleTier)
	if !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(scaleTierHex) {
		return "", errors.New("scaleTier must be a bytes32 hex value")
	}
	var scaleTierBytes [32]byte
	copy(scaleTierBytes[:], common.HexToHash(scaleTierHex).Bytes())

	payload, err := parsedABI.Pack("createProject", createProjectABIParams{
		TokenName:           strings.TrimSpace(req.TokenName),
		TokenSymbol:         normalizeTokenSymbol(req.TokenSymbol),
		ScaleTier:           scaleTierBytes,
		NodeCount:           big.NewInt(req.NodeCount),
		NodePrice:           nodePrice,
		MaxNodesPerAddress:  big.NewInt(req.MaxNodesPerAddress),
		AltToken:            altToken,
		AltTokenPerNode:     altTokenPerNode,
		MinSingleBuy:        minBuy,
		FeeNodeBps:          req.FeeNodeBps,
		FeeIssuerBps:        req.FeeIssuerBps,
		TaxNodeBps:          req.TaxNodeBps,
		TaxIssuerBps:        req.TaxIssuerBps,
		MaxCreationFee:      new(big.Int).Set(maxCreationFee),
		ExpectedTierVersion: expectedTierVersion,
		Deadline:            new(big.Int).SetUint64(deadline),
	})
	if err != nil {
		return "", err
	}
	return "0x" + common.Bytes2Hex(payload), nil
}

func validateRawProjectCreationSplit(nodeBps, issuerBps uint16) error {
	if nodeBps == 0 && issuerBps == 0 {
		return nil
	}
	if uint32(nodeBps)+uint32(issuerBps) != 3_000 {
		return errors.New("nodeBps and issuerBps must both be 0 to use Tier defaults, or total 3000 bps")
	}
	return nil
}

func resolveProjectCreationSplit(nodeBps, issuerBps, defaultNodeBps, defaultIssuerBps, platformBps uint16, enforceLPSafety bool) (uint16, uint16, error) {
	if nodeBps == 0 && issuerBps == 0 {
		nodeBps, issuerBps = defaultNodeBps, defaultIssuerBps
	} else if uint32(nodeBps)+uint32(issuerBps) != 3_000 {
		return 0, 0, errors.New("nodeBps and issuerBps must both be 0 to use Tier defaults, or total 3000 bps")
	}
	if uint32(nodeBps)+uint32(issuerBps) != 3_000 {
		return 0, 0, errors.New("resolved nodeBps and issuerBps must total 3000 bps")
	}
	if enforceLPSafety {
		nonFloorBps := uint32(nodeBps) + uint32(issuerBps) + uint32(platformBps)
		if nonFloorBps == 0 {
			return 0, 0, errors.New("non-floor distribution must be positive")
		}
		lpNodeBps := uint32(nodeBps) * 10_000 / nonFloorBps
		if 10_000-lpNodeBps < 1_000 {
			return 0, 0, errors.New("derived creator and platform LP share must total at least 1000 bps")
		}
	}
	return nodeBps, issuerBps, nil
}

func validateCommunityURL(raw, field string) error {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	if len(raw) > 500 {
		return errors.New(field + " must not exceed 500 characters")
	}
	parsed, err := url.ParseRequestURI(raw)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.User != nil {
		return errors.New(field + " must be a valid http or https URL")
	}
	return nil
}

func buildProjectActionCalldata(req models.ProjectActionTxParamsRequest) (string, string, map[string]string, error) {
	parsedABI, err := chainabi.Project()
	if err != nil {
		return "", "", nil, err
	}
	action := strings.ToLower(strings.TrimSpace(req.Action))
	args := map[string]string{"action": action}
	pack := func(method string, values ...interface{}) (string, string, map[string]string, error) {
		payload, packErr := parsedABI.Pack(method, values...)
		if packErr != nil {
			return "", "", nil, packErr
		}
		return method, "0x" + common.Bytes2Hex(payload), args, nil
	}
	positiveTokenAmount := func(value string, field string) (*big.Int, error) {
		parsed, parseErr := parseDecimalToWei(value)
		if parseErr != nil || parsed.Sign() <= 0 {
			return nil, errors.New("invalid " + field)
		}
		args[field] = value
		return parsed, nil
	}
	positiveStableAmount := func(value string, field string) (*big.Int, error) {
		parsed, parseErr := parseDecimalToStable(value)
		if parseErr != nil || parsed.Sign() <= 0 {
			return nil, errors.New("invalid " + field)
		}
		args[field] = value
		return parsed, nil
	}
	proposalID := func() (*big.Int, error) {
		if req.ProposalID == 0 {
			return nil, errors.New("proposalId must be positive")
		}
		args["proposalId"] = strconv.FormatUint(uint64(req.ProposalID), 10)
		return new(big.Int).SetUint64(uint64(req.ProposalID)), nil
	}

	switch action {
	case "subscribe_node":
		if req.NodeAmount <= 0 {
			return "", "", nil, errors.New("nodeAmount must be positive")
		}
		args["nodeAmount"] = formatInt64(req.NodeAmount)
		return pack("subscribeNode", big.NewInt(req.NodeAmount))
	case "mark_launch_failed":
		return pack("markLaunchFailed")
	case "claim_refund":
		return pack("claimRefund")
	case "buy":
		cashIn, parseErr := positiveStableAmount(req.CashIn, "cashIn")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		if strings.TrimSpace(req.MinTokenOut) == "" {
			return "", "", nil, errors.New("minTokenOut must be positive")
		}
		minOut, err := parseDecimalToWei(req.MinTokenOut)
		if err != nil || minOut.Sign() <= 0 {
			return "", "", nil, errors.New("minTokenOut must be positive")
		}
		args["minTokenOut"] = req.MinTokenOut
		return pack("buy", cashIn, minOut)
	case "sell":
		tokenIn, parseErr := positiveTokenAmount(req.TokenIn, "tokenIn")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		minOut := big.NewInt(0)
		if strings.TrimSpace(req.MinCashOut) != "" {
			minOut, err = parseDecimalToStable(req.MinCashOut)
			if err != nil || minOut.Sign() < 0 {
				return "", "", nil, errors.New("invalid minCashOut")
			}
		}
		args["minCashOut"] = req.MinCashOut
		return pack("sell", tokenIn, minOut)
	case "pledge_buy":
		pledgeToken, parseErr := positiveTokenAmount(req.PledgeToken, "pledgeToken")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		buyToken, parseErr := positiveTokenAmount(req.BuyToken, "buyToken")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		maxUserPay, parseErr := positiveStableAmount(req.MaxUserPay, "maxUserPay")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		return pack("pledgeBuy", pledgeToken, buyToken, maxUserPay)
	case "unpledge":
		amount, parseErr := positiveTokenAmount(req.TokenAmount, "tokenAmount")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		return pack("unpledge", amount)
	case "lock_node":
		amount, parseErr := positiveTokenAmount(req.TokenAmount, "tokenAmount")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		return pack("lockNode", amount)
	case "claim_unlocked":
		return pack("claimUnlocked")
	case "claim_alt_token":
		return pack("claimAltToken")
	case "claim_fees":
		return pack("claimFees")
	case "claim_taxes":
		return pack("claimTaxes")
	case "create_proposal":
		if strings.TrimSpace(req.NewValue) == "" {
			return "", "", nil, errors.New("newValue is required")
		}
		newValue, ok := new(big.Int).SetString(strings.TrimSpace(req.NewValue), 10)
		if !ok || newValue.Sign() < 0 {
			return "", "", nil, errors.New("invalid newValue")
		}
		args["paramId"] = strconv.FormatUint(uint64(req.ParamID), 10)
		args["newValue"] = newValue.String()
		return pack("createProposal", req.ParamID, newValue)
	case "vote":
		id, parseErr := proposalID()
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		args["support"] = strconv.FormatBool(req.Support)
		return pack("vote", id, req.Support)
	case "tally_votes":
		id, parseErr := proposalID()
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		return pack("tallyVotes", id)
	case "execute_proposal":
		id, parseErr := proposalID()
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		return pack("executeProposal", id)
	case "trigger_graduation":
		return pack("triggerGraduation")
	case "execute_graduation":
		return pack("executeGraduation")
	case "collect_and_distribute":
		return pack("collectAndDistribute")
	default:
		return "", "", nil, errors.New("unsupported project action")
	}
}

func parseDecimalToWei(input string) (*big.Int, error) {
	return parseDecimalToUnits(input, 18)
}

// Stable values use the deployed ERC-20 precision; project-token values are WAD.
func parseDecimalToStable(input string) (*big.Int, error) {
	return parseDecimalToUnits(input, protocolStableDecimals())
}

func parseDecimalToStableFloor(input string) (*big.Int, error) {
	return parseDecimalToUnitsWithRounding(input, protocolStableDecimals(), true, false)
}

func parseDecimalToStableCeil(input string) (*big.Int, error) {
	return parseDecimalToUnitsWithRounding(input, protocolStableDecimals(), false, true)
}

// normalizeProjectActionStableAmounts keeps slippage bounds representable by
// the deployed stable token while preserving their safety direction.
func normalizeProjectActionStableAmounts(req *models.ProjectActionTxParamsRequest) error {
	switch strings.ToLower(strings.TrimSpace(req.Action)) {
	case "sell":
		if strings.TrimSpace(req.MinCashOut) == "" {
			return nil
		}
		amount, err := parseDecimalToStableFloor(req.MinCashOut)
		if err != nil || amount.Sign() < 0 {
			return errors.New("invalid minCashOut")
		}
		req.MinCashOut = formatDecimalUnits(amount, protocolStableDecimals())
	case "pledge_buy":
		amount, err := parseDecimalToStableCeil(req.MaxUserPay)
		if err != nil || amount.Sign() <= 0 {
			return errors.New("maxUserPay must be positive")
		}
		req.MaxUserPay = formatDecimalUnits(amount, protocolStableDecimals())
	}
	return nil
}

func stableUnit() *big.Int {
	return new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(protocolStableDecimals())), nil)
}

type erc20RuntimeMetadata struct {
	Symbol   string
	Decimals uint8
}

func readERC20Metadata(tokenAddress string) (erc20RuntimeMetadata, error) {
	if !common.IsHexAddress(tokenAddress) {
		return erc20RuntimeMetadata{}, errors.New("invalid token address")
	}
	tokenAddress = strings.ToLower(tokenAddress)
	cacheKey := fmt.Sprintf("erc20-metadata:%d:%s", chainID(), tokenAddress)
	if cached, ok := GlobalCache.Get(cacheKey); ok {
		if metadata, ok := cached.(erc20RuntimeMetadata); ok {
			return metadata, nil
		}
	}
	value, err, _ := erc20MetadataFlight.Do(cacheKey, func() (interface{}, error) {
		if cached, ok := GlobalCache.Get(cacheKey); ok {
			if metadata, ok := cached.(erc20RuntimeMetadata); ok {
				return metadata, nil
			}
		}
		metadata, readErr := readERC20MetadataUncached(tokenAddress)
		if readErr != nil {
			return nil, readErr
		}
		GlobalCache.Set(cacheKey, metadata, CacheTTLHour)
		return metadata, nil
	})
	if err != nil {
		return erc20RuntimeMetadata{}, err
	}
	return value.(erc20RuntimeMetadata), nil
}

func readERC20MetadataUncached(tokenAddress string) (erc20RuntimeMetadata, error) {
	parsed, err := abi.JSON(strings.NewReader(erc20MetadataABI))
	if err != nil {
		return erc20RuntimeMetadata{}, err
	}
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return erc20RuntimeMetadata{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	target := common.HexToAddress(tokenAddress)
	methods := []string{"symbol", "decimals"}
	calls := make([]chain.ContractCall, len(methods))
	for index, method := range methods {
		data, packErr := parsed.Pack(method)
		if packErr != nil {
			return erc20RuntimeMetadata{}, packErr
		}
		calls[index] = chain.ContractCall{Target: target, Data: data}
	}
	results, err := chain.BatchContractCalls(ctx, client, chainID(), nil, calls)
	if err != nil {
		return erc20RuntimeMetadata{}, err
	}
	if results[0].Err != nil || results[1].Err != nil {
		return erc20RuntimeMetadata{}, errors.New("token metadata RPC call failed")
	}
	symbolValues, err := parsed.Unpack("symbol", results[0].Data)
	if err != nil || len(symbolValues) != 1 {
		return erc20RuntimeMetadata{}, errors.New("token symbol unavailable")
	}
	decimalsValues, err := parsed.Unpack("decimals", results[1].Data)
	if err != nil || len(decimalsValues) != 1 {
		return erc20RuntimeMetadata{}, errors.New("token decimals unavailable")
	}
	symbol, _ := symbolValues[0].(string)
	decimals, ok := decimalsValues[0].(uint8)
	if strings.TrimSpace(symbol) == "" || !ok || decimals > 36 {
		return erc20RuntimeMetadata{}, errors.New("invalid token metadata")
	}
	return erc20RuntimeMetadata{Symbol: symbol, Decimals: decimals}, nil
}

func evaluateTxPreflight(userAddress, targetAddress, calldata string, approvals []models.RequiredApproval, checks []models.BalanceCheck) (models.TxPreflight, error) {
	preflight := models.TxPreflight{WalletType: "unknown", SimulationStatus: "not_run", ReasonCode: "preflight_not_completed", Reason: "Transaction preflight has not completed.", NextAction: "retry", EstimatedGas: "0"}
	if !common.IsHexAddress(userAddress) || !common.IsHexAddress(targetAddress) {
		return preflight, errors.New("valid wallet and target addresses are required for preflight")
	}
	if err := validateApprovalTargets(targetAddress, approvals); err != nil {
		return preflight, err
	}
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return preflight, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	snapshotBlock, err := chain.LatestBlockNumber(ctx, client)
	if err != nil {
		return preflight, err
	}
	block := new(big.Int).SetUint64(snapshotBlock)
	user := common.HexToAddress(userAddress)
	target := common.HexToAddress(targetAddress)
	code, err := client.CodeAt(ctx, user, block)
	if err != nil {
		return preflight, err
	}
	preflight.WalletType = classifyWalletType(code)
	parsed, err := abi.JSON(strings.NewReader(erc20MetadataABI))
	if err != nil {
		return preflight, err
	}
	type tokenAmountCall struct {
		key    string
		token  common.Address
		method string
		args   []interface{}
	}
	amountCalls := make([]tokenAmountCall, 0, len(checks)+len(approvals))
	seenAmountCalls := map[string]bool{}
	addAmountCall := func(key, token, method string, args ...interface{}) {
		if seenAmountCalls[key] {
			return
		}
		seenAmountCalls[key] = true
		amountCalls = append(amountCalls, tokenAmountCall{key: key, token: common.HexToAddress(token), method: method, args: args})
	}
	for i := range checks {
		metadata, err := readERC20Metadata(checks[i].TokenAddress)
		if err != nil {
			return preflight, err
		}
		checks[i].TokenSymbol, checks[i].TokenDecimals = metadata.Symbol, metadata.Decimals
		if _, ok := new(big.Int).SetString(defaultString(checks[i].AmountWei, "0"), 10); !ok {
			return preflight, errors.New("invalid required balance")
		}
		key := "balance:" + strings.ToLower(checks[i].TokenAddress)
		addAmountCall(key, checks[i].TokenAddress, "balanceOf", user)
	}
	for i := range approvals {
		metadata, err := readERC20Metadata(approvals[i].TokenAddress)
		if err != nil {
			return preflight, err
		}
		approvals[i].TokenSymbol, approvals[i].TokenDecimals = metadata.Symbol, metadata.Decimals
		if _, ok := new(big.Int).SetString(defaultString(approvals[i].AmountWei, "0"), 10); !ok {
			return preflight, errors.New("invalid approval amount")
		}
		key := "allowance:" + strings.ToLower(approvals[i].TokenAddress) + ":" + strings.ToLower(approvals[i].Spender)
		addAmountCall(key, approvals[i].TokenAddress, "allowance", user, common.HexToAddress(approvals[i].Spender))
	}
	amounts := make(map[string]*big.Int, len(amountCalls))
	if len(amountCalls) > 0 {
		contractCalls := make([]chain.ContractCall, len(amountCalls))
		for index, call := range amountCalls {
			data, packErr := parsed.Pack(call.method, call.args...)
			if packErr != nil {
				return preflight, packErr
			}
			contractCalls[index] = chain.ContractCall{Target: call.token, Data: data}
		}
		results, err := chain.BatchContractCalls(ctx, client, chainID(), block, contractCalls)
		if err != nil {
			return preflight, err
		}
		for index, call := range amountCalls {
			if results[index].Err != nil {
				return preflight, results[index].Err
			}
			values, unpackErr := parsed.Unpack(call.method, results[index].Data)
			if unpackErr != nil || len(values) != 1 {
				return preflight, errors.New("invalid ERC20 response")
			}
			amount, ok := values[0].(*big.Int)
			if !ok {
				return preflight, errors.New("invalid ERC20 amount")
			}
			amounts[call.key] = amount
		}
	}
	allBalancesSufficient := true
	for i := range checks {
		required, _ := new(big.Int).SetString(defaultString(checks[i].AmountWei, "0"), 10)
		balance := amounts["balance:"+strings.ToLower(checks[i].TokenAddress)]
		if balance == nil {
			return preflight, errors.New("token balance is unavailable")
		}
		checks[i].CurrentBalanceWei = balance.String()
		checks[i].Sufficient = balance.Cmp(required) >= 0
		if !checks[i].Sufficient {
			checks[i].ShortfallWei = new(big.Int).Sub(required, balance).String()
			allBalancesSufficient = false
		} else {
			checks[i].ShortfallWei = "0"
		}
	}
	approvalsComplete := true
	for i := range approvals {
		required, _ := new(big.Int).SetString(defaultString(approvals[i].AmountWei, "0"), 10)
		key := "allowance:" + strings.ToLower(approvals[i].TokenAddress) + ":" + strings.ToLower(approvals[i].Spender)
		allowance := amounts[key]
		if allowance == nil {
			return preflight, errors.New("token allowance is unavailable")
		}
		approvals[i].CurrentAllowanceWei = allowance.String()
		approvals[i].ApprovalRequired = allowance.Cmp(required) < 0
		if approvals[i].ApprovalRequired {
			approvalsComplete = false
		}
	}
	preflight.ApprovalsComplete = approvalsComplete
	if !allBalancesSufficient {
		preflight.SimulationStatus = "insufficient_balance"
		setPreflightBlock(&preflight, "insufficient_token_balance", "One or more token balances are insufficient. Check balanceChecks for the exact shortfall.", "top_up_token_balance")
		return preflight, nil
	}
	if !approvalsComplete {
		preflight.SimulationStatus = "blocked_by_approval"
		setPreflightBlock(&preflight, "approval_required", "Token allowance is insufficient. Submit the required approval and wait for confirmation before retrying.", "submit_required_approval")
		return preflight, nil
	}
	msg := ethereum.CallMsg{From: user, To: &target, Data: common.FromHex(calldata)}
	if _, err := client.CallContract(ctx, msg, block); err != nil {
		preflight.SimulationStatus = "simulation_failed"
		setPreflightBlock(&preflight, "transaction_simulation_failed", "Transaction simulation failed: "+chain.DecodeCallError(err), "refresh_and_retry")
		return preflight, nil
	}
	gas, err := client.EstimateGas(ctx, msg)
	if err != nil {
		preflight.SimulationStatus = "gas_estimation_failed"
		setPreflightBlock(&preflight, "gas_estimation_failed", "Gas estimation failed: "+chain.DecodeCallError(err), "refresh_and_retry")
		return preflight, nil
	}
	preflight.ReadyToSubmit = true
	preflight.ApprovalsComplete = true
	preflight.SimulationStatus = "passed"
	preflight.ReasonCode = "ready"
	preflight.Reason = "Transaction preflight passed."
	preflight.NextAction = "submit_transaction"
	preflight.EstimatedGas = strconv.FormatUint(gas, 10)
	nativeBalance, err := client.BalanceAt(ctx, user, block)
	if err != nil {
		return preflight, err
	}
	gasPrice, err := client.SuggestGasPrice(ctx)
	if err != nil {
		return preflight, err
	}
	gasCost := new(big.Int).Mul(new(big.Int).SetUint64(gas), gasPrice)
	preflight.NativeBalanceWei = nativeBalance.String()
	preflight.EstimatedGasCostWei = gasCost.String()
	preflight.NativeBalanceSufficient = nativeBalance.Cmp(gasCost) >= 0
	if !preflight.NativeBalanceSufficient {
		preflight.ReadyToSubmit = false
		preflight.SimulationStatus = "insufficient_native_balance"
		setPreflightBlock(&preflight, "insufficient_native_balance", insufficientNativeBalanceReason, "top_up_native_balance")
	}
	return preflight, nil
}

func classifyWalletType(code []byte) string {
	if len(code) == 0 {
		return "eoa"
	}
	// EIP-7702 delegated accounts expose the 0xef0100 || address designator as code.
	if len(code) == 23 && code[0] == 0xef && code[1] == 0x01 && code[2] == 0x00 {
		return "eip7702"
	}
	return "contract"
}

const insufficientNativeBalanceReason = "Native gas-token balance is insufficient to pay the estimated gas cost."

func setPreflightBlock(preflight *models.TxPreflight, reasonCode, reason, nextAction string) {
	preflight.ReadyToSubmit = false
	preflight.ReasonCode = reasonCode
	preflight.Reason = reason
	preflight.NextAction = nextAction
}

func validateApprovalTargets(targetAddress string, approvals []models.RequiredApproval) error {
	if !common.IsHexAddress(targetAddress) || common.HexToAddress(targetAddress) == (common.Address{}) {
		return errors.New("valid transaction target is required for approvals")
	}
	for _, approval := range approvals {
		if !common.IsHexAddress(approval.Spender) || common.HexToAddress(approval.Spender) == (common.Address{}) {
			return errors.New("approval spender must be a valid non-zero address")
		}
		if !strings.EqualFold(approval.Spender, targetAddress) {
			return errors.New("approval spender must equal the transaction target")
		}
	}
	return nil
}

func defaultNodeSaleDuration(value uint64) uint64 {
	if value == 0 {
		return 604800
	}
	return value
}

func parseDecimalOrZero(input string) float64 {
	value, ok := new(big.Float).SetString(strings.TrimSpace(input))
	if !ok {
		return 0
	}
	f, _ := value.Float64()
	return f
}

func parseDecimalToWADOrZero(input string) *big.Int {
	value, err := parseDecimalToWAD(input)
	if err != nil {
		return big.NewInt(0)
	}
	return value
}

func parseRateToPPM(input string) (*big.Int, error) {
	input = strings.TrimSpace(input)
	if input == "" {
		return big.NewInt(0), nil
	}
	if !strings.Contains(input, ".") {
		rawInt, ok := new(big.Int).SetString(input, 10)
		if ok && rawInt.Sign() >= 0 {
			switch {
			case rawInt.Cmp(big.NewInt(1000)) >= 0:
				return rawInt, nil
			case rawInt.Cmp(big.NewInt(100)) <= 0:
				rat := new(big.Rat).SetInt(rawInt)
				rat.Quo(rat, big.NewRat(100, 1))
				rat.Mul(rat, big.NewRat(1000000, 1))
				if rat.IsInt() {
					return rat.Num(), nil
				}
			}
		}
	}
	rat, ok := new(big.Rat).SetString(input)
	if !ok {
		return nil, errors.New("invalid rate")
	}
	rat.Mul(rat, big.NewRat(1000000, 1))
	if !rat.IsInt() {
		return nil, errors.New("rate precision exceeds ppm")
	}
	value := rat.Num()
	if value.Sign() < 0 {
		return nil, errors.New("rate cannot be negative")
	}
	return value, nil
}

func exceedsRateCap(value *big.Int, capPPM int64) bool {
	if value == nil {
		return false
	}
	return value.Cmp(big.NewInt(capPPM)) > 0
}

func normalizeOptionalAddress(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	if value == "" || value == zeroHexAddress {
		return ""
	}
	return value
}

func buildAltTokenConfigSnapshot(address string, perNode string) (models.AltTokenConfigSnapshot, error) {
	address = normalizeOptionalAddress(address)
	perNode = strings.TrimSpace(perNode)
	if address == "" {
		if perNode != "" && perNode != "0" && perNode != "0.0" {
			return models.AltTokenConfigSnapshot{}, errors.New("altTokenPerNode requires altTokenAddress")
		}
		return models.AltTokenConfigSnapshot{
			Enabled: false, Address: zeroHexAddress, AmountPerNode: "0", AmountPerNodeWei: "0",
		}, nil
	}
	if !common.IsHexAddress(address) {
		return models.AltTokenConfigSnapshot{}, errors.New("invalid altTokenAddress")
	}
	if strings.EqualFold(address, chainStableToken()) {
		return models.AltTokenConfigSnapshot{}, errors.New("altTokenAddress cannot equal the stable token")
	}
	metadata, err := readERC20Metadata(address)
	if err != nil {
		return models.AltTokenConfigSnapshot{}, errors.New("altTokenAddress must be a readable ERC-20 contract")
	}
	value, err := parseDecimalToUnits(defaultString(perNode, "0"), int(metadata.Decimals))
	if err != nil {
		return models.AltTokenConfigSnapshot{}, errors.New("invalid altTokenPerNode")
	}
	if value.Sign() <= 0 {
		return models.AltTokenConfigSnapshot{}, errors.New("altTokenPerNode must be positive when altTokenAddress is set")
	}
	return models.AltTokenConfigSnapshot{
		Enabled: true, Address: strings.ToLower(address), Symbol: metadata.Symbol, Decimals: metadata.Decimals,
		AmountPerNode: formatDecimalUnits(value, int(metadata.Decimals)), AmountPerNodeWei: value.String(),
	}, nil
}

func firstNonEmptyProject(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func decimalStringToFloat(input string) (float64, error) {
	parsed, err := strconv.ParseFloat(strings.TrimSpace(input), 64)
	if err != nil {
		return 0, err
	}
	return parsed, nil
}

func defaultString(value, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
}

func positionHasVisibleBalance(position *models.UserPosition) bool {
	if position == nil {
		return false
	}
	for _, value := range []string{
		position.TokenBalance,
		position.NodeTokenAmount,
		position.NodeLockedTotal,
		position.PledgedAmount,
		position.PledgeDebtStable,
		position.ClaimableFeeStable,
		position.ClaimableTaxStable,
		position.ClaimableUnlockedToken,
		position.ClaimableAltToken,
		position.AltTokenLocked,
		position.AltTokenClaimed,
		position.VotingPower,
	} {
		if parseDecimalOrZero(value) > 0 {
			return true
		}
	}
	return false
}

func addDecimalStrings(left, right string, precision int) string {
	return formatFloat64(parseDecimalOrZero(left)+parseDecimalOrZero(right), precision)
}

func trimDecimal(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return "0"
	}
	if strings.Contains(value, ".") {
		value = strings.TrimRight(value, "0")
		value = strings.TrimRight(value, ".")
	}
	if value == "" {
		return "0"
	}
	return value
}

func governanceNodeTokenUnitMissing(value string) bool {
	value = trimDecimal(value)
	return value == "" || value == "0"
}

func rewrapGovernanceVotingDisplay(resp *models.ProjectGovernanceResponse, nodeTokenUnit string) {
	if resp == nil {
		return
	}
	resp.NodeTokenUnit = nodeTokenUnit
	for i := range resp.Items {
		resp.Items[i].ForVotesDisplay = displayVotingPowerWithUnit(resp.Items[i].ForVotes, nodeTokenUnit)
		resp.Items[i].AgainstVotesDisplay = displayVotingPowerWithUnit(resp.Items[i].AgainstVotes, nodeTokenUnit)
		resp.Items[i].ForVotes = resp.Items[i].ForVotesDisplay
		resp.Items[i].AgainstVotes = resp.Items[i].AgainstVotesDisplay
		for j := range resp.Items[i].Votes {
			resp.Items[i].Votes[j].WeightDisplay = displayVotingPowerWithUnit(resp.Items[i].Votes[j].Weight, nodeTokenUnit)
			resp.Items[i].Votes[j].Weight = resp.Items[i].Votes[j].WeightDisplay
		}
	}
}

func multiplyDecimalStrings(left string, right string, scale int) string {
	l, ok := new(big.Rat).SetString(strings.TrimSpace(left))
	if !ok {
		return "0"
	}
	r, ok := new(big.Rat).SetString(strings.TrimSpace(right))
	if !ok {
		return "0"
	}
	return trimDecimal(new(big.Rat).Mul(l, r).FloatString(scale))
}

func (s *ProjectService) UpdateProjectMetadata(projectAddress, issuerAddress string, req models.UpdateProjectMetadataRequest) (*models.ProjectMetadataResponse, error) {
	store := app.Store()
	if store == nil || !store.Enabled() {
		return nil, errors.New("database not available")
	}

	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	issuerAddress = strings.ToLower(strings.TrimSpace(issuerAddress))

	var dbIssuer string
	err := store.DB().QueryRow(`SELECT issuer_address FROM projects WHERE project_address = ?`, projectAddress).Scan(&dbIssuer)
	if err != nil {
		return nil, errors.New("project not found")
	}
	if strings.ToLower(dbIssuer) != issuerAddress {
		return nil, errors.New("only issuer can update project metadata")
	}
	req.LogoURL = models.NormalizeManagedLogoURL(req.LogoURL)

	_, err = store.DB().Exec(`
		UPDATE projects SET
			logo_url = ?,
			website = ?,
			twitter = ?,
			telegram = ?,
			description = ?,
			updated_at = NOW()
		WHERE project_address = ?
	`, req.LogoURL, req.Website, req.Twitter, req.Telegram, req.Description, projectAddress)
	if err != nil {
		return nil, err
	}

	return &models.ProjectMetadataResponse{
		ProjectAddress: projectAddress,
		LogoURL:        req.LogoURL,
		Website:        req.Website,
		Twitter:        req.Twitter,
		Telegram:       req.Telegram,
		Description:    req.Description,
	}, nil
}
