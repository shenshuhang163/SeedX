package services

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"

	"seedx-launchpad/backend/models"
)

const (
	bridgeRPCResponseLimit     int64 = 256 << 10
	bridgeGasSafetyNumerator         = int64(12000)
	bridgeGasSafetyDenominator       = int64(10000)
)

type BridgeBalanceError struct {
	ErrorCode        string
	Message          string
	ChainID          int64
	AssetSymbol      string
	RequiredRaw      string
	AvailableRaw     string
	RequiredDisplay  string
	AvailableDisplay string
	Temporary        bool
}

func (e *BridgeBalanceError) Error() string {
	if e == nil || strings.TrimSpace(e.Message) == "" {
		return "bridge balance validation failed"
	}
	return e.Message
}

func (e *BridgeBalanceError) PublicData() map[string]any {
	return map[string]any{
		"errorCode":        e.ErrorCode,
		"chainId":          e.ChainID,
		"assetSymbol":      e.AssetSymbol,
		"requiredRaw":      e.RequiredRaw,
		"availableRaw":     e.AvailableRaw,
		"requiredDisplay":  e.RequiredDisplay,
		"availableDisplay": e.AvailableDisplay,
	}
}

type bridgeBalanceReader interface {
	ChainID(context.Context, string) (int64, error)
	NativeBalance(context.Context, string, common.Address) (*big.Int, error)
	TokenBalance(context.Context, string, common.Address, common.Address) (*big.Int, error)
	GasPrice(context.Context, string) (*big.Int, error)
}

type bridgeRPCBalanceReader struct {
	httpClient relayHTTPClient
	nextID     atomic.Uint64
}

type bridgeRPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type bridgeRPCResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	Result  json.RawMessage `json:"result"`
	Error   *bridgeRPCError `json:"error"`
}

func (r *bridgeRPCBalanceReader) call(ctx context.Context, endpoint, method string, params any) (json.RawMessage, error) {
	if r == nil || r.httpClient == nil {
		return nil, errors.New("bridge source RPC client is unavailable")
	}
	payload, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      r.nextID.Add(1),
		"method":  method,
		"params":  params,
	})
	if err != nil {
		return nil, err
	}
	var lastErr error
	for _, rpcURL := range strings.Split(endpoint, ",") {
		rpcURL = strings.TrimSpace(rpcURL)
		if rpcURL == "" {
			continue
		}
		result, err := r.callEndpoint(ctx, rpcURL, method, payload)
		if err == nil {
			return result, nil
		}
		lastErr = err
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return nil, errors.New("bridge source RPC endpoint pool is empty")
}

func (r *bridgeRPCBalanceReader) callEndpoint(ctx context.Context, endpoint, method string, payload []byte) (json.RawMessage, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "SeedX-Bridge-Balance/1.0")
	resp, err := r.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("bridge source RPC %s failed: %w", method, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, bridgeRPCResponseLimit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(body)) > bridgeRPCResponseLimit {
		return nil, errors.New("bridge source RPC response exceeds 256 KiB")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("bridge source RPC %s returned HTTP %d", method, resp.StatusCode)
	}
	var decoded bridgeRPCResponse
	if err := json.Unmarshal(body, &decoded); err != nil {
		return nil, errors.New("bridge source RPC returned invalid JSON")
	}
	if decoded.Error != nil {
		return nil, fmt.Errorf("bridge source RPC %s returned error %d", method, decoded.Error.Code)
	}
	if len(decoded.Result) == 0 || bytes.Equal(decoded.Result, []byte("null")) {
		return nil, fmt.Errorf("bridge source RPC %s returned an empty result", method)
	}
	return decoded.Result, nil
}

func (r *bridgeRPCBalanceReader) ChainID(ctx context.Context, endpoint string) (int64, error) {
	raw, err := r.call(ctx, endpoint, "eth_chainId", []any{})
	if err != nil {
		return 0, err
	}
	value, err := decodeBridgeRPCQuantity(raw)
	if err != nil || !value.IsInt64() {
		return 0, errors.New("bridge source RPC returned an invalid chainId")
	}
	return value.Int64(), nil
}

func (r *bridgeRPCBalanceReader) NativeBalance(ctx context.Context, endpoint string, account common.Address) (*big.Int, error) {
	raw, err := r.call(ctx, endpoint, "eth_getBalance", []any{account.Hex(), "latest"})
	if err != nil {
		return nil, err
	}
	return decodeBridgeRPCQuantity(raw)
}

func (r *bridgeRPCBalanceReader) TokenBalance(ctx context.Context, endpoint string, token, account common.Address) (*big.Int, error) {
	data := append(common.FromHex("0x70a08231"), common.LeftPadBytes(account.Bytes(), 32)...)
	raw, err := r.call(ctx, endpoint, "eth_call", []any{
		map[string]string{"to": token.Hex(), "data": hexutil.Encode(data)},
		"latest",
	})
	if err != nil {
		return nil, err
	}
	return decodeBridgeRPCQuantity(raw)
}

func (r *bridgeRPCBalanceReader) GasPrice(ctx context.Context, endpoint string) (*big.Int, error) {
	raw, err := r.call(ctx, endpoint, "eth_gasPrice", []any{})
	if err != nil {
		return nil, err
	}
	return decodeBridgeRPCQuantity(raw)
}

func decodeBridgeRPCQuantity(raw json.RawMessage) (*big.Int, error) {
	var encoded string
	if err := json.Unmarshal(raw, &encoded); err != nil || !strings.HasPrefix(encoded, "0x") {
		return nil, errors.New("bridge source RPC returned an invalid quantity")
	}
	digits := strings.TrimPrefix(encoded, "0x")
	if digits == "" {
		return nil, errors.New("bridge source RPC returned an invalid quantity")
	}
	value, ok := new(big.Int).SetString(digits, 16)
	if !ok || value.Sign() < 0 {
		return nil, errors.New("bridge source RPC returned an invalid quantity")
	}
	return value, nil
}

func (s *BridgeService) verifyBridgeSourceBalance(
	ctx context.Context,
	userAddress string,
	req models.BridgeQuoteRequest,
	route models.BridgeRouteConfig,
	config bridgeRuntimeConfig,
) error {
	if !config.BalanceCheckEnabled {
		return nil
	}
	reader := s.balanceReader
	endpoint := strings.TrimSpace(config.SourceRPCURLs[route.OriginChainID])
	if reader == nil || endpoint == "" {
		return bridgeRPCUnavailable(route, errors.New("source chain RPC is not configured"))
	}
	chainID, err := reader.ChainID(ctx, endpoint)
	if err != nil || chainID != route.OriginChainID {
		if err == nil {
			err = fmt.Errorf("source RPC chainId %d does not match %d", chainID, route.OriginChainID)
		}
		return bridgeRPCUnavailable(route, err)
	}
	amount, ok := parseUnsignedInteger(req.Amount, false)
	if !ok || amount.Sign() <= 0 {
		return errors.New("amount must be a positive source-token unit integer")
	}
	account := common.HexToAddress(userAddress)
	var balance *big.Int
	if strings.EqualFold(route.OriginCurrency, models.BridgeNativeCurrencyAddress) {
		balance, err = reader.NativeBalance(ctx, endpoint, account)
	} else {
		balance, err = reader.TokenBalance(ctx, endpoint, common.HexToAddress(route.OriginCurrency), account)
	}
	if err != nil {
		return bridgeRPCUnavailable(route, err)
	}
	if balance.Cmp(amount) < 0 {
		return insufficientBridgeBalance(
			"INSUFFICIENT_SOURCE_ASSET_BALANCE",
			fmt.Sprintf("源链 %s 余额不足，需要 %s，可用 %s", route.OriginSymbol, formatBridgeUnits(amount, route.OriginDecimals), formatBridgeUnits(balance, route.OriginDecimals)),
			route.OriginChainID,
			route.OriginSymbol,
			amount,
			balance,
			route.OriginDecimals,
		)
	}
	return nil
}

func (s *BridgeService) verifyBridgeGasBalance(
	ctx context.Context,
	userAddress string,
	raw json.RawMessage,
	route models.BridgeRouteConfig,
	config bridgeRuntimeConfig,
) error {
	if !config.BalanceCheckEnabled {
		return nil
	}
	reader := s.balanceReader
	endpoint := strings.TrimSpace(config.SourceRPCURLs[route.OriginChainID])
	if reader == nil || endpoint == "" {
		return bridgeRPCUnavailable(route, errors.New("source chain RPC is not configured"))
	}
	gasPrice, err := reader.GasPrice(ctx, endpoint)
	if err != nil {
		return bridgeRPCUnavailable(route, err)
	}
	transactions, err := relayBridgeTransactions(raw)
	if err != nil {
		return err
	}
	totalValue := new(big.Int)
	totalGasCost := new(big.Int)
	for _, tx := range transactions {
		feePerGas := new(big.Int).Set(gasPrice)
		if tx.MaxFeePerGas.Cmp(feePerGas) > 0 {
			feePerGas.Set(tx.MaxFeePerGas)
		}
		totalValue.Add(totalValue, tx.Value)
		totalGasCost.Add(totalGasCost, new(big.Int).Mul(tx.Gas, feePerGas))
	}
	totalGasCost.Mul(totalGasCost, big.NewInt(bridgeGasSafetyNumerator))
	totalGasCost.Add(totalGasCost, big.NewInt(bridgeGasSafetyDenominator-1))
	totalGasCost.Div(totalGasCost, big.NewInt(bridgeGasSafetyDenominator))
	required := new(big.Int).Add(totalValue, totalGasCost)
	available, err := reader.NativeBalance(ctx, endpoint, common.HexToAddress(userAddress))
	if err != nil {
		return bridgeRPCUnavailable(route, err)
	}
	if available.Cmp(required) < 0 {
		symbol := bridgeNativeSymbol(route.OriginChainID)
		return insufficientBridgeBalance(
			"INSUFFICIENT_GAS_BALANCE",
			fmt.Sprintf("源链 %s 不足以支付交易金额和 Gas，需要约 %s，可用 %s", symbol, formatBridgeUnits(required, 18), formatBridgeUnits(available, 18)),
			route.OriginChainID,
			symbol,
			required,
			available,
			18,
		)
	}
	return nil
}

type relayBridgeTransaction struct {
	Value        *big.Int
	Gas          *big.Int
	MaxFeePerGas *big.Int
}

func relayBridgeTransactions(raw json.RawMessage) ([]relayBridgeTransaction, error) {
	var decoded map[string]any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&decoded); err != nil {
		return nil, errors.New("Relay returned invalid JSON")
	}
	steps, ok := decoded["steps"].([]any)
	if !ok || len(steps) == 0 {
		return nil, errors.New("Relay quote is missing executable steps")
	}
	transactions := make([]relayBridgeTransaction, 0, len(steps))
	for _, rawStep := range steps {
		step, ok := jsonObject(rawStep)
		if !ok {
			return nil, errors.New("Relay quote contains an invalid step")
		}
		items, ok := step["items"].([]any)
		if !ok {
			return nil, errors.New("Relay quote step has no executable items")
		}
		for _, rawItem := range items {
			item, ok := jsonObject(rawItem)
			if !ok {
				return nil, errors.New("Relay quote contains an invalid transaction item")
			}
			data, ok := jsonObject(item["data"])
			if !ok {
				return nil, errors.New("Relay quote transaction item is missing data")
			}
			value, ok := parseUnsignedInteger(stringValue(data["value"]), true)
			if !ok {
				return nil, errors.New("Relay quote transaction value is invalid")
			}
			gas, ok := parseUnsignedInteger(stringValue(data["gas"]), false)
			if !ok || gas.Sign() <= 0 {
				return nil, errors.New("Relay quote transaction gas limit is invalid")
			}
			maxFee, ok := parseUnsignedInteger(stringValue(data["maxFeePerGas"]), true)
			if !ok {
				return nil, errors.New("Relay quote transaction maxFeePerGas is invalid")
			}
			transactions = append(transactions, relayBridgeTransaction{Value: value, Gas: gas, MaxFeePerGas: maxFee})
		}
	}
	if len(transactions) == 0 {
		return nil, errors.New("Relay quote has no executable transaction items")
	}
	return transactions, nil
}

func bridgeRPCUnavailable(route models.BridgeRouteConfig, cause error) error {
	message := "源链 RPC 暂时不可用，请稍后重试"
	_ = cause // Keep private endpoint and transport details out of API responses.
	return &BridgeBalanceError{
		ErrorCode:   "SOURCE_CHAIN_RPC_UNAVAILABLE",
		Message:     message,
		ChainID:     route.OriginChainID,
		AssetSymbol: route.OriginSymbol,
		Temporary:   true,
	}
}

func insufficientBridgeBalance(code, message string, chainID int64, symbol string, required, available *big.Int, decimals int) error {
	return &BridgeBalanceError{
		ErrorCode:        code,
		Message:          message,
		ChainID:          chainID,
		AssetSymbol:      symbol,
		RequiredRaw:      required.String(),
		AvailableRaw:     available.String(),
		RequiredDisplay:  formatBridgeUnits(required, decimals),
		AvailableDisplay: formatBridgeUnits(available, decimals),
	}
}

func formatBridgeUnits(value *big.Int, decimals int) string {
	if value == nil {
		return "0"
	}
	if decimals <= 0 {
		return value.String()
	}
	digits := value.String()
	if len(digits) <= decimals {
		digits = strings.Repeat("0", decimals-len(digits)+1) + digits
	}
	point := len(digits) - decimals
	fraction := strings.TrimRight(digits[point:], "0")
	if fraction == "" {
		return digits[:point]
	}
	return digits[:point] + "." + fraction
}

func bridgeNativeSymbol(chainID int64) string {
	if chainID == bscMainnetChainID {
		return "BNB"
	}
	return "ETH"
}

func stringValue(value any) string {
	switch typed := value.(type) {
	case string:
		return strings.TrimSpace(typed)
	case json.Number:
		return typed.String()
	case float64:
		return strconv.FormatFloat(typed, 'f', -1, 64)
	default:
		return ""
	}
}
