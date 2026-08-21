package controllers

import (
	"strconv"
	"strings"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

// KlineController K线控制器
type KlineController struct {
	BaseController
}

// QueryKlines 查询K线数据
// GET /api/projects/:address/klines?interval=1h&limit=500
func (c *KlineController) QueryKlines() {
	address := c.Ctx.Input.Param(":address")
	if address == "" {
		c.JSONError(400, "project address is required")
		return
	}

	// 解析查询参数
	interval := strings.ToLower(strings.TrimSpace(c.GetString("interval", "1h")))
	if !services.IsValidKlineInterval(interval) {
		c.JSONError(400, "interval must be one of 1m, 5m, 15m, 1h, 4h, 1d, 1w, 1mo")
		return
	}
	limitStr := c.GetString("limit", "500")
	limit, _ := strconv.Atoi(limitStr)
	if limit <= 0 || limit > 1000 {
		limit = 500
	}

	// 解析时间范围 (可选)
	var startTime, endTime *int64
	startStr := firstNonEmpty(c.GetString("from"), c.GetString("startTime"))
	if startStr != "" {
		start, err := strconv.ParseInt(startStr, 10, 64)
		if err != nil {
			c.JSONError(400, "from/startTime must be a unix millisecond timestamp")
			return
		}
		startTime = &start
	}
	endStr := firstNonEmpty(c.GetString("to"), c.GetString("endTime"))
	if endStr != "" {
		end, err := strconv.ParseInt(endStr, 10, 64)
		if err != nil {
			c.JSONError(400, "to/endTime must be a unix millisecond timestamp")
			return
		}
		endTime = &end
	}
	if startTime != nil && endTime != nil && *startTime > *endTime {
		c.JSONError(400, "from/startTime must not be after to/endTime")
		return
	}

	fillPolicy := strings.ToLower(strings.TrimSpace(c.GetString("fill", "carry")))
	if fillPolicy != "carry" && fillPolicy != "none" {
		c.JSONError(400, "fill must be carry or none")
		return
	}
	priceBasis := strings.ToLower(strings.TrimSpace(c.GetString("priceBasis", "curve_spot")))
	if priceBasis != "curve_spot" {
		c.JSONError(400, "priceBasis currently supports curve_spot only")
		return
	}

	req := models.KlineQueryRequest{
		ProjectAddress: address,
		Interval:       interval,
		Limit:          limit,
		StartTime:      startTime,
		EndTime:        endTime,
		FillPolicy:     fillPolicy,
		PriceBasis:     priceBasis,
	}

	service := services.NewKlineService()
	response, err := service.QueryKlines(req)
	if err != nil {
		c.JSONError(500, err.Error())
		return
	}

	c.JSONOK(response)
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value = strings.TrimSpace(value); value != "" {
			return value
		}
	}
	return ""
}

// GetKlineStats 获取K线统计信息
// GET /api/projects/:address/kline-stats
func (c *KlineController) GetKlineStats() {
	address := c.Ctx.Input.Param(":address")
	if address == "" {
		c.JSONError(400, "project address is required")
		return
	}

	service := services.NewKlineService()
	stats, err := service.GetKlineStats(address)
	if err != nil {
		c.JSONError(500, err.Error())
		return
	}

	c.JSONOK(stats)
}
