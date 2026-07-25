package models

type TestnetOverviewResponse struct {
	Network          string                `json:"network"`
	ChainID          int64                 `json:"chainId"`
	Deployment       DeploymentSummary     `json:"deployment"`
	Stats            TestnetStats          `json:"stats"`
	Indexing         ProjectIndexingStatus `json:"indexing"`
	Worker           WorkerRunSummary      `json:"worker"`
	Smoke            SmokeRunSummary       `json:"smoke"`
	RPC              RPCHealthSummary      `json:"rpc"`
	LatestProject    *ProjectListItem      `json:"latestProject,omitempty"`
	RecentProjects   []ProjectListItem     `json:"recentProjects"`
	RecentEvents     []ProjectHistoryItem  `json:"recentEvents"`
	OperationalNotes []string              `json:"operationalNotes"`
}

type DeploymentSummary struct {
	PlatformAddress       string `json:"platformAddress"`
	StableTokenAddress    string `json:"stableTokenAddress"`
	PlatformMultisig      string `json:"platformMultisig"`
	ProjectImplementation string `json:"projectImplementation"`
	DeploymentProfile     string `json:"deploymentProfile"`
	LatestProjectAddress  string `json:"latestProjectAddress"`
	LatestProjectSymbol   string `json:"latestProjectSymbol"`
	DeployedAt            string `json:"deployedAt"`
	ScenarioRanAt         string `json:"scenarioRanAt"`
}

type TestnetStats struct {
	ProjectCount     int    `json:"projectCount"`
	TradingCount     int    `json:"tradingCount"`
	GraduatedCount   int    `json:"graduatedCount"`
	EventsIndexed    uint64 `json:"eventsIndexed"`
	Transactions     int    `json:"transactions"`
	Messages         int    `json:"messages"`
	LastIndexedBlock uint64 `json:"lastIndexedBlock"`
}

type WorkerRunSummary struct {
	RunID              string `json:"runId,omitempty"`
	Status             string `json:"status"`
	WorkerName         string `json:"workerName"`
	LastRunAt          string `json:"lastRunAt"`
	LatestSeenBlock    uint64 `json:"latestSeenBlock"`
	LastScannedBlock   uint64 `json:"lastScannedBlock"`
	BlockLag           uint64 `json:"blockLag"`
	EventLag           uint64 `json:"eventLag"`
	EventsIndexed      uint64 `json:"eventsIndexed"`
	ConfirmationWindow uint64 `json:"confirmationWindow"`
	LastSuccessAt      string `json:"lastSuccessAt,omitempty"`
	LastErrorAt        string `json:"lastErrorAt,omitempty"`
	ErrorMessage       string `json:"errorMessage,omitempty"`
}

type SmokeRunSummary struct {
	RunID          string `json:"runId"`
	Status         string `json:"status"`
	CurrentStage   string `json:"currentStage"`
	ProjectAddress string `json:"projectAddress"`
	ProjectSymbol  string `json:"projectSymbol"`
	StartedAt      string `json:"startedAt"`
	FinishedAt     string `json:"finishedAt"`
	ReportPath     string `json:"reportPath"`
	SummaryJSON    string `json:"summaryJson,omitempty"`
}

type RPCHealthSummary struct {
	Status       string `json:"status"`
	RPCURL       string `json:"rpcUrl"`
	LatestBlock  uint64 `json:"latestBlock"`
	LatencyMS    int    `json:"latencyMs"`
	SampledAt    string `json:"sampledAt"`
	ErrorMessage string `json:"errorMessage,omitempty"`
}

type ProjectRuntimeResponse struct {
	Project        ProjectDetail            `json:"project"`
	Indexing       ProjectIndexingStatus    `json:"indexing"`
	Pool           ProjectPoolResponse      `json:"pool"`
	Governance     ProjectGovernanceSummary `json:"governance"`
	Fees           ProjectFeesResponse      `json:"fees"`
	IncomeSummary  FeeSummary               `json:"incomeSummary"`
	OperationStats OperationStats           `json:"operationStats"`
	UserPosition   *UserPosition            `json:"userPosition,omitempty"`
	RecentEvents   []ProjectHistoryItem     `json:"recentEvents"`
}

type ProjectPoolResponse struct {
	ProjectAddress         string                   `json:"projectAddress"`
	GraduatedPoolID        string                   `json:"graduatedPoolId"`
	GraduationAdapter      string                   `json:"graduationAdapter"`
	GraduationHookOrLock   string                   `json:"graduationHookOrLock"`
	GraduationAnnounceTime uint64                   `json:"graduationAnnounceTime"`
	GraduationExecuteAt    uint64                   `json:"graduationExecuteAt"`
	GraduationNotice       uint64                   `json:"graduationNotice"`
	LPNodeBps              string                   `json:"lpNodeBps"`
	LPCreatorBps           string                   `json:"lpCreatorBps"`
	LPPlatformBps          string                   `json:"lpPlatformBps"`
	GraduatedAt            uint64                   `json:"graduatedAt"`
	BlockNumber            uint64                   `json:"blockNumber"`
	DataSource             string                   `json:"dataSource"`
	RecentAnnouncements    []GraduationAnnouncement `json:"recentAnnouncements"`
	RecentPoolEvents       []ProjectHistoryItem     `json:"recentPoolEvents"`
	UniswapV4Position      *ExternalPoolPosition    `json:"uniswapV4Position"`
	CollectPreview         *LPFeeCollectPreview     `json:"collectPreview"`
}

type ProjectGovernanceSummary struct {
	ProjectAddress                string                   `json:"projectAddress"`
	ProposalCount                 int                      `json:"proposalCount"`
	ActiveCount                   int                      `json:"activeCount"`
	ExecutedCount                 int                      `json:"executedCount"`
	CurrentUser                   string                   `json:"currentUser"`
	CurrentUserCanPropose         bool                     `json:"currentUserCanPropose"`
	CurrentUserVotingPower        string                   `json:"currentUserVotingPower"`
	CurrentUserVotingPowerDisplay string                   `json:"currentUserVotingPowerDisplay"`
	TotalVotingPower              string                   `json:"totalVotingPower"`
	TotalVotingPowerDisplay       string                   `json:"totalVotingPowerDisplay"`
	NextProposalID                uint64                   `json:"nextProposalId"`
	CanProposeReason              string                   `json:"canProposeReason,omitempty"`
	AllowedParamIDs               []uint8                  `json:"allowedParamIds"`
	RecommendedParamIDs           []uint8                  `json:"recommendedParamIds"`
	UnavailableParamIDs           []uint8                  `json:"unavailableParamIds"`
	Proposals                     []GovernanceProposalItem `json:"proposals"`
}

type SmokeRunRegisterRequest struct {
	RunID             string `json:"runId"`
	Network           string `json:"network"`
	ChainID           int64  `json:"chainId"`
	DeploymentProfile string `json:"deploymentProfile"`
	PlatformAddress   string `json:"platformAddress"`
	ProjectAddress    string `json:"projectAddress"`
	ProjectSymbol     string `json:"projectSymbol"`
	Status            string `json:"status"`
	CurrentStage      string `json:"currentStage"`
	StartedAt         string `json:"startedAt"`
	FinishedAt        string `json:"finishedAt"`
	SummaryJSON       string `json:"summaryJson"`
	ReportPath        string `json:"reportPath"`
}
