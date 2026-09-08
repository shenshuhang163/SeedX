package controllers

import (
	"reflect"
	"testing"
)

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

func TestParsePlatformRevenueFilters(t *testing.T) {
	recordTypes, err := parsePlatformRevenueRecordTypes([]string{"claim,forward", "batch"})
	if err != nil || !reflect.DeepEqual(recordTypes, []string{"claim", "forward", "batch"}) {
		t.Fatalf("record types = %v, err=%v", recordTypes, err)
	}
	revenueTypes, err := parsePlatformRevenueTypes([]string{"fees,taxes"})
	if err != nil || !reflect.DeepEqual(revenueTypes, []uint8{1, 2}) {
		t.Fatalf("revenue types = %v, err=%v", revenueTypes, err)
	}
	if _, err := parsePlatformRevenueRecordTypes([]string{"unknown"}); err == nil {
		t.Fatal("unknown record type must be rejected")
	}
	if _, err := parsePlatformRevenueTypes([]string{"profit"}); err == nil {
		t.Fatal("unknown revenue type must be rejected")
	}
}
