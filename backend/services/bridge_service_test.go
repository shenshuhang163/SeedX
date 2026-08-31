package services

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"seedx-launchpad/backend/models"
)

const (
	bridgeTestWallet    = "0x7dad51eE31040dA59a7Fe5fF60B3E8Fd499d1D31"
	bridgeTestRequestID = "0x9c7f358d026090a3d714e30eb0559b778cd33eb6984edc2b1c9d22e1fa61ea4f"
)

type relayHTTPClientFunc func(*http.Request) (*http.Response, error)

func (f relayHTTPClientFunc) Do(req *http.Request) (*http.Response, error) {
	return f(req)
}

func TestResolveBridgeModeDefaultsAndEnvironmentIsolation(t *testing.T) {
	tests := []struct {
		name       string
		configured string
		chainID    int64
		hasChainID bool
		want       string
		wantError  bool
	}{
		{name: "Robinhood mainnet default", chainID: models.BridgeDestinationChainID, hasChainID: true, want: bridgeModeMainnet},
		{name: "Robinhood testnet default", chainID: robinhoodTestnetChainID, hasChainID: true, want: bridgeModeTestnet},
		{name: "explicit testnet on legacy environment", configured: bridgeModeTestnet, chainID: 97, hasChainID: true, want: bridgeModeTestnet},
		{name: "mainnet cannot select testnet", configured: bridgeModeTestnet, chainID: models.BridgeDestinationChainID, hasChainID: true, wantError: true},
		{name: "testnet cannot select mainnet", configured: bridgeModeMainnet, chainID: robinhoodTestnetChainID, hasChainID: true, wantError: true},
		{name: "unknown chain needs explicit mode", chainID: 97, hasChainID: true, wantError: true},
		{name: "missing chain needs explicit mode", wantError: true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := resolveBridgeMode(test.configured, test.chainID, test.hasChainID)
			if test.wantError {
				if err == nil {
					t.Fatalf("expected an error, got mode %q", got)
				}
				return
			}
			if err != nil || got != test.want {
				t.Fatalf("resolveBridgeMode() = %q, %v; want %q", got, err, test.want)
			}
		})
	}
}

func TestBridgeRoutesAndSlippageConfiguration(t *testing.T) {
	testnetRoutes, err := bridgeRoutesForMode(bridgeModeTestnet)
	if err != nil {
		t.Fatal(err)
	}
	if len(testnetRoutes) != 2 {
		t.Fatalf("testnet route count = %d, want 2", len(testnetRoutes))
	}
	if testnetRoutes[0].OriginChainID != sepoliaChainID ||
		testnetRoutes[0].DestinationChainID != baseSepoliaChainID ||
		!strings.EqualFold(testnetRoutes[0].OriginCurrency, models.BridgeNativeCurrencyAddress) ||
		testnetRoutes[0].OriginDecimals != 18 {
		t.Fatalf("unexpected Sepolia route: %+v", testnetRoutes[0])
	}
	mainnetRoutes, err := bridgeRoutesForMode(bridgeModeMainnet)
	if err != nil {
		t.Fatal(err)
	}
	if len(mainnetRoutes) != 6 {
		t.Fatalf("mainnet route count = %d, want 6", len(mainnetRoutes))
	}
	wantRoutes := []struct {
		originChainID, destinationChainID   int64
		originSymbol, destinationSymbol     string
		originDecimals, destinationDecimals int
	}{
		{1, 4663, "ETH", "ETH", 18, 18},
		{4663, 1, "ETH", "ETH", 18, 18},
		{56, 4663, "USDT", "USDG", 18, 6},
		{4663, 56, "USDG", "USDT", 6, 18},
		{1, 4663, "USDT", "USDG", 6, 6},
		{4663, 1, "USDG", "USDT", 6, 6},
	}
	for i, want := range wantRoutes {
		got := mainnetRoutes[i]
		if got.OriginChainID != want.originChainID || got.DestinationChainID != want.destinationChainID ||
			got.OriginSymbol != want.originSymbol || got.DestinationSymbol != want.destinationSymbol ||
			got.OriginDecimals != want.originDecimals || got.DestinationDecimals != want.destinationDecimals {
			t.Fatalf("mainnet route %d = %+v, want %+v", i, got, want)
		}
	}
	if _, err := parseBridgeSlippageBPS("100"); err != nil {
		t.Fatalf("100 bps must be accepted: %v", err)
	}
	if _, err := parseBridgeSlippageBPS("501"); err == nil {
		t.Fatal("slippage above the 500 bps hard limit must be rejected")
	}
}

func TestNormalizeBridgeQuoteRequestPinsRecipientAndStrictRoute(t *testing.T) {
	route := testnetBridgeRoutes[0]
	user, req, matchedRoute, err := normalizeBridgeQuoteRequest(bridgeTestWallet, models.BridgeQuoteRequest{
		OriginChainID:       route.OriginChainID,
		OriginCurrency:      route.OriginCurrency,
		DestinationChainID:  route.DestinationChainID,
		DestinationCurrency: route.DestinationCurrency,
		Amount:              "1000000000000000",
	}, testnetBridgeRoutes)
	if err != nil {
		t.Fatalf("normalize quote: %v", err)
	}
	if req.Recipient != user || !strings.EqualFold(user, bridgeTestWallet) {
		t.Fatalf("recipient was not pinned to authenticated wallet: user=%s recipient=%s", user, req.Recipient)
	}
	if matchedRoute.OriginChainID != sepoliaChainID || matchedRoute.DestinationChainID != baseSepoliaChainID {
		t.Fatalf("wrong matched route: %+v", matchedRoute)
	}

	req.DestinationChainID = models.BridgeDestinationChainID
	req.DestinationCurrency = models.BridgeDestinationUSDGAddress
	if _, _, _, err := normalizeBridgeQuoteRequest(bridgeTestWallet, req, testnetBridgeRoutes); err == nil {
		t.Fatal("mainnet destination must be rejected while testnet mode is active")
	}
}

func TestNormalizeBridgeQuoteRequestRejectsRecipientAndRouteSubstitution(t *testing.T) {
	route := mainnetBridgeRoutes[2]
	baseRequest := models.BridgeQuoteRequest{
		OriginChainID:       route.OriginChainID,
		OriginCurrency:      route.OriginCurrency,
		DestinationChainID:  route.DestinationChainID,
		DestinationCurrency: route.DestinationCurrency,
		Amount:              "100000000",
		Recipient:           "0x000000000000000000000000000000000000dEaD",
	}
	if _, _, _, err := normalizeBridgeQuoteRequest(bridgeTestWallet, baseRequest, mainnetBridgeRoutes); err == nil || !strings.Contains(err.Error(), "recipient") {
		t.Fatalf("expected recipient substitution rejection, got %v", err)
	}
	baseRequest.Recipient = ""
	baseRequest.OriginCurrency = "0x000000000000000000000000000000000000dEaD"
	if _, _, _, err := normalizeBridgeQuoteRequest(bridgeTestWallet, baseRequest, mainnetBridgeRoutes); err == nil || !strings.Contains(err.Error(), "route") {
		t.Fatalf("expected route allowlist rejection, got %v", err)
	}
	baseRequest.OriginCurrency = route.OriginCurrency
	baseRequest.DestinationCurrency = ""
	if _, _, _, err := normalizeBridgeQuoteRequest(bridgeTestWallet, baseRequest, mainnetBridgeRoutes); err == nil {
		t.Fatal("destinationCurrency is required to select an allowlisted route")
	}
}

func TestVerifyRelayQuoteStrictlyValidatesAmountsAndTransactions(t *testing.T) {
	route := testnetBridgeRoutes[0]
	req := testnetBridgeQuoteRequest(route)
	valid := testnetRelayQuote(route, req, true, true)
	if err := verifyRelayQuote(mustJSON(t, valid), strings.ToLower(bridgeTestWallet), req, route, 100); err != nil {
		t.Fatalf("expected valid Relay quote, got %v", err)
	}

	tests := []struct {
		name   string
		mutate func(map[string]any)
		match  string
	}{
		{
			name: "input amount",
			mutate: func(quote map[string]any) {
				currencyEntry(quote, "currencyIn")["amount"] = "1"
			},
			match: "amount",
		},
		{
			name: "destination currency",
			mutate: func(quote map[string]any) {
				currencyObject(quote, "currencyOut")["address"] = "0x000000000000000000000000000000000000dEaD"
			},
			match: "currency",
		},
		{
			name: "slippage limit",
			mutate: func(quote map[string]any) {
				currencyEntry(quote, "currencyOut")["minimumAmount"] = "980000000000000"
			},
			match: "slippage",
		},
		{
			name: "signature step",
			mutate: func(quote map[string]any) {
				firstStep(quote)["kind"] = "signature"
			},
			match: "non-transaction",
		},
		{
			name: "missing target",
			mutate: func(quote map[string]any) {
				delete(firstTransactionData(quote), "to")
			},
			match: "target",
		},
		{
			name: "invalid calldata",
			mutate: func(quote map[string]any) {
				firstTransactionData(quote)["data"] = "not-hex"
			},
			match: "calldata",
		},
		{
			name: "missing value",
			mutate: func(quote map[string]any) {
				delete(firstTransactionData(quote), "value")
			},
			match: "value",
		},
		{
			name: "native value exceeds amount",
			mutate: func(quote map[string]any) {
				firstTransactionData(quote)["value"] = "2000000000000000"
			},
			match: "native transaction value",
		},
		{
			name: "wrong transaction chain",
			mutate: func(quote map[string]any) {
				firstTransactionData(quote)["chainId"] = baseSepoliaChainID
			},
			match: "source chain",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			quote := testnetRelayQuote(route, req, true, true)
			test.mutate(quote)
			err := verifyRelayQuote(mustJSON(t, quote), strings.ToLower(bridgeTestWallet), req, route, 100)
			if err == nil || !strings.Contains(err.Error(), test.match) {
				t.Fatalf("expected error containing %q, got %v", test.match, err)
			}
		})
	}
}

func TestVerifyRelayQuoteRejectsNativeValueOnMainnetERC20Route(t *testing.T) {
	route := mainnetBridgeRoutes[2]
	req := models.BridgeQuoteRequest{
		OriginChainID:       route.OriginChainID,
		OriginCurrency:      strings.ToLower(route.OriginCurrency),
		DestinationChainID:  route.DestinationChainID,
		DestinationCurrency: strings.ToLower(route.DestinationCurrency),
		Amount:              "100000000",
		Recipient:           strings.ToLower(bridgeTestWallet),
	}
	quote := testnetRelayQuote(route, req, true, true)
	currencyEntry(quote, "currencyOut")["amount"] = "100000000"
	currencyEntry(quote, "currencyOut")["minimumAmount"] = "99000000"
	firstTransactionData(quote)["value"] = "1"
	err := verifyRelayQuote(mustJSON(t, quote), strings.ToLower(bridgeTestWallet), req, route, 100)
	if err == nil || !strings.Contains(err.Error(), "ERC-20 transaction value") {
		t.Fatalf("expected ERC-20 native value rejection, got %v", err)
	}
}

func TestRequestRelayQuotePinsRefundAndUsesTestnetSettings(t *testing.T) {
	route := testnetBridgeRoutes[0]
	req := testnetBridgeQuoteRequest(route)
	service := &BridgeService{
		config: bridgeRuntimeConfig{
			Mode:         bridgeModeTestnet,
			RelayBaseURL: relayTestnetBaseURL,
			SlippageBPS:  100,
			Routes:       testnetBridgeRoutes,
		},
	}
	service.httpClient = relayHTTPClientFunc(func(httpReq *http.Request) (*http.Response, error) {
		if httpReq.Method != http.MethodPost || httpReq.URL.String() != relayTestnetBaseURL+"/quote/v2" {
			t.Fatalf("unexpected Relay request: %s %s", httpReq.Method, httpReq.URL)
		}
		var payload map[string]any
		if err := json.NewDecoder(httpReq.Body).Decode(&payload); err != nil {
			t.Fatal(err)
		}
		for _, key := range []string{"user", "recipient", "refundTo"} {
			if value, _ := payload[key].(string); !strings.EqualFold(value, bridgeTestWallet) {
				t.Fatalf("%s = %v, want authenticated wallet", key, payload[key])
			}
		}
		if payload["slippageTolerance"] != "100" {
			t.Fatalf("slippageTolerance = %v, want string 100", payload["slippageTolerance"])
		}
		body := mustJSON(t, testnetRelayQuote(route, req, true, true))
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": []string{"application/json"}},
			Body:       io.NopCloser(strings.NewReader(string(body))),
		}, nil
	})

	quote, requestID, statusEndpoint, err := service.requestRelayQuote(
		context.Background(),
		strings.ToLower(bridgeTestWallet),
		req,
		route,
		service.config,
	)
	if err != nil {
		t.Fatalf("requestRelayQuote: %v", err)
	}
	if len(quote) == 0 || requestID != bridgeTestRequestID {
		t.Fatalf("unexpected quote/request ID: bytes=%d requestID=%q", len(quote), requestID)
	}
	if !strings.HasPrefix(statusEndpoint, relayTestnetBaseURL+"/intents/status/v3") {
		t.Fatalf("unexpected status endpoint: %s", statusEndpoint)
	}
}

func TestRelayRequestIDFallsBackBetweenStepAndStatusEndpoint(t *testing.T) {
	route := testnetBridgeRoutes[0]
	req := testnetBridgeQuoteRequest(route)

	endpointOnly := mustJSON(t, testnetRelayQuote(route, req, false, true))
	statusEndpoint, err := extractRelayStatusEndpoint(endpointOnly, relayTestnetBaseURL)
	if err != nil {
		t.Fatal(err)
	}
	requestID, err := extractRelayRequestID(endpointOnly, statusEndpoint)
	if err != nil || requestID != bridgeTestRequestID {
		t.Fatalf("endpoint requestId = %q, %v", requestID, err)
	}

	stepOnly := mustJSON(t, testnetRelayQuote(route, req, true, false))
	statusEndpoint, err = extractRelayStatusEndpoint(stepOnly, relayTestnetBaseURL)
	if err != nil || statusEndpoint != "" {
		t.Fatalf("expected no supplied endpoint, got %q, %v", statusEndpoint, err)
	}
	requestID, err = extractRelayRequestID(stepOnly, statusEndpoint)
	if err != nil || requestID != bridgeTestRequestID {
		t.Fatalf("step requestId = %q, %v", requestID, err)
	}
}

func TestNormalizeRelayStatusEndpointEnforcesConfiguredOrigin(t *testing.T) {
	endpoint, err := normalizeRelayStatusEndpoint("/intents/status/v3?requestId="+bridgeTestRequestID, relayTestnetBaseURL)
	if err != nil || endpoint != relayTestnetBaseURL+"/intents/status/v3?requestId="+bridgeTestRequestID {
		t.Fatalf("expected safe relative testnet endpoint, endpoint=%q err=%v", endpoint, err)
	}
	if _, err := normalizeRelayStatusEndpoint(relayMainnetBaseURL+"/intents/status/v3?requestId="+bridgeTestRequestID, relayTestnetBaseURL); err == nil {
		t.Fatal("mainnet status endpoint must be rejected in testnet mode")
	}
	if _, err := normalizeRelayStatusEndpoint("https://evil.example/intents/status/v3?requestId="+bridgeTestRequestID, relayTestnetBaseURL); err == nil {
		t.Fatal("untrusted Relay endpoint must be rejected")
	}
}

func TestDoRelayRequestPreservesRelayMessageAndErrorCode(t *testing.T) {
	client := relayHTTPClientFunc(func(*http.Request) (*http.Response, error) {
		return &http.Response{
			StatusCode: http.StatusBadRequest,
			Body: io.NopCloser(strings.NewReader(
				`{"message":"Swap output amount is too small to cover fees required to execute swap","errorCode":"AMOUNT_TOO_LOW"}`,
			)),
		}, nil
	})
	req, err := http.NewRequest(http.MethodPost, relayTestnetBaseURL+"/quote/v2", nil)
	if err != nil {
		t.Fatal(err)
	}
	_, err = doRelayRequest(client, req)
	var relayErr *RelayAPIError
	if !errors.As(err, &relayErr) {
		t.Fatalf("expected RelayAPIError, got %T: %v", err, err)
	}
	if relayErr.ErrorCode != "AMOUNT_TOO_LOW" || !strings.Contains(relayErr.Message, "too small") {
		t.Fatalf("Relay error fields were not preserved: %+v", relayErr)
	}
}

func TestNormalizeRelayStatusAndExtractTransactionHashes(t *testing.T) {
	if got := normalizeRelayStatus("waiting"); got != "waiting_for_deposit" {
		t.Fatalf("waiting status = %q, want waiting_for_deposit", got)
	}
	if got := normalizeRelayStatus("depositing"); got != "source_confirmed" {
		t.Fatalf("depositing status = %q, want source_confirmed", got)
	}
	source := "0xe53021eaa63d100b08338197d26953e2219bcbad828267dd936c549ff643aad7"
	destination := "0x9da7bc54dfe6229d6980fd62250d472f23dfe0f41a1cdc870c81a08b3445f254"
	raw := json.RawMessage(`{"status":"success","inTxHashes":["invalid","` + source + `"],"txHashes":["` + destination + `"]}`)
	gotSource, gotDestination := extractRelayTransactionHashes(raw)
	if gotSource != source || gotDestination != destination {
		t.Fatalf("hashes = %q, %q; want %q, %q", gotSource, gotDestination, source, destination)
	}
}

func TestLiveRelayTestnetNativeETHQuote(t *testing.T) {
	if os.Getenv("SEEDX_RUN_LIVE_RELAY_TESTNET") != "1" {
		t.Skip("set SEEDX_RUN_LIVE_RELAY_TESTNET=1 to call Relay testnet")
	}
	config := bridgeRuntimeConfig{
		Mode:         bridgeModeTestnet,
		RelayBaseURL: relayTestnetBaseURL,
		SlippageBPS:  100,
		Routes:       testnetBridgeRoutes,
	}
	service := &BridgeService{
		httpClient: &http.Client{Timeout: 20 * time.Second},
		config:     config,
	}
	for _, route := range testnetBridgeRoutes {
		route := route
		t.Run(route.OriginChainName+"_to_"+route.DestinationChainName, func(t *testing.T) {
			req := testnetBridgeQuoteRequest(route)
			if amount := strings.TrimSpace(os.Getenv("SEEDX_LIVE_RELAY_AMOUNT_WEI")); amount != "" {
				req.Amount = amount
			}
			ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
			defer cancel()
			quote, requestID, statusEndpoint, err := service.requestRelayQuote(
				ctx,
				strings.ToLower(bridgeTestWallet),
				req,
				route,
				config,
			)
			if err != nil {
				t.Fatalf("live Relay testnet quote failed: %v", err)
			}
			if requestID == "" || !strings.HasPrefix(statusEndpoint, relayTestnetBaseURL+"/") {
				t.Fatalf("invalid live request tracking: requestId=%q endpoint=%q", requestID, statusEndpoint)
			}
			var decoded map[string]any
			if err := json.Unmarshal(quote, &decoded); err != nil {
				t.Fatal(err)
			}
			steps, ok := decoded["steps"].([]any)
			if !ok || len(steps) == 0 {
				t.Fatal("live quote did not return transaction steps")
			}
			for _, rawStep := range steps {
				step, ok := rawStep.(map[string]any)
				if !ok || step["kind"] != "transaction" {
					t.Fatalf("live quote returned a non-transaction step: %#v", rawStep)
				}
			}
			statusPayload, err := service.requestRelayStatus(ctx, statusEndpoint, relayTestnetBaseURL)
			if err != nil {
				t.Fatalf("live Relay status failed: %v", err)
			}
			switch status := normalizeRelayStatus(extractFirstString(statusPayload, "status")); status {
			case "waiting_for_deposit", "source_confirmed", "processing":
			default:
				t.Fatalf("unexpected status lifecycle value %q: %s", status, statusPayload)
			}
		})
	}
}

func testnetBridgeQuoteRequest(route models.BridgeRouteConfig) models.BridgeQuoteRequest {
	return models.BridgeQuoteRequest{
		OriginChainID:       route.OriginChainID,
		OriginCurrency:      strings.ToLower(route.OriginCurrency),
		DestinationChainID:  route.DestinationChainID,
		DestinationCurrency: strings.ToLower(route.DestinationCurrency),
		Amount:              "1000000000000000",
		Recipient:           strings.ToLower(bridgeTestWallet),
	}
}

func testnetRelayQuote(
	route models.BridgeRouteConfig,
	req models.BridgeQuoteRequest,
	includeStepRequestID bool,
	includeStatusEndpoint bool,
) map[string]any {
	step := map[string]any{
		"id":   "deposit",
		"kind": "transaction",
		"items": []any{
			map[string]any{
				"status": "incomplete",
				"data": map[string]any{
					"from":    bridgeTestWallet,
					"to":      "0x5feab8db4534f9f7e2669bb260c57a01ad1c12e3",
					"data":    "0x49290c1c",
					"value":   req.Amount,
					"chainId": route.OriginChainID,
				},
			},
		},
	}
	if includeStepRequestID {
		step["requestId"] = bridgeTestRequestID
	}
	if includeStatusEndpoint {
		items := step["items"].([]any)
		item := items[0].(map[string]any)
		item["check"] = map[string]any{
			"endpoint": "/intents/status/v3?requestId=" + bridgeTestRequestID,
			"method":   "GET",
		}
	}
	return map[string]any{
		"details": map[string]any{
			"sender":    bridgeTestWallet,
			"recipient": bridgeTestWallet,
			"currencyIn": map[string]any{
				"currency": map[string]any{
					"chainId":  route.OriginChainID,
					"address":  route.OriginCurrency,
					"symbol":   route.OriginSymbol,
					"decimals": route.OriginDecimals,
				},
				"amount":        req.Amount,
				"minimumAmount": req.Amount,
			},
			"currencyOut": map[string]any{
				"currency": map[string]any{
					"chainId":  route.DestinationChainID,
					"address":  route.DestinationCurrency,
					"symbol":   route.DestinationSymbol,
					"decimals": route.DestinationDecimals,
				},
				"amount":        "1000000000000000",
				"minimumAmount": "990000000000000",
			},
		},
		"steps": []any{step},
	}
}

func mustJSON(t *testing.T, value any) json.RawMessage {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func currencyEntry(quote map[string]any, key string) map[string]any {
	return quote["details"].(map[string]any)[key].(map[string]any)
}

func currencyObject(quote map[string]any, key string) map[string]any {
	return currencyEntry(quote, key)["currency"].(map[string]any)
}

func firstStep(quote map[string]any) map[string]any {
	return quote["steps"].([]any)[0].(map[string]any)
}

func firstTransactionData(quote map[string]any) map[string]any {
	return firstStep(quote)["items"].([]any)[0].(map[string]any)["data"].(map[string]any)
}
