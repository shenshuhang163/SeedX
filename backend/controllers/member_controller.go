package controllers

import (
	"strconv"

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
	limit := parseLimit(c.GetString("limit"), 30)
	resp, err := c.memberService.Activity(address, limit, parseOffset(c.GetString("offset")))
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
	limit := parseLimit(c.GetString("limit"), 30)
	resp, err := c.memberService.Notifications(address, limit, parseOffset(c.GetString("offset")))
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
