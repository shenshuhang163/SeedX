package services

import (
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
