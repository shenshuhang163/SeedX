package repositories

import (
	"strings"
	"testing"

	"seedx-launchpad/backend/models"
)

func TestAppendUserTransactionFiltersUsesMultiTypeAndTimeRange(t *testing.T) {
	where, args := appendUserTransactionFilters("WHERE ut.address = ?", []interface{}{"0xabc"}, models.UserTransactionQuery{
		TxTypes:      []string{"buy", "sell"},
		Counterparty: "0xdef",
		StartTime:    "2026-08-01T00:00:00Z",
		EndTime:      "2026-08-02T00:00:00Z",
	}, "ut.")
	for _, clause := range []string{"ut.tx_type IN (?, ?)", "ut.counterparty = ?", "ut.block_time >= ?", "ut.block_time <= ?"} {
		if !strings.Contains(where, clause) {
			t.Fatalf("where missing %q: %s", clause, where)
		}
	}
	if len(args) != 6 || args[1] != "buy" || args[2] != "sell" {
		t.Fatalf("unexpected args: %#v", args)
	}
}
