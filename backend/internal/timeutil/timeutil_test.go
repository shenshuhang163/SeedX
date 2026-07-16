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
