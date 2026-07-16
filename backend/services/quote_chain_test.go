package services

import (
	"fmt"
	"math/big"
	"testing"

	"seedx-launchpad/backend/chainabi"
)

func TestQuoteBigIntNormalizesABIIntegerTypes(t *testing.T) {
	tests := []struct {
		name  string
		value interface{}
		want  uint64
	}{
		{name: "big int", value: big.NewInt(123), want: 123},
		{name: "uint8", value: uint8(8), want: 8},
		{name: "uint16", value: uint16(1600), want: 1600},
		{name: "uint32", value: uint32(3200), want: 3200},
		{name: "uint64", value: uint64(6400), want: 6400},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, ok := quoteBigInt(test.value)
			if !ok || got.Uint64() != test.want {
				t.Fatalf("quoteBigInt(%T) = %v, %t; want %d, true", test.value, got, ok, test.want)
			}
		})
	}

	if _, ok := quoteBigInt("100"); ok {
		t.Fatal("quoteBigInt accepted a non-integer ABI value")
	}
}

func TestQuoteSnapshotMethodsMatchCanonicalProjectABI(t *testing.T) {
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatal(err)
	}
	privateTaxMethods := map[string]bool{
		"taxFloorBps": true, "taxNodeBps": true, "taxIssuerBps": true, "taxPlatformBps": true,
	}
	for _, method := range quoteProjectSnapshotMethods {
		if privateTaxMethods[method] {
			t.Fatalf("private project state %s must come from the indexed policy projection", method)
		}
		if _, ok := projectABI.Methods[method]; !ok {
			t.Fatalf("quote snapshot method %s is absent from canonical project ABI", method)
		}
	}
}

func TestQuoteCostBoundarySearchesAreInclusive(t *testing.T) {
	minimum, ok := minCostSatisfyingQuote(big.NewInt(0), big.NewInt(100), func(value *big.Int) bool {
		return value.Cmp(big.NewInt(37)) >= 0
	})
	if !ok || minimum.Cmp(big.NewInt(37)) != 0 {
		t.Fatalf("minimum = %v, %t; want 37, true", minimum, ok)
	}

	maximum, ok := maxCostSatisfyingQuote(big.NewInt(0), big.NewInt(100), func(value *big.Int) bool {
		return value.Cmp(big.NewInt(73)) <= 0
	})
	if !ok || maximum.Cmp(big.NewInt(73)) != 0 {
		t.Fatalf("maximum = %v, %t; want 73, true", maximum, ok)
	}

	if _, ok := minCostSatisfyingQuote(big.NewInt(0), big.NewInt(10), func(*big.Int) bool { return false }); ok {
		t.Fatal("minimum search reported a result for an unsatisfied range")
	}
}

func TestPledgeSelfPayBoundaryUsesContractIntegerMath(t *testing.T) {
	collateral := new(big.Int).Mul(big.NewInt(500), quoteWAD)
	buyFee := big.NewInt(20_000)
	low := new(big.Int).Mul(big.NewInt(500), quoteWAD)
	high := new(big.Int).Mul(big.NewInt(1_000), quoteWAD)
	boundary, ok := minCostSatisfyingQuote(low, high, func(cost *big.Int) bool {
		_, _, userPay := pledgePaymentForCost(cost, collateral, buyFee)
		minimum := new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(cost), big.NewInt(20)), big.NewInt(100))
		return userPay.Cmp(minimum) >= 0
	})
	if !ok {
		t.Fatal("expected a self-pay boundary")
	}
	assertSatisfied := func(cost *big.Int, want bool) {
		t.Helper()
		_, _, userPay := pledgePaymentForCost(cost, collateral, buyFee)
		minimum := new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(cost), big.NewInt(20)), big.NewInt(100))
		if got := userPay.Cmp(minimum) >= 0; got != want {
			t.Fatalf("self-pay predicate at %s = %t, want %t", cost, got, want)
		}
	}
	assertSatisfied(boundary, true)
	assertSatisfied(new(big.Int).Sub(new(big.Int).Set(boundary), big.NewInt(1)), false)
}

func TestPledgeConstraintErrorSurvivesWrapping(t *testing.T) {
	err := newPledgeConstraintError("outside range", "MIN_SINGLE_BUY", "min", "981", "INCREASE_BUY_TOKEN", 123)
	wrapped := fmt.Errorf("calculate pledgeBuy user self-pay failed: %w", err)
	data, ok := PledgeConstraintErrorData(wrapped)
	if !ok {
		t.Fatal("wrapped pledge constraint error was not recognized")
	}
	if data.ReasonCode != "MIN_SINGLE_BUY" || data.Direction != "min" || data.BoundBuyToken != "981" || data.SnapshotBlock != 123 {
		t.Fatalf("unexpected error data: %+v", data)
	}
}
