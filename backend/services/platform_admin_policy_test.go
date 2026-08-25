package services

import "testing"

func TestValidateTierEconomicPolicyValues(t *testing.T) {
	valid := [][3]uint64{
		{100, 100, 0},
		{30_000, 50_000, 200_000},
		{50_000, 50_000, 300_000},
	}
	for _, values := range valid {
		if err := validateTierEconomicPolicyValues(values[0], values[1], values[2]); err != nil {
			t.Fatalf("expected valid policy %v: %v", values, err)
		}
	}

	invalid := [][3]uint64{
		{99, 100, 0},
		{50_100, 100, 0},
		{101, 100, 0},
		{100, 99, 0},
		{100, 50_100, 0},
		{100, 101, 0},
		{100, 100, 300_100},
		{100, 100, 1},
	}
	for _, values := range invalid {
		if err := validateTierEconomicPolicyValues(values[0], values[1], values[2]); err == nil {
			t.Fatalf("expected invalid policy %v", values)
		}
	}
}

func TestValidateTierDistributionPolicyValues(t *testing.T) {
	valid := [][4]uint16{{6000, 2000, 1000, 1000}, {6500, 1500, 1500, 500}}
	for _, values := range valid {
		if err := validateTierDistributionPolicyValues(values[0], values[1], values[2], values[3]); err != nil {
			t.Fatalf("expected valid distribution %v: %v", values, err)
		}
	}
	invalid := [][4]uint16{{6000, 2001, 999, 999}, {6000, 2000, 999, 1000}, {7000, 3000, 0, 0}}
	for _, values := range invalid {
		if err := validateTierDistributionPolicyValues(values[0], values[1], values[2], values[3]); err == nil {
			t.Fatalf("expected invalid distribution %v", values)
		}
	}
}

func TestResolveProjectCreationSplit(t *testing.T) {
	node, issuer, err := resolveProjectCreationSplit(0, 0, 2000, 1000, 1000, true)
	if err != nil || node != 2000 || issuer != 1000 {
		t.Fatalf("default split = %d/%d, err=%v", node, issuer, err)
	}
	node, issuer, err = resolveProjectCreationSplit(2003, 997, 2000, 1000, 1000, true)
	if err != nil || node != 2003 || issuer != 997 {
		t.Fatalf("explicit split = %d/%d, err=%v", node, issuer, err)
	}
	if _, _, err = resolveProjectCreationSplit(2003, 998, 2000, 1000, 1000, false); err == nil {
		t.Fatal("invalid explicit split unexpectedly accepted")
	}
}
