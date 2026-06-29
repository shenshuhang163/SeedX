package models

type IndexedChainEvent struct {
	ChainID         int64
	ContractAddress string
	EventName       string
	TxHash          string
	LogIndex        uint
	BlockNumber     uint64
	BlockTime       string
	ProjectAddress  string
	UserAddress     string
	RawJSON         string
}

type IndexedReplayReport struct {
	ChainID         int64          `json:"chainId"`
	ProjectAddress  string         `json:"projectAddress,omitempty"`
	TotalEvents     int            `json:"totalEvents"`
	AppliedEvents   int            `json:"appliedEvents"`
	SkippedEvents   int            `json:"skippedEvents"`
	ResetReadModels bool           `json:"resetReadModels"`
	EventCounts     map[string]int `json:"eventCounts"`
	LastBlockNumber uint64         `json:"lastBlockNumber"`
	LastTxHash      string         `json:"lastTxHash"`
}

type TransactionIndexedEvent struct {
	EventName      string `json:"eventName"`
	ProjectAddress string `json:"projectAddress"`
	UserAddress    string `json:"userAddress"`
	LogIndex       uint64 `json:"logIndex"`
	BlockNumber    uint64 `json:"blockNumber"`
	BlockTime      string `json:"blockTime"`
}

type TransactionStatusResponse struct {
	TxHash             string                    `json:"txHash"`
	ChainID            int64                     `json:"chainId"`
	Status             string                    `json:"status"`
	ReceiptFound       bool                      `json:"receiptFound"`
	ReceiptStatus      string                    `json:"receiptStatus"`
	FailureReason      string                    `json:"failureReason,omitempty"`
	Indexed            bool                      `json:"indexed"`
	BlockNumber        uint64                    `json:"blockNumber"`
	LatestBlock        uint64                    `json:"latestBlock"`
	Confirmations      uint64                    `json:"confirmations"`
	IndexedBlockNumber uint64                    `json:"indexedBlockNumber"`
	IndexedAt          string                    `json:"indexedAt"`
	CheckpointBlock    uint64                    `json:"checkpointBlock"`
	CheckpointLag      uint64                    `json:"checkpointLag"`
	Events             []TransactionIndexedEvent `json:"events"`
	DataSource         string                    `json:"dataSource"`
}
