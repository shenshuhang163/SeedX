package repositories

import "testing"

func TestShouldIgnorePlainUserTransfer(t *testing.T) {
	contract := "0x0000000000000000000000000000000000000001"
	userA := "0x0000000000000000000000000000000000000002"
	userB := "0x0000000000000000000000000000000000000003"
	for _, tc := range []struct {
		name       string
		from       string
		to         string
		value      string
		wantIgnore bool
	}{
		{name: "ordinary transfer", from: userA, to: userB, value: "1", wantIgnore: false},
		{name: "self transfer", from: userA, to: userA, value: "1", wantIgnore: true},
		{name: "zero transfer", from: userA, to: userB, value: "0", wantIgnore: true},
		{name: "mint", from: zeroAddress(), to: userA, value: "1", wantIgnore: true},
		{name: "project escrow", from: userA, to: contract, value: "1", wantIgnore: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := shouldIgnorePlainUserTransfer(tc.from, tc.to, tc.value, contract); got != tc.wantIgnore {
				t.Fatalf("shouldIgnorePlainUserTransfer() = %v, want %v", got, tc.wantIgnore)
			}
		})
	}
}
