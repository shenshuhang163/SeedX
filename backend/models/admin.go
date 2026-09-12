package models

const (
	PointMultiplierConfigPrefix        = "points.scale_tier_multiplier."
	ProjectPointMultiplierConfigPrefix = "points.project_multiplier."
)

type PlatformConfigItem struct {
	ConfigKey       string `json:"configKey"`
	ConfigValueJSON string `json:"configValueJson"`
	Version         int    `json:"version"`
	EffectiveAt     string `json:"effectiveAt"`
	CreatedBy       string `json:"createdBy"`
	CreatedAt       string `json:"createdAt"`
}

type UpsertPlatformConfigRequest struct {
	ConfigKey       string `json:"configKey"`
	ConfigValueJSON string `json:"configValueJson"`
	EffectiveAt     string `json:"effectiveAt"`
	CreatedBy       string `json:"createdBy"`
}

type PublishPlatformAnnouncementRequest struct {
	Title       string                         `json:"title"`
	Body        string                         `json:"body"`
	Deadline    int64                          `json:"deadline"`
	Approvals   []PlatformAnnouncementApproval `json:"approvals"`
	PublishedBy string                         `json:"-"`
	Operator    string                         `json:"-"`
	AuthDigest  string                         `json:"-"`
	Policy      MultisigPolicy                 `json:"-"`
}

type PlatformAnnouncementApproval struct {
	Signer    string `json:"signer"`
	Signature string `json:"signature"`
}

type PlatformAnnouncementAuthorizationResponse struct {
	Message  string         `json:"message"`
	Digest   string         `json:"digest"`
	Deadline int64          `json:"deadline"`
	Policy   MultisigPolicy `json:"policy"`
}

type PublishPlatformAnnouncementResponse struct {
	Published bool        `json:"published"`
	Message   MessageItem `json:"message"`
}

type AdminDiagnosticsResponse struct {
	Storage             string                  `json:"storage"`
	RuntimeChecks       []RuntimeConfigCheck    `json:"runtimeChecks"`
	IndexerCheckpoints  []IndexerCheckpointItem `json:"indexerCheckpoints"`
	WorkerStatusRows    []WorkerStatusItem      `json:"workerStatusRows"`
	LatestEventBlock    uint64                  `json:"latestEventBlock"`
	LatestSnapshotBlock uint64                  `json:"latestSnapshotBlock"`
	IndustrialGate      IndustrialGateSummary   `json:"industrialGate"`
	LatestWorkerRun     WorkerRunSummary        `json:"latestWorkerRun"`
	LatestSmokeRun      SmokeRunSummary         `json:"latestSmokeRun"`
	LatestRPCHealth     RPCHealthSummary        `json:"latestRpcHealth"`
}

type IndustrialGateSummary struct {
	Status                   string   `json:"status"`
	LocalModeAvailable       bool     `json:"localModeAvailable"`
	OperationalEvidenceReady bool     `json:"operationalEvidenceReady"`
	VerifyAdminRequired      bool     `json:"verifyAdminRequired"`
	LastIndexedBlock         uint64   `json:"lastIndexedBlock"`
	LatestWorkerStatus       string   `json:"latestWorkerStatus"`
	LatestSmokeStatus        string   `json:"latestSmokeStatus"`
	LatestRPCStatus          string   `json:"latestRpcStatus"`
	RecommendedAction        string   `json:"recommendedAction"`
	RequiredAuditActions     []string `json:"requiredAuditActions"`
}

type IndexerCheckpointItem struct {
	IndexerName        string `json:"indexerName"`
	ChainID            int64  `json:"chainId"`
	ContractAddress    string `json:"contractAddress"`
	LastScannedBlock   uint64 `json:"lastScannedBlock"`
	LastFinalizedBlock uint64 `json:"lastFinalizedBlock"`
	UpdatedAt          string `json:"updatedAt"`
}

type WorkerStatusItem struct {
	WorkerName       string `json:"workerName"`
	ChainID          int64  `json:"chainId"`
	ContractAddress  string `json:"contractAddress"`
	LatestSeenBlock  uint64 `json:"latestSeenBlock"`
	LastScannedBlock uint64 `json:"lastScannedBlock"`
	BlockLag         uint64 `json:"blockLag"`
	LastRunAt        string `json:"lastRunAt"`
	UpdatedAt        string `json:"updatedAt"`
}

type AdminActionAuditLog struct {
	ID           uint64 `json:"id"`
	ActorAddress string `json:"actorAddress"`
	ActionType   string `json:"actionType"`
	TargetType   string `json:"targetType"`
	TargetID     string `json:"targetId"`
	TxHash       string `json:"txHash"`
	BeforeJSON   string `json:"beforeJson"`
	AfterJSON    string `json:"afterJson"`
	Reason       string `json:"reason"`
	RequestID    string `json:"requestId"`
	MetadataJSON string `json:"metadataJson"`
	CreatedAt    string `json:"createdAt"`
}

type AdminPermissionItem struct {
	PermissionKey string `json:"permissionKey"`
	Description   string `json:"description"`
}

type AdminRoleItem struct {
	RoleKey     string                `json:"roleKey"`
	RoleName    string                `json:"roleName"`
	Description string                `json:"description"`
	Permissions []AdminPermissionItem `json:"permissions"`
	CreatedAt   string                `json:"createdAt"`
}

type AdminRoleBindingItem struct {
	AdminAddress string `json:"adminAddress"`
	RoleKey      string `json:"roleKey"`
	RoleName     string `json:"roleName"`
	GrantedBy    string `json:"grantedBy"`
	CreatedAt    string `json:"createdAt"`
}

type AdminRoleBindingRequest struct {
	AdminAddress string `json:"adminAddress"`
	RoleKey      string `json:"roleKey"`
}

type AdminRoleBindingResponse struct {
	Binding AdminRoleBindingItem `json:"binding"`
}

type AdminCurrentIdentity struct {
	Address        string   `json:"address"`
	RoleKeys       []string `json:"roleKeys"`
	PermissionKeys []string `json:"permissionKeys"`
}

type AdminEnumOption struct {
	Value        string `json:"value"`
	LabelZh      string `json:"labelZh"`
	Description  string `json:"description"`
	Terminal     bool   `json:"terminal"`
	ChangeEffect string `json:"changeEffect"`
}

type AdminEnumDefinition struct {
	Key         string            `json:"key"`
	LabelZh     string            `json:"labelZh"`
	Strict      bool              `json:"strict"`
	Description string            `json:"description"`
	Options     []AdminEnumOption `json:"options"`
}

type AdminAPIConventions struct {
	ResponseEnvelope string `json:"responseEnvelope"`
	Pagination       string `json:"pagination"`
	TimeFormat       string `json:"timeFormat"`
	DecimalEncoding  string `json:"decimalEncoding"`
	RateUnits        string `json:"rateUnits"`
	AddressFormat    string `json:"addressFormat"`
}

type AdminActionDefinition struct {
	Key          string `json:"key"`
	LabelZh      string `json:"labelZh"`
	Permission   string `json:"permission"`
	Effect       string `json:"effect"`
	Confirmation string `json:"confirmation"`
	RiskLevel    string `json:"riskLevel"`
}

type AdminMetadataResponse struct {
	ProtocolVersion      string                  `json:"protocolVersion"`
	CurrentAdmin         AdminCurrentIdentity    `json:"currentAdmin"`
	Roles                []AdminRoleItem         `json:"roles"`
	AvailablePermissions []AdminPermissionItem   `json:"availablePermissions"`
	Enums                []AdminEnumDefinition   `json:"enums"`
	Conventions          AdminAPIConventions     `json:"conventions"`
	Actions              []AdminActionDefinition `json:"actions"`
}

type TreasuryIncomeRecord struct {
	ID              uint64 `json:"id"`
	IncomeID        string `json:"incomeId"`
	ProjectAddress  string `json:"projectAddress"`
	TokenAddress    string `json:"tokenAddress"`
	Amount          string `json:"amount"`
	Source          string `json:"source"`
	SourceCode      uint8  `json:"sourceCode"`
	PayerAddress    string `json:"payerAddress"`
	PayoutAddress   string `json:"payoutAddress"`
	IncomeReference string `json:"incomeReference"`
	TxHash          string `json:"txHash"`
	BlockNumber     uint64 `json:"blockNumber"`
	BlockTime       string `json:"blockTime"`
	CreatedAt       string `json:"createdAt"`
}

type ProjectReconcileResponse struct {
	ProjectAddress    string            `json:"projectAddress"`
	Status            string            `json:"status"`
	DataSource        string            `json:"dataSource"`
	Differences       []ReconcileDiff   `json:"differences"`
	ChainState        map[string]string `json:"chainState"`
	IndexedState      map[string]string `json:"indexedState"`
	RecommendedAction string            `json:"recommendedAction"`
}

type ReconcileDiff struct {
	Field        string `json:"field"`
	ChainValue   string `json:"chainValue"`
	IndexedValue string `json:"indexedValue"`
	Severity     string `json:"severity"`
}

type ScaleTierTxParamsRequest struct {
	ScaleTier                    string `json:"scaleTier"`
	TierName                     string `json:"tierName"`
	CurveTableAddress            string `json:"curveTableAddress"`
	GraduationAdapter            string `json:"graduationAdapter"`
	FOpen                        string `json:"fOpen"`
	MinNodeCount                 string `json:"minNodeCount"`
	DefaultNodeCount             string `json:"defaultNodeCount"`
	MaxNodeCount                 string `json:"maxNodeCount"`
	MinNodePrice                 string `json:"minNodePrice"`
	DefaultNodePrice             string `json:"defaultNodePrice"`
	MaxNodePrice                 string `json:"maxNodePrice"`
	NodeSaleDuration             uint64 `json:"nodeSaleDuration"`
	NodeVestingCliffDuration     uint64 `json:"nodeVestingCliffDuration"`
	NodeVestingTotalDuration     uint64 `json:"nodeVestingTotalDuration"`
	GovernanceVotingPeriod       uint64 `json:"governanceVotingPeriod"`
	GovernanceTimelock           uint64 `json:"governanceTimelock"`
	GraduationMinTradingDuration uint64 `json:"graduationMinTradingDuration"`
	GraduationNotice             uint64 `json:"graduationNotice"`
	GraduationVolumeWindow       uint64 `json:"graduationVolumeWindow"`
	GraduationTurnoverBps        uint64 `json:"graduationTurnoverThresholdBps"`
	CurveParamsHash              string `json:"curveParamsHash"`
	CurvePointsHash              string `json:"curvePointsHash"`
	Enabled                      bool   `json:"enabled"`
}

type CreationFeeTxParamsRequest struct {
	NewCreationFee string `json:"newCreationFee"`
}

type TierEconomicPolicyTxParamsRequest struct {
	ScaleTier        string `json:"scaleTier"`
	BuyFeeRatePpm    uint64 `json:"buyFeeRatePpm"`
	SellFeeRatePpm   uint64 `json:"sellFeeRatePpm"`
	ProfitTaxRatePpm uint64 `json:"profitTaxRatePpm"`
}

type TierDistributionPolicyTxParamsRequest struct {
	ScaleTier   string `json:"scaleTier"`
	FloorBps    uint16 `json:"floorBps"`
	NodeBps     uint16 `json:"nodeBps"`
	IssuerBps   uint16 `json:"issuerBps"`
	PlatformBps uint16 `json:"platformBps"`
}

type PlatformTxParamsResponse struct {
	Target         string            `json:"target"`
	Method         string            `json:"method"`
	Value          string            `json:"value"`
	ChainID        int64             `json:"chainId"`
	Calldata       string            `json:"calldata"`
	Args           map[string]string `json:"args"`
	ExpectedCaller string            `json:"expectedCaller"`
	NestedTarget   string            `json:"nestedTarget,omitempty"`
	NestedCalldata string            `json:"nestedCalldata,omitempty"`
	SnapshotBlock  uint64            `json:"snapshotBlock"`
	Preflight      TxPreflight       `json:"preflight"`
}

type AdminProjectFullView struct {
	Runtime          ProjectRuntimeResponse   `json:"runtime"`
	KlineHealth      KlineHealthResponse      `json:"klineHealth"`
	Reconcile        ProjectReconcileResponse `json:"reconcile"`
	Fees             ProjectFeesResponse      `json:"fees"`
	FeeIncomeLedger  []FeeIncomeLedgerItem    `json:"feeIncomeLedger"`
	OperationLedger  []OperationLedgerItem    `json:"operationLedger"`
	IncomeRecords    []TreasuryIncomeRecord   `json:"incomeRecords"`
	AuditLogs        []AdminActionAuditLog    `json:"auditLogs"`
	OperationalFlags []string                 `json:"operationalFlags"`
}
