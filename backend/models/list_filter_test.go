package models

import (
	"reflect"
	"testing"
)

func TestParseUserTransactionTypesSupportsRepeatedCSV(t *testing.T) {
	got, err := ParseUserTransactionTypes([]string{"buy,sell", "buy"})
	if err != nil {
		t.Fatalf("ParseUserTransactionTypes() error = %v", err)
	}
	if want := []string{"buy", "sell"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("ParseUserTransactionTypes() = %#v, want %#v", got, want)
	}
}

func TestParseLedgerTypesRejectsAllMixedWithValues(t *testing.T) {
	if _, err := ParseLedgerTypes([]string{"all", "buy"}, "action"); err == nil {
		t.Fatal("expected all mixed with concrete values to fail")
	}
}
