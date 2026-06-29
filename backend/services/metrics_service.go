package services

import (
	"sync"
	"time"
)

// MetricsService application metrics
type MetricsService struct {
	mu sync.RWMutex

	// Request metrics
	TotalRequests   int64
	SuccessfulReqs  int64
	FailedReqs      int64
	AvgResponseTime float64
	responseTimes   []float64

	// Business metrics
	TotalProjects     int64
	ActiveProjects    int64
	TotalUsers        int64
	TotalTrades       int64
	TotalVolumeStable float64

	// System metrics
	StartTime       time.Time
	LastRequestTime time.Time
	CacheHits       int64
	CacheMisses     int64
}

// NewMetricsService creates a new metrics service
func NewMetricsService() *MetricsService {
	return &MetricsService{
		StartTime: time.Now(),
	}
}

// RecordRequest records a request metric
func (m *MetricsService) RecordRequest(success bool, responseTime float64) {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.TotalRequests++
	m.LastRequestTime = time.Now()

	if success {
		m.SuccessfulReqs++
	} else {
		m.FailedReqs++
	}

	// Update average response time
	m.responseTimes = append(m.responseTimes, responseTime)
	if len(m.responseTimes) > 1000 {
		m.responseTimes = m.responseTimes[len(m.responseTimes)-1000:]
	}

	var sum float64
	for _, t := range m.responseTimes {
		sum += t
	}
	m.AvgResponseTime = sum / float64(len(m.responseTimes))
}

// RecordTrade records a trade metric
func (m *MetricsService) RecordTrade(stableAmount float64) {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.TotalTrades++
	m.TotalVolumeStable += stableAmount
}

// RecordCacheHit records a cache hit
func (m *MetricsService) RecordCacheHit() {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.CacheHits++
}

// RecordCacheMiss records a cache miss
func (m *MetricsService) RecordCacheMiss() {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.CacheMisses++
}

// GetMetrics returns current metrics
func (m *MetricsService) GetMetrics() map[string]interface{} {
	m.mu.RLock()
	defer m.mu.RUnlock()

	uptime := time.Since(m.StartTime)

	cacheTotal := m.CacheHits + m.CacheMisses
	cacheHitRate := float64(0)
	if cacheTotal > 0 {
		cacheHitRate = float64(m.CacheHits) / float64(cacheTotal) * 100
	}

	return map[string]interface{}{
		"uptime_seconds":      int64(uptime.Seconds()),
		"total_requests":      m.TotalRequests,
		"successful_reqs":     m.SuccessfulReqs,
		"failed_reqs":         m.FailedReqs,
		"avg_response_ms":     m.AvgResponseTime,
		"total_projects":      m.TotalProjects,
		"active_projects":     m.ActiveProjects,
		"total_users":         m.TotalUsers,
		"total_trades":        m.TotalTrades,
		"total_volume_stable": m.TotalVolumeStable,
		"cache_hits":          m.CacheHits,
		"cache_misses":        m.CacheMisses,
		"cache_hit_rate":      cacheHitRate,
		"last_request":        m.LastRequestTime.Format(time.RFC3339),
	}
}

// ResetMetrics resets all metrics
func (m *MetricsService) ResetMetrics() {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.TotalRequests = 0
	m.SuccessfulReqs = 0
	m.FailedReqs = 0
	m.AvgResponseTime = 0
	m.responseTimes = nil
	m.TotalProjects = 0
	m.ActiveProjects = 0
	m.TotalUsers = 0
	m.TotalTrades = 0
	m.TotalVolumeStable = 0
	m.CacheHits = 0
	m.CacheMisses = 0
	m.StartTime = time.Now()
}

// Global metrics instance
var GlobalMetrics = NewMetricsService()
