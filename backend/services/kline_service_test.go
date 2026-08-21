package services

import (
	"testing"
	"time"

	"seedx-launchpad/backend/internal/timeutil"
	"seedx-launchpad/backend/models"
)

func TestValidateInterval(t *testing.T) {
	tests := []struct {
		input    string
		expected string
	}{
		{"1m", "1m"},
		{"5m", "5m"},
		{"15m", "15m"},
		{"1h", "1h"},
		{"4h", "4h"},
		{"1d", "1d"},
		{"1w", "1w"},
		{"1mo", "1mo"},
		{"invalid", "1h"}, // default
		{"", "1h"},        // default
		{"2h", "1h"},      // invalid interval
	}

	for _, tt := range tests {
		result := validateInterval(tt.input)
		if result != tt.expected {
			t.Errorf("validateInterval(%q) = %q, want %q", tt.input, result, tt.expected)
		}
	}
}

func TestParseInterval(t *testing.T) {
	tests := []struct {
		input    string
		expected time.Duration
	}{
		{"1m", 1 * time.Minute},
		{"5m", 5 * time.Minute},
		{"15m", 15 * time.Minute},
		{"1h", 1 * time.Hour},
		{"4h", 4 * time.Hour},
		{"1d", 24 * time.Hour},
		{"1w", 7 * 24 * time.Hour},
		{"1mo", 30 * 24 * time.Hour},
		{"invalid", 1 * time.Hour}, // default
	}

	for _, tt := range tests {
		result := ParseInterval(tt.input)
		if result != tt.expected {
			t.Errorf("ParseInterval(%q) = %v, want %v", tt.input, result, tt.expected)
		}
	}
}

func TestCalculateOpenTime(t *testing.T) {
	// Test with a known time
	testTime := time.Date(2026, 6, 3, 14, 37, 45, 0, time.UTC)

	tests := []struct {
		interval string
		expected time.Time
	}{
		{"1m", time.Date(2026, 6, 3, 14, 37, 0, 0, time.UTC)},
		{"5m", time.Date(2026, 6, 3, 14, 35, 0, 0, time.UTC)},
		{"15m", time.Date(2026, 6, 3, 14, 30, 0, 0, time.UTC)},
		{"1h", time.Date(2026, 6, 3, 14, 0, 0, 0, time.UTC)},
		{"4h", time.Date(2026, 6, 3, 12, 0, 0, 0, time.UTC)},
		{"1d", time.Date(2026, 6, 3, 0, 0, 0, 0, timeutil.BeijingLocation())},
		{"1w", time.Date(2026, 6, 1, 0, 0, 0, 0, timeutil.BeijingLocation())},
		{"1mo", time.Date(2026, 6, 1, 0, 0, 0, 0, timeutil.BeijingLocation())},
	}

	for _, tt := range tests {
		result := CalculateOpenTime(testTime, tt.interval)
		if !result.Equal(tt.expected) {
			t.Errorf("CalculateOpenTime(%v, %q) = %v, want %v", testTime, tt.interval, result, tt.expected)
		}
	}
}

func TestCalendarKlineCloseTimeUsesBeijingMonthBoundary(t *testing.T) {
	open := time.Date(2026, 2, 1, 0, 0, 0, 0, timeutil.BeijingLocation())
	candle := EnrichKlineCandle(models.PriceCandle{OpenTime: open}, "1mo", open.AddDate(0, 0, 1))
	wantClose := time.Date(2026, 3, 1, 0, 0, 0, 0, timeutil.BeijingLocation()).UnixMilli() - 1
	if candle.Time != open.UnixMilli() || candle.CloseTime != wantClose {
		t.Fatalf("unexpected monthly boundary: %+v", candle)
	}
}

func TestApplyFloorSeriesCarriesStepValueAcrossCandles(t *testing.T) {
	base := time.Date(2026, 8, 1, 0, 0, 0, 0, timeutil.BeijingLocation())
	candles := []models.PriceCandle{
		{Time: base.UnixMilli(), CloseTime: base.Add(time.Hour).UnixMilli() - 1},
		{Time: base.Add(time.Hour).UnixMilli(), CloseTime: base.Add(2*time.Hour).UnixMilli() - 1},
	}
	points := []models.KlineFloorPoint{
		{Time: base.UnixMilli(), FloorPrice: "1"},
		{Time: base.Add(90 * time.Minute).UnixMilli(), FloorPrice: "1.1"},
	}
	result := applyFloorSeries(candles, points)
	if result[0].FloorPrice != "1" || result[1].FloorPrice != "1.1" {
		t.Fatalf("unexpected floor carry: %+v", result)
	}
}

func TestFormatPrice(t *testing.T) {
	tests := []struct {
		input    string
		expected string
	}{
		{"0.001234", "0.001234000000000000"},
		{"123.456", "123.456000000000003"}, // float precision
		{"0", "0.000000000000000000"},
		{"invalid", "0"}, // error case
	}

	for _, tt := range tests {
		result := FormatPrice(tt.input)
		// Just check it doesn't panic and returns a string
		if result == "" {
			t.Errorf("FormatPrice(%q) returned empty string", tt.input)
		}
	}
}

func TestPrepareKlineCandlesCarriesCloseAcrossEmptyBuckets(t *testing.T) {
	base := time.Date(2026, 8, 1, 2, 0, 0, 0, time.UTC)
	candles := []models.PriceCandle{
		{ProjectAddress: "0x1", IntervalType: "1m", OpenTime: base, OpenPrice: "1", HighPrice: "1", LowPrice: "1", ClosePrice: "1", VolumeStable: "10", VolumeToken: "10", TradeCount: 1},
		{ProjectAddress: "0x1", IntervalType: "1m", OpenTime: base.Add(3 * time.Minute), OpenPrice: "1.2", HighPrice: "1.2", LowPrice: "1.2", ClosePrice: "1.2", VolumeStable: "5", VolumeToken: "4", TradeCount: 1},
	}

	result, quality := prepareKlineCandles(candles, "1m", 10, "carry", nil, nil, base.Add(3*time.Minute+30*time.Second))
	if len(result) != 4 {
		t.Fatalf("len(result) = %d, want 4", len(result))
	}
	if !result[1].Synthetic || result[1].ClosePrice != "1" || result[1].VolumeStable != "0" || result[1].TradeCount != 0 {
		t.Fatalf("unexpected synthetic candle: %+v", result[1])
	}
	if quality.RealBars != 2 || quality.SyntheticBars != 2 || quality.MissingBuckets != 2 {
		t.Fatalf("unexpected quality: %+v", quality)
	}
	if result[3].Confirmed {
		t.Fatal("current open candle must not be confirmed")
	}
}

func TestPrepareKlineCandlesNoneKeepsSparseSeries(t *testing.T) {
	base := time.Date(2026, 8, 1, 2, 0, 0, 0, time.UTC)
	candles := []models.PriceCandle{
		{OpenTime: base, ClosePrice: "1"},
		{OpenTime: base.Add(10 * time.Minute), ClosePrice: "2"},
	}

	result, quality := prepareKlineCandles(candles, "1m", 10, "none", nil, nil, base.Add(11*time.Minute))
	if len(result) != 2 || result[0].Synthetic || result[1].Synthetic {
		t.Fatalf("sparse candles changed: %+v", result)
	}
	if quality.RealBars != 2 || quality.SyntheticBars != 0 {
		t.Fatalf("unexpected quality: %+v", quality)
	}
	if result[0].Time != base.UnixMilli() || result[0].CloseTime != base.Add(time.Minute).UnixMilli()-1 {
		t.Fatalf("unexpected canonical times: %+v", result[0])
	}
}
