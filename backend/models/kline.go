package models

import "time"

// KlineInterval K线时间粒度
type KlineInterval string

const (
	KlineInterval1m  KlineInterval = "1m"
	KlineInterval5m  KlineInterval = "5m"
	KlineInterval15m KlineInterval = "15m"
	KlineInterval1h  KlineInterval = "1h"
	KlineInterval4h  KlineInterval = "4h"
	KlineInterval1d  KlineInterval = "1d"
	KlineInterval1w  KlineInterval = "1w"
	KlineInterval1mo KlineInterval = "1mo"
)

// PriceCandle K线蜡烛数据
type PriceCandle struct {
	ID             int64     `json:"id"`
	ProjectAddress string    `json:"projectAddress"`
	IntervalType   string    `json:"intervalType"`
	OpenTime       time.Time `json:"openTime"`
	Time           int64     `json:"time"`
	CloseTime      int64     `json:"closeTime"`
	OpenPrice      string    `json:"open"`
	HighPrice      string    `json:"high"`
	LowPrice       string    `json:"low"`
	ClosePrice     string    `json:"close"`
	FloorPrice     string    `json:"floorPrice"`
	VolumeStable   string    `json:"volumeStable"`
	VolumeToken    string    `json:"volumeToken"`
	TradeCount     int       `json:"tradeCount"`
	Synthetic      bool      `json:"synthetic"`
	Confirmed      bool      `json:"confirmed"`
}

type KlineFloorPoint struct {
	Time        int64     `json:"time"`
	At          time.Time `json:"at"`
	FloorPrice  string    `json:"floorPrice"`
	BlockNumber uint64    `json:"blockNumber"`
	Synthetic   bool      `json:"synthetic"`
	Source      string    `json:"source"`
}

type KlineChartSummary struct {
	TokenName       string `json:"tokenName"`
	TokenSymbol     string `json:"tokenSymbol"`
	LogoURL         string `json:"logoUrl"`
	CurrentPrice    string `json:"currentPrice"`
	FloorPrice      string `json:"floorPrice"`
	Open24h         string `json:"open24h"`
	High24h         string `json:"high24h"`
	Low24h          string `json:"low24h"`
	Close24h        string `json:"close24h"`
	Change24h       string `json:"change24h"`
	Change24hPct    string `json:"change24hPct"`
	Volume24hStable string `json:"volume24hStable"`
	Volume24hToken  string `json:"volume24hToken"`
	Trades24h       int64  `json:"trades24h"`
	LastTradeAt     string `json:"lastTradeAt"`
	SnapshotBlock   uint64 `json:"snapshotBlock"`
}

// PriceSnapshot 价格快照
type PriceSnapshot struct {
	ID             int64     `json:"id"`
	ProjectAddress string    `json:"projectAddress"`
	Price          string    `json:"price"`
	FloorPrice     string    `json:"floorPrice"`
	SupplyTotal    string    `json:"supplyTotal"`
	ReserveCash    string    `json:"reserveCash"`
	BlockNumber    int64     `json:"blockNumber"`
	TxHash         string    `json:"txHash"`
	CreatedAt      time.Time `json:"createdAt"`
}

// KlineQueryRequest K线查询请求
type KlineQueryRequest struct {
	ProjectAddress string `json:"projectAddress"`
	Interval       string `json:"interval"`   // 1m, 5m, 15m, 1h, 4h, 1d, 1w, 1mo
	Limit          int    `json:"limit"`      // 最大返回条数
	StartTime      *int64 `json:"startTime"`  // 开始时间戳(毫秒)
	EndTime        *int64 `json:"endTime"`    // 结束时间戳(毫秒)
	FillPolicy     string `json:"fillPolicy"` // carry, none
	PriceBasis     string `json:"priceBasis"` // curve_spot
}

type KlineQuality struct {
	RealBars        int    `json:"realBars"`
	SyntheticBars   int    `json:"syntheticBars"`
	MissingBuckets  int    `json:"missingBuckets"`
	LastRealBarTime *int64 `json:"lastRealBarTime"`
}

// KlineQueryResponse K线查询响应
type KlineQueryResponse struct {
	ProjectAddress    string            `json:"projectAddress"`
	Interval          string            `json:"interval"`
	Candles           []PriceCandle     `json:"candles"`
	Bars              []PriceCandle     `json:"bars"`
	FloorSeries       []KlineFloorPoint `json:"floorSeries"`
	Summary           KlineChartSummary `json:"summary"`
	IntervalMs        int64             `json:"intervalMs"`
	CalendarAligned   bool              `json:"calendarAligned"`
	TimeUnit          string            `json:"timeUnit"`
	Timezone          string            `json:"timezone"`
	PriceBasis        string            `json:"priceBasis"`
	PriceScale        int64             `json:"priceScale"`
	FillPolicy        string            `json:"fillPolicy"`
	HasMore           bool              `json:"hasMore"`
	NextBefore        *int64            `json:"nextBefore"`
	Quality           KlineQuality      `json:"quality"`
	LastUpdate        time.Time         `json:"lastUpdate"`
	Status            string            `json:"status"`
	DataSource        string            `json:"dataSource"`
	RecommendedAction string            `json:"recommendedAction"`
}

// TradeEvent 交易事件 (用于K线聚合)
type TradeEvent struct {
	ProjectAddress string
	TxHash         string
	LogIndex       int
	BlockNumber    int64
	BlockTime      time.Time
	EventType      string // "buy" or "sell"
	Price          string // 交易价格
	AmountStable   string // Stable金额
	AmountToken    string // Token数量
}

type KlineHealthResponse struct {
	ProjectAddress    string `json:"projectAddress"`
	Status            string `json:"status"`
	DataSource        string `json:"dataSource"`
	TradeEvents       int64  `json:"tradeEvents"`
	CandleCount       int64  `json:"candleCount"`
	DuplicateEvents   int64  `json:"duplicateEvents"`
	LastTradeAt       string `json:"lastTradeAt"`
	LastCandleAt      string `json:"lastCandleAt"`
	LastTradeBlock    int64  `json:"lastTradeBlock"`
	WorkerBlockLag    uint64 `json:"workerBlockLag"`
	NeedsRebuild      bool   `json:"needsRebuild"`
	RecommendedAction string `json:"recommendedAction"`
}
