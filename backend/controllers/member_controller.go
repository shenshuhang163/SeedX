package controllers

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type MemberController struct {
	BaseController
	memberService *services.MemberService
}

func (c *MemberController) Prepare() {
	c.memberService = services.NewMemberService()
}

func (c *MemberController) Me() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	resp, err := c.memberService.GetMe(address)
	if err != nil {
		c.JSONError(81001, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MemberController) UpdateMe() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	var req models.UpdateMemberProfileRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(81002, "invalid request body")
		return
	}
	resp, err := c.memberService.UpdateMe(address, req)
	if err != nil {
		c.JSONError(81003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MemberController) Summary() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	resp, err := c.memberService.PublicSummary(address)
	if err != nil {
		c.JSONError(81004, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MemberController) Dashboard() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	resp, err := c.memberService.BusinessSummary(address, true)
	if err != nil {
		c.JSONError(81008, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MemberController) BusinessSummary() {
	address := c.Ctx.Input.Param(":address")
	if _, ok := c.RequireSessionAddress(address); !ok {
		return
	}
	resp, err := c.memberService.BusinessSummary(address, false)
	if err != nil {
		c.JSONError(81009, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MemberController) Activity() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.memberService.Activity(address, limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(81005, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MemberController) Notifications() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.memberService.Notifications(address, limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(81006, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MemberController) MarkNotificationsRead() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	var req models.MarkNotificationsReadRequest
	_ = c.DecodeJSON(&req)
	if err := c.memberService.MarkNotificationsRead(address, req.IDs); err != nil {
		c.JSONError(81007, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": "ok"})
}

func parseOffset(raw string) int {
	if raw == "" {
		return 0
	}
	offset, err := strconv.Atoi(raw)
	if err != nil || offset < 0 {
		return 0
	}
	return offset
}

// parseListLimit accepts pageSize as the page-oriented alias of limit.
func parseListLimit(limitRaw, pageSizeRaw string, fallback int) int {
	return parseListLimitMax(limitRaw, pageSizeRaw, fallback, 200)
}

func parseListLimitMax(limitRaw, pageSizeRaw string, fallback, maximum int) int {
	if limitRaw == "" {
		limitRaw = pageSizeRaw
	}
	if limitRaw == "" {
		return fallback
	}
	limit, err := strconv.Atoi(limitRaw)
	if err != nil || limit <= 0 {
		return fallback
	}
	if maximum > 0 && limit > maximum {
		return maximum
	}
	return limit
}

// parsePageOffset gives page priority when both page and offset are supplied.
// Page numbers start at one; offset remains supported for legacy clients.
func parsePageOffset(pageRaw, offsetRaw string, limit int) int {
	page, err := strconv.Atoi(pageRaw)
	if err == nil && page > 0 && limit > 0 {
		maxInt := int(^uint(0) >> 1)
		if page-1 <= maxInt/limit {
			return (page - 1) * limit
		}
		return 0
	}
	return parseOffset(offsetRaw)
}

// parseRFC3339TimeRange validates user-facing time filters before they reach
// a database query and normalizes them to UTC for consistent comparisons.
func parseRFC3339TimeRange(fromRaw, toRaw string) (string, string, error) {
	parse := func(raw, field string) (time.Time, error) {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			return time.Time{}, nil
		}
		value, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			return time.Time{}, fmt.Errorf("%s must be RFC3339", field)
		}
		return value.UTC(), nil
	}
	from, err := parse(fromRaw, "from")
	if err != nil {
		return "", "", err
	}
	to, err := parse(toRaw, "to")
	if err != nil {
		return "", "", err
	}
	if !from.IsZero() && !to.IsZero() && from.After(to) {
		return "", "", fmt.Errorf("from must not be after to")
	}
	format := func(value time.Time) string {
		if value.IsZero() {
			return ""
		}
		return value.Format(time.RFC3339Nano)
	}
	return format(from), format(to), nil
}

func normalizeTimeSortOrder(raw string) string {
	if strings.EqualFold(strings.TrimSpace(raw), "asc") {
		return "asc"
	}
	return "desc"
}
