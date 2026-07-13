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

func TestPendingNodeRewardMatchesContractSettlement(t *testing.T) {
	wad := new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil)
	unreleased := new(big.Int).Mul(big.NewInt(20), wad)
	accumulated := new(big.Int).Div(new(big.Int).Set(wad), big.NewInt(2))
	debt := new(big.Int).Mul(big.NewInt(8), wad)

	if got := pendingNodeReward(unreleased, accumulated, debt); got.Cmp(new(big.Int).Mul(big.NewInt(2), wad)) != 0 {
		t.Fatalf("pending reward = %s, want 2e18", got)
	}
	if got := pendingNodeReward(unreleased, accumulated, new(big.Int).Mul(big.NewInt(11), wad)); got.Sign() != 0 {
		t.Fatalf("negative pending reward must clamp to zero, got %s", got)
	}
}
