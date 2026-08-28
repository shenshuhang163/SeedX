package repositories

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"seedx-launchpad/backend/internal/timeutil"
	"seedx-launchpad/backend/models"
)

type AnalyticsRepository struct {
	store *Store
}

func NewAnalyticsRepository(store *Store) *AnalyticsRepository {
	return &AnalyticsRepository{store: store}
}

func (r *AnalyticsRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *AnalyticsRepository) PlatformAnalytics(window string) (*models.PlatformAnalyticsResponse, error) {
	resp := &models.PlatformAnalyticsResponse{
		Window:      normalizeAnalyticsWindow(window),
		DataSource:  "mysql",
		GeneratedAt: timeutil.FormatBeijing(time.Now(), timeLayout),
		Operations:  models.PlatformOperationStats{ByAction: map[string]uint64{}},
	}
	if !r.IsAvailable() {
		resp.DataSource = "unavailable"
		return resp, errors.New("mysql store unavailable")
	}
	filter, args := analyticsWindowFilter("created_at", resp.Window)
	txFilter, txArgs := analyticsWindowFilter("block_time", resp.Window)

	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM users`).Scan(&resp.Overview.UserCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1), SUM(CASE WHEN state = 'trading' THEN 1 ELSE 0 END), SUM(CASE WHEN state = 'graduated' THEN 1 ELSE 0 END) FROM projects`).
		Scan(&resp.Overview.ProjectCount, &resp.Overview.TradingCount, &resp.Overview.GraduatedCount)
	_ = r.store.DB().QueryRow(`SELECT COALESCE(CAST(SUM(total_market_cap) AS CHAR), '0'), COALESCE(CAST(SUM(total_market_cap) AS CHAR), '0') FROM project_metrics`).
		Scan(&resp.Capital.TotalFDV, &resp.Capital.TotalMarketCap)

	txSQL := `SELECT COUNT(1), COUNT(DISTINCT address), COALESCE(CAST(SUM(amount_stable) AS CHAR), '0') FROM user_transactions WHERE ` + txFilter
	_ = r.store.DB().QueryRow(txSQL, txArgs...).Scan(&resp.Overview.TransactionCount, &resp.Overview.ActiveUsers, &resp.Capital.VolumeStable)

	feeSQL := `SELECT COALESCE(CAST(SUM(amount) AS CHAR), '0') FROM fee_income_ledger WHERE ` + filter
	_ = r.store.DB().QueryRow(feeSQL, args...).Scan(&resp.Capital.FeeIncomeStable)
	treasurySQL := `SELECT COALESCE(CAST(SUM(amount) AS CHAR), '0') FROM treasury_income_records WHERE ` + analyticsColumnFilter("created_at", resp.Window)
	_ = r.store.DB().QueryRow(treasurySQL, analyticsColumnArgs(resp.Window)...).Scan(&resp.Capital.TreasuryIncomeStable)

	opSQL := `SELECT COUNT(1) FROM operation_ledger WHERE ` + filter
	_ = r.store.DB().QueryRow(opSQL, args...).Scan(&resp.Operations.OperationCount)
	auditSQL := `SELECT COUNT(1) FROM admin_action_audit_logs WHERE ` + filter
	_ = r.store.DB().QueryRow(auditSQL, args...).Scan(&resp.Operations.AuditLogCount)
	rows, err := r.store.DB().Query(`SELECT action, COUNT(1) FROM operation_ledger WHERE `+filter+` GROUP BY action`, args...)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var action string
			var count uint64
			if scanErr := rows.Scan(&action, &count); scanErr == nil {
				resp.Operations.ByAction[action] = count
			}
		}
	}

	_ = r.store.DB().QueryRow(`SELECT COUNT(1), COALESCE(MAX(block_number), 0) FROM chain_events`).Scan(&resp.Indexer.EventsIndexed, &resp.Indexer.LatestEventBlock)
	_ = r.store.DB().QueryRow(`SELECT COALESCE(MAX(last_finalized_block), 0) FROM indexer_checkpoints`).Scan(&resp.Indexer.LatestFinalizedBlock)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM indexer_event_failures WHERE resolved_at IS NULL`).Scan(&resp.Indexer.FailureCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM indexed_replay_runs`).Scan(&resp.Indexer.ReplayRunCount)
	_ = r.store.DB().QueryRow(`
		SELECT
			SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END),
			SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END),
			SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END),
			SUM(CASE WHEN assigned_admin IS NULL AND status IN ('open','pending') THEN 1 ELSE 0 END)
		FROM support_conversations
	`).Scan(&resp.Support.OpenCount, &resp.Support.PendingCount, &resp.Support.ResolvedCount, &resp.Support.UnassignedCount)
	return resp, nil
}

func (r *AnalyticsRepository) QueryProjects(query models.AnalyticsListQuery) (*models.AnalyticsListResponse[models.AdminProjectQueryItem], error) {
	resp := newAnalyticsListResponse[models.AdminProjectQueryItem](query)
	if !r.IsAvailable() {
		resp.DataSource = "unavailable"
		return resp, errors.New("mysql store unavailable")
	}
	query = normalizeAnalyticsQuery(query, 30, 200)
	resp.Filters = query
	resp.Sort = models.AnalyticsSort{SortBy: projectSortBy(query.SortBy), SortOrder: sortOrder(query.SortOrder)}
	resp.Limit, resp.Offset = query.Limit, query.Offset
	where, args := projectQueryWhere(query)
	countSQL := `SELECT COUNT(1) FROM projects p LEFT JOIN admin_target_metadata atm ON atm.target_type = 'project' AND atm.target_id = LOWER(p.project_address) WHERE ` + strings.Join(where, " AND ")
	_ = r.store.DB().QueryRow(countSQL, args...).Scan(&resp.Total)
	resp.PaginationMeta = models.NewPaginationMeta(resp.Total, resp.Limit, resp.Offset)
	order := projectOrderSQL(resp.Sort)
	args = append(args, query.Limit, query.Offset)
	rows, err := r.store.DB().Query(`
		SELECT p.project_address, p.token_name, p.token_symbol, p.issuer_address, p.state, p.scale_tier,
		       COALESCE(CAST(pm.market_price AS CHAR), '0'), COALESCE(CAST(pm.total_market_cap AS CHAR), '0'),
		       COALESCE(CAST(tx.volume_stable AS CHAR), '0'), COALESCE(tx.tx_count, 0), COALESCE(pos.holder_count, 0),
		       COALESCE(atm.risk_level, ''), CAST(COALESCE(atm.tags_json, JSON_ARRAY()) AS CHAR),
		       COALESCE(atm.status, ''), COALESCE(atm.note, ''), p.created_at, p.updated_at
		FROM projects p
		LEFT JOIN project_metrics pm ON pm.project_address = p.project_address
		LEFT JOIN (
			SELECT project_address, SUM(COALESCE(amount_stable, 0)) volume_stable, COUNT(1) tx_count
			FROM user_transactions GROUP BY project_address
		) tx ON tx.project_address = p.project_address
		LEFT JOIN (
			SELECT project_address,
			       COUNT(DISTINCT CASE WHEN token_balance > 0 OR pledged_amount > 0 OR node_token_amount > 0 THEN address END) holder_count
			FROM user_project_positions GROUP BY project_address
		) pos ON pos.project_address = p.project_address
		LEFT JOIN admin_target_metadata atm ON atm.target_type = 'project' AND atm.target_id = LOWER(p.project_address)
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY `+order+`
		LIMIT ? OFFSET ?
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var item models.AdminProjectQueryItem
		var createdAt, updatedAt sql.NullTime
		if err := rows.Scan(&item.ProjectAddress, &item.TokenName, &item.TokenSymbol, &item.IssuerAddress, &item.State,
			&item.ScaleTier, &item.CurrentPrice, &item.FDV, &item.VolumeStable, &item.TransactionCount, &item.HolderCount,
			&item.RiskLevel, &item.TagsJSON, &item.AdminStatus, &item.AdminNote, &createdAt, &updatedAt); err != nil {
			return nil, err
		}
		item.ProjectAddress = strings.ToLower(item.ProjectAddress)
		item.IssuerAddress = strings.ToLower(item.IssuerAddress)
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		if updatedAt.Valid {
			item.UpdatedAt = updatedAt.Time.Format(timeLayout)
		}
		resp.Items = append(resp.Items, item)
	}
	return resp, rows.Err()
}

func (r *AnalyticsRepository) QueryUsers(query models.AnalyticsListQuery) (*models.AnalyticsListResponse[models.AdminUserQueryItem], error) {
	resp := newAnalyticsListResponse[models.AdminUserQueryItem](query)
	if !r.IsAvailable() {
		resp.DataSource = "unavailable"
		return resp, errors.New("mysql store unavailable")
	}
	query = normalizeAnalyticsQuery(query, 30, 200)
	resp.Filters = query
	resp.Sort = models.AnalyticsSort{SortBy: userSortBy(query.SortBy), SortOrder: sortOrder(query.SortOrder)}
	resp.Limit, resp.Offset = query.Limit, query.Offset
	where, args := userQueryWhere(query)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM member_profiles mp LEFT JOIN admin_target_metadata atm ON atm.target_type = 'user' AND atm.target_id = LOWER(mp.address) WHERE `+strings.Join(where, " AND "), args...).Scan(&resp.Total)
	resp.PaginationMeta = models.NewPaginationMeta(resp.Total, resp.Limit, resp.Offset)
	args = append(args, query.Limit, query.Offset)
	rows, err := r.store.DB().Query(`
		SELECT mp.address, COALESCE(mp.display_name, ''), mp.member_level, mp.status,
		       COALESCE(CAST(points.point_balance AS CHAR), '0'), COALESCE(pos.project_count, 0), COALESCE(tx.tx_count, 0),
		       COALESCE(support.open_count, 0),
		       COALESCE(atm.risk_level, ''), CAST(COALESCE(atm.tags_json, JSON_ARRAY()) AS CHAR),
		       COALESCE(atm.status, ''), COALESCE(atm.note, ''),
		       mp.last_active_at, mp.created_at, mp.updated_at
		FROM member_profiles mp
		LEFT JOIN (SELECT address, SUM(points) point_balance FROM points_ledger GROUP BY address) points ON points.address = mp.address
		LEFT JOIN (
			SELECT address, COUNT(DISTINCT project_address) project_count
			FROM user_project_positions GROUP BY address
		) pos ON pos.address = mp.address
		LEFT JOIN (SELECT address, COUNT(1) tx_count FROM user_transactions GROUP BY address) tx ON tx.address = mp.address
		LEFT JOIN (
			SELECT user_address, COUNT(1) open_count
			FROM support_conversations WHERE status IN ('open','pending') GROUP BY user_address
		) support ON support.user_address = mp.address
		LEFT JOIN admin_target_metadata atm ON atm.target_type = 'user' AND atm.target_id = LOWER(mp.address)
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY `+userOrderSQL(resp.Sort)+`
		LIMIT ? OFFSET ?
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var item models.AdminUserQueryItem
		var lastActive, createdAt, updatedAt sql.NullTime
		if err := rows.Scan(&item.Address, &item.DisplayName, &item.MemberLevel, &item.Status, &item.PointBalance,
			&item.ProjectCount, &item.TransactionCount, &item.SupportOpenCount, &item.RiskLevel,
			&item.TagsJSON, &item.AdminStatus, &item.AdminNote, &lastActive, &createdAt, &updatedAt); err != nil {
			return nil, err
		}
		item.Address = strings.ToLower(item.Address)
		if lastActive.Valid {
			item.LastActiveAt = lastActive.Time.Format(timeLayout)
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		if updatedAt.Valid {
			item.UpdatedAt = updatedAt.Time.Format(timeLayout)
		}
		resp.Items = append(resp.Items, item)
	}
	return resp, rows.Err()
}

func (r *AnalyticsRepository) QueryTransactions(query models.AnalyticsListQuery) (*models.AnalyticsListResponse[models.AdminTransactionQueryItem], error) {
	resp := newAnalyticsListResponse[models.AdminTransactionQueryItem](query)
	if !r.IsAvailable() {
		resp.DataSource = "unavailable"
		return resp, errors.New("mysql store unavailable")
	}
	query = normalizeAnalyticsQuery(query, 50, 500)
	resp.Filters = query
	resp.Sort = models.AnalyticsSort{SortBy: transactionSortBy(query.SortBy), SortOrder: sortOrder(query.SortOrder)}
	resp.Limit, resp.Offset = query.Limit, query.Offset
	where, args := transactionQueryWhere(query)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM user_transactions ut WHERE `+strings.Join(where, " AND "), args...).Scan(&resp.Total)
	resp.PaginationMeta = models.NewPaginationMeta(resp.Total, resp.Limit, resp.Offset)
	args = append(args, query.Limit, query.Offset)
	rows, err := r.store.DB().Query(`
		SELECT id, address, project_address, tx_hash, tx_type, COALESCE(CAST(amount_stable AS CHAR), ''),
		       COALESCE(CAST(amount_token AS CHAR), ''), COALESCE(counterparty, ''), block_number, block_time, created_at
		FROM user_transactions ut
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY `+transactionOrderSQL(resp.Sort)+`
		LIMIT ? OFFSET ?
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var item models.AdminTransactionQueryItem
		var blockTime, createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.Address, &item.ProjectAddress, &item.TxHash, &item.TxType, &item.AmountStable,
			&item.AmountToken, &item.Counterparty, &item.BlockNumber, &blockTime, &createdAt); err != nil {
			return nil, err
		}
		item.Address = strings.ToLower(item.Address)
		item.ProjectAddress = strings.ToLower(item.ProjectAddress)
		item.TxHash = strings.ToLower(item.TxHash)
		if blockTime.Valid {
			item.BlockTime = blockTime.Time.Format(timeLayout)
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		resp.Items = append(resp.Items, item)
	}
	return resp, rows.Err()
}

func (r *AnalyticsRepository) UpsertTargetMetadata(targetType, targetID, actor string, req models.AdminTargetMetadataRequest) (*models.AdminTargetMetadata, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	targetType = normalizeTargetType(targetType)
	targetID = strings.ToLower(strings.TrimSpace(targetID))
	actor = strings.ToLower(strings.TrimSpace(actor))
	if targetType == "" || targetID == "" {
		return nil, errors.New("targetType and targetId are required")
	}
	before, _ := r.GetTargetMetadata(targetType, targetID)
	tagsJSON := `[]`
	tags := normalizeTags(req.Tags)
	if raw, err := json.Marshal(tags); err == nil {
		tagsJSON = string(raw)
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO admin_target_metadata (target_type, target_id, tags_json, note, status, risk_level, updated_by)
		VALUES (?, ?, CAST(? AS JSON), ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			tags_json = VALUES(tags_json),
			note = VALUES(note),
			status = VALUES(status),
			risk_level = VALUES(risk_level),
			updated_by = VALUES(updated_by),
			updated_at = CURRENT_TIMESTAMP(3)
	`, targetType, targetID, tagsJSON, strings.TrimSpace(req.Note), strings.TrimSpace(req.Status), strings.TrimSpace(req.RiskLevel), actor)
	if err != nil {
		return nil, err
	}
	after, err := r.GetTargetMetadata(targetType, targetID)
	if err != nil {
		return nil, err
	}
	metadata := auditMetadataJSON(before, after, req.Reason)
	_ = NewAdminRepository(r.store).InsertAdminActionAuditLog(actor, "admin_target_metadata_upsert", targetType, targetID, "", metadata)
	return after, nil
}

func (r *AnalyticsRepository) GetTargetMetadata(targetType, targetID string) (*models.AdminTargetMetadata, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	targetType = normalizeTargetType(targetType)
	targetID = strings.ToLower(strings.TrimSpace(targetID))
	var item models.AdminTargetMetadata
	var createdAt, updatedAt sql.NullTime
	err := r.store.DB().QueryRow(`
		SELECT target_type, target_id, CAST(tags_json AS CHAR), COALESCE(note, ''), COALESCE(status, ''),
		       COALESCE(risk_level, ''), COALESCE(updated_by, ''), created_at, updated_at
		FROM admin_target_metadata
		WHERE target_type = ? AND target_id = ?
	`, targetType, targetID).Scan(&item.TargetType, &item.TargetID, &item.TagsJSON, &item.Note, &item.Status, &item.RiskLevel, &item.UpdatedBy, &createdAt, &updatedAt)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(item.TagsJSON), &item.Tags)
	if item.Tags == nil {
		item.Tags = []string{}
	}
	if createdAt.Valid {
		item.CreatedAt = createdAt.Time.Format(timeLayout)
	}
	if updatedAt.Valid {
		item.UpdatedAt = updatedAt.Time.Format(timeLayout)
	}
	return &item, nil
}

func newAnalyticsListResponse[T any](query models.AnalyticsListQuery) *models.AnalyticsListResponse[T] {
	query = normalizeAnalyticsQuery(query, 30, 200)
	return &models.AnalyticsListResponse[T]{
		Items:          []T{},
		Limit:          query.Limit,
		Offset:         query.Offset,
		PaginationMeta: models.NewPaginationMeta(0, query.Limit, query.Offset),
		Filters:        query,
		Sort:           models.AnalyticsSort{SortBy: query.SortBy, SortOrder: sortOrder(query.SortOrder)},
		DataSource:     "mysql",
	}
}

func normalizeAnalyticsQuery(query models.AnalyticsListQuery, fallbackLimit, maxLimit int) models.AnalyticsListQuery {
	if query.Limit <= 0 {
		query.Limit = fallbackLimit
	}
	if query.Limit > maxLimit {
		query.Limit = maxLimit
	}
	if query.Offset < 0 {
		query.Offset = 0
	}
	query.SortOrder = sortOrder(query.SortOrder)
	query.ProjectAddress = strings.ToLower(strings.TrimSpace(query.ProjectAddress))
	query.UserAddress = strings.ToLower(strings.TrimSpace(query.UserAddress))
	query.Keyword = strings.TrimSpace(query.Keyword)
	query.Status = strings.TrimSpace(query.Status)
	query.ActionType = strings.TrimSpace(query.ActionType)
	query.Source = strings.TrimSpace(query.Source)
	return query
}

func analyticsWindowFilter(column, window string) (string, []any) {
	filter := analyticsColumnFilter(column, window)
	return filter, analyticsColumnArgs(window)
}

func analyticsColumnFilter(column, window string) string {
	switch normalizeAnalyticsWindow(window) {
	case "today":
		return column + " >= UTC_DATE()"
	case "7d":
		return column + " >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)"
	case "30d":
		return column + " >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)"
	default:
		return "1=1"
	}
}

func analyticsColumnArgs(window string) []any {
	return []any{}
}

func normalizeAnalyticsWindow(window string) string {
	switch strings.ToLower(strings.TrimSpace(window)) {
	case "today", "7d", "30d":
		return strings.ToLower(strings.TrimSpace(window))
	default:
		return "all"
	}
}

func projectQueryWhere(query models.AnalyticsListQuery) ([]string, []any) {
	where := []string{"1=1"}
	args := []any{}
	if query.Keyword != "" {
		where = append(where, "(LOWER(p.token_name) LIKE ? OR LOWER(p.token_symbol) LIKE ? OR LOWER(p.project_address) LIKE ? OR LOWER(p.issuer_address) LIKE ?)")
		like := "%" + strings.ToLower(query.Keyword) + "%"
		args = append(args, like, like, like, like)
	}
	if query.Status != "" && query.Status != "all" {
		where = append(where, "p.state = ?")
		args = append(args, query.Status)
	}
	if query.ProjectAddress != "" {
		where = append(where, "LOWER(p.project_address) = ?")
		args = append(args, query.ProjectAddress)
	}
	if query.UserAddress != "" {
		where = append(where, "LOWER(p.issuer_address) = ?")
		args = append(args, query.UserAddress)
	}
	if query.DateFrom != "" {
		where = append(where, "p.created_at >= ?")
		args = append(args, query.DateFrom)
	}
	if query.DateTo != "" {
		where = append(where, "p.created_at <= ?")
		args = append(args, query.DateTo)
	}
	return where, args
}

func userQueryWhere(query models.AnalyticsListQuery) ([]string, []any) {
	where := []string{"1=1"}
	args := []any{}
	if query.Keyword != "" {
		where = append(where, "(LOWER(mp.address) LIKE ? OR LOWER(COALESCE(mp.display_name, '')) LIKE ?)")
		like := "%" + strings.ToLower(query.Keyword) + "%"
		args = append(args, like, like)
	}
	if query.Status != "" && query.Status != "all" {
		where = append(where, "mp.status = ?")
		args = append(args, query.Status)
	}
	if query.UserAddress != "" {
		where = append(where, "LOWER(mp.address) = ?")
		args = append(args, query.UserAddress)
	}
	if query.DateFrom != "" {
		where = append(where, "mp.created_at >= ?")
		args = append(args, query.DateFrom)
	}
	if query.DateTo != "" {
		where = append(where, "mp.created_at <= ?")
		args = append(args, query.DateTo)
	}
	return where, args
}

func transactionQueryWhere(query models.AnalyticsListQuery) ([]string, []any) {
	where := []string{"1=1"}
	args := []any{}
	if query.ProjectAddress != "" {
		where = append(where, "LOWER(ut.project_address) = ?")
		args = append(args, query.ProjectAddress)
	}
	if query.UserAddress != "" {
		where = append(where, "LOWER(ut.address) = ?")
		args = append(args, query.UserAddress)
	}
	if query.ActionType != "" {
		where = append(where, "ut.tx_type = ?")
		args = append(args, query.ActionType)
	}
	if query.Keyword != "" {
		where = append(where, "(LOWER(ut.tx_hash) LIKE ? OR LOWER(ut.address) LIKE ? OR LOWER(ut.project_address) LIKE ?)")
		like := "%" + strings.ToLower(query.Keyword) + "%"
		args = append(args, like, like, like)
	}
	if query.DateFrom != "" {
		where = append(where, "ut.block_time >= ?")
		args = append(args, query.DateFrom)
	}
	if query.DateTo != "" {
		where = append(where, "ut.block_time <= ?")
		args = append(args, query.DateTo)
	}
	return where, args
}

func sortOrder(value string) string {
	if strings.EqualFold(strings.TrimSpace(value), "asc") {
		return "asc"
	}
	return "desc"
}

func projectSortBy(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "created_at", "createdAt":
		return "created_at"
	case "volume", "volume_stable", "volumeStable":
		return "volume_stable"
	case "transactions", "transaction_count", "transactionCount":
		return "transaction_count"
	case "holders", "holder_count", "holderCount":
		return "holder_count"
	case "debt", "open_debt_stable", "openDebtStable":
		return "open_debt_stable"
	case "fdv":
		return "fdv"
	default:
		return "updated_at"
	}
}

func userSortBy(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "created_at", "createdAt":
		return "created_at"
	case "points", "point_balance", "pointBalance":
		return "point_balance"
	case "transactions", "transaction_count", "transactionCount":
		return "transaction_count"
	case "debt", "open_debt_stable", "openDebtStable":
		return "open_debt_stable"
	default:
		return "updated_at"
	}
}

func transactionSortBy(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "created_at", "createdAt":
		return "created_at"
	default:
		return "block_number"
	}
}

func projectOrderSQL(sort models.AnalyticsSort) string {
	return orderSQL(map[string]string{
		"updated_at":        "p.updated_at",
		"created_at":        "p.created_at",
		"volume_stable":     "COALESCE(tx.volume_stable, 0)",
		"transaction_count": "COALESCE(tx.tx_count, 0)",
		"holder_count":      "COALESCE(pos.holder_count, 0)",
		"open_debt_stable":  "COALESCE(pos.open_debt_stable, 0)",
		"fdv":               "COALESCE(pm.fdv, 0)",
	}, sort)
}

func userOrderSQL(sort models.AnalyticsSort) string {
	return orderSQL(map[string]string{
		"updated_at":        "mp.updated_at",
		"created_at":        "mp.created_at",
		"point_balance":     "COALESCE(points.point_balance, 0)",
		"transaction_count": "COALESCE(tx.tx_count, 0)",
		"open_debt_stable":  "COALESCE(pos.open_debt_stable, 0)",
	}, sort)
}

func transactionOrderSQL(sort models.AnalyticsSort) string {
	return orderSQL(map[string]string{
		"block_number": "ut.block_number",
		"created_at":   "ut.created_at",
	}, sort)
}

func orderSQL(allowed map[string]string, sort models.AnalyticsSort) string {
	column := allowed[sort.SortBy]
	if column == "" {
		for _, fallback := range []string{"updated_at", "block_number", "created_at"} {
			if value := allowed[fallback]; value != "" {
				column = value
				break
			}
		}
	}
	dir := "DESC"
	if sort.SortOrder == "asc" {
		dir = "ASC"
	}
	return fmt.Sprintf("%s %s", column, dir)
}

func normalizeTargetType(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "user", "member":
		return "user"
	case "project":
		return "project"
	default:
		return ""
	}
}

func normalizeTags(values []string) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, value := range values {
		tag := strings.TrimSpace(value)
		if tag == "" || len(tag) > 48 || seen[tag] {
			continue
		}
		seen[tag] = true
		out = append(out, tag)
		if len(out) >= 20 {
			break
		}
	}
	return out
}

func auditMetadataJSON(before, after *models.AdminTargetMetadata, reason string) string {
	payload := map[string]any{
		"reason": strings.TrimSpace(reason),
		"after":  after,
	}
	if before != nil {
		payload["before"] = before
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "{}"
	}
	return string(raw)
}
