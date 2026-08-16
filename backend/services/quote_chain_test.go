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

func TestStableDecimalPrecisionAcceptsTrailingZerosAndRoundsSlippageBounds(t *testing.T) {
	strict, err := parseDecimalToUnits("1.250000000000000000", 6)
	if err != nil || strict.String() != "1250000" {
		t.Fatalf("strict trailing-zero precision = %v, %v; want 1250000, nil", strict, err)
	}
	if _, err := parseDecimalToUnits("1.25000001", 6); err == nil {
		t.Fatal("strict precision unexpectedly accepted non-zero digits beyond six decimals")
	}
	floor, err := parseDecimalToUnitsWithRounding("0.12222144", 6, true, false)
	if err != nil || floor.String() != "122221" {
		t.Fatalf("floor = %v, %v; want 122221, nil", floor, err)
	}
	ceil, err := parseDecimalToUnitsWithRounding("0.12222144", 6, false, true)
	if err != nil || ceil.String() != "122222" {
		t.Fatalf("ceil = %v, %v; want 122222, nil", ceil, err)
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

func TestSingleTradeLimitUsesProjectBpsAndSupportsDisabledSentinel(t *testing.T) {
	supply := new(big.Int).Mul(big.NewInt(1_000), quoteWAD)
	limited := &onChainQuoteContext{supply: supply, maxSingleTradeBps: 250}
	limit, enabled := limited.singleTradeLimit()
	if !enabled || limit.Cmp(new(big.Int).Mul(big.NewInt(25), quoteWAD)) != 0 {
		t.Fatalf("250 bps limit = %v, %t; want 25 tokens, true", limit, enabled)
	}

	unlimited := &onChainQuoteContext{supply: supply, maxSingleTradeBps: 10_000}
	if limit, enabled := unlimited.singleTradeLimit(); enabled || limit != nil {
		t.Fatalf("10000 bps sentinel = %v, %t; want nil, false", limit, enabled)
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

func TestMinimumBuyCashForNetMatchesContractCeilFee(t *testing.T) {
	netCost := new(big.Int).Mul(big.NewInt(98), quoteWAD)
	cash, ok := minimumBuyCashForNet(netCost, big.NewInt(20_000))
	if !ok || cash.Cmp(new(big.Int).Mul(big.NewInt(100), quoteWAD)) != 0 {
		t.Fatalf("cash = %v, %t; want 100 WAD", cash, ok)
	}
	net := new(big.Int).Sub(new(big.Int).Set(cash), ceilPPM(cash, big.NewInt(20_000)))
	if net.Cmp(netCost) < 0 {
		t.Fatalf("net cash %s is below cost %s", net, netCost)
	}
	previous := new(big.Int).Sub(new(big.Int).Set(cash), big.NewInt(1))
	previousNet := new(big.Int).Sub(previous, ceilPPM(previous, big.NewInt(20_000)))
	if previousNet.Cmp(netCost) >= 0 {
		t.Fatal("buy cash result is not minimal")
	}
}

func TestCurveEffectiveAreaMatchesLinearSellReturn(t *testing.T) {
	points := []curveRawPoint{
		{supply: new(big.Int), rawPrice: new(big.Int).Set(quoteWAD)},
		{supply: new(big.Int).Mul(big.NewInt(100), quoteWAD), rawPrice: new(big.Int).Mul(big.NewInt(2), quoteWAD)},
	}
	from := new(big.Int).Mul(big.NewInt(90), quoteWAD)
	to := new(big.Int).Mul(big.NewInt(100), quoteWAD)
	area, err := curveEffectiveArea(points, from, to, new(big.Int), false)
	if err != nil {
		t.Fatal(err)
	}
	want := new(big.Int).Div(new(big.Int).Mul(big.NewInt(195), quoteWAD), big.NewInt(10))
	if area.Cmp(want) != 0 {
		t.Fatalf("area = %s, want %s", area, want)
	}
}

func TestSellAmountsIncludeUserSpecificProfitTax(t *testing.T) {
	q := &onChainQuoteContext{sellFee: big.NewInt(20_000), profitTax: big.NewInt(100_000)}
	user := sellUserSnapshot{
		balance:   new(big.Int).Mul(big.NewInt(100), quoteWAD),
		costBasis: new(big.Int).Mul(big.NewInt(50), quoteWAD),
	}
	tokenIn := new(big.Int).Mul(big.NewInt(10), quoteWAD)
	gross := new(big.Int).Mul(big.NewInt(10), quoteWAD)
	fee, profit, tax, cashOut := sellAmountsForGross(q, user, tokenIn, gross)
	if formatWAD(fee, 18) != "0.2" || formatWAD(profit, 18) != "5" || formatWAD(tax, 18) != "0.5" || formatWAD(cashOut, 18) != "9.3" {
		t.Fatalf("unexpected sell amounts fee=%s profit=%s tax=%s cash=%s", fee, profit, tax, cashOut)
	}
}
