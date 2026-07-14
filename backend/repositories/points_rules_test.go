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
	// curveCost=100, fee=1, borrowed=80 and userPay=21: only net self-pay 20 earns points.
	got, err := pledgePointBaseFromRate("80000000000000000000", "21000000000000000000", "0.01")
	if err != nil || got != "20" {
		t.Fatalf("pledge point base = %s, err=%v, want 20", got, err)
	}
	if _, err := pledgePointBaseFromRate("100", "1", "0.02"); err == nil {
		t.Fatal("inconsistent event amounts must be rejected")
	}
}
