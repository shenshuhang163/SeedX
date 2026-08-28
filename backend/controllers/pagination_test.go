package controllers

import "testing"

func TestParsePageOffset(t *testing.T) {
	if got := parsePageOffset("3", "5", 25); got != 50 {
		t.Fatalf("page must take priority over offset, got %d", got)
	}
	if got := parsePageOffset("", "75", 25); got != 75 {
		t.Fatalf("legacy offset fallback = %d, want 75", got)
	}
	if got := parseListLimit("", "40", 30); got != 40 {
		t.Fatalf("pageSize alias = %d, want 40", got)
	}
	if got := parseListLimitMax("500", "", 30, 100); got != 100 {
		t.Fatalf("maximum page size = %d, want 100", got)
	}
}
