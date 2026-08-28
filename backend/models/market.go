package models

import (
	"errors"
	"strings"
)

type OperationLedgerItem struct {
	ID             uint64 `json:"id"`
	ActorAddress   string `json:"actorAddress"`
	ActorRole      string `json:"actorRole"`
	Source         string `json:"source"`
	Action         string `json:"action"`
	TargetType     string `json:"targetType"`
	TargetID       string `json:"targetId"`
	ProjectAddress string `json:"projectAddress"`
	TxHash         string `json:"txHash"`
	RequestID      string `json:"requestId"`
	Amount         string `json:"amount"`
	TokenAddress   string `json:"tokenAddress"`
	TokenSymbol    string `json:"tokenSymbol"`
	Status         string `json:"status"`
	ChainID        int64  `json:"chainId"`
	BlockNumber    uint64 `json:"blockNumber"`
	BlockTime      string `json:"blockTime"`
	MetadataJSON   string `json:"metadataJson"`
	CreatedAt      string `json:"createdAt"`
}

type OperationLedgerQuery struct {
	ActorAddress   string
	ProjectAddress string
	Source         string
	Action         string
	Actions        []string
	StartTime      string
	EndTime        string
	SortOrder      string
	Limit          int
	Offset         int
}

type FeeIncomeLedgerItem struct {
	ID               uint64 `json:"id"`
	ProjectAddress   string `json:"projectAddress"`
	RecipientAddress string `json:"recipientAddress"`
	IncomeType       string `json:"incomeType"`
	TokenAddress     string `json:"tokenAddress"`
	TokenSymbol      string `json:"tokenSymbol"`
	Amount           string `json:"amount"`
	Source           string `json:"source"`
	SourceTxHash     string `json:"sourceTxHash"`
	SourceEvent      string `json:"sourceEvent"`
	ChainID          int64  `json:"chainId"`
	BlockNumber      uint64 `json:"blockNumber"`
	BlockTime        string `json:"blockTime"`
	MetadataJSON     string `json:"metadataJson"`
	CreatedAt        string `json:"createdAt"`
}

type FeeIncomeLedgerQuery struct {
	ProjectAddress   string
	RecipientAddress string
	IncomeType       string
	IncomeTypes      []string
	StartTime        string
	EndTime          string
	SortOrder        string
	Limit            int
	Offset           int
}

// ParseLedgerTypes accepts repeatable and comma-separated machine values used
// by ledger filters. Values are bound SQL parameters after validation.
func ParseLedgerTypes(rawValues []string, field string) ([]string, error) {
	values := make([]string, 0, len(rawValues))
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
					return nil, errors.New("invalid " + field)
				}
			}
			if _, exists := seen[value]; !exists {
				seen[value] = struct{}{}
				values = append(values, value)
			}
		}
	}
	if all {
		if len(values) > 0 {
			return nil, errors.New(field + " all cannot be combined with specific values")
		}
		return nil, nil
	}
	return values, nil
}

type FeeSummary struct {
	ActorAddress        string `json:"actorAddress,omitempty"`
	ProjectAddress      string `json:"projectAddress,omitempty"`
	TotalFeePaid        string `json:"totalFeePaid"`
	TotalTaxPaid        string `json:"totalTaxPaid"`
	TotalClaimedFees    string `json:"totalClaimedFees"`
	TotalClaimedTaxes   string `json:"totalClaimedTaxes"`
	TotalPlatformIncome string `json:"totalPlatformIncome,omitempty"`
	DataSource          string `json:"dataSource"`
}

type OperationStats struct {
	TotalOperations uint64            `json:"totalOperations"`
	ByAction        map[string]uint64 `json:"byAction"`
	LatestAt        string            `json:"latestAt"`
	DataSource      string            `json:"dataSource"`
}

type ProjectMarketQuery struct {
	Keyword      string
	Tab          string
	Sort         string
	Direction    string
	State        string
	ScaleTier    string
	MinMarketCap string
	MaxMarketCap string
	MinVolume24h string
	Verified     string
	Limit        int
	Offset       int
}

type ProjectMarketItem struct {
	ProjectAddress          string  `json:"projectAddress"`
	TokenName               string  `json:"tokenName"`
	TokenSymbol             string  `json:"tokenSymbol"`
	IssuerAddress           string  `json:"issuerAddress"`
	ScaleTier               string  `json:"scaleTier"`
	State                   string  `json:"state"`
	LogoURL                 string  `json:"logoUrl"`
	Website                 string  `json:"website"`
	Twitter                 string  `json:"twitter"`
	Telegram                string  `json:"telegram"`
	CurrentPrice            string  `json:"currentPrice"`
	MarketPrice             string  `json:"marketPrice"`
	MarketPriceSource       string  `json:"marketPriceSource"`
	FloorPrice              string  `json:"floorPrice"`
	CurrentSupply           string  `json:"currentSupply"`
	LockedSupply            string  `json:"lockedSupply"`
	CirculatingMarketCap    string  `json:"circulatingMarketCap"`
	LockedMarketCap         string  `json:"lockedMarketCap"`
	TotalMarketCap          string  `json:"totalMarketCap"`
	MarketCap               string  `json:"marketCap"`
	CirculatingMarketCapPct string  `json:"circulatingMarketCapPct"`
	LockedMarketCapPct      string  `json:"lockedMarketCapPct"`
	FDV                     string  `json:"fdv"`
	FloorMarketCap          string  `json:"floorMarketCap"`
	NodeProgressPct         string  `json:"nodeProgressPct"`
	Volume24hStable         string  `json:"volume24hStable"`
	Volume7dStable          string  `json:"volume7dStable"`
	TradeCount24h           uint64  `json:"tradeCount24h"`
	BuyCount24h             uint64  `json:"buyCount24h"`
	SellCount24h            uint64  `json:"sellCount24h"`
	HolderCount             uint64  `json:"holderCount"`
	NodeHolderCount         uint64  `json:"nodeHolderCount"`
	ActiveUsers24h          uint64  `json:"activeUsers24h"`
	FeeIncomeStable         string  `json:"feeIncomeStable"`
	OperationCount          uint64  `json:"operationCount"`
	LastActivityAt          string  `json:"lastActivityAt"`
	CreatedAt               string  `json:"createdAt"`
	AgeSeconds              int64   `json:"ageSeconds"`
	HotScore                float64 `json:"hotScore"`
	TrendScore              float64 `json:"trendScore"`
	NearFloorPct            string  `json:"nearFloorPct"`
	RichDevScore            float64 `json:"richDevScore"`
	Verified                bool    `json:"verified"`
	SortReason              string  `json:"sortReason"`
}

type ProjectMarketFacets struct {
	States     map[string]uint64 `json:"states"`
	ScaleTiers map[string]uint64 `json:"scaleTiers"`
	Verified   map[string]uint64 `json:"verified"`
}

type ProjectMarketSummary struct {
	TotalProjects        uint64 `json:"totalProjects"`
	TradingProjects      uint64 `json:"tradingProjects"`
	GraduatedProjects    uint64 `json:"graduatedProjects"`
	TotalMarketCap       string `json:"totalMarketCap"`
	TotalFDV             string `json:"totalFdv"`
	TotalVolume24hStable string `json:"totalVolume24hStable"`
	TotalFeeIncomeStable string `json:"totalFeeIncomeStable"`
	TotalHolders         uint64 `json:"totalHolders"`
	TotalOperations24h   uint64 `json:"totalOperations24h"`
	DataSource           string `json:"dataSource"`
}

type ProjectMarketResponse struct {
	Query   ProjectMarketQuery   `json:"query"`
	Summary ProjectMarketSummary `json:"summary"`
	Facets  ProjectMarketFacets  `json:"facets"`
	Items   []ProjectMarketItem  `json:"items"`
	Total   uint64               `json:"total"`
	Limit   int                  `json:"limit"`
	Offset  int                  `json:"offset"`
	PaginationMeta
	GeneratedAt string `json:"generatedAt"`
}
