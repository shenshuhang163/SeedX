package controllers

import (
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type QuoteController struct {
	BaseController
	quoteService *services.QuoteService
}

func (c *QuoteController) Prepare() {
	c.quoteService = services.NewQuoteService()
}

func (c *QuoteController) PreviewBuy() {
	var req models.BuyQuoteRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(30001, "invalid request body")
		return
	}
	resp, err := c.quoteService.PreviewBuy(req)
	if err != nil {
		c.JSONError(30002, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *QuoteController) PreviewBuyByToken() {
	var req models.BuyByTokenQuoteRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(30013, "invalid request body")
		return
	}
	resp, err := c.quoteService.PreviewBuyByToken(req)
	if err != nil {
		c.JSONError(30014, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *QuoteController) PreviewSell() {
	var req models.SellQuoteRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(30003, "invalid request body")
		return
	}
	resp, err := c.quoteService.PreviewSell(req)
	if err != nil {
		c.JSONError(30004, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *QuoteController) PreviewSellByCash() {
	var req models.SellByCashQuoteRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(30015, "invalid request body")
		return
	}
	resp, err := c.quoteService.PreviewSellByCash(req)
	if err != nil {
		c.JSONError(30016, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *QuoteController) PreviewPledge() {
	var req models.PledgeQuoteRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(30007, "invalid request body")
		return
	}
	resp, err := c.quoteService.PreviewPledge(req)
	if err != nil {
		if data, ok := services.PledgeConstraintErrorData(err); ok {
			c.JSONErrorData(30008, err.Error(), data)
			return
		}
		c.JSONError(30008, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *QuoteController) PledgeBuyRange() {
	var req models.PledgeBuyRangeRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(30011, "invalid request body")
		return
	}
	resp, err := c.quoteService.PledgeBuyRange(req)
	if err != nil {
		if data, ok := services.PledgeConstraintErrorData(err); ok {
			c.JSONErrorData(30012, err.Error(), data)
			return
		}
		c.JSONError(30012, err.Error())
		return
	}
	c.JSONOK(resp)
}

func (c *QuoteController) PreviewUnpledge() {
	var req models.UnpledgeQuoteRequest
	if err := c.DecodeJSON(&req); err != nil {
		c.JSONError(30009, "invalid request body")
		return
	}
	resp, err := c.quoteService.PreviewUnpledge(req)
	if err != nil {
		c.JSONError(30010, err.Error())
		return
	}
	c.JSONOK(resp)
}
