package controllers

import (
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type AnalyticsController struct {
	BaseController
	service *services.AnalyticsService
}

func (c *AnalyticsController) Prepare() {
	c.service = services.NewAnalyticsService()
}

func (c *AnalyticsController) Platform() {
	resp, err := c.service.PlatformAnalytics(c.GetString("window"))
	if err != nil {
		c.JSONError(85001, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AnalyticsController) AdminPlatform() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	c.Platform()
}

func (c *AnalyticsController) AdminProjects() {
	if _, ok := c.RequireAdminPermission("project.read"); !ok {
		return
	}
	resp, err := c.service.QueryProjects(c.queryFromRequest())
	if err != nil {
		c.JSONError(85002, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AnalyticsController) AdminUsers() {
	if _, ok := c.RequireAdminPermission("member.read"); !ok {
		return
	}
	resp, err := c.service.QueryUsers(c.queryFromRequest())
	if err != nil {
		c.JSONError(85003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AnalyticsController) AdminTransactions() {
	if _, ok := c.RequireAdminPermission("audit.read"); !ok {
		return
	}
	resp, err := c.service.QueryTransactions(c.queryFromRequest())
	if err != nil {
		c.JSONError(85004, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AnalyticsController) UserAnalytics() {
	address, ok := c.RequireSessionAddress(c.Ctx.Input.Param(":address"))
	if !ok {
		return
	}
	query := c.queryFromRequest()
	query.UserAddress = address
	txs, err := c.service.QueryTransactions(query)
	if err != nil {
		c.JSONError(85005, err.Error())
		return
	}
	business, _ := services.NewMemberService().BusinessSummary(address, true)
	c.JSONOK(map[string]interface{}{
		"address":      address,
		"business":     business,
		"transactions": txs,
	})
}

func (c *AnalyticsController) UpsertTargetMetadata() {
	admin, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	var req models.AdminTargetMetadataRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(85006, "invalid request body")
		return
	}
	resp, err := c.service.UpsertTargetMetadata(c.Ctx.Input.Param(":targetType"), c.Ctx.Input.Param(":targetId"), admin, req)
	if err != nil {
		c.JSONError(85007, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AnalyticsController) queryFromRequest() models.AnalyticsListQuery {
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	return models.AnalyticsListQuery{
		Keyword:        c.GetString("keyword"),
		Status:         c.GetString("status"),
		ProjectAddress: c.GetString("projectAddress"),
		UserAddress:    c.GetString("userAddress"),
		ActionType:     c.GetString("actionType"),
		Source:         c.GetString("source"),
		DateFrom:       c.GetString("dateFrom"),
		DateTo:         c.GetString("dateTo"),
		SortBy:         c.GetString("sortBy", c.GetString("sort")),
		SortOrder:      c.GetString("sortOrder", c.GetString("direction")),
		Limit:          limit,
		Offset:         parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	}
}
