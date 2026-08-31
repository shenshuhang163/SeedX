package controllers

import (
	"strings"
	"testing"

	"seedx-launchpad/backend/models"
)

func TestSanitizePublicErrorMessage(t *testing.T) {
	cases := []struct {
		name, input, want string
	}{
		{name: "business error", input: "only trading projects can buy", want: "only trading projects can buy"},
		{name: "sql error", input: "sql: no rows in result set", want: "internal service error"},
		{name: "network error", input: "dial tcp 127.0.0.1:3306: connection refused", want: "internal service error"},
		{name: "empty", input: " ", want: "request failed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := sanitizePublicErrorMessage(tc.input); got != tc.want {
				t.Fatalf("sanitizePublicErrorMessage(%q) = %q, want %q", tc.input, got, tc.want)
			}
		})
	}
}

func TestIsTemporaryChainDataError(t *testing.T) {
	for _, message := range []string{
		`Post "https://rpc.example": context deadline exceeded`,
		"dial tcp: i/o timeout",
		"upstream returned 429 Too Many Requests",
	} {
		if !isTemporaryChainDataError(message) {
			t.Fatalf("expected temporary chain data error: %q", message)
		}
	}
	if isTemporaryChainDataError("cashOut exceeds wallet balance") {
		t.Fatal("business validation error must not be treated as an upstream outage")
	}
}

func TestRedactUserPositionPrivateFields(t *testing.T) {
	position := &models.UserPosition{
		Address:            "0x0000000000000000000000000000000000000001",
		TokenBalance:       "12.5",
		NodeCount:          2,
		Points:             "42.000000",
		ReferrerAddress:    "0x0000000000000000000000000000000000000002",
		ClaimableFeeStable: "3.5",
	}

	redactUserPositionPrivateFields(position)

	if position.Points != "" || position.ReferrerAddress != "" {
		t.Fatalf("private fields were not redacted: %#v", position)
	}
	if position.TokenBalance != "12.5" || position.NodeCount != 2 || position.ClaimableFeeStable != "3.5" {
		t.Fatalf("public on-chain fields changed during redaction: %#v", position)
	}

	redactUserPositionPrivateFields(nil)
}

func TestCanReadUserPositionPrivateFields(t *testing.T) {
	owner := "0x0000000000000000000000000000000000000001"
	cases := []struct {
		name    string
		session *models.SessionResponse
		address string
		want    bool
	}{
		{name: "matching owner", session: &models.SessionResponse{Authenticated: true, Address: owner}, address: strings.ToUpper(owner), want: true},
		{name: "different wallet", session: &models.SessionResponse{Authenticated: true, Address: owner}, address: "0x0000000000000000000000000000000000000002"},
		{name: "anonymous", session: &models.SessionResponse{Authenticated: false, Address: owner}, address: owner},
		{name: "missing session", session: nil, address: owner},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := canReadUserPositionPrivateFields(tc.session, tc.address); got != tc.want {
				t.Fatalf("canReadUserPositionPrivateFields() = %v, want %v", got, tc.want)
			}
		})
	}
}
