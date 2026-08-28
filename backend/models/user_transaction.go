package models

import (
	"errors"
	"strings"
)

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
	ProjectAddress string   `json:"projectAddress"`
	TxType         string   `json:"txType"`
	TxTypes        []string `json:"-"`
	Counterparty   string   `json:"counterparty"`
	StartBlock     uint64   `json:"startBlock"`
	EndBlock       uint64   `json:"endBlock"`
	StartTime      string   `json:"startTime"`
	EndTime        string   `json:"endTime"`
	SortOrder      string   `json:"sortOrder"`
	Limit          int      `json:"limit"`
	Offset         int      `json:"offset"`
}

// ParseUserTransactionTypes accepts repeated or comma-separated txType values.
// The transaction projection is extensible, so any lowercase identifier is
// accepted while malformed input is rejected before it reaches SQL.
func ParseUserTransactionTypes(rawValues []string) ([]string, error) {
	types := make([]string, 0, len(rawValues))
	seen := make(map[string]struct{})
	all := false
	for _, raw := range rawValues {
		for _, value := range strings.Split(raw, ",") {
			value = strings.ToLower(strings.TrimSpace(value))
			if value == "" {
				continue
			}
			if value == "all" {
				all = true
				continue
			}
			for _, char := range value {
				if !(char >= 'a' && char <= 'z' || char >= '0' && char <= '9' || char == '_') {
					return nil, errors.New("invalid txType")
				}
			}
			if _, exists := seen[value]; !exists {
				seen[value] = struct{}{}
				types = append(types, value)
			}
		}
	}
	if all {
		if len(types) > 0 {
			return nil, errors.New("txType all cannot be combined with specific types")
		}
		return nil, nil
	}
	return types, nil
}

// UserTransactionHistoryResponse 用户交易历史响应
type UserTransactionHistoryResponse struct {
	Items  []UserTransactionItem `json:"items"`
	Total  uint64                `json:"total"`
	Limit  int                   `json:"limit"`
	Offset int                   `json:"offset"`
	PaginationMeta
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
