package controllers

import (
	"errors"
	"strconv"
	"strings"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type AdminController struct {
	BaseController
	adminService *services.AdminService
}

func (c *AdminController) Prepare() {
	c.adminService = services.NewAdminService()
}

func (c *AdminController) Metadata() {
	address, ok := c.RequireAdminPermission("admin.read")
	if !ok {
		return
	}
	resp, err := c.adminService.GetMetadata(address)
	if err != nil {
		c.JSONError(60029, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) ListConfigs() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	resp, err := c.adminService.ListPlatformConfigs()
	if err != nil {
		c.JSONError(60001, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) ChainPlatformConfig() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	resp, err := c.adminService.GetChainPlatformConfig()
	if err != nil {
		c.JSONError(60024, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) ScaleTierTxParams() {
	address, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	var req models.ScaleTierTxParamsRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60025, "invalid request body")
		return
	}
	resp, err := c.adminService.BuildScaleTierTxParams(address, req)
	if err != nil {
		c.JSONError(60026, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) CreationFeeTxParams() {
	address, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	var req models.CreationFeeTxParamsRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60027, "invalid request body")
		return
	}
	resp, err := c.adminService.BuildCreationFeeTxParams(address, req)
	if err != nil {
		c.JSONError(60028, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) TierDistributionPolicyTxParams() {
	address, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	var req models.TierDistributionPolicyTxParamsRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60030, "invalid request body")
		return
	}
	resp, err := c.adminService.BuildTierDistributionPolicyTxParams(address, req)
	if err != nil {
		c.JSONError(60031, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) TierEconomicPolicyTxParams() {
	address, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	var req models.TierEconomicPolicyTxParamsRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60032, "invalid request body")
		return
	}
	resp, err := c.adminService.BuildTierEconomicPolicyTxParams(address, req)
	if err != nil {
		c.JSONError(60033, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) UpsertConfig() {
	address, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	var req models.UpsertPlatformConfigRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60002, "invalid request body")
		return
	}
	resp, err := c.adminService.UpsertPlatformConfig(req, address)
	if err != nil {
		c.JSONError(60003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) PublishPlatformAnnouncement() {
	address, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	var req models.PublishPlatformAnnouncementRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60004, "invalid request body")
		return
	}
	resp, err := c.adminService.PublishPlatformAnnouncement(req, address)
	if err != nil {
		c.JSONError(60005, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) PlatformAnnouncementAuthorization() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	var req models.PublishPlatformAnnouncementRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60004, "invalid request body")
		return
	}
	resp, err := c.adminService.BuildPlatformAnnouncementAuthorization(req)
	if err != nil {
		c.JSONError(60005, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) Multisig() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.adminService.GetMultisigOverview(limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(60007, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) MultisigTxParams() {
	address, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	var req models.MultisigTxParamsRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60020, "invalid request body")
		return
	}
	resp, err := c.adminService.BuildMultisigTxParams(address, req)
	if err != nil {
		c.JSONError(60021, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) PlatformRevenueClaimables() {
	if _, ok := c.RequireAdminPermission("treasury.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.adminService.GetPlatformRevenueClaimables(limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(60022, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) LPRevenueCollections() {
	if _, ok := c.RequireAdminPermission("treasury.read"); !ok {
		return
	}
	limit := parseListLimitMax(c.GetString("limit"), c.GetString("pageSize"), 20, 50)
	resp, err := c.adminService.GetLPRevenueCollections(c.GetString("keyword"), limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(60023, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) PlatformRevenueHistory() {
	if _, ok := c.RequireAdminPermission("treasury.read"); !ok {
		return
	}
	recordTypeValues := c.Ctx.Request.URL.Query()["recordType"]
	if len(recordTypeValues) == 0 {
		recordTypeValues = []string{c.GetString("recordType")}
	}
	recordTypes, err := parsePlatformRevenueRecordTypes(recordTypeValues)
	if err != nil {
		c.JSONError(60024, err.Error())
		return
	}
	revenueTypeValues := c.Ctx.Request.URL.Query()["revenueType"]
	if len(revenueTypeValues) == 0 {
		revenueTypeValues = []string{c.GetString("revenueType")}
	}
	revenueTypes, err := parsePlatformRevenueTypes(revenueTypeValues)
	if err != nil {
		c.JSONError(60024, err.Error())
		return
	}
	var success *bool
	if raw := strings.TrimSpace(c.GetString("success")); raw != "" && !strings.EqualFold(raw, "all") {
		value, parseErr := strconv.ParseBool(raw)
		if parseErr != nil {
			c.JSONError(60024, "success must be true, false, all, or empty")
			return
		}
		success = &value
	}
	startTime, endTime, err := parseRFC3339TimeRange(c.GetString("from"), c.GetString("to"))
	if err != nil {
		c.JSONError(60024, err.Error())
		return
	}
	limit := parseListLimitMax(c.GetString("limit"), c.GetString("pageSize"), 50, 200)
	resp, err := c.adminService.GetPlatformRevenueHistory(models.PlatformRevenueHistoryQuery{
		RecordTypes: recordTypes, ProjectAddress: c.GetString("projectAddress"), RevenueTypes: revenueTypes,
		Success: success, RecipientAddress: c.GetString("recipientAddress"), TxHash: c.GetString("txHash"),
		StartTime: startTime, EndTime: endTime, SortOrder: normalizeTimeSortOrder(c.GetString("sortOrder")),
		Limit: limit, Offset: parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONError(60024, err.Error())
		return
	}
	c.JSONOK(resp)
}

func parsePlatformRevenueRecordTypes(raw []string) ([]string, error) {
	values, err := models.ParseLedgerTypes(raw, "recordType")
	if err != nil {
		return nil, err
	}
	allowed := map[string]bool{"claim": true, "batch": true, "forward": true}
	for _, value := range values {
		if !allowed[value] {
			return nil, errors.New("recordType must contain only claim, batch, forward, or all")
		}
	}
	return values, nil
}

func parsePlatformRevenueTypes(raw []string) ([]uint8, error) {
	values, err := models.ParseLedgerTypes(raw, "revenueType")
	if err != nil {
		return nil, err
	}
	result := make([]uint8, 0, len(values))
	for _, value := range values {
		switch value {
		case "fees":
			result = append(result, 1)
		case "taxes":
			result = append(result, 2)
		default:
			return nil, errors.New("revenueType must contain only fees, taxes, or all")
		}
	}
	return result, nil
}

func (c *AdminController) Diagnostics() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	resp, err := c.adminService.GetDiagnostics()
	if err != nil {
		c.JSONError(60006, err.Error())
		return
	}
	c.JSONOK(resp)
}

// Graylist 灰名单管理
func (c *AdminController) Graylist() {
	if _, ok := c.RequireAdminPermission("project.read"); !ok {
		return
	}
	level := c.GetString("level", "")
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	resp, err := c.adminService.ListGraylist(level, limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(60010, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) UpsertGraylist() {
	address, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	var req models.GraylistUpsertRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60011, "invalid request body")
		return
	}
	if req.ProjectAddress == "" {
		c.JSONError(60012, "projectAddress required")
		return
	}
	if req.Level != "gray" && req.Level != "black" {
		c.JSONError(60013, "level must be gray or black")
		return
	}
	err := c.adminService.UpsertGraylist(req, address)
	if err != nil {
		c.JSONError(60014, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": "ok"})
}

func (c *AdminController) RemoveGraylist() {
	address, ok := c.RequireAdminPermission("admin.write")
	if !ok {
		return
	}
	projectAddress := c.Ctx.Input.Param(":address")
	if projectAddress == "" {
		c.JSONError(60015, "address required")
		return
	}
	err := c.adminService.RemoveGraylist(projectAddress, address)
	if err != nil {
		c.JSONError(60016, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": "ok"})
}

// ConfigAuditLogs 配置变更审计日志
func (c *AdminController) ConfigAuditLogs() {
	if _, ok := c.RequireAdminPermission("audit.read"); !ok {
		return
	}
	paramKey := c.GetString("paramKey", "")
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	resp, err := c.adminService.ListConfigAuditLogs(paramKey, limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(60017, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) AdminActionAuditLogs() {
	if _, ok := c.RequireAdminPermission("audit.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	resp, err := c.adminService.ListAdminActionAuditLogs(c.GetString("actionType"), c.GetString("actor"), limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(60022, err.Error())
		return
	}
	c.JSONOK(resp)
}

// PublicGraylistRules 公开灰名单判定规则 (AC-10-6)
func (c *AdminController) PublicGraylistRules() {
	resp, err := c.adminService.GetPublicGraylistRules()
	if err != nil {
		c.JSONError(60018, err.Error())
		return
	}
	c.JSONOK(resp)
}

// PublicMultisigMembers 公开多签成员名单 (AC-10-6)
func (c *AdminController) PublicMultisigMembers() {
	resp, err := c.adminService.GetPublicMultisigMembers()
	if err != nil {
		c.JSONError(60019, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) AdminRoles() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	resp, err := c.adminService.ListAdminRoles(limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(60023, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) AdminRoleBindings() {
	if _, ok := c.RequireAdminPermission("admin.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 50)
	resp, err := c.adminService.ListAdminRoleBindings(c.GetString("address"), limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(60024, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) UpsertAdminRoleBinding() {
	operator, ok := c.RequireAdminPermission("admin.rbac.write")
	if !ok {
		return
	}
	var req models.AdminRoleBindingRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(60025, "invalid request body")
		return
	}
	resp, err := c.adminService.UpsertAdminRoleBinding(req, operator)
	if err != nil {
		c.JSONError(60026, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AdminController) DeleteAdminRoleBinding() {
	operator, ok := c.RequireAdminPermission("admin.rbac.write")
	if !ok {
		return
	}
	deleted, err := c.adminService.DeleteAdminRoleBinding(c.Ctx.Input.Param(":address"), c.Ctx.Input.Param(":role"), operator)
	if err != nil {
		c.JSONError(60027, err.Error())
		return
	}
	c.JSONOK(map[string]interface{}{"deleted": deleted})
}
