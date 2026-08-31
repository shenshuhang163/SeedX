package controllers

import (
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type TestnetController struct {
	BaseController
	testnetService *services.TestnetService
}

func (c *TestnetController) Prepare() {
	c.testnetService = services.NewTestnetService()
}

func (c *TestnetController) Overview() {
	resp, err := c.testnetService.Overview()
	if err != nil {
		c.JSONError(70001, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *TestnetController) ProjectRuntime() {
	projectAddress := c.Ctx.Input.Param(":address")
	userAddress := c.GetString("userAddress", c.GetString("address"))
	resp, err := c.testnetService.ProjectRuntime(projectAddress, userAddress)
	if err != nil {
		c.JSONError(70002, err.Error())
		return
	}
	c.ProtectUserPositionPrivateFields(resp.UserPosition, userAddress)
	c.JSONOK(resp)
}

func (c *TestnetController) ProjectPool() {
	projectAddress := c.Ctx.Input.Param(":address")
	resp, err := c.testnetService.ProjectPool(projectAddress)
	if err != nil {
		c.JSONError(70003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *TestnetController) ProjectGovernanceSummary() {
	projectAddress := c.Ctx.Input.Param(":address")
	userAddress := c.GetString("userAddress", c.GetString("address"))
	resp, err := c.testnetService.ProjectGovernanceSummary(projectAddress, userAddress)
	if err != nil {
		c.JSONError(70004, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *TestnetController) SmokeRuns() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 20)
	resp, err := c.testnetService.ListSmokeRuns(limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(70005, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *TestnetController) RegisterSmokeRun() {
	if _, ok := c.RequireAdminPermission("admin.write"); !ok {
		return
	}
	var req models.SmokeRunRegisterRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(70006, "invalid request body")
		return
	}
	if err := c.testnetService.RegisterSmokeRun(req); err != nil {
		c.JSONError(70007, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": "registered"})
}

func (c *TestnetController) IndexerRuns() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.testnetService.ListWorkerRuns(limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(70008, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *TestnetController) RPCHealth() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	resp, err := c.testnetService.LatestRPCHealth()
	if err != nil {
		c.JSONError(70009, err.Error())
		return
	}
	c.JSONOK(resp)
}

func parseLimit(raw string, fallback int) int {
	if raw == "" {
		return fallback
	}
	limit, err := parseIntQueryParam(raw)
	if err != nil || limit <= 0 {
		return fallback
	}
	if limit > 200 {
		return 200
	}
	return limit
}
