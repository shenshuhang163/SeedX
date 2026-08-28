package repositories

import (
	"database/sql"
	"errors"
	"strconv"
	"strings"

	"seedx-launchpad/backend/models"
)

type UserTransactionRepository struct {
	store *Store
}

func NewUserTransactionRepository(store *Store) *UserTransactionRepository {
	return &UserTransactionRepository{store: store}
}

func (r *UserTransactionRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

// ListUserTransactions 查询用户个人交易历史
func (r *UserTransactionRepository) ListUserTransactions(address string, query models.UserTransactionQuery) (*models.UserTransactionHistoryResponse, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	address = strings.ToLower(strings.TrimSpace(address))
	limit := query.Limit
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	offset := query.Offset
	if offset < 0 {
		offset = 0
	}

	where := `SELECT ut.tx_hash, ut.tx_type, ut.project_address, COALESCE(p.token_symbol, ''),
		ut.amount_stable, ut.amount_token, COALESCE(ut.counterparty, ''),
		ut.block_number, ut.block_time, CAST(COALESCE(ut.raw_json, '{}') AS CHAR)
		FROM user_transactions ut
		LEFT JOIN projects p ON p.project_address = ut.project_address
		WHERE ut.address = ?`
	args := []interface{}{address}
	where, args = appendUserTransactionFilters(where, args, query, "ut.")
	order := "DESC"
	if strings.EqualFold(strings.TrimSpace(query.SortOrder), "asc") {
		order = "ASC"
	}
	where += " ORDER BY ut.block_number " + order + ", ut.id " + order + " LIMIT ? OFFSET ?"
	args = append(args, limit, offset)

	rows, err := r.store.DB().Query(where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	resp := &models.UserTransactionHistoryResponse{
		Items:  []models.UserTransactionItem{},
		Limit:  limit,
		Offset: offset,
	}
	for rows.Next() {
		var item models.UserTransactionItem
		var amountStable, amountToken sql.NullString
		var blockTime sql.NullTime
		var rawJSON string
		if err := rows.Scan(
			&item.TxHash, &item.TxType, &item.ProjectAddress, &item.TokenSymbol,
			&amountStable, &amountToken, &item.Counterparty,
			&item.BlockNumber, &blockTime, &rawJSON,
		); err != nil {
			return nil, err
		}
		item.AmountStable = nullString(amountStable)
		item.AmountToken = nullString(amountToken)
		item.TxHash = strings.ToLower(item.TxHash)
		item.ProjectAddress = strings.ToLower(item.ProjectAddress)
		if item.Counterparty != "" {
			item.Counterparty = strings.ToLower(item.Counterparty)
		}
		if blockTime.Valid {
			item.BlockTime = blockTime.Time.Format(timeLayout)
		}
		item.Summary = summarizeUserTransaction(item.TxType, item.AmountStable, item.AmountToken, item.TokenSymbol)
		item.Price, item.PriceSource = historicalTransactionPrice(item.TxType, rawJSON, item.AmountStable, item.AmountToken)
		resp.Items = append(resp.Items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Count uses exactly the same filters as the page query.
	var total sql.NullInt64
	countSQL := `SELECT COUNT(1) FROM user_transactions WHERE address = ?`
	countArgs := []interface{}{address}
	countSQL, countArgs = appendUserTransactionFilters(countSQL, countArgs, query, "")
	if err := r.store.DB().QueryRow(countSQL, countArgs...).Scan(&total); err != nil {
		return nil, err
	}
	if total.Valid {
		resp.Total = uint64(total.Int64)
	}
	resp.PaginationMeta = models.NewPaginationMeta(resp.Total, resp.Limit, resp.Offset)

	return resp, nil
}

func appendUserTransactionFilters(where string, args []interface{}, query models.UserTransactionQuery, prefix string) (string, []interface{}) {
	if projectAddr := strings.TrimSpace(query.ProjectAddress); projectAddr != "" {
		where += " AND " + prefix + "project_address = ?"
		args = append(args, strings.ToLower(projectAddr))
	}
	types := query.TxTypes
	if len(types) == 0 {
		if txType := strings.ToLower(strings.TrimSpace(query.TxType)); txType != "" && txType != "all" {
			types = []string{txType}
		}
	}
	if len(types) > 0 {
		placeholders := make([]string, 0, len(types))
		for _, txType := range types {
			placeholders = append(placeholders, "?")
			args = append(args, txType)
		}
		where += " AND " + prefix + "tx_type IN (" + strings.Join(placeholders, ", ") + ")"
	}
	if counterparty := strings.TrimSpace(query.Counterparty); counterparty != "" {
		where += " AND " + prefix + "counterparty = ?"
		args = append(args, strings.ToLower(counterparty))
	}
	if query.StartBlock > 0 {
		where += " AND " + prefix + "block_number >= ?"
		args = append(args, query.StartBlock)
	}
	if query.EndBlock > 0 {
		where += " AND " + prefix + "block_number <= ?"
		args = append(args, query.EndBlock)
	}
	if query.StartTime != "" {
		where += " AND " + prefix + "block_time >= ?"
		args = append(args, query.StartTime)
	}
	if query.EndTime != "" {
		where += " AND " + prefix + "block_time <= ?"
		args = append(args, query.EndTime)
	}
	return where, args
}

// InsertUserTransaction 写入用户交易记录（由事件索引器调用）
func (r *UserTransactionRepository) InsertUserTransaction(address, projectAddress, txHash, txType string, amountStable, amountToken *string, counterparty *string, blockNumber uint64, blockTime string, rawJSON *string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}

	address = strings.ToLower(strings.TrimSpace(address))
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	txHash = strings.ToLower(strings.TrimSpace(txHash))

	_, err := r.store.DB().Exec(`
		INSERT IGNORE INTO user_transactions (address, project_address, tx_hash, tx_type, amount_stable, amount_token, counterparty, block_number, block_time, raw_json)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, address, projectAddress, txHash, txType, amountStable, amountToken, counterparty, blockTime, rawJSON)
	return err
}

func summarizeUserTransaction(txType, amountStable, amountToken, tokenSymbol string) string {
	symbol := strings.TrimSpace(tokenSymbol)
	if symbol == "" {
		symbol = "Token"
	}
	stableAmount := displayDecimal(defaultZero(amountStable))
	tokenAmount := displayDecimal(amountToken)
	switch strings.ToLower(strings.TrimSpace(txType)) {
	case "create_project":
		if strings.TrimSpace(tokenSymbol) == "" {
			return "创建项目"
		}
		return "创建项目 " + symbol
	case "buy":
		return "买入 " + tokenAmount + " " + symbol + "，花费 " + stableAmount + " " + stableTokenSymbol()
	case "sell":
		return "卖出 " + tokenAmount + " " + symbol + "，获得 " + stableAmount + " " + stableTokenSymbol()
	case "pledge_buy":
		return "质押加仓获得 " + tokenAmount + " " + symbol + "，自付 " + stableAmount + " " + stableTokenSymbol()
	case "unpledge":
		return "解除质押 " + tokenAmount + " " + symbol + "，还款 " + stableAmount + " " + stableTokenSymbol()
	case "subscribe_node":
		return "认购节点，支付 " + stableAmount + " " + stableTokenSymbol()
	case "lock_node":
		return "主动锁定节点 " + tokenAmount + " " + symbol
	case "claim_unlocked":
		return "领取已解锁节点代币 " + tokenAmount + " " + symbol
	case "claim_alt_token", "claim_alt_tokens":
		return "领取附属代币 " + tokenAmount
	case "claim_fees":
		return "领取手续费分润 " + stableAmount + " " + stableTokenSymbol()
	case "claim_taxes":
		return "领取盈利税分润 " + stableAmount + " " + stableTokenSymbol()
	case "claim_refund":
		return "领取节点认购退款 " + stableAmount + " " + stableTokenSymbol()
	case "transfer_in":
		return "收到转账 " + tokenAmount + " " + symbol
	case "transfer_out":
		return "转出 " + tokenAmount + " " + symbol
	case "deposit":
		return "存入抵押物 " + tokenAmount + " " + symbol
	case "withdraw":
		return "提取抵押物 " + tokenAmount + " " + symbol
	case "borrow":
		return "借入 " + stableAmount + " " + stableTokenSymbol()
	case "repay":
		return "偿还借款 " + stableAmount + " " + stableTokenSymbol()
	default:
		return "其他链上操作"
	}
}

func defaultZero(value string) string {
	if strings.TrimSpace(value) == "" || value == "0" {
		return "0"
	}
	return value
}

func displayDecimal(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return "0"
	}
	if strings.ContainsAny(value, "eE") {
		return value
	}
	sign := ""
	if strings.HasPrefix(value, "-") {
		sign = "-"
		value = strings.TrimPrefix(value, "-")
	}
	parts := strings.SplitN(value, ".", 2)
	whole := strings.TrimLeft(parts[0], "0")
	if whole == "" {
		whole = "0"
	}
	if len(parts) == 1 {
		if whole == "0" {
			sign = ""
		}
		return sign + whole
	}
	fraction := strings.TrimRight(parts[1], "0")
	if fraction == "" {
		if whole == "0" {
			sign = ""
		}
		return sign + whole
	}
	if len(fraction) > 6 {
		fraction = fraction[:6]
		fraction = strings.TrimRight(fraction, "0")
	}
	if fraction == "" {
		if whole == "0" {
			sign = ""
		}
		return sign + whole
	}
	return sign + whole + "." + fraction
}

func historicalTransactionPrice(txType string, rawJSON string, amountStable string, amountToken string) (string, string) {
	switch txType {
	case "buy", "sell", "pledge_buy", "unpledge":
	default:
		return "", ""
	}
	rawPrice := decimalFromStableString(stringFromPayload(rawJSON, "currentPrice"))
	if normalizeDecimal(rawPrice) != "0" {
		return rawPrice, "event.currentPrice"
	}
	if normalizeDecimal(amountStable) == "0" || normalizeDecimal(amountToken) == "0" {
		return "", ""
	}
	stable := parseFloatOrZero(amountStable)
	token := parseFloatOrZero(amountToken)
	if stable <= 0 || token <= 0 {
		return "", ""
	}
	return formatPriceRatio(stable / token), "derived.amounts"
}

func formatPriceRatio(value float64) string {
	return strings.TrimRight(strings.TrimRight(strconv.FormatFloat(value, 'f', 18, 64), "0"), ".")
}
