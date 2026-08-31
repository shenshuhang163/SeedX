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
	"strconv"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

const (
	bridgeModeMainnet              = "mainnet"
	bridgeModeTestnet              = "testnet"
	relayMainnetBaseURL            = "https://api.relay.link"
	relayTestnetBaseURL            = "https://api.testnets.relay.link"
	bridgeDefaultSlippageBPS       = 50
	bridgeMaximumSlippageBPS       = 500
	basisPointsDenominator         = 10000
	robinhoodMainnetChainID        = int64(4663)
	ethereumMainnetChainID         = int64(1)
	bscMainnetChainID              = int64(56)
	robinhoodTestnetChainID        = int64(46630)
	sepoliaChainID                 = int64(11155111)
	baseSepoliaChainID             = int64(84532)
	relayResponseLimit       int64 = 1 << 20
)

var mainnetBridgeRoutes = []models.BridgeRouteConfig{
	{
		OriginChainID: ethereumMainnetChainID, OriginChainName: "Ethereum Mainnet",
		OriginCurrency: models.BridgeNativeCurrencyAddress, OriginSymbol: "ETH", OriginDecimals: 18,
		DestinationChainID: robinhoodMainnetChainID, DestinationChainName: "Robinhood Chain Mainnet",
		DestinationCurrency: models.BridgeNativeCurrencyAddress, DestinationSymbol: "ETH", DestinationDecimals: 18,
	},
	{
		OriginChainID: robinhoodMainnetChainID, OriginChainName: "Robinhood Chain Mainnet",
		OriginCurrency: models.BridgeNativeCurrencyAddress, OriginSymbol: "ETH", OriginDecimals: 18,
		DestinationChainID: ethereumMainnetChainID, DestinationChainName: "Ethereum Mainnet",
		DestinationCurrency: models.BridgeNativeCurrencyAddress, DestinationSymbol: "ETH", DestinationDecimals: 18,
	},
	{
		OriginChainID: bscMainnetChainID, OriginChainName: "BNB Smart Chain Mainnet",
		OriginCurrency: "0x55d398326f99059ff775485246999027b3197955", OriginSymbol: "USDT", OriginDecimals: 18,
		DestinationChainID: robinhoodMainnetChainID, DestinationChainName: "Robinhood Chain Mainnet",
		DestinationCurrency: models.BridgeDestinationUSDGAddress, DestinationSymbol: "USDG", DestinationDecimals: 6,
	},
	{
		OriginChainID: robinhoodMainnetChainID, OriginChainName: "Robinhood Chain Mainnet",
		OriginCurrency: models.BridgeDestinationUSDGAddress, OriginSymbol: "USDG", OriginDecimals: 6,
		DestinationChainID: bscMainnetChainID, DestinationChainName: "BNB Smart Chain Mainnet",
		DestinationCurrency: "0x55d398326f99059ff775485246999027b3197955", DestinationSymbol: "USDT", DestinationDecimals: 18,
	},
	{
		OriginChainID: ethereumMainnetChainID, OriginChainName: "Ethereum Mainnet",
		OriginCurrency: "0xdac17f958d2ee523a2206206994597c13d831ec7", OriginSymbol: "USDT", OriginDecimals: 6,
		DestinationChainID: robinhoodMainnetChainID, DestinationChainName: "Robinhood Chain Mainnet",
		DestinationCurrency: models.BridgeDestinationUSDGAddress, DestinationSymbol: "USDG", DestinationDecimals: 6,
	},
	{
		OriginChainID: robinhoodMainnetChainID, OriginChainName: "Robinhood Chain Mainnet",
		OriginCurrency: models.BridgeDestinationUSDGAddress, OriginSymbol: "USDG", OriginDecimals: 6,
		DestinationChainID: ethereumMainnetChainID, DestinationChainName: "Ethereum Mainnet",
		DestinationCurrency: "0xdac17f958d2ee523a2206206994597c13d831ec7", DestinationSymbol: "USDT", DestinationDecimals: 6,
	},
}

var testnetBridgeRoutes = []models.BridgeRouteConfig{
	{
		OriginChainID: sepoliaChainID, OriginChainName: "Sepolia",
		OriginCurrency: models.BridgeNativeCurrencyAddress, OriginSymbol: "ETH", OriginDecimals: 18,
		DestinationChainID: baseSepoliaChainID, DestinationChainName: "Base Sepolia",
		DestinationCurrency: models.BridgeNativeCurrencyAddress, DestinationSymbol: "ETH", DestinationDecimals: 18,
	},
	{
		OriginChainID: baseSepoliaChainID, OriginChainName: "Base Sepolia",
		OriginCurrency: models.BridgeNativeCurrencyAddress, OriginSymbol: "ETH", OriginDecimals: 18,
		DestinationChainID: sepoliaChainID, DestinationChainName: "Sepolia",
		DestinationCurrency: models.BridgeNativeCurrencyAddress, DestinationSymbol: "ETH", DestinationDecimals: 18,
	},
}

var errBridgeDisabled = errors.New("cross-chain bridge is disabled for the active network profile")

type relayHTTPClient interface {
	Do(*http.Request) (*http.Response, error)
}

type bridgeRuntimeConfig struct {
	Mode                string
	RelayBaseURL        string
	SlippageBPS         int
	BalanceCheckEnabled bool
	SourceRPCURLs       map[int64]string
	Routes              []models.BridgeRouteConfig
}

type BridgeService struct {
	httpClient    relayHTTPClient
	balanceReader bridgeBalanceReader
	config        bridgeRuntimeConfig
	configErr     error
}

type RelayAPIError struct {
	HTTPStatus     int
	Message        string
	ErrorCode      string
	InputAmountRaw string
	InputAmount    string
	InputSymbol    string
}

func (e *RelayAPIError) Error() string {
	if e == nil {
		return "Relay request failed"
	}
	if e.ErrorCode != "" {
		return fmt.Sprintf("Relay %s: %s", e.ErrorCode, e.Message)
	}
	return e.Message
}

func (e *RelayAPIError) PublicData() map[string]any {
	return map[string]any{
		"message":        e.Message,
		"errorCode":      e.ErrorCode,
		"inputAmountRaw": e.InputAmountRaw,
		"inputAmount":    e.InputAmount,
		"inputSymbol":    e.InputSymbol,
	}
}

func NewBridgeService() *BridgeService {
	config, err := loadBridgeRuntimeConfig()
	httpClient := &http.Client{Timeout: 15 * time.Second}
	return &BridgeService{
		httpClient:    httpClient,
		balanceReader: &bridgeRPCBalanceReader{httpClient: httpClient},
		config:        config,
		configErr:     err,
	}
}

func (s *BridgeService) repo() *repositories.BridgeRepository {
	return repositories.NewBridgeRepository(app.Store())
}

func (s *BridgeService) runtimeConfig() (bridgeRuntimeConfig, error) {
	if s == nil {
		return bridgeRuntimeConfig{}, errors.New("bridge service is unavailable")
	}
	if s.configErr != nil {
		return bridgeRuntimeConfig{}, s.configErr
	}
	return s.config, nil
}

func (s *BridgeService) Config() (*models.BridgeConfigResponse, error) {
	config, err := s.runtimeConfig()
	if err != nil {
		if errors.Is(err, errBridgeDisabled) {
			return &models.BridgeConfigResponse{
				Enabled:        false,
				DisabledReason: err.Error(),
				SlippageBPS:    bridgeDefaultSlippageBPS,
				Routes:         []models.BridgeRouteConfig{},
			}, nil
		}
		return nil, err
	}
	routes := append([]models.BridgeRouteConfig(nil), config.Routes...)
	return &models.BridgeConfigResponse{
		Enabled: true, Mode: config.Mode, SlippageBPS: config.SlippageBPS,
		BalanceCheckEnabled: config.BalanceCheckEnabled, Routes: routes,
	}, nil
}

func (s *BridgeService) Quote(ctx context.Context, userAddress string, req models.BridgeQuoteRequest) (*models.BridgeQuoteResponse, error) {
	config, err := s.runtimeConfig()
	if err != nil {
		return nil, err
	}
	repository := s.repo()
	if !repository.IsAvailable() {
		return nil, errors.New("bridge audit storage is unavailable")
	}
	userAddress, normalized, route, err := normalizeBridgeQuoteRequest(userAddress, req, config.Routes)
	if err != nil {
		return nil, err
	}
	if err := s.verifyBridgeSourceBalance(ctx, userAddress, normalized, route, config); err != nil {
		return nil, err
	}
	quote, relayRequestID, statusEndpoint, err := s.requestRelayQuote(ctx, userAddress, normalized, route, config)
	if err != nil {
		return nil, normalizeRelayQuoteError(err, normalized, route)
	}
	if err := s.verifyBridgeGasBalance(ctx, userAddress, quote, route, config); err != nil {
		return nil, err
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
		OriginCurrency:      normalized.OriginCurrency,
		Amount:              normalized.Amount,
		DestinationChainID:  normalized.DestinationChainID,
		DestinationCurrency: normalized.DestinationCurrency,
		Recipient:           userAddress,
		Status:              "quoted",
		Quote:               string(quote),
	}
	if err := repository.Create(order, statusEndpoint); err != nil {
		return nil, err
	}
	return &models.BridgeQuoteResponse{
		OrderID:               orderID,
		RelayRequestID:        relayRequestID,
		OriginChainID:         normalized.OriginChainID,
		OriginCurrency:        normalized.OriginCurrency,
		Amount:                normalized.Amount,
		DestinationChainID:    normalized.DestinationChainID,
		DestinationCurrency:   normalized.DestinationCurrency,
		Recipient:             userAddress,
		StatusEndpointPresent: true,
		Quote:                 quote,
		CreatedAt:             createdAt,
	}, nil
}

func (s *BridgeService) Status(ctx context.Context, identifier, userAddress string) (*models.BridgeStatusResponse, error) {
	config, err := s.runtimeConfig()
	if err != nil {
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
	relayStatus, err := s.requestRelayStatus(ctx, statusEndpoint, config.RelayBaseURL)
	if err != nil {
		return nil, err
	}
	status := normalizeRelayStatus(extractFirstString(relayStatus, "status"))
	if err := s.repo().UpdateStatus(order.OrderID, status, string(relayStatus)); err != nil {
		return nil, err
	}
	sourceTxHash, destinationTxHash := extractRelayTransactionHashes(relayStatus)
	if sourceTxHash != "" || destinationTxHash != "" {
		if err := s.repo().RecordRelayTransactions(order.OrderID, sourceTxHash, destinationTxHash); err != nil {
			return nil, err
		}
		if sourceTxHash != "" {
			order.SourceTxHash = sourceTxHash
		}
		if destinationTxHash != "" {
			order.DestinationTxHash = destinationTxHash
		}
	}
	order.Status = status
	order.LastStatus = string(relayStatus)
	order.LastStatusAt = time.Now().In(time.Local).Format(time.RFC3339Nano)
	return &models.BridgeStatusResponse{Order: *order, Relay: relayStatus}, nil
}

func (s *BridgeService) RecordTransactions(identifier, userAddress string, req models.BridgeTransactionReportRequest) (*models.BridgeOrder, error) {
	if _, err := s.runtimeConfig(); err != nil {
		return nil, err
	}
	req.SourceTxHash = strings.ToLower(strings.TrimSpace(req.SourceTxHash))
	req.DestinationTxHash = strings.ToLower(strings.TrimSpace(req.DestinationTxHash))
	if req.SourceTxHash == "" && req.DestinationTxHash == "" {
		return nil, errors.New("at least one bridge transaction hash is required")
	}
	for _, hash := range []string{req.SourceTxHash, req.DestinationTxHash} {
		if hash != "" && !common.IsHexHash(hash) {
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
	if req.SourceTxHash != "" && order.SourceTxHash != "" && !strings.EqualFold(req.SourceTxHash, order.SourceTxHash) {
		return nil, errors.New("source bridge transaction hash conflicts with the existing order")
	}
	if req.DestinationTxHash != "" && order.DestinationTxHash != "" && !strings.EqualFold(req.DestinationTxHash, order.DestinationTxHash) {
		return nil, errors.New("destination bridge transaction hash conflicts with the existing order")
	}
	if err := s.repo().RecordTransactions(order.OrderID, req.SourceTxHash, req.DestinationTxHash); err != nil {
		return nil, err
	}
	updated, _, err := s.repo().GetForUser(order.OrderID, userAddress)
	if err != nil {
		return nil, err
	}
	if updated == nil {
		return nil, errors.New("bridge order not found after transaction update")
	}
	if req.SourceTxHash != "" && !strings.EqualFold(req.SourceTxHash, updated.SourceTxHash) {
		return nil, errors.New("source bridge transaction hash conflicts with the existing order")
	}
	if req.DestinationTxHash != "" && !strings.EqualFold(req.DestinationTxHash, updated.DestinationTxHash) {
		return nil, errors.New("destination bridge transaction hash conflicts with the existing order")
	}
	return updated, nil
}

func (s *BridgeService) ListOrders(query models.BridgeOrderQuery) (*models.PagedResponse[models.BridgeOrder], error) {
	if !s.repo().IsAvailable() {
		return nil, errors.New("bridge audit storage is unavailable")
	}
	return s.repo().List(query)
}

func (s *BridgeService) requestRelayQuote(
	ctx context.Context,
	userAddress string,
	req models.BridgeQuoteRequest,
	route models.BridgeRouteConfig,
	config bridgeRuntimeConfig,
) (json.RawMessage, string, string, error) {
	payload := map[string]any{
		"user":                userAddress,
		"originChainId":       req.OriginChainID,
		"destinationChainId":  req.DestinationChainID,
		"originCurrency":      req.OriginCurrency,
		"destinationCurrency": req.DestinationCurrency,
		"amount":              req.Amount,
		"tradeType":           "EXACT_INPUT",
		"recipient":           userAddress,
		"refundTo":            userAddress,
		"slippageTolerance":   strconv.Itoa(config.SlippageBPS),
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, "", "", err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, config.RelayBaseURL+"/quote/v2", bytes.NewReader(body))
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
	if err := verifyRelayQuote(responseBody, userAddress, req, route, config.SlippageBPS); err != nil {
		return nil, "", "", err
	}
	statusEndpoint, err := extractRelayStatusEndpoint(responseBody, config.RelayBaseURL)
	if err != nil {
		return nil, "", "", err
	}
	relayRequestID, err := extractRelayRequestID(responseBody, statusEndpoint)
	if err != nil {
		return nil, "", "", err
	}
	if relayRequestID == "" {
		return nil, "", "", errors.New("Relay quote is missing a requestId")
	}
	if statusEndpoint == "" {
		statusEndpoint, err = normalizeRelayStatusEndpoint(
			"/intents/status/v3?requestId="+url.QueryEscape(relayRequestID),
			config.RelayBaseURL,
		)
		if err != nil {
			return nil, "", "", err
		}
	}
	return responseBody, relayRequestID, statusEndpoint, nil
}

func (s *BridgeService) requestRelayStatus(ctx context.Context, endpoint, relayBaseURL string) (json.RawMessage, error) {
	endpoint, err := normalizeRelayStatusEndpoint(endpoint, relayBaseURL)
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
	body, err := io.ReadAll(io.LimitReader(resp.Body, relayResponseLimit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(body)) > relayResponseLimit {
		return nil, errors.New("Relay response exceeds 1 MiB")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		message := extractFirstString(body, "message")
		errorCode := extractFirstString(body, "errorCode")
		if message == "" {
			message = fmt.Sprintf("Relay request failed with status %d", resp.StatusCode)
		}
		return nil, &RelayAPIError{
			HTTPStatus: resp.StatusCode,
			Message:    message,
			ErrorCode:  errorCode,
		}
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

func loadBridgeRuntimeConfig() (bridgeRuntimeConfig, error) {
	enabled, err := web.AppConfig.Bool("chain_bridge_enabled")
	if err != nil || !enabled {
		return bridgeRuntimeConfig{}, errBridgeDisabled
	}
	configuredMode := web.AppConfig.DefaultString("bridge_mode", "")
	chainID, chainIDErr := web.AppConfig.Int64("chain_id")
	mode, err := resolveBridgeMode(configuredMode, chainID, chainIDErr == nil)
	if err != nil {
		return bridgeRuntimeConfig{}, err
	}
	routes, err := bridgeRoutesForMode(mode)
	if err != nil {
		return bridgeRuntimeConfig{}, err
	}
	defaultRelayBaseURL := relayMainnetBaseURL
	if mode == bridgeModeTestnet {
		defaultRelayBaseURL = relayTestnetBaseURL
	}
	relayBaseURL := strings.TrimSpace(web.AppConfig.DefaultString("bridge_relay_api_url", ""))
	if relayBaseURL == "" {
		relayBaseURL = defaultRelayBaseURL
	}
	relayBaseURL, err = normalizeRelayBaseURL(relayBaseURL, true)
	if err != nil {
		return bridgeRuntimeConfig{}, fmt.Errorf("bridge_relay_api_url: %w", err)
	}
	slippageBPS, err := parseBridgeSlippageBPS(web.AppConfig.DefaultString(
		"bridge_slippage_bps",
		strconv.Itoa(bridgeDefaultSlippageBPS),
	))
	if err != nil {
		return bridgeRuntimeConfig{}, err
	}
	balanceCheckDefault := mode == bridgeModeMainnet
	balanceCheckEnabled, err := strconv.ParseBool(strings.TrimSpace(web.AppConfig.DefaultString(
		"bridge_balance_check_enabled",
		strconv.FormatBool(balanceCheckDefault),
	)))
	if err != nil {
		return bridgeRuntimeConfig{}, errors.New("bridge_balance_check_enabled must be true or false")
	}
	sourceRPCURLs, err := loadBridgeSourceRPCURLs(mode, balanceCheckEnabled)
	if err != nil {
		return bridgeRuntimeConfig{}, err
	}
	return bridgeRuntimeConfig{
		Mode:                mode,
		RelayBaseURL:        relayBaseURL,
		SlippageBPS:         slippageBPS,
		BalanceCheckEnabled: balanceCheckEnabled,
		SourceRPCURLs:       sourceRPCURLs,
		Routes:              routes,
	}, nil
}

func loadBridgeSourceRPCURLs(mode string, enabled bool) (map[int64]string, error) {
	if !enabled {
		return map[int64]string{}, nil
	}
	if mode != bridgeModeMainnet {
		return nil, errors.New("bridge balance checks currently require bridge_mode=mainnet")
	}
	configured := map[int64]struct {
		key      string
		fallback string
	}{
		ethereumMainnetChainID: {key: "bridge_ethereum_rpc_url"},
		bscMainnetChainID:      {key: "bridge_bsc_rpc_url"},
		robinhoodMainnetChainID: {
			key:      "bridge_robinhood_rpc_urls",
			fallback: strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_urls", "")),
		},
	}
	result := make(map[int64]string, len(configured))
	for chainID, entry := range configured {
		raw := strings.TrimSpace(web.AppConfig.DefaultString(entry.key, entry.fallback))
		endpoint, err := normalizeBridgeRPCURLs(raw)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", entry.key, err)
		}
		result[chainID] = endpoint
	}
	return result, nil
}

func normalizeBridgeRPCURLs(raw string) (string, error) {
	seen := make(map[string]bool)
	endpoints := make([]string, 0, 2)
	for _, candidate := range strings.Split(raw, ",") {
		candidate = strings.TrimSpace(candidate)
		if candidate == "" {
			continue
		}
		endpoint, err := normalizeBridgeRPCURL(candidate)
		if err != nil {
			return "", err
		}
		if !seen[endpoint] {
			seen[endpoint] = true
			endpoints = append(endpoints, endpoint)
		}
	}
	if len(endpoints) == 0 {
		return "", errors.New("at least one private HTTPS RPC URL is required")
	}
	return strings.Join(endpoints, ","), nil
}

func normalizeBridgeRPCURL(raw string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil || parsed.Fragment != "" {
		return "", errors.New("must be an absolute HTTPS URL without userinfo or fragment")
	}
	return strings.TrimRight(parsed.String(), "/"), nil
}

func normalizeRelayQuoteError(err error, req models.BridgeQuoteRequest, route models.BridgeRouteConfig) error {
	var relayErr *RelayAPIError
	if !errors.As(err, &relayErr) {
		return err
	}
	copyErr := *relayErr
	copyErr.InputAmountRaw = req.Amount
	amount, ok := parseUnsignedInteger(req.Amount, false)
	if ok {
		copyErr.InputAmount = formatBridgeUnits(amount, route.OriginDecimals)
	}
	copyErr.InputSymbol = route.OriginSymbol
	switch strings.ToUpper(strings.TrimSpace(copyErr.ErrorCode)) {
	case "AMOUNT_TOO_LOW":
		copyErr.Message = fmt.Sprintf("跨链金额过低（%s %s），不足以覆盖 Relay 当前费用，请提高金额后重试", copyErr.InputAmount, route.OriginSymbol)
	case "NO_SWAP_ROUTES_FOUND":
		copyErr.Message = fmt.Sprintf("Relay 当前未找到 %s %s 的可用路线，通常是金额过低或流动性暂不可用，请提高金额后重试", copyErr.InputAmount, route.OriginSymbol)
	}
	return &copyErr
}

func resolveBridgeMode(configuredMode string, chainID int64, chainIDConfigured bool) (string, error) {
	mode := strings.ToLower(strings.TrimSpace(configuredMode))
	if mode == "" {
		if !chainIDConfigured {
			return "", errors.New("bridge_mode is required when chain_id is not configured")
		}
		switch chainID {
		case models.BridgeDestinationChainID:
			return bridgeModeMainnet, nil
		case robinhoodTestnetChainID:
			return bridgeModeTestnet, nil
		default:
			return "", fmt.Errorf("bridge_mode is required for configured chain_id %d", chainID)
		}
	}
	if mode != bridgeModeMainnet && mode != bridgeModeTestnet {
		return "", errors.New("bridge_mode must be mainnet or testnet")
	}
	if chainIDConfigured {
		if chainID == models.BridgeDestinationChainID && mode != bridgeModeMainnet {
			return "", errors.New("bridge_mode testnet conflicts with Robinhood mainnet chain_id 4663")
		}
		if chainID == robinhoodTestnetChainID && mode != bridgeModeTestnet {
			return "", errors.New("bridge_mode mainnet conflicts with Robinhood testnet chain_id 46630")
		}
	}
	return mode, nil
}

func parseBridgeSlippageBPS(raw string) (int, error) {
	slippageBPS, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || slippageBPS < 0 || slippageBPS > bridgeMaximumSlippageBPS {
		return 0, fmt.Errorf("bridge_slippage_bps must be an integer from 0 to %d", bridgeMaximumSlippageBPS)
	}
	return slippageBPS, nil
}

func bridgeRoutesForMode(mode string) ([]models.BridgeRouteConfig, error) {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case bridgeModeMainnet:
		return append([]models.BridgeRouteConfig(nil), mainnetBridgeRoutes...), nil
	case bridgeModeTestnet:
		return append([]models.BridgeRouteConfig(nil), testnetBridgeRoutes...), nil
	default:
		return nil, errors.New("bridge_mode must be mainnet or testnet")
	}
}

func normalizeBridgeQuoteRequest(
	userAddress string,
	req models.BridgeQuoteRequest,
	routes []models.BridgeRouteConfig,
) (string, models.BridgeQuoteRequest, models.BridgeRouteConfig, error) {
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	if !common.IsHexAddress(userAddress) {
		return "", req, models.BridgeRouteConfig{}, errors.New("authenticated wallet address is invalid")
	}
	req.OriginCurrency = strings.ToLower(strings.TrimSpace(req.OriginCurrency))
	req.DestinationCurrency = strings.ToLower(strings.TrimSpace(req.DestinationCurrency))
	route, ok := findBridgeRoute(routes, req)
	if !ok {
		return "", req, models.BridgeRouteConfig{}, errors.New("requested bridge route is not enabled in the active bridge mode")
	}
	req.Amount = strings.TrimSpace(req.Amount)
	amount, ok := parseUnsignedInteger(req.Amount, false)
	if !ok || amount.Sign() <= 0 {
		return "", req, models.BridgeRouteConfig{}, errors.New("amount must be a positive source-token unit integer")
	}
	if recipient := strings.TrimSpace(req.Recipient); recipient != "" && (!common.IsHexAddress(recipient) || !strings.EqualFold(recipient, userAddress)) {
		return "", req, models.BridgeRouteConfig{}, errors.New("recipient must match the authenticated wallet")
	}
	req.Recipient = userAddress
	return userAddress, req, route, nil
}

func findBridgeRoute(routes []models.BridgeRouteConfig, req models.BridgeQuoteRequest) (models.BridgeRouteConfig, bool) {
	for _, route := range routes {
		if route.OriginChainID == req.OriginChainID &&
			route.DestinationChainID == req.DestinationChainID &&
			strings.EqualFold(route.OriginCurrency, req.OriginCurrency) &&
			strings.EqualFold(route.DestinationCurrency, req.DestinationCurrency) {
			return route, true
		}
	}
	return models.BridgeRouteConfig{}, false
}

func verifyRelayQuote(
	raw json.RawMessage,
	userAddress string,
	req models.BridgeQuoteRequest,
	route models.BridgeRouteConfig,
	slippageBPS int,
) error {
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
	if _, _, err := verifyRelayCurrency(
		details,
		"currencyIn",
		route.OriginChainID,
		route.OriginCurrency,
		route.OriginSymbol,
		route.OriginDecimals,
		req.Amount,
		false,
	); err != nil {
		return err
	}
	outputAmount, minimumOutput, err := verifyRelayCurrency(
		details,
		"currencyOut",
		route.DestinationChainID,
		route.DestinationCurrency,
		route.DestinationSymbol,
		route.DestinationDecimals,
		"",
		true,
	)
	if err != nil {
		return err
	}
	minimumAllowed := new(big.Int).Mul(new(big.Int).Set(outputAmount), big.NewInt(int64(basisPointsDenominator-slippageBPS)))
	minimumAllowed.Div(minimumAllowed, big.NewInt(basisPointsDenominator))
	if minimumOutput.Cmp(minimumAllowed) < 0 {
		return errors.New("Relay quote exceeds the configured slippage limit")
	}
	recipient, ok := details["recipient"].(string)
	if !ok || !common.IsHexAddress(recipient) || !strings.EqualFold(recipient, userAddress) {
		return errors.New("Relay quote recipient does not match the authenticated wallet")
	}
	sender, ok := details["sender"].(string)
	if !ok || !common.IsHexAddress(sender) || !strings.EqualFold(sender, userAddress) {
		return errors.New("Relay quote sender does not match the authenticated wallet")
	}
	return verifyRelayTransactionItems(decoded, userAddress, req)
}

func verifyRelayCurrency(
	details map[string]any,
	key string,
	expectedChainID int64,
	expectedAddress, expectedSymbol string,
	expectedDecimals int,
	expectedAmount string,
	requireMinimum bool,
) (*big.Int, *big.Int, error) {
	entry, ok := jsonObject(details[key])
	if !ok {
		return nil, nil, errors.New("Relay quote is missing details." + key)
	}
	currency, ok := jsonObject(entry["currency"])
	if !ok {
		return nil, nil, errors.New("Relay quote is missing details." + key + ".currency")
	}
	chainID, ok := jsonInteger(currency["chainId"])
	if !ok || chainID != expectedChainID {
		return nil, nil, errors.New("Relay quote " + key + " chain does not match the request")
	}
	address, ok := currency["address"].(string)
	if !ok || !common.IsHexAddress(address) || !strings.EqualFold(address, expectedAddress) {
		return nil, nil, errors.New("Relay quote " + key + " currency does not match the request")
	}
	symbol, ok := currency["symbol"].(string)
	if !ok || !strings.EqualFold(strings.TrimSpace(symbol), expectedSymbol) {
		return nil, nil, errors.New("Relay quote " + key + " symbol does not match the configured route")
	}
	decimals, ok := jsonInteger(currency["decimals"])
	if !ok || decimals != int64(expectedDecimals) {
		return nil, nil, errors.New("Relay quote " + key + " decimals do not match the configured route")
	}
	amountText, ok := entry["amount"].(string)
	if !ok {
		return nil, nil, errors.New("Relay quote " + key + " amount is missing")
	}
	amount, ok := parseUnsignedInteger(amountText, false)
	if !ok || amount.Sign() <= 0 {
		return nil, nil, errors.New("Relay quote " + key + " amount is invalid")
	}
	if expectedAmount != "" && amountText != expectedAmount {
		return nil, nil, errors.New("Relay quote currencyIn amount does not match the request")
	}
	minimumAmount := new(big.Int).Set(amount)
	if requireMinimum {
		minimumText, ok := entry["minimumAmount"].(string)
		if !ok {
			return nil, nil, errors.New("Relay quote " + key + " minimumAmount is missing")
		}
		minimumAmount, ok = parseUnsignedInteger(minimumText, false)
		if !ok || minimumAmount.Sign() <= 0 || minimumAmount.Cmp(amount) > 0 {
			return nil, nil, errors.New("Relay quote " + key + " minimumAmount is invalid")
		}
	}
	return amount, minimumAmount, nil
}

func verifyRelayTransactionItems(decoded map[string]any, userAddress string, req models.BridgeQuoteRequest) error {
	steps, ok := decoded["steps"].([]any)
	if !ok || len(steps) == 0 {
		return errors.New("Relay quote is missing executable steps")
	}
	itemCount := 0
	totalValue := new(big.Int)
	for _, rawStep := range steps {
		step, ok := jsonObject(rawStep)
		if !ok {
			return errors.New("Relay quote contains an invalid step")
		}
		kind, ok := step["kind"].(string)
		if !ok || kind != "transaction" {
			return errors.New("Relay quote contains a non-transaction or unknown step")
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
			to, ok := data["to"].(string)
			if !ok || !common.IsHexAddress(to) {
				return errors.New("Relay quote transaction target is invalid")
			}
			callData, ok := data["data"].(string)
			if !ok || !strings.HasPrefix(callData, "0x") {
				return errors.New("Relay quote transaction calldata is invalid")
			}
			if _, err := hexutil.Decode(callData); err != nil {
				return errors.New("Relay quote transaction calldata is invalid")
			}
			value, ok := data["value"].(string)
			if !ok {
				return errors.New("Relay quote transaction value is missing")
			}
			parsedValue, ok := parseUnsignedInteger(value, true)
			if !ok {
				return errors.New("Relay quote transaction value is invalid")
			}
			totalValue.Add(totalValue, parsedValue)
			chainID, ok := jsonInteger(data["chainId"])
			if !ok || chainID != req.OriginChainID {
				return errors.New("Relay quote transaction chain does not match the source chain")
			}
			itemCount++
		}
	}
	if itemCount == 0 {
		return errors.New("Relay quote has no executable transaction items")
	}
	if strings.EqualFold(req.OriginCurrency, models.BridgeNativeCurrencyAddress) {
		expectedValue, ok := parseUnsignedInteger(req.Amount, false)
		if !ok || totalValue.Cmp(expectedValue) != 0 {
			return errors.New("Relay quote native transaction value does not match the requested amount")
		}
	} else if totalValue.Sign() != 0 {
		return errors.New("Relay quote ERC-20 transaction value must be zero")
	}
	return nil
}

func jsonObject(value any) (map[string]any, bool) {
	object, ok := value.(map[string]any)
	return object, ok
}

func extractRelayStatusEndpoint(raw json.RawMessage, relayBaseURL string) (string, error) {
	var decoded map[string]any
	if json.Unmarshal(raw, &decoded) != nil {
		return "", errors.New("Relay returned invalid JSON")
	}
	steps, _ := decoded["steps"].([]any)
	endpoint := ""
	for _, rawStep := range steps {
		step, ok := jsonObject(rawStep)
		if !ok {
			continue
		}
		items, _ := step["items"].([]any)
		for _, rawItem := range items {
			item, ok := jsonObject(rawItem)
			if !ok {
				continue
			}
			check, ok := jsonObject(item["check"])
			if !ok {
				continue
			}
			rawEndpoint, ok := check["endpoint"].(string)
			if !ok || strings.TrimSpace(rawEndpoint) == "" {
				return "", errors.New("Relay quote contains an invalid status endpoint")
			}
			normalized, err := normalizeRelayStatusEndpoint(rawEndpoint, relayBaseURL)
			if err != nil {
				return "", err
			}
			if endpoint != "" && endpoint != normalized {
				return "", errors.New("Relay quote contains conflicting status endpoints")
			}
			endpoint = normalized
		}
	}
	return endpoint, nil
}

func normalizeRelayBaseURL(raw string, requireHTTPS bool) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed == nil || parsed.User != nil || parsed.Hostname() == "" {
		return "", errors.New("Relay API URL is invalid")
	}
	if requireHTTPS && parsed.Scheme != "https" {
		return "", errors.New("Relay API URL must use HTTPS")
	}
	if parsed.Scheme != "https" && parsed.Scheme != "http" {
		return "", errors.New("Relay API URL is invalid")
	}
	if parsed.RawQuery != "" || parsed.Fragment != "" || (parsed.Path != "" && parsed.Path != "/") {
		return "", errors.New("Relay API URL must be an origin without a path, query, or fragment")
	}
	return parsed.Scheme + "://" + parsed.Host, nil
}

func normalizeRelayStatusEndpoint(raw, relayBaseURL string) (string, error) {
	normalizedBase, err := normalizeRelayBaseURL(relayBaseURL, false)
	if err != nil {
		return "", errors.New("Relay status endpoint is invalid")
	}
	base, _ := url.Parse(normalizedBase + "/")
	candidate, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return "", errors.New("Relay status endpoint is invalid")
	}
	resolved := base.ResolveReference(candidate)
	if resolved == nil || resolved.User != nil || resolved.Fragment != "" || !sameURLOrigin(base, resolved) {
		return "", errors.New("Relay status endpoint is invalid")
	}
	if resolved.Path == "" || !strings.HasPrefix(resolved.Path, "/") {
		return "", errors.New("Relay status endpoint is invalid")
	}
	return resolved.String(), nil
}

func sameURLOrigin(left, right *url.URL) bool {
	if left == nil || right == nil ||
		!strings.EqualFold(left.Scheme, right.Scheme) ||
		!strings.EqualFold(left.Hostname(), right.Hostname()) {
		return false
	}
	return effectiveURLPort(left) == effectiveURLPort(right)
}

func effectiveURLPort(parsed *url.URL) string {
	if parsed.Port() != "" {
		return parsed.Port()
	}
	if strings.EqualFold(parsed.Scheme, "https") {
		return "443"
	}
	if strings.EqualFold(parsed.Scheme, "http") {
		return "80"
	}
	return ""
}

func extractRelayRequestID(raw json.RawMessage, statusEndpoint string) (string, error) {
	var decoded map[string]any
	if json.Unmarshal(raw, &decoded) != nil {
		return "", errors.New("Relay returned invalid JSON")
	}
	requestID := ""
	steps, _ := decoded["steps"].([]any)
	for _, rawStep := range steps {
		step, ok := jsonObject(rawStep)
		if !ok {
			continue
		}
		if err := mergeRelayRequestID(&requestID, step["requestId"]); err != nil {
			return "", err
		}
		items, _ := step["items"].([]any)
		for _, rawItem := range items {
			item, ok := jsonObject(rawItem)
			if !ok {
				continue
			}
			if err := mergeRelayRequestID(&requestID, item["requestId"]); err != nil {
				return "", err
			}
		}
	}
	endpointRequestID := relayRequestIDFromEndpoint(statusEndpoint)
	if endpointRequestID != "" {
		if err := mergeRelayRequestID(&requestID, endpointRequestID); err != nil {
			return "", err
		}
	}
	return requestID, nil
}

func mergeRelayRequestID(destination *string, raw any) error {
	value, ok := raw.(string)
	if !ok {
		if raw == nil {
			return nil
		}
		return errors.New("Relay quote contains an invalid requestId")
	}
	value = strings.TrimSpace(value)
	if value == "" || len(value) > 160 {
		return errors.New("Relay quote contains an invalid requestId")
	}
	if *destination != "" && *destination != value {
		return errors.New("Relay quote contains conflicting requestId values")
	}
	*destination = value
	return nil
}

func relayRequestIDFromEndpoint(endpoint string) string {
	parsed, err := url.Parse(strings.TrimSpace(endpoint))
	if err != nil || parsed == nil {
		return ""
	}
	for key, values := range parsed.Query() {
		if !strings.EqualFold(key, "requestId") || len(values) == 0 {
			continue
		}
		return strings.TrimSpace(values[0])
	}
	path := strings.Trim(parsed.Path, "/")
	segments := strings.Split(path, "/")
	for index := range segments {
		if segments[index] == "requests" && index+2 < len(segments) && segments[index+1] == "v2" {
			return strings.TrimSpace(segments[index+2])
		}
	}
	return ""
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

func extractRelayTransactionHashes(raw json.RawMessage) (string, string) {
	var decoded map[string]any
	if json.Unmarshal(raw, &decoded) != nil {
		return "", ""
	}
	return firstRelayTransactionHash(decoded["inTxHashes"]), firstRelayTransactionHash(decoded["txHashes"])
}

func firstRelayTransactionHash(raw any) string {
	values, ok := raw.([]any)
	if !ok {
		return ""
	}
	for _, rawValue := range values {
		value, ok := rawValue.(string)
		if !ok {
			continue
		}
		value = strings.ToLower(strings.TrimSpace(value))
		if common.IsHexHash(value) {
			return value
		}
	}
	return ""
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

func parseUnsignedInteger(value string, allowZero bool) (*big.Int, bool) {
	value = strings.TrimSpace(value)
	if value == "" || strings.HasPrefix(value, "+") || strings.HasPrefix(value, "-") {
		return nil, false
	}
	parsed, ok := new(big.Int).SetString(value, 10)
	if !ok || parsed.Sign() < 0 || (!allowZero && parsed.Sign() == 0) {
		return nil, false
	}
	return parsed, true
}

func normalizeRelayStatus(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "waiting", "waiting_for_deposit":
		return "waiting_for_deposit"
	case "waiting_for_approval":
		return "waiting_for_approval"
	case "depositing", "received", "source_confirmed":
		return "source_confirmed"
	case "pending", "submitted", "delayed", "processing":
		return "processing"
	case "success", "complete", "completed":
		return "success"
	case "refund", "refunded", "fallback":
		return "refunded"
	case "failure", "failed", "error":
		return "failed"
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
