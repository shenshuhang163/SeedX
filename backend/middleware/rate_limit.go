package middleware

import (
	"net/http"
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
		ip := ctx.Request.RemoteAddr
		// 尝试从 X-Forwarded-For 获取真实 IP
		if forwarded := ctx.Request.Header.Get("X-Forwarded-For"); forwarded != "" {
			ip = forwarded
		}
		if !limiter.IsAllowed(ip) {
			ctx.Output.SetStatus(http.StatusTooManyRequests)
			ctx.Output.JSON(`{"code":429,"message":"Too many requests. Please try again later."}`, false, false)
			return
		}
	}
}

// GlobalRateLimiter 全局速率限制器实例
var GlobalRateLimiter = NewRateLimiter(100, time.Minute) // 每分钟100请求
