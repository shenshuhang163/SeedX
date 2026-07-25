package controllers

import (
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
		c.JSONError(86002, err.Error())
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
		c.JSONError(86003, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *BridgeController) Orders() {
	address, ok := c.RequireSession()
	if !ok {
		return
	}
	resp, err := c.service.ListOrders(models.BridgeOrderQuery{
		UserAddress: address,
		Status:      c.GetString("status"),
		Limit:       parseLimit(c.GetString("limit"), 30),
		Offset:      parseOffset(c.GetString("offset")),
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
	resp, err := c.service.ListOrders(models.BridgeOrderQuery{
		UserAddress: c.GetString("userAddress"),
		Status:      c.GetString("status"),
		Limit:       parseLimit(c.GetString("limit"), 30),
		Offset:      parseOffset(c.GetString("offset")),
	})
	if err != nil {
		c.JSONErrorStatus(http.StatusServiceUnavailable, 86007, err.Error())
		return
	}
	c.JSONOK(resp)
}
