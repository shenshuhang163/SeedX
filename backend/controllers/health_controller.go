package controllers

import (
	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type HealthController struct {
	BaseController
}

func (c *HealthController) Get() {
	storage := "unavailable"
	if store := app.Store(); store != nil && store.Enabled() {
		storage = "mysql"
	}
	checks := services.RuntimeConfigChecks()

	c.JSONOK(models.HealthResponse{
		Service: "seedx-backend",
		Status:  services.RuntimeConfigStatus(checks),
		Version: "0.1.0",
		Storage: storage,
		Checks:  checks,
	})
}
