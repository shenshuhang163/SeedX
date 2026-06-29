package models

type AnalyticsListQuery struct {
	Keyword        string `json:"keyword"`
	Status         string `json:"status"`
	ProjectAddress string `json:"projectAddress"`
	UserAddress    string `json:"userAddress"`
	ActionType     string `json:"actionType"`
	Source         string `json:"source"`
	DateFrom       string `json:"dateFrom"`
	DateTo         string `json:"dateTo"`
	SortBy         string `json:"sortBy"`
	SortOrder      string `json:"sortOrder"`
	Limit          int    `json:"limit"`
	Offset         int    `json:"offset"`
}

type AnalyticsListResponse[T any] struct {
	Items      []T                `json:"items"`
	Total      uint64             `json:"total"`
	Limit      int                `json:"limit"`
	Offset     int                `json:"offset"`
	Filters    AnalyticsListQuery `json:"filters"`
	Sort       AnalyticsSort      `json:"sort"`
	DataSource string             `json:"dataSource"`
}

type AnalyticsSort struct {
	SortBy    string `json:"sortBy"`
	SortOrder string `json:"sortOrder"`
}

type PlatformAnalyticsResponse struct {
	Window      string                    `json:"window"`
	DataSource  string                    `json:"dataSource"`
	GeneratedAt string                    `json:"generatedAt"`
	Overview    PlatformAnalyticsOverview `json:"overview"`
	Capital     PlatformCapitalStats      `json:"capital"`
	Operations  PlatformOperationStats    `json:"operations"`
	Indexer     PlatformIndexerStats      `json:"indexer"`
	Support     PlatformSupportStats      `json:"support"`
}

type PlatformAnalyticsOverview struct {
	UserCount        uint64 `json:"userCount"`
	ProjectCount     uint64 `json:"projectCount"`
	TradingCount     uint64 `json:"tradingCount"`
	GraduatedCount   uint64 `json:"graduatedCount"`
	TransactionCount uint64 `json:"transactionCount"`
	ActiveUsers      uint64 `json:"activeUsers"`
}

type PlatformCapitalStats struct {
	VolumeStable         string `json:"volumeStable"`
	FeeIncomeStable      string `json:"feeIncomeStable"`
	TreasuryIncomeStable string `json:"treasuryIncomeStable"`
	TotalFDV             string `json:"totalFdv"`
	TotalMarketCap       string `json:"totalMarketCap"`
}

type PlatformOperationStats struct {
	OperationCount uint64            `json:"operationCount"`
	AuditLogCount  uint64            `json:"auditLogCount"`
	ByAction       map[string]uint64 `json:"byAction"`
}

type PlatformIndexerStats struct {
	EventsIndexed        uint64 `json:"eventsIndexed"`
	LatestEventBlock     uint64 `json:"latestEventBlock"`
	LatestFinalizedBlock uint64 `json:"latestFinalizedBlock"`
	FailureCount         uint64 `json:"failureCount"`
	ReplayRunCount       uint64 `json:"replayRunCount"`
}

type PlatformSupportStats struct {
	OpenCount       uint64 `json:"openCount"`
	PendingCount    uint64 `json:"pendingCount"`
	ResolvedCount   uint64 `json:"resolvedCount"`
	UnassignedCount uint64 `json:"unassignedCount"`
}

type AdminProjectQueryItem struct {
	ProjectAddress   string `json:"projectAddress"`
	TokenName        string `json:"tokenName"`
	TokenSymbol      string `json:"tokenSymbol"`
	IssuerAddress    string `json:"issuerAddress"`
	State            string `json:"state"`
	ScaleTier        string `json:"scaleTier"`
	CurrentPrice     string `json:"currentPrice"`
	FDV              string `json:"fdv"`
	VolumeStable     string `json:"volumeStable"`
	TransactionCount uint64 `json:"transactionCount"`
	HolderCount      uint64 `json:"holderCount"`
	RiskLevel        string `json:"riskLevel"`
	TagsJSON         string `json:"tagsJson"`
	AdminStatus      string `json:"adminStatus"`
	AdminNote        string `json:"adminNote"`
	CreatedAt        string `json:"createdAt"`
	UpdatedAt        string `json:"updatedAt"`
}

type AdminUserQueryItem struct {
	Address          string `json:"address"`
	DisplayName      string `json:"displayName"`
	MemberLevel      string `json:"memberLevel"`
	Status           string `json:"status"`
	PointBalance     string `json:"pointBalance"`
	ProjectCount     uint64 `json:"projectCount"`
	TransactionCount uint64 `json:"transactionCount"`
	SupportOpenCount uint64 `json:"supportOpenCount"`
	RiskLevel        string `json:"riskLevel"`
	TagsJSON         string `json:"tagsJson"`
	AdminStatus      string `json:"adminStatus"`
	AdminNote        string `json:"adminNote"`
	LastActiveAt     string `json:"lastActiveAt"`
	CreatedAt        string `json:"createdAt"`
	UpdatedAt        string `json:"updatedAt"`
}

type AdminTransactionQueryItem struct {
	ID             uint64 `json:"id"`
	Address        string `json:"address"`
	ProjectAddress string `json:"projectAddress"`
	TxHash         string `json:"txHash"`
	TxType         string `json:"txType"`
	AmountStable   string `json:"amountStable"`
	AmountToken    string `json:"amountToken"`
	Counterparty   string `json:"counterparty"`
	BlockNumber    uint64 `json:"blockNumber"`
	BlockTime      string `json:"blockTime"`
	CreatedAt      string `json:"createdAt"`
}

type AdminTargetMetadata struct {
	TargetType string   `json:"targetType"`
	TargetID   string   `json:"targetId"`
	Tags       []string `json:"tags"`
	TagsJSON   string   `json:"tagsJson"`
	Note       string   `json:"note"`
	Status     string   `json:"status"`
	RiskLevel  string   `json:"riskLevel"`
	UpdatedBy  string   `json:"updatedBy"`
	CreatedAt  string   `json:"createdAt"`
	UpdatedAt  string   `json:"updatedAt"`
}

type AdminTargetMetadataRequest struct {
	Tags      []string `json:"tags"`
	Note      string   `json:"note"`
	Status    string   `json:"status"`
	RiskLevel string   `json:"riskLevel"`
	Reason    string   `json:"reason"`
}
