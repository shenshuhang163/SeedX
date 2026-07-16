package controllers

import (
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"

	"seedx-launchpad/backend/models"
)

const trustedClientHeader = "X-SeedX-Client"

func newSessionCookie(token string, expiresAt time.Time) *http.Cookie {
	maxAge := int(time.Until(expiresAt).Seconds())
	if maxAge < 1 {
		maxAge = 1
	}
	return &http.Cookie{
		Name:     models.SessionCookieName,
		Value:    token,
		Path:     "/",
		Expires:  expiresAt.UTC(),
		MaxAge:   maxAge,
		Secure:   true,
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
	}
}

func expiredSessionCookie() *http.Cookie {
	return &http.Cookie{
		Name:     models.SessionCookieName,
		Value:    "",
		Path:     "/",
		Expires:  time.Unix(1, 0).UTC(),
		MaxAge:   -1,
		Secure:   true,
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
	}
}

func (c *BaseController) setSessionCookie(token, rawExpiresAt string) error {
	expiresAt, err := time.Parse(time.RFC3339, strings.TrimSpace(rawExpiresAt))
	if err != nil || strings.TrimSpace(token) == "" {
		return errors.New("invalid session cookie payload")
	}
	http.SetCookie(c.Ctx.ResponseWriter, newSessionCookie(token, expiresAt))
	return nil
}

func (c *BaseController) clearSessionCookie() {
	if c.Ctx == nil || c.Ctx.ResponseWriter == nil {
		return
	}
	http.SetCookie(c.Ctx.ResponseWriter, expiredSessionCookie())
}

func (c *BaseController) sessionCredential() (credential string, fromCookie bool) {
	if c.Ctx != nil && c.Ctx.Request != nil {
		if cookie, err := c.Ctx.Request.Cookie(models.SessionCookieName); err == nil {
			if value := strings.TrimSpace(cookie.Value); value != "" {
				return value, true
			}
		}
	}
	if c.Ctx == nil || c.Ctx.Input == nil {
		return "", false
	}
	return strings.TrimSpace(c.Ctx.Input.Header("Authorization")), false
}

func (c *BaseController) requireTrustedAuthRequest() bool {
	request := c.Ctx.Request
	if request == nil {
		c.JSONErrorStatus(http.StatusForbidden, 90005, "trusted request origin required")
		return false
	}
	origin := strings.TrimSpace(request.Header.Get("Origin"))
	if origin == "" && strings.TrimSpace(request.Header.Get("Sec-Fetch-Site")) == "" {
		// Non-browser clients do not send browser fetch metadata.
		return true
	}
	if !trustedClientHeaderValid(request) || !requestOriginAllowed(request) {
		c.JSONErrorStatus(http.StatusForbidden, 90005, "trusted request origin required")
		return false
	}
	return true
}

func cookieSessionRequestAllowed(request *http.Request) bool {
	if request == nil || requestMethodIsSafe(request.Method) {
		return true
	}
	return trustedClientHeaderValid(request) && requestOriginAllowed(request)
}

func trustedClientHeaderValid(request *http.Request) bool {
	if request == nil {
		return false
	}
	value := strings.ToLower(strings.TrimSpace(request.Header.Get(trustedClientHeader)))
	return value == "web" || value == "verify"
}

func requestMethodIsSafe(method string) bool {
	switch strings.ToUpper(strings.TrimSpace(method)) {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	default:
		return false
	}
}

func requestOriginAllowed(request *http.Request) bool {
	if request == nil {
		return false
	}
	origin := strings.TrimSpace(request.Header.Get("Origin"))
	parsed, err := url.Parse(origin)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" || parsed.User != nil {
		return false
	}
	if strings.EqualFold(parsed.Host, request.Host) {
		return true
	}
	normalized := strings.ToLower(parsed.Scheme + "://" + parsed.Host)
	for _, configured := range strings.Split(web.AppConfig.DefaultString("cors_allowed_origins", ""), ",") {
		configured = strings.TrimRight(strings.ToLower(strings.TrimSpace(configured)), "/")
		if configured != "" && configured != "*" && configured == normalized {
			return true
		}
	}
	return false
}
