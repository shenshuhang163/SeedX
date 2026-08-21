package timeutil

import (
	"testing"
	"time"
)

func TestFormatBeijing(t *testing.T) {
	got := FormatBeijing(time.Unix(1784038804, 0), time.RFC3339)
	if got != "2026-07-14T22:20:04+08:00" {
		t.Fatalf("FormatBeijing = %s", got)
	}
}

func TestParseBeijing(t *testing.T) {
	got, err := ParseBeijing("2006-01-02 15:04:05.000", "2026-07-14 22:20:04.000")
	if err != nil {
		t.Fatal(err)
	}
	if got.Unix() != 1784038804 {
		t.Fatalf("ParseBeijing unix = %d", got.Unix())
	}
}

func TestKlineCalendarBucketsUseBeijingBoundaries(t *testing.T) {
	value := time.Date(2026, 8, 20, 1, 2, 3, 0, BeijingLocation())
	if got := KlineBucketStart(value, "1d"); got.Hour() != 0 || got.Day() != 20 {
		t.Fatalf("daily bucket = %v", got)
	}
	if got := KlineBucketStart(value, "1w"); got.Weekday() != time.Monday || got.Day() != 17 {
		t.Fatalf("weekly bucket = %v", got)
	}
	if got := KlineBucketStart(value, "1mo"); got.Day() != 1 || got.Month() != time.August {
		t.Fatalf("monthly bucket = %v", got)
	}
}
