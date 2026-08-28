package repositories

import (
	"strings"
	"testing"

	"seedx-launchpad/backend/models"
)

func TestAppendOperationLedgerFiltersUsesMultiActionAndTimeRange(t *testing.T) {
	where, args := appendOperationLedgerFilters([]string{"1=1"}, nil, models.OperationLedgerQuery{
		Actions:   []string{"buy", "sell"},
		StartTime: "2026-08-01T00:00:00Z",
		EndTime:   "2026-08-02T00:00:00Z",
	})
	joined := strings.Join(where, " AND ")
	for _, clause := range []string{"action IN (?, ?)", "COALESCE(block_time, created_at) >= ?", "COALESCE(block_time, created_at) <= ?"} {
		if !strings.Contains(joined, clause) {
			t.Fatalf("where missing %q: %s", clause, joined)
		}
	}
	if len(args) != 4 || args[0] != "buy" || args[1] != "sell" {
		t.Fatalf("unexpected args: %#v", args)
	}
}
