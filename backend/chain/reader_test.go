package chain

import (
	"seedx-launchpad/backend/chainabi"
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
	if len(immutableProjectViewMethods) != 21 || len(dynamicProjectViewMethods) != 28 {
		t.Fatalf("view plan immutable=%d dynamic=%d, want 21/28", len(immutableProjectViewMethods), len(dynamicProjectViewMethods))
	}
	// Every method the reader batches must exist on the canonical project ABI. Without this the
	// reader can keep calling a getter that was renamed or removed, and the failure only shows
	// up against a freshly deployed contract.
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatal(err)
	}
	for _, method := range append(append([]string{}, immutableProjectViewMethods...), dynamicProjectViewMethods...) {
		if _, ok := projectABI.Methods[method]; !ok {
			t.Fatalf("view method %s is absent from the canonical project ABI", method)
		}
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
	for _, method := range []string{"projectState", "buyFeeRate", "sellFeeRate", "profitTaxRate", "feeFloorBps", "feeNodeBps", "feeIssuerBps", "feePlatformBps", "nextProposalId", "presaleLockStart", "totalPledgeDebt"} {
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
