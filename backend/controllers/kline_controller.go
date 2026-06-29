package controllers

import (
	"strconv"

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
	interval := c.GetString("interval", "1h")
	limitStr := c.GetString("limit", "500")
	limit, _ := strconv.Atoi(limitStr)
	if limit <= 0 || limit > 1000 {
		limit = 500
	}

	// 解析时间范围 (可选)
	var startTime, endTime *int64
	if startStr := c.GetString("startTime"); startStr != "" {
		if start, err := strconv.ParseInt(startStr, 10, 64); err == nil {
			startTime = &start
		}
	}
	if endStr := c.GetString("endTime"); endStr != "" {
		if end, err := strconv.ParseInt(endStr, 10, 64); err == nil {
			endTime = &end
		}
	}

	req := models.KlineQueryRequest{
		ProjectAddress: address,
		Interval:       interval,
		Limit:          limit,
		StartTime:      startTime,
		EndTime:        endTime,
	}

	service := services.NewKlineService()
	response, err := service.QueryKlines(req)
	if err != nil {
		c.JSONError(500, err.Error())
		return
	}

	c.JSONOK(response)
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
