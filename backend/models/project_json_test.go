package models

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestScaleTierConfigAllowedGovernanceParamIDsMarshalAsArray(t *testing.T) {
	payload, err := json.Marshal(ScaleTierSnapshot{
		AllowedGovernanceParamIDs: []int{5, 8, 10, 11, 12},
	})
	if err != nil {
		t.Fatalf("marshal scale tier config: %v", err)
	}

	if !strings.Contains(string(payload), `"allowedGovernanceParamIds":[5,8,10,11,12]`) {
		t.Fatalf("allowed governance params must be a JSON integer array: %s", payload)
	}
}
