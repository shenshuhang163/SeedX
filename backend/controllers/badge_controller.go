package controllers

import (
	"seedx-launchpad/backend/services"
)

type BadgeController struct {
	BaseController
	badgeService *services.BadgeService
}

func (c *BadgeController) Prepare() {
	c.badgeService = services.NewBadgeService()
}

// GetUserBadges 获取用户徽章
func (c *BadgeController) GetUserBadges() {
	address := c.Ctx.Input.Param(":address")
	resp, err := c.badgeService.GetUserBadges(address)
	if err != nil {
		c.JSONError(60001, err.Error())
		return
	}
	c.JSONOK(resp)
}
