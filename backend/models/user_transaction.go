package models

// UserTransactionItem 用户个人交易历史条目
type UserTransactionItem struct {
	TxHash         string `json:"txHash"`
	TxType         string `json:"txType"`
	ProjectAddress string `json:"projectAddress"`
	TokenSymbol    string `json:"tokenSymbol,omitempty"`
	AmountStable   string `json:"amountStable,omitempty"`
	AmountToken    string `json:"amountToken,omitempty"`
	Price          string `json:"price,omitempty"`
	PriceSource    string `json:"priceSource,omitempty"`
	Counterparty   string `json:"counterparty,omitempty"`
	BlockNumber    uint64 `json:"blockNumber"`
	BlockTime      string `json:"blockTime"`
	Summary        string `json:"summary"`
}

// UserTransactionQuery 用户交易历史查询参数
type UserTransactionQuery struct {
	ProjectAddress string `json:"projectAddress"`
	TxType         string `json:"txType"`
	StartBlock     uint64 `json:"startBlock"`
	EndBlock       uint64 `json:"endBlock"`
	Limit          int    `json:"limit"`
	Offset         int    `json:"offset"`
}

// UserTransactionHistoryResponse 用户交易历史响应
type UserTransactionHistoryResponse struct {
	Items  []UserTransactionItem `json:"items"`
	Total  uint64                `json:"total"`
	Limit  int                   `json:"limit"`
	Offset int                   `json:"offset"`
}

// TransferRiskMetadata 转账风险提示元数据
type TransferRiskMetadata struct {
	WarningTitle    string `json:"warningTitle"`
	WarningBody     string `json:"warningBody"`
	CostBasisReset  bool   `json:"costBasisReset"`
	ProfitTaxImpact string `json:"profitTaxImpact"`
	Enabled         bool   `json:"enabled"`
}

// PlatformConfigHistoryItem 平台配置变更历史条目
type PlatformConfigHistoryItem struct {
	ConfigKey    string `json:"configKey"`
	OldValueJSON string `json:"oldValueJson,omitempty"`
	NewValueJSON string `json:"newValueJson"`
	Operator     string `json:"operator"`
	Action       string `json:"action"`
	Reason       string `json:"reason,omitempty"`
	CreatedAt    string `json:"createdAt"`
}
