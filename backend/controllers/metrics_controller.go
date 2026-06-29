package controllers

import (
	"seedx-launchpad/backend/services"
)

// MetricsController metrics controller
type MetricsController struct {
	BaseController
}

// GetMetrics returns application metrics
// GET /api/metrics
func (c *MetricsController) GetMetrics() {
	metrics := services.GlobalMetrics.GetMetrics()
	c.JSONOK(metrics)
}

// GetHealth returns detailed health status
// GET /api/health/detailed
func (c *MetricsController) GetHealth() {
	metrics := services.GlobalMetrics.GetMetrics()
	cacheSize := services.GlobalCache.Size()

	health := map[string]interface{}{
		"status":     "healthy",
		"uptime":     metrics["uptime_seconds"],
		"cache_size": cacheSize,
		"metrics":    metrics,
	}

	c.JSONOK(health)
}
