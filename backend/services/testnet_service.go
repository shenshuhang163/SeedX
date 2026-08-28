package services

import (
	"context"
	"encoding/json"
	"math/big"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/beego/beego/v2/server/web"

	"seedx-launchpad/backend/chain"
	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type TestnetService struct {
	projectService *ProjectService
	repo           *repositories.TestnetRepository
}

func NewTestnetService() *TestnetService {
	return &TestnetService{
		projectService: NewProjectService(),
		repo:           repositories.NewTestnetRepository(app.Store()),
	}
}

func (s *TestnetService) Overview() (*models.TestnetOverviewResponse, error) {
	deployment := readDeploymentSummary()
	projects := []models.ProjectListItem{}
	if s.repo.IsAvailable() {
		projects, _ = s.repo.ListRecentProjects(8)
	} else {
		projects, _ = s.projectService.ListProjects()
	}
	var latest *models.ProjectListItem
	if deployment.LatestProjectAddress != "" {
		for _, project := range projects {
			if strings.EqualFold(project.ProjectAddress, deployment.LatestProjectAddress) {
				copy := project
				latest = &copy
				break
			}
		}
	}
	if latest == nil && len(projects) > 0 {
		copy := projects[0]
		latest = &copy
		deployment.LatestProjectAddress = copy.ProjectAddress
		deployment.LatestProjectSymbol = copy.TokenSymbol
	}

	stats := models.TestnetStats{}
	worker := models.WorkerRunSummary{Status: "unavailable"}
	smoke := models.SmokeRunSummary{Status: "not_started"}
	publicRPCURL := ""
	if canonicalDeployment, err := loadCanonicalDeployment(); err == nil {
		publicRPCURL = strings.TrimSpace(canonicalDeployment.Network.RPC)
	}
	rpc := models.RPCHealthSummary{
		Status: "not_sampled",
		RPCURL: publicRPCURL,
	}
	if s.repo.IsAvailable() {
		if value, err := s.repo.GetStats(); err == nil {
			stats = value
		}
		if value, err := s.repo.GetLatestWorkerRun(); err == nil {
			worker = value
		}
		if runs, err := s.repo.ListSmokeRuns(1, 0); err == nil && len(runs.Items) > 0 {
			smoke = runs.Items[0]
		}
		if value, err := s.repo.LatestRPCHealth(); err == nil && value.Status != "not_sampled" {
			value.RPCURL = publicRPCURL
			rpc = value
		}
	}
	worker.ConfirmationWindow = configuredConfirmationWindow()
	if worker.RunID == "" && worker.LastRunAt != "" {
		worker.RunID = "latest"
	}

	indexing := models.ProjectIndexingStatus{Status: "not_started"}
	recentEvents := []models.ProjectHistoryItem{}
	if deployment.LatestProjectAddress != "" {
		if value, err := s.projectService.GetProjectIndexingStatus(deployment.LatestProjectAddress); err == nil && value != nil {
			indexing = *value
		}
		if value, err := s.projectService.GetProjectHistory(deployment.LatestProjectAddress, models.ProjectHistoryQuery{Limit: 12}); err == nil && value != nil {
			if len(value.Items) > 12 {
				recentEvents = value.Items[:12]
			} else {
				recentEvents = value.Items
			}
		}
	}

	notes := []string{}
	if rpcStatusNeedsWarning(rpc.Status) {
		notes = append(notes, "RPC is not healthy; testnet reads or writes may need retry.")
	}
	if indexing.Status != "healthy" && deployment.LatestProjectAddress != "" {
		notes = append(notes, "Latest project indexing is not healthy; run worker or wait for backend indexing.")
	}
	if web.AppConfig.DefaultString("walletconnect_project_id", "") == "" {
		notes = append(notes, "WalletConnect project id is not configured; injected wallets remain the testnet default.")
	}

	return &models.TestnetOverviewResponse{
		Network:          "ethereumSepolia",
		ChainID:          chainID(),
		Deployment:       deployment,
		Stats:            stats,
		Indexing:         indexing,
		Worker:           worker,
		Smoke:            smoke,
		RPC:              rpc,
		LatestProject:    latest,
		RecentProjects:   projects,
		RecentEvents:     recentEvents,
		OperationalNotes: notes,
	}, nil
}

func rpcStatusNeedsWarning(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "error", "unconfigured":
		return true
	default:
		return false
	}
}

func (s *TestnetService) ProjectRuntime(projectAddress string, userAddress string) (*models.ProjectRuntimeResponse, error) {
	project, err := s.projectService.GetProject(projectAddress)
	if err != nil {
		return nil, err
	}
	indexing, _ := s.projectService.GetProjectIndexingStatus(projectAddress)
	pool, _ := s.ProjectPool(projectAddress)
	governance, _ := s.ProjectGovernanceSummary(projectAddress, userAddress)
	events := []models.ProjectHistoryItem{}
	if page, err := s.projectService.GetProjectHistory(projectAddress, models.ProjectHistoryQuery{Limit: 20}); err == nil && page != nil {
		events = page.Items
	}
	if len(events) > 20 {
		events = events[:20]
	}
	var userPosition *models.UserPosition
	if strings.TrimSpace(userAddress) != "" {
		userPosition, _ = s.projectService.GetUserPosition(projectAddress, userAddress)
	}
	if indexing == nil {
		indexing = &models.ProjectIndexingStatus{ProjectAddress: strings.ToLower(projectAddress), Status: "not_started"}
	}
	if pool == nil {
		pool = &models.ProjectPoolResponse{ProjectAddress: strings.ToLower(projectAddress), DataSource: "unavailable"}
	}
	if governance == nil {
		governance = &models.ProjectGovernanceSummary{ProjectAddress: strings.ToLower(projectAddress)}
	}
	market := NewMarketService()
	fees, feesErr := NewQuoteService().ProjectFees(projectAddress)
	if feesErr != nil {
		return nil, feesErr
	}
	return &models.ProjectRuntimeResponse{
		Project:        *project,
		Indexing:       *indexing,
		Pool:           *pool,
		Governance:     *governance,
		Fees:           *fees,
		IncomeSummary:  market.ProjectFeeIncomeSummary(projectAddress),
		OperationStats: market.OperationStats(projectAddress),
		UserPosition:   userPosition,
		RecentEvents:   events,
	}, nil
}

func (s *TestnetService) ProjectPool(projectAddress string) (*models.ProjectPoolResponse, error) {
	state, err := s.projectService.GetOnChainState(projectAddress)
	if err != nil {
		return nil, err
	}
	collectPreview, previewErr := s.projectService.PreviewLPFeeCollection(projectAddress)
	if previewErr != nil {
		collectPreview = &models.LPFeeCollectPreview{
			CanCollect:          false,
			StableFees:          "0",
			StableFeesWei:       "0",
			TokenFees:           "0",
			TokenFeesWei:        "0",
			StableTokenAddress:  strings.ToLower(state.StableToken),
			ProjectTokenAddress: strings.ToLower(projectAddress),
			SnapshotBlock:       state.BlockNumber,
			DataSource:          "unavailable",
			UnavailableReason:   "live external pool fee preview is unavailable",
		}
	}
	announcements := []models.GraduationAnnouncement{}
	var uniswapV4Position *models.ExternalPoolPosition
	graylistRepo := repositories.NewGraylistRepository(app.Store())
	if graylistRepo.IsAvailable() {
		if items, annErr := graylistRepo.ListGraduationAnnouncements(projectAddress, 10); annErr == nil && items != nil {
			announcements = items
		}
		uniswapV4Position, _ = graylistRepo.GetExternalPoolPosition(projectAddress)
	}
	events := []models.ProjectHistoryItem{}
	if page, err := s.projectService.GetProjectHistory(projectAddress, models.ProjectHistoryQuery{Limit: 20}); err == nil && page != nil {
		events = page.Items
	}
	poolEvents := make([]models.ProjectHistoryItem, 0, 8)
	for _, event := range events {
		if event.EventType == "GraduationAnnounced" || event.EventType == "GraduationExecuted" || event.EventType == "LPFeeDistributed" {
			poolEvents = append(poolEvents, event)
		}
		if len(poolEvents) >= 8 {
			break
		}
	}
	executeAt := uint64(0)
	if state.GraduationAnnounceTime > 0 && state.GraduationAnnounceDelay > 0 {
		executeAt = state.GraduationAnnounceTime + state.GraduationAnnounceDelay
	}
	return &models.ProjectPoolResponse{
		ProjectAddress:         strings.ToLower(projectAddress),
		GraduatedPoolID:        state.GraduatedPoolID,
		GraduationAdapter:      state.GraduationAdapter,
		GraduationHookOrLock:   state.GraduationHookOrLock,
		GraduationAnnounceTime: state.GraduationAnnounceTime,
		GraduationExecuteAt:    executeAt,
		GraduationNotice:       state.GraduationAnnounceDelay,
		LPNodeBps:              state.LPFeeNodeBps,
		LPCreatorBps:           state.LPFeeCreatorBps,
		LPPlatformBps:          state.LPFeePlatformBps,
		GraduatedAt:            state.GraduatedAt,
		BlockNumber:            state.BlockNumber,
		DataSource:             state.DataSource,
		RecentAnnouncements:    announcements,
		RecentPoolEvents:       poolEvents,
		UniswapV4Position:      uniswapV4Position,
		CollectPreview:         collectPreview,
	}, nil
}

func (s *TestnetService) ProjectGovernanceSummary(projectAddress string, userAddress string) (*models.ProjectGovernanceSummary, error) {
	resp, err := s.projectService.GetProjectGovernance(projectAddress, 100, 0)
	if err != nil {
		return nil, err
	}
	state, _ := s.projectService.GetOnChainState(projectAddress)
	summary := &models.ProjectGovernanceSummary{
		ProjectAddress:      strings.ToLower(projectAddress),
		ProposalCount:       resp.ProposalCount,
		CurrentUser:         strings.ToLower(strings.TrimSpace(userAddress)),
		AllowedParamIDs:     append([]uint8{}, resp.AllowedParamIDs...),
		RecommendedParamIDs: append([]uint8{}, resp.RecommendedParamIDs...),
		UnavailableParamIDs: append([]uint8{}, resp.UnavailableParamIDs...),
		Proposals:           resp.Items,
	}
	if state != nil {
		summary.TotalVotingPower = state.TotalVotingPower
		summary.TotalVotingPowerDisplay = summary.TotalVotingPower
		summary.NextProposalID = state.NextProposalID
	}
	for _, proposal := range resp.Items {
		if proposal.Status == "active" {
			summary.ActiveCount++
		}
		if proposal.Status == "executed" {
			summary.ExecutedCount++
		}
	}
	if summary.CurrentUser == "" {
		summary.CanProposeReason = "authenticated wallet is required"
	} else {
		if position, err := s.projectService.GetUserPosition(projectAddress, summary.CurrentUser); err == nil && position != nil {
			stateAllowsProposal := state != nil && (strings.EqualFold(state.ProjectState, "trading") || strings.EqualFold(state.ProjectState, "graduated"))
			hasAvailableParam := len(summary.AllowedParamIDs) > len(summary.UnavailableParamIDs)
			summary.CurrentUserCanPropose = position.IsFullNode && stateAllowsProposal && hasAvailableParam
			summary.CurrentUserVotingPower = position.VotingPower
			summary.CurrentUserVotingPowerDisplay = position.VotingPower
			if !position.IsFullNode {
				summary.CanProposeReason = "only full nodes can create proposals"
			} else if !hasAvailableParam {
				summary.CanProposeReason = "every allowed parameter already has an open proposal"
			} else if summary.CurrentUserCanPropose {
				summary.CanProposeReason = "eligible; exclude unavailableParamIds when choosing a proposal category"
			}
		}
	}
	if state != nil && !strings.EqualFold(state.ProjectState, "trading") && !strings.EqualFold(state.ProjectState, "graduated") {
		summary.CurrentUserCanPropose = false
		summary.CanProposeReason = "only trading or graduated projects can create proposals"
	}
	return summary, nil
}

func displayVotingPower(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "0"
	}
	if strings.Contains(raw, ".") {
		raw = strings.TrimRight(strings.TrimRight(raw, "0"), ".")
	}
	if raw == "" {
		return "0"
	}
	return raw
}

func displayVotingPowerWithUnit(raw string, nodeTokenUnit string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "0"
	}
	unitVal := strings.TrimSpace(nodeTokenUnit)
	if unitVal == "" || unitVal == "0" {
		return displayVotingPower(raw)
	}

	normalize := func(v string) string {
		v = strings.TrimSpace(v)
		if v == "" || v == "-" {
			return "0"
		}
		return v
	}

	unitRat, ok := new(big.Rat).SetString(normalize(unitVal))
	if !ok || unitRat.Sign() <= 0 {
		return displayVotingPower(raw)
	}
	valRat, ok := new(big.Rat).SetString(normalize(raw))
	if !ok {
		return "0"
	}
	res := new(big.Rat).Quo(valRat, unitRat)
	out := res.FloatString(4)
	if strings.Contains(out, ".") {
		out = strings.TrimRight(strings.TrimRight(out, "0"), ".")
	}
	if out == "" {
		return "0"
	}
	return out
}

func (s *TestnetService) AdminProjectFull(projectAddress string) (*models.AdminProjectFullView, error) {
	var (
		runtime       *models.ProjectRuntimeResponse
		runtimeErr    error
		klineHealth   *models.KlineHealthResponse
		reconcile     *models.ProjectReconcileResponse
		fees          *models.ProjectFeesResponse
		feeLedger     []models.FeeIncomeLedgerItem
		opLedger      []models.OperationLedgerItem
		incomeRecords []models.TreasuryIncomeRecord
		auditLogs     []models.AdminActionAuditLog
		wg            sync.WaitGroup
	)
	wg.Add(8)
	go func() {
		defer wg.Done()
		runtime, runtimeErr = s.ProjectRuntime(projectAddress, "")
	}()
	go func() {
		defer wg.Done()
		klineHealth, _ = NewKlineService().GetKlineHealth(projectAddress)
	}()
	go func() {
		defer wg.Done()
		reconcile, _ = s.ProjectReconcile(projectAddress)
	}()
	go func() {
		defer wg.Done()
		fees, _ = NewQuoteService().ProjectFees(projectAddress)
	}()
	go func() {
		defer wg.Done()
		if page, err := NewMarketService().FeeIncomeLedger(models.FeeIncomeLedgerQuery{ProjectAddress: projectAddress, Limit: 20}); err == nil && page != nil {
			feeLedger = page.Items
		}
	}()
	go func() {
		defer wg.Done()
		if page, err := NewMarketService().OperationLedger(models.OperationLedgerQuery{ProjectAddress: projectAddress, Limit: 20}); err == nil && page != nil {
			opLedger = page.Items
		}
	}()
	go func() {
		defer wg.Done()
		if page, err := s.TreasuryIncomeRecords(projectAddress, "", 20, 0); err == nil && page != nil {
			incomeRecords = page.Items
		}
	}()
	go func() {
		defer wg.Done()
		if page, err := repositories.NewAdminRepository(app.Store()).ListAdminActionAuditLogs("", "", 20, 0); err == nil && page != nil {
			auditLogs = page.Items
		}
	}()
	wg.Wait()
	if runtimeErr != nil {
		return nil, runtimeErr
	}
	if klineHealth == nil {
		klineHealth = &models.KlineHealthResponse{ProjectAddress: strings.ToLower(projectAddress), Status: "unavailable"}
	}
	if reconcile == nil {
		reconcile = &models.ProjectReconcileResponse{ProjectAddress: strings.ToLower(projectAddress), Status: "unavailable"}
	}
	if fees == nil {
		fees = &models.ProjectFeesResponse{ProjectAddress: strings.ToLower(projectAddress)}
	}
	if incomeRecords == nil {
		incomeRecords = []models.TreasuryIncomeRecord{}
	}
	if auditLogs == nil {
		auditLogs = []models.AdminActionAuditLog{}
	}
	if feeLedger == nil {
		feeLedger = []models.FeeIncomeLedgerItem{}
	}
	if opLedger == nil {
		opLedger = []models.OperationLedgerItem{}
	}
	flags := []string{}
	if uint32(fees.FeeFloorBps)+uint32(fees.FeeNodeBps)+uint32(fees.FeeIssuerBps)+uint32(fees.FeePlatformBps) != 10000 {
		flags = append(flags, "invalid_fee_split")
	}
	return &models.AdminProjectFullView{
		Runtime:          *runtime,
		KlineHealth:      *klineHealth,
		Reconcile:        *reconcile,
		Fees:             *fees,
		FeeIncomeLedger:  feeLedger,
		OperationLedger:  opLedger,
		IncomeRecords:    incomeRecords,
		AuditLogs:        auditLogs,
		OperationalFlags: flags,
	}, nil
}

func (s *TestnetService) ProjectReconcile(projectAddress string) (*models.ProjectReconcileResponse, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	out := &models.ProjectReconcileResponse{
		ProjectAddress:    projectAddress,
		Status:            "unavailable",
		DataSource:        "chain_vs_mysql",
		Differences:       []models.ReconcileDiff{},
		ChainState:        map[string]string{},
		IndexedState:      map[string]string{},
		RecommendedAction: "enable chain rpc and mysql indexing",
	}
	indexed, indexedErr := s.projectService.GetOnChainState(projectAddress)
	if indexedErr == nil && indexed != nil {
		out.IndexedState = reconcileStateMap(*indexed)
	}
	if !chainEnabled() || strings.TrimSpace(chainRPCURL()) == "" {
		if indexedErr == nil {
			out.Status = "chain_unavailable"
			out.RecommendedAction = "configure chain rpc for reconcile"
		}
		return out, nil
	}
	reader, err := chain.NewRPCProjectChainReader(chainRPCURL(), chainID(), chainUniswapV4StateView())
	if err != nil {
		return out, nil
	}
	chainState, err := reader.GetProjectState(projectAddress)
	if err != nil {
		return out, nil
	}
	out.ChainState = reconcileStateMap(*chainState)
	if indexedErr != nil || indexed == nil {
		out.Status = "index_unavailable"
		out.RecommendedAction = "run worker and snapshot sync"
		return out, nil
	}
	for _, field := range []string{"projectState", "currentPrice", "floorPrice", "supplyTotal", "supplyPledged", "floorPool", "reserveCash"} {
		if out.ChainState[field] != out.IndexedState[field] {
			out.Differences = append(out.Differences, models.ReconcileDiff{
				Field:        field,
				ChainValue:   out.ChainState[field],
				IndexedValue: out.IndexedState[field],
				Severity:     reconcileSeverity(field),
			})
		}
	}
	for _, field := range []string{"graduatedPoolId", "graduationAdapter", "graduationHookOrLock", "votingPeriodDuration", "timelockDelayDuration", "graduationTradingDuration", "graduationAnnounceDelay", "lpFeeNodeBps", "lpFeeCreatorBps", "lpFeePlatformBps", "nextProposalId", "totalVotingPower"} {
		if out.ChainState[field] != out.IndexedState[field] {
			out.Differences = append(out.Differences, models.ReconcileDiff{
				Field:        field,
				ChainValue:   out.ChainState[field],
				IndexedValue: out.IndexedState[field],
				Severity:     reconcileSeverity(field),
			})
		}
	}
	if incomeRecords, err := s.TreasuryIncomeRecords(projectAddress, "", 200, 0); err == nil {
		out.IndexedState["treasury.incomeRecordCount"] = strconv.FormatUint(incomeRecords.Total, 10)
	}
	poolEvents := 0
	if events, err := s.projectService.GetProjectHistory(projectAddress, models.ProjectHistoryQuery{Limit: 100}); err == nil && events != nil {
		for _, event := range events.Items {
			if event.EventType == "LPFeeDistributed" {
				poolEvents++
			}
		}
	}
	out.IndexedState["lpFee.distributionEventCount"] = strconv.Itoa(poolEvents)
	if len(out.Differences) == 0 {
		out.Status = "healthy"
		out.RecommendedAction = "none"
	} else {
		out.Status = "diff"
		out.RecommendedAction = "run worker/reconcile to refresh mysql read models"
	}
	return out, nil
}

func (s *TestnetService) TreasuryIncomeRecords(projectAddress string, source string, limit int, offset int) (*models.PagedResponse[models.TreasuryIncomeRecord], error) {
	repo := repositories.NewAdminRepository(app.Store())
	limit, offset = normalizePage(limit, offset, 50, 200)
	if !repo.IsAvailable() {
		return models.NewPagedResponse([]models.TreasuryIncomeRecord{}, 0, limit, offset), nil
	}
	return repo.ListTreasuryIncomeRecords(projectAddress, source, limit, offset)
}

func reconcileStateMap(state models.OnChainProjectState) map[string]string {
	return map[string]string{
		"projectState":              state.ProjectState,
		"currentPrice":              state.CurrentPrice,
		"floorPrice":                state.FloorPrice,
		"supplyTotal":               state.SupplyTotal,
		"supplyUserTotal":           state.SupplyUserTotal,
		"supplyNode":                state.SupplyNode,
		"supplyPledged":             state.SupplyPledged,
		"floorPool":                 state.FloorPool,
		"marketPool":                state.MarketPool,
		"reserveCash":               state.ReserveCash,
		"graduatedPoolId":           strings.ToLower(state.GraduatedPoolID),
		"graduationAdapter":         strings.ToLower(state.GraduationAdapter),
		"graduationHookOrLock":      strings.ToLower(state.GraduationHookOrLock),
		"votingPeriodDuration":      strconv.FormatUint(state.VotingPeriodDuration, 10),
		"timelockDelayDuration":     strconv.FormatUint(state.TimelockDelayDuration, 10),
		"graduationTradingDuration": strconv.FormatUint(state.GraduationTradingDuration, 10),
		"graduationAnnounceDelay":   strconv.FormatUint(state.GraduationAnnounceDelay, 10),
		"lpFeeNodeBps":              state.LPFeeNodeBps,
		"lpFeeCreatorBps":           state.LPFeeCreatorBps,
		"lpFeePlatformBps":          state.LPFeePlatformBps,
		"nextProposalId":            strconv.FormatUint(state.NextProposalID, 10),
		"totalVotingPower":          state.TotalVotingPower,
		"blockNumber":               strconv.FormatUint(state.BlockNumber, 10),
	}
}

func reconcileSeverity(field string) string {
	switch field {
	case "projectState", "floorPrice", "reserveCash", "floorPool", "supplyTotal", "supplyPledged":
		return "error"
	case "currentPrice", "graduatedPoolId", "graduationAdapter", "graduationHookOrLock", "lpFeeNodeBps", "lpFeeCreatorBps", "lpFeePlatformBps":
		return "warning"
	default:
		return "info"
	}
}

func (s *TestnetService) ListSmokeRuns(limit int, offset int) (*models.PagedResponse[models.SmokeRunSummary], error) {
	return s.repo.ListSmokeRuns(limit, offset)
}

func (s *TestnetService) RegisterSmokeRun(req models.SmokeRunRegisterRequest) error {
	return s.repo.UpsertSmokeRun(req)
}

func (s *TestnetService) ListWorkerRuns(limit int, offset int) (*models.PagedResponse[models.WorkerRunSummary], error) {
	page, err := s.repo.ListWorkerRuns(limit, offset)
	if err != nil {
		return page, err
	}
	for i := range page.Items {
		page.Items[i].ConfirmationWindow = configuredConfirmationWindow()
	}
	return page, nil
}

func (s *TestnetService) LatestRPCHealth() (models.RPCHealthSummary, error) {
	sample := s.sampleRPCHealth()
	if s.repo.IsAvailable() {
		_ = s.repo.SaveRPCHealthSample(sample, chainID())
	}
	return sample, nil
}

func (s *TestnetService) sampleRPCHealth() models.RPCHealthSummary {
	rpcURL := strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_url", ""))
	out := models.RPCHealthSummary{Status: "unconfigured", RPCURL: rpcURL, SampledAt: time.Now().Format(time.RFC3339)}
	if rpcURL == "" {
		return out
	}
	start := time.Now()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	client, err := chain.GetSharedClient(rpcURL, chainID())
	if err != nil {
		out.Status = "error"
		out.ErrorMessage = err.Error()
		out.LatencyMS = int(time.Since(start).Milliseconds())
		return out
	}
	block, err := client.BlockNumber(ctx)
	out.LatencyMS = int(time.Since(start).Milliseconds())
	if err != nil {
		out.Status = "error"
		out.ErrorMessage = err.Error()
		return out
	}
	out.Status = "healthy"
	out.LatestBlock = block
	return out
}

func readDeploymentSummary() models.DeploymentSummary {
	deploymentFile := filepath.Base(strings.TrimSpace(web.AppConfig.DefaultString("chain_deployment_file", canonicalDeploymentFile)))
	candidates := []string{
		filepath.Join("..", "deployments", deploymentFile),
		filepath.Join("deployments", deploymentFile),
		filepath.Join("..", "..", "deployments", deploymentFile),
	}
	var raw []byte
	for _, candidate := range candidates {
		if data, err := os.ReadFile(candidate); err == nil {
			raw = data
			break
		}
	}
	var payload map[string]interface{}
	_ = json.Unmarshal(raw, &payload)
	contracts, _ := payload["contracts"].(map[string]interface{})
	return models.DeploymentSummary{
		PlatformAddress:       stringFromAny(contracts["seedXPlatform"]),
		StableTokenAddress:    stringFromAny(contracts["usdGTest"]),
		PlatformMultisig:      stringFromAny(contracts["platformMultisig"]),
		ProjectImplementation: stringFromAny(contracts["seedXProjectImplementation"]),
		DeploymentProfile:     stringFromAny(payload["protocolVersion"]),
		LatestProjectAddress:  stringFromAny(payload["latestProject"]),
		LatestProjectSymbol:   stringFromAny(payload["latestProjectSymbol"]),
		DeployedAt:            stringFromAny(payload["deployedAt"]),
		ScenarioRanAt:         stringFromAny(payload["scenarioRanAt"]),
	}
}

func firstNonEmptyService(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func stringFromAny(value interface{}) string {
	if typed, ok := value.(string); ok {
		return typed
	}
	return ""
}

func configuredConfirmationWindow() uint64 {
	value, err := web.AppConfig.Int64("chain_event_confirmations")
	if err != nil || value < 0 {
		return 6
	}
	return uint64(value)
}
