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
	if !c.requireTrustedAuthRequest() {
		return
	}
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
	if err := c.setSessionCookie(resp.Token, resp.ExpiresAt); err != nil {
		_, _ = c.authService.Logout(resp.Token)
		c.JSONErrorStatus(500, 10005, "failed to establish session")
		return
	}
	c.Ctx.Output.Header("Cache-Control", "no-store")
	c.Ctx.Output.Header("Pragma", "no-cache")
	c.JSONOK(resp)
}

func (c *AuthController) Session() {
	credential, fromCookie := c.sessionCredential()
	resp := c.authService.Session(credential)
	if fromCookie && !resp.Authenticated {
		c.clearSessionCookie()
	}
	c.Ctx.Output.Header("Cache-Control", "no-store")
	c.Ctx.Output.Header("Pragma", "no-cache")
	c.JSONOK(resp)
}

func (c *AuthController) Logout() {
	credential, fromCookie := c.sessionCredential()
	if fromCookie && !cookieSessionRequestAllowed(c.Ctx.Request) {
		c.JSONErrorStatus(403, 90005, "trusted request origin required")
		return
	}
	c.clearSessionCookie()
	c.Ctx.Output.Header("Cache-Control", "no-store")
	c.Ctx.Output.Header("Pragma", "no-cache")
	if credential == "" {
		c.JSONOK(&models.LogoutResponse{LoggedOut: true})
		return
	}
	resp, err := c.authService.Logout(credential)
	if err != nil {
		c.JSONError(10004, err.Error())
		return
	}
	c.JSONOK(resp)
}
