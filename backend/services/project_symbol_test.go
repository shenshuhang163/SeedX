package services

import (
	"strings"
	"testing"
)

func TestValidateTokenSymbolAcceptsContractCompatibleValues(t *testing.T) {
	cases := []string{
		"A",
		"ABC",
		"A1",
		"ABC123",
	}
	for _, tc := range cases {
		if err := validateTokenSymbol(tc); err != nil {
			t.Fatalf("expected %q to be accepted, got %v", tc, err)
		}
	}
}

func TestValidateTokenSymbolRejectsContractIncompatibleValues(t *testing.T) {
	cases := []string{
		"",
		"   ",
		"1ABC",
		"AB C",
		"A-1",
		strings.Repeat("A", 11),
	}
	for _, tc := range cases {
		if err := validateTokenSymbol(tc); err == nil {
			t.Fatalf("expected %q to be rejected", tc)
		}
	}
}

func TestNormalizeTokenSymbolUppercasesAndTrims(t *testing.T) {
	got := normalizeTokenSymbol("  ab12  ")
	if got != "AB12" {
		t.Fatalf("unexpected normalized symbol: %q", got)
	}
}
