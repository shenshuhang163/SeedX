package controllers

import (
	"strconv"
	"strings"

	"github.com/ethereum/go-ethereum/common"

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
	txTypeValues := c.Ctx.Request.URL.Query()["txType"]
	if len(txTypeValues) == 0 && c.GetString("txType") != "" {
		txTypeValues = []string{c.GetString("txType")}
	}
	txTypes, err := models.ParseUserTransactionTypes(txTypeValues)
	if err != nil {
		c.JSONError(60001, err.Error())
		return
	}
	startTime, endTime, err := parseRFC3339TimeRange(c.GetString("from"), c.GetString("to"))
	if err != nil {
		c.JSONError(60001, err.Error())
		return
	}
	counterparty := strings.TrimSpace(c.GetString("counterparty"))
	if counterparty != "" && !common.IsHexAddress(counterparty) {
		c.JSONError(60001, "invalid counterparty")
		return
	}
	query := models.UserTransactionQuery{
		ProjectAddress: c.GetString("projectAddress"),
		TxTypes:        txTypes,
		Counterparty:   counterparty,
		StartTime:      startTime,
		EndTime:        endTime,
		SortOrder:      normalizeTimeSortOrder(c.GetString("sortOrder")),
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
	query.Limit = parseListLimitMax(c.GetString("limit"), c.GetString("pageSize"), 50, 100)
	query.Offset = parsePageOffset(c.GetString("page"), c.GetString("offset"), query.Limit)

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
