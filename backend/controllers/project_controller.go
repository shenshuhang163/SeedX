package controllers

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type ProjectController struct {
	BaseController
	projectService *services.ProjectService
}

func (c *ProjectController) Prepare() {
	c.projectService = services.NewProjectService()
}

func (c *ProjectController) Preview() {
	var req models.ProjectPreviewRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(20001, projectCreateRequestDecodeMessage(err))
		return
	}
	resp, err := c.projectService.Preview(req)
	if err != nil {
		c.JSONError(20002, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) CreateTxParams() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	var req models.CreateTxParamsRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(20003, projectCreateRequestDecodeMessage(err))
		return
	}
	resp, err := c.projectService.BuildCreateTxParamsForUser(address, req)
	if err != nil {
		c.JSONError(20004, err.Error())
		return
	}
	c.JSONOK(resp)
}

var unknownJSONFieldPattern = regexp.MustCompile(`^json: unknown field "([^"]+)"$`)

func projectCreateRequestDecodeMessage(err error) string {
	if err == nil {
		return "invalid request body"
	}
	matches := unknownJSONFieldPattern.FindStringSubmatch(err.Error())
	if len(matches) != 2 {
		return "invalid request body"
	}
	field := matches[1]
	switch field {
	default:
		return fmt.Sprintf("unsupported request field: %s", field)
	}
}

func (c *ProjectController) ActionTxParams() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	projectAddress := c.Ctx.Input.Param(":address")
	var req models.ProjectActionTxParamsRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(20012, "invalid request body")
		return
	}
	resp, err := c.projectService.BuildProjectActionTxParamsForUser(projectAddress, address, req)
	if err != nil {
		if data, ok := services.PledgeConstraintErrorData(err); ok {
			c.JSONErrorData(20013, err.Error(), data)
			return
		}
		c.JSONError(20013, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) List() {
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 100)
	offset := parsePageOffset(c.GetString("page"), c.GetString("offset"), limit)
	resp, err := c.projectService.ListProjectsPage(c.GetString("keyword"), c.GetString("status"), limit, offset)
	if err != nil {
		c.JSONError(20005, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) Detail() {
	projectAddress := c.Ctx.Input.Param(":address")
	if !common.IsHexAddress(projectAddress) {
		c.JSONErrorStatus(404, 20006, "project not found")
		return
	}
	resp, err := c.projectService.GetProject(projectAddress)
	if err != nil {
		c.JSONError(20006, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) Metrics() {
	projectAddress := c.Ctx.Input.Param(":address")
	resp, err := c.projectService.GetProjectMetrics(projectAddress)
	if err != nil {
		c.JSONError(20007, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) Curve() {
	resp, err := services.NewQuoteService().ProjectCurve(c.Ctx.Input.Param(":address"))
	if err != nil {
		c.JSONError(40031, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) Fees() {
	resp, err := services.NewQuoteService().ProjectFees(c.Ctx.Input.Param(":address"))
	if err != nil {
		c.JSONError(40032, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) UserPosition() {
	projectAddress := c.Ctx.Input.Param(":address")
	address := c.GetString("address")
	resp, err := c.projectService.GetUserPosition(projectAddress, address)
	if err != nil {
		c.JSONError(20008, err.Error())
		return
	}
	credential, _ := c.sessionCredential()
	session := services.NewAuthService().Session(credential)
	if !session.Authenticated || !strings.EqualFold(session.Address, address) {
		resp.Points = ""
		resp.ReferrerAddress = ""
	}
	c.JSONOK(resp)
}

func (c *ProjectController) Portfolio() {
	address := c.Ctx.Input.Param(":address")
	resp, err := c.projectService.GetUserPortfolio(address)
	if err != nil {
		c.JSONError(20018, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) CreatedProjects() {
	address := c.Ctx.Input.Param(":address")
	limit := parseListLimitMax(c.GetString("limit"), c.GetString("pageSize"), 30, 100)
	offset := parsePageOffset(c.GetString("page"), c.GetString("offset"), limit)
	resp, err := c.projectService.GetCreatedProjects(address, limit, offset)
	if err != nil {
		c.JSONError(20019, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) History() {
	projectAddress := c.Ctx.Input.Param(":address")
	limit := parseListLimitMax(c.GetString("limit"), c.GetString("pageSize"), 50, 100)
	typeValues := c.Ctx.Request.URL.Query()["type"]
	if len(typeValues) == 0 && c.GetString("type") != "" {
		typeValues = []string{c.GetString("type")}
	}
	eventTypes, err := models.ParseProjectHistoryTypes(typeValues)
	if err != nil {
		c.JSONError(20009, err.Error())
		return
	}
	startTime, endTime, err := parseRFC3339TimeRange(c.GetString("from"), c.GetString("to"))
	if err != nil {
		c.JSONError(20009, err.Error())
		return
	}
	actorAddress := strings.TrimSpace(c.GetString("actorAddress"))
	if actorAddress != "" && !common.IsHexAddress(actorAddress) {
		c.JSONError(20009, "invalid actorAddress")
		return
	}
	resp, err := c.projectService.GetProjectHistory(projectAddress, models.ProjectHistoryQuery{
		EventTypes:   eventTypes,
		ActorAddress: actorAddress,
		StartTime:    startTime,
		EndTime:      endTime,
		SortOrder:    normalizeTimeSortOrder(c.GetString("sortOrder")),
		Limit:        limit,
		Offset:       parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONError(20009, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) PledgeHistory() {
	projectAddress := c.Ctx.Input.Param(":address")
	address := c.GetString("address")
	eventTypeValues := c.Ctx.Request.URL.Query()["eventType"]
	if len(eventTypeValues) == 0 && c.GetString("eventType") != "" {
		eventTypeValues = []string{c.GetString("eventType")}
	}
	eventTypes, err := models.ParsePledgeHistoryTypes(eventTypeValues)
	if err != nil {
		c.JSONError(20015, err.Error())
		return
	}
	startTime, endTime, err := parseRFC3339TimeRange(c.GetString("from"), c.GetString("to"))
	if err != nil {
		c.JSONError(20015, err.Error())
		return
	}
	query := models.PledgeHistoryQuery{EventTypes: eventTypes, StartTime: startTime, EndTime: endTime, SortOrder: normalizeTimeSortOrder(c.GetString("sortOrder"))}
	if start := c.GetString("startBlock"); start != "" {
		if v, err := parseUint64QueryParam(start); err == nil {
			query.StartBlock = v
		}
	}
	if end := c.GetString("endBlock"); end != "" {
		if v, err := parseUint64QueryParam(end); err == nil {
			query.EndBlock = v
		}
	}
	query.Limit = parseListLimitMax(c.GetString("limit"), c.GetString("pageSize"), 50, 100)
	query.Offset = parsePageOffset(c.GetString("page"), c.GetString("offset"), query.Limit)
	resp, err := c.projectService.GetUserPledgeHistory(projectAddress, address, query)
	if err != nil {
		c.JSONError(20015, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) Governance() {
	projectAddress := c.Ctx.Input.Param(":address")
	limit := parseListLimitMax(c.GetString("limit"), c.GetString("pageSize"), 50, 100)
	resp, err := c.projectService.GetProjectGovernance(projectAddress, limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(20019, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) OnChainState() {
	projectAddress := c.Ctx.Input.Param(":address")
	resp, err := c.projectService.GetOnChainState(projectAddress)
	if err != nil {
		c.JSONError(20010, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) IndexingStatus() {
	projectAddress := c.Ctx.Input.Param(":address")
	resp, err := c.projectService.GetProjectIndexingStatus(projectAddress)
	if err != nil {
		c.JSONError(20016, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) TransactionStatus() {
	txHash := c.Ctx.Input.Param(":hash")
	resp, err := c.projectService.GetTransactionStatus(txHash)
	if err != nil {
		c.JSONError(20014, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *ProjectController) SymbolAvailable() {
	symbol := c.GetString("symbol")
	available, err := c.projectService.IsSymbolAvailable(symbol)
	if err != nil {
		c.JSONError(20011, err.Error())
		return
	}
	c.JSONOK(map[string]interface{}{
		"symbol":    symbol,
		"available": available,
	})
}

func parseUint64QueryParam(value string) (uint64, error) {
	return strconv.ParseUint(strings.TrimSpace(value), 10, 64)
}

func parseIntQueryParam(value string) (int, error) {
	v, err := strconv.ParseInt(strings.TrimSpace(value), 10, 32)
	return int(v), err
}

// UpdateMetadata 更新项目元信息 (Logo/Website/Twitter/Telegram/Description)
// POST /api/projects/:address/metadata
func (c *ProjectController) UpdateMetadata() {
	projectAddress := c.Ctx.Input.Param(":address")
	if projectAddress == "" {
		c.JSONError(400, "project address is required")
		return
	}

	// 验证登录 - 使用 projectAddress 作为预期地址
	session, ok := c.RequireSession()
	if !ok {
		return
	}
	_ = session // session 已验证通过

	var req models.UpdateProjectMetadataRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(400, "invalid request body")
		return
	}

	resp, err := c.projectService.UpdateProjectMetadata(projectAddress, session, req)
	if err != nil {
		c.JSONError(500, err.Error())
		return
	}
	c.JSONOK(resp)
}
