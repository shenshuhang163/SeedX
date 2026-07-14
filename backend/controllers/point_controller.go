package controllers

import (
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type PointController struct {
	BaseController
	pointService *services.PointService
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
