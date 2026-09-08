package repositories

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"seedx-launchpad/backend/models"
)

type AdminRepository struct {
	store *Store
}

func NewAdminRepository(store *Store) *AdminRepository {
	return &AdminRepository{store: store}
}

func (r *AdminRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *AdminRepository) ListMultisigTransactions(contractAddress string, limit int, offset int) (*models.PagedResponse[models.MultisigTransactionItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 {
		limit = 30
	}
	if limit > 200 {
		limit = 200
	}
	if offset < 0 {
		offset = 0
	}
	contractAddress = strings.ToLower(strings.TrimSpace(contractAddress))
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM multisig_transactions WHERE contract_address = ?`, contractAddress).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT transaction_id, target_address, value_wei, calldata, approval_count, config_version, created_at_chain, executed, stale
		FROM multisig_transactions
		WHERE contract_address = ?
		ORDER BY transaction_id DESC
		LIMIT ? OFFSET ?
	`, contractAddress, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]models.MultisigTransactionItem, 0, limit)
	for rows.Next() {
		var item models.MultisigTransactionItem
		if err := rows.Scan(&item.ID, &item.Target, &item.Value, &item.Calldata, &item.ApprovalCount, &item.ConfigVersion, &item.CreatedAt, &item.Executed, &item.Stale); err != nil {
			return nil, err
		}
		item.ApprovedBy = []string{}
		approvalRows, err := r.store.DB().Query(`
			SELECT signer_address FROM multisig_approvals
			WHERE contract_address = ? AND transaction_id = ?
			ORDER BY block_number ASC, id ASC
		`, contractAddress, item.ID)
		if err != nil {
			return nil, err
		}
		for approvalRows.Next() {
			var signer string
			if err := approvalRows.Scan(&signer); err != nil {
				approvalRows.Close()
				return nil, err
			}
			item.ApprovedBy = append(item.ApprovedBy, strings.ToLower(signer))
		}
		if err := approvalRows.Err(); err != nil {
			approvalRows.Close()
			return nil, err
		}
		approvalRows.Close()
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

func (r *AdminRepository) PlatformRevenueTotals(multisigAddress string) (string, string, string, error) {
	if !r.IsAvailable() {
		return "", "", "", errors.New("mysql store unavailable")
	}
	multisigAddress = strings.ToLower(strings.TrimSpace(multisigAddress))
	var feeRaw, taxRaw sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT
			CAST(COALESCE(SUM(CASE WHEN revenue_type = 1 THEN CAST(amount_raw AS DECIMAL(65,0)) ELSE 0 END), 0) AS CHAR),
			CAST(COALESCE(SUM(CASE WHEN revenue_type = 2 THEN CAST(amount_raw AS DECIMAL(65,0)) ELSE 0 END), 0) AS CHAR)
		FROM platform_revenue_forwards
		WHERE multisig_address = ?
	`, multisigAddress).Scan(&feeRaw, &taxRaw); err != nil {
		return "", "", "", err
	}
	var creationFee sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT CAST(COALESCE(SUM(amount), 0) AS CHAR)
		FROM treasury_income_records
		WHERE source = 'project_creation_fee'
	`).Scan(&creationFee); err != nil {
		return "", "", "", err
	}
	return defaultStringRepo(feeRaw.String, "0"), defaultStringRepo(taxRaw.String, "0"), defaultStringRepo(creationFee.String, "0"), nil
}

func (r *AdminRepository) ListPlatformRevenueHistory(query models.PlatformRevenueHistoryQuery) (*models.PagedResponse[models.PlatformRevenueHistoryItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	limit, offset := query.Limit, query.Offset
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	recordTypes := query.RecordTypes
	if len(recordTypes) == 0 {
		recordTypes = []string{"claim", "batch", "forward"}
	}
	selects := make([]string, 0, len(recordTypes))
	args := make([]any, 0)
	for _, recordType := range recordTypes {
		where := []string{"multisig_address = ?"}
		branchArgs := []any{strings.ToLower(strings.TrimSpace(query.MultisigAddress))}
		if query.StartTime != "" {
			where = append(where, "block_time >= ?")
			branchArgs = append(branchArgs, query.StartTime)
		}
		if query.EndTime != "" {
			where = append(where, "block_time <= ?")
			branchArgs = append(branchArgs, query.EndTime)
		}
		if query.TxHash != "" {
			where = append(where, "tx_hash = ?")
			branchArgs = append(branchArgs, strings.ToLower(strings.TrimSpace(query.TxHash)))
		}
		switch recordType {
		case "claim":
			if query.RecipientAddress != "" {
				continue
			}
			if query.ProjectAddress != "" {
				where = append(where, "project_address = ?")
				branchArgs = append(branchArgs, strings.ToLower(strings.TrimSpace(query.ProjectAddress)))
			}
			if len(query.RevenueTypes) > 0 {
				placeholders := make([]string, len(query.RevenueTypes))
				for index, value := range query.RevenueTypes {
					placeholders[index] = "?"
					branchArgs = append(branchArgs, value)
				}
				where = append(where, "revenue_type IN ("+strings.Join(placeholders, ",")+")")
			}
			if query.Success != nil {
				where = append(where, "success = ?")
				branchArgs = append(branchArgs, *query.Success)
			}
			selects = append(selects, `SELECT id, 'claim' AS record_type, multisig_address, claim_index, project_address, '' AS token_address, '' AS recipient_address, revenue_type, '' AS amount_raw, success, result_data, 0 AS requested_claims, 0 AS successful_claims, 0 AS failed_claims, tx_hash, log_index, block_number, block_time, created_at FROM platform_revenue_claim_items WHERE `+strings.Join(where, " AND "))
		case "batch":
			if query.ProjectAddress != "" || len(query.RevenueTypes) > 0 || query.Success != nil || query.RecipientAddress != "" {
				continue
			}
			selects = append(selects, `SELECT id, 'batch' AS record_type, multisig_address, 0 AS claim_index, '' AS project_address, '' AS token_address, '' AS recipient_address, 0 AS revenue_type, '' AS amount_raw, NULL AS success, '' AS result_data, requested_claims, successful_claims, failed_claims, tx_hash, log_index, block_number, block_time, created_at FROM platform_revenue_claim_batches WHERE `+strings.Join(where, " AND "))
		case "forward":
			if query.Success != nil {
				continue
			}
			if query.ProjectAddress != "" {
				where = append(where, "project_address = ?")
				branchArgs = append(branchArgs, strings.ToLower(strings.TrimSpace(query.ProjectAddress)))
			}
			if query.RecipientAddress != "" {
				where = append(where, "recipient_address = ?")
				branchArgs = append(branchArgs, strings.ToLower(strings.TrimSpace(query.RecipientAddress)))
			}
			if len(query.RevenueTypes) > 0 {
				placeholders := make([]string, len(query.RevenueTypes))
				for index, value := range query.RevenueTypes {
					placeholders[index] = "?"
					branchArgs = append(branchArgs, value)
				}
				where = append(where, "revenue_type IN ("+strings.Join(placeholders, ",")+")")
			}
			selects = append(selects, `SELECT id, 'forward' AS record_type, multisig_address, 0 AS claim_index, project_address, token_address, recipient_address, revenue_type, amount_raw, NULL AS success, '' AS result_data, 0 AS requested_claims, 0 AS successful_claims, 0 AS failed_claims, tx_hash, log_index, block_number, block_time, created_at FROM platform_revenue_forwards WHERE `+strings.Join(where, " AND "))
		default:
			return nil, errors.New("invalid platform revenue record type")
		}
		args = append(args, branchArgs...)
	}
	if len(selects) == 0 {
		return models.NewPagedResponse([]models.PlatformRevenueHistoryItem{}, 0, limit, offset), nil
	}
	unionSQL := strings.Join(selects, " UNION ALL ")
	var total uint64
	if err := r.store.DB().QueryRow("SELECT COUNT(1) FROM ("+unionSQL+") revenue_history", args...).Scan(&total); err != nil {
		return nil, err
	}
	order := "DESC"
	if strings.EqualFold(strings.TrimSpace(query.SortOrder), "asc") {
		order = "ASC"
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query("SELECT * FROM ("+unionSQL+") revenue_history ORDER BY block_number "+order+", log_index "+order+", id "+order+" LIMIT ? OFFSET ?", pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]models.PlatformRevenueHistoryItem, 0, limit)
	for rows.Next() {
		var item models.PlatformRevenueHistoryItem
		var success sql.NullBool
		var blockTime, createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.RecordType, &item.MultisigAddress, &item.ClaimIndex, &item.ProjectAddress,
			&item.TokenAddress, &item.RecipientAddress, &item.RevenueTypeCode, &item.AmountRaw, &success,
			&item.ResultData, &item.RequestedClaims, &item.SuccessfulClaims, &item.FailedClaims, &item.TxHash,
			&item.LogIndex, &item.BlockNumber, &blockTime, &createdAt); err != nil {
			return nil, err
		}
		if success.Valid {
			value := success.Bool
			item.Success = &value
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

func (r *AdminRepository) ListPlatformConfigs() ([]models.PlatformConfigItem, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	rows, err := r.store.DB().Query(`
		SELECT config_key, CAST(config_value_json AS CHAR), version, effective_at, created_by, created_at
		FROM platform_configs
		ORDER BY config_key ASC, version DESC
		LIMIT 100
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []models.PlatformConfigItem
	for rows.Next() {
		var item models.PlatformConfigItem
		var effectiveAt, createdAt sql.NullTime
		if err := rows.Scan(
			&item.ConfigKey,
			&item.ConfigValueJSON,
			&item.Version,
			&effectiveAt,
			&item.CreatedBy,
			&createdAt,
		); err != nil {
			return nil, err
		}
		if effectiveAt.Valid {
			item.EffectiveAt = effectiveAt.Time.Format(timeLayout)
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *AdminRepository) GetLatestPlatformConfig(configKey string) (*models.PlatformConfigItem, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	configKey = strings.TrimSpace(configKey)
	var item models.PlatformConfigItem
	var effectiveAt, createdAt sql.NullTime
	err := r.store.DB().QueryRow(`
		SELECT config_key, CAST(config_value_json AS CHAR), version, effective_at, created_by, created_at
		FROM platform_configs
		WHERE config_key = ?
		ORDER BY version DESC
		LIMIT 1
	`, configKey).Scan(
		&item.ConfigKey,
		&item.ConfigValueJSON,
		&item.Version,
		&effectiveAt,
		&item.CreatedBy,
		&createdAt,
	)
	if err != nil {
		return nil, err
	}
	if effectiveAt.Valid {
		item.EffectiveAt = effectiveAt.Time.Format(timeLayout)
	}
	if createdAt.Valid {
		item.CreatedAt = createdAt.Time.Format(timeLayout)
	}
	return &item, nil
}

func (r *AdminRepository) UpsertPlatformConfig(req models.UpsertPlatformConfigRequest) (*models.PlatformConfigItem, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	effectiveAt := time.Now()
	if strings.TrimSpace(req.EffectiveAt) != "" {
		parsed, err := time.Parse(time.RFC3339, req.EffectiveAt)
		if err != nil {
			return nil, err
		}
		effectiveAt = parsed
	}

	var nextVersion int
	if err := r.store.DB().QueryRow(`
		SELECT COALESCE(MAX(version), 0) + 1
		FROM platform_configs
		WHERE config_key = ?
	`, req.ConfigKey).Scan(&nextVersion); err != nil {
		return nil, err
	}

	_, err := r.store.DB().Exec(`
		INSERT INTO platform_configs (config_key, config_value_json, version, effective_at, created_by)
		VALUES (?, CAST(? AS JSON), ?, ?, ?)
	`, req.ConfigKey, req.ConfigValueJSON, nextVersion, effectiveAt, req.CreatedBy)
	if err != nil {
		return nil, err
	}

	_, _ = r.store.DB().Exec(`
		INSERT INTO work_audit_logs (operator, action, target_type, target_id, before_json, after_json)
		VALUES (?, 'upsert_config', 'platform_config', ?, NULL, CAST(? AS JSON))
	`, req.CreatedBy, req.ConfigKey, req.ConfigValueJSON)

	return &models.PlatformConfigItem{
		ConfigKey:       req.ConfigKey,
		ConfigValueJSON: req.ConfigValueJSON,
		Version:         nextVersion,
		EffectiveAt:     effectiveAt.Format(time.RFC3339),
		CreatedBy:       req.CreatedBy,
		CreatedAt:       time.Now().Format(time.RFC3339),
	}, nil
}

func (r *AdminRepository) PublishPlatformAnnouncement(req models.PublishPlatformAnnouncementRequest) (*models.PublishPlatformAnnouncementResponse, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	approvedSigners := make([]string, 0, len(req.Approvals))
	for _, approval := range req.Approvals {
		approvedSigners = append(approvedSigners, strings.ToLower(strings.TrimSpace(approval.Signer)))
	}
	approvedJSON, _ := json.Marshal(approvedSigners)
	now := time.Now()
	tx, err := r.store.DB().Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`
		INSERT INTO platform_announcement_authorizations (
			authorization_digest, multisig_contract, config_version, threshold_required,
			approved_signers_json, deadline, operator_address
		) VALUES (?, ?, ?, ?, CAST(? AS JSON), ?, ?)
	`, req.AuthDigest, req.Policy.ContractAddress, req.Policy.ConfigVersion, req.Policy.Threshold,
		string(approvedJSON), time.Unix(req.Deadline, 0), req.Operator); err != nil {
		if isDuplicateKey(err) {
			return nil, errors.New("platform announcement authorization has already been used")
		}
		return nil, err
	}
	result, err := tx.Exec(`
		INSERT INTO messages (message_type, project_address, token_symbol, title, body, tx_hash, published_by, published_at)
		VALUES ('platform_announcement', NULL, NULL, ?, ?, NULL, ?, ?)
	`, req.Title, req.Body, req.PublishedBy, now)
	if err != nil {
		return nil, err
	}

	id, _ := result.LastInsertId()
	if _, err := tx.Exec(`
		UPDATE platform_announcement_authorizations SET message_id = ? WHERE authorization_digest = ?
	`, id, req.AuthDigest); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`
		INSERT INTO work_audit_logs (operator, action, target_type, target_id, before_json, after_json)
		VALUES (?, 'publish_announcement', 'message', ?, NULL, JSON_OBJECT('title', ?, 'body', ?, 'authorizationDigest', ?))
	`, req.Operator, strconv.FormatInt(id, 10), req.Title, req.Body, req.AuthDigest); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &models.PublishPlatformAnnouncementResponse{
		Published: true,
		Message: models.MessageItem{
			ID:          uint64(id),
			MessageType: "platform_announcement",
			Title:       req.Title,
			Body:        req.Body,
			PublishedBy: req.PublishedBy,
			PublishedAt: now.Format(time.RFC3339),
		},
	}, nil
}

func (r *AdminRepository) GetDiagnostics() ([]models.IndexerCheckpointItem, uint64, uint64, error) {
	if !r.IsAvailable() {
		return nil, 0, 0, errors.New("mysql store unavailable")
	}

	rows, err := r.store.DB().Query(`
		SELECT indexer_name, chain_id, contract_address, last_scanned_block, last_finalized_block, updated_at
		FROM indexer_checkpoints
		ORDER BY updated_at DESC, id DESC
		LIMIT 100
	`)
	if err != nil {
		return nil, 0, 0, err
	}
	defer rows.Close()

	items := []models.IndexerCheckpointItem{}
	for rows.Next() {
		var item models.IndexerCheckpointItem
		var updatedAt sql.NullTime
		if err := rows.Scan(
			&item.IndexerName,
			&item.ChainID,
			&item.ContractAddress,
			&item.LastScannedBlock,
			&item.LastFinalizedBlock,
			&updatedAt,
		); err != nil {
			return nil, 0, 0, err
		}
		item.ContractAddress = strings.ToLower(item.ContractAddress)
		if updatedAt.Valid {
			item.UpdatedAt = updatedAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, 0, err
	}

	var latestEvent sql.NullInt64
	_ = r.store.DB().QueryRow(`SELECT MAX(block_number) FROM chain_events`).Scan(&latestEvent)
	var latestSnapshot sql.NullInt64
	_ = r.store.DB().QueryRow(`SELECT MAX(block_number) FROM project_onchain_snapshots`).Scan(&latestSnapshot)

	return items, uint64FromNullInt(latestEvent), uint64FromNullInt(latestSnapshot), nil
}

func (r *AdminRepository) ListWorkerStatuses() ([]models.WorkerStatusItem, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	rows, err := r.store.DB().Query(`
		SELECT worker_name, chain_id, contract_address, latest_seen_block, last_scanned_block, block_lag, last_run_at, updated_at
		FROM worker_status
		ORDER BY worker_name ASC, contract_address ASC
		LIMIT 100
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []models.WorkerStatusItem{}
	for rows.Next() {
		var item models.WorkerStatusItem
		var lastRunAt, updatedAt sql.NullTime
		if err := rows.Scan(
			&item.WorkerName,
			&item.ChainID,
			&item.ContractAddress,
			&item.LatestSeenBlock,
			&item.LastScannedBlock,
			&item.BlockLag,
			&lastRunAt,
			&updatedAt,
		); err != nil {
			return nil, err
		}
		item.ContractAddress = strings.ToLower(item.ContractAddress)
		if lastRunAt.Valid {
			item.LastRunAt = lastRunAt.Time.Format(timeLayout)
		}
		if updatedAt.Valid {
			item.UpdatedAt = updatedAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *AdminRepository) ListAdminActionAuditLogs(actionType string, actor string, limit int, offset int) (*models.PagedResponse[models.AdminActionAuditLog], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	where := []string{"1=1"}
	args := []any{}
	if strings.TrimSpace(actionType) != "" {
		where = append(where, "action_type = ?")
		args = append(args, strings.TrimSpace(actionType))
	}
	if strings.TrimSpace(actor) != "" {
		where = append(where, "actor_address = ?")
		args = append(args, strings.ToLower(strings.TrimSpace(actor)))
	}
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM admin_action_audit_logs
		WHERE `+strings.Join(where, " AND ")+`
	`, args...).Scan(&total); err != nil {
		return nil, err
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT id, actor_address, action_type, target_type, COALESCE(target_id, ''), COALESCE(tx_hash, ''),
		       COALESCE(CAST(before_json AS CHAR), ''), COALESCE(CAST(after_json AS CHAR), ''),
		       COALESCE(reason, ''), COALESCE(request_id, ''), CAST(metadata_json AS CHAR), created_at
		FROM admin_action_audit_logs
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY id DESC
		LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.AdminActionAuditLog{}
	for rows.Next() {
		var item models.AdminActionAuditLog
		var createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.ActorAddress, &item.ActionType, &item.TargetType, &item.TargetID, &item.TxHash, &item.BeforeJSON, &item.AfterJSON, &item.Reason, &item.RequestID, &item.MetadataJSON, &createdAt); err != nil {
			return nil, err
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

func (r *AdminRepository) InsertAdminActionAuditLog(actor, actionType, targetType, targetID, txHash, metadataJSON string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	if strings.TrimSpace(metadataJSON) == "" {
		metadataJSON = "{}"
	}
	beforeJSON, afterJSON, reason, requestID := auditColumnsFromMetadata(metadataJSON)
	_, err := r.store.DB().Exec(`
		INSERT INTO admin_action_audit_logs (
			actor_address, action_type, target_type, target_id, tx_hash,
			before_json, after_json, reason, request_id, metadata_json
		)
		VALUES (?, ?, ?, ?, ?, CAST(NULLIF(?, '') AS JSON), CAST(NULLIF(?, '') AS JSON), ?, ?, CAST(? AS JSON))
	`, strings.ToLower(strings.TrimSpace(actor)), strings.TrimSpace(actionType), strings.TrimSpace(targetType),
		nullableString(strings.TrimSpace(targetID)), nullableString(strings.ToLower(strings.TrimSpace(txHash))),
		beforeJSON, afterJSON, nullableString(reason), nullableString(requestID), metadataJSON)
	if err == nil {
		_ = NewMarketRepository(r.store).InsertOperationLedger(models.OperationLedgerItem{
			ActorAddress: strings.ToLower(strings.TrimSpace(actor)),
			ActorRole:    strings.TrimSpace("admin"),
			Source:       "admin",
			Action:       strings.TrimSpace(actionType),
			TargetType:   strings.TrimSpace(targetType),
			TargetID:     strings.TrimSpace(targetID),
			TxHash:       strings.ToLower(strings.TrimSpace(txHash)),
			Status:       "success",
			MetadataJSON: metadataJSON,
		})
	}
	return err
}

func auditColumnsFromMetadata(metadataJSON string) (string, string, string, string) {
	var payload map[string]any
	if err := json.Unmarshal([]byte(metadataJSON), &payload); err != nil {
		return "", "", "", ""
	}
	return jsonString(payload["before"]), jsonString(payload["after"]), stringFromJSONValue(payload["reason"]), stringFromJSONValue(payload["requestId"])
}

func jsonString(value any) string {
	if value == nil {
		return ""
	}
	bytes, err := json.Marshal(value)
	if err != nil || string(bytes) == "null" {
		return ""
	}
	return string(bytes)
}

func stringFromJSONValue(value any) string {
	if value == nil {
		return ""
	}
	if str, ok := value.(string); ok {
		return strings.TrimSpace(str)
	}
	return strings.TrimSpace(jsonString(value))
}

func (r *AdminRepository) ListAdminRoles(limit int, offset int) (*models.PagedResponse[models.AdminRoleItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM admin_roles`).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT r.role_key, r.role_name, COALESCE(r.description, ''), r.created_at,
		       p.permission_key, COALESCE(p.description, '')
		FROM (
			SELECT *
			FROM admin_roles
			ORDER BY role_key ASC
			LIMIT ? OFFSET ?
		) r
		LEFT JOIN admin_role_permissions rp ON rp.role_key = r.role_key
		LEFT JOIN admin_permissions p ON p.permission_key = rp.permission_key
		ORDER BY r.role_key ASC, p.permission_key ASC
	`, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	byRole := map[string]*models.AdminRoleItem{}
	order := []string{}
	for rows.Next() {
		var roleKey, roleName, description string
		var createdAt sql.NullTime
		var permissionKey, permissionDescription sql.NullString
		if err := rows.Scan(&roleKey, &roleName, &description, &createdAt, &permissionKey, &permissionDescription); err != nil {
			return nil, err
		}
		item, ok := byRole[roleKey]
		if !ok {
			item = &models.AdminRoleItem{
				RoleKey:     roleKey,
				RoleName:    roleName,
				Description: description,
				Permissions: []models.AdminPermissionItem{},
			}
			if createdAt.Valid {
				item.CreatedAt = createdAt.Time.Format(timeLayout)
			}
			byRole[roleKey] = item
			order = append(order, roleKey)
		}
		if permissionKey.Valid && strings.TrimSpace(permissionKey.String) != "" {
			item.Permissions = append(item.Permissions, models.AdminPermissionItem{
				PermissionKey: permissionKey.String,
				Description:   permissionDescription.String,
			})
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]models.AdminRoleItem, 0, len(order))
	for _, key := range order {
		out = append(out, *byRole[key])
	}
	return models.NewPagedResponse(out, total, limit, offset), nil
}

func (r *AdminRepository) ListAdminRoleBindings(address string, limit int, offset int) (*models.PagedResponse[models.AdminRoleBindingItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	where := []string{"1=1"}
	args := []any{}
	address = strings.ToLower(strings.TrimSpace(address))
	if address != "" {
		where = append(where, "b.admin_address = ?")
		args = append(args, address)
	}
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM admin_role_bindings b
		WHERE `+strings.Join(where, " AND ")+`
	`, args...).Scan(&total); err != nil {
		return nil, err
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT b.admin_address, b.role_key, r.role_name, COALESCE(b.granted_by, ''), b.created_at
		FROM admin_role_bindings b
		JOIN admin_roles r ON r.role_key = b.role_key
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY b.admin_address ASC, b.role_key ASC
		LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []models.AdminRoleBindingItem{}
	for rows.Next() {
		var item models.AdminRoleBindingItem
		var createdAt sql.NullTime
		if err := rows.Scan(&item.AdminAddress, &item.RoleKey, &item.RoleName, &item.GrantedBy, &createdAt); err != nil {
			return nil, err
		}
		item.AdminAddress = strings.ToLower(item.AdminAddress)
		item.GrantedBy = strings.ToLower(item.GrantedBy)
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

func (r *AdminRepository) UpsertAdminRoleBinding(address string, roleKey string, grantedBy string) (*models.AdminRoleBindingItem, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	address = strings.ToLower(strings.TrimSpace(address))
	roleKey = strings.TrimSpace(roleKey)
	grantedBy = strings.ToLower(strings.TrimSpace(grantedBy))
	tx, err := r.store.DB().Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var roleName string
	if err := tx.QueryRow(`SELECT role_name FROM admin_roles WHERE role_key = ?`, roleKey).Scan(&roleName); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errors.New("roleKey does not exist")
		}
		return nil, err
	}
	_, err = tx.Exec(`
		INSERT INTO admin_role_bindings (admin_address, role_key, granted_by)
		VALUES (?, ?, ?)
		ON DUPLICATE KEY UPDATE granted_by = VALUES(granted_by)
	`, address, roleKey, nullableAddress(grantedBy))
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`
		UPDATE sessions
		SET revoked_at = CURRENT_TIMESTAMP(3)
		WHERE address = ? AND revoked_at IS NULL
	`, address); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	_ = r.InsertAdminActionAuditLog(grantedBy, "admin_role_bind", "admin_role_binding", address+":"+roleKey, "", `{"roleKey":"`+roleKey+`"}`)
	page, err := r.ListAdminRoleBindings(address, 200, 0)
	if err != nil {
		return nil, err
	}
	for _, item := range page.Items {
		if item.RoleKey == roleKey {
			return &item, nil
		}
	}
	return &models.AdminRoleBindingItem{AdminAddress: address, RoleKey: roleKey, RoleName: roleName, GrantedBy: grantedBy}, nil
}

func (r *AdminRepository) DeleteAdminRoleBinding(address string, roleKey string, revokedBy string) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	address = strings.ToLower(strings.TrimSpace(address))
	roleKey = strings.TrimSpace(roleKey)
	tx, err := r.store.DB().Begin()
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	if roleKey == "super_admin" {
		rows, err := tx.Query(`SELECT admin_address FROM admin_role_bindings WHERE role_key = 'super_admin' FOR UPDATE`)
		if err != nil {
			return false, err
		}
		count := 0
		for rows.Next() {
			var ignored string
			if err := rows.Scan(&ignored); err != nil {
				_ = rows.Close()
				return false, err
			}
			count++
		}
		if err := rows.Close(); err != nil {
			return false, err
		}
		if count <= 1 {
			return false, errors.New("cannot revoke the last super_admin binding")
		}
	}
	result, err := tx.Exec(`DELETE FROM admin_role_bindings WHERE admin_address = ? AND role_key = ?`, address, roleKey)
	if err != nil {
		return false, err
	}
	affected, _ := result.RowsAffected()
	if affected > 0 {
		if _, err := tx.Exec(`
			UPDATE sessions
			SET revoked_at = CURRENT_TIMESTAMP(3)
			WHERE address = ? AND revoked_at IS NULL
		`, address); err != nil {
			return false, err
		}
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	if affected > 0 {
		_ = r.InsertAdminActionAuditLog(revokedBy, "admin_role_revoke", "admin_role_binding", address+":"+roleKey, "", `{"roleKey":"`+roleKey+`"}`)
	}
	return affected > 0, nil
}

func (r *AdminRepository) ListTreasuryIncomeRecords(projectAddress, source string, limit int, offset int) (*models.PagedResponse[models.TreasuryIncomeRecord], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	where := []string{"1=1"}
	args := []any{}
	if strings.TrimSpace(projectAddress) != "" {
		where = append(where, "project_address = ?")
		args = append(args, strings.ToLower(strings.TrimSpace(projectAddress)))
	}
	if strings.TrimSpace(source) != "" {
		where = append(where, "source = ?")
		args = append(args, strings.TrimSpace(source))
	}
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM treasury_income_records
		WHERE `+strings.Join(where, " AND ")+`
	`, args...).Scan(&total); err != nil {
		return nil, err
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT id, income_id, COALESCE(project_address, ''), token_address, amount, source, source_code,
		       COALESCE(payer_address, ''), COALESCE(payout_address, ''),
		       COALESCE(income_reference, ''), tx_hash, block_number, block_time, created_at
		FROM treasury_income_records
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY block_number DESC, id DESC
		LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.TreasuryIncomeRecord{}
	for rows.Next() {
		var item models.TreasuryIncomeRecord
		var blockTime, createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.IncomeID, &item.ProjectAddress, &item.TokenAddress, &item.Amount,
			&item.Source, &item.SourceCode, &item.PayerAddress, &item.PayoutAddress, &item.IncomeReference, &item.TxHash, &item.BlockNumber, &blockTime, &createdAt); err != nil {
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

func (r *AdminRepository) HasPermission(address string, permission string) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	address = strings.ToLower(strings.TrimSpace(address))
	permission = strings.TrimSpace(permission)
	if address == "" || permission == "" {
		return false, nil
	}
	var count int
	err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM admin_role_bindings b
		JOIN admin_role_permissions rp ON rp.role_key = b.role_key
		WHERE b.admin_address = ? AND rp.permission_key = ?
	`, address, permission).Scan(&count)
	return count > 0, err
}

func (r *AdminRepository) CountRoleBindings() (int, error) {
	if !r.IsAvailable() {
		return 0, errors.New("mysql store unavailable")
	}
	var count int
	err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM admin_role_bindings`).Scan(&count)
	return count, err
}

func uint64FromNullInt(value sql.NullInt64) uint64 {
	if !value.Valid || value.Int64 < 0 {
		return 0
	}
	return uint64(value.Int64)
}
