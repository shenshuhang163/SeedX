package chain

import (
	"math/big"
	"testing"
)

func TestValueAsBigIntSupportsAbiIntegerTypes(t *testing.T) {
	tests := []struct {
		name  string
		input interface{}
		want  string
	}{
		{name: "big pointer", input: big.NewInt(42), want: "42"},
		{name: "big value", input: *big.NewInt(43), want: "43"},
		{name: "uint8", input: uint8(8), want: "8"},
		{name: "uint16", input: uint16(625), want: "625"},
		{name: "uint32", input: uint32(10000), want: "10000"},
		{name: "uint64", input: uint64(1782655785), want: "1782655785"},
		{name: "int32", input: int32(20), want: "20"},
		{name: "int64", input: int64(300), want: "300"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := valueAsBigInt(tt.input)
			if got.String() != tt.want {
				t.Fatalf("valueAsBigInt(%T) = %s, want %s", tt.input, got.String(), tt.want)
			}
		})
	}
}

func TestProjectStateViewPlanCachesOnlyImmutableFields(t *testing.T) {
	if len(immutableProjectViewMethods) != 18 || len(dynamicProjectViewMethods) != 30 {
		t.Fatalf("view plan immutable=%d dynamic=%d, want 18/30", len(immutableProjectViewMethods), len(dynamicProjectViewMethods))
	}
	seen := map[string]string{}
	for _, method := range immutableProjectViewMethods {
		seen[method] = "immutable"
	}
	for _, method := range dynamicProjectViewMethods {
		if previous := seen[method]; previous != "" {
			t.Fatalf("method %s appears in both %s and dynamic plans", method, previous)
		}
		seen[method] = "dynamic"
	}
	for _, method := range []string{"projectState", "buyFeeRate", "sellFeeRate", "profitTaxRate", "feeFloorBps", "feeNodeBps", "feeIssuerBps", "feePlatformBps", "taxPolicy", "floorAllocationBps", "ratchetThresholdBps", "nextProposalId", "presaleLockStart", "totalPledgeDebt", "graduationConfig"} {
		if seen[method] != "dynamic" {
			t.Fatalf("governance/runtime field %s must not be cached as immutable", method)
		}
	}
}

func TestEffectiveNodeLockStartUsesProjectPresaleStart(t *testing.T) {
	projectStart := big.NewInt(1_786_000_000)
	if got := effectiveNodeLockStart(big.NewInt(0), true, projectStart); got.Cmp(projectStart) != 0 {
		t.Fatalf("presale node lock start = %s, want %s", got, projectStart)
	}
	postSaleStart := big.NewInt(1_786_100_000)
	if got := effectiveNodeLockStart(postSaleStart, false, projectStart); got.Cmp(postSaleStart) != 0 {
		t.Fatalf("post-sale node lock start = %s, want %s", got, postSaleStart)
	}
	if got := formatUnixTimestampOrEmpty(big.NewInt(0)); got != "" {
		t.Fatalf("zero lock start formatted as %q, want empty", got)
	}
}

func TestNodeReleaseProgressIncludesClaimableUnlocked(t *testing.T) {
	total := big.NewInt(10_000_000)
	tests := []struct {
		name      string
		claimed   int64
		claimable int64
		want      string
	}{
		{name: "partially vested but not claimed", claimed: 0, claimable: 7_111_111, want: "71.111110"},
		{name: "fully vested but not claimed", claimed: 0, claimable: 10_000_000, want: "100.000000"},
		{name: "fully claimed", claimed: 10_000_000, claimable: 0, want: "100.000000"},
		{name: "defensively caps malformed total", claimed: 9_000_000, claimable: 9_000_000, want: "100.000000"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := nodeReleaseProgressPercent(total, big.NewInt(tt.claimed), big.NewInt(tt.claimable)); got != tt.want {
				t.Fatalf("nodeReleaseProgressPercent() = %s, want %s", got, tt.want)
			}
		})
	}
}
