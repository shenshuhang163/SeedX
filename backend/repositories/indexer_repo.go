package repositories

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strconv"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/go-sql-driver/mysql"

	"seedx-launchpad/backend/models"
)

type IndexerRepository struct {
	store *Store
}

func NewIndexerRepository(store *Store) *IndexerRepository {
	return &IndexerRepository{store: store}
}

func (r *IndexerRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *IndexerRepository) ListProjectAddresses() ([]string, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	rows, err := r.store.DB().Query(`SELECT project_address FROM projects ORDER BY id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var addresses []string
	for rows.Next() {
		var address string
		if err := rows.Scan(&address); err != nil {
			return nil, err
		}
		addresses = append(addresses, strings.ToLower(address))
	}
	return addresses, rows.Err()
}

func (r *IndexerRepository) ListProjectAddressesDueForRefresh(activeInterval, idleInterval time.Duration, limit int) ([]string, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if activeInterval <= 0 {
		activeInterval = 30 * time.Second
	}
	if idleInterval < activeInterval {
		idleInterval = 5 * time.Minute
	}
	if limit <= 0 {
		limit = 200
	}
	rows, err := r.store.DB().Query(`
		SELECT p.project_address
		FROM projects p
		LEFT JOIN project_runtime_summaries prs ON prs.project_address = p.project_address
		WHERE prs.updated_at IS NULL
		   OR TIMESTAMPDIFF(SECOND, prs.updated_at, CURRENT_TIMESTAMP(3)) >=
		      CASE
		        WHEN LOWER(p.state) IN ('node_sale', 'trading', 'graduation_announced') THEN ?
		        ELSE ?
		      END
		ORDER BY prs.updated_at IS NULL DESC, prs.updated_at ASC, p.id ASC
		LIMIT ?
	`, int(activeInterval/time.Second), int(idleInterval/time.Second), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	addresses := make([]string, 0, limit)
	for rows.Next() {
		var address string
		if err := rows.Scan(&address); err != nil {
			return nil, err
		}
		addresses = append(addresses, strings.ToLower(strings.TrimSpace(address)))
	}
	return addresses, rows.Err()
}

func (r *IndexerRepository) GetCheckpoint(indexerName string, chainID int64, contractAddress string) (uint64, error) {
	if !r.IsAvailable() {
		return 0, errors.New("mysql store unavailable")
	}
	contractAddress = strings.ToLower(strings.TrimSpace(contractAddress))
	var block sql.NullInt64
	err := r.store.DB().QueryRow(`
		SELECT last_scanned_block
		FROM indexer_checkpoints
		WHERE indexer_name = ? AND chain_id = ? AND contract_address = ?
	`, indexerName, chainID, contractAddress).Scan(&block)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	if !block.Valid || block.Int64 < 0 {
		return 0, nil
	}
	return uint64(block.Int64), nil
}

func (r *IndexerRepository) SaveCheckpoint(indexerName string, chainID int64, contractAddress string, blockNumber uint64) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	contractAddress = strings.ToLower(strings.TrimSpace(contractAddress))
	_, err := r.store.DB().Exec(`
		INSERT INTO indexer_checkpoints (indexer_name, chain_id, contract_address, last_scanned_block, last_finalized_block)
		VALUES (?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			last_scanned_block = VALUES(last_scanned_block),
			last_finalized_block = VALUES(last_finalized_block),
			updated_at = CURRENT_TIMESTAMP(3)
	`, indexerName, chainID, contractAddress, blockNumber, blockNumber)
	return err
}

func (r *IndexerRepository) EnsureCheckpoint(indexerName string, chainID int64, contractAddress string, blockNumber uint64) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	contractAddress = strings.ToLower(strings.TrimSpace(contractAddress))
	_, err := r.store.DB().Exec(`
		INSERT IGNORE INTO indexer_checkpoints (
			indexer_name, chain_id, contract_address, last_scanned_block, last_finalized_block
		) VALUES (?, ?, ?, ?, ?)
	`, indexerName, chainID, contractAddress, blockNumber, blockNumber)
	return err
}

func (r *IndexerRepository) SaveScanProgressBatch(indexerName, workerName string, chainID int64, contractAddresses []string, latestSeenBlock, lastScannedBlock uint64, lastRunAt time.Time) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	addresses := make([]string, 0, len(contractAddresses))
	seen := map[string]bool{}
	for _, address := range contractAddresses {
		address = strings.ToLower(strings.TrimSpace(address))
		if address == "" || seen[address] {
			continue
		}
		seen[address] = true
		addresses = append(addresses, address)
	}
	if len(addresses) == 0 {
		return nil
	}
	if strings.TrimSpace(indexerName) == "" {
		indexerName = "bsc_event_indexer"
	}
	if strings.TrimSpace(workerName) == "" {
		workerName = "event_indexer"
	}
	tx, err := r.store.DB().Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	checkpointValues := make([]string, 0, len(addresses))
	checkpointArgs := make([]interface{}, 0, len(addresses)*5)
	statusValues := make([]string, 0, len(addresses))
	statusArgs := make([]interface{}, 0, len(addresses)*7)
	lag := uint64(0)
	if latestSeenBlock > lastScannedBlock {
		lag = latestSeenBlock - lastScannedBlock
	}
	for _, address := range addresses {
		checkpointValues = append(checkpointValues, "(?, ?, ?, ?, ?)")
		checkpointArgs = append(checkpointArgs, indexerName, chainID, address, lastScannedBlock, lastScannedBlock)
		statusValues = append(statusValues, "(?, ?, ?, ?, ?, ?, ?)")
		statusArgs = append(statusArgs, workerName, chainID, address, latestSeenBlock, lastScannedBlock, lag, lastRunAt)
	}
	if _, err := tx.Exec(`
		INSERT INTO indexer_checkpoints (
			indexer_name, chain_id, contract_address, last_scanned_block, last_finalized_block
		) VALUES `+strings.Join(checkpointValues, ",")+`
		ON DUPLICATE KEY UPDATE
			last_scanned_block = VALUES(last_scanned_block),
			last_finalized_block = VALUES(last_finalized_block),
			updated_at = CURRENT_TIMESTAMP(3)
	`, checkpointArgs...); err != nil {
		return err
	}
	if _, err := tx.Exec(`
		INSERT INTO worker_status (
			worker_name, chain_id, contract_address, latest_seen_block, last_scanned_block, block_lag, last_run_at
		) VALUES `+strings.Join(statusValues, ",")+`
		ON DUPLICATE KEY UPDATE
			latest_seen_block = VALUES(latest_seen_block),
			last_scanned_block = VALUES(last_scanned_block),
			block_lag = VALUES(block_lag),
			last_run_at = VALUES(last_run_at),
			updated_at = CURRENT_TIMESTAMP(3)
	`, statusArgs...); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *IndexerRepository) SaveWorkerStatus(workerName string, chainID int64, contractAddress string, latestSeenBlock, lastScannedBlock, blockLag uint64, lastRunAt time.Time) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	workerName = strings.TrimSpace(workerName)
	contractAddress = strings.ToLower(strings.TrimSpace(contractAddress))
	if workerName == "" {
		workerName = "event_indexer"
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO worker_status (
			worker_name, chain_id, contract_address, latest_seen_block, last_scanned_block, block_lag, last_run_at
		)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			latest_seen_block = VALUES(latest_seen_block),
			last_scanned_block = VALUES(last_scanned_block),
			block_lag = VALUES(block_lag),
			last_run_at = VALUES(last_run_at),
			updated_at = CURRENT_TIMESTAMP(3)
	`, workerName, chainID, contractAddress, latestSeenBlock, lastScannedBlock, blockLag, lastRunAt)
	return err
}

func (r *IndexerRepository) SaveWorkerRunHistory(workerName string, chainID int64, contractAddress string, startedAt, finishedAt time.Time, status string, latestSeenBlock, lastScannedBlock, eventsIndexed uint64, errorMessage string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	workerName = strings.TrimSpace(workerName)
	if workerName == "" {
		workerName = "event_indexer"
	}
	contractAddress = strings.ToLower(strings.TrimSpace(contractAddress))
	if contractAddress == "" {
		contractAddress = "0x0000000000000000000000000000000000000000"
	}
	status = strings.TrimSpace(status)
	if status == "" {
		status = "success"
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO worker_run_history (
			worker_name, chain_id, contract_address, started_at, finished_at, status,
			latest_seen_block, last_scanned_block, events_indexed, error_message
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, workerName, chainID, contractAddress, startedAt, finishedAt, status, latestSeenBlock, lastScannedBlock, eventsIndexed, nullableString(errorMessage))
	return err
}

func (r *IndexerRepository) UpsertProjectFromCreatedEvent(event models.IndexedChainEvent) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	if event.EventName != "ProjectCreated" || event.ProjectAddress == "" {
		return nil
	}

	var payload struct {
		ProjectAddress string `json:"projectAddress"`
		Issuer         string `json:"issuer"`
		TokenName      string `json:"tokenName"`
		TokenSymbol    string `json:"tokenSymbol"`
		ScaleTier      string `json:"scaleTier"`
	}
	_ = json.Unmarshal([]byte(event.RawJSON), &payload)
	if payload.ProjectAddress == "" {
		payload.ProjectAddress = event.ProjectAddress
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO projects (
			project_address, protocol_version, token_name, token_symbol, issuer_address, scale_tier, state,
			platform_payout_addr, created_tx_hash, created_block, created_at
		)
		VALUES (?, 'seedx_0627_v2', ?, ?, ?, ?, 'node_sale', '', ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			token_name = COALESCE(NULLIF(VALUES(token_name), ''), token_name),
			token_symbol = COALESCE(NULLIF(VALUES(token_symbol), ''), token_symbol),
			issuer_address = COALESCE(NULLIF(VALUES(issuer_address), ''), issuer_address),
			scale_tier = COALESCE(NULLIF(VALUES(scale_tier), ''), scale_tier),
			created_tx_hash = COALESCE(created_tx_hash, VALUES(created_tx_hash)),
			created_block = COALESCE(created_block, VALUES(created_block)),
			updated_at = CURRENT_TIMESTAMP(3)
	`, strings.ToLower(payload.ProjectAddress), payload.TokenName, strings.ToUpper(payload.TokenSymbol),
		strings.ToLower(payload.Issuer), payload.ScaleTier, event.TxHash, event.BlockNumber, event.BlockTime)
	if err != nil {
		return err
	}
	return r.applyPendingProjectMetadata(strings.ToLower(payload.ProjectAddress), strings.ToLower(payload.Issuer), strings.ToUpper(payload.TokenSymbol), event.TxHash)
}

func (r *IndexerRepository) applyPendingProjectMetadata(projectAddress string, issuerAddress string, tokenSymbol string, txHash string) error {
	var pending struct {
		ID          uint64
		LogoURL     sql.NullString
		Website     sql.NullString
		Twitter     sql.NullString
		Telegram    sql.NullString
		Description sql.NullString
	}
	err := r.store.DB().QueryRow(`
		SELECT id, logo_url, website, twitter, telegram, description
		FROM project_pending_metadata
		WHERE issuer_address = ? AND token_symbol = ? AND status = 'pending'
		ORDER BY id DESC
		LIMIT 1
	`, issuerAddress, tokenSymbol).Scan(
		&pending.ID,
		&pending.LogoURL,
		&pending.Website,
		&pending.Twitter,
		&pending.Telegram,
		&pending.Description,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if isMissingDiagnosticTable(err) {
		return nil
	}
	if err != nil {
		return err
	}
	_, err = r.store.DB().Exec(`
		UPDATE projects
		SET logo_url = COALESCE(NULLIF(?, ''), logo_url),
		    website = COALESCE(NULLIF(?, ''), website),
		    twitter = COALESCE(NULLIF(?, ''), twitter),
		    telegram = COALESCE(NULLIF(?, ''), telegram),
		    description = COALESCE(NULLIF(?, ''), description)
		WHERE project_address = ?
	`, nullString(pending.LogoURL), nullString(pending.Website), nullString(pending.Twitter),
		nullString(pending.Telegram), nullString(pending.Description), projectAddress)
	if err != nil {
		return err
	}
	_, err = r.store.DB().Exec(`
		UPDATE project_pending_metadata
		SET status = 'applied',
		    project_address = ?,
		    created_tx_hash = ?,
		    applied_at = CURRENT_TIMESTAMP(3)
		WHERE id = ?
	`, projectAddress, strings.ToLower(strings.TrimSpace(txHash)), pending.ID)
	if isMissingDiagnosticTable(err) {
		return nil
	}
	return err
}

func (r *IndexerRepository) InsertChainEvent(event models.IndexedChainEvent) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	result, err := r.store.DB().Exec(`
		INSERT INTO chain_events (
			chain_id, contract_address, event_name, tx_hash, log_index, block_number,
			block_time, project_address, user_address, raw_json
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE event_status = 'confirmed'
	`, event.ChainID, strings.ToLower(event.ContractAddress), event.EventName, event.TxHash,
		event.LogIndex, event.BlockNumber, event.BlockTime, nullableAddress(event.ProjectAddress),
		nullableAddress(event.UserAddress), event.RawJSON)
	if err != nil {
		return false, err
	}
	affected, _ := result.RowsAffected()
	return affected == 1, nil
}

func (r *IndexerRepository) RecordIndexerEventFailure(event models.IndexedChainEvent, stage string, cause error) error {
	if !r.IsAvailable() || cause == nil {
		return nil
	}
	stage = strings.TrimSpace(stage)
	if stage == "" {
		stage = "unknown"
	}
	rawJSON := strings.TrimSpace(event.RawJSON)
	if rawJSON == "" {
		rawJSON = "{}"
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO indexer_event_failures (
			chain_id, contract_address, event_name, tx_hash, log_index, block_number,
			failure_stage, error_message, raw_json
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE
			error_message = VALUES(error_message),
			raw_json = VALUES(raw_json),
			retry_count = retry_count + 1,
			resolved_at = NULL
	`, event.ChainID, strings.ToLower(event.ContractAddress), event.EventName, strings.ToLower(event.TxHash),
		event.LogIndex, event.BlockNumber, stage, cause.Error(), rawJSON)
	if isMissingDiagnosticTable(err) {
		return nil
	}
	return err
}

func (r *IndexerRepository) MarkIndexerEventResolved(event models.IndexedChainEvent) error {
	if !r.IsAvailable() {
		return nil
	}
	_, err := r.store.DB().Exec(`
		UPDATE indexer_event_failures
		SET resolved_at = CURRENT_TIMESTAMP(3)
		WHERE contract_address = ? AND tx_hash = ? AND log_index = ? AND resolved_at IS NULL
	`, strings.ToLower(event.ContractAddress), strings.ToLower(event.TxHash), event.LogIndex)
	if isMissingDiagnosticTable(err) {
		return nil
	}
	return err
}

func (r *IndexerRepository) ListIndexedChainEvents(chainID int64, projectAddress string) ([]models.IndexedChainEvent, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	query := `
		SELECT chain_id, contract_address, event_name, tx_hash, log_index, block_number,
		       DATE_FORMAT(block_time, '%Y-%m-%d %H:%i:%s.%f'), COALESCE(project_address, ''),
		       COALESCE(user_address, ''), CAST(raw_json AS CHAR)
		FROM chain_events
		WHERE chain_id = ?
	`
	args := []interface{}{chainID}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if projectAddress != "" {
		query += ` AND project_address = ?`
		args = append(args, projectAddress)
	}
	query += ` ORDER BY block_number ASC, log_index ASC`

	rows, err := r.store.DB().Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	events := []models.IndexedChainEvent{}
	for rows.Next() {
		var event models.IndexedChainEvent
		var logIndex uint64
		if err := rows.Scan(
			&event.ChainID,
			&event.ContractAddress,
			&event.EventName,
			&event.TxHash,
			&logIndex,
			&event.BlockNumber,
			&event.BlockTime,
			&event.ProjectAddress,
			&event.UserAddress,
			&event.RawJSON,
		); err != nil {
			return nil, err
		}
		event.ContractAddress = strings.ToLower(event.ContractAddress)
		event.ProjectAddress = strings.ToLower(event.ProjectAddress)
		event.UserAddress = strings.ToLower(event.UserAddress)
		event.TxHash = strings.ToLower(event.TxHash)
		event.LogIndex = uint(logIndex)
		events = append(events, event)
	}
	return events, rows.Err()
}

func (r *IndexerRepository) ResetIndexedDerivedReadModels(projectAddress string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}

	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	tx, err := r.store.DB().Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if projectAddress == "" {
		if _, err := tx.Exec(`DELETE FROM project_governance_votes`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM project_governance_proposals`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM user_project_positions`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM points_ledger WHERE source_tx_hash IS NOT NULL`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM messages WHERE published_by = 'system-indexer'`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM price_candles`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM kline_trade_events`); err != nil {
			return err
		}
		return tx.Commit()
	}

	if _, err := tx.Exec(`DELETE FROM user_project_positions WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM project_governance_votes WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM project_governance_proposals WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM points_ledger WHERE project_address = ? AND source_tx_hash IS NOT NULL`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM messages WHERE project_address = ? AND published_by = 'system-indexer'`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM price_candles WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM kline_trade_events WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *IndexerRepository) ReplayIndexedEvents(events []models.IndexedChainEvent, projectAddress string) (*models.IndexedReplayReport, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	startedAt := time.Now()
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	report := &models.IndexedReplayReport{
		ProjectAddress:  projectAddress,
		TotalEvents:     len(events),
		ResetReadModels: true,
		EventCounts:     map[string]int{},
	}
	if len(events) > 0 {
		report.ChainID = events[0].ChainID
	}
	if err := r.ResetIndexedDerivedReadModels(projectAddress); err != nil {
		_ = r.insertReplayRun(startedAt, "failed", report, err)
		return nil, err
	}

	for _, event := range events {
		if projectAddress != "" && strings.ToLower(strings.TrimSpace(event.ProjectAddress)) != projectAddress {
			report.SkippedEvents++
			continue
		}
		if event.EventName == "ProjectCreated" {
			if err := r.UpsertProjectFromCreatedEvent(event); err != nil {
				_ = r.RecordIndexerEventFailure(event, "replay_project_created", err)
				_ = r.insertReplayRun(startedAt, "failed", report, err)
				return nil, err
			}
		}
		if err := r.ApplyBusinessEffects(event); err != nil {
			_ = r.RecordIndexerEventFailure(event, "replay_business_effects", err)
			_ = r.insertReplayRun(startedAt, "failed", report, err)
			return nil, err
		}
		report.AppliedEvents++
		report.EventCounts[event.EventName]++
		report.LastBlockNumber = event.BlockNumber
		report.LastTxHash = strings.ToLower(event.TxHash)
	}
	_ = r.insertReplayRun(startedAt, "success", report, nil)
	return report, nil
}

func (r *IndexerRepository) insertReplayRun(startedAt time.Time, status string, report *models.IndexedReplayReport, cause error) error {
	if !r.IsAvailable() || report == nil {
		return nil
	}
	payload, _ := json.Marshal(report)
	runID := fmt.Sprintf("replay-%s-%d", startedAt.UTC().Format("20060102T150405Z"), startedAt.UnixNano())
	var errMessage interface{}
	if cause != nil {
		errMessage = cause.Error()
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO indexed_replay_runs (
			run_id, chain_id, project_address, total_events, applied_events, skipped_events,
			last_block_number, last_tx_hash, status, report_json, error_message, started_at, finished_at
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), ?, ?, ?)
	`, runID, report.ChainID, nullableAddress(report.ProjectAddress), report.TotalEvents, report.AppliedEvents,
		report.SkippedEvents, report.LastBlockNumber, nullableString(report.LastTxHash), status, string(payload),
		errMessage, startedAt, time.Now())
	if isMissingDiagnosticTable(err) {
		return nil
	}
	return err
}

func isMissingDiagnosticTable(err error) bool {
	if err == nil {
		return false
	}
	var mysqlErr *mysql.MySQLError
	return errors.As(err, &mysqlErr) && mysqlErr.Number == 1146
}

func (r *IndexerRepository) ApplyBusinessEffects(event models.IndexedChainEvent) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	if err := r.insertOperationLedgerFromEvent(event); err != nil {
		return err
	}

	switch event.EventName {
	case "ProjectCreated":
		if err := r.insertMessage(event, "project_created", "项目已创建", "项目已在测试网上创建，并进入节点认购阶段。"); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "create_project", "", "")
	case "PlatformIncomeRecorded":
		if err := r.insertPlatformIncomeRecord(event); err != nil {
			return err
		}
		if err := r.insertPlatformIncomeLedger(event); err != nil {
			return err
		}
		return r.insertMessage(event, "platform_income_recorded", "平台收入已记录", "平台金库收入已入账。")
	case "NodeSubscribed":
		nodeTokenAmount := decimalFromWeiString(stringFromPayload(event.RawJSON, "tokenAmount"))
		if err := r.updateUserPosition(event, "0", nodeTokenAmount, intFromPayload(event.RawJSON, "nodes"), "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		if err := r.applyNodeLifecycleLock(event, event.UserAddress, nodeTokenAmount); err != nil {
			return err
		}
		if err := r.applyAltTokenLocked(event, intFromPayload(event.RawJSON, "nodes")); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "subscribe_node", decimalFromWeiString(stringFromPayload(event.RawJSON, "usdtAmount")), nodeTokenAmount)
		return r.insertMessage(event, "node_subscribed", "已认购节点", "节点认购已记录到后台。")
	case "TradingStarted":
		return r.insertMessage(event, "trading_started", "交易已开启", "节点认购结束，SeedX 曲线交易已开启。")
	case "Buy":
		tokenOut := decimalFromWeiString(stringFromPayload(event.RawJSON, "tokenOut"))
		cashIn := decimalFromWeiString(stringFromPayload(event.RawJSON, "cashIn"))
		netStable := decimalSub(cashIn, decimalFromWeiString(stringFromPayload(event.RawJSON, "fee")))
		if err := r.updateUserPosition(event, tokenOut, "0", 0, "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		if err := r.applyCostBasisDelta(event, event.UserAddress, cashIn); err != nil {
			return err
		}
		if err := r.insertPoints(event, "buy", netStable); err != nil {
			return err
		}
		// Record K-line data without blocking the main flow.
		if err := r.recordTradeForKline(event, "buy", cashIn, tokenOut); err != nil {
			fmt.Printf("Warning: failed to record kline for buy: %v\n", err)
		}
		if err := r.insertTradeFeeIncomeLedger(event, "buy_fee", decimalFromWeiString(stringFromPayload(event.RawJSON, "fee"))); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "buy", cashIn, tokenOut)
		return r.insertMessage(event, "buy", "已买入代币", "一笔买入交易已完成并写入后台。")
	case "Sell":
		tokenIn := decimalFromWeiString(stringFromPayload(event.RawJSON, "tokenIn"))
		if _, err := r.consumeIndexedCostBasis(event, event.UserAddress, tokenIn); err != nil {
			return err
		}
		if err := r.updateUserPosition(event, "-"+tokenIn, "0", 0, "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		cashOut := decimalFromWeiString(stringFromPayload(event.RawJSON, "cashOut"))
		// Record K-line data without blocking the main flow.
		if err := r.recordTradeForKline(event, "sell", cashOut, tokenIn); err != nil {
			fmt.Printf("Warning: failed to record kline for sell: %v\n", err)
		}
		if err := r.insertTradeFeeIncomeLedger(event, "sell_fee", decimalFromWeiString(stringFromPayload(event.RawJSON, "fee"))); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "sell", cashOut, tokenIn)
		return r.insertMessage(event, "sell", "已卖出代币", "一笔卖出交易已完成并写入后台。")
	case "ProfitTaxCharged":
		if err := r.insertProfitTaxIncomeLedger(event); err != nil {
			return err
		}
		return r.insertMessage(event, "profit_tax_charged", "已产生盈利税", "本次卖出触发了盈利税计提。")
	case "PledgeCreated":
		pledged := decimalFromWeiString(stringFromPayload(event.RawJSON, "pledgedToken"))
		bought := decimalFromWeiString(stringFromPayload(event.RawJSON, "boughtToken"))
		borrowed := decimalFromWeiString(stringFromPayload(event.RawJSON, "borrowed"))
		tokenDelta := decimalSub(bought, pledged)
		if err := r.updateUserPosition(event, tokenDelta, "0", 0, pledged, borrowed, "0", "0", "0"); err != nil {
			return err
		}
		userPay := decimalFromWeiString(stringFromPayload(event.RawJSON, "userPay"))
		if err := r.applyCostBasisDelta(event, event.UserAddress, userPay); err != nil {
			return err
		}
		pointBase := r.pledgePointBase(event.ProjectAddress, borrowed, userPay)
		if pointBase != "0" {
			if err := r.insertPoints(event, "pledge_buy", pointBase); err != nil {
				return err
			}
		}
		r.insertUserTransaction(event, event.UserAddress, "pledge_buy", userPay, bought)
		return r.insertMessage(event, "pledge_created", "已发起质押买入", "质押代币已转入项目合约，并记录了对应稳定币债务。")
	case "Unpledged":
		unpledged := decimalFromWeiString(stringFromPayload(event.RawJSON, "tokenAmount"))
		unlockCost := decimalFromWeiString(stringFromPayload(event.RawJSON, "unlockCost"))
		pledgedDelta := "-" + unpledged
		if err := r.updateUserPosition(event, unpledged, "0", 0, pledgedDelta, "-"+unlockCost, "0", "0", "0"); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "unpledge", unlockCost, unpledged)
		return r.insertMessage(event, "unpledged", "已解除质押", "已按比例偿还稳定币债务，并解锁对应质押代币。")
	case "NodeLocked":
		amount := decimalFromWeiString(stringFromPayload(event.RawJSON, "amount"))
		if err := r.updateUserPosition(event, "-"+amount, amount, 0, "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		if err := r.applyNodeLifecycleLock(event, event.UserAddress, amount); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "lock_node", "", amount)
		return r.insertMessage(event, "node_locked", "已锁定节点", "用户代币已锁定为节点份额。")
	case "UnlockedClaimed":
		amount := decimalFromWeiString(stringFromPayload(event.RawJSON, "tokenAmount"))
		altAmount := decimalFromWeiString(stringFromPayload(event.RawJSON, "altTokenAmount"))
		if err := r.updateUserPosition(event, amount, "-"+amount, 0, "0", "0", "0", "0", "-"+amount); err != nil {
			return err
		}
		if altAmount != "0" {
			if err := r.applyAltTokenClaimed(event, altAmount); err != nil {
				return err
			}
		}
		r.insertUserTransaction(event, event.UserAddress, "claim_unlocked", "", amount)
		return r.insertMessage(event, "unlocked_claimed", "已领取解锁代币", "已领取解锁后的节点代币。")
	case "CostBasisUpdated":
		costBasis := decimalFromWeiString(stringFromPayload(event.RawJSON, "costBasis"))
		if err := r.setCostBasis(event, event.UserAddress, costBasis); err != nil {
			return err
		}
		return nil
	case "FeesClaimed":
		amount := decimalFromWeiString(stringFromPayload(event.RawJSON, "amount"))
		if err := r.updateUserPosition(event, "0", "0", 0, "0", "0", "-"+amount, "0", "0"); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "claim_fees", amount, "")
		return r.insertMessage(event, "fees_claimed", "已领取手续费", "可领取的项目手续费已提取。")
	case "TaxesClaimed":
		amount := decimalFromWeiString(stringFromPayload(event.RawJSON, "amount"))
		if err := r.updateUserPosition(event, "0", "0", 0, "0", "0", "0", "-"+amount, "0"); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "claim_taxes", amount, "")
		return r.insertMessage(event, "taxes_claimed", "已领取税费", "可领取的项目税费已提取。")
	case "Transfer":
		return r.applySimpleTokenTransfer(event)
	case "FloorRatchet":
		return r.insertMessage(event, "floor_ratchet", "地板价已上调", "项目地板价已向上抬升。")
	case "LaunchFailed":
		return r.insertMessage(event, "launch_failed", "发射失败", "节点认购结束时未达到全部名额。")
	case "RefundClaimed":
		amount := decimalFromWeiString(stringFromPayload(event.RawJSON, "usdtAmount"))
		if err := r.resetRefundedNodePosition(event); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "claim_refund", amount, "")
		return r.insertMessage(event, "refund_claimed", "已领取退款", "失败项目的节点认购退款已领取。")
	case "ProposalCreated":
		if err := r.upsertGovernanceProposal(event); err != nil {
			return err
		}
		return r.insertMessage(event, "proposal_created", "提案已创建", "一条治理提案已创建并进入投票阶段。")
	case "VoteCast":
		if err := r.insertGovernanceVote(event); err != nil {
			return err
		}
		return r.insertMessage(event, "vote_cast", "已完成投票", "一笔治理投票已写入后台。")
	case "ProposalExecuted":
		if err := r.markGovernanceProposalExecuted(event); err != nil {
			return err
		}
		return r.insertMessage(event, "proposal_executed", "提案已执行", "治理提案已执行完成。")
	case "ProposalTallied":
		if err := r.markGovernanceProposalTallied(event); err != nil {
			return err
		}
		return r.insertMessage(event, "proposal_tallied", "提案已计票", "治理提案已在链上完成计票。")
	case "FeePolicyUpdated":
		if err := r.insertFeePolicySnapshotFromEvent(event); err != nil {
			return err
		}
		return r.insertMessage(event, "fee_policy_updated", "费率参数已更新", "项目费率参数更新已写入后台。")
	case "PlatformPayoutUpdated":
		if err := r.applyPlatformPayoutUpdated(event); err != nil {
			return err
		}
		return r.insertMessage(event, "platform_payout_updated", "平台收款地址已更新", "项目的平台收款地址已更新。")
	case "GraduationAnnounced":
		// Record the graduation notice in the DB (Req 16.5)
		graylistRepo := NewGraylistRepository(r.store)
		if graylistRepo.IsAvailable() {
			_ = graylistRepo.InsertGraduationAnnouncement(event.ProjectAddress, event.TxHash, event.BlockTime)
		}
		return r.insertMessage(event, "graduation_announced", "毕业公告已发布", "项目已进入毕业公告等待期。")
	case "ExternalPoolMigrationCreated":
		return r.insertMessage(event, "amm_migration_created", "外部池迁移已创建", "毕业适配器已创建外部流动性池迁移。")
	case "GraduationExecuted":
		// Update the graduation execution record
		graylistRepo := NewGraylistRepository(r.store)
		if graylistRepo.IsAvailable() {
			price := stringFromPayload(event.RawJSON, "graduationPrice")
			if price == "" {
				price = stringFromPayload(event.RawJSON, "pledgedBurned")
			}
			_ = graylistRepo.UpdateGraduationExecution(
				event.ProjectAddress,
				event.TxHash,
				event.BlockTime,
				price,
				stringFromPayload(event.RawJSON, "migratedCash"),
			)
		}
		if r.IsAvailable() {
			_, _ = r.store.DB().Exec(`
				UPDATE user_project_positions
				SET pledged_amount = 0, pledge_debt_stable = 0, updated_block = ?, updated_at = CURRENT_TIMESTAMP(3)
				WHERE project_address = ?
			`, event.BlockNumber, strings.ToLower(event.ProjectAddress))
		}
		return r.insertMessage(event, "graduated", "项目已毕业", "项目已完成 SeedX v1 毕业迁移流程。")
	case "LPFeeDistributed":
		if err := r.insertLPFeeDistribution(event); err != nil {
			return err
		}
		if err := r.insertLPFeeIncomeLedger(event); err != nil {
			return err
		}
		return r.insertMessage(event, "lp_fee_distributed", "LP 手续费已分账", "毕业后的 LP 手续费已完成分账。")
	default:
		return nil
	}
	return nil
}

func (r *IndexerRepository) updateUserPosition(event models.IndexedChainEvent, tokenDelta string, nodeTokenDelta string, nodeDelta int64, pledgedDelta string, pledgeDebtDelta string, claimableFeeDelta string, claimableTaxDelta string, claimableUnlockedDelta string) error {
	return r.updateUserPositionForAddress(event, event.UserAddress, tokenDelta, nodeTokenDelta, nodeDelta, pledgedDelta, pledgeDebtDelta, claimableFeeDelta, claimableTaxDelta, claimableUnlockedDelta)
}

func (r *IndexerRepository) updateUserPositionForAddress(event models.IndexedChainEvent, address string, tokenDelta string, nodeTokenDelta string, nodeDelta int64, pledgedDelta string, pledgeDebtDelta string, claimableFeeDelta string, claimableTaxDelta string, claimableUnlockedDelta string) error {
	if event.ProjectAddress == "" || address == "" {
		return nil
	}
	address = strings.ToLower(strings.TrimSpace(address))
	tokenDelta = normalizeDecimal(tokenDelta)
	nodeTokenDelta = normalizeDecimal(nodeTokenDelta)
	pledgedDelta = normalizeDecimal(pledgedDelta)
	pledgeDebtDelta = normalizeDecimal(pledgeDebtDelta)
	claimableFeeDelta = normalizeDecimal(claimableFeeDelta)
	claimableTaxDelta = normalizeDecimal(claimableTaxDelta)
	claimableUnlockedDelta = normalizeDecimal(claimableUnlockedDelta)

	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	_, err := r.store.DB().Exec(`
		INSERT INTO user_project_positions (
			address, project_address, token_balance, node_token_amount, node_count, pledged_amount, pledge_debt_stable,
			claimable_fee_stable, claimable_tax_stable, claimable_unlocked_token, updated_block
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			token_balance = GREATEST(0, token_balance + VALUES(token_balance)),
			node_token_amount = GREATEST(0, node_token_amount + VALUES(node_token_amount)),
			node_count = GREATEST(0, node_count + VALUES(node_count)),
			pledged_amount = GREATEST(0, pledged_amount + VALUES(pledged_amount)),
			pledge_debt_stable = GREATEST(0, pledge_debt_stable + VALUES(pledge_debt_stable)),
			claimable_fee_stable = GREATEST(0, claimable_fee_stable + VALUES(claimable_fee_stable)),
			claimable_tax_stable = GREATEST(0, claimable_tax_stable + VALUES(claimable_tax_stable)),
			claimable_unlocked_token = GREATEST(0, claimable_unlocked_token + VALUES(claimable_unlocked_token)),
			updated_block = GREATEST(updated_block, VALUES(updated_block)),
			updated_at = CURRENT_TIMESTAMP(3)
	`, address, strings.ToLower(event.ProjectAddress), tokenDelta, nodeTokenDelta,
		nodeDelta, pledgedDelta, pledgeDebtDelta, claimableFeeDelta, claimableTaxDelta, claimableUnlockedDelta, event.BlockNumber)
	return err
}

func (r *IndexerRepository) applyNodeLifecycleLock(event models.IndexedChainEvent, address string, lockedTotalDelta string) error {
	if event.ProjectAddress == "" || address == "" || normalizeDecimal(lockedTotalDelta) == "0" {
		return nil
	}
	address = strings.ToLower(strings.TrimSpace(address))
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	_, err := r.store.DB().Exec(`
		INSERT INTO user_project_positions (address, project_address, node_locked_total, node_started_at, updated_block)
		VALUES (?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			node_locked_total = GREATEST(0, node_locked_total + VALUES(node_locked_total)),
			node_started_at = COALESCE(node_started_at, VALUES(node_started_at)),
			updated_block = GREATEST(updated_block, VALUES(updated_block)),
			updated_at = CURRENT_TIMESTAMP(3)
	`, address, strings.ToLower(event.ProjectAddress), normalizeDecimal(lockedTotalDelta), event.BlockTime, event.BlockNumber)
	return err
}

func (r *IndexerRepository) resetRefundedNodePosition(event models.IndexedChainEvent) error {
	if event.ProjectAddress == "" || event.UserAddress == "" {
		return nil
	}
	_, err := r.store.DB().Exec(`
		UPDATE user_project_positions
		SET node_token_amount = 0,
		    node_locked_total = 0,
		    node_count = 0,
		    claimable_unlocked_token = 0,
		    alt_token_locked = 0,
		    alt_token_claimed = 0,
		    node_started_at = NULL,
		    updated_block = GREATEST(updated_block, ?),
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ? AND address = ?
	`, event.BlockNumber, strings.ToLower(event.ProjectAddress), strings.ToLower(event.UserAddress))
	return err
}

func (r *IndexerRepository) applySimpleTokenTransfer(event models.IndexedChainEvent) error {
	from := payloadAddress(event.RawJSON, "from")
	to := payloadAddress(event.RawJSON, "to")
	value := decimalFromWeiString(stringFromPayload(event.RawJSON, "value"))
	contractAddress := strings.ToLower(event.ContractAddress)

	// Domain events handle mint/burn/escrow moves. Plain user transfers only have Transfer.
	if from == "" || to == "" || from == zeroAddress() || to == zeroAddress() || from == contractAddress || to == contractAddress {
		return nil
	}
	if _, err := r.consumeIndexedCostBasis(event, from, value); err != nil {
		return err
	}
	if err := r.updateUserPositionForAddress(event, from, "-"+value, "0", 0, "0", "0", "0", "0", "0"); err != nil {
		return err
	}
	// Preserve proportional cost basis for ordinary token transfers.
	if err := r.updateUserPositionForAddress(event, to, value, "0", 0, "0", "0", "0", "0", "0"); err != nil {
		return err
	}
	r.insertUserTransaction(event, from, "transfer_out", "", value)
	toCopy := to
	eventCopy := event
	r.insertUserTransaction(eventCopy, toCopy, "transfer_in", "", value)
	return nil
}

func (r *IndexerRepository) applyCostBasisDelta(event models.IndexedChainEvent, address string, delta string) error {
	if event.ProjectAddress == "" || address == "" || normalizeDecimal(delta) == "0" {
		return nil
	}
	address = strings.ToLower(strings.TrimSpace(address))
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	_, err := r.store.DB().Exec(`
		INSERT INTO user_project_positions (address, project_address, cost_basis_stable, updated_block)
		VALUES (?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			cost_basis_stable = GREATEST(0, cost_basis_stable + VALUES(cost_basis_stable)),
			updated_block = GREATEST(updated_block, VALUES(updated_block)),
			updated_at = CURRENT_TIMESTAMP(3)
	`, address, strings.ToLower(event.ProjectAddress), normalizeDecimal(delta), event.BlockNumber)
	return err
}

func (r *IndexerRepository) setCostBasis(event models.IndexedChainEvent, address string, costBasis string) error {
	if event.ProjectAddress == "" || address == "" {
		return nil
	}
	address = strings.ToLower(strings.TrimSpace(address))
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	_, err := r.store.DB().Exec(`
		INSERT INTO user_project_positions (address, project_address, cost_basis_stable, updated_block)
		VALUES (?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			cost_basis_stable = VALUES(cost_basis_stable),
			updated_block = GREATEST(updated_block, VALUES(updated_block)),
			updated_at = CURRENT_TIMESTAMP(3)
	`, address, strings.ToLower(event.ProjectAddress), normalizeDecimal(costBasis), event.BlockNumber)
	return err
}

func (r *IndexerRepository) applyAltTokenLocked(event models.IndexedChainEvent, nodes int64) error {
	if event.ProjectAddress == "" || event.UserAddress == "" || nodes <= 0 {
		return nil
	}
	altTokenPerNode, err := r.projectAltTokenPerNode(event.ProjectAddress)
	if err != nil {
		return err
	}
	if normalizeDecimal(altTokenPerNode) == "0" {
		return nil
	}
	altRequired := decimalMul(altTokenPerNode, strconv.FormatInt(nodes, 10))
	if normalizeDecimal(altRequired) == "0" {
		return nil
	}
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, strings.ToLower(event.UserAddress))
	_, err = r.store.DB().Exec(`
		INSERT INTO user_project_positions (address, project_address, alt_token_locked, updated_block)
		VALUES (?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			alt_token_locked = GREATEST(0, alt_token_locked + VALUES(alt_token_locked)),
			updated_block = GREATEST(updated_block, VALUES(updated_block)),
			updated_at = CURRENT_TIMESTAMP(3)
	`, strings.ToLower(event.UserAddress), strings.ToLower(event.ProjectAddress), altRequired, event.BlockNumber)
	return err
}

func (r *IndexerRepository) applyAltTokenClaimed(event models.IndexedChainEvent, amount string) error {
	if event.ProjectAddress == "" || event.UserAddress == "" || normalizeDecimal(amount) == "0" {
		return nil
	}
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, strings.ToLower(event.UserAddress))
	_, err := r.store.DB().Exec(`
		INSERT INTO user_project_positions (address, project_address, alt_token_claimed, updated_block)
		VALUES (?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			alt_token_claimed = GREATEST(0, alt_token_claimed + VALUES(alt_token_claimed)),
			updated_block = GREATEST(updated_block, VALUES(updated_block)),
			updated_at = CURRENT_TIMESTAMP(3)
	`, strings.ToLower(event.UserAddress), strings.ToLower(event.ProjectAddress), normalizeDecimal(amount), event.BlockNumber)
	return err
}

func (r *IndexerRepository) upsertGovernanceProposal(event models.IndexedChainEvent) error {
	if event.ProjectAddress == "" {
		return nil
	}
	proposalID := uintFromPayload(event.RawJSON, "proposalId")
	if proposalID == 0 {
		return nil
	}
	proposer := payloadAddress(event.RawJSON, "proposer")
	if proposer == "" {
		proposer = strings.ToLower(event.UserAddress)
	}
	paramID := uintFromPayload(event.RawJSON, "paramId")
	paramKey, paramLabel, valueUnit := governanceParamMeta(paramID)
	newValue := governanceParamRawValue(event.RawJSON, "newValue")
	oldValue := r.currentGovernanceParamValue(event.ProjectAddress, paramID)
	oldDisplay := governanceParamDisplay(paramID, oldValue)
	newDisplay := governanceParamDisplay(paramID, newValue)
	changeSummary := governanceChangeSummary(paramLabel, oldDisplay, newDisplay)

	voteStartTime := uintFromPayload(event.RawJSON, "voteStartTime")
	voteEndTime := uintFromPayload(event.RawJSON, "voteEndTime")
	queuedTime := uintFromPayload(event.RawJSON, "queuedTime")

	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, proposer)
	_, err := r.store.DB().Exec(`
		INSERT INTO project_governance_proposals (
			project_address, proposal_id, proposer_address, action, param_id, param_key, param_label,
			value_unit, old_value, new_value, old_value_display, new_value_display, change_summary, metadata_uri,
			vote_start_time, vote_end_time, queued_time, status, created_tx_hash, created_at
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
		ON DUPLICATE KEY UPDATE
			proposer_address = VALUES(proposer_address),
			action = VALUES(action),
			param_id = VALUES(param_id),
			param_key = VALUES(param_key),
			param_label = VALUES(param_label),
			value_unit = VALUES(value_unit),
			old_value = VALUES(old_value),
			new_value = VALUES(new_value),
			old_value_display = VALUES(old_value_display),
			new_value_display = VALUES(new_value_display),
			change_summary = VALUES(change_summary),
			metadata_uri = VALUES(metadata_uri),
			vote_start_time = VALUES(vote_start_time),
			vote_end_time = VALUES(vote_end_time),
			queued_time = VALUES(queued_time),
			created_tx_hash = VALUES(created_tx_hash),
			created_at = VALUES(created_at),
			updated_at = CURRENT_TIMESTAMP(3)
	`, strings.ToLower(event.ProjectAddress), proposalID, proposer, governanceParamActionLabel(paramID),
		paramID, paramKey, paramLabel, valueUnit, oldValue, newValue, oldDisplay, newDisplay, changeSummary,
		"", voteStartTime, voteEndTime, queuedTime,
		strings.ToLower(event.TxHash), event.BlockTime)
	return err
}

func (r *IndexerRepository) insertGovernanceVote(event models.IndexedChainEvent) error {
	if event.ProjectAddress == "" {
		return nil
	}
	proposalID := uintFromPayload(event.RawJSON, "proposalId")
	if proposalID == 0 {
		return nil
	}
	voter := payloadAddress(event.RawJSON, "voter")
	if voter == "" {
		voter = strings.ToLower(event.UserAddress)
	}
	if voter == "" {
		return nil
	}
	var existing int
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM project_governance_votes
		WHERE project_address = ? AND proposal_id = ? AND voter_address = ?
	`, strings.ToLower(event.ProjectAddress), proposalID, voter).Scan(&existing); err != nil {
		return err
	}
	if existing > 0 {
		return nil
	}

	weight := decimalFromWeiString(stringFromPayload(event.RawJSON, "weight"))
	support := boolFromPayload(event.RawJSON, "support")
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, voter)
	if _, err := r.store.DB().Exec(`
		INSERT INTO project_governance_votes (
			project_address, proposal_id, voter_address, support, weight, tx_hash, block_number, block_time
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, strings.ToLower(event.ProjectAddress), proposalID, voter, support, weight,
		strings.ToLower(event.TxHash), event.BlockNumber, event.BlockTime); err != nil {
		return err
	}

	voteColumn := "against_votes"
	if support {
		voteColumn = "for_votes"
	}
	_, err := r.store.DB().Exec(`
		UPDATE project_governance_proposals
		SET `+voteColumn+` = `+voteColumn+` + ?,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ? AND proposal_id = ?
	`, weight, strings.ToLower(event.ProjectAddress), proposalID)
	return err
}

func (r *IndexerRepository) markGovernanceProposalExecuted(event models.IndexedChainEvent) error {
	if event.ProjectAddress == "" {
		return nil
	}
	proposalID := uintFromPayload(event.RawJSON, "proposalId")
	if proposalID == 0 {
		return nil
	}
	_, err := r.store.DB().Exec(`
		UPDATE project_governance_proposals
		SET status = 'executed',
		    executed_tx_hash = ?,
		    executed_at = ?,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ? AND proposal_id = ?
	`, strings.ToLower(event.TxHash), event.BlockTime, strings.ToLower(event.ProjectAddress), proposalID)
	return err
}

func (r *IndexerRepository) markGovernanceProposalTallied(event models.IndexedChainEvent) error {
	if event.ProjectAddress == "" {
		return nil
	}
	proposalID := uintFromPayload(event.RawJSON, "proposalId")
	if proposalID == 0 {
		return nil
	}
	passed := boolFromPayload(event.RawJSON, "passed")
	status := "rejected"
	if passed {
		status = "passed"
	}
	yesVotes := decimalFromWeiString(stringFromPayload(event.RawJSON, "yesVotes"))
	noVotes := decimalFromWeiString(stringFromPayload(event.RawJSON, "noVotes"))

	_, err := r.store.DB().Exec(`
		UPDATE project_governance_proposals
		SET status = ?,
		    for_votes = ?,
		    against_votes = ?,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ? AND proposal_id = ?
	`, status, yesVotes, noVotes, strings.ToLower(event.ProjectAddress), proposalID)
	return err
}

// governanceParamActionLabel derives the governance action label from a paramId (uint8 emitted
// by the 0627+ contract version). The paramId directly encodes the target parameter.
func governanceParamActionLabel(paramID uint64) string {
	switch paramID {
	case 1:
		return "set_buy_fee_rate"
	case 2:
		return "set_sell_fee_rate"
	case 3:
		return "set_profit_tax_rate"
	case 4:
		return "set_fee_floor_bps"
	case 5:
		return "set_fee_issuer_bps"
	case 6:
		return "set_fee_platform_bps"
	case 7:
		return "set_tax_floor_bps"
	case 8:
		return "set_tax_issuer_bps"
	case 9:
		return "set_tax_platform_bps"
	case 10:
		return "set_lp_fee_creator_bps"
	case 11:
		return "set_lp_fee_platform_bps"
	default:
		return "update_param"
	}
}

func governanceActionLabel(actionID uint64) string {
	switch actionID {
	case 1:
		return "set_buy_fee_rate"
	case 2:
		return "set_sell_fee_rate"
	case 3:
		return "set_profit_tax_rate"
	case 4:
		return "set_fee_floor_bps"
	case 5:
		return "set_fee_issuer_bps"
	case 6:
		return "set_fee_platform_bps"
	case 7:
		return "set_tax_floor_bps"
	case 8:
		return "set_tax_issuer_bps"
	case 9:
		return "set_tax_platform_bps"
	case 10:
		return "set_lp_fee_creator_bps"
	case 11:
		return "set_lp_fee_platform_bps"
	default:
		return "unknown"
	}
}

func governanceParamMeta(paramID uint64) (string, string, string) {
	switch paramID {
	case 1:
		return "buy_fee_rate", "Buy fee rate", "ppm"
	case 2:
		return "sell_fee_rate", "Sell fee rate", "ppm"
	case 3:
		return "profit_tax_rate", "Profit tax rate", "ppm"
	case 4:
		return "fee_floor_bps", "Fee floor split", "bps"
	case 5:
		return "fee_issuer_bps", "Fee issuer split", "bps"
	case 6:
		return "fee_platform_bps", "Fee platform split", "bps"
	case 7:
		return "tax_floor_bps", "Tax floor split", "bps"
	case 8:
		return "tax_issuer_bps", "Tax issuer split", "bps"
	case 9:
		return "tax_platform_bps", "Tax platform split", "bps"
	case 10:
		return "lp_fee_creator_bps", "Post-graduation LP creator split", "bps"
	case 11:
		return "lp_fee_platform_bps", "Post-graduation LP platform split", "bps"
	default:
		return "unknown", "Unknown governance parameter", ""
	}
}

func governanceParamRawValue(rawJSON string, key string) string {
	value := strings.TrimSpace(stringFromPayload(rawJSON, key))
	if value != "" {
		return value
	}
	return strconv.FormatUint(uintFromPayload(rawJSON, key), 10)
}

func governanceParamDisplay(paramID uint64, raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	switch paramID {
	case 1, 2, 3:
		return ppmToPercentDisplay(raw)
	case 4, 5, 6, 7, 8, 9, 10, 11:
		return bpsToPercentDisplay(raw)
	default:
		return raw
	}
}

func governanceChangeSummary(paramLabel, oldDisplay, newDisplay string) string {
	if strings.TrimSpace(paramLabel) == "" {
		paramLabel = "治理参数"
	}
	switch {
	case oldDisplay != "" && newDisplay != "":
		return fmt.Sprintf("%s %s -> %s", paramLabel, oldDisplay, newDisplay)
	case newDisplay != "":
		return fmt.Sprintf("%s 调整为 %s", paramLabel, newDisplay)
	default:
		return paramLabel
	}
}

func ppmToPercentDisplay(raw string) string {
	rat, ok := new(big.Rat).SetString(strings.TrimSpace(raw))
	if !ok {
		return raw
	}
	rat.Quo(rat, big.NewRat(1000000, 1))
	rat.Mul(rat, big.NewRat(100, 1))
	return rat.FloatString(4) + "%"
}

func bpsToPercentDisplay(raw string) string {
	rat, ok := new(big.Rat).SetString(strings.TrimSpace(raw))
	if !ok {
		return raw
	}
	rat.Quo(rat, big.NewRat(10000, 1))
	rat.Mul(rat, big.NewRat(100, 1))
	return rat.FloatString(2) + "%"
}

func (r *IndexerRepository) currentGovernanceParamValue(projectAddress string, paramID uint64) string {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if projectAddress == "" || paramID == 0 || !r.IsAvailable() {
		return ""
	}
	column := ""
	switch paramID {
	case 1:
		column = "buy_fee_rate"
	case 2:
		column = "sell_fee_rate"
	case 3:
		column = "profit_tax_rate"
	case 4:
		column = "fee_floor_bps"
	case 5:
		column = "fee_issuer_bps"
	case 6:
		column = "fee_platform_bps"
	case 7:
		column = "tax_floor_bps"
	case 8:
		column = "tax_issuer_bps"
	case 9:
		column = "tax_platform_bps"
	case 10:
		column = "lp_fee_creator_bps"
	case 11:
		column = "lp_fee_platform_bps"
	default:
		return ""
	}
	var value sql.NullString
	query := fmt.Sprintf("SELECT CAST(%s AS CHAR) FROM projects WHERE project_address = ?", column)
	if err := r.store.DB().QueryRow(query, projectAddress).Scan(&value); err != nil {
		return ""
	}
	raw := strings.TrimSpace(value.String)
	if raw == "" {
		return ""
	}
	if paramID >= 1 && paramID <= 3 {
		return decimalRateToPPM(raw)
	}
	return raw
}

func decimalRateToPPM(raw string) string {
	rat, ok := new(big.Rat).SetString(strings.TrimSpace(raw))
	if !ok {
		return raw
	}
	rat.Mul(rat, big.NewRat(1000000, 1))
	if rat.IsInt() {
		return rat.Num().String()
	}
	return new(big.Float).SetRat(rat).Text('f', 0)
}

func (r *IndexerRepository) consumeIndexedCostBasis(event models.IndexedChainEvent, address string, tokenAmount string) (string, error) {
	if event.ProjectAddress == "" || address == "" || normalizeDecimal(tokenAmount) == "0" {
		return "0", nil
	}
	address = strings.ToLower(strings.TrimSpace(address))
	var tokenBalance sql.NullString
	var costBasis sql.NullString
	err := r.store.DB().QueryRow(`
		SELECT token_balance, cost_basis_stable
		FROM user_project_positions
		WHERE project_address = ? AND address = ?
	`, strings.ToLower(event.ProjectAddress), address).Scan(&tokenBalance, &costBasis)
	if errors.Is(err, sql.ErrNoRows) {
		return "0", nil
	}
	if err != nil {
		return "0", err
	}
	portion := decimalMulDiv(nullStringValue(costBasis), normalizeDecimal(tokenAmount), nullStringValue(tokenBalance))
	if portion == "0" {
		return "0", nil
	}
	_, err = r.store.DB().Exec(`
		UPDATE user_project_positions
		SET cost_basis_stable = GREATEST(0, cost_basis_stable - ?),
		    updated_block = GREATEST(updated_block, ?),
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ? AND address = ?
	`, portion, event.BlockNumber, strings.ToLower(event.ProjectAddress), address)
	return portion, err
}

func (r *IndexerRepository) projectAltTokenPerNode(projectAddress string) (string, error) {
	if strings.TrimSpace(projectAddress) == "" {
		return "0", nil
	}
	var altTokenPerNode sql.NullString
	err := r.store.DB().QueryRow(`
		SELECT alt_token_per_node
		FROM projects
		WHERE project_address = ?
	`, strings.ToLower(strings.TrimSpace(projectAddress))).Scan(&altTokenPerNode)
	if errors.Is(err, sql.ErrNoRows) {
		return "0", nil
	}
	if err != nil {
		return "0", err
	}
	return normalizeDecimal(nullStringValue(altTokenPerNode)), nil
}

func (r *IndexerRepository) insertPoints(event models.IndexedChainEvent, sourceType string, points string) error {
	if event.ProjectAddress == "" || event.UserAddress == "" || normalizeDecimal(points) == "0" {
		return nil
	}
	points = decimalMul(normalizeDecimal(points), r.pointMultiplier(event.ProjectAddress, event.BlockTime))

	// 閻犲洩顕цぐ鍥ㄣ亜閸︻厽绐桽cale_Tier 妤犵偠娉涚花鏌ユ偨閵婎灝婵嬪礆閸℃せ鍋撳鍥ц姵 (AC-4-1)
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, strings.ToLower(event.UserAddress))

	var existing int
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM points_ledger
		WHERE source_tx_hash = ? AND address = ? AND source_type = ?
	`, event.TxHash, strings.ToLower(event.UserAddress), sourceType).Scan(&existing); err != nil {
		return err
	}
	if existing > 0 {
		return nil
	}

	var referrer sql.NullString
	_ = r.store.DB().QueryRow(`SELECT referrer_address FROM users WHERE address = ?`, strings.ToLower(event.UserAddress)).Scan(&referrer)
	referrerPoints := "0"
	if referrer.Valid && strings.TrimSpace(referrer.String) != "" {
		referrerPoints = decimalFloorMul(points, "0.1")
	}

	tx, err := r.store.DB().Begin()
	if err != nil {
		return err
	}
	committed := false
	defer func() {
		if !committed {
			_ = tx.Rollback()
		}
	}()

	if _, err = tx.Exec(`
		INSERT INTO points_ledger (address, project_address, source_type, source_tx_hash, points, referrer_address, referrer_points)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, strings.ToLower(event.UserAddress), strings.ToLower(event.ProjectAddress), sourceType, event.TxHash,
		points, nullableAddress(referrer.String), referrerPoints); err != nil {
		return err
	}

	// Credit the direct referrer in a separate row and stop there; rewards never recurse.
	if referrerPoints != "0" {
		referrerAddress := strings.ToLower(strings.TrimSpace(referrer.String))
		_, _ = tx.Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, referrerAddress)
		var rewardExists int
		if err = tx.QueryRow(`
			SELECT COUNT(1)
			FROM points_ledger
			WHERE source_tx_hash = ? AND address = ? AND source_type = 'referrer_bonus'
		`, event.TxHash, referrerAddress).Scan(&rewardExists); err != nil {
			return err
		}
		if rewardExists == 0 {
			if _, err = tx.Exec(`
				INSERT INTO points_ledger (address, project_address, source_type, source_tx_hash, points, referrer_address, referrer_points)
				VALUES (?, ?, 'referrer_bonus', ?, ?, ?, 0)
			`, referrerAddress, strings.ToLower(event.ProjectAddress), event.TxHash, referrerPoints,
				strings.ToLower(event.UserAddress)); err != nil {
				return err
			}
		}
	}

	if err = tx.Commit(); err != nil {
		return err
	}
	committed = true
	return nil
}

func (r *IndexerRepository) pointMultiplier(projectAddress, eventTime string) string {
	return "1"
}

func (r *IndexerRepository) pledgePointBase(projectAddress, borrowed, userPay string) string {
	var buyFeeRate sql.NullString
	_ = r.store.DB().QueryRow(`SELECT buy_fee_rate FROM projects WHERE project_address = ?`,
		strings.ToLower(strings.TrimSpace(projectAddress))).Scan(&buyFeeRate)
	return pledgePointBaseFromRate(borrowed, userPay, nullStringValue(buyFeeRate))
}

func pledgePointBaseFromRate(borrowed, userPay, buyFeeRate string) string {
	totalCash := decimalAdd(borrowed, userPay)
	fee := decimalMul(totalCash, buyFeeRate)
	base := decimalSub(userPay, fee)
	if decimalSign(base) <= 0 {
		return "0"
	}
	return base
}

func (r *IndexerRepository) insertUserTransaction(event models.IndexedChainEvent, address, txType, amountStable, amountToken string) {
	if event.ProjectAddress == "" || address == "" {
		return
	}
	address = strings.ToLower(strings.TrimSpace(address))
	blockTimeStr := event.BlockTime
	var amountStablePtr, amountTokenPtr *string
	if normalizeDecimal(amountStable) != "0" {
		amountStablePtr = &amountStable
	}
	if normalizeDecimal(amountToken) != "0" {
		amountTokenPtr = &amountToken
	}
	rawJSON := event.RawJSON
	_ = r.InsertUserTransactionRecord(address, event.ProjectAddress, event.TxHash, txType, amountStablePtr, amountTokenPtr, nil, event.BlockNumber, blockTimeStr, &rawJSON)
}

func (r *IndexerRepository) InsertUserTransactionRecord(address, projectAddress, txHash, txType string, amountStable, amountToken *string, counterparty *string, blockNumber uint64, blockTime string, rawJSON *string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		INSERT IGNORE INTO user_transactions (address, project_address, tx_hash, tx_type, amount_stable, amount_token, counterparty, block_number, block_time, raw_json)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, strings.ToLower(address), strings.ToLower(projectAddress), strings.ToLower(txHash), txType, amountStable, amountToken, counterparty, blockNumber, blockTime, rawJSON)
	return err
}

// recordTradeForKline records trade events for candlestick aggregation.
func (r *IndexerRepository) recordTradeForKline(event models.IndexedChainEvent, eventType, amountStable, amountToken string) error {
	if event.ProjectAddress == "" || amountStable == "0" {
		return nil
	}

	// 閻犱緤绱曢悾缁樼闁垮澹? amountStable / amountToken
	price := decimalFromWeiString(stringFromPayload(event.RawJSON, "currentPrice"))
	if price == "0" && amountToken != "0" {
		stableFloat, _ := strconv.ParseFloat(amountStable, 64)
		tokenFloat, _ := strconv.ParseFloat(amountToken, 64)
		if tokenFloat > 0 {
			price = fmt.Sprintf("%.18f", stableFloat/tokenFloat)
		}
	}

	blockTime := parseIndexedEventTime(event.BlockTime)

	trade := models.TradeEvent{
		ProjectAddress: event.ProjectAddress,
		TxHash:         event.TxHash,
		LogIndex:       int(event.LogIndex),
		BlockNumber:    int64(event.BlockNumber),
		BlockTime:      blockTime,
		EventType:      eventType,
		Price:          price,
		AmountStable:   amountStable,
		AmountToken:    amountToken,
	}

	klineRepo := NewKlineRepository(r.store)
	return klineRepo.AggregateTradesToCandles(trade)
}

func parseIndexedEventTime(value string) time.Time {
	value = strings.TrimSpace(value)
	for _, layout := range []string{
		"2006-01-02 15:04:05.000000",
		"2006-01-02 15:04:05.000",
		"2006-01-02 15:04:05",
		time.RFC3339Nano,
		time.RFC3339,
	} {
		if parsed, err := time.Parse(layout, value); err == nil {
			return parsed
		}
	}
	return time.Now().UTC()
}

func (r *IndexerRepository) insertMessage(event models.IndexedChainEvent, messageType string, title string, body string) error {
	var existing int
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM messages
		WHERE tx_hash = ? AND message_type = ?
	`, event.TxHash, messageType).Scan(&existing); err != nil {
		return err
	}
	if existing > 0 {
		return nil
	}

	tokenSymbol := ""
	if event.EventName == "ProjectCreated" {
		tokenSymbol = strings.ToUpper(stringFromPayload(event.RawJSON, "tokenSymbol"))
	} else if event.ProjectAddress != "" {
		_ = r.store.DB().QueryRow(`SELECT token_symbol FROM projects WHERE project_address = ?`, strings.ToLower(event.ProjectAddress)).Scan(&tokenSymbol)
	}

	_, err := r.store.DB().Exec(`
		INSERT INTO messages (message_type, project_address, token_symbol, title, body, tx_hash, published_by, published_at)
		VALUES (?, ?, ?, ?, ?, ?, 'system-indexer', ?)
	`, messageType, nullableAddress(event.ProjectAddress), nullableString(tokenSymbol), title, body, event.TxHash, event.BlockTime)
	return err
}

func (r *IndexerRepository) SaveOnChainState(state models.OnChainProjectState) error {
	return r.SaveOnChainStateWithHistoryInterval(state, 0)
}

func (r *IndexerRepository) SaveOnChainStateWithHistoryInterval(state models.OnChainProjectState, minHistoryInterval time.Duration) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	if state.BlockNumber == 0 {
		return errors.New("on-chain state missing block number")
	}
	raw, _ := json.Marshal(state)
	projectAddress := strings.ToLower(state.ProjectAddress)
	writeOnChainSnapshot, err := r.shouldPersistStateSnapshot("project_onchain_snapshots", state, minHistoryInterval, false)
	if err != nil {
		return err
	}
	writePoolSnapshot, err := r.shouldPersistStateSnapshot("project_pool_snapshots", state, minHistoryInterval, true)
	if err != nil {
		return err
	}

	if writeOnChainSnapshot {
		_, err = r.store.DB().Exec(`
		INSERT INTO project_onchain_snapshots (
			project_address, block_number, project_state, current_price, floor_price,
			supply_total, supply_user_total, supply_node, supply_pledged, floor_pool,
			market_pool, reserve_cash, ratchet_threshold, raw_json
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE
			project_state = VALUES(project_state),
			current_price = VALUES(current_price),
			floor_price = VALUES(floor_price),
			supply_total = VALUES(supply_total),
			supply_user_total = VALUES(supply_user_total),
			supply_node = VALUES(supply_node),
			supply_pledged = VALUES(supply_pledged),
			floor_pool = VALUES(floor_pool),
			market_pool = VALUES(market_pool),
			reserve_cash = VALUES(reserve_cash),
			ratchet_threshold = VALUES(ratchet_threshold),
			raw_json = VALUES(raw_json),
			synced_at = CURRENT_TIMESTAMP(3)
		`, projectAddress, state.BlockNumber, state.ProjectState, state.CurrentPrice, state.FloorPrice,
			state.SupplyTotal, state.SupplyUserTotal, state.SupplyNode, state.SupplyPledged, state.FloorPool,
			state.MarketPool, state.ReserveCash, state.RatchetThreshold, string(raw))
		if err != nil {
			return err
		}
	}

	_, err = r.store.DB().Exec(`
		INSERT INTO project_metrics (
			project_address, p, f, s_total, s_user_total, s_node, s_pledged,
			floor_pool, market_pool, r_cash, fdv, circulating_market_cap,
			floor_market_cap, node_progress_pct, block_number
		)
		VALUES (
			?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
			CAST(? AS DECIMAL(36,18)) * CAST(? AS DECIMAL(36,18)),
			CAST(? AS DECIMAL(36,18)) * CAST(? AS DECIMAL(36,18)),
			CAST(? AS DECIMAL(36,18)) * (CAST(? AS DECIMAL(36,18)) - CAST(? AS DECIMAL(36,18))),
			?,
			?
		)
		ON DUPLICATE KEY UPDATE
			p = VALUES(p),
			f = VALUES(f),
			s_total = VALUES(s_total),
			s_user_total = VALUES(s_user_total),
			s_node = VALUES(s_node),
			s_pledged = VALUES(s_pledged),
			floor_pool = VALUES(floor_pool),
			market_pool = VALUES(market_pool),
			r_cash = VALUES(r_cash),
			fdv = VALUES(fdv),
			circulating_market_cap = VALUES(circulating_market_cap),
			floor_market_cap = VALUES(floor_market_cap),
			node_progress_pct = VALUES(node_progress_pct),
			block_number = VALUES(block_number),
			updated_at = CURRENT_TIMESTAMP(3)
	`, projectAddress, state.CurrentPrice, state.FloorPrice, state.SupplyTotal, state.SupplyUserTotal,
		state.SupplyNode, state.SupplyPledged, state.FloorPool, state.MarketPool, state.ReserveCash,
		state.CurrentPrice, state.SupplyTotal, state.CurrentPrice, state.SupplyUserTotal,
		state.FloorPrice, state.SupplyTotal, state.SupplyPledged, state.NodeProgressPct, state.BlockNumber)
	if err != nil {
		return err
	}

	_, err = r.store.DB().Exec(`
		UPDATE projects
		SET state = ?,
		    node_sold = ?,
		    node_count = CASE WHEN ? > 0 THEN ? ELSE node_count END,
		    node_price_stable = CASE WHEN CAST(? AS DECIMAL(36,18)) > 0 THEN ? ELSE node_price_stable END,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ?
	`, state.ProjectState, state.NodeSold, state.NodeCount, state.NodeCount, state.NodePriceStable, state.NodePriceStable, projectAddress)
	if err != nil {
		return err
	}

	if writePoolSnapshot {
		_, err = r.store.DB().Exec(`
		INSERT INTO project_pool_snapshots (
			project_address, graduated_pool_id, graduation_adapter, graduation_hook_or_lock,
			lp_node_bps, lp_creator_bps, lp_platform_bps, block_number, raw_json
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE
			graduated_pool_id = VALUES(graduated_pool_id),
			graduation_adapter = VALUES(graduation_adapter),
			graduation_hook_or_lock = VALUES(graduation_hook_or_lock),
			lp_node_bps = VALUES(lp_node_bps),
			lp_creator_bps = VALUES(lp_creator_bps),
			lp_platform_bps = VALUES(lp_platform_bps),
			raw_json = VALUES(raw_json),
			synced_at = CURRENT_TIMESTAMP(3)
		`, projectAddress, nullableString(state.GraduatedPoolID), nullableAddress(state.GraduationAdapter), nullableAddress(state.GraduationHookOrLock), state.LPFeeNodeBps,
			state.LPFeeCreatorBps, state.LPFeePlatformBps, state.BlockNumber, string(raw))
		if err != nil {
			return err
		}
	}

	_, err = r.store.DB().Exec(`
		INSERT INTO project_runtime_summaries (
			project_address, state, indexing_status, current_price, floor_price, fdv,
			event_count, proposal_count, last_tx_hash, summary_json
		)
		SELECT
			?, ?, 'healthy', ?, ?,
			CAST(? AS DECIMAL(36,18)) * CAST(? AS DECIMAL(36,18)),
			(SELECT COUNT(1) FROM chain_events WHERE project_address = ?),
			(SELECT COUNT(1) FROM project_governance_proposals WHERE project_address = ?),
			(SELECT tx_hash FROM chain_events WHERE project_address = ? ORDER BY block_number DESC, log_index DESC LIMIT 1),
			CAST(? AS JSON)
		ON DUPLICATE KEY UPDATE
			state = VALUES(state),
			indexing_status = VALUES(indexing_status),
			current_price = VALUES(current_price),
			floor_price = VALUES(floor_price),
			fdv = VALUES(fdv),
			event_count = VALUES(event_count),
			proposal_count = VALUES(proposal_count),
			last_tx_hash = VALUES(last_tx_hash),
			summary_json = VALUES(summary_json),
			updated_at = CURRENT_TIMESTAMP(3)
	`, projectAddress, state.ProjectState, state.CurrentPrice, state.FloorPrice, state.CurrentPrice, state.SupplyTotal,
		projectAddress, projectAddress, projectAddress, string(raw))
	if err != nil {
		return err
	}

	_, err = r.store.DB().Exec(`
		UPDATE projects
		SET state = ?,
		    max_node_purchase_bps = ?,
		    buy_fee_rate = ?,
		    sell_fee_rate = ?,
		    profit_tax_rate = ?,
		    fee_floor_bps = ?,
		    fee_node_bps = ?,
		    fee_issuer_bps = ?,
		    fee_platform_bps = ?,
		    lp_fee_node_bps = ?,
		    lp_fee_creator_bps = ?,
		    lp_fee_platform_bps = ?,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ?
	`, state.ProjectState, state.MaxNodePurchaseBps, state.BuyFeeRate, state.SellFeeRate, state.ProfitTaxRate,
		state.FeeFloorBps, state.FeeNodeBps, state.FeeIssuerBps, state.FeePlatformBps,
		state.LPFeeNodeBps, state.LPFeeCreatorBps, state.LPFeePlatformBps, projectAddress)
	return err
}

func (r *IndexerRepository) shouldPersistStateSnapshot(table string, state models.OnChainProjectState, minInterval time.Duration, poolOnly bool) (bool, error) {
	if minInterval <= 0 {
		return true, nil
	}
	if table != "project_onchain_snapshots" && table != "project_pool_snapshots" {
		return false, errors.New("unsupported snapshot table")
	}
	var raw string
	var syncedAt time.Time
	err := r.store.DB().QueryRow(`
		SELECT CAST(raw_json AS CHAR), synced_at
		FROM `+table+`
		WHERE project_address = ?
		ORDER BY block_number DESC
		LIMIT 1
	`, strings.ToLower(state.ProjectAddress)).Scan(&raw, &syncedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return true, nil
	}
	if err != nil {
		return false, err
	}
	var previous models.OnChainProjectState
	if err := json.Unmarshal([]byte(raw), &previous); err != nil {
		return true, nil
	}
	changed := stateSnapshotChanged(previous, state)
	if poolOnly {
		changed = poolSnapshotChanged(previous, state)
	}
	return changed || time.Since(syncedAt) >= minInterval, nil
}

func stateSnapshotChanged(previous, current models.OnChainProjectState) bool {
	return previous.ProjectState != current.ProjectState ||
		previous.CurrentPrice != current.CurrentPrice ||
		previous.FloorPrice != current.FloorPrice ||
		previous.SupplyTotal != current.SupplyTotal ||
		previous.SupplyUserTotal != current.SupplyUserTotal ||
		previous.SupplyNode != current.SupplyNode ||
		previous.SupplyPledged != current.SupplyPledged ||
		previous.FloorPool != current.FloorPool ||
		previous.MarketPool != current.MarketPool ||
		previous.ReserveCash != current.ReserveCash ||
		previous.RatchetThreshold != current.RatchetThreshold
}

func poolSnapshotChanged(previous, current models.OnChainProjectState) bool {
	return previous.GraduatedPoolID != current.GraduatedPoolID ||
		previous.GraduationAdapter != current.GraduationAdapter ||
		previous.GraduationHookOrLock != current.GraduationHookOrLock ||
		previous.LPFeeNodeBps != current.LPFeeNodeBps ||
		previous.LPFeeCreatorBps != current.LPFeeCreatorBps ||
		previous.LPFeePlatformBps != current.LPFeePlatformBps
}

func (r *IndexerRepository) insertPlatformIncomeRecord(event models.IndexedChainEvent) error {
	raw := event.RawJSON
	if strings.TrimSpace(raw) == "" {
		raw = "{}"
	}
	incomeID := stringFromPayload(raw, "incomeId")
	if incomeID == "" {
		incomeID = strings.ToLower(event.TxHash)
	}
	project := payloadAddress(raw, "project")
	token := payloadAddress(raw, "token")
	if token == "" {
		token = strings.ToLower(strings.TrimSpace(web.AppConfig.DefaultString("chain_stable_token", "")))
	}
	amount := decimalFromWeiString(stringFromPayload(raw, "amount"))
	source := strings.TrimSpace(stringFromPayload(raw, "source"))
	if source == "" {
		source = "project_creation_fee"
	}
	incomeReference := stringFromPayload(raw, "incomeReference")
	_, err := r.store.DB().Exec(`
		INSERT INTO treasury_income_records (
			income_id, project_address, token_address, amount, source, income_reference,
			tx_hash, block_number, block_time, raw_json
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE
			project_address = VALUES(project_address),
			token_address = VALUES(token_address),
			amount = VALUES(amount),
			source = VALUES(source),
			income_reference = VALUES(income_reference),
			block_number = VALUES(block_number),
			block_time = VALUES(block_time),
			raw_json = VALUES(raw_json)
	`, incomeID, nullableString(project), token, amount, source, nullableString(incomeReference),
		strings.ToLower(event.TxHash), event.BlockNumber, event.BlockTime, raw)
	if err == nil {
		_, _ = r.store.DB().Exec(`
			INSERT INTO admin_action_audit_logs (actor_address, action_type, target_type, target_id, tx_hash, metadata_json)
			VALUES ('0x0000000000000000000000000000000000000000', 'treasury_income_indexed', 'treasury_income', ?, ?, CAST(? AS JSON))
		`, incomeID, strings.ToLower(event.TxHash), raw)
	}
	return err
}

func (r *IndexerRepository) insertLPFeeDistribution(event models.IndexedChainEvent) error {
	raw := event.RawJSON
	if strings.TrimSpace(raw) == "" {
		raw = "{}"
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO lp_fee_distributions (
			project_address, tx_hash, log_index, burned_tokens, distributed_stable,
			event_timestamp, block_number, block_time, raw_json
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE
			burned_tokens = VALUES(burned_tokens),
			distributed_stable = VALUES(distributed_stable),
			event_timestamp = VALUES(event_timestamp),
			block_number = VALUES(block_number),
			block_time = VALUES(block_time),
			raw_json = VALUES(raw_json)
	`, strings.ToLower(event.ProjectAddress), strings.ToLower(event.TxHash), event.LogIndex,
		decimalFromWeiString(stringFromPayload(raw, "burnedTokens")),
		decimalFromWeiString(stringFromPayload(raw, "distributedUsdt")),
		0, event.BlockNumber, event.BlockTime, raw)
	return err
}

type feeSplitContext struct {
	FloorBps      int64
	NodeBps       int64
	IssuerBps     int64
	PlatformBps   int64
	LPNodeBps     int64
	LPCreatorBps  int64
	LPPlatformBps int64
	Issuer        string
	Platform      string
}

func (r *IndexerRepository) insertOperationLedgerFromEvent(event models.IndexedChainEvent) error {
	action := operationActionFromEvent(event.EventName)
	amount := operationAmountFromEvent(event)
	return NewMarketRepository(r.store).InsertOperationLedger(models.OperationLedgerItem{
		ActorAddress:   event.UserAddress,
		ActorRole:      "chain_user",
		Source:         "chain",
		Action:         action,
		TargetType:     "project",
		TargetID:       strings.ToLower(event.ProjectAddress),
		ProjectAddress: event.ProjectAddress,
		TxHash:         event.TxHash,
		Amount:         amount,
		TokenSymbol:    operationTokenSymbol(event.EventName),
		Status:         "success",
		ChainID:        event.ChainID,
		BlockNumber:    event.BlockNumber,
		BlockTime:      event.BlockTime,
		MetadataJSON:   event.RawJSON,
	})
}

func (r *IndexerRepository) insertTradeFeeIncomeLedger(event models.IndexedChainEvent, incomeType string, totalFee string) error {
	if normalizeDecimal(totalFee) == "0" {
		return nil
	}
	ctx := r.latestFeeSplitContext(event.ProjectAddress)
	entries := []struct {
		kind      string
		recipient string
		bps       int64
	}{
		{"floor", strings.ToLower(event.ProjectAddress), ctx.FloorBps},
		{"node", strings.ToLower(event.ProjectAddress), ctx.NodeBps},
		{"issuer", ctx.Issuer, ctx.IssuerBps},
		{"platform", ctx.Platform, ctx.PlatformBps},
	}
	for _, entry := range entries {
		if entry.recipient == "" || entry.bps == 0 {
			continue
		}
		if err := NewMarketRepository(r.store).InsertFeeIncomeLedger(models.FeeIncomeLedgerItem{
			ProjectAddress:   event.ProjectAddress,
			RecipientAddress: entry.recipient,
			IncomeType:       incomeType + "_" + entry.kind,
			TokenSymbol:      "Stable",
			Amount:           decimalMulDiv(totalFee, strconv.FormatInt(entry.bps, 10), "10000"),
			Source:           "chain",
			SourceTxHash:     event.TxHash,
			SourceEvent:      event.EventName,
			ChainID:          event.ChainID,
			BlockNumber:      event.BlockNumber,
			BlockTime:        event.BlockTime,
			MetadataJSON:     event.RawJSON,
		}); err != nil {
			return err
		}
	}
	return nil
}

func (r *IndexerRepository) insertProfitTaxIncomeLedger(event models.IndexedChainEvent) error {
	raw := event.RawJSON
	totalTax := decimalFromWeiString(stringFromPayload(raw, "tax"))
	if normalizeDecimal(totalTax) == "0" {
		return nil
	}
	ctx := r.latestFeeSplitContext(event.ProjectAddress)
	floorPart := decimalFromWeiString(stringFromPayload(raw, "floorPart"))
	issuerPart := decimalFromWeiString(stringFromPayload(raw, "issuerPart"))
	platformPart := decimalFromWeiString(stringFromPayload(raw, "platformPart"))
	nodePart := decimalSub(decimalSub(decimalSub(totalTax, floorPart), issuerPart), platformPart)
	parts := []struct {
		kind      string
		recipient string
		amount    string
	}{
		{"floor", strings.ToLower(event.ProjectAddress), floorPart},
		{"node", strings.ToLower(event.ProjectAddress), nodePart},
		{"issuer", ctx.Issuer, issuerPart},
		{"platform", ctx.Platform, platformPart},
	}
	for _, part := range parts {
		if part.recipient == "" || normalizeDecimal(part.amount) == "0" {
			continue
		}
		if err := NewMarketRepository(r.store).InsertFeeIncomeLedger(models.FeeIncomeLedgerItem{
			ProjectAddress:   event.ProjectAddress,
			RecipientAddress: part.recipient,
			IncomeType:       "profit_tax_" + part.kind,
			TokenSymbol:      "Stable",
			Amount:           part.amount,
			Source:           "chain",
			SourceTxHash:     event.TxHash,
			SourceEvent:      event.EventName,
			ChainID:          event.ChainID,
			BlockNumber:      event.BlockNumber,
			BlockTime:        event.BlockTime,
			MetadataJSON:     event.RawJSON,
		}); err != nil {
			return err
		}
	}
	return nil
}

func (r *IndexerRepository) insertPlatformIncomeLedger(event models.IndexedChainEvent) error {
	project := payloadAddress(event.RawJSON, "project")
	ctx := r.latestFeeSplitContext(firstNonEmptyRepo(project, event.ProjectAddress))
	recipient := payloadAddress(event.RawJSON, "payout")
	if recipient == "" {
		recipient = ctx.Platform
	}
	if recipient == "" {
		recipient = strings.ToLower(event.ContractAddress)
	}
	return NewMarketRepository(r.store).InsertFeeIncomeLedger(models.FeeIncomeLedgerItem{
		ProjectAddress:   project,
		RecipientAddress: recipient,
		IncomeType:       "project_creation_fee",
		TokenAddress:     strings.ToLower(strings.TrimSpace(web.AppConfig.DefaultString("chain_stable_token", ""))),
		TokenSymbol:      "Stable",
		Amount:           decimalFromWeiString(stringFromPayload(event.RawJSON, "amount")),
		Source:           "chain",
		SourceTxHash:     event.TxHash,
		SourceEvent:      event.EventName,
		ChainID:          event.ChainID,
		BlockNumber:      event.BlockNumber,
		BlockTime:        event.BlockTime,
		MetadataJSON:     event.RawJSON,
	})
}

func (r *IndexerRepository) insertLPFeeIncomeLedger(event models.IndexedChainEvent) error {
	distributed := decimalFromWeiString(stringFromPayload(event.RawJSON, "distributedUsdt"))
	if normalizeDecimal(distributed) == "0" {
		return nil
	}
	ctx := r.latestFeeSplitContext(event.ProjectAddress)
	entries := []struct {
		kind      string
		recipient string
		amount    string
	}{
		{"node", strings.ToLower(event.ProjectAddress), decimalFromWeiString(stringFromPayload(event.RawJSON, "nodePart"))},
		{"creator", ctx.Issuer, decimalFromWeiString(stringFromPayload(event.RawJSON, "creatorPart"))},
		{"platform", ctx.Platform, decimalFromWeiString(stringFromPayload(event.RawJSON, "platformPart"))},
	}
	for _, entry := range entries {
		if entry.recipient == "" || normalizeDecimal(entry.amount) == "0" {
			continue
		}
		if err := NewMarketRepository(r.store).InsertFeeIncomeLedger(models.FeeIncomeLedgerItem{
			ProjectAddress:   event.ProjectAddress,
			RecipientAddress: entry.recipient,
			IncomeType:       "lp_fee_" + entry.kind,
			TokenSymbol:      "Stable",
			Amount:           entry.amount,
			Source:           "chain",
			SourceTxHash:     event.TxHash,
			SourceEvent:      event.EventName,
			ChainID:          event.ChainID,
			BlockNumber:      event.BlockNumber,
			BlockTime:        event.BlockTime,
			MetadataJSON:     event.RawJSON,
		}); err != nil {
			return err
		}
	}
	return nil
}

func (r *IndexerRepository) insertFeePolicySnapshotFromEvent(event models.IndexedChainEvent) error {
	ctx := r.latestFeeSplitContext(event.ProjectAddress)
	raw := event.RawJSON
	var nextVersion int
	if err := r.store.DB().QueryRow(`
		SELECT COALESCE(MAX(version), 0) + 1 FROM project_fee_snapshots WHERE project_address = ?
	`, strings.ToLower(event.ProjectAddress)).Scan(&nextVersion); err != nil {
		return err
	}
	_, err := r.store.DB().Exec(`
		INSERT IGNORE INTO project_fee_snapshots (
			project_address, version, status, source, buy_fee_rate, sell_fee_rate, profit_tax_rate,
			fee_floor_bps, fee_node_bps, fee_issuer_bps, fee_platform_bps,
			lp_fee_node_bps, lp_fee_creator_bps, lp_fee_platform_bps, platform_payout_addr,
			effective_block, effective_tx_hash, effective_at, created_by, metadata_json
		) VALUES (?, ?, 'active', 'chain_event', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
	`, strings.ToLower(event.ProjectAddress), nextVersion,
		defaultString(stringFromPayload(raw, "buyFeeRate"), "0"),
		defaultString(stringFromPayload(raw, "sellFeeRate"), "0"),
		defaultString(stringFromPayload(raw, "profitTaxRate"), "0"),
		intFromPayload(raw, "floorBps"), intFromPayload(raw, "nodeBps"), intFromPayload(raw, "issuerBps"), intFromPayload(raw, "platformBps"),
		ctx.LPNodeBps, ctx.LPCreatorBps, ctx.LPPlatformBps, ctx.Platform,
		event.BlockNumber, strings.ToLower(event.TxHash), nullableTimeString(event.BlockTime), zeroAddress(), raw)
	return err
}

func (r *IndexerRepository) applyPlatformPayoutUpdated(event models.IndexedChainEvent) error {
	newPayout := payloadAddress(event.RawJSON, "newPayout")
	if newPayout == "" || newPayout == zeroAddress() {
		return nil
	}
	_, err := r.store.DB().Exec(`
		UPDATE projects SET platform_payout_addr = ?, updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ?
	`, newPayout, strings.ToLower(event.ProjectAddress))
	if err != nil {
		return err
	}
	ctx := r.latestFeeSplitContext(event.ProjectAddress)
	ctx.Platform = newPayout
	var nextVersion int
	if err := r.store.DB().QueryRow(`
		SELECT COALESCE(MAX(version), 0) + 1 FROM project_fee_snapshots WHERE project_address = ?
	`, strings.ToLower(event.ProjectAddress)).Scan(&nextVersion); err != nil {
		return err
	}
	_, err = r.store.DB().Exec(`
		INSERT IGNORE INTO project_fee_snapshots (
			project_address, version, status, source, buy_fee_rate, sell_fee_rate, profit_tax_rate,
			fee_floor_bps, fee_node_bps, fee_issuer_bps, fee_platform_bps,
			lp_fee_node_bps, lp_fee_creator_bps, lp_fee_platform_bps, platform_payout_addr,
			effective_block, effective_tx_hash, effective_at, created_by, metadata_json
		)
		SELECT project_address, ?, 'active', 'chain_event', buy_fee_rate, sell_fee_rate, profit_tax_rate,
		       ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON)
		FROM projects WHERE project_address = ?
	`, nextVersion, ctx.FloorBps, ctx.NodeBps, ctx.IssuerBps, ctx.PlatformBps,
		ctx.LPNodeBps, ctx.LPCreatorBps, ctx.LPPlatformBps, ctx.Platform,
		event.BlockNumber, strings.ToLower(event.TxHash), nullableTimeString(event.BlockTime), zeroAddress(), event.RawJSON, strings.ToLower(event.ProjectAddress))
	return err
}

func (r *IndexerRepository) latestFeeSplitContext(projectAddress string) feeSplitContext {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	ctx := feeSplitContext{
		FloorBps:      7500,
		NodeBps:       1250,
		IssuerBps:     625,
		PlatformBps:   625,
		LPNodeBps:     5000,
		LPCreatorBps:  2500,
		LPPlatformBps: 2500,
	}
	_ = r.store.DB().QueryRow(`
		SELECT issuer_address, platform_payout_addr
		FROM projects
		WHERE project_address = ?
	`, projectAddress).Scan(&ctx.Issuer, &ctx.Platform)
	_ = r.store.DB().QueryRow(`
		SELECT fee_floor_bps, fee_node_bps, fee_issuer_bps, fee_platform_bps,
		       lp_fee_node_bps, lp_fee_creator_bps, lp_fee_platform_bps, platform_payout_addr
		FROM project_fee_snapshots
		WHERE project_address = ? AND status = 'active'
		ORDER BY effective_block DESC, version DESC
		LIMIT 1
	`, projectAddress).Scan(&ctx.FloorBps, &ctx.NodeBps, &ctx.IssuerBps, &ctx.PlatformBps,
		&ctx.LPNodeBps, &ctx.LPCreatorBps, &ctx.LPPlatformBps, &ctx.Platform)
	ctx.Issuer = strings.ToLower(strings.TrimSpace(ctx.Issuer))
	ctx.Platform = strings.ToLower(strings.TrimSpace(ctx.Platform))
	return ctx
}

func operationActionFromEvent(eventName string) string {
	replacer := strings.NewReplacer("ProjectCreated", "create_project", "NodeSubscribed", "subscribe_node",
		"Buy", "buy", "Sell", "sell", "ProfitTaxCharged", "profit_tax", "PledgeCreated", "pledge_buy",
		"Unpledged", "unpledge", "FeesClaimed", "claim_fees", "TaxesClaimed", "claim_taxes",
		"LPFeeDistributed", "lp_fee_distributed", "PlatformIncomeRecorded", "treasury_income",
		"FeePolicyUpdated", "fee_policy_updated", "PlatformPayoutUpdated", "platform_payout_updated")
	action := replacer.Replace(eventName)
	if action == eventName {
		return strings.ToLower(eventName)
	}
	return action
}

func operationAmountFromEvent(event models.IndexedChainEvent) string {
	switch event.EventName {
	case "Buy", "Sell":
		return decimalFromWeiString(stringFromPayload(event.RawJSON, "fee"))
	case "ProfitTaxCharged":
		return decimalFromWeiString(stringFromPayload(event.RawJSON, "tax"))
	case "NodeSubscribed":
		return decimalFromWeiString(stringFromPayload(event.RawJSON, "usdtAmount"))
	case "PledgeCreated":
		return decimalFromWeiString(stringFromPayload(event.RawJSON, "userPay"))
	case "LPFeeDistributed":
		return decimalFromWeiString(stringFromPayload(event.RawJSON, "distributedUsdt"))
	case "PlatformIncomeRecorded", "FeesClaimed", "TaxesClaimed":
		return decimalFromWeiString(stringFromPayload(event.RawJSON, "amount"))
	default:
		return ""
	}
}

func operationTokenSymbol(eventName string) string {
	switch eventName {
	case "Buy", "Sell", "ProfitTaxCharged", "NodeSubscribed", "PledgeCreated", "LPFeeDistributed", "PlatformIncomeRecorded", "FeesClaimed", "TaxesClaimed":
		return "Stable"
	default:
		return ""
	}
}

func firstNonEmptyRepo(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func nullableAddress(address string) interface{} {
	address = strings.ToLower(strings.TrimSpace(address))
	if address == "" {
		return nil
	}
	return address
}

func nullableString(value string) interface{} {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	return value
}

func stringFromPayload(rawJSON string, key string) string {
	var payload map[string]interface{}
	if err := json.Unmarshal([]byte(rawJSON), &payload); err != nil {
		return ""
	}
	value, ok := payload[key]
	if !ok || value == nil {
		return ""
	}
	switch typed := value.(type) {
	case string:
		return typed
	case json.Number:
		return typed.String()
	default:
		return strings.TrimSpace(strings.Trim(strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(jsonValueToString(typed)), "\n", ""), "\r", ""), `"`))
	}
}

func payloadAddress(rawJSON string, key string) string {
	address := strings.ToLower(strings.TrimSpace(stringFromPayload(rawJSON, key)))
	if address == "" || address == zeroAddress() {
		return address
	}
	return address
}

func zeroAddress() string {
	return "0x0000000000000000000000000000000000000000"
}

func intFromPayload(rawJSON string, key string) int64 {
	value := stringFromPayload(rawJSON, key)
	if value == "" {
		return 0
	}
	parsed, ok := new(big.Int).SetString(value, 10)
	if !ok {
		return 0
	}
	return parsed.Int64()
}

func uintFromPayload(rawJSON string, key string) uint64 {
	value := stringFromPayload(rawJSON, key)
	if value == "" {
		return 0
	}
	parsed, ok := new(big.Int).SetString(value, 10)
	if !ok || parsed.Sign() < 0 {
		return 0
	}
	return parsed.Uint64()
}

func boolFromPayload(rawJSON string, key string) bool {
	switch strings.ToLower(strings.TrimSpace(stringFromPayload(rawJSON, key))) {
	case "true", "1":
		return true
	default:
		return false
	}
}

func jsonValueToString(value interface{}) string {
	raw, err := json.Marshal(value)
	if err != nil {
		return ""
	}
	return string(raw)
}

func decimalFromWeiString(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return "0"
	}
	sign := ""
	if strings.HasPrefix(value, "-") {
		sign = "-"
		value = strings.TrimPrefix(value, "-")
	}
	integer, ok := new(big.Int).SetString(value, 10)
	if !ok {
		return "0"
	}
	rat := new(big.Rat).SetFrac(integer, new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil))
	out := rat.FloatString(18)
	if sign == "-" && out != "0.000000000000000000" {
		return "-" + trimDecimal(out)
	}
	return trimDecimal(out)
}

func normalizeDecimal(value string) string {
	value = strings.TrimSpace(value)
	if value == "" || value == "-" {
		return "0"
	}
	if strings.HasPrefix(value, "-") {
		rest := normalizeDecimal(strings.TrimPrefix(value, "-"))
		if rest == "0" {
			return "0"
		}
		return "-" + rest
	}
	return trimDecimal(value)
}

func decimalSub(left string, right string) string {
	l, ok := new(big.Rat).SetString(normalizeDecimal(left))
	if !ok {
		l = new(big.Rat)
	}
	r, ok := new(big.Rat).SetString(normalizeDecimal(right))
	if !ok {
		r = new(big.Rat)
	}
	return trimDecimal(new(big.Rat).Sub(l, r).FloatString(18))
}

func decimalMul(left string, right string) string {
	l, ok := new(big.Rat).SetString(normalizeDecimal(left))
	if !ok {
		l = new(big.Rat)
	}
	r, ok := new(big.Rat).SetString(normalizeDecimal(right))
	if !ok {
		r = new(big.Rat)
	}
	return trimDecimal(new(big.Rat).Mul(l, r).FloatString(18))
}

func decimalFloorMul(left string, right string) string {
	l, ok := new(big.Rat).SetString(normalizeDecimal(left))
	if !ok {
		return "0"
	}
	r, ok := new(big.Rat).SetString(normalizeDecimal(right))
	if !ok {
		return "0"
	}
	product := new(big.Rat).Mul(l, r)
	if product.Sign() <= 0 {
		return "0"
	}
	return new(big.Int).Quo(product.Num(), product.Denom()).String()
}

func decimalSign(value string) int {
	rat, ok := new(big.Rat).SetString(normalizeDecimal(value))
	if !ok {
		return 0
	}
	return rat.Sign()
}

func decimalMulDiv(left string, numerator string, denominator string) string {
	l, ok := new(big.Rat).SetString(normalizeDecimal(left))
	if !ok {
		l = new(big.Rat)
	}
	n, ok := new(big.Rat).SetString(normalizeDecimal(numerator))
	if !ok {
		n = new(big.Rat)
	}
	d, ok := new(big.Rat).SetString(normalizeDecimal(denominator))
	if !ok || d.Sign() == 0 {
		return "0"
	}
	out := new(big.Rat).Mul(l, n)
	out.Quo(out, d)
	return trimDecimal(out.FloatString(18))
}

func nullStringValue(value sql.NullString) string {
	if value.Valid {
		return value.String
	}
	return "0"
}

func trimDecimal(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return "0"
	}
	if strings.Contains(value, ".") {
		value = strings.TrimRight(value, "0")
		value = strings.TrimRight(value, ".")
	}
	if value == "" || value == "-0" {
		return "0"
	}
	return value
}

func NowForIndexer() string {
	return time.Now().Format("2006-01-02 15:04:05.000")
}
