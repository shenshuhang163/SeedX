package models

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestScaleTierConfigAllowedGovernanceParamIDsMarshalAsArray(t *testing.T) {
	payload, err := json.Marshal(ScaleTierSnapshot{
		AllowedGovernanceParamIDs: []int{4, 5, 6, 7, 8, 9, 10, 11, 12},
	})
	if err != nil {
		t.Fatalf("marshal scale tier config: %v", err)
	}

	if !strings.Contains(string(payload), `"allowedGovernanceParamIds":[4,5,6,7,8,9,10,11,12]`) {
		t.Fatalf("allowed governance params must be a JSON integer array: %s", payload)
	}
}
