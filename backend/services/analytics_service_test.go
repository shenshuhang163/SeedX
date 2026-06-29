package services

import (
	"testing"

	"seedx-launchpad/backend/models"
)

func TestAnalyticsServiceFallbackKeepsReadAPIsUsable(t *testing.T) {
	svc := NewAnalyticsService()
	overview, err := svc.PlatformAnalytics("7d")
	if err != nil {
		t.Fatalf("PlatformAnalytics returned error without mysql: %v", err)
	}
	if overview.Window != "7d" || overview.DataSource == "" {
		t.Fatalf("unexpected overview fallback: %#v", overview)
	}

	projects, err := svc.QueryProjects(models.AnalyticsListQuery{Limit: -1, Offset: -9})
	if err != nil {
		t.Fatalf("QueryProjects returned error without mysql: %v", err)
	}
	if projects.Items == nil || projects.Limit <= 0 || projects.Offset != 0 || projects.DataSource == "" {
		t.Fatalf("unexpected projects fallback: %#v", projects)
	}
}

func TestAnalyticsServiceValidatesAdminQueryAddresses(t *testing.T) {
	svc := NewAnalyticsService()
	if _, err := svc.QueryUsers(models.AnalyticsListQuery{UserAddress: "not-an-address"}); err == nil {
		t.Fatal("QueryUsers accepted invalid userAddress")
	}
	if _, err := svc.QueryTransactions(models.AnalyticsListQuery{ProjectAddress: "bad-project"}); err == nil {
		t.Fatal("QueryTransactions accepted invalid projectAddress")
	}
}

func TestAnalyticsServiceValidatesMetadataRequest(t *testing.T) {
	svc := NewAnalyticsService()
	_, err := svc.UpsertTargetMetadata("project", "0x0000000000000000000000000000000000000001", "0x0000000000000000000000000000000000000002", models.AdminTargetMetadataRequest{
		RiskLevel: "extreme",
	})
	if err == nil {
		t.Fatal("UpsertTargetMetadata accepted invalid risk level")
	}
}
