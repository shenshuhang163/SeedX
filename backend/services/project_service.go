package services

import (
	"context"
	"errors"
	"math/big"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

var zeroHexAddress = "0x0000000000000000000000000000000000000000"

const erc20MetadataABI = `[
	{"inputs":[],"name":"name","outputs":[{"internalType":"string","name":"","type":"string"}],"stateMutability":"view","type":"function"},
	{"inputs":[],"name":"symbol","outputs":[{"internalType":"string","name":"","type":"string"}],"stateMutability":"view","type":"function"}
]`

type createProjectABIParams struct {
	TokenName        string
	TokenSymbol      string
	ScaleTier        [32]byte
	NodeCount        *big.Int
	NodePrice        *big.Int
	NodeSaleDuration *big.Int
	AltToken         common.Address
	AltTokenPerNode  *big.Int
	BuyFeeRate       *big.Int
	SellFeeRate      *big.Int
	ProfitTaxRate    *big.Int
	MinSingleBuy     *big.Int
	MaxSingleBuy     *big.Int
	FeeFloorBps      uint16
	FeeNodeBps       uint16
	FeeIssuerBps     uint16
	FeePlatformBps   uint16
	TaxFloorBps      uint16
	TaxNodeBps       uint16
	TaxIssuerBps     uint16
	TaxPlatformBps   uint16
}

type ProjectService struct{}

func NewProjectService() *ProjectService {
	return &ProjectService{}
}

func (s *ProjectService) repo() *repositories.ProjectRepository {
	return repositories.NewProjectRepository(app.Store())
}

func (s *ProjectService) unavailableWithoutPersistentStore() error {
	return errors.New("persistent project data unavailable; mysql indexing is required for testnet v2")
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
		client, err := chain.GetSharedClient(chainRPCURL())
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
	if len(req.TokenName) == 0 || len(req.TokenName) > 32 {
		return nil, errors.New("token name must be 1-32 characters")
	}
	if err := validateTokenSymbol(req.TokenSymbol); err != nil {
		return nil, err
	}
	tier, ok := loadScaleTierConfig(req.ScaleTier)
	if !ok {
		return nil, errors.New("scaleTier must be an enabled on-chain bytes32 tier")
	}
	if req.NodeSaleDuration == 0 {
		return nil, errors.New("nodeSaleDuration must be positive")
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
	nodePriceText := strings.TrimSpace(req.NodePrice)
	if nodePriceText == "" || nodePriceText == "0" {
		nodePriceText = tier.DefaultNodePrice
	}
	nodePrice, err := parseDecimalToWei(nodePriceText)
	if err != nil || nodePrice.Cmp(new(big.Int).Mul(big.NewInt(100), quoteWAD)) < 0 {
		return nil, errors.New("nodePrice must be at least 100")
	}
	minNodePrice, _ := parseDecimalToWei(defaultString(tier.MinNodePrice, "0"))
	maxNodePrice, _ := parseDecimalToWei(defaultString(tier.MaxNodePrice, "0"))
	if minNodePrice.Sign() > 0 && nodePrice.Cmp(minNodePrice) < 0 {
		return nil, errors.New("nodePrice is below scale tier minimum")
	}
	if maxNodePrice.Sign() > 0 && nodePrice.Cmp(maxNodePrice) > 0 {
		return nil, errors.New("nodePrice exceeds scale tier maximum")
	}
	minSingleBuy, err := parseDecimalToWei(req.MinSingleBuy)
	if err != nil || minSingleBuy.Sign() <= 0 {
		return nil, errors.New("minSingleBuy must be positive")
	}
	maxSingleBuy, err := parseDecimalToWei(req.MaxSingleBuy)
	if err != nil || maxSingleBuy.Cmp(minSingleBuy) < 0 {
		return nil, errors.New("maxSingleBuy must be greater than or equal to minSingleBuy")
	}
	if req.BuyFeeRatePPM > 50_000 || req.SellFeeRatePPM > 50_000 || req.ProfitTaxRatePPM > 300_000 {
		return nil, errors.New("fee rate exceeds the SeedX contract cap")
	}
	if uint32(req.FeeFloorBps)+uint32(req.FeeNodeBps)+uint32(req.FeeIssuerBps)+uint32(req.FeePlatformBps) != 10_000 || req.FeeFloorBps < 5_000 || uint32(req.FeeIssuerBps)+uint32(req.FeePlatformBps) > 2_500 {
		return nil, errors.New("invalid fee split bps")
	}
	if uint32(req.TaxFloorBps)+uint32(req.TaxNodeBps)+uint32(req.TaxIssuerBps)+uint32(req.TaxPlatformBps) != 10_000 || req.TaxFloorBps < 5_000 || uint32(req.TaxIssuerBps)+uint32(req.TaxPlatformBps) > 2_500 {
		return nil, errors.New("invalid tax split bps")
	}
	if err := validateAltTokenConfig(req.AltTokenAddress, req.AltTokenPerNode); err != nil {
		return nil, err
	}
	fOpen, err := parseDecimalToWei(tier.FOpen)
	if err != nil || fOpen.Sign() <= 0 {
		return nil, errors.New("invalid on-chain scale tier fOpen")
	}
	nodeTarget := new(big.Int).Mul(nodePrice, big.NewInt(nodeCount))
	nodeTokenUnit := new(big.Int).Div(new(big.Int).Mul(nodePrice, quoteWAD), fOpen)
	nodeSupply := new(big.Int).Mul(nodeTokenUnit, big.NewInt(nodeCount))
	symbolAvailable, err := s.IsSymbolAvailable(req.TokenSymbol)
	if err != nil {
		return nil, err
	}
	warnings := []string{}
	if !symbolAvailable {
		warnings = append(warnings, "Token symbol is already occupied by another project.")
	}
	if req.AltTokenAddress != "" {
		warnings = append(warnings, "Alt token custody is enabled and every node subscription must escrow the configured alt token amount.")
	}

	return &models.ProjectPreviewResponse{
		Valid:           true,
		SymbolAvailable: symbolAvailable,
		Warnings:        warnings,
		ScaleTierSnapshot: models.ScaleTierSnapshot{
			ScaleTier: tier.ScaleTier, CurveTableAddress: tier.CurveTableAddress, GraduationAdapter: tier.GraduationAdapter,
			FOpen: tier.FOpen, MinNodeCount: tier.MinNodeCount, DefaultNodeCount: tier.DefaultNodeCount, MaxNodeCount: tier.MaxNodeCount,
			MinNodePrice: tier.MinNodePrice, DefaultNodePrice: tier.DefaultNodePrice, MaxNodePrice: tier.MaxNodePrice,
			MaxNodePurchaseBps:     tier.MaxNodePurchaseBps,
			GovernanceVotingPeriod: tier.GovernanceVotingPeriod, GovernanceTimelock: tier.GovernanceTimelock,
			GraduationMinTradingDuration: tier.GraduationMinTradingDuration, GraduationNotice: tier.GraduationNotice, GraduationVolumeWindow: tier.GraduationVolumeWindow,
			CurveParamsHash: tier.CurveParamsHash, Enabled: tier.Enabled,
		},
		Projection: models.ProjectionSummary{
			NodeTargetStable: formatDecimalUnits(nodeTarget, 18), NodeTokenUnit: formatDecimalUnits(nodeTokenUnit, 18),
			NodeSupply: formatDecimalUnits(nodeSupply, 18), FloorPrice: tier.FOpen,
			MinSingleBuy: formatDecimalUnits(minSingleBuy, 18), MaxSingleBuy: formatDecimalUnits(maxSingleBuy, 18),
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
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	if !common.IsHexAddress(userAddress) || common.HexToAddress(userAddress) == (common.Address{}) {
		return nil, errors.New("authenticated wallet address is required")
	}
	creationFeeWei, err := currentPlatformCreationFee()
	if err != nil {
		return nil, err
	}
	creationFee := formatDecimalUnits(creationFeeWei, 18)

	target := strings.ToLower(chainPlatformContract())
	data, err := buildCreateProjectCalldata(req)
	if err != nil {
		return nil, err
	}
	if err := s.repo().SavePendingCreateMetadata(userAddress, req.ProjectPreviewRequest); err != nil {
		return nil, err
	}
	return &models.CreateTxParamsResponse{
		Target: target, Method: "createProject", Value: "0", ChainID: chainID(), Calldata: data,
		Args: map[string]string{
			"tokenName":   req.TokenName,
			"tokenSymbol": normalizeTokenSymbol(req.TokenSymbol),
			"scaleTier":   strings.ToLower(strings.TrimSpace(req.ScaleTier)),
			"nodeCount":   formatInt64(req.NodeCount), "nodeSaleDuration": strconv.FormatUint(req.NodeSaleDuration, 10),
			"nodePrice": req.NodePrice, "buyFeeRatePpm": strconv.FormatUint(req.BuyFeeRatePPM, 10),
			"sellFeeRatePpm": strconv.FormatUint(req.SellFeeRatePPM, 10), "profitTaxRatePpm": strconv.FormatUint(req.ProfitTaxRatePPM, 10),
			"minSingleBuy": req.MinSingleBuy, "maxSingleBuy": req.MaxSingleBuy,
			"altTokenAddress": req.AltTokenAddress,
			"altTokenPerNode": req.AltTokenPerNode,
			"feeFloorBps":     strconv.FormatUint(uint64(req.FeeFloorBps), 10), "feeNodeBps": strconv.FormatUint(uint64(req.FeeNodeBps), 10),
			"feeIssuerBps": strconv.FormatUint(uint64(req.FeeIssuerBps), 10), "feePlatformBps": strconv.FormatUint(uint64(req.FeePlatformBps), 10),
			"taxFloorBps": strconv.FormatUint(uint64(req.TaxFloorBps), 10), "taxNodeBps": strconv.FormatUint(uint64(req.TaxNodeBps), 10),
			"taxIssuerBps": strconv.FormatUint(uint64(req.TaxIssuerBps), 10), "taxPlatformBps": strconv.FormatUint(uint64(req.TaxPlatformBps), 10),
		},
		ScaleTierSnapshot: preview.ScaleTierSnapshot,
		RequiredApprovals: []models.RequiredApproval{{
			TokenAddress: chainStableToken(),
			Spender:      target,
			Amount:       creationFee,
			AmountWei:    creationFeeWei.String(),
			Reason:       "project creation fee",
		}},
		BalanceChecks: []models.BalanceCheck{{
			TokenAddress: chainStableToken(),
			Owner:        userAddress,
			Amount:       creationFee,
			Reason:       "project creation fee balance",
		}},
		Warnings: preview.Warnings, SnapshotBlock: currentRPCBlock(),
	}, nil
}

func currentPlatformCreationFee() (*big.Int, error) {
	platform := chainPlatformContract()
	if chainEnabled() && common.IsHexAddress(platform) && strings.TrimSpace(chainRPCURL()) != "" {
		parsedABI, err := chainabi.Platform()
		if err == nil {
			data, packErr := parsedABI.Pack("creationFee")
			if packErr == nil {
				ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
				defer cancel()
				client, dialErr := chain.GetSharedClient(chainRPCURL())
				if dialErr == nil {
					output, callErr := client.CallContract(ctx, ethereum.CallMsg{To: ptrAddress(common.HexToAddress(platform)), Data: data}, nil)
					if callErr == nil {
						values, unpackErr := parsedABI.Unpack("creationFee", output)
						if unpackErr == nil && len(values) > 0 {
							if fee, ok := values[0].(*big.Int); ok && fee.Sign() > 0 {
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

	method, data, args, err := buildProjectActionCalldata(req)
	if err != nil {
		return nil, err
	}
	requiredApprovals, balanceChecks, warnings, err := s.projectActionPreflight(projectAddress, userAddress, req, method)
	if err != nil {
		return nil, err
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
		SnapshotBlock:     currentRPCBlock(),
	}, nil
}

func currentRPCBlock() uint64 {
	if !chainEnabled() || strings.TrimSpace(chainRPCURL()) == "" {
		return 0
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	client, err := chain.GetSharedClient(chainRPCURL())
	if err != nil {
		return 0
	}
	block, _ := client.BlockNumber(ctx)
	return block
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
		amountWei, err := parseDecimalToWei(amount)
		if err != nil || amountWei.Sign() < 0 {
			return errors.New("cannot calculate " + reason + " approval amount")
		}
		requiredApprovals = append(requiredApprovals, models.RequiredApproval{
			TokenAddress: tokenAddress,
			Spender:      projectAddress,
			Amount:       amount,
			AmountWei:    amountWei.String(),
			Reason:       reason,
		})
		balanceChecks = append(balanceChecks, models.BalanceCheck{
			TokenAddress: tokenAddress,
			Owner:        userAddress,
			Amount:       amount,
			Reason:       reason,
		})
		return nil
	}
	addStableApproval := func(amount string, reason string) error {
		return addApproval(stableToken, amount, reason)
	}
	addProjectTokenBalance := func(amount string, reason string) {
		balanceChecks = append(balanceChecks, models.BalanceCheck{
			TokenAddress: projectAddress,
			Owner:        userAddress,
			Amount:       amount,
			Reason:       reason,
		})
	}

	switch method {
	case "subscribeNode":
		project, err := s.GetProject(projectAddress)
		if err != nil {
			return nil, nil, nil, errors.New("load project node subscription config failed: " + err.Error())
		}
		amount, err := multiplyDecimalByInt(project.NodePriceStable, req.NodeAmount)
		if err != nil {
			return nil, nil, nil, errors.New("invalid project node price")
		}
		if err := addStableApproval(amount, "node subscription payment"); err != nil {
			return nil, nil, nil, err
		}
		if common.IsHexAddress(project.AltTokenAddress) && !strings.EqualFold(project.AltTokenAddress, zeroHexAddress) {
			altAmount, amountErr := multiplyDecimalByInt(project.AltTokenPerNode, req.NodeAmount)
			if amountErr != nil {
				return nil, nil, nil, errors.New("invalid project alternative token amount")
			}
			if err := addApproval(strings.ToLower(project.AltTokenAddress), altAmount, "node subscription alternative token"); err != nil {
				return nil, nil, nil, err
			}
		}
	case "buy":
		if err := addStableApproval(req.CashIn, "buy cashIn"); err != nil {
			return nil, nil, nil, err
		}
	case "pledgeBuy":
		quote, quoteErr := NewQuoteService().PreviewPledge(models.PledgeQuoteRequest{
			ProjectAddress: projectAddress, PledgeToken: req.PledgeToken, BuyToken: req.BuyToken,
		})
		if quoteErr != nil {
			return nil, nil, nil, errors.New("calculate pledgeBuy user self-pay failed: " + quoteErr.Error())
		}
		userPay := quote.UserPayStable
		if err := addStableApproval(userPay, "pledgeBuy user self-pay"); err != nil {
			return nil, nil, nil, err
		}
		addProjectTokenBalance(req.PledgeToken, "pledgeBuy collateral token balance")
	case "unpledge":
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
	case "sell", "lockNode":
		addProjectTokenBalance(req.TokenAmount, method+" token balance")
	case "createProposal":
		project, err := s.GetProject(projectAddress)
		if err != nil {
			return nil, nil, nil, errors.New("load project governance state failed: " + err.Error())
		}
		if strings.ToLower(strings.TrimSpace(project.State)) != "trading" {
			return nil, nil, nil, errors.New("only trading projects can create proposals")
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

func multiplyDecimalByInt(value string, multiplier int64) (string, error) {
	amount, err := parseDecimalToWei(value)
	if err != nil || amount.Sign() < 0 || multiplier <= 0 {
		return "", errors.New("invalid decimal multiplication")
	}
	amount.Mul(amount, big.NewInt(multiplier))
	return formatDecimalUnits(amount, 18), nil
}

func proportionalRepayment(debt string, pledged string, requested string) (string, error) {
	debtWei, debtErr := parseDecimalToWei(debt)
	pledgedWei, pledgedErr := parseDecimalToWei(pledged)
	requestedWei, requestedErr := parseDecimalToWei(requested)
	if debtErr != nil || pledgedErr != nil || requestedErr != nil || pledgedWei.Sign() <= 0 || requestedWei.Sign() <= 0 {
		return "", errors.New("invalid pledge position or unpledge amount")
	}
	if requestedWei.Cmp(pledgedWei) > 0 {
		return "", errors.New("unpledge amount exceeds pledged position")
	}
	numerator := new(big.Int).Mul(debtWei, requestedWei)
	repayment := new(big.Int).Quo(numerator, pledgedWei)
	if new(big.Int).Mod(numerator, pledgedWei).Sign() > 0 {
		repayment.Add(repayment, big.NewInt(1))
	}
	return formatDecimalUnits(repayment, 18), nil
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
				project.MaxNodePurchaseBps = uint16(state.MaxNodePurchaseBps)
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
		reader, err := chain.NewRPCProjectChainReader(chainRPCURL(), chainID())
		if err == nil {
			state, err := reader.GetProjectState(projectAddress)
			if err == nil {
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
		reader, err := chain.NewRPCProjectChainReader(chainRPCURL(), chainID())
		if err == nil {
			position, err := reader.GetUserPosition(projectAddress, address)
			if err == nil && position != nil {
				repo := s.repo()
				if repo.IsAvailable() {
					if indexed, idxErr := repo.GetUserPosition(projectAddress, address); idxErr == nil && indexed != nil {
						position.Points = indexed.Points
						position.ReferrerAddress = indexed.ReferrerAddress
					}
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

func (s *ProjectService) GetUserPortfolio(address string) (*models.UserPortfolioSummary, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		portfolio, err := repo.GetUserPortfolio(address)
		if err != nil {
			return nil, err
		}
		if portfolio != nil && (portfolio.ProjectCount > 0 || len(portfolio.Positions) > 0) {
			return portfolio, nil
		}
		return portfolio, nil
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetCreatedProjects(address string) (*models.CreatedProjectsSummary, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		return repo.GetCreatedProjects(address)
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetProjectHistory(projectAddress string) ([]models.ProjectHistoryItem, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.GetProjectHistory(projectAddress)
	}
	return nil, s.unavailableWithoutPersistentStore()
}

func (s *ProjectService) GetUserPledgeHistory(projectAddress string, address string, query models.PledgeHistoryQuery) ([]models.PledgeHistoryItem, error) {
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

func (s *ProjectService) GetProjectGovernance(projectAddress string, limit int) (*models.ProjectGovernanceResponse, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	repo := s.repo()
	if repo.IsAvailable() {
		resp, err := repo.GetProjectGovernance(projectAddress, limit)
		if err != nil || resp == nil {
			return resp, err
		}
		if governanceNodeTokenUnitMissing(resp.NodeTokenUnit) && chainEnabled() {
			if reader, readerErr := chain.NewRPCProjectChainReader(chainRPCURL(), chainID()); readerErr == nil {
				if nodeTokenUnit, unitErr := reader.GetNodeTokenUnit(projectAddress); unitErr == nil && !governanceNodeTokenUnitMissing(nodeTokenUnit) {
					rewrapGovernanceVotingDisplay(resp, nodeTokenUnit)
				}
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
	CurveTableAddress            string
	GraduationAdapter            string
	FOpen                        string
	MinNodeCount                 string
	DefaultNodeCount             string
	MaxNodeCount                 string
	MinNodePrice                 string
	DefaultNodePrice             string
	MaxNodePrice                 string
	MaxNodePurchaseBps           uint16
	GovernanceVotingPeriod       uint64
	GovernanceTimelock           uint64
	GraduationMinTradingDuration uint64
	GraduationNotice             uint64
	GraduationVolumeWindow       uint64
	CurveParamsHash              string
	Enabled                      bool
}

func chainEnabled() bool {
	enabled, err := web.AppConfig.Bool("chain_enabled")
	return err == nil && enabled
}

func chainRPCURL() string {
	return strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_url", ""))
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
		// 配置缺失时不允许默认为 BSC 主网(56)，防止误操作主网资产
		// 测试网固定使用 97，生产环境必须在 app.conf 中显式配置 chain_id
		panic("chain_id 未配置：请在 app.conf 中设置 chain_id（测试网 = 97）")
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
	if strings.TrimSpace(state.MinSingleBuyStable) != "" && strings.TrimSpace(state.MaxSingleBuyStable) != "" {
		return
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		if strings.TrimSpace(state.MinSingleBuyStable) == "" {
			state.MinSingleBuyStable = "1"
		}
		if strings.TrimSpace(state.MaxSingleBuyStable) == "" {
			state.MaxSingleBuyStable = "1000"
		}
		return
	}
	cfg, err := repo.GetProjectTradingConfig(projectAddress)
	if err != nil {
		if strings.TrimSpace(state.MinSingleBuyStable) == "" {
			state.MinSingleBuyStable = "1"
		}
		if strings.TrimSpace(state.MaxSingleBuyStable) == "" {
			state.MaxSingleBuyStable = "1000"
		}
		return
	}
	state.MinSingleBuyStable = defaultString(cfg.MinSingleBuyStable, "1")
	state.MaxSingleBuyStable = defaultString(cfg.MaxSingleBuyStable, "1000")
}

func (s *ProjectService) getScaleTierSnapshot(scaleTier string) models.ScaleTierSnapshot {
	cfg, _ := loadScaleTierConfig(strings.ToLower(strings.TrimSpace(scaleTier)))
	return models.ScaleTierSnapshot{
		ScaleTier: cfg.ScaleTier, CurveTableAddress: cfg.CurveTableAddress, GraduationAdapter: cfg.GraduationAdapter,
		FOpen: cfg.FOpen, MinNodeCount: cfg.MinNodeCount, DefaultNodeCount: cfg.DefaultNodeCount, MaxNodeCount: cfg.MaxNodeCount,
		MinNodePrice: cfg.MinNodePrice, DefaultNodePrice: cfg.DefaultNodePrice, MaxNodePrice: cfg.MaxNodePrice, MaxNodePurchaseBps: cfg.MaxNodePurchaseBps,
		GovernanceVotingPeriod: cfg.GovernanceVotingPeriod, GovernanceTimelock: cfg.GovernanceTimelock,
		GraduationMinTradingDuration: cfg.GraduationMinTradingDuration, GraduationNotice: cfg.GraduationNotice, GraduationVolumeWindow: cfg.GraduationVolumeWindow,
		CurveParamsHash: cfg.CurveParamsHash, Enabled: cfg.Enabled,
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

func buildCreateProjectCalldata(req models.CreateTxParamsRequest) (string, error) {
	parsedABI, err := chainabi.Platform()
	if err != nil {
		return "", err
	}
	nodePriceText := strings.TrimSpace(req.NodePrice)
	if nodePriceText == "" {
		nodePriceText = "0"
	}
	nodePrice, err := parseDecimalToWei(nodePriceText)
	if err != nil {
		return "", errors.New("invalid nodePrice")
	}
	minBuy, err := parseDecimalToWei(req.MinSingleBuy)
	if err != nil {
		return "", errors.New("invalid minSingleBuy")
	}
	maxBuy, err := parseDecimalToWei(req.MaxSingleBuy)
	if err != nil {
		return "", errors.New("invalid maxSingleBuy")
	}
	buyFee := new(big.Int).SetUint64(req.BuyFeeRatePPM)
	sellFee := new(big.Int).SetUint64(req.SellFeeRatePPM)
	profitTax := new(big.Int).SetUint64(req.ProfitTaxRatePPM)

	altToken := common.Address{}
	if strings.TrimSpace(req.AltTokenAddress) != "" {
		if !common.IsHexAddress(req.AltTokenAddress) {
			return "", errors.New("invalid altTokenAddress")
		}
		altToken = common.HexToAddress(req.AltTokenAddress)
	}
	altTokenPerNode := big.NewInt(0)
	if strings.TrimSpace(req.AltTokenPerNode) != "" {
		parsed, err := parseDecimalToWei(req.AltTokenPerNode)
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
		TokenName:        strings.TrimSpace(req.TokenName),
		TokenSymbol:      normalizeTokenSymbol(req.TokenSymbol),
		ScaleTier:        scaleTierBytes,
		NodeCount:        big.NewInt(req.NodeCount),
		NodePrice:        nodePrice,
		NodeSaleDuration: new(big.Int).SetUint64(req.NodeSaleDuration),
		AltToken:         altToken,
		AltTokenPerNode:  altTokenPerNode,
		BuyFeeRate:       buyFee,
		SellFeeRate:      sellFee,
		ProfitTaxRate:    profitTax,
		MinSingleBuy:     minBuy,
		MaxSingleBuy:     maxBuy,
		FeeFloorBps:      req.FeeFloorBps,
		FeeNodeBps:       req.FeeNodeBps,
		FeeIssuerBps:     req.FeeIssuerBps,
		FeePlatformBps:   req.FeePlatformBps,
		TaxFloorBps:      req.TaxFloorBps,
		TaxNodeBps:       req.TaxNodeBps,
		TaxIssuerBps:     req.TaxIssuerBps,
		TaxPlatformBps:   req.TaxPlatformBps,
	})
	if err != nil {
		return "", err
	}
	return "0x" + common.Bytes2Hex(payload), nil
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
	positiveAmount := func(value string, field string) (*big.Int, error) {
		parsed, parseErr := parseDecimalToWei(value)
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
		cashIn, parseErr := positiveAmount(req.CashIn, "cashIn")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		minOut := big.NewInt(0)
		if strings.TrimSpace(req.MinTokenOut) != "" {
			minOut, err = parseDecimalToWei(req.MinTokenOut)
			if err != nil || minOut.Sign() < 0 {
				return "", "", nil, errors.New("invalid minTokenOut")
			}
		}
		args["minTokenOut"] = req.MinTokenOut
		return pack("buy", cashIn, minOut)
	case "sell":
		tokenIn, parseErr := positiveAmount(req.TokenIn, "tokenIn")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		minOut := big.NewInt(0)
		if strings.TrimSpace(req.MinCashOut) != "" {
			minOut, err = parseDecimalToWei(req.MinCashOut)
			if err != nil || minOut.Sign() < 0 {
				return "", "", nil, errors.New("invalid minCashOut")
			}
		}
		args["minCashOut"] = req.MinCashOut
		return pack("sell", tokenIn, minOut)
	case "pledge_buy":
		pledgeToken, parseErr := positiveAmount(req.PledgeToken, "pledgeToken")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		buyToken, parseErr := positiveAmount(req.BuyToken, "buyToken")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		return pack("pledgeBuy", pledgeToken, buyToken)
	case "unpledge":
		amount, parseErr := positiveAmount(req.TokenAmount, "tokenAmount")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		return pack("unpledge", amount)
	case "lock_node":
		amount, parseErr := positiveAmount(req.TokenAmount, "tokenAmount")
		if parseErr != nil {
			return "", "", nil, parseErr
		}
		return pack("lockNode", amount)
	case "claim_unlocked":
		return pack("claimUnlocked")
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
		sqrtPrice, ok := new(big.Int).SetString(strings.TrimSpace(req.SqrtPriceX96), 10)
		if !ok || sqrtPrice.Sign() <= 0 {
			return "", "", nil, errors.New("invalid sqrtPriceX96")
		}
		if sqrtPrice.BitLen() > 160 {
			return "", "", nil, errors.New("sqrtPriceX96 exceeds uint160")
		}
		args["sqrtPriceX96"] = sqrtPrice.String()
		args["tickLower"] = strconv.FormatInt(int64(req.TickLower), 10)
		args["tickUpper"] = strconv.FormatInt(int64(req.TickUpper), 10)
		return pack("executeGraduation", sqrtPrice, big.NewInt(int64(req.TickLower)), big.NewInt(int64(req.TickUpper)))
	case "collect_and_distribute":
		return pack("collectAndDistribute")
	default:
		return "", "", nil, errors.New("unsupported project action")
	}
}

func parseDecimalToWei(input string) (*big.Int, error) {
	input = strings.TrimSpace(input)
	if input == "" {
		return nil, errors.New("empty decimal")
	}
	rat, ok := new(big.Rat).SetString(input)
	if !ok {
		return nil, errors.New("invalid decimal")
	}
	rat.Mul(rat, new(big.Rat).SetInt(new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil)))
	if !rat.IsInt() {
		return nil, errors.New("decimal has more than 18 places")
	}
	return rat.Num(), nil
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

func validateAltTokenConfig(address string, perNode string) error {
	address = normalizeOptionalAddress(address)
	perNode = strings.TrimSpace(perNode)
	if address == "" {
		if perNode != "" && perNode != "0" && perNode != "0.0" {
			return errors.New("altTokenPerNode requires altTokenAddress")
		}
		return nil
	}
	if !common.IsHexAddress(address) {
		return errors.New("invalid altTokenAddress")
	}
	value, err := decimalStringToFloat(defaultString(perNode, "0"))
	if err != nil {
		return errors.New("invalid altTokenPerNode")
	}
	if value <= 0 {
		return errors.New("altTokenPerNode must be positive when altTokenAddress is set")
	}
	return nil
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
	for i := range resp.Proposals {
		resp.Proposals[i].ForVotesDisplay = displayVotingPowerWithUnit(resp.Proposals[i].ForVotes, nodeTokenUnit)
		resp.Proposals[i].AgainstVotesDisplay = displayVotingPowerWithUnit(resp.Proposals[i].AgainstVotes, nodeTokenUnit)
		resp.Proposals[i].ForVotes = resp.Proposals[i].ForVotesDisplay
		resp.Proposals[i].AgainstVotes = resp.Proposals[i].AgainstVotesDisplay
		for j := range resp.Proposals[i].Votes {
			resp.Proposals[i].Votes[j].WeightDisplay = displayVotingPowerWithUnit(resp.Proposals[i].Votes[j].Weight, nodeTokenUnit)
			resp.Proposals[i].Votes[j].Weight = resp.Proposals[i].Votes[j].WeightDisplay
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
