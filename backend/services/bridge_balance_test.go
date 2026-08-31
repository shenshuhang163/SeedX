package services

import (
	"context"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/models"
)

func TestBridgeRPCBalanceReaderFallsBackToPrivateStandby(t *testing.T) {
	primaryCalls := 0
	primary := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		primaryCalls++
		http.Error(w, "unavailable", http.StatusServiceUnavailable)
	}))
	defer primary.Close()
	standbyCalls := 0
	standby := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		standbyCalls++
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"result":"0x2a"}`))
	}))
	defer standby.Close()

	reader := &bridgeRPCBalanceReader{httpClient: http.DefaultClient}
	balance, err := reader.NativeBalance(context.Background(), primary.URL+","+standby.URL, common.Address{})
	if err != nil {
		t.Fatalf("private standby should satisfy the read: %v", err)
	}
	if balance.Cmp(big.NewInt(42)) != 0 || primaryCalls != 1 || standbyCalls != 1 {
		t.Fatalf("unexpected failover result: balance=%s primary=%d standby=%d", balance, primaryCalls, standbyCalls)
	}
}

func TestNormalizeBridgeRPCURLsRequiresHTTPSAndDeduplicates(t *testing.T) {
	got, err := normalizeBridgeRPCURLs("https://primary.example/key/, https://standby.example/key/, https://primary.example/key/")
	if err != nil {
		t.Fatalf("normalize private RPC pool: %v", err)
	}
	if got != "https://primary.example/key,https://standby.example/key" {
		t.Fatalf("unexpected normalized RPC pool: %s", got)
	}
	if _, err := normalizeBridgeRPCURLs("http://public.example"); err == nil {
		t.Fatal("non-HTTPS RPC must be rejected")
	}
}

type fakeBridgeBalanceReader struct {
	chainID     int64
	native      *big.Int
	token       *big.Int
	gasPrice    *big.Int
	chainErr    error
	nativeErr   error
	tokenErr    error
	gasPriceErr error
}

func (f *fakeBridgeBalanceReader) ChainID(context.Context, string) (int64, error) {
	return f.chainID, f.chainErr
}

func (f *fakeBridgeBalanceReader) NativeBalance(context.Context, string, common.Address) (*big.Int, error) {
	if f.nativeErr != nil {
		return nil, f.nativeErr
	}
	return new(big.Int).Set(f.native), nil
}

func (f *fakeBridgeBalanceReader) TokenBalance(context.Context, string, common.Address, common.Address) (*big.Int, error) {
	if f.tokenErr != nil {
		return nil, f.tokenErr
	}
	return new(big.Int).Set(f.token), nil
}

func (f *fakeBridgeBalanceReader) GasPrice(context.Context, string) (*big.Int, error) {
	if f.gasPriceErr != nil {
		return nil, f.gasPriceErr
	}
	return new(big.Int).Set(f.gasPrice), nil
}

func TestVerifyBridgeSourceBalanceRejectsInsufficientTokenAndWrongRPC(t *testing.T) {
	route := mainnetBridgeRoutes[2]
	req := models.BridgeQuoteRequest{Amount: "1000000000000000000"}
	config := bridgeRuntimeConfig{
		BalanceCheckEnabled: true,
		SourceRPCURLs:       map[int64]string{route.OriginChainID: "https://rpc.example"},
	}
	reader := &fakeBridgeBalanceReader{
		chainID:  route.OriginChainID,
		native:   big.NewInt(1),
		token:    big.NewInt(0),
		gasPrice: big.NewInt(1),
	}
	service := &BridgeService{balanceReader: reader}
	err := service.verifyBridgeSourceBalance(context.Background(), bridgeTestWallet, req, route, config)
	var balanceErr *BridgeBalanceError
	if !errors.As(err, &balanceErr) || balanceErr.ErrorCode != "INSUFFICIENT_SOURCE_ASSET_BALANCE" {
		t.Fatalf("expected source balance error, got %T: %v", err, err)
	}
	if balanceErr.RequiredDisplay != "1" || balanceErr.AvailableDisplay != "0" || balanceErr.AssetSymbol != "USDT" {
		t.Fatalf("unexpected public balance data: %+v", balanceErr)
	}

	reader.token = new(big.Int).SetUint64(2_000_000_000_000_000_000)
	reader.chainID = 1
	err = service.verifyBridgeSourceBalance(context.Background(), bridgeTestWallet, req, route, config)
	if !errors.As(err, &balanceErr) || balanceErr.ErrorCode != "SOURCE_CHAIN_RPC_UNAVAILABLE" || !balanceErr.Temporary {
		t.Fatalf("expected wrong-chain RPC error, got %T: %v", err, err)
	}
}

func TestVerifyBridgeGasBalanceUsesRelayGasAndSafetyMargin(t *testing.T) {
	route := mainnetBridgeRoutes[2]
	req := models.BridgeQuoteRequest{
		OriginChainID:       route.OriginChainID,
		OriginCurrency:      route.OriginCurrency,
		DestinationChainID:  route.DestinationChainID,
		DestinationCurrency: route.DestinationCurrency,
		Amount:              "1000000000000000000",
		Recipient:           strings.ToLower(bridgeTestWallet),
	}
	quote := testnetRelayQuote(route, req, true, true)
	data := quote["steps"].([]any)[0].(map[string]any)["items"].([]any)[0].(map[string]any)["data"].(map[string]any)
	data["value"] = "0"
	data["gas"] = "60000"
	data["maxFeePerGas"] = "50000000"
	config := bridgeRuntimeConfig{
		BalanceCheckEnabled: true,
		SourceRPCURLs:       map[int64]string{route.OriginChainID: "https://rpc.example"},
	}
	reader := &fakeBridgeBalanceReader{
		chainID:  route.OriginChainID,
		native:   big.NewInt(3_599_999_999_999),
		token:    big.NewInt(2_000_000_000_000_000_000),
		gasPrice: big.NewInt(50_000_000),
	}
	service := &BridgeService{balanceReader: reader}
	err := service.verifyBridgeGasBalance(context.Background(), bridgeTestWallet, mustJSON(t, quote), route, config)
	var balanceErr *BridgeBalanceError
	if !errors.As(err, &balanceErr) || balanceErr.ErrorCode != "INSUFFICIENT_GAS_BALANCE" {
		t.Fatalf("expected gas balance error, got %T: %v", err, err)
	}
	if balanceErr.RequiredRaw != "3600000000000" || balanceErr.AssetSymbol != "BNB" {
		t.Fatalf("unexpected gas requirement: %+v", balanceErr)
	}

	reader.native = big.NewInt(3_600_000_000_000)
	if err := service.verifyBridgeGasBalance(context.Background(), bridgeTestWallet, mustJSON(t, quote), route, config); err != nil {
		t.Fatalf("exact gas reserve should pass: %v", err)
	}
}

func TestNormalizeRelayQuoteErrorExplainsDynamicMinimum(t *testing.T) {
	route := mainnetBridgeRoutes[2]
	req := models.BridgeQuoteRequest{Amount: "10000000000000000"}
	for _, code := range []string{"AMOUNT_TOO_LOW", "NO_SWAP_ROUTES_FOUND"} {
		err := normalizeRelayQuoteError(&RelayAPIError{HTTPStatus: 400, ErrorCode: code, Message: "no routes found"}, req, route)
		var relayErr *RelayAPIError
		if !errors.As(err, &relayErr) {
			t.Fatalf("%s: expected RelayAPIError, got %T", code, err)
		}
		if relayErr.InputAmount != "0.01" || relayErr.InputSymbol != "USDT" || !strings.Contains(relayErr.Message, "0.01 USDT") {
			t.Fatalf("%s: unexpected normalized error: %+v", code, relayErr)
		}
	}
}
