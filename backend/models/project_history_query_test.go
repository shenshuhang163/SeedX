package models

import (
	"reflect"
	"testing"
)

func TestParseProjectHistoryTypesSupportsMultipleValues(t *testing.T) {
	got, err := ParseProjectHistoryTypes([]string{"buy,Sell", "Buy"})
	if err != nil {
		t.Fatalf("ParseProjectHistoryTypes() error = %v", err)
	}
	want := []string{"Buy", "Sell"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ParseProjectHistoryTypes() = %#v, want %#v", got, want)
	}
}

func TestParseProjectHistoryTypesAllCannotBeCombined(t *testing.T) {
	if _, err := ParseProjectHistoryTypes([]string{"all", "Buy"}); err == nil {
		t.Fatal("expected all combined with a type to fail")
	}
}

func TestParseProjectHistoryTypesRejectsUnknownType(t *testing.T) {
	if _, err := ParseProjectHistoryTypes([]string{"not-an-event"}); err == nil {
		t.Fatal("expected unknown type to fail")
	}
}

func TestParsePledgeHistoryTypesRejectsNonPledgeEvents(t *testing.T) {
	if _, err := ParsePledgeHistoryTypes([]string{"Buy"}); err == nil {
		t.Fatal("expected non-pledge event to fail")
	}
}
