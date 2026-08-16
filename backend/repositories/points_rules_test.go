package repositories

import (
	"testing"
	"time"
)

func TestPointRewardsKeepSixDecimalsAndFloor(t *testing.T) {
	tests := []struct {
		points string
		want   string
	}{
		{points: "9.999999", want: "0.999999"},
		{points: "10", want: "1.000000"},
		{points: "123.456789", want: "12.345678"},
	}
	for _, test := range tests {
		if got := decimalFloor6Mul(test.points, "0.1"); got != test.want {
			t.Fatalf("floor(%s * 0.1) = %s, want %s", test.points, got, test.want)
		}
	}
}

func TestPersonalLevelRules(t *testing.T) {
	cases := map[string]string{
		"0": "L0", "9999.999999": "L0", "10000": "L1", "100000": "L2",
		"500000": "L3", "2000000": "L4", "10000000": "L5",
	}
	for points, want := range cases {
		if got := personalLevelForPoints(points).Level; got != want {
			t.Fatalf("personal level for %s = %s, want %s", points, got, want)
		}
	}
}

func TestTeamRewardTierAppliesAfterThresholdIsReached(t *testing.T) {
	if got := teamRewardForBasePoints("99999.999999").RewardRateBps; got != 0 {
		t.Fatalf("pre-threshold rate = %d, want 0", got)
	}
	if got := teamRewardForBasePoints("100000").RewardRateBps; got != 50 {
		t.Fatalf("threshold rate = %d, want 50", got)
	}
	if got := decimalFloor6BPS("100", 50); got != "0.500000" {
		t.Fatalf("team reward = %s, want 0.500000", got)
	}
}

func TestReferralRootUsesBindingTime(t *testing.T) {
	boundAt := time.Date(2026, 8, 7, 12, 0, 0, 0, time.UTC)
	nodes := map[string]referralNode{
		"0xroot":  {address: "0xroot"},
		"0xchild": {address: "0xchild", parent: "0xroot", boundAt: boundAt},
	}

	before, err := referralRootFromNodes(nodes, "0xchild", boundAt.Add(-time.Second))
	if err != nil || before != "0xchild" {
		t.Fatalf("root before binding = %s, err=%v, want child itself", before, err)
	}
	after, err := referralRootFromNodes(nodes, "0xchild", boundAt)
	if err != nil || after != "0xroot" {
		t.Fatalf("root after binding = %s, err=%v, want root", after, err)
	}
}

func TestPointSettlementAllowsDirectAndTeamRewardForSameWallet(t *testing.T) {
	plan := buildPointSettlementPlan("0xuser", "0xroot", "0xroot", "100.123456", 50)
	if plan.DirectRecipient != "0xroot" || plan.DirectReward != "10.012345" {
		t.Fatalf("unexpected direct reward plan: %#v", plan)
	}
	if plan.TeamRecipient != "0xroot" || plan.TeamReward != "0.500617" || !plan.CountsTowardTeam {
		t.Fatalf("unexpected team reward plan: %#v", plan)
	}
}

func TestTeamLeaderOwnTradeDoesNotCountAsDownlinePerformance(t *testing.T) {
	plan := buildPointSettlementPlan("0xroot", "", "0xroot", "100000", 300)
	if plan.TeamRecipient != "" || plan.TeamReward != "0.000000" || plan.CountsTowardTeam {
		t.Fatalf("leader own trade must not create team effects: %#v", plan)
	}
}

func TestPledgePointBaseExcludesBorrowedCashAndFee(t *testing.T) {
	// curveCost=100, fee=1, borrowed=80 and userPay=21: only net self-pay 20 earns points.
	got, err := pledgePointBaseFromRate("80000000", "21000000", "0.01")
	if err != nil || got != "20" {
		t.Fatalf("pledge point base = %s, err=%v, want 20", got, err)
	}
	if _, err := pledgePointBaseFromRate("100", "1", "0.02"); err == nil {
		t.Fatal("inconsistent event amounts must be rejected")
	}
}
