package repositories

import (
	"database/sql"
	"testing"
)

func TestDisplayStoredDecimalTrimsDatabasePadding(t *testing.T) {
	cases := []struct {
		input sql.NullString
		want  string
	}{
		{input: sql.NullString{String: "10000.000000000000000000", Valid: true}, want: "10000"},
		{input: sql.NullString{String: "0.001000000000000000", Valid: true}, want: "0.001"},
		{input: sql.NullString{}, want: ""},
	}
	for _, tc := range cases {
		if got := displayStoredDecimal(tc.input); got != tc.want {
			t.Fatalf("displayStoredDecimal(%#v) = %q, want %q", tc.input, got, tc.want)
		}
	}
}
