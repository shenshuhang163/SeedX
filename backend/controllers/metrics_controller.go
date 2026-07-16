package controllers

import (
	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/services"
)

// MetricsController metrics controller
type MetricsController struct {
	BaseController
}

// GetMetrics returns application metrics
// GET /api/metrics
func (c *MetricsController) GetMetrics() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	metrics := services.GlobalMetrics.GetMetrics()
	metrics["bsc_rpc"] = chain.GetRPCObserverSnapshot()
	c.JSONOK(metrics)
}

// GetHealth returns detailed health status
// GET /api/health/detailed
func (c *MetricsController) GetHealth() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	metrics := services.GlobalMetrics.GetMetrics()
	metrics["bsc_rpc"] = chain.GetRPCObserverSnapshot()
	cacheSize := services.GlobalCache.Size()

	health := map[string]interface{}{
		"status":     "healthy",
		"uptime":     metrics["uptime_seconds"],
		"cache_size": cacheSize,
		"metrics":    metrics,
	}

	c.JSONOK(health)
}
