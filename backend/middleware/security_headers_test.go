package middleware

import "testing"

func TestSecurityHeaders(t *testing.T) {
	headers := securityHeaders("/api/projects", true)
	for _, name := range []string{
		"X-Content-Type-Options", "Referrer-Policy", "X-Frame-Options",
		"Permissions-Policy", "Content-Security-Policy", "Strict-Transport-Security",
	} {
		if headers[name] == "" {
			t.Fatalf("missing security header %s", name)
		}
	}
	if got := securityHeaders("/api/projects", false)["Strict-Transport-Security"]; got != "" {
		t.Fatalf("HSTS must not be emitted over plain HTTP, got %q", got)
	}
}
