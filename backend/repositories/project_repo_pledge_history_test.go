package repositories

import (
	"strings"
	"testing"

	"seedx-launchpad/backend/models"
)

func TestBuildPledgeHistoryQueryAppliesFilters(t *testing.T) {
	sql, args := buildPledgeHistoryQuery(
		"0xabc",
		"0xdef",
		models.PledgeHistoryQuery{
			EventType:  "PledgeCreated",
			StartBlock: 100,
			EndBlock:   200,
			Limit:      25,
			Offset:     10,
		},
		25,
	)

	if len(args) != 7 {
		t.Fatalf("args len = %d, want 7", len(args))
	}
	if args[2] != "PledgeCreated" {
		t.Fatalf("event filter arg = %#v, want PledgeCreated", args[2])
	}
	if args[3] != uint64(100) || args[4] != uint64(200) || args[5] != 25 || args[6] != 10 {
		t.Fatalf("unexpected trailing args: %#v", args)
	}
	if !strings.Contains(sql, "block_number >= ?") {
		t.Fatalf("sql missing lower bound filter: %s", sql)
	}
	if !strings.Contains(sql, "block_number <= ?") {
		t.Fatalf("sql missing upper bound filter: %s", sql)
	}
}

func TestBuildPledgeHistoryQueryDefaultsLimitAndAllEvents(t *testing.T) {
	sql, args := buildPledgeHistoryQuery("0xabc", "0xdef", models.PledgeHistoryQuery{}, 0)
	if len(args) != 4 {
		t.Fatalf("args len = %d, want 4", len(args))
	}
	if args[2] != 50 {
		t.Fatalf("default limit = %#v, want 50", args[2])
	}
	if args[3] != 0 {
		t.Fatalf("default offset = %#v, want 0", args[3])
	}
	if strings.Contains(sql, "event_name IN (?)") {
		t.Fatalf("did not expect event filter in sql: %s", sql)
	}
}

func TestBuildPledgeHistoryQuerySupportsMultipleTypesAndTimeOrder(t *testing.T) {
	sql, args := buildPledgeHistoryQuery("0xabc", "0xdef", models.PledgeHistoryQuery{
		EventTypes: []string{"PledgeCreated", "Unpledged"},
		StartTime:  "2026-08-01T00:00:00Z",
		EndTime:    "2026-08-02T00:00:00Z",
		SortOrder:  "asc",
	}, 10)
	for _, clause := range []string{"event_name IN (?, ?)", "block_time >= ?", "block_time <= ?", "ORDER BY block_number ASC, log_index ASC"} {
		if !strings.Contains(sql, clause) {
			t.Fatalf("sql missing %q: %s", clause, sql)
		}
	}
	if len(args) != 8 || args[2] != "PledgeCreated" || args[3] != "Unpledged" {
		t.Fatalf("unexpected args: %#v", args)
	}
}
