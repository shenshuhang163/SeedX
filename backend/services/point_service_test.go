package services

import (
	"testing"

	"seedx-launchpad/backend/models"
)

func TestValidatePointLedgerQuery(t *testing.T) {
	validAddress := "0x1111111111111111111111111111111111111111"
	validHash := "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	valid := models.PointLedgerQuery{
		Address: validAddress, ProjectAddress: validAddress, SourceUserAddress: validAddress,
		TeamLeaderAddress: validAddress, SourceType: "base_buy", TxHash: validHash,
		StartTime: "2026-08-07T00:00:00Z", EndTime: "2026-08-08T00:00:00Z",
	}
	if err := validatePointLedgerQuery(valid); err != nil {
		t.Fatalf("valid query rejected: %v", err)
	}

	cases := []models.PointLedgerQuery{
		{Address: "bad"},
		{SourceType: "referrer_bonus"},
		{TxHash: "0x1234"},
		{StartTime: "2026-08-07"},
		{StartTime: "2026-08-08T00:00:00Z", EndTime: "2026-08-07T00:00:00Z"},
	}
	for _, query := range cases {
		if err := validatePointLedgerQuery(query); err == nil {
			t.Fatalf("invalid query accepted: %#v", query)
		}
	}
}

func TestValidatePointTeamMemberQuery(t *testing.T) {
	for _, query := range []models.TeamMemberQuery{
		{Depth: 0},
		{Depth: 64, PersonalLevel: "L5", MinBasePoints: "10.000001", MaxBasePoints: "100"},
	} {
		if err := validatePointTeamMemberQuery(query); err != nil {
			t.Fatalf("valid team query rejected: %v", err)
		}
	}
	for _, query := range []models.TeamMemberQuery{
		{Depth: -1}, {Depth: 65}, {PersonalLevel: "T1"},
		{MinBasePoints: "-1"}, {MaxBasePoints: "bad"},
		{MinBasePoints: "1/2"}, {MaxBasePoints: "1.0000001"},
		{MinBasePoints: "100", MaxBasePoints: "99.999999"},
	} {
		if err := validatePointTeamMemberQuery(query); err == nil {
			t.Fatalf("invalid team query accepted: %#v", query)
		}
	}
}
