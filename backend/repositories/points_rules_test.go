package repositories

import "testing"

func TestDecimalFloorMulUsesRequirementReferralRule(t *testing.T) {
	tests := []struct {
		points string
		want   string
	}{
		{points: "9.999999", want: "0"},
		{points: "10", want: "1"},
		{points: "123.456", want: "12"},
	}
	for _, test := range tests {
		if got := decimalFloorMul(test.points, "0.1"); got != test.want {
			t.Fatalf("floor(%s * 0.1) = %s, want %s", test.points, got, test.want)
		}
	}
}

func TestPledgePointBaseExcludesBorrowedCashAndFee(t *testing.T) {
	// total cash is 100, fee is 1, but only the user's net 19 earns points.
	if got := pledgePointBaseFromRate("80", "20", "0.01"); got != "19" {
		t.Fatalf("pledge point base = %s, want 19", got)
	}
	if got := pledgePointBaseFromRate("100", "1", "0.02"); got != "0" {
		t.Fatalf("negative point base must clamp to zero, got %s", got)
	}
}
