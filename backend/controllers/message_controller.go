package controllers

import (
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
	limit := c.GetString("limit")
	resp, err := c.messageService.ListMessages(projectAddress, messageType, limit, parseOffset(c.GetString("offset")))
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
