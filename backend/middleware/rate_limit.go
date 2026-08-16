package middleware

import (
	"crypto/sha256"
	"encoding/hex"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/beego/beego/v2/server/web/context"

	"seedx-launchpad/backend/models"
)

// RateLimiter 速率限制器
type RateLimiter struct {
	mu       sync.Mutex
	visitors map[string]*visitor
	rate     int           // 每窗口允许的请求数
	window   time.Duration // 时间窗口
}

type visitor struct {
	count       int
	windowStart time.Time
	lastSeen    time.Time
}

// NewRateLimiter 创建速率限制器
// rate: 每窗口允许的请求数
// window: 时间窗口
func NewRateLimiter(rate int, window time.Duration) *RateLimiter {
	rl := &RateLimiter{
		visitors: make(map[string]*visitor),
		rate:     rate,
		window:   window,
	}
	// 定期清理过期访客
	go rl.cleanup()
	return rl
}

func (rl *RateLimiter) cleanup() {
	for {
		time.Sleep(rl.window * 2)
		rl.mu.Lock()
		for ip, v := range rl.visitors {
			if time.Since(v.lastSeen) > rl.window*2 {
				delete(rl.visitors, ip)
			}
		}
		rl.mu.Unlock()
	}
}

// IsAllowed 检查请求是否允许
func (rl *RateLimiter) IsAllowed(ip string) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	v, exists := rl.visitors[ip]
	if !exists {
		rl.visitors[ip] = &visitor{count: 1, windowStart: now, lastSeen: now}
		return true
	}

	v.lastSeen = now
	if !now.Before(v.windowStart.Add(rl.window)) {
		v.count = 1
		v.windowStart = now
		return true
	}

	if v.count >= rl.rate {
		return false
	}

	v.count++
	return true
}

// RateLimitMiddleware Beego 速率限制中间件
func RateLimitMiddleware(rate int, window time.Duration) web.FilterFunc {
	limiter := NewRateLimiter(rate, window)
	return func(ctx *context.Context) {
		ip := RequestClientIP(ctx.Request)
		if !limiter.IsAllowed(ip) {
			writeRateLimitError(ctx, "global", window)
			return
		}
	}
}

type apiRateLimitPolicy struct {
	name string
	rate int
}

func APIRequestRateLimitMiddleware(generalRate int, window time.Duration) web.FilterFunc {
	if generalRate <= 0 {
		generalRate = 300
	}
	ipLimiters := map[string]*RateLimiter{}
	identityLimiters := map[string]*RateLimiter{}
	for _, policy := range []apiRateLimitPolicy{
		{name: "general", rate: generalRate},
		{name: "auth_nonce", rate: boundedRate(generalRate, 30)},
		{name: "auth_login", rate: boundedRate(generalRate, 10)},
		{name: "auth_session", rate: boundedRate(generalRate, 60)},
		{name: "upload", rate: boundedRate(generalRate, 10)},
		{name: "quote", rate: boundedRate(generalRate, 120)},
		{name: "tx_params", rate: boundedRate(generalRate, 60)},
		{name: "admin", rate: boundedRate(generalRate, 120)},
		{name: "write", rate: boundedRate(generalRate, 120)},
	} {
		ipLimiters[policy.name] = NewRateLimiter(policy.rate, window)
		identityLimiters[policy.name] = NewRateLimiter(policy.rate, window)
	}

	return func(ctx *context.Context) {
		policy := classifyAPIRequest(ctx.Request, generalRate)
		ipLimiter := ipLimiters[policy.name]
		identityLimiter := identityLimiters[policy.name]
		if ipLimiter == nil || identityLimiter == nil {
			ipLimiter = ipLimiters["general"]
			identityLimiter = identityLimiters["general"]
		}
		ipKey := "ip:" + RequestClientIP(ctx.Request)
		if !ipLimiter.IsAllowed(ipKey) {
			writeRateLimitError(ctx, policy.name+":ip", window)
			return
		}
		if !identityLimiter.IsAllowed(requestRateLimitKey(ctx.Request)) {
			writeRateLimitError(ctx, policy.name, window)
		}
	}
}

func classifyAPIRequest(request *http.Request, generalRate int) apiRateLimitPolicy {
	if request == nil || request.URL == nil {
		return apiRateLimitPolicy{name: "general", rate: generalRate}
	}
	path := request.URL.Path
	switch {
	case path == "/api/auth/nonce":
		return apiRateLimitPolicy{name: "auth_nonce", rate: boundedRate(generalRate, 30)}
	case path == "/api/auth/login":
		return apiRateLimitPolicy{name: "auth_login", rate: boundedRate(generalRate, 10)}
	case strings.HasPrefix(path, "/api/auth/"):
		return apiRateLimitPolicy{name: "auth_session", rate: boundedRate(generalRate, 60)}
	case strings.HasPrefix(path, "/api/upload/"):
		return apiRateLimitPolicy{name: "upload", rate: boundedRate(generalRate, 10)}
	case strings.HasPrefix(path, "/api/quotes/"):
		return apiRateLimitPolicy{name: "quote", rate: boundedRate(generalRate, 120)}
	case strings.HasSuffix(path, "-tx-params") || strings.HasSuffix(path, "/action-tx-params"):
		return apiRateLimitPolicy{name: "tx_params", rate: boundedRate(generalRate, 60)}
	case strings.HasPrefix(path, "/api/admin/"):
		return apiRateLimitPolicy{name: "admin", rate: boundedRate(generalRate, 120)}
	case request.Method != http.MethodGet && request.Method != http.MethodHead && request.Method != http.MethodOptions:
		return apiRateLimitPolicy{name: "write", rate: boundedRate(generalRate, 120)}
	default:
		return apiRateLimitPolicy{name: "general", rate: generalRate}
	}
}

func boundedRate(generalRate, maximum int) int {
	if generalRate <= 0 || generalRate > maximum {
		return maximum
	}
	return generalRate
}

func requestRateLimitKey(request *http.Request) string {
	key := "ip:" + RequestClientIP(request)
	if request == nil {
		return key
	}
	token := strings.TrimSpace(request.Header.Get("Authorization"))
	if token == "" {
		if cookie, err := request.Cookie(models.SessionCookieName); err == nil {
			token = strings.TrimSpace(cookie.Value)
		}
		if token == "" {
			return key
		}
	}
	sum := sha256.Sum256([]byte(token))
	return key + ":session:" + hex.EncodeToString(sum[:8])
}

func writeRateLimitError(ctx *context.Context, policy string, window time.Duration) {
	if ctx == nil || ctx.Output == nil {
		return
	}
	retryAfter := int(window.Seconds())
	if retryAfter < 1 {
		retryAfter = 1
	}
	ctx.Output.Header("Retry-After", strconv.Itoa(retryAfter))
	ctx.Output.Header("X-RateLimit-Policy", policy)
	ctx.Output.SetStatus(http.StatusTooManyRequests)
	_ = ctx.Output.JSON(map[string]interface{}{
		"code": 429, "message": "Too many requests. Please try again later.", "data": nil,
	}, false, false)
}

func RequestClientIP(request *http.Request) string {
	if request == nil {
		return "unknown"
	}
	direct := strings.TrimSpace(request.RemoteAddr)
	host, _, err := net.SplitHostPort(direct)
	if err == nil {
		direct = host
	}
	directIP := net.ParseIP(strings.Trim(direct, "[]"))
	if directIP == nil {
		return direct
	}
	if isTrustedProxy(directIP) {
		forwarded := strings.Split(request.Header.Get("X-Forwarded-For"), ",")
		if len(forwarded) > 0 {
			candidate := net.ParseIP(strings.TrimSpace(forwarded[0]))
			if candidate != nil {
				return candidate.String()
			}
		}
	}
	return directIP.String()
}

func isTrustedProxy(ip net.IP) bool {
	raw := strings.TrimSpace(web.AppConfig.DefaultString("trusted_proxy_cidrs", "127.0.0.0/8,::1/128"))
	for _, item := range strings.Split(raw, ",") {
		_, network, err := net.ParseCIDR(strings.TrimSpace(item))
		if err == nil && network.Contains(ip) {
			return true
		}
	}
	return false
}

// GlobalRateLimiter 全局速率限制器实例
var GlobalRateLimiter = NewRateLimiter(100, time.Minute) // 每分钟100请求
