package controllers

import (
	"strconv"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type AdminOpsController struct {
	BaseController
	memberService  *services.MemberService
	supportService *services.SupportService
	projectService *services.ProjectService
	testnetService *services.TestnetService
}

func (c *AdminOpsController) Prepare() {
	c.memberService = services.NewMemberService()
	c.supportService = services.NewSupportService()
	c.projectService = services.NewProjectService()
	c.testnetService = services.NewTestnetService()
}

func (c *AdminOpsController) Dashboard() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	overview, err := c.testnetService.Overview()
	if err != nil {
		c.JSONError(83001, err.Error())
		return
	}
	metrics, _ := c.supportService.Metrics()
	c.JSONOK(map[string]interface{}{
		"overview":       overview,
		"supportMetrics": metrics,
	})
}

func (c *AdminOpsController) Projects() {
	if _, ok := c.RequireAdminPermission("project.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.projectService.ListProjectsPage(c.GetString("keyword"), c.GetString("status"), limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(83002, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) ProjectFull() {
	if _, ok := c.RequireAdminPermission("project.read"); !ok {
		return
	}
	projectAddress := c.Ctx.Input.Param(":address")
	resp, err := c.testnetService.AdminProjectFull(projectAddress)
	if err != nil {
		c.JSONError(83003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) ProjectReconcile() {
	if _, ok := c.RequireAdminPermission("project.read"); !ok {
		return
	}
	resp, err := c.testnetService.ProjectReconcile(c.Ctx.Input.Param(":address"))
	if err != nil {
		c.JSONError(83024, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) ProjectKlineHealth() {
	if _, ok := c.RequireAdminPermission("project.read"); !ok {
		return
	}
	resp, err := services.NewKlineService().GetKlineHealth(c.Ctx.Input.Param(":address"))
	if err != nil {
		c.JSONError(83025, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) TreasuryIncomeRecords() {
	if _, ok := c.RequireAdminPermission("treasury.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	resp, err := c.testnetService.TreasuryIncomeRecords(c.GetString("projectAddress"), c.GetString("source"), limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(83026, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) Members() {
	if _, ok := c.RequireAdminPermission("member.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.memberService.AdminList(c.GetString("keyword"), c.GetString("status"), limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(83004, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) MemberFull() {
	if _, ok := c.RequireAdminPermission("member.read"); !ok {
		return
	}
	resp, err := c.memberService.AdminFull(c.Ctx.Input.Param(":address"))
	if err != nil {
		c.JSONError(83005, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) SupportConversations() {
	if _, ok := c.RequireAdminPermission("support.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.supportService.AdminList(models.SupportConversationQuery{
		Status:        c.GetString("status"),
		Category:      c.GetString("category"),
		Priority:      c.GetString("priority"),
		AssignedAdmin: c.GetString("assignedAdmin"),
		UserAddress:   c.GetString("userAddress"),
		Keyword:       c.GetString("keyword"),
		Limit:         limit,
		Offset:        parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONError(83006, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) SupportConversationDetail() {
	if _, ok := c.RequireAdminPermission("support.read"); !ok {
		return
	}
	id, err := parseUintParam(c.Ctx.Input.Param(":id"))
	if err != nil {
		c.JSONError(83007, "invalid conversation id")
		return
	}
	resp, err := c.supportService.AdminGet(id)
	if err != nil {
		c.JSONError(83008, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) SupportAssign() {
	admin, ok := c.RequireAdminPermission("support.write")
	if !ok {
		return
	}
	id, err := parseUintParam(c.Ctx.Input.Param(":id"))
	if err != nil {
		c.JSONError(83009, "invalid conversation id")
		return
	}
	var req models.AssignSupportConversationRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(83010, "invalid request body")
		return
	}
	if err := c.supportService.AdminAssign(admin, id, req); err != nil {
		c.JSONError(83011, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": "assigned"})
}

func (c *AdminOpsController) SupportReply() {
	admin, ok := c.RequireAdminPermission("support.write")
	if !ok {
		return
	}
	id, err := parseUintParam(c.Ctx.Input.Param(":id"))
	if err != nil {
		c.JSONError(83012, "invalid conversation id")
		return
	}
	var req models.SendSupportMessageRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(83013, "invalid request body")
		return
	}
	resp, err := c.supportService.AdminSend(admin, id, req)
	if err != nil {
		c.JSONError(83014, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) SupportStatus() {
	admin, ok := c.RequireAdminPermission("support.write")
	if !ok {
		return
	}
	id, err := parseUintParam(c.Ctx.Input.Param(":id"))
	if err != nil {
		c.JSONError(83015, "invalid conversation id")
		return
	}
	var req models.UpdateSupportStatusRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(83016, "invalid request body")
		return
	}
	if err := c.supportService.AdminUpdateStatus(admin, id, req); err != nil {
		c.JSONError(83017, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": req.Status})
}

func (c *AdminOpsController) SupportMetrics() {
	if _, ok := c.RequireAdminPermission("support.read"); !ok {
		return
	}
	resp, err := c.supportService.Metrics()
	if err != nil {
		c.JSONError(83018, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) CannedReplies() {
	if _, ok := c.RequireAdminPermission("support.read"); !ok {
		return
	}
	includeInactive := c.GetString("includeInactive") == "true"
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.supportService.ListCannedReplies(c.GetString("category"), includeInactive, limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(83019, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) UpsertCannedReply() {
	admin, ok := c.RequireAdminPermission("support.write")
	if !ok {
		return
	}
	var req models.UpsertSupportCannedReplyRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(83020, "invalid request body")
		return
	}
	resp, err := c.supportService.UpsertCannedReply(req, admin)
	if err != nil {
		c.JSONError(83021, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminOpsController) DeleteCannedReply() {
	admin, ok := c.RequireAdminPermission("support.write")
	if !ok {
		return
	}
	id, err := strconv.ParseUint(c.Ctx.Input.Param(":id"), 10, 64)
	if err != nil {
		c.JSONError(83022, "invalid canned reply id")
		return
	}
	if err := c.supportService.DeleteCannedReply(id, admin); err != nil {
		c.JSONError(83023, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": "disabled"})
}
