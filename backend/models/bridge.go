package models

import "encoding/json"

const (
	BridgeDestinationChainID     int64 = 4663
	BridgeDestinationUSDGAddress       = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168"
	BridgeNativeCurrencyAddress        = "0x0000000000000000000000000000000000000000"
)

// BridgeQuoteRequest accepts source-token units, never a display decimal. Both
// sides must match one route returned by GET /api/bridge/config.
type BridgeQuoteRequest struct {
	OriginChainID       int64  `json:"originChainId"`
	OriginCurrency      string `json:"originCurrency"`
	DestinationChainID  int64  `json:"destinationChainId"`
	DestinationCurrency string `json:"destinationCurrency"`
	Amount              string `json:"amount"`
	Recipient           string `json:"recipient"`
}

type BridgeRouteConfig struct {
	OriginChainID        int64  `json:"originChainId"`
	OriginChainName      string `json:"originChainName"`
	OriginCurrency       string `json:"originCurrency"`
	OriginSymbol         string `json:"originSymbol"`
	OriginDecimals       int    `json:"originDecimals"`
	DestinationChainID   int64  `json:"destinationChainId"`
	DestinationChainName string `json:"destinationChainName"`
	DestinationCurrency  string `json:"destinationCurrency"`
	DestinationSymbol    string `json:"destinationSymbol"`
	DestinationDecimals  int    `json:"destinationDecimals"`
}

type BridgeConfigResponse struct {
	Enabled             bool                `json:"enabled"`
	DisabledReason      string              `json:"disabledReason,omitempty"`
	Mode                string              `json:"mode,omitempty"`
	SlippageBPS         int                 `json:"slippageBps"`
	BalanceCheckEnabled bool                `json:"balanceCheckEnabled"`
	Routes              []BridgeRouteConfig `json:"routes"`
}

type BridgeQuoteResponse struct {
	OrderID               string          `json:"orderId"`
	RelayRequestID        string          `json:"relayRequestId"`
	OriginChainID         int64           `json:"originChainId"`
	OriginCurrency        string          `json:"originCurrency"`
	Amount                string          `json:"amount"`
	DestinationChainID    int64           `json:"destinationChainId"`
	DestinationCurrency   string          `json:"destinationCurrency"`
	Recipient             string          `json:"recipient"`
	StatusEndpointPresent bool            `json:"statusEndpointPresent"`
	Quote                 json.RawMessage `json:"quote"`
	CreatedAt             string          `json:"createdAt"`
}

type BridgeTransactionReportRequest struct {
	SourceTxHash      string `json:"sourceTxHash"`
	DestinationTxHash string `json:"destinationTxHash"`
}

type BridgeOrder struct {
	OrderID             string `json:"orderId"`
	RelayRequestID      string `json:"relayRequestId"`
	UserAddress         string `json:"userAddress"`
	OriginChainID       int64  `json:"originChainId"`
	OriginCurrency      string `json:"originCurrency"`
	Amount              string `json:"amount"`
	DestinationChainID  int64  `json:"destinationChainId"`
	DestinationCurrency string `json:"destinationCurrency"`
	Recipient           string `json:"recipient"`
	Status              string `json:"status"`
	SourceTxHash        string `json:"sourceTxHash"`
	DestinationTxHash   string `json:"destinationTxHash"`
	Quote               string `json:"quote"`
	LastStatus          string `json:"lastStatus"`
	CreatedAt           string `json:"createdAt"`
	UpdatedAt           string `json:"updatedAt"`
	LastStatusAt        string `json:"lastStatusAt"`
}

type BridgeOrderQuery struct {
	UserAddress string
	Status      string
	Limit       int
	Offset      int
}

type BridgeStatusResponse struct {
	Order BridgeOrder     `json:"order"`
	Relay json.RawMessage `json:"relay"`
}
