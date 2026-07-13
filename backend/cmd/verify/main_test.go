package main

import "testing"

func TestIsKnownProjectState(t *testing.T) {
	for _, state := range []string{"node_sale", "launch_failed", "trading", "graduating", "graduated", " Graduated "} {
		if !isKnownProjectState(state) {
			t.Fatalf("expected valid project state %q", state)
		}
	}
	for _, state := range []string{"", "failed", "unknown"} {
		if isKnownProjectState(state) {
			t.Fatalf("expected invalid project state %q", state)
		}
	}
}
