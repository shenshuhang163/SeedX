package repositories

import (
	"strings"
	"testing"

	"seedx-launchpad/backend/models"
)

func TestNormalizeAnalyticsQueryCapsLimitAndSort(t *testing.T) {
	query := normalizeAnalyticsQuery(models.AnalyticsListQuery{
		ProjectAddress: " 0x00000000000000000000000000000000000000AA ",
		Limit:          999,
		Offset:         -10,
		SortOrder:      "ASC",
	}, 30, 200)
	if query.Limit != 200 {
		t.Fatalf("expected capped limit 200, got %d", query.Limit)
	}
	if query.Offset != 0 {
		t.Fatalf("expected offset 0, got %d", query.Offset)
	}
	if query.SortOrder != "asc" {
		t.Fatalf("expected asc sort order, got %q", query.SortOrder)
	}
	if query.ProjectAddress != "0x00000000000000000000000000000000000000aa" {
		t.Fatalf("expected lower-case project address, got %q", query.ProjectAddress)
	}
}

func TestAnalyticsOrderSQLUsesAllowlist(t *testing.T) {
	order := projectOrderSQL(models.AnalyticsSort{SortBy: "p.created_at; DROP TABLE projects", SortOrder: "asc"})
	if strings.Contains(order, "DROP") || !strings.Contains(order, "ASC") {
		t.Fatalf("order clause is not allowlisted: %s", order)
	}
}

func TestNormalizeTagsDeduplicatesAndCaps(t *testing.T) {
	input := []string{"risk", "risk", "", "ops"}
	for i := 0; i < 30; i++ {
		input = append(input, "tag")
	}
	tags := normalizeTags(input)
	if len(tags) != 3 {
		t.Fatalf("expected 3 unique tags, got %#v", tags)
	}
	if tags[0] != "risk" || tags[1] != "ops" || tags[2] != "tag" {
		t.Fatalf("unexpected tag order: %#v", tags)
	}
}
