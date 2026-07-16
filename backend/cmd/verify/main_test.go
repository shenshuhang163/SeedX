package main

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"seedx-launchpad/backend/models"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (fn roundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return fn(request)
}

func TestIsKnownProjectState(t *testing.T) {
	for _, state := range []string{"node_sale", "launch_failed", "trading", "graduating", "graduated", " Graduated "} {
		if !isKnownProjectState(state) {
			t.Fatalf("expected valid project state %q", state)
		}
	}
	for _, state := range []string{"", "failed", "unknown"} {
		if isKnownProjectState(state) {
			t.Fatalf("expected invalid project state %q", state)
		}
	}
}

func TestSessionCookieTransportCapturesAndReusesSecureCookie(t *testing.T) {
	requests := 0
	transport := &sessionCookieTransport{trustedOrigin: "http://127.0.0.1:8080", base: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		requests++
		if requests == 1 {
			if got := request.Header.Get("X-SeedX-Client"); got != "verify" {
				t.Fatalf("expected trusted client header, got %q", got)
			}
			if got := request.Header.Get("Origin"); got != "http://127.0.0.1:8080" {
				t.Fatalf("unexpected origin %q", got)
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header: http.Header{"Set-Cookie": []string{
					models.SessionCookieName + "=secret; Path=/; HttpOnly; Secure; SameSite=Strict",
				}},
				Body: io.NopCloser(strings.NewReader("{}")),
			}, nil
		}
		if got := request.Header.Get("Cookie"); got != models.SessionCookieName+"=secret" {
			t.Fatalf("expected captured session cookie, got %q", got)
		}
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(strings.NewReader("{}"))}, nil
	})}

	client := &http.Client{Transport: transport}
	loginRequest, _ := http.NewRequest(http.MethodPost, "http://127.0.0.1:8080/api/auth/login", strings.NewReader("{}"))
	loginResponse, err := client.Do(loginRequest)
	if err != nil {
		t.Fatal(err)
	}
	loginResponse.Body.Close()
	if !transport.HasSession() {
		t.Fatal("expected transport to capture the session cookie")
	}

	sessionRequest, _ := http.NewRequest(http.MethodGet, "http://127.0.0.1:8080/api/auth/session", nil)
	sessionResponse, err := client.Do(sessionRequest)
	if err != nil {
		t.Fatal(err)
	}
	sessionResponse.Body.Close()
}

func TestSessionCookieTransportRejectsUntrustedOrigin(t *testing.T) {
	called := false
	transport := &sessionCookieTransport{
		trustedOrigin: "https://api.seedx.example",
		base: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			called = true
			return nil, nil
		}),
	}
	request, _ := http.NewRequest(http.MethodGet, "https://evil.example/api/health", nil)
	if _, err := transport.RoundTrip(request); err == nil {
		t.Fatal("expected an untrusted-origin error")
	}
	if called {
		t.Fatal("untrusted request reached the underlying transport")
	}
}

func TestTrustedAPIOriginRequiresBareHTTPOrigin(t *testing.T) {
	if got, err := trustedAPIOrigin("HTTPS://API.SeedX.Example/"); err != nil || got != "https://api.seedx.example" {
		t.Fatalf("trustedAPIOrigin returned %q, %v", got, err)
	}
	for _, input := range []string{"https://api.seedx.example/path", "javascript:alert(1)", "https://user@api.seedx.example"} {
		if _, err := trustedAPIOrigin(input); err == nil {
			t.Fatalf("expected %q to be rejected", input)
		}
	}
}
