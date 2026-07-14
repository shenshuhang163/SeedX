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

func (c *BaseController) JSONErrorStatus(status, code int, message string) {
	c.Ctx.Output.SetStatus(status)
	c.Data["json"] = models.Error(code, message)
	c.ServeJSON()
}

func (c *BaseController) RequireSession() (string, bool) {
	token := c.Ctx.Input.Header("Authorization")
	session := services.NewAuthService().Session(token)
	if !session.Authenticated {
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
