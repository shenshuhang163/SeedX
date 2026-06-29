package repositories

import (
	"database/sql"
	"errors"
	"strings"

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
func (r *GraylistRepository) List(level string) ([]models.ProjectGraylist, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	query := `SELECT id, project_address, level, reason, judgment_rule, added_by, created_at, updated_at FROM project_graylist`
	var args []interface{}
	if level = strings.TrimSpace(level); level != "" {
		query += ` WHERE level = ?`
		args = append(args, level)
	}
	query += ` ORDER BY created_at DESC`
	rows, err := r.store.DB().Query(query, args...)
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
	return items, rows.Err()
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
func (r *GraylistRepository) ListConfigAuditLogs(paramKey string, limit int) ([]models.ConfigAuditLog, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	query := `SELECT id, param_key, COALESCE(old_value,''), new_value, operator_address, created_at FROM config_audit_logs`
	var args []interface{}
	if paramKey = strings.TrimSpace(paramKey); paramKey != "" {
		query += ` WHERE param_key = ?`
		args = append(args, paramKey)
	}
	query += ` ORDER BY created_at DESC LIMIT ?`
	args = append(args, limit)
	rows, err := r.store.DB().Query(query, args...)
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
	return items, rows.Err()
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

func (r *GraylistRepository) ListGraduationAnnouncements(projectAddress string, limit int) ([]models.GraduationAnnouncement, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	rows, err := r.store.DB().Query(`
		SELECT id, project_address, announce_tx_hash, announce_time,
		       execute_tx_hash, execute_time, graduation_price, r_cash_migrated, status, created_at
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
		var graduationPrice sql.NullString
		var rCashMigrated sql.NullString
		if err := rows.Scan(
			&item.ID,
			&item.ProjectAddress,
			&item.AnnounceTxHash,
			&item.AnnounceTime,
			&executeTxHash,
			&executeTime,
			&graduationPrice,
			&rCashMigrated,
			&item.Status,
			&item.CreatedAt,
		); err != nil {
			return nil, err
		}
		item.ProjectAddress = strings.ToLower(item.ProjectAddress)
		item.AnnounceTxHash = strings.ToLower(item.AnnounceTxHash)
		if executeTxHash.Valid {
			value := strings.ToLower(executeTxHash.String)
			item.ExecuteTxHash = &value
		}
		if executeTime.Valid {
			value := executeTime.Time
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
		items = append(items, item)
	}
	return items, rows.Err()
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
