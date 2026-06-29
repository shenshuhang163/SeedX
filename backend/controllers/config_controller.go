package controllers

import "seedx-launchpad/backend/services"

type ConfigController struct {
	BaseController
	configService *services.ConfigService
}

func (c *ConfigController) Prepare() {
	c.configService = services.NewConfigService()
}

func (c *ConfigController) Public() {
	resp, err := c.configService.GetPublicConfig()
	if err != nil {
		c.JSONError(50001, err.Error())
		return
	}
	c.JSONOK(resp)
}
