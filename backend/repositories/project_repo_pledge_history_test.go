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
		},
		25,
	)

	if len(args) != 6 {
		t.Fatalf("args len = %d, want 6", len(args))
	}
	if args[2] != "PledgeCreated" {
		t.Fatalf("event filter arg = %#v, want PledgeCreated", args[2])
	}
	if args[3] != uint64(100) || args[4] != uint64(200) || args[5] != 25 {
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
	if len(args) != 3 {
		t.Fatalf("args len = %d, want 3", len(args))
	}
	if args[2] != 50 {
		t.Fatalf("default limit = %#v, want 50", args[2])
	}
	if strings.Contains(sql, "event_name = ?") {
		t.Fatalf("did not expect event filter in sql: %s", sql)
	}
}
