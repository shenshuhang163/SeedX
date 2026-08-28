package controllers

import (
	"strconv"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type MessageController struct {
	BaseController
	messageService *services.MessageService
}

func (c *MessageController) Prepare() {
	c.messageService = services.NewMessageService()
}

func (c *MessageController) List() {
	if _, ok := c.RequireSession(); !ok {
		return
	}
	projectAddress := c.GetString("projectAddress")
	messageType := c.GetString("messageType")
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.messageService.ListMessages(projectAddress, messageType, strconv.Itoa(limit), parsePageOffset(c.GetString("page"), c.GetString("offset"), limit))
	if err != nil {
		c.JSONError(50001, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *MessageController) PublishProjectAnnouncement() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	projectAddress := c.Ctx.Input.Param(":address")
	var req models.PublishProjectAnnouncementRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(50002, "invalid request body")
		return
	}
	resp, err := c.messageService.PublishProjectAnnouncement(projectAddress, address, req)
	if err != nil {
		c.JSONError(50003, err.Error())
		return
	}
	c.JSONOK(resp)
}
