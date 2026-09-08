package services

import (
	"context"
	"errors"
	"math/big"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

func (s *AdminService) GetMultisigOverview(limit int, offset int) (*models.AdminMultisigResponse, error) {
	contract := strings.ToLower(strings.TrimSpace(web.AppConfig.DefaultString("platform_multisig_contract", "")))
	if !common.IsHexAddress(contract) {
		return nil, errors.New("platform_multisig_contract is not configured")
	}
	client, err := chain.GetSharedClient(strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_url", "")), chainID())
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	ab, err := chainabi.Multisig()
	if err != nil {
		return nil, err
	}
	block, err := chain.LatestBlockNumber(ctx, client)
	if err != nil {
		return nil, err
	}
	methods := []string{"getSigners", "threshold", "configVersion", "revenueRecipient"}
	target := common.HexToAddress(contract)
	calls := make([]chain.ContractCall, len(methods))
	for index, method := range methods {
		data, packErr := ab.Pack(method)
		if packErr != nil {
			return nil, packErr
		}
		calls[index] = chain.ContractCall{Target: target, Data: data}
	}
	results, err := chain.BatchContractCalls(ctx, client, chainID(), new(big.Int).SetUint64(block), calls)
	if err != nil {
		return nil, err
	}
	for index, method := range methods {
		if results[index].Err != nil {
			return nil, errors.New("cannot read multisig " + method + ": " + results[index].Err.Error())
		}
	}
	signerValues, err := ab.Unpack("getSigners", results[0].Data)
	if err != nil {
		return nil, err
	}
	thresholdValues, err := ab.Unpack("threshold", results[1].Data)
	if err != nil {
		return nil, err
	}
	configVersionValues, err := ab.Unpack("configVersion", results[2].Data)
	if err != nil {
		return nil, err
	}
	revenueRecipientValues, err := ab.Unpack("revenueRecipient", results[3].Data)
	if err != nil {
		return nil, err
	}
	signerAddresses, _ := signerValues[0].([]common.Address)
	signers := make([]string, 0, len(signerAddresses))
	for _, signer := range signerAddresses {
		signers = append(signers, strings.ToLower(signer.Hex()))
	}
	threshold := thresholdValues[0].(*big.Int).Uint64()
	configVersion := configVersionValues[0].(*big.Int).Uint64()
	revenueRecipient, ok := revenueRecipientValues[0].(common.Address)
	if !ok || revenueRecipient == (common.Address{}) {
		return nil, errors.New("multisig revenueRecipient is invalid")
	}
	limit, offset = normalizePage(limit, offset, 30, 200)
	page := models.NewPagedResponse([]models.MultisigTransactionItem{}, 0, limit, offset)
	repo := s.repo()
	revenue := models.PlatformRevenueSummary{
		CreationFeeStable: "0", ForwardedFeeStable: "0", ForwardedTaxStable: "0",
		ForwardedRevenueStable: "0", TotalPlatformIncomeStable: "0",
		StableTokenAddress: chainStableToken(), StableTokenSymbol: protocolStableSymbol(), StableTokenDecimals: uint8(protocolStableDecimals()),
	}
	if repo.IsAvailable() {
		page, err = repo.ListMultisigTransactions(contract, limit, offset)
		if err != nil {
			return nil, err
		}
		feeRaw, taxRaw, creationFee, totalsErr := repo.PlatformRevenueTotals(contract)
		if totalsErr != nil {
			return nil, totalsErr
		}
		feeValue, feeOK := new(big.Int).SetString(feeRaw, 10)
		taxValue, taxOK := new(big.Int).SetString(taxRaw, 10)
		if !feeOK || !taxOK {
			return nil, errors.New("indexed platform revenue totals are invalid")
		}
		revenue.CreationFeeStable = creationFee
		revenue.ForwardedFeeStable = formatDecimalUnits(feeValue, protocolStableDecimals())
		revenue.ForwardedTaxStable = formatDecimalUnits(taxValue, protocolStableDecimals())
		revenue.ForwardedRevenueStable = decimalAdd(revenue.ForwardedFeeStable, revenue.ForwardedTaxStable)
		revenue.TotalPlatformIncomeStable = decimalAdd(revenue.CreationFeeStable, revenue.ForwardedRevenueStable)
	}
	return &models.AdminMultisigResponse{
		Policy:         models.MultisigPolicy{ContractAddress: contract, RevenueRecipient: strings.ToLower(revenueRecipient.Hex()), Signers: signers, Threshold: threshold, ConfigVersion: configVersion},
		Revenue:        revenue,
		Items:          page.Items,
		Total:          page.Total,
		Limit:          page.Limit,
		Offset:         page.Offset,
		PaginationMeta: models.NewPaginationMeta(page.Total, page.Limit, page.Offset),
		SnapshotBlock:  block,
	}, nil
}

func (s *AdminService) GetLPRevenueCollections(keyword string, limit, offset int) (*models.PagedResponse[models.LPRevenueCollectionItem], error) {
	limit, offset = normalizePage(limit, offset, 20, 50)
	page, err := repositories.NewProjectRepository(app.Store()).ListProjectsPage(keyword, "graduated", limit, offset)
	if err != nil {
		return nil, err
	}
	projectService := NewProjectService()
	items := make([]models.LPRevenueCollectionItem, 0, len(page.Items))
	for _, project := range page.Items {
		preview, previewErr := projectService.PreviewLPFeeCollection(project.ProjectAddress)
		if previewErr != nil {
			preview = &models.LPFeeCollectPreview{
				CanCollect: false, ProjectTokenAddress: project.ProjectAddress, ProjectTokenSymbol: project.TokenSymbol,
				StableTokenAddress: chainStableToken(), StableTokenSymbol: protocolStableSymbol(), StableTokenDecimals: uint8(protocolStableDecimals()),
				DataSource: "chain_error", UnavailableReason: previewErr.Error(),
			}
		}
		items = append(items, models.LPRevenueCollectionItem{
			ProjectAddress: project.ProjectAddress, TokenName: project.TokenName, TokenSymbol: project.TokenSymbol,
			ProjectState: project.State, CollectPreview: preview,
		})
	}
	return models.NewPagedResponse(items, page.Total, limit, offset), nil
}

func (s *AdminService) GetPlatformRevenueHistory(query models.PlatformRevenueHistoryQuery) (*models.PagedResponse[models.PlatformRevenueHistoryItem], error) {
	overview, err := s.GetMultisigOverview(1, 0)
	if err != nil {
		return nil, err
	}
	query.MultisigAddress = overview.Policy.ContractAddress
	if query.ProjectAddress != "" && !common.IsHexAddress(query.ProjectAddress) {
		return nil, errors.New("projectAddress must be a valid EVM address")
	}
	if query.RecipientAddress != "" && !common.IsHexAddress(query.RecipientAddress) {
		return nil, errors.New("recipientAddress must be a valid EVM address")
	}
	if query.TxHash != "" && (len(strings.TrimSpace(query.TxHash)) != 66 || !strings.HasPrefix(strings.ToLower(strings.TrimSpace(query.TxHash)), "0x")) {
		return nil, errors.New("txHash must be a 32-byte hex transaction hash")
	}
	page, err := s.repo().ListPlatformRevenueHistory(query)
	if err != nil {
		return nil, err
	}
	for index := range page.Items {
		item := &page.Items[index]
		switch item.RevenueTypeCode {
		case 1:
			item.RevenueType = "fees"
		case 2:
			item.RevenueType = "taxes"
		}
		if item.RecordType == "forward" {
			value, ok := new(big.Int).SetString(defaultString(item.AmountRaw, "0"), 10)
			if !ok {
				return nil, errors.New("indexed platform revenue amount is invalid")
			}
			item.AmountStable = formatDecimalUnits(value, protocolStableDecimals())
		}
	}
	return page, nil
}

func (s *AdminService) BuildMultisigTxParams(userAddress string, req models.MultisigTxParamsRequest) (*models.MultisigTxParamsResponse, error) {
	overview, err := s.GetMultisigOverview(1, 0)
	if err != nil {
		return nil, err
	}
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	isSigner := false
	for _, signer := range overview.Policy.Signers {
		if strings.EqualFold(signer, userAddress) {
			isSigner = true
			break
		}
	}
	if !isSigner {
		return nil, errors.New("authenticated wallet is not a multisig signer")
	}
	ab, err := chainabi.Multisig()
	if err != nil {
		return nil, err
	}
	action := strings.ToLower(strings.TrimSpace(req.Action))
	args := map[string]string{}
	var data []byte
	var revenueClaims []models.PlatformRevenueClaimPreview
	packSelfCall := func(method string, values ...interface{}) error {
		inner, packErr := ab.Pack(method, values...)
		if packErr != nil {
			return packErr
		}
		data, packErr = ab.Pack("submit", common.HexToAddress(overview.Policy.ContractAddress), big.NewInt(0), inner)
		if packErr == nil {
			args["nestedMethod"] = method
			args["nestedCalldata"] = "0x" + common.Bytes2Hex(inner)
		}
		return packErr
	}
	switch action {
	case "submit":
		if !common.IsHexAddress(req.Target) {
			return nil, errors.New("target must be a valid EVM address")
		}
		value, ok := new(big.Int).SetString(strings.TrimSpace(req.Value), 10)
		if !ok || value.Sign() < 0 {
			return nil, errors.New("value must be a non-negative integer string")
		}
		payload := common.FromHex(req.Calldata)
		if len(payload) == 0 && req.Calldata != "0x" {
			return nil, errors.New("calldata must be hex")
		}
		data, err = ab.Pack("submit", common.HexToAddress(req.Target), value, payload)
		args = map[string]string{"target": strings.ToLower(req.Target), "value": value.String(), "calldata": "0x" + common.Bytes2Hex(payload)}
	case "approve", "execute":
		data, err = ab.Pack(action, new(big.Int).SetUint64(req.TransactionID))
		args["transactionId"] = new(big.Int).SetUint64(req.TransactionID).String()
	case "add_signer", "remove_signer":
		if !common.IsHexAddress(req.Signer) || strings.EqualFold(req.Signer, zeroHexAddress) {
			return nil, errors.New("signer must be a non-zero EVM address")
		}
		method := map[string]string{"add_signer": "addSigner", "remove_signer": "removeSigner"}[action]
		err = packSelfCall(method, common.HexToAddress(req.Signer))
		args["signer"] = strings.ToLower(req.Signer)
	case "replace_signer":
		if !common.IsHexAddress(req.OldSigner) || !common.IsHexAddress(req.NewSigner) || strings.EqualFold(req.NewSigner, zeroHexAddress) {
			return nil, errors.New("oldSigner and newSigner must be valid non-zero EVM addresses")
		}
		err = packSelfCall("replaceSigner", common.HexToAddress(req.OldSigner), common.HexToAddress(req.NewSigner))
		args["oldSigner"] = strings.ToLower(req.OldSigner)
		args["newSigner"] = strings.ToLower(req.NewSigner)
	case "update_threshold":
		if req.NewThreshold == 0 {
			return nil, errors.New("newThreshold must be positive")
		}
		err = packSelfCall("updateThreshold", new(big.Int).SetUint64(req.NewThreshold))
		args["newThreshold"] = new(big.Int).SetUint64(req.NewThreshold).String()
	case "batch_claim_platform_revenue":
		claims, previews, readErr := readPlatformRevenueClaims(overview.Policy.ContractAddress, req.RevenueClaims, overview.SnapshotBlock, true)
		if readErr != nil {
			return nil, readErr
		}
		err = packSelfCall("batchClaimPlatformRevenue", claims)
		args["claimCount"] = new(big.Int).SetUint64(uint64(len(claims))).String()
		revenueClaims = previews
	default:
		return nil, errors.New("unsupported multisig action")
	}
	if err != nil {
		return nil, err
	}
	calldata := "0x" + common.Bytes2Hex(data)
	preflight, err := evaluateTxPreflight(userAddress, overview.Policy.ContractAddress, calldata, nil, nil)
	if err != nil {
		return nil, err
	}
	method := action
	if strings.Contains(action, "signer") || action == "update_threshold" || action == "batch_claim_platform_revenue" {
		method = "submit"
	}
	return &models.MultisigTxParamsResponse{Target: overview.Policy.ContractAddress, Method: method, Calldata: calldata, Value: "0", ChainID: chainID(), Args: args, RequiredApprovals: []models.RequiredApproval{}, BalanceChecks: []models.BalanceCheck{}, Warnings: []string{}, SnapshotBlock: overview.SnapshotBlock, Preflight: preflight, RevenueClaims: revenueClaims}, nil
}

type platformRevenueClaimABI struct {
	Project    common.Address
	ClaimFees  bool
	ClaimTaxes bool
}

func readPlatformRevenueClaims(multisigAddress string, requests []models.PlatformRevenueClaimRequest, blockNumber uint64, rejectZero bool) ([]platformRevenueClaimABI, []models.PlatformRevenueClaimPreview, error) {
	if len(requests) == 0 || len(requests) > 32 {
		return nil, nil, errors.New("revenueClaims must contain between 1 and 32 projects")
	}
	if !common.IsHexAddress(multisigAddress) || blockNumber == 0 {
		return nil, nil, errors.New("multisig claim snapshot is unavailable")
	}
	projectABI, err := chainabi.Project()
	if err != nil {
		return nil, nil, err
	}
	client, err := chain.GetSharedClient(strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_url", "")), chainID())
	if err != nil {
		return nil, nil, err
	}
	type claimPlan struct {
		request models.PlatformRevenueClaimRequest
		project common.Address
	}
	plans := make([]claimPlan, 0, len(requests))
	calls := make([]chain.ContractCall, 0, len(requests)*2)
	seen := make(map[common.Address]struct{}, len(requests))
	beneficiary := common.HexToAddress(multisigAddress)
	for _, request := range requests {
		if !common.IsHexAddress(request.Project) || common.HexToAddress(request.Project) == (common.Address{}) {
			return nil, nil, errors.New("each revenue claim project must be a non-zero EVM address")
		}
		if !request.ClaimFees && !request.ClaimTaxes {
			return nil, nil, errors.New("each revenue claim must select claimFees, claimTaxes, or both")
		}
		project := common.HexToAddress(request.Project)
		if _, duplicated := seen[project]; duplicated {
			return nil, nil, errors.New("revenueClaims contains a duplicate project")
		}
		seen[project] = struct{}{}
		feeData, packErr := projectABI.Pack("claimableFees", beneficiary)
		if packErr != nil {
			return nil, nil, packErr
		}
		taxData, packErr := projectABI.Pack("claimableTaxes", beneficiary)
		if packErr != nil {
			return nil, nil, packErr
		}
		calls = append(calls, chain.ContractCall{Target: project, Data: feeData}, chain.ContractCall{Target: project, Data: taxData})
		plans = append(plans, claimPlan{request: request, project: project})
	}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	results, err := chain.BatchContractCalls(ctx, client, chainID(), new(big.Int).SetUint64(blockNumber), calls)
	if err != nil {
		return nil, nil, err
	}
	claims := make([]platformRevenueClaimABI, 0, len(plans))
	previews := make([]models.PlatformRevenueClaimPreview, 0, len(plans))
	for index, plan := range plans {
		fee, unpackErr := unpackRevenueClaimable(projectABI, "claimableFees", results[index*2])
		if unpackErr != nil {
			return nil, nil, errors.New("cannot read platform fee revenue for " + strings.ToLower(plan.project.Hex()) + ": " + unpackErr.Error())
		}
		tax, unpackErr := unpackRevenueClaimable(projectABI, "claimableTaxes", results[index*2+1])
		if unpackErr != nil {
			return nil, nil, errors.New("cannot read platform tax revenue for " + strings.ToLower(plan.project.Hex()) + ": " + unpackErr.Error())
		}
		if rejectZero && ((plan.request.ClaimFees && fee.Sign() == 0) || (plan.request.ClaimTaxes && tax.Sign() == 0)) {
			return nil, nil, errors.New("selected platform revenue is zero for " + strings.ToLower(plan.project.Hex()))
		}
		claims = append(claims, platformRevenueClaimABI{Project: plan.project, ClaimFees: plan.request.ClaimFees, ClaimTaxes: plan.request.ClaimTaxes})
		previews = append(previews, models.PlatformRevenueClaimPreview{
			Project: strings.ToLower(plan.project.Hex()), ClaimFees: plan.request.ClaimFees, ClaimTaxes: plan.request.ClaimTaxes,
			ClaimableFeeStable: formatDecimalUnits(fee, protocolStableDecimals()), ClaimableTaxStable: formatDecimalUnits(tax, protocolStableDecimals()),
		})
	}
	return claims, previews, nil
}

func (s *AdminService) GetPlatformRevenueClaimables(limit, offset int) (*models.PagedResponse[models.PlatformRevenueProjectItem], error) {
	limit, offset = normalizePage(limit, offset, 30, 100)
	projectRepo := repositories.NewProjectRepository(app.Store())
	page, err := projectRepo.ListProjectsPage("", "", limit, offset)
	if err != nil {
		return nil, err
	}
	if len(page.Items) == 0 {
		return models.NewPagedResponse([]models.PlatformRevenueProjectItem{}, page.Total, limit, offset), nil
	}
	overview, err := s.GetMultisigOverview(1, 0)
	if err != nil {
		return nil, err
	}
	requests := make([]models.PlatformRevenueClaimRequest, 0, len(page.Items))
	for _, project := range page.Items {
		requests = append(requests, models.PlatformRevenueClaimRequest{Project: project.ProjectAddress, ClaimFees: true, ClaimTaxes: true})
	}
	_, previews, err := readPlatformRevenueClaims(overview.Policy.ContractAddress, requests, overview.SnapshotBlock, false)
	if err != nil {
		return nil, err
	}
	items := make([]models.PlatformRevenueProjectItem, 0, len(page.Items))
	for index, project := range page.Items {
		items = append(items, models.PlatformRevenueProjectItem{
			ProjectAddress: project.ProjectAddress, TokenName: project.TokenName, TokenSymbol: project.TokenSymbol, ProjectState: project.State,
			ClaimableFeeStable: previews[index].ClaimableFeeStable, ClaimableTaxStable: previews[index].ClaimableTaxStable,
			ClaimableTotalStable: decimalAdd(previews[index].ClaimableFeeStable, previews[index].ClaimableTaxStable),
		})
	}
	return models.NewPagedResponse(items, page.Total, limit, offset), nil
}

func unpackRevenueClaimable(projectABI abi.ABI, method string, result chain.ContractCallResult) (*big.Int, error) {
	if result.Err != nil {
		return nil, result.Err
	}
	values, err := projectABI.Unpack(method, result.Data)
	if err != nil || len(values) != 1 {
		if err == nil {
			err = errors.New("unexpected claimable response")
		}
		return nil, err
	}
	value, ok := values[0].(*big.Int)
	if !ok || value == nil || value.Sign() < 0 {
		return nil, errors.New("invalid claimable amount")
	}
	return value, nil
}

func multisigAddressPtr(value common.Address) *common.Address { return &value }
