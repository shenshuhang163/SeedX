package services

import (
	"testing"

	"seedx-launchpad/backend/models"
)

func TestProjectNodePriceForSubscriptionPrefersChainSnapshot(t *testing.T) {
	project := &models.ProjectDetail{
		NodePriceStable: "100.000000000000000000",
		OnChainState: models.OnChainProjectState{
			NodePriceStable: "100.000000",
		},
	}
	price := projectNodePriceForSubscription(project)
	if price != "100.000000" {
		t.Fatalf("subscription price = %q, want chain snapshot value", price)
	}
	amount, err := multiplyDecimalByInt(price, 2)
	if err != nil || amount != "200" {
		t.Fatalf("subscription amount = %q, %v; want 200, nil", amount, err)
	}
}

func TestProjectNodePriceForSubscriptionFallsBackToStoredValue(t *testing.T) {
	project := &models.ProjectDetail{NodePriceStable: "100.000000"}
	if got := projectNodePriceForSubscription(project); got != "100.000000" {
		t.Fatalf("subscription price = %q, want stored value", got)
	}
}
