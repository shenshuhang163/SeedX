package controllers

import (
	"errors"
	"net/http"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type BridgeController struct {
	BaseController
	service *services.BridgeService
}

func (c *BridgeController) Prepare() {
	c.service = services.NewBridgeService()
}

func (c *BridgeController) Config() {
	resp, err := c.service.Config()
	if err != nil {
		c.JSONError(86000, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *BridgeController) Quote() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	var req models.BridgeQuoteRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(86001, "invalid bridge quote request")
		return
	}
	resp, err := c.service.Quote(c.Ctx.Request.Context(), address, req)
	if err != nil {
		c.bridgeError(86002, err)
		return
	}
	c.JSONOK(resp)
}

func (c *BridgeController) Status() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	resp, err := c.service.Status(c.Ctx.Request.Context(), c.Ctx.Input.Param(":requestId"), address)
	if err != nil {
		c.bridgeError(86003, err)
		return
	}
	c.JSONOK(resp)
}

func (c *BridgeController) bridgeError(code int, err error) {
	var balanceErr *services.BridgeBalanceError
	if errors.As(err, &balanceErr) {
		if balanceErr.Temporary {
			c.JSONErrorDataStatus(http.StatusServiceUnavailable, code, balanceErr.Message, balanceErr.PublicData())
			return
		}
		c.JSONErrorData(code, balanceErr.Message, balanceErr.PublicData())
		return
	}
	var relayErr *services.RelayAPIError
	if errors.As(err, &relayErr) {
		c.JSONErrorData(code, relayErr.Message, relayErr.PublicData())
		return
	}
	c.JSONError(code, err.Error())
}

func (c *BridgeController) Orders() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.service.ListOrders(models.BridgeOrderQuery{
		UserAddress: address,
		Status:      c.GetString("status"),
		Limit:       limit,
		Offset:      parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONError(86004, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *BridgeController) RecordTransactions() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	var req models.BridgeTransactionReportRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(86005, "invalid bridge transaction report")
		return
	}
	resp, err := c.service.RecordTransactions(c.Ctx.Input.Param(":orderId"), address, req)
	if err != nil {
		c.JSONError(86006, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *BridgeController) AdminOrders() {
	if _, ok := c.RequireAdminPermission("audit.read"); !ok {
		return
	}
	limit := parseListLimit(c.GetString("limit"), c.GetString("pageSize"), 30)
	resp, err := c.service.ListOrders(models.BridgeOrderQuery{
		UserAddress: c.GetString("userAddress"),
		Status:      c.GetString("status"),
		Limit:       limit,
		Offset:      parsePageOffset(c.GetString("page"), c.GetString("offset"), limit),
	})
	if err != nil {
		c.JSONErrorStatus(http.StatusServiceUnavailable, 86007, err.Error())
		return
	}
	c.JSONOK(resp)
}
