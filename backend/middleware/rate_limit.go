package middleware

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/beego/beego/v2/server/web/context"
)

// RateLimiter 速率限制器
type RateLimiter struct {
	mu       sync.Mutex
	visitors map[string]*visitor
	rate     int           // 每窗口允许的请求数
	window   time.Duration // 时间窗口
}

type visitor struct {
	count    int
	lastSeen time.Time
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

	v, exists := rl.visitors[ip]
	if !exists {
		rl.visitors[ip] = &visitor{count: 1, lastSeen: time.Now()}
		return true
	}

	if time.Since(v.lastSeen) > rl.window {
		v.count = 1
		v.lastSeen = time.Now()
		return true
	}

	if v.count >= rl.rate {
		return false
	}

	v.count++
	v.lastSeen = time.Now()
	return true
}

// RateLimitMiddleware Beego 速率限制中间件
func RateLimitMiddleware(rate int, window time.Duration) web.FilterFunc {
	limiter := NewRateLimiter(rate, window)
	return func(ctx *context.Context) {
		ip := requestClientIP(ctx.Request)
		if !limiter.IsAllowed(ip) {
			ctx.Output.SetStatus(http.StatusTooManyRequests)
			ctx.Output.JSON(`{"code":429,"message":"Too many requests. Please try again later."}`, false, false)
			return
		}
	}
}

func requestClientIP(request *http.Request) string {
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
