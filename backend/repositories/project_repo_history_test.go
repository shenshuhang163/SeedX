package repositories

import (
	"strings"
	"testing"

	"seedx-launchpad/backend/models"
)

func TestBuildProjectHistoryQueryAppliesMultiTypeFilterToPage(t *testing.T) {
	sql, args := buildProjectHistoryQuery("0xabc", models.ProjectHistoryQuery{
		EventTypes: []string{"Buy", "Sell"},
		Limit:      20,
		Offset:     40,
	})
	if !strings.Contains(sql, "event_name IN (?, ?)") {
		t.Fatalf("sql missing multi-type filter: %s", sql)
	}
	if len(args) != 5 || args[1] != "Buy" || args[2] != "Sell" || args[3] != 20 || args[4] != 40 {
		t.Fatalf("unexpected args: %#v", args)
	}
}

func TestBuildProjectHistoryCountQueryUsesSameTypeFilter(t *testing.T) {
	sql, args := buildProjectHistoryCountQuery("0xabc", models.ProjectHistoryQuery{EventTypes: []string{"Buy", "Sell"}})
	if !strings.Contains(sql, "event_name IN (?, ?)") {
		t.Fatalf("count sql missing multi-type filter: %s", sql)
	}
	if len(args) != 3 || args[1] != "Buy" || args[2] != "Sell" {
		t.Fatalf("unexpected args: %#v", args)
	}
}

func TestBuildProjectHistoryQueryAppliesTimeActorAndAscendingOrder(t *testing.T) {
	sql, args := buildProjectHistoryQuery("0xabc", models.ProjectHistoryQuery{
		ActorAddress: "0xdef",
		StartTime:    "2026-08-01T00:00:00Z",
		EndTime:      "2026-08-02T00:00:00Z",
		SortOrder:    "asc",
		Limit:        10,
	})
	for _, clause := range []string{"user_address = ?", "block_time >= ?", "block_time <= ?", "ORDER BY block_number ASC, log_index ASC"} {
		if !strings.Contains(sql, clause) {
			t.Fatalf("sql missing %q: %s", clause, sql)
		}
	}
	if len(args) != 6 || args[1] != "0xdef" || args[2] != "2026-08-01T00:00:00Z" || args[3] != "2026-08-02T00:00:00Z" {
		t.Fatalf("unexpected args: %#v", args)
	}
}
