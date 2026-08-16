package repositories

import "testing"

func TestPlatformIncomeEventIDIncludesLogIndex(t *testing.T) {
	const txHash = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

	first := platformIncomeEventID(txHash, 1)
	second := platformIncomeEventID(txHash, 2)
	if first == second {
		t.Fatal("different logs in one transaction must have different income IDs")
	}
	if len(first) != 66 || first[:2] != "0x" {
		t.Fatalf("income ID must be a bytes32 hex value, got %q", first)
	}
	if first != platformIncomeEventID(txHash, 1) {
		t.Fatal("income ID must be deterministic for idempotent replay")
	}
}
