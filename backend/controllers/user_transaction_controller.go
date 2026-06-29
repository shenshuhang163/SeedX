package controllers

import (
	"strconv"
	"strings"

	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/services"
)

type UserTransactionController struct {
	BaseController
	txService *services.UserTransactionService
}

func (c *UserTransactionController) Prepare() {
	c.txService = services.NewUserTransactionService()
}

// List 用户交易历史列表
func (c *UserTransactionController) List() {
	address := c.Ctx.Input.Param(":address")
	query := models.UserTransactionQuery{
		ProjectAddress: c.GetString("projectAddress"),
		TxType:         c.GetString("txType", "all"),
	}
	if start := c.GetString("startBlock"); start != "" {
		if v, err := strconv.ParseUint(strings.TrimSpace(start), 10, 64); err == nil {
			query.StartBlock = v
		}
	}
	if end := c.GetString("endBlock"); end != "" {
		if v, err := strconv.ParseUint(strings.TrimSpace(end), 10, 64); err == nil {
			query.EndBlock = v
		}
	}
	if limit := c.GetString("limit"); limit != "" {
		if v, err := strconv.Atoi(strings.TrimSpace(limit)); err == nil {
			query.Limit = v
		}
	}
	if offset := c.GetString("offset"); offset != "" {
		if v, err := strconv.Atoi(strings.TrimSpace(offset)); err == nil {
			query.Offset = v
		}
	}

	resp, err := c.txService.GetUserTransactions(address, query)
	if err != nil {
		c.JSONError(60001, err.Error())
		return
	}
	c.JSONOK(resp)
}

// TransferRisk 获取转账风险提示元数据
func (c *UserTransactionController) TransferRisk() {
	resp := c.txService.GetTransferRiskMetadata()
	c.JSONOK(resp)
}
