package repositories

import (
	"database/sql"
	"errors"
	"strconv"
	"strings"
	"time"

	"seedx-launchpad/backend/internal/timeutil"
	"seedx-launchpad/backend/models"
)

type GraylistRepository struct {
	store *Store
}

func NewGraylistRepository(store *Store) *GraylistRepository {
	return &GraylistRepository{store: store}
}

func (r *GraylistRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

// Upsert 添加或更新灰名单/黑名单
func (r *GraylistRepository) Upsert(req models.GraylistUpsertRequest, operator string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	addr := strings.ToLower(strings.TrimSpace(req.ProjectAddress))
	level := strings.TrimSpace(req.Level)
	if level != "gray" && level != "black" {
		level = "gray"
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO project_graylist (project_address, level, reason, judgment_rule, added_by)
		VALUES (?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			level = VALUES(level),
			reason = VALUES(reason),
			judgment_rule = VALUES(judgment_rule),
			added_by = VALUES(added_by),
			updated_at = CURRENT_TIMESTAMP(3)
	`, addr, level, req.Reason, req.JudgmentRule, strings.ToLower(operator))
	return err
}

// Remove 移除灰名单记录
func (r *GraylistRepository) Remove(projectAddress string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`DELETE FROM project_graylist WHERE project_address = ?`,
		strings.ToLower(strings.TrimSpace(projectAddress)))
	return err
}

// Get 查询单个项目灰名单状态
func (r *GraylistRepository) Get(projectAddress string) (*models.ProjectGraylist, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	row := r.store.DB().QueryRow(`
		SELECT id, project_address, level, reason, judgment_rule, added_by, created_at, updated_at
		FROM project_graylist WHERE project_address = ?
	`, strings.ToLower(strings.TrimSpace(projectAddress)))
	var item models.ProjectGraylist
	err := row.Scan(&item.ID, &item.ProjectAddress, &item.Level, &item.Reason,
		&item.JudgmentRule, &item.AddedBy, &item.CreatedAt, &item.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// List 列出所有灰名单/黑名单项目
func (r *GraylistRepository) List(level string, limit int, offset int) (*models.PagedResponse[models.ProjectGraylist], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	query := `SELECT id, project_address, level, reason, judgment_rule, added_by, created_at, updated_at FROM project_graylist`
	countQuery := `SELECT COUNT(1) FROM project_graylist`
	var args []interface{}
	if level = strings.TrimSpace(level); level != "" {
		query += ` WHERE level = ?`
		countQuery += ` WHERE level = ?`
		args = append(args, level)
	}
	var total uint64
	if err := r.store.DB().QueryRow(countQuery, args...).Scan(&total); err != nil {
		return nil, err
	}
	query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`
	pageArgs := append(append([]interface{}{}, args...), limit, offset)
	rows, err := r.store.DB().Query(query, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []models.ProjectGraylist
	for rows.Next() {
		var item models.ProjectGraylist
		if err := rows.Scan(&item.ID, &item.ProjectAddress, &item.Level, &item.Reason,
			&item.JudgmentRule, &item.AddedBy, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

// InsertConfigAuditLog 写入配置变更审计日志
func (r *GraylistRepository) InsertConfigAuditLog(paramKey, oldValue, newValue, operator string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO config_audit_logs (param_key, old_value, new_value, operator_address)
		VALUES (?, ?, ?, ?)
	`, paramKey, oldValue, newValue, strings.ToLower(operator))
	return err
}

// ListConfigAuditLogs 查询配置变更审计日志
func (r *GraylistRepository) ListConfigAuditLogs(paramKey string, limit int, offset int) (*models.PagedResponse[models.ConfigAuditLog], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	query := `SELECT id, param_key, COALESCE(old_value,''), new_value, operator_address, created_at FROM config_audit_logs`
	countQuery := `SELECT COUNT(1) FROM config_audit_logs`
	var args []interface{}
	if paramKey = strings.TrimSpace(paramKey); paramKey != "" {
		query += ` WHERE param_key = ?`
		countQuery += ` WHERE param_key = ?`
		args = append(args, paramKey)
	}
	var total uint64
	if err := r.store.DB().QueryRow(countQuery, args...).Scan(&total); err != nil {
		return nil, err
	}
	query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`
	pageArgs := append(append([]interface{}{}, args...), limit, offset)
	rows, err := r.store.DB().Query(query, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []models.ConfigAuditLog
	for rows.Next() {
		var item models.ConfigAuditLog
		if err := rows.Scan(&item.ID, &item.ParamKey, &item.OldValue, &item.NewValue, &item.OperatorAddress, &item.CreatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

// InsertGraduationAnnouncement 记录毕业预告
func (r *GraylistRepository) InsertGraduationAnnouncement(projectAddress, txHash string, announceTime string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		INSERT IGNORE INTO graduation_announcements (project_address, announce_tx_hash, announce_time, status)
		VALUES (?, ?, ?, 'announced')
	`, strings.ToLower(projectAddress), strings.ToLower(txHash), announceTime)
	return err
}

func (r *GraylistRepository) InsertGraduationAnnouncementFromEvent(event models.IndexedChainEvent) error {
	announceUnix, _ := strconv.ParseInt(stringFromPayload(event.RawJSON, "announceTime"), 10, 64)
	executableUnix, _ := strconv.ParseInt(stringFromPayload(event.RawJSON, "executableAt"), 10, 64)
	var announceTime interface{} = event.BlockTime
	if announceUnix > 0 {
		announceTime = timeutil.InBeijing(time.Unix(announceUnix, 0))
	}
	var executableAt interface{}
	if executableUnix > 0 {
		executableAt = timeutil.InBeijing(time.Unix(executableUnix, 0))
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO graduation_announcements (
			project_address, announce_tx_hash, announce_time, executable_at, rolling_volume, turnover_rate_bps, status
		) VALUES (?, ?, ?, ?, ?, ?, 'announced')
		ON DUPLICATE KEY UPDATE executable_at = VALUES(executable_at), rolling_volume = VALUES(rolling_volume), turnover_rate_bps = VALUES(turnover_rate_bps)
	`, strings.ToLower(event.ProjectAddress), strings.ToLower(event.TxHash), announceTime, executableAt,
		decimalFromStableString(stringFromPayload(event.RawJSON, "volume30d")), stringFromPayload(event.RawJSON, "turnoverRate"))
	return err
}

// UpdateGraduationExecution 更新毕业执行记录
func (r *GraylistRepository) UpdateGraduationExecution(projectAddress, txHash, executeTime, price, rCash string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		UPDATE graduation_announcements
		SET execute_tx_hash = ?, execute_time = ?, graduation_price = ?, r_cash_migrated = ?, status = 'executed'
		WHERE project_address = ? AND status = 'announced'
		ORDER BY id DESC LIMIT 1
	`, strings.ToLower(txHash), executeTime, price, rCash, strings.ToLower(projectAddress))
	return err
}

func (r *GraylistRepository) UpdateGraduationExecutionFromEvent(event models.IndexedChainEvent, price string) error {
	_, err := r.store.DB().Exec(`
		UPDATE graduation_announcements
		SET execute_tx_hash = ?, execute_time = ?, graduation_price = ?, r_cash_migrated = ?,
			graduated_pool_id = ?, pledged_burned = ?, status = 'executed'
		WHERE project_address = ? AND status = 'announced'
		ORDER BY id DESC LIMIT 1
	`, strings.ToLower(event.TxHash), event.BlockTime, price,
		decimalFromStableString(stringFromPayload(event.RawJSON, "migratedCash")), strings.ToLower(stringFromPayload(event.RawJSON, "poolId")),
		decimalFromWeiString(stringFromPayload(event.RawJSON, "pledgedBurned")), strings.ToLower(event.ProjectAddress))
	return err
}

func (r *GraylistRepository) ListGraduationAnnouncements(projectAddress string, limit int) ([]models.GraduationAnnouncement, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	rows, err := r.store.DB().Query(`
		SELECT id, project_address, announce_tx_hash, announce_time, executable_at, rolling_volume, turnover_rate_bps,
		       execute_tx_hash, execute_time, graduation_price, r_cash_migrated, graduated_pool_id, pledged_burned, status, created_at
		FROM graduation_announcements
		WHERE project_address = ?
		ORDER BY id DESC
		LIMIT ?
	`, projectAddress, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []models.GraduationAnnouncement{}
	for rows.Next() {
		var item models.GraduationAnnouncement
		var executeTxHash sql.NullString
		var executeTime sql.NullTime
		var executableAt sql.NullTime
		var graduationPrice sql.NullString
		var rCashMigrated sql.NullString
		var graduatedPoolID sql.NullString
		if err := rows.Scan(
			&item.ID,
			&item.ProjectAddress,
			&item.AnnounceTxHash,
			&item.AnnounceTime,
			&executableAt,
			&item.RollingVolume,
			&item.TurnoverRateBps,
			&executeTxHash,
			&executeTime,
			&graduationPrice,
			&rCashMigrated,
			&graduatedPoolID,
			&item.PledgedBurned,
			&item.Status,
			&item.CreatedAt,
		); err != nil {
			return nil, err
		}
		item.ProjectAddress = strings.ToLower(item.ProjectAddress)
		item.AnnounceTxHash = strings.ToLower(item.AnnounceTxHash)
		item.AnnounceTime = timeutil.InBeijing(item.AnnounceTime)
		item.CreatedAt = timeutil.InBeijing(item.CreatedAt)
		if executableAt.Valid {
			value := timeutil.InBeijing(executableAt.Time)
			item.ExecutableAt = &value
		}
		if executeTxHash.Valid {
			value := strings.ToLower(executeTxHash.String)
			item.ExecuteTxHash = &value
		}
		if executeTime.Valid {
			value := timeutil.InBeijing(executeTime.Time)
			item.ExecuteTime = &value
		}
		if graduationPrice.Valid {
			value := graduationPrice.String
			item.GraduationPrice = &value
		}
		if rCashMigrated.Valid {
			value := rCashMigrated.String
			item.RCashMigrated = &value
		}
		if graduatedPoolID.Valid {
			value := strings.ToLower(graduatedPoolID.String)
			item.GraduatedPoolID = &value
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *GraylistRepository) GetExternalPoolPosition(projectAddress string) (*models.ExternalPoolPosition, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	item := &models.ExternalPoolPosition{}
	err := r.store.DB().QueryRow(`
		SELECT project_address, adapter_address, pool_id, token_id, stable_amount, stable_used, stable_dust,
		       sqrt_price_x96, tick_lower, tick_upper, tx_hash, block_number, block_time
		FROM external_pool_positions
		WHERE project_address = ?
		ORDER BY block_number DESC LIMIT 1
	`, strings.ToLower(strings.TrimSpace(projectAddress))).Scan(
		&item.ProjectAddress, &item.AdapterAddress, &item.PoolID, &item.TokenID, &item.StableAmount, &item.StableUsed, &item.StableDust,
		&item.SqrtPriceX96, &item.TickLower, &item.TickUpper, &item.TxHash, &item.BlockNumber, &item.BlockTime,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	item.ProjectAddress = strings.ToLower(item.ProjectAddress)
	item.AdapterAddress = strings.ToLower(item.AdapterAddress)
	item.PoolID = strings.ToLower(item.PoolID)
	item.TxHash = strings.ToLower(item.TxHash)
	item.BlockTime = timeutil.InBeijing(item.BlockTime)
	return item, nil
}

// InsertLPFeeDistribution 记录LP手续费分配
func (r *GraylistRepository) InsertLPFeeDistribution(projectAddress, txHash, stable, token, node, creator, platform string, blockNumber uint64, blockTime string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		INSERT IGNORE INTO lp_fee_distributions (project_address, tx_hash, stable_amount, token_amount, node_share, creator_share, platform_share, block_number, block_time)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, strings.ToLower(projectAddress), strings.ToLower(txHash), stable, token, node, creator, platform, blockNumber, blockTime)
	return err
}
