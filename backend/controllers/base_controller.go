package controllers

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"strings"

	"github.com/beego/beego/v2/server/web"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type BaseController struct {
	web.Controller
}

const maxJSONBodyBytes = 1 << 20

func (c *BaseController) DecodeJSON(target interface{}) error {
	raw, err := c.rawRequestBody()
	if err != nil {
		return err
	}
	raw = bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF})
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		log.Printf("[decode-json] method=%s path=%s len=%d content-type=%q err=%v",
			c.Ctx.Request.Method,
			c.Ctx.Request.URL.Path,
			len(raw),
			c.Ctx.Request.Header.Get("Content-Type"),
			err,
		)
		return err
	}
	var extra interface{}
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		if err == nil {
			return errors.New("request body must contain exactly one JSON object")
		}
		return err
	}
	return nil
}

func (c *BaseController) rawRequestBody() ([]byte, error) {
	if len(c.Ctx.Input.RequestBody) > 0 {
		if len(c.Ctx.Input.RequestBody) > maxJSONBodyBytes {
			return nil, errors.New("request body exceeds 1 MiB")
		}
		return c.Ctx.Input.RequestBody, nil
	}
	if c.Ctx == nil || c.Ctx.Request == nil || c.Ctx.Request.Body == nil {
		return nil, errors.New("request body is empty")
	}
	if c.Ctx.Request.ContentLength > maxJSONBodyBytes {
		return nil, errors.New("request body exceeds 1 MiB")
	}
	raw, err := io.ReadAll(io.LimitReader(c.Ctx.Request.Body, maxJSONBodyBytes+1))
	if err != nil {
		return nil, err
	}
	if len(raw) > maxJSONBodyBytes {
		return nil, errors.New("request body exceeds 1 MiB")
	}
	c.Ctx.Input.RequestBody = raw
	c.Ctx.Request.Body = io.NopCloser(bytes.NewReader(raw))
	c.Ctx.Request.GetBody = func() (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(raw)), nil
	}
	if c.Ctx.Request.ContentLength <= 0 {
		c.Ctx.Request.ContentLength = int64(len(raw))
	}
	if len(raw) == 0 {
		return nil, errors.New("request body is empty")
	}
	return raw, nil
}

func (c *BaseController) JSONOK(data interface{}) {
	c.Data["json"] = models.OK(data)
	c.ServeJSON()
}

func (c *BaseController) JSONError(code int, message string) {
	c.JSONErrorStatus(400, code, message)
}

func (c *BaseController) JSONErrorData(code int, message string, data interface{}) {
	c.JSONErrorDataStatus(400, code, message, data)
}

func (c *BaseController) JSONQuoteError(code int, err error) {
	if err != nil && isTemporaryChainDataError(err.Error()) {
		log.Printf("[api-error] status=503 code=%d path=%s internal=%q", code, c.Ctx.Request.URL.Path, err.Error())
		c.Ctx.Output.SetStatus(503)
		c.Data["json"] = models.Error(code, "chain RPC temporarily unavailable; please retry")
		c.ServeJSON()
		return
	}
	if err == nil {
		c.JSONError(code, "request failed")
		return
	}
	c.JSONError(code, err.Error())
}

func (c *BaseController) JSONErrorStatus(status, code int, message string) {
	publicMessage := sanitizePublicErrorMessage(message)
	if publicMessage != message {
		log.Printf("[api-error] status=%d code=%d path=%s internal=%q", status, code, c.Ctx.Request.URL.Path, message)
	}
	c.Ctx.Output.SetStatus(status)
	c.Data["json"] = models.Error(code, publicMessage)
	c.ServeJSON()
}

func (c *BaseController) JSONErrorDataStatus(status, code int, message string, data interface{}) {
	publicMessage := sanitizePublicErrorMessage(message)
	if publicMessage != message {
		log.Printf("[api-error] status=%d code=%d path=%s internal=%q", status, code, c.Ctx.Request.URL.Path, message)
		data = nil
	}
	c.Ctx.Output.SetStatus(status)
	c.Data["json"] = models.ErrorWithData(code, publicMessage, data)
	c.ServeJSON()
}

func sanitizePublicErrorMessage(message string) string {
	trimmed := strings.TrimSpace(message)
	lower := strings.ToLower(trimmed)
	for _, marker := range []string{
		"sql:", "dial tcp", "connectex:", "connection refused", "no such host",
		"error 1045", "error 1049", "error 1146", "i/o timeout", "context deadline exceeded",
		"unsupported protocol scheme", "x509:",
	} {
		if strings.Contains(lower, marker) {
			return "internal service error"
		}
	}
	if trimmed == "" {
		return "request failed"
	}
	return trimmed
}

func isTemporaryChainDataError(message string) bool {
	lower := strings.ToLower(strings.TrimSpace(message))
	for _, marker := range []string{
		"context deadline exceeded", "i/o timeout", "connection refused", "no such host",
		"no rpc endpoint is available", "service unavailable", "too many requests",
	} {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	return false
}

func (c *BaseController) RequireSession() (string, bool) {
	credential, fromCookie := c.sessionCredential()
	if fromCookie && !cookieSessionRequestAllowed(c.Ctx.Request) {
		c.JSONErrorStatus(403, 90005, "trusted request origin required")
		return "", false
	}
	session := services.NewAuthService().Session(credential)
	if !session.Authenticated {
		if fromCookie {
			c.clearSessionCookie()
		}
		c.JSONErrorStatus(401, 90001, "authentication required")
		return "", false
	}
	return strings.ToLower(session.Address), true
}

func (c *BaseController) RequireSessionAddress(expectedAddress string) (string, bool) {
	address, ok := c.RequireSession()
	if !ok {
		return "", false
	}
	expectedAddress = strings.ToLower(strings.TrimSpace(expectedAddress))
	if expectedAddress == "" || !strings.EqualFold(address, expectedAddress) {
		c.JSONErrorStatus(403, 90003, "session address does not match requested wallet")
		return "", false
	}
	return address, true
}

// ProtectUserPositionPrivateFields keeps public on-chain position data readable
// while restricting off-chain points and referral relationships to their owner.
func (c *BaseController) ProtectUserPositionPrivateFields(position *models.UserPosition, expectedAddress string) {
	if position == nil {
		return
	}
	credential, _ := c.sessionCredential()
	session := services.NewAuthService().Session(credential)
	if canReadUserPositionPrivateFields(session, expectedAddress) {
		return
	}
	redactUserPositionPrivateFields(position)
}

func canReadUserPositionPrivateFields(session *models.SessionResponse, expectedAddress string) bool {
	return session != nil && session.Authenticated &&
		strings.EqualFold(strings.TrimSpace(session.Address), strings.TrimSpace(expectedAddress))
}

func redactUserPositionPrivateFields(position *models.UserPosition) {
	if position == nil {
		return
	}
	position.Points = ""
	position.ReferrerAddress = ""
}

func (c *BaseController) RequireAdmin() (string, bool) {
	return c.RequireAdminPermission("admin.read")
}

func (c *BaseController) RequireAdminPermission(permission string) (string, bool) {
	address, ok := c.RequireSession()
	if !ok {
		return "", false
	}
	if services.NewAdminService().HasPermission(address, permission) {
		return address, true
	}
	c.JSONErrorStatus(403, 90004, "admin permission denied: "+permission)
	return "", false
}
