package models

import "testing"

func TestErrorWithDataPreservesStructuredBusinessDetails(t *testing.T) {
	details := PledgeQuoteErrorData{ReasonCode: "MIN_SINGLE_BUY", Direction: "min"}
	response := ErrorWithData(30008, "outside range", details)
	if response.Code != 30008 || response.Message != "outside range" {
		t.Fatalf("unexpected response envelope: %+v", response)
	}
	got, ok := response.Data.(PledgeQuoteErrorData)
	if !ok || got.ReasonCode != details.ReasonCode || got.Direction != details.Direction {
		t.Fatalf("unexpected response data: %#v", response.Data)
	}
}
