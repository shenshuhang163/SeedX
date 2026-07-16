package routers

import "testing"

func TestNormalizeCORSOriginAcceptsOnlyAbsoluteHTTPOrigins(t *testing.T) {
	cases := map[string]string{
		"HTTPS://APP.SeedX.Example/":  "https://app.seedx.example",
		"http://localhost:5173":       "http://localhost:5173",
		"*":                           "",
		"javascript:alert(1)":         "",
		"https://app.seedx.example/x": "",
		"https://user@app.example":    "",
	}
	for input, want := range cases {
		if got := normalizeCORSOrigin(input); got != want {
			t.Fatalf("normalizeCORSOrigin(%q) = %q, want %q", input, got, want)
		}
	}
}
