package middleware

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"seedx-launchpad/backend/models"
)

func TestRateLimiterResetsFromWindowStart(t *testing.T) {
	now := time.Now()
	limiter := &RateLimiter{
		visitors: map[string]*visitor{
			"client": {
				count:       2,
				windowStart: now.Add(-time.Minute),
				lastSeen:    now,
			},
		},
		rate:   2,
		window: time.Minute,
	}

	if !limiter.IsAllowed("client") {
		t.Fatal("request should be allowed after the fixed window expires")
	}
	if got := limiter.visitors["client"].count; got != 1 {
		t.Fatalf("count after window reset = %d, want 1", got)
	}
}

func TestClassifyAPIRequestUsesIndependentPolicies(t *testing.T) {
	cases := []struct {
		method, path, want string
	}{
		{method: http.MethodPost, path: "/api/auth/login", want: "auth_login"},
		{method: http.MethodPost, path: "/api/upload/logo", want: "upload"},
		{method: http.MethodPost, path: "/api/quotes/preview-buy", want: "quote"},
		{method: http.MethodPost, path: "/api/projects/0x1/action-tx-params", want: "tx_params"},
		{method: http.MethodGet, path: "/api/admin/projects", want: "admin"},
		{method: http.MethodGet, path: "/api/projects", want: "general"},
	}
	for _, tc := range cases {
		request, err := http.NewRequest(tc.method, "http://example.test"+tc.path, nil)
		if err != nil {
			t.Fatal(err)
		}
		if got := classifyAPIRequest(request, 300).name; got != tc.want {
			t.Fatalf("%s %s policy = %q, want %q", tc.method, tc.path, got, tc.want)
		}
	}
}

func TestRateLimitKeyDoesNotContainBearerToken(t *testing.T) {
	request, err := http.NewRequest(http.MethodGet, "http://example.test/api/projects", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.RemoteAddr = "192.0.2.1:1234"
	request.Header.Set("Authorization", "Bearer secret-token")
	key := requestRateLimitKey(request)
	if strings.Contains(key, "secret-token") {
		t.Fatalf("rate-limit key leaked bearer token: %q", key)
	}
}

func TestRateLimitKeyUsesCookieWithoutLeakingIt(t *testing.T) {
	request, err := http.NewRequest(http.MethodGet, "http://example.test/api/projects", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.RemoteAddr = "192.0.2.1:1234"
	request.AddCookie(&http.Cookie{Name: models.SessionCookieName, Value: "secret-cookie"})
	key := requestRateLimitKey(request)
	if !strings.Contains(key, ":session:") || strings.Contains(key, "secret-cookie") {
		t.Fatalf("unexpected cookie-backed rate-limit key: %q", key)
	}
}

func TestRandomCredentialsCannotChangeIPLimitKey(t *testing.T) {
	first, err := http.NewRequest(http.MethodGet, "http://example.test/api/projects", nil)
	if err != nil {
		t.Fatal(err)
	}
	second := first.Clone(first.Context())
	first.RemoteAddr = "192.0.2.44:1001"
	second.RemoteAddr = "192.0.2.44:1002"
	first.Header.Set("Authorization", "Bearer random-one")
	second.Header.Set("Authorization", "Bearer random-two")
	firstIPKey := "ip:" + RequestClientIP(first)
	secondIPKey := "ip:" + RequestClientIP(second)
	if firstIPKey != secondIPKey {
		t.Fatalf("credential changed mandatory IP key: %q != %q", firstIPKey, secondIPKey)
	}
	if requestRateLimitKey(first) == requestRateLimitKey(second) {
		t.Fatal("independent identity keys unexpectedly collided")
	}
}

func TestRateLimiterBlocksWithinCurrentWindow(t *testing.T) {
	now := time.Now()
	limiter := &RateLimiter{
		visitors: map[string]*visitor{
			"client": {
				count:       2,
				windowStart: now,
				lastSeen:    now,
			},
		},
		rate:   2,
		window: time.Minute,
	}

	if limiter.IsAllowed("client") {
		t.Fatal("request should be rejected after reaching the limit in the current window")
	}
}
