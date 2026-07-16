package controllers

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/beego/beego/v2/server/web"

	"seedx-launchpad/backend/models"
)

func TestSessionCookieSecurityAttributes(t *testing.T) {
	cookie := newSessionCookie("secret", time.Now().Add(time.Hour))
	if cookie.Name != models.SessionCookieName || cookie.Path != "/" || cookie.Domain != "" {
		t.Fatalf("unexpected host cookie scope: %#v", cookie)
	}
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteStrictMode {
		t.Fatalf("session cookie is missing required security attributes: %#v", cookie)
	}
	if cookie.MaxAge <= 0 {
		t.Fatalf("session cookie MaxAge = %d, want positive", cookie.MaxAge)
	}

	expired := expiredSessionCookie()
	if !expired.HttpOnly || !expired.Secure || expired.SameSite != http.SameSiteStrictMode || expired.MaxAge >= 0 {
		t.Fatalf("expired cookie does not preserve secure deletion attributes: %#v", expired)
	}
}

func TestLoginResponseDoesNotExposeSessionToken(t *testing.T) {
	payload, err := json.Marshal(models.LoginResponse{Address: "0x1", Token: "secret", ExpiresAt: "later"})
	if err != nil {
		t.Fatal(err)
	}
	if string(payload) != `{"address":"0x1","expiresAt":"later"}` {
		t.Fatalf("unexpected login JSON: %s", payload)
	}
}

func TestCookieSessionWriteRequiresTrustedOriginAndClient(t *testing.T) {
	restore := web.AppConfig.DefaultString("cors_allowed_origins", "")
	defer func() { _ = web.AppConfig.Set("cors_allowed_origins", restore) }()
	_ = web.AppConfig.Set("cors_allowed_origins", "https://app.seedx.example")

	request, err := http.NewRequest(http.MethodPost, "https://api.seedx.example/api/projects", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Origin", "https://app.seedx.example")
	request.Header.Set(trustedClientHeader, "web")
	if !cookieSessionRequestAllowed(request) {
		t.Fatal("expected configured web origin to be allowed")
	}

	request.Header.Set("Origin", "https://evil.example")
	if cookieSessionRequestAllowed(request) {
		t.Fatal("expected untrusted origin to be rejected")
	}
	request.Header.Set("Origin", "https://app.seedx.example")
	request.Header.Del(trustedClientHeader)
	if cookieSessionRequestAllowed(request) {
		t.Fatal("expected missing trusted-client header to be rejected")
	}
}
