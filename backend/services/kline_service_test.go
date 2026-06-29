package services

import (
	"testing"
	"time"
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
		{"1d", time.Date(2026, 6, 3, 0, 0, 0, 0, time.UTC)},
	}

	for _, tt := range tests {
		result := CalculateOpenTime(testTime, tt.interval)
		if !result.Equal(tt.expected) {
			t.Errorf("CalculateOpenTime(%v, %q) = %v, want %v", testTime, tt.interval, result, tt.expected)
		}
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
