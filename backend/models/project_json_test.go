package models

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestScaleTierConfigAllowedGovernanceParamIDsMarshalAsArray(t *testing.T) {
	payload, err := json.Marshal(ScaleTierSnapshot{
		AllowedGovernanceParamIDs: []int{4, 5, 6, 7, 8, 9, 10, 11, 12, 13},
	})
	if err != nil {
		t.Fatalf("marshal scale tier config: %v", err)
	}

	if !strings.Contains(string(payload), `"allowedGovernanceParamIds":[4,5,6,7,8,9,10,11,12,13]`) {
		t.Fatalf("allowed governance params must be a JSON integer array: %s", payload)
	}
}

func TestNormalizeManagedLogoURL(t *testing.T) {
	cases := map[string]string{
		"https://47.236.43.234/uploads/logos/logo.png": "/uploads/logos/logo.png",
		"http://47.236.43.234/uploads/logos/logo.png":  "/uploads/logos/logo.png",
		"https://seedx.cc/uploads/logos/logo.png":      "/uploads/logos/logo.png",
		"https://cdn.example/logo.png":                 "https://cdn.example/logo.png",
	}
	for input, want := range cases {
		if got := NormalizeManagedLogoURL(input); got != want {
			t.Fatalf("NormalizeManagedLogoURL(%q) = %q, want %q", input, got, want)
		}
	}
}
