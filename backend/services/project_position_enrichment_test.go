package services

import (
	"testing"

	"seedx-launchpad/backend/models"
)

func TestMergeUserPositionEnrichmentPreservesChainFields(t *testing.T) {
	live := &models.UserPosition{
		Address:          "0x1111111111111111111111111111111111111111",
		TokenBalance:     "12.5",
		PledgedAmount:    "3",
		PledgeDebtStable: "2",
		Points:           "0",
		ReferrerAddress:  "",
	}
	enrichment := &models.UserPosition{
		Points:          "2.040200",
		ReferrerAddress: "0x2222222222222222222222222222222222222222",
	}

	mergeUserPositionEnrichment(live, enrichment)

	if live.Points != "2.040200" {
		t.Fatalf("points=%s", live.Points)
	}
	if live.ReferrerAddress != enrichment.ReferrerAddress {
		t.Fatalf("referrerAddress=%s", live.ReferrerAddress)
	}
	if live.TokenBalance != "12.5" || live.PledgedAmount != "3" || live.PledgeDebtStable != "2" {
		t.Fatal("chain-backed position fields were overwritten")
	}
}

func TestMergeUserPositionEnrichmentHandlesNil(t *testing.T) {
	mergeUserPositionEnrichment(nil, &models.UserPosition{Points: "1"})
	live := &models.UserPosition{Points: "0"}
	mergeUserPositionEnrichment(live, nil)
	if live.Points != "0" {
		t.Fatal("nil enrichment changed the live position")
	}
}
