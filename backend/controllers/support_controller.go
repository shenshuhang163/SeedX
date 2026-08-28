package controllers

import (
	"strconv"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type SupportController struct {
	BaseController
	supportService *services.SupportService
}

func (c *SupportController) Prepare() {
	c.supportService = services.NewSupportService()
}

func (c *SupportController) CreateConversation() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	var req models.CreateSupportConversationRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(82001, "invalid request body")
		return
	}
	resp, err := c.supportService.CreateConversation(address, req)
	if err != nil {
		c.JSONError(82002, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *SupportController) ListConversations() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.supportService.ListUserConversations(address, limit, parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(82003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *SupportController) ConversationDetail() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	id, err := parseUintParam(c.Ctx.Input.Param(":id"))
	if err != nil {
		c.JSONError(82004, "invalid conversation id")
		return
	}
	resp, err := c.supportService.GetUserConversation(address, id)
	if err != nil {
		c.JSONError(82005, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *SupportController) SendMessage() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	id, err := parseUintParam(c.Ctx.Input.Param(":id"))
	if err != nil {
		c.JSONError(82006, "invalid conversation id")
		return
	}
	var req models.SendSupportMessageRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(82007, "invalid request body")
		return
	}
	resp, err := c.supportService.SendUserMessage(address, id, req)
	if err != nil {
		c.JSONError(82008, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *SupportController) MarkRead() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	id, err := parseUintParam(c.Ctx.Input.Param(":id"))
	if err != nil {
		c.JSONError(82009, "invalid conversation id")
		return
	}
	if err := c.supportService.MarkRead(address, id, false); err != nil {
		c.JSONError(82010, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": "read"})
}

func (c *SupportController) Close() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	id, err := parseUintParam(c.Ctx.Input.Param(":id"))
	if err != nil {
		c.JSONError(82011, "invalid conversation id")
		return
	}
	if err := c.supportService.CloseUserConversation(address, id); err != nil {
		c.JSONError(82012, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": "closed"})
}

func (c *SupportController) Reopen() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	id, err := parseUintParam(c.Ctx.Input.Param(":id"))
	if err != nil {
		c.JSONError(82013, "invalid conversation id")
		return
	}
	if err := c.supportService.ReopenUserConversation(address, id); err != nil {
		c.JSONError(82014, err.Error())
		return
	}
	c.JSONOK(map[string]string{"status": "open"})
}

func parseUintParam(raw string) (uint64, error) {
	return strconv.ParseUint(raw, 10, 64)
}
