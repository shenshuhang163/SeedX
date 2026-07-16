package middleware

import (
	"net/http"
	"strings"

	"github.com/beego/beego/v2/server/web"
	"github.com/beego/beego/v2/server/web/context"
)

func SecurityHeadersMiddleware() web.FilterFunc {
	return func(ctx *context.Context) {
		if ctx == nil || ctx.Output == nil {
			return
		}
		path := ""
		secure := false
		if ctx.Request != nil {
			path = ctx.Request.URL.Path
			secure = requestIsHTTPS(ctx.Request)
		}
		for name, value := range securityHeaders(path, secure) {
			ctx.Output.Header(name, value)
		}
	}
}

func securityHeaders(path string, secure bool) map[string]string {
	headers := map[string]string{
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy":        "no-referrer",
		"X-Frame-Options":        "DENY",
		"Permissions-Policy":     "camera=(), microphone=(), geolocation=(), payment=()",
		"Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; " +
			"form-action 'none'",
	}
	if path == "/api/docs" {
		headers["Content-Security-Policy"] = "default-src 'none'; style-src 'self' 'unsafe-inline' https://unpkg.com; " +
			"script-src 'self' 'unsafe-inline' https://unpkg.com; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'"
	}
	if secure {
		headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
	}
	return headers
}

func requestIsHTTPS(request *http.Request) bool {
	if request == nil {
		return false
	}
	if request.TLS != nil {
		return true
	}
	forwarded := strings.TrimSpace(strings.Split(request.Header.Get("X-Forwarded-Proto"), ",")[0])
	return strings.EqualFold(forwarded, "https")
}
