package services

import (
	"encoding/json"
	"strings"
	"testing"

	"seedx-launchpad/backend/models"
)

const bridgeTestWallet = "0x7dad51eE31040dA59a7Fe5fF60B3E8Fd499d1D31"

func TestNormalizeBridgeQuoteRequestPinsRecipientAndAllowlist(t *testing.T) {
	user, req, err := normalizeBridgeQuoteRequest(bridgeTestWallet, models.BridgeQuoteRequest{
		OriginChainID:  42161,
		OriginCurrency: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
		Amount:         "100000000",
	})
	if err != nil {
		t.Fatalf("normalize quote: %v", err)
	}
	if req.Recipient != user || !strings.EqualFold(user, bridgeTestWallet) {
		t.Fatalf("recipient was not pinned to authenticated wallet: user=%s recipient=%s", user, req.Recipient)
	}
	if !bridgeCurrencyAllowed(req.OriginChainID, req.OriginCurrency) {
		t.Fatal("known Arbitrum USDT must remain in the allowlist")
	}
}

func TestNormalizeBridgeQuoteRequestRejectsRecipientAndCurrencySubstitution(t *testing.T) {
	_, _, err := normalizeBridgeQuoteRequest(bridgeTestWallet, models.BridgeQuoteRequest{
		OriginChainID:  42161,
		OriginCurrency: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
		Amount:         "100000000",
		Recipient:      "0x000000000000000000000000000000000000dEaD",
	})
	if err == nil || !strings.Contains(err.Error(), "recipient") {
		t.Fatalf("expected recipient substitution rejection, got %v", err)
	}
	_, _, err = normalizeBridgeQuoteRequest(bridgeTestWallet, models.BridgeQuoteRequest{
		OriginChainID:  42161,
		OriginCurrency: "0x000000000000000000000000000000000000dEaD",
		Amount:         "1",
	})
	if err == nil || !strings.Contains(err.Error(), "originCurrency") {
		t.Fatalf("expected currency allowlist rejection, got %v", err)
	}
}

func TestVerifyRelayQuoteRejectsDestinationSubstitution(t *testing.T) {
	req := models.BridgeQuoteRequest{
		OriginChainID:  42161,
		OriginCurrency: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
		Amount:         "100000000",
	}
	accepted, err := json.Marshal(map[string]any{
		"details": map[string]any{
			"sender":      bridgeTestWallet,
			"recipient":   bridgeTestWallet,
			"currencyIn":  map[string]any{"currency": map[string]any{"chainId": req.OriginChainID, "address": req.OriginCurrency}},
			"currencyOut": map[string]any{"currency": map[string]any{"chainId": models.BridgeDestinationChainID, "address": models.BridgeDestinationUSDGAddress}},
		},
		"steps": []any{
			map[string]any{
				"items": []any{
					map[string]any{"data": map[string]any{"from": bridgeTestWallet, "chainId": req.OriginChainID}},
				},
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := verifyRelayQuote(accepted, strings.ToLower(bridgeTestWallet), req); err != nil {
		t.Fatalf("expected valid Relay quote, got %v", err)
	}
	rejected := []byte(strings.Replace(string(accepted), "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", "0x000000000000000000000000000000000000dEaD", 1))
	if err := verifyRelayQuote(rejected, strings.ToLower(bridgeTestWallet), req); err == nil {
		t.Fatal("expected destination currency substitution rejection")
	}
	wrongChain := []byte(strings.Replace(string(accepted), `"chainId":4663`, `"chainId":1`, 1))
	if err := verifyRelayQuote(wrongChain, strings.ToLower(bridgeTestWallet), req); err == nil {
		t.Fatal("expected destination chain substitution rejection")
	}
	missingDetails := []byte(`{"steps":[]}`)
	if err := verifyRelayQuote(missingDetails, strings.ToLower(bridgeTestWallet), req); err == nil || !strings.Contains(err.Error(), "details") {
		t.Fatalf("expected missing details rejection, got %v", err)
	}
}

func TestNormalizeRelayStatusEndpointRejectsUntrustedHost(t *testing.T) {
	endpoint, err := normalizeRelayStatusEndpoint("/requests/v2/request-123")
	if err != nil || endpoint != "https://api.relay.link/requests/v2/request-123" {
		t.Fatalf("expected safe relative Relay endpoint, endpoint=%q err=%v", endpoint, err)
	}
	if _, err := normalizeRelayStatusEndpoint("https://evil.example/requests/v2/request-123"); err == nil {
		t.Fatal("expected untrusted Relay endpoint rejection")
	}
	if _, err := normalizeRelayStatusEndpoint("https://api.relay.link:8443/requests/v2/request-123"); err == nil {
		t.Fatal("expected non-standard Relay endpoint port rejection")
	}
}
