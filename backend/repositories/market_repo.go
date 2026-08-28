package repositories

import (
	"database/sql"
	"errors"
	"sort"
	"strconv"
	"strings"
	"time"

	"seedx-launchpad/backend/models"
)

type MarketRepository struct {
	store *Store
}

func NewMarketRepository(store *Store) *MarketRepository {
	return &MarketRepository{store: store}
}

func (r *MarketRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *MarketRepository) InsertOperationLedger(item models.OperationLedgerItem) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	metadata := strings.TrimSpace(item.MetadataJSON)
	if metadata == "" {
		metadata = "{}"
	}
	_, err := r.store.DB().Exec(`
		INSERT IGNORE INTO operation_ledger (
			actor_address, actor_role, source, action, target_type, target_id, project_address,
			tx_hash, request_id, amount, token_address, token_symbol, status, chain_id,
			block_number, block_time, metadata_json
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
	`, nullableString(strings.ToLower(strings.TrimSpace(item.ActorAddress))), strings.TrimSpace(item.ActorRole),
		strings.TrimSpace(item.Source), strings.TrimSpace(item.Action), strings.TrimSpace(item.TargetType),
		nullableString(strings.TrimSpace(item.TargetID)), nullableString(strings.ToLower(strings.TrimSpace(item.ProjectAddress))),
		nullableString(strings.ToLower(strings.TrimSpace(item.TxHash))), nullableString(strings.TrimSpace(item.RequestID)),
		nullableString(strings.TrimSpace(item.Amount)), nullableString(strings.ToLower(strings.TrimSpace(item.TokenAddress))),
		strings.TrimSpace(item.TokenSymbol), defaultString(item.Status, "success"), nullableInt64(item.ChainID),
		nullableUint64(item.BlockNumber), nullableTimeString(item.BlockTime), metadata)
	return err
}

func (r *MarketRepository) ListOperationLedger(query models.OperationLedgerQuery) (*models.PagedResponse[models.OperationLedgerItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	limit, offset := normalizedLimitOffset(query.Limit, query.Offset, 50, 500)
	where := []string{"1=1"}
	args := []any{}
	if value := strings.ToLower(strings.TrimSpace(query.ActorAddress)); value != "" {
		where = append(where, "actor_address = ?")
		args = append(args, value)
	}
	if value := strings.ToLower(strings.TrimSpace(query.ProjectAddress)); value != "" {
		where = append(where, "project_address = ?")
		args = append(args, value)
	}
	if value := strings.TrimSpace(query.Source); value != "" {
		where = append(where, "source = ?")
		args = append(args, value)
	}
	where, args = appendOperationLedgerFilters(where, args, query)
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM operation_ledger
		WHERE `+strings.Join(where, " AND ")+`
	`, args...).Scan(&total); err != nil {
		return nil, err
	}
	order := "DESC"
	if strings.EqualFold(strings.TrimSpace(query.SortOrder), "asc") {
		order = "ASC"
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT id, COALESCE(actor_address, ''), actor_role, source, action, target_type, COALESCE(target_id, ''),
		       COALESCE(project_address, ''), COALESCE(tx_hash, ''), COALESCE(request_id, ''),
		       COALESCE(CAST(amount AS CHAR), ''), COALESCE(token_address, ''), token_symbol, status,
		       COALESCE(chain_id, 0), COALESCE(block_number, 0), block_time,
		       CAST(COALESCE(metadata_json, '{}') AS CHAR), created_at
		FROM operation_ledger
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY COALESCE(block_time, created_at) `+order+`, id `+order+`
		LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.OperationLedgerItem{}
	for rows.Next() {
		var item models.OperationLedgerItem
		var blockTime, createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.ActorAddress, &item.ActorRole, &item.Source, &item.Action,
			&item.TargetType, &item.TargetID, &item.ProjectAddress, &item.TxHash, &item.RequestID,
			&item.Amount, &item.TokenAddress, &item.TokenSymbol, &item.Status, &item.ChainID,
			&item.BlockNumber, &blockTime, &item.MetadataJSON, &createdAt); err != nil {
			return nil, err
		}
		if blockTime.Valid {
			item.BlockTime = blockTime.Time.Format(timeLayout)
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

func appendOperationLedgerFilters(where []string, args []any, query models.OperationLedgerQuery) ([]string, []any) {
	actions := query.Actions
	if len(actions) == 0 {
		if value := strings.TrimSpace(query.Action); value != "" && !strings.EqualFold(value, "all") {
			actions = []string{strings.ToLower(value)}
		}
	}
	if len(actions) > 0 {
		placeholders := make([]string, 0, len(actions))
		for _, action := range actions {
			placeholders = append(placeholders, "?")
			args = append(args, action)
		}
		where = append(where, "action IN ("+strings.Join(placeholders, ", ")+")")
	}
	if query.StartTime != "" {
		where = append(where, "COALESCE(block_time, created_at) >= ?")
		args = append(args, query.StartTime)
	}
	if query.EndTime != "" {
		where = append(where, "COALESCE(block_time, created_at) <= ?")
		args = append(args, query.EndTime)
	}
	return where, args
}

func scanOperationLedgerRows(rows *sql.Rows) ([]models.OperationLedgerItem, error) {
	items := []models.OperationLedgerItem{}
	for rows.Next() {
		var item models.OperationLedgerItem
		var blockTime, createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.ActorAddress, &item.ActorRole, &item.Source, &item.Action,
			&item.TargetType, &item.TargetID, &item.ProjectAddress, &item.TxHash, &item.RequestID,
			&item.Amount, &item.TokenAddress, &item.TokenSymbol, &item.Status, &item.ChainID,
			&item.BlockNumber, &blockTime, &item.MetadataJSON, &createdAt); err != nil {
			return nil, err
		}
		if blockTime.Valid {
			item.BlockTime = blockTime.Time.Format(timeLayout)
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *MarketRepository) InsertFeeIncomeLedger(item models.FeeIncomeLedgerItem) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	metadata := strings.TrimSpace(item.MetadataJSON)
	if metadata == "" {
		metadata = "{}"
	}
	_, err := r.store.DB().Exec(`
		INSERT IGNORE INTO fee_income_ledger (
			project_address, recipient_address, income_type, token_address, token_symbol, amount,
			source, source_tx_hash, source_event, chain_id, block_number, block_time, metadata_json
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
	`, nullableString(strings.ToLower(strings.TrimSpace(item.ProjectAddress))), strings.ToLower(strings.TrimSpace(item.RecipientAddress)),
		strings.TrimSpace(item.IncomeType), nullableString(strings.ToLower(strings.TrimSpace(item.TokenAddress))),
		defaultString(item.TokenSymbol, "USDGTest"), defaultString(item.Amount, "0"), defaultString(item.Source, "chain"),
		nullableString(strings.ToLower(strings.TrimSpace(item.SourceTxHash))), strings.TrimSpace(item.SourceEvent),
		nullableInt64(item.ChainID), nullableUint64(item.BlockNumber), nullableTimeString(item.BlockTime), metadata)
	return err
}

func (r *MarketRepository) ListFeeIncomeLedger(query models.FeeIncomeLedgerQuery) (*models.PagedResponse[models.FeeIncomeLedgerItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	limit, offset := normalizedLimitOffset(query.Limit, query.Offset, 50, 500)
	where := []string{"1=1"}
	args := []any{}
	if value := strings.ToLower(strings.TrimSpace(query.ProjectAddress)); value != "" {
		where = append(where, "project_address = ?")
		args = append(args, value)
	}
	if value := strings.ToLower(strings.TrimSpace(query.RecipientAddress)); value != "" {
		where = append(where, "recipient_address = ?")
		args = append(args, value)
	}
	where, args = appendFeeIncomeLedgerFilters(where, args, query)
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM fee_income_ledger
		WHERE `+strings.Join(where, " AND ")+`
	`, args...).Scan(&total); err != nil {
		return nil, err
	}
	order := "DESC"
	if strings.EqualFold(strings.TrimSpace(query.SortOrder), "asc") {
		order = "ASC"
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT id, COALESCE(project_address, ''), recipient_address, income_type, COALESCE(token_address, ''),
		       token_symbol, CAST(amount AS CHAR), source, COALESCE(source_tx_hash, ''), source_event,
		       COALESCE(chain_id, 0), COALESCE(block_number, 0), block_time,
		       CAST(COALESCE(metadata_json, '{}') AS CHAR), created_at
		FROM fee_income_ledger
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY COALESCE(block_time, created_at) `+order+`, id `+order+`
		LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.FeeIncomeLedgerItem{}
	for rows.Next() {
		var item models.FeeIncomeLedgerItem
		var blockTime, createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.ProjectAddress, &item.RecipientAddress, &item.IncomeType,
			&item.TokenAddress, &item.TokenSymbol, &item.Amount, &item.Source, &item.SourceTxHash,
			&item.SourceEvent, &item.ChainID, &item.BlockNumber, &blockTime, &item.MetadataJSON, &createdAt); err != nil {
			return nil, err
		}
		if blockTime.Valid {
			item.BlockTime = blockTime.Time.Format(timeLayout)
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

func appendFeeIncomeLedgerFilters(where []string, args []any, query models.FeeIncomeLedgerQuery) ([]string, []any) {
	incomeTypes := query.IncomeTypes
	if len(incomeTypes) == 0 {
		if value := strings.TrimSpace(query.IncomeType); value != "" && !strings.EqualFold(value, "all") {
			incomeTypes = []string{strings.ToLower(value)}
		}
	}
	if len(incomeTypes) > 0 {
		placeholders := make([]string, 0, len(incomeTypes))
		for _, incomeType := range incomeTypes {
			placeholders = append(placeholders, "?")
			args = append(args, incomeType)
		}
		where = append(where, "income_type IN ("+strings.Join(placeholders, ", ")+")")
	}
	if query.StartTime != "" {
		where = append(where, "COALESCE(block_time, created_at) >= ?")
		args = append(args, query.StartTime)
	}
	if query.EndTime != "" {
		where = append(where, "COALESCE(block_time, created_at) <= ?")
		args = append(args, query.EndTime)
	}
	return where, args
}

func (r *MarketRepository) OperationStats(projectAddress string) (models.OperationStats, error) {
	out := models.OperationStats{ByAction: map[string]uint64{}, DataSource: "mysql"}
	if !r.IsAvailable() {
		out.DataSource = "unavailable"
		return out, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	rows, err := r.store.DB().Query(`
		SELECT action, COUNT(1)
		FROM operation_ledger
		WHERE (? = '' OR project_address = ?)
		GROUP BY action
	`, projectAddress, projectAddress)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var action string
		var count uint64
		if err := rows.Scan(&action, &count); err != nil {
			return out, err
		}
		out.ByAction[action] = count
		out.TotalOperations += count
	}
	var latest sql.NullTime
	_ = r.store.DB().QueryRow(`
		SELECT MAX(created_at) FROM operation_ledger WHERE (? = '' OR project_address = ?)
	`, projectAddress, projectAddress).Scan(&latest)
	if latest.Valid {
		out.LatestAt = latest.Time.Format(timeLayout)
	}
	return out, rows.Err()
}

func (r *MarketRepository) ProjectFeeIncomeSummary(projectAddress string) (models.FeeSummary, error) {
	out := models.FeeSummary{ProjectAddress: strings.ToLower(strings.TrimSpace(projectAddress)), DataSource: "mysql"}
	if !r.IsAvailable() {
		out.DataSource = "unavailable"
		return out, errors.New("mysql store unavailable")
	}
	var total sql.NullString
	_ = r.store.DB().QueryRow(`
		SELECT COALESCE(CAST(SUM(amount) AS CHAR), '0')
		FROM fee_income_ledger
		WHERE project_address = ?
		  AND (income_type = 'project_creation_fee' OR RIGHT(income_type, 9) = '_platform')
	`, out.ProjectAddress).Scan(&total)
	out.TotalPlatformIncome = defaultString(nullSQLString(total), "0")
	return out, nil
}

func (r *MarketRepository) ProjectMarketCatalog(query models.ProjectMarketQuery) (*models.ProjectMarketResponse, error) {
	resp := &models.ProjectMarketResponse{
		Query:       query,
		Items:       []models.ProjectMarketItem{},
		Facets:      models.ProjectMarketFacets{States: map[string]uint64{}, ScaleTiers: map[string]uint64{}, Verified: map[string]uint64{}},
		GeneratedAt: time.Now().Format(timeLayout),
	}
	resp.Limit, resp.Offset = normalizedLimitOffset(query.Limit, query.Offset, 30, 200)
	resp.Summary.DataSource = "mysql"
	if !r.IsAvailable() {
		resp.Summary.DataSource = "unavailable"
		return resp, errors.New("mysql store unavailable")
	}

	where := []string{"1=1"}
	args := []any{}
	if keyword := strings.ToLower(strings.TrimSpace(query.Keyword)); keyword != "" {
		where = append(where, "(LOWER(p.token_name) LIKE ? OR LOWER(p.token_symbol) LIKE ? OR LOWER(p.project_address) LIKE ? OR LOWER(p.issuer_address) LIKE ?)")
		like := "%" + keyword + "%"
		args = append(args, like, like, like, like)
	}
	if state := strings.TrimSpace(query.State); state != "" && state != "all" {
		where = append(where, "p.state = ?")
		args = append(args, state)
	}
	if tier := strings.TrimSpace(query.ScaleTier); tier != "" && tier != "all" {
		where = append(where, "p.scale_tier = ?")
		args = append(args, tier)
	}
	if value := strings.TrimSpace(query.MinMarketCap); value != "" {
		where = append(where, "COALESCE(pm.total_market_cap, 0) >= ?")
		args = append(args, value)
	}
	if value := strings.TrimSpace(query.MaxMarketCap); value != "" {
		where = append(where, "COALESCE(pm.total_market_cap, 0) <= ?")
		args = append(args, value)
	}

	sqlText := `
		SELECT
			p.project_address, p.token_name, p.token_symbol, p.issuer_address, p.scale_tier, p.state,
			COALESCE(p.logo_url, ''), COALESCE(p.website, ''), COALESCE(p.twitter, ''), COALESCE(p.telegram, ''),
			COALESCE(CAST(pm.p AS CHAR), '0'), COALESCE(CAST(pm.market_price AS CHAR), '0'), COALESCE(pm.market_price_source, 'unavailable'),
			COALESCE(CAST(pm.f AS CHAR), '0'), COALESCE(CAST(pm.s_user_total AS CHAR), '0'),
			COALESCE(CAST(pm.s_node + pm.s_pledged AS CHAR), '0'),
			COALESCE(CAST(pm.circulating_market_cap AS CHAR), '0'), COALESCE(CAST(pm.locked_market_cap AS CHAR), '0'),
			COALESCE(CAST(pm.total_market_cap AS CHAR), '0'), COALESCE(CAST(pm.circulating_market_cap_pct AS CHAR), '0'),
			COALESCE(CAST(pm.locked_market_cap_pct AS CHAR), '0'), COALESCE(CAST(pm.fdv AS CHAR), '0'),
			COALESCE(CAST(pm.floor_market_cap AS CHAR), '0'), COALESCE(CAST(pm.node_progress_pct AS CHAR), '0'),
			COALESCE(c24.volume24h, '0'), COALESCE(c7.volume7d, '0'), COALESCE(c24.tradeCount24h, 0),
			COALESCE(ev.buyCount24h, 0), COALESCE(ev.sellCount24h, 0), COALESCE(up.holderCount, 0),
			COALESCE(up.nodeHolderCount, 0), COALESCE(ev.activeUsers24h, 0),
			COALESCE(fee.feeIncomeStable, '0'), COALESCE(op.operationCount, 0), COALESCE(op.operationCount24h, 0),
			COALESCE(lastact.lastActivityAt, p.created_at), p.created_at
		FROM projects p
		LEFT JOIN project_metrics pm ON pm.project_address = p.project_address
		LEFT JOIN (
			SELECT project_address, CAST(SUM(amount_stable) AS CHAR) AS volume24h, COUNT(1) AS tradeCount24h
			FROM kline_trade_events
			WHERE block_time >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
			GROUP BY project_address
		) c24 ON c24.project_address = p.project_address
		LEFT JOIN (
			SELECT project_address, CAST(SUM(amount_stable) AS CHAR) AS volume7d
			FROM kline_trade_events
			WHERE block_time >= DATE_SUB(NOW(), INTERVAL 7 DAY)
			GROUP BY project_address
		) c7 ON c7.project_address = p.project_address
		LEFT JOIN (
			SELECT project_address,
			       SUM(CASE WHEN event_name = 'Buy' THEN 1 ELSE 0 END) AS buyCount24h,
			       SUM(CASE WHEN event_name = 'Sell' THEN 1 ELSE 0 END) AS sellCount24h,
			       COUNT(DISTINCT user_address) AS activeUsers24h,
			       MAX(block_time) AS lastChainActivity
			FROM chain_events
			WHERE block_time >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
			GROUP BY project_address
		) ev ON ev.project_address = p.project_address
		LEFT JOIN (
			SELECT project_address,
			       COUNT(DISTINCT CASE WHEN token_balance > 0 OR pledged_amount > 0 OR node_token_amount > 0 THEN address END) AS holderCount,
			       COUNT(DISTINCT CASE WHEN node_token_amount > 0 OR node_count > 0 THEN address END) AS nodeHolderCount
			FROM user_project_positions
			GROUP BY project_address
		) up ON up.project_address = p.project_address
		LEFT JOIN (
			SELECT project_address, CAST(SUM(amount) AS CHAR) AS feeIncomeStable
			FROM fee_income_ledger
			GROUP BY project_address
		) fee ON fee.project_address = p.project_address
		LEFT JOIN (
			SELECT project_address, COUNT(1) AS operationCount,
			       SUM(CASE WHEN created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR) THEN 1 ELSE 0 END) AS operationCount24h,
			       MAX(created_at) AS lastOperationAt
			FROM operation_ledger
			GROUP BY project_address
		) op ON op.project_address = p.project_address
		LEFT JOIN (
			SELECT project_address, MAX(block_time) AS lastActivityAt
			FROM chain_events
			GROUP BY project_address
		) lastact ON lastact.project_address = p.project_address
		WHERE ` + strings.Join(where, " AND ") + `
	`
	rows, err := r.store.DB().Query(sqlText, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	all := []models.ProjectMarketItem{}
	var totalOperations24h uint64
	for rows.Next() {
		var item models.ProjectMarketItem
		var lastActivity, createdAt sql.NullTime
		var operations24h sql.NullInt64
		if err := rows.Scan(
			&item.ProjectAddress, &item.TokenName, &item.TokenSymbol, &item.IssuerAddress, &item.ScaleTier, &item.State,
			&item.LogoURL, &item.Website, &item.Twitter, &item.Telegram,
			&item.CurrentPrice, &item.MarketPrice, &item.MarketPriceSource, &item.FloorPrice, &item.CurrentSupply, &item.LockedSupply,
			&item.CirculatingMarketCap, &item.LockedMarketCap, &item.TotalMarketCap,
			&item.CirculatingMarketCapPct, &item.LockedMarketCapPct, &item.FDV,
			&item.FloorMarketCap, &item.NodeProgressPct, &item.Volume24hStable, &item.Volume7dStable, &item.TradeCount24h,
			&item.BuyCount24h, &item.SellCount24h, &item.HolderCount, &item.NodeHolderCount, &item.ActiveUsers24h,
			&item.FeeIncomeStable, &item.OperationCount, &operations24h, &lastActivity, &createdAt,
		); err != nil {
			return nil, err
		}
		item.ProjectAddress = strings.ToLower(item.ProjectAddress)
		item.MarketCap = item.TotalMarketCap
		item.IssuerAddress = strings.ToLower(item.IssuerAddress)
		item.Verified = strings.TrimSpace(item.Website) != "" || strings.TrimSpace(item.Twitter) != "" || strings.TrimSpace(item.Telegram) != ""
		if lastActivity.Valid {
			item.LastActivityAt = lastActivity.Time.Format(timeLayout)
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
			item.AgeSeconds = int64(time.Since(createdAt.Time).Seconds())
		}
		item.NearFloorPct = nearFloorPct(item.CurrentPrice, item.FloorPrice)
		item.HotScore = scoreHot(item)
		item.TrendScore = scoreTrend(item)
		item.RichDevScore = scoreRichDev(item)
		item.SortReason = sortReason(query.Tab, query.Sort)

		resp.Facets.States[item.State]++
		resp.Facets.ScaleTiers[item.ScaleTier]++
		if item.Verified {
			resp.Facets.Verified["verified"]++
		} else {
			resp.Facets.Verified["unverified"]++
		}
		resp.Summary.TotalProjects++
		if item.State == "trading" {
			resp.Summary.TradingProjects++
		}
		if item.State == "graduated" {
			resp.Summary.GraduatedProjects++
		}
		resp.Summary.TotalMarketCap = decimalAdd(resp.Summary.TotalMarketCap, item.TotalMarketCap)
		resp.Summary.TotalFDV = decimalAdd(resp.Summary.TotalFDV, item.FDV)
		resp.Summary.TotalVolume24hStable = decimalAdd(resp.Summary.TotalVolume24hStable, item.Volume24hStable)
		resp.Summary.TotalFeeIncomeStable = decimalAdd(resp.Summary.TotalFeeIncomeStable, item.FeeIncomeStable)
		resp.Summary.TotalHolders += item.HolderCount
		if operations24h.Valid && operations24h.Int64 > 0 {
			totalOperations24h += uint64(operations24h.Int64)
		}
		all = append(all, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	resp.Summary.TotalOperations24h = totalOperations24h

	filtered := filterMarketItems(all, query)
	sortMarketItems(filtered, query)
	resp.Total = uint64(len(filtered))
	start := resp.Offset
	if start > len(filtered) {
		start = len(filtered)
	}
	end := start + resp.Limit
	if end > len(filtered) {
		end = len(filtered)
	}
	resp.Items = filtered[start:end]
	resp.PaginationMeta = models.NewPaginationMeta(resp.Total, resp.Limit, resp.Offset)
	return resp, nil
}

func nullSQLString(value sql.NullString) string {
	if value.Valid {
		return value.String
	}
	return ""
}

func defaultString(value, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
}

func nullableInt64(value int64) interface{} {
	if value == 0 {
		return nil
	}
	return value
}

func nullableUint64(value uint64) interface{} {
	if value == 0 {
		return nil
	}
	return value
}

func nullableTimeString(value string) interface{} {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	if parsed, err := time.Parse(timeLayout, value); err == nil {
		return parsed
	}
	if parsed, err := time.Parse(time.RFC3339, value); err == nil {
		return parsed
	}
	return value
}

func normalizedLimitOffset(limit, offset, fallback, max int) (int, int) {
	if limit <= 0 {
		limit = fallback
	}
	if limit > max {
		limit = max
	}
	if offset < 0 {
		offset = 0
	}
	return limit, offset
}

func filterMarketItems(items []models.ProjectMarketItem, query models.ProjectMarketQuery) []models.ProjectMarketItem {
	tab := strings.ToLower(strings.TrimSpace(query.Tab))
	if tab == "" {
		tab = "all"
	}
	minVolume := parseFloatOrZero(query.MinVolume24h)
	verified := strings.ToLower(strings.TrimSpace(query.Verified))
	out := make([]models.ProjectMarketItem, 0, len(items))
	for _, item := range items {
		if minVolume > 0 && parseFloatOrZero(item.Volume24hStable) < minVolume {
			continue
		}
		if verified == "true" && !item.Verified {
			continue
		}
		if verified == "false" && item.Verified {
			continue
		}
		switch tab {
		case "hot", "popular":
			if item.HotScore <= 0 {
				continue
			}
		case "latest", "new":
			if item.AgeSeconds > 30*24*3600 {
				continue
			}
		case "trend", "trending":
			if item.TrendScore <= 0 {
				continue
			}
		case "near_floor", "floor":
			if parseFloatOrZero(item.NearFloorPct) > 25 {
				continue
			}
		case "rich_dev":
			if item.RichDevScore <= 0 {
				continue
			}
		case "verified":
			if !item.Verified {
				continue
			}
		}
		out = append(out, item)
	}
	return out
}

func sortMarketItems(items []models.ProjectMarketItem, query models.ProjectMarketQuery) {
	sortKey := strings.ToLower(strings.TrimSpace(query.Sort))
	if sortKey == "" {
		sortKey = strings.ToLower(strings.TrimSpace(query.Tab))
	}
	if sortKey == "" || sortKey == "all" {
		sortKey = "hot"
	}
	direction := strings.ToLower(strings.TrimSpace(query.Direction))
	asc := direction == "asc"
	sort.SliceStable(items, func(i, j int) bool {
		left := marketSortValue(items[i], sortKey)
		right := marketSortValue(items[j], sortKey)
		if left == right {
			left = marketSortValue(items[i], "latest")
			right = marketSortValue(items[j], "latest")
		}
		if asc {
			return left < right
		}
		return left > right
	})
}

func marketSortValue(item models.ProjectMarketItem, sortKey string) float64 {
	switch sortKey {
	case "latest", "new":
		if item.CreatedAt == "" {
			return 0
		}
		if parsed, err := time.Parse(timeLayout, item.CreatedAt); err == nil {
			return float64(parsed.Unix())
		}
		return 0
	case "market_cap", "mcap":
		return parseFloatOrZero(item.TotalMarketCap)
	case "fdv":
		return parseFloatOrZero(item.FDV)
	case "volume", "volume24h":
		return parseFloatOrZero(item.Volume24hStable)
	case "holders":
		return float64(item.HolderCount)
	case "fees", "income":
		return parseFloatOrZero(item.FeeIncomeStable)
	case "near_floor", "floor":
		return -parseFloatOrZero(item.NearFloorPct)
	case "trend", "trending":
		return item.TrendScore
	case "rich_dev":
		return item.RichDevScore
	case "hot", "popular":
		return item.HotScore
	default:
		return item.HotScore
	}
}

func scoreHot(item models.ProjectMarketItem) float64 {
	return parseFloatOrZero(item.Volume24hStable)*1.5 +
		float64(item.TradeCount24h)*25 +
		float64(item.ActiveUsers24h)*50 +
		float64(item.HolderCount)*2 +
		parseFloatOrZero(item.FeeIncomeStable)*0.5
}

func scoreTrend(item models.ProjectMarketItem) float64 {
	mcap := parseFloatOrZero(item.CirculatingMarketCap)
	volume := parseFloatOrZero(item.Volume24hStable)
	if mcap <= 0 {
		return volume + float64(item.TradeCount24h)*10
	}
	return (volume/mcap)*10000 + float64(item.TradeCount24h)*10 + float64(item.ActiveUsers24h)*20
}

func scoreRichDev(item models.ProjectMarketItem) float64 {
	score := parseFloatOrZero(item.FDV)*0.001 + parseFloatOrZero(item.FeeIncomeStable)*2
	if item.Verified {
		score += 1000
	}
	if strings.TrimSpace(item.Website) != "" {
		score += 500
	}
	if strings.TrimSpace(item.Twitter) != "" {
		score += 250
	}
	return score
}

func nearFloorPct(currentPrice string, floorPrice string) string {
	current := parseFloatOrZero(currentPrice)
	floor := parseFloatOrZero(floorPrice)
	if current <= 0 || floor <= 0 {
		return "0"
	}
	return trimDecimal(strconv.FormatFloat(((current-floor)/current)*100, 'f', 6, 64))
}

func sortReason(tab string, sortKey string) string {
	key := strings.ToLower(strings.TrimSpace(sortKey))
	if key == "" {
		key = strings.ToLower(strings.TrimSpace(tab))
	}
	switch key {
	case "hot", "popular":
		return "24h volume, active users, holders, and fee income"
	case "latest", "new":
		return "newest project creation time"
	case "trend", "trending":
		return "24h volume relative to market cap plus activity"
	case "near_floor", "floor":
		return "current price distance to floor price"
	case "rich_dev":
		return "verified metadata, FDV, and fee income"
	case "verified":
		return "project has public metadata links"
	default:
		return "market activity score"
	}
}

func parseFloatOrZero(value string) float64 {
	parsed, err := strconv.ParseFloat(strings.TrimSpace(value), 64)
	if err != nil {
		return 0
	}
	return parsed
}

func boolScore(value bool) uint64 {
	if value {
		return 1
	}
	return 0
}
