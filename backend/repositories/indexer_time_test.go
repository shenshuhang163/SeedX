package repositories

import (
	"testing"
	"time"
)

func TestParseIndexedEventTimeTreatsZoneLessValuesAsBeijingTime(t *testing.T) {
	got := parseIndexedEventTime("2026-07-31 12:03:24.000")
	want, err := time.Parse(time.RFC3339, "2026-07-31T12:03:24+08:00")
	if err != nil {
		t.Fatal(err)
	}
	if !got.Equal(want) {
		t.Fatalf("parseIndexedEventTime() = %s, want %s", got.Format(time.RFC3339), want.Format(time.RFC3339))
	}
}

func TestParseIndexedEventTimePreservesRFC3339Offset(t *testing.T) {
	got := parseIndexedEventTime("2026-07-31T12:03:24+08:00")
	want, err := time.Parse(time.RFC3339, "2026-07-31T12:03:24+08:00")
	if err != nil {
		t.Fatal(err)
	}
	if !got.Equal(want) {
		t.Fatalf("parseIndexedEventTime() = %s, want %s", got.Format(time.RFC3339), want.Format(time.RFC3339))
	}
}
