package controllers

import (
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type MarketController struct {
	BaseController
	service *services.MarketService
}

func (c *MarketController) Prepare() {
	c.service = services.NewMarketService()
}

func (c *MarketController) ProjectFeeLedger() {
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	incomeTypeValues := c.Ctx.Request.URL.Query()["incomeType"]
	if len(incomeTypeValues) == 0 && c.GetString("incomeType") != "" {
		incomeTypeValues = []string{c.GetString("incomeType")}
	}
	incomeTypes, err := models.ParseLedgerTypes(incomeTypeValues, "incomeType")
	if err != nil {
		c.JSONError(84002, err.Error())
		return
	}
	startTime, endTime, err := parseRFC3339TimeRange(c.GetString("from"), c.GetString("to"))
	if err != nil {
		c.JSONError(84002, err.Error())
		return
	}
	items, err := c.service.FeeIncomeLedger(models.FeeIncomeLedgerQuery{
		ProjectAddress:   c.Ctx.Input.Param(":address"),
		RecipientAddress: c.GetString("recipientAddress"),
		IncomeTypes:      incomeTypes,
		StartTime:        startTime,
		EndTime:          endTime,
		SortOrder:        normalizeTimeSortOrder(c.GetString("sortOrder")),
		Limit:            limit,
		Offset:           parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONError(84002, err.Error())
		return
	}
	c.JSONOK(items)
}

func (c *MarketController) UserOperationLedger() {
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	actionValues := c.Ctx.Request.URL.Query()["action"]
	if len(actionValues) == 0 && c.GetString("action") != "" {
		actionValues = []string{c.GetString("action")}
	}
	actions, err := models.ParseLedgerTypes(actionValues, "action")
	if err != nil {
		c.JSONError(84003, err.Error())
		return
	}
	startTime, endTime, err := parseRFC3339TimeRange(c.GetString("from"), c.GetString("to"))
	if err != nil {
		c.JSONError(84003, err.Error())
		return
	}
	items, err := c.service.OperationLedger(models.OperationLedgerQuery{
		ActorAddress:   c.Ctx.Input.Param(":address"),
		ProjectAddress: c.GetString("projectAddress"),
		Source:         c.GetString("source"),
		Actions:        actions,
		StartTime:      startTime,
		EndTime:        endTime,
		SortOrder:      normalizeTimeSortOrder(c.GetString("sortOrder")),
		Limit:          limit,
		Offset:         parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONError(84003, err.Error())
		return
	}
	c.JSONOK(items)
}

func (c *MarketController) UserFeeSummary() {
	c.JSONOK(c.service.UserFeeSummary(c.Ctx.Input.Param(":address")))
}

func (c *MarketController) ProjectMarketCatalog() {
	resp, err := c.service.ProjectMarketCatalog(c.marketQueryFromRequest())
	if err != nil {
		c.JSONError(84012, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MarketController) AdminOperationLedger() {
	if _, ok := c.RequireAdminPermission("audit.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	actionValues := c.Ctx.Request.URL.Query()["action"]
	if len(actionValues) == 0 && c.GetString("action") != "" {
		actionValues = []string{c.GetString("action")}
	}
	actions, err := models.ParseLedgerTypes(actionValues, "action")
	if err != nil {
		c.JSONError(84010, err.Error())
		return
	}
	startTime, endTime, err := parseRFC3339TimeRange(c.GetString("from"), c.GetString("to"))
	if err != nil {
		c.JSONError(84010, err.Error())
		return
	}
	items, err := c.service.OperationLedger(models.OperationLedgerQuery{
		ActorAddress:   c.GetString("actorAddress"),
		ProjectAddress: c.GetString("projectAddress"),
		Source:         c.GetString("source"),
		Actions:        actions,
		StartTime:      startTime,
		EndTime:        endTime,
		SortOrder:      normalizeTimeSortOrder(c.GetString("sortOrder")),
		Limit:          limit,
		Offset:         parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONError(84010, err.Error())
		return
	}
	c.JSONOK(items)
}

func (c *MarketController) AdminFeeIncomeLedger() {
	if _, ok := c.RequireAdminPermission("treasury.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	incomeTypeValues := c.Ctx.Request.URL.Query()["incomeType"]
	if len(incomeTypeValues) == 0 && c.GetString("incomeType") != "" {
		incomeTypeValues = []string{c.GetString("incomeType")}
	}
	incomeTypes, err := models.ParseLedgerTypes(incomeTypeValues, "incomeType")
	if err != nil {
		c.JSONError(84011, err.Error())
		return
	}
	startTime, endTime, err := parseRFC3339TimeRange(c.GetString("from"), c.GetString("to"))
	if err != nil {
		c.JSONError(84011, err.Error())
		return
	}
	items, err := c.service.FeeIncomeLedger(models.FeeIncomeLedgerQuery{
		ProjectAddress:   c.GetString("projectAddress"),
		RecipientAddress: c.GetString("recipientAddress"),
		IncomeTypes:      incomeTypes,
		StartTime:        startTime,
		EndTime:          endTime,
		SortOrder:        normalizeTimeSortOrder(c.GetString("sortOrder")),
		Limit:            limit,
		Offset:           parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONError(84011, err.Error())
		return
	}
	c.JSONOK(items)
}

func (c *MarketController) AdminProjectMarketCatalog() {
	if _, ok := c.RequireAdminPermission("project.read"); !ok {
		return
	}
	resp, err := c.service.ProjectMarketCatalog(c.marketQueryFromRequest())
	if err != nil {
		c.JSONError(84013, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MarketController) marketQueryFromRequest() models.ProjectMarketQuery {
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	return models.ProjectMarketQuery{
		Keyword:      c.GetString("keyword"),
		Tab:          c.GetString("tab"),
		Sort:         c.GetString("sort"),
		Direction:    c.GetString("direction"),
		State:        c.GetString("state"),
		ScaleTier:    c.GetString("scaleTier"),
		MinMarketCap: c.GetString("minMarketCap"),
		MaxMarketCap: c.GetString("maxMarketCap"),
		MinVolume24h: c.GetString("minVolume24h"),
		Verified:     c.GetString("verified"),
		Limit:        limit,
		Offset:       parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	}
}
