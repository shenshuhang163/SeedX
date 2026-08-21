package controllers

import "testing"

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
