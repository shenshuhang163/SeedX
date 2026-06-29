package controllers

import (
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type AuthController struct {
	BaseController
	authService *services.AuthService
}

func (c *AuthController) Prepare() {
	c.authService = services.NewAuthService()
}

func (c *AuthController) Nonce() {
	address := c.GetString("address")
	resp, err := c.authService.GenerateNonce(address)
	if err != nil {
		c.JSONError(10001, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AuthController) Login() {
	var req models.LoginRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(10002, "invalid request body")
		return
	}
	resp, err := c.authService.Login(req)
	if err != nil {
		c.JSONError(10003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AuthController) AdminPasswordLogin() {
	var req models.AdminPasswordLoginRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(10005, "invalid request body")
		return
	}
	resp, err := c.authService.AdminPasswordLogin(req.Username, req.Password)
	if err != nil {
		c.JSONError(10006, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *AuthController) Session() {
	token := c.Ctx.Input.Header("Authorization")
	c.JSONOK(c.authService.Session(token))
}

func (c *AuthController) Logout() {
	token := c.Ctx.Input.Header("Authorization")
	resp, err := c.authService.Logout(token)
	if err != nil {
		c.JSONError(10004, err.Error())
		return
	}
	c.JSONOK(resp)
}
