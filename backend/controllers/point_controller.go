package controllers

import (
	"strconv"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type PointController struct {
	BaseController
	pointService *services.PointService
}

func (c *PointController) Rules() {
	c.JSONOK(c.pointService.Rules())
}

func (c *PointController) Prepare() {
	c.pointService = services.NewPointService()
}

func (c *PointController) UserPoints() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	resp, err := c.pointService.GetUserPoints(address)
	if err != nil {
		c.JSONError(40001, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) BindReferrer() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	var req models.BindReferrerRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(40001, "invalid request body")
		return
	}
	resp, err := c.pointService.BindReferrer(address, req.ReferrerAddress, req.InviteCode)
	if err != nil {
		c.JSONError(40001, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) UserLedger() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	resp, err := c.pointService.ListLedger(address, c.ledgerQuery())
	if err != nil {
		c.JSONError(40002, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) DirectReferrals() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.pointService.ListDirectReferrals(address, limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(40003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) TeamSummary() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	resp, err := c.pointService.TeamSummary(address)
	if err != nil {
		c.JSONError(40004, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) TeamMembers() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	resp, err := c.pointService.TeamMembers(address, c.teamMemberQuery())
	if err != nil {
		c.JSONError(40005, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) TeamContributions() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	query := models.PointLedgerQuery{
		ProjectAddress: c.GetString("projectAddress"), SourceUserAddress: c.GetString("sourceUserAddress"),
		StartTime: c.GetString("startTime"), EndTime: c.GetString("endTime"),
		Limit: limit, Offset: parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	}
	resp, err := c.pointService.TeamContributions(address, query)
	if err != nil {
		c.JSONError(40006, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) LevelHistory() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.pointService.LevelHistory(address, limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(40007, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminOverview() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	resp, err := c.pointService.AdminOverview()
	if err != nil {
		c.JSONError(84001, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminUsers() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.pointService.AdminUsers(c.GetString("keyword"), c.GetString("personalLevel"),
		limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(84002, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminUser() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	resp, err := c.pointService.AdminUser(c.Ctx.Input.Param(":address"))
	if err != nil {
		c.JSONError(84003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminLedger() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	query := c.ledgerQuery()
	query.Address = c.GetString("address")
	query.SourceUserAddress = c.GetString("sourceUserAddress")
	query.TeamLeaderAddress = c.GetString("teamLeaderAddress")
	resp, err := c.pointService.AdminLedger(query)
	if err != nil {
		c.JSONError(84004, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminTeams() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.pointService.AdminTeams(limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(84005, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminTeamMembers() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	resp, err := c.pointService.AdminTeamMembers(c.Ctx.Input.Param(":address"), c.teamMemberQuery())
	if err != nil {
		c.JSONError(84006, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminLevelHistory() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.pointService.AdminLevelHistory(c.GetString("address"), limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(84007, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminRewardRateHistory() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.pointService.AdminRewardRateHistory(c.GetString("teamLeaderAddress"), limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(84008, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminProjectMultipliers() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.pointService.AdminProjectMultipliers(models.AdminProjectPointMultiplierQuery{
		Keyword: c.GetString("keyword"), ProjectAddress: c.GetString("projectAddress"),
		State: c.GetString("state"), ScaleTier: c.GetString("scaleTier"),
		ConfiguredOnly: c.GetString("configuredOnly") == "true",
		Limit:          limit, Offset: parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONError(84010, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminProjectMultiplier() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	resp, err := c.pointService.AdminProjectMultiplier(c.Ctx.Input.Param(":address"))
	if err != nil {
		c.JSONError(84011, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) UpsertProjectMultiplier() {
	operator, ok := c.RequireAdminPermission("points.write")
	if !ok {
		return
	}
	var req models.UpsertProjectPointMultiplierRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(84012, "invalid request body")
		return
	}
	resp, err := c.pointService.UpsertProjectMultiplier(c.Ctx.Input.Param(":address"), req, operator)
	if err != nil {
		c.JSONError(84013, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) AdminReconciliation() {
	if _, ok := c.RequireAdminPermission("points.read"); !ok {
		return
	}
	resp, err := c.pointService.Reconciliation()
	if err != nil {
		c.JSONError(84009, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *PointController) ledgerQuery() models.PointLedgerQuery {
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	return models.PointLedgerQuery{
		ProjectAddress: c.GetString("projectAddress"), SourceType: c.GetString("sourceType"),
		TxHash: c.GetString("txHash"), StartTime: c.GetString("startTime"), EndTime: c.GetString("endTime"),
		Limit: limit, Offset: parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	}
}

func (c *PointController) teamMemberQuery() models.TeamMemberQuery {
	depth, _ := strconv.Atoi(c.GetString("depth"))
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	return models.TeamMemberQuery{
		Keyword: c.GetString("keyword"), PersonalLevel: c.GetString("personalLevel"),
		MinBasePoints: c.GetString("minBasePoints"), MaxBasePoints: c.GetString("maxBasePoints"), Depth: depth,
		Limit: limit, Offset: parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	}
}
