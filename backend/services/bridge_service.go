package services

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/common"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

const relayQuoteURL = "https://api.relay.link/quote/v2"

var bridgeCurrencies = map[int64]map[string]struct{}{
	42161: {
		"0xaf88d065e77c8cc2239327c5edb3a432268e5831": {}, // Arbitrum USDC
		"0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9": {}, // Arbitrum USDT
	},
	8453: {
		"0x833589fcd6edbe08f4c7c32d4f71b54bda02913":  {}, // Base USDC
		"0xfde4c96c8593536e31f229ea8f37b2ada2699bb2": {}, // Base USDT
	},
	137: {
		"0x3c499c542cef5e3811e1192ce70d8cc03d5c3359": {}, // Polygon USDC
		"0xc2132d05d31c914a87c6611c10748aeb04b58e8f": {}, // Polygon USDT
	},
}

type relayHTTPClient interface {
	Do(*http.Request) (*http.Response, error)
}

type BridgeService struct {
	httpClient relayHTTPClient
	quoteURL   string
}

func NewBridgeService() *BridgeService {
	return &BridgeService{
		httpClient: &http.Client{Timeout: 15 * time.Second},
		quoteURL:   relayQuoteURL,
	}
}

func (s *BridgeService) repo() *repositories.BridgeRepository {
	return repositories.NewBridgeRepository(app.Store())
}

func (s *BridgeService) Quote(ctx context.Context, userAddress string, req models.BridgeQuoteRequest) (*models.BridgeQuoteResponse, error) {
	if err := bridgeAvailableOnConfiguredNetwork(); err != nil {
		return nil, err
	}
	userAddress, normalized, err := normalizeBridgeQuoteRequest(userAddress, req)
	if err != nil {
		return nil, err
	}
	quote, relayRequestID, statusEndpoint, err := s.requestRelayQuote(ctx, userAddress, normalized)
	if err != nil {
		return nil, err
	}
	if !s.repo().IsAvailable() {
		return nil, errors.New("bridge audit storage is unavailable")
	}
	orderID, err := newBridgeOrderID()
	if err != nil {
		return nil, err
	}
	createdAt := time.Now().In(time.Local).Format(time.RFC3339Nano)
	order := models.BridgeOrder{
		OrderID:             orderID,
		RelayRequestID:      relayRequestID,
		UserAddress:         userAddress,
		OriginChainID:       normalized.OriginChainID,
		OriginCurrency:      strings.ToLower(normalized.OriginCurrency),
		Amount:              normalized.Amount,
		DestinationChainID:  models.BridgeDestinationChainID,
		DestinationCurrency: strings.ToLower(models.BridgeDestinationUSDGAddress),
		Recipient:           userAddress,
		Status:              "quoted",
		Quote:               string(quote),
	}
	if err := s.repo().Create(order, statusEndpoint); err != nil {
		return nil, err
	}
	return &models.BridgeQuoteResponse{
		OrderID:               orderID,
		RelayRequestID:        relayRequestID,
		OriginChainID:         normalized.OriginChainID,
		OriginCurrency:        strings.ToLower(normalized.OriginCurrency),
		Amount:                normalized.Amount,
		DestinationChainID:    models.BridgeDestinationChainID,
		DestinationCurrency:   strings.ToLower(models.BridgeDestinationUSDGAddress),
		Recipient:             userAddress,
		StatusEndpointPresent: statusEndpoint != "",
		Quote:                 quote,
		CreatedAt:             createdAt,
	}, nil
}

func (s *BridgeService) Status(ctx context.Context, identifier, userAddress string) (*models.BridgeStatusResponse, error) {
	if err := bridgeAvailableOnConfiguredNetwork(); err != nil {
		return nil, err
	}
	order, statusEndpoint, err := s.repo().GetForUser(identifier, userAddress)
	if err != nil {
		return nil, err
	}
	if order == nil || order.OrderID == "" {
		return nil, errors.New("bridge order not found")
	}
	if statusEndpoint == "" {
		return nil, errors.New("Relay quote did not provide a status endpoint; request a new quote")
	}
	relayStatus, err := s.requestRelayStatus(ctx, statusEndpoint)
	if err != nil {
		return nil, err
	}
	status := normalizeRelayStatus(extractFirstString(relayStatus, "status"))
	if err := s.repo().UpdateStatus(order.OrderID, status, string(relayStatus)); err != nil {
		return nil, err
	}
	order.Status = status
	order.LastStatus = string(relayStatus)
	order.LastStatusAt = time.Now().In(time.Local).Format(time.RFC3339Nano)
	return &models.BridgeStatusResponse{Order: *order, Relay: relayStatus}, nil
}

func (s *BridgeService) RecordTransactions(identifier, userAddress string, req models.BridgeTransactionReportRequest) (*models.BridgeOrder, error) {
	if err := bridgeAvailableOnConfiguredNetwork(); err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.SourceTxHash) == "" && strings.TrimSpace(req.DestinationTxHash) == "" {
		return nil, errors.New("at least one bridge transaction hash is required")
	}
	for _, hash := range []string{req.SourceTxHash, req.DestinationTxHash} {
		if strings.TrimSpace(hash) != "" && !common.IsHexHash(strings.TrimSpace(hash)) {
			return nil, errors.New("bridge transaction hash is invalid")
		}
	}
	order, _, err := s.repo().GetForUser(identifier, userAddress)
	if err != nil {
		return nil, err
	}
	if order == nil || order.OrderID == "" {
		return nil, errors.New("bridge order not found")
	}
	if err := s.repo().RecordTransactions(order.OrderID, req.SourceTxHash, req.DestinationTxHash); err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.SourceTxHash) != "" {
		order.SourceTxHash = strings.ToLower(strings.TrimSpace(req.SourceTxHash))
	}
	if strings.TrimSpace(req.DestinationTxHash) != "" {
		order.DestinationTxHash = strings.ToLower(strings.TrimSpace(req.DestinationTxHash))
	}
	return order, nil
}

func (s *BridgeService) ListOrders(query models.BridgeOrderQuery) (*models.PagedResponse[models.BridgeOrder], error) {
	if !s.repo().IsAvailable() {
		return nil, errors.New("bridge audit storage is unavailable")
	}
	return s.repo().List(query)
}

func (s *BridgeService) requestRelayQuote(ctx context.Context, userAddress string, req models.BridgeQuoteRequest) (json.RawMessage, string, string, error) {
	payload := map[string]any{
		"user":                userAddress,
		"originChainId":       req.OriginChainID,
		"destinationChainId":  models.BridgeDestinationChainID,
		"originCurrency":      strings.ToLower(req.OriginCurrency),
		"destinationCurrency": strings.ToLower(models.BridgeDestinationUSDGAddress),
		"amount":              req.Amount,
		"tradeType":           "EXACT_INPUT",
		"recipient":           userAddress,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, "", "", err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, s.quoteURL, bytes.NewReader(body))
	if err != nil {
		return nil, "", "", err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "application/json")
	httpReq.Header.Set("User-Agent", "SeedX-Bridge-Audit/1.0")
	responseBody, err := doRelayRequest(s.httpClient, httpReq)
	if err != nil {
		return nil, "", "", err
	}
	if err := verifyRelayQuote(responseBody, userAddress, req); err != nil {
		return nil, "", "", err
	}
	return responseBody, extractFirstString(responseBody, "requestId"), extractRelayStatusEndpoint(responseBody), nil
}

func (s *BridgeService) requestRelayStatus(ctx context.Context, endpoint string) (json.RawMessage, error) {
	endpoint, err := normalizeRelayStatusEndpoint(endpoint)
	if err != nil {
		return nil, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Accept", "application/json")
	httpReq.Header.Set("User-Agent", "SeedX-Bridge-Audit/1.0")
	return doRelayRequest(s.httpClient, httpReq)
}

func doRelayRequest(client relayHTTPClient, req *http.Request) (json.RawMessage, error) {
	if client == nil {
		return nil, errors.New("Relay HTTP client is unavailable")
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("Relay request failed: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20+1))
	if err != nil {
		return nil, err
	}
	if len(body) > 1<<20 {
		return nil, errors.New("Relay response exceeds 1 MiB")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("Relay request failed with status %d", resp.StatusCode)
	}
	var decoded any
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.UseNumber()
	if err := decoder.Decode(&decoded); err != nil {
		return nil, errors.New("Relay returned invalid JSON")
	}
	if _, ok := decoded.(map[string]any); !ok {
		return nil, errors.New("Relay returned an invalid response shape")
	}
	return json.RawMessage(body), nil
}

func normalizeBridgeQuoteRequest(userAddress string, req models.BridgeQuoteRequest) (string, models.BridgeQuoteRequest, error) {
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	if !common.IsHexAddress(userAddress) {
		return "", req, errors.New("authenticated wallet address is invalid")
	}
	if _, allowed := bridgeCurrencies[req.OriginChainID]; !allowed {
		return "", req, errors.New("originChainId is not supported for Relay bridge")
	}
	req.OriginCurrency = strings.ToLower(strings.TrimSpace(req.OriginCurrency))
	if !common.IsHexAddress(req.OriginCurrency) || !bridgeCurrencyAllowed(req.OriginChainID, req.OriginCurrency) {
		return "", req, errors.New("originCurrency is not supported for the selected source chain")
	}
	req.Amount = strings.TrimSpace(req.Amount)
	amount, ok := new(big.Int).SetString(req.Amount, 10)
	if !ok || amount.Sign() <= 0 || strings.HasPrefix(req.Amount, "+") || strings.HasPrefix(req.Amount, "-") {
		return "", req, errors.New("amount must be a positive source-token unit integer")
	}
	if recipient := strings.TrimSpace(req.Recipient); recipient != "" && (!common.IsHexAddress(recipient) || !strings.EqualFold(recipient, userAddress)) {
		return "", req, errors.New("recipient must match the authenticated wallet")
	}
	req.Recipient = userAddress
	return userAddress, req, nil
}

func bridgeCurrencyAllowed(chainID int64, currency string) bool {
	_, ok := bridgeCurrencies[chainID][strings.ToLower(strings.TrimSpace(currency))]
	return ok
}

func bridgeAvailableOnConfiguredNetwork() error {
	chainID, err := web.AppConfig.Int64("chain_id")
	if err != nil || chainID != models.BridgeDestinationChainID {
		return errors.New("Relay bridge is available only on Robinhood mainnet (chainId 4663); Robinhood Testnet USDGTest cannot receive real Relay bridge orders")
	}
	return nil
}

func verifyRelayQuote(raw json.RawMessage, userAddress string, req models.BridgeQuoteRequest) error {
	var decoded map[string]any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&decoded); err != nil {
		return errors.New("Relay returned invalid JSON")
	}
	details, ok := jsonObject(decoded["details"])
	if !ok {
		return errors.New("Relay quote is missing details")
	}
	if err := verifyRelayCurrency(details, "currencyIn", req.OriginChainID, req.OriginCurrency); err != nil {
		return err
	}
	if err := verifyRelayCurrency(details, "currencyOut", models.BridgeDestinationChainID, models.BridgeDestinationUSDGAddress); err != nil {
		return err
	}
	recipient, ok := details["recipient"].(string)
	if !ok || !common.IsHexAddress(recipient) || !strings.EqualFold(recipient, userAddress) {
		return errors.New("Relay quote recipient does not match the authenticated wallet")
	}
	sender, ok := details["sender"].(string)
	if !ok || !common.IsHexAddress(sender) || !strings.EqualFold(sender, userAddress) {
		return errors.New("Relay quote sender does not match the authenticated wallet")
	}
	if err := verifyRelayTransactionItems(decoded, userAddress, req.OriginChainID); err != nil {
		return err
	}
	return nil
}

func verifyRelayCurrency(details map[string]any, key string, expectedChainID int64, expectedAddress string) error {
	entry, ok := jsonObject(details[key])
	if !ok {
		return errors.New("Relay quote is missing details." + key)
	}
	currency, ok := jsonObject(entry["currency"])
	if !ok {
		return errors.New("Relay quote is missing details." + key + ".currency")
	}
	chainID, ok := jsonInteger(currency["chainId"])
	if !ok || chainID != expectedChainID {
		return errors.New("Relay quote " + key + " chain does not match the request")
	}
	address, ok := currency["address"].(string)
	if !ok || !common.IsHexAddress(address) || !strings.EqualFold(address, expectedAddress) {
		return errors.New("Relay quote " + key + " currency does not match the request")
	}
	return nil
}

func verifyRelayTransactionItems(decoded map[string]any, userAddress string, originChainID int64) error {
	steps, ok := decoded["steps"].([]any)
	if !ok || len(steps) == 0 {
		return errors.New("Relay quote is missing executable steps")
	}
	itemCount := 0
	for _, rawStep := range steps {
		step, ok := jsonObject(rawStep)
		if !ok {
			return errors.New("Relay quote contains an invalid step")
		}
		items, ok := step["items"].([]any)
		if !ok || len(items) == 0 {
			return errors.New("Relay quote step has no executable items")
		}
		for _, rawItem := range items {
			item, ok := jsonObject(rawItem)
			if !ok {
				return errors.New("Relay quote contains an invalid transaction item")
			}
			data, ok := jsonObject(item["data"])
			if !ok {
				return errors.New("Relay quote transaction item is missing data")
			}
			from, ok := data["from"].(string)
			if !ok || !common.IsHexAddress(from) || !strings.EqualFold(from, userAddress) {
				return errors.New("Relay quote transaction sender does not match the authenticated wallet")
			}
			chainID, ok := jsonInteger(data["chainId"])
			if !ok || chainID != originChainID {
				return errors.New("Relay quote transaction chain does not match the source chain")
			}
			itemCount++
		}
	}
	if itemCount == 0 {
		return errors.New("Relay quote has no executable transaction items")
	}
	return nil
}

func jsonObject(value any) (map[string]any, bool) {
	object, ok := value.(map[string]any)
	return object, ok
}

func extractRelayStatusEndpoint(raw json.RawMessage) string {
	var decoded any
	if json.Unmarshal(raw, &decoded) != nil {
		return ""
	}
	for _, value := range findJSONValues(decoded, "endpoint") {
		endpoint, ok := value.(string)
		if !ok {
			continue
		}
		if normalized, err := normalizeRelayStatusEndpoint(endpoint); err == nil {
			return normalized
		}
	}
	return ""
}

func normalizeRelayStatusEndpoint(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if strings.HasPrefix(raw, "/") {
		raw = "https://api.relay.link" + raw
	}
	parsed, err := url.Parse(raw)
	if err != nil || parsed == nil || parsed.User != nil || parsed.Scheme != "https" || !strings.EqualFold(parsed.Hostname(), "api.relay.link") || (parsed.Port() != "" && parsed.Port() != "443") {
		return "", errors.New("Relay status endpoint is invalid")
	}
	if parsed.Path == "" || !strings.HasPrefix(parsed.Path, "/") {
		return "", errors.New("Relay status endpoint is invalid")
	}
	return parsed.String(), nil
}

func extractFirstString(raw json.RawMessage, key string) string {
	var decoded any
	if json.Unmarshal(raw, &decoded) != nil {
		return ""
	}
	for _, value := range findJSONValues(decoded, key) {
		if value, ok := value.(string); ok {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func findJSONValues(value any, key string) []any {
	values := []any{}
	var visit func(any)
	visit = func(current any) {
		switch typed := current.(type) {
		case map[string]any:
			for candidateKey, candidateValue := range typed {
				if candidateKey == key {
					values = append(values, candidateValue)
				}
				visit(candidateValue)
			}
		case []any:
			for _, candidateValue := range typed {
				visit(candidateValue)
			}
		}
	}
	visit(value)
	return values
}

func jsonInteger(value any) (int64, bool) {
	switch typed := value.(type) {
	case json.Number:
		parsed, err := typed.Int64()
		return parsed, err == nil
	case string:
		parsed, ok := new(big.Int).SetString(strings.TrimSpace(typed), 10)
		if !ok || !parsed.IsInt64() {
			return 0, false
		}
		return parsed.Int64(), true
	default:
		return 0, false
	}
}

func normalizeRelayStatus(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "waiting_for_approval", "waiting_for_deposit", "source_confirmed", "processing", "success", "refunded", "failed":
		return strings.ToLower(strings.TrimSpace(raw))
	default:
		return "processing"
	}
}

func newBridgeOrderID() (string, error) {
	bytes := make([]byte, 16)
	if _, err := rand.Read(bytes); err != nil {
		return "", fmt.Errorf("generate bridge order ID: %w", err)
	}
	bytes[6] = bytes[6]&0x0f | 0x40
	bytes[8] = bytes[8]&0x3f | 0x80
	encoded := hex.EncodeToString(bytes)
	return encoded[0:8] + "-" + encoded[8:12] + "-" + encoded[12:16] + "-" + encoded[16:20] + "-" + encoded[20:32], nil
}
