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
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/go-sql-driver/mysql"

	"seedx-launchpad/backend/internal/timeutil"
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

func (r *IndexerRepository) ListUserClaimableAddressesDue(projectAddress string, refreshInterval time.Duration, limit int) ([]string, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if refreshInterval <= 0 {
		refreshInterval = 30 * time.Second
	}
	if limit <= 0 {
		limit = 10
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	refreshBefore := time.Now().Add(-refreshInterval)
	rows, err := r.store.DB().Query(`
		SELECT refs.address
		FROM (
			SELECT address FROM user_project_positions WHERE project_address = ?
			UNION
			SELECT issuer_address FROM projects WHERE project_address = ?
			UNION
			SELECT platform_payout_addr FROM projects WHERE project_address = ?
		) refs
		LEFT JOIN user_project_positions upp
			ON upp.project_address = ? AND upp.address = refs.address
		WHERE refs.address <> ''
		  AND refs.address <> '0x0000000000000000000000000000000000000000'
		  AND (upp.claimables_synced_at IS NULL OR upp.claimables_synced_at <= ?)
		ORDER BY upp.claimables_synced_at IS NULL DESC, upp.claimables_synced_at ASC, refs.address ASC
		LIMIT ?
	`, projectAddress, projectAddress, projectAddress, projectAddress, refreshBefore, limit)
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

func (r *IndexerRepository) SaveUserClaimables(projectAddress, address, feeStable, taxStable, unlockedToken, altToken, pledgeCostBasis string, blockNumber uint64) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	address = strings.ToLower(strings.TrimSpace(address))
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	_, err := r.store.DB().Exec(`
		INSERT INTO user_project_positions (
			address, project_address, claimable_fee_stable, claimable_tax_stable,
			claimable_unlocked_token, claimable_alt_token, pledge_cost_basis_stable,
			claimables_synced_at, updated_block
		) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3), ?)
		ON DUPLICATE KEY UPDATE
			claimable_fee_stable = VALUES(claimable_fee_stable),
			claimable_tax_stable = VALUES(claimable_tax_stable),
			claimable_unlocked_token = VALUES(claimable_unlocked_token),
			claimable_alt_token = VALUES(claimable_alt_token),
			pledge_cost_basis_stable = VALUES(pledge_cost_basis_stable),
			claimables_synced_at = CURRENT_TIMESTAMP(3),
			updated_block = GREATEST(updated_block, VALUES(updated_block))
	`, address, projectAddress, feeStable, taxStable, unlockedToken, altToken, pledgeCostBasis, blockNumber)
	return err
}

func (r *IndexerRepository) GetCheckpoint(indexerName string, chainID int64, contractAddress string) (uint64, error) {
	block, _, err := r.GetCheckpointState(indexerName, chainID, contractAddress)
	return block, err
}

func (r *IndexerRepository) GetCheckpointState(indexerName string, chainID int64, contractAddress string) (uint64, string, error) {
	if !r.IsAvailable() {
		return 0, "", errors.New("mysql store unavailable")
	}
	contractAddress = strings.ToLower(strings.TrimSpace(contractAddress))
	var block sql.NullInt64
	var blockHash sql.NullString
	err := r.store.DB().QueryRow(`
		SELECT last_scanned_block, last_scanned_block_hash
		FROM indexer_checkpoints
		WHERE indexer_name = ? AND chain_id = ? AND contract_address = ?
	`, indexerName, chainID, contractAddress).Scan(&block, &blockHash)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, "", nil
	}
	if err != nil {
		return 0, "", err
	}
	if !block.Valid || block.Int64 < 0 {
		return 0, "", nil
	}
	return uint64(block.Int64), strings.ToLower(strings.TrimSpace(blockHash.String)), nil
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

func (r *IndexerRepository) SaveScanProgressBatch(indexerName, workerName string, chainID int64, contractAddresses []string, latestSeenBlock, lastScannedBlock uint64, lastScannedBlockHash string, lastRunAt time.Time) error {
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
		indexerName = "seedx_event_indexer"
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
	checkpointArgs := make([]interface{}, 0, len(addresses)*6)
	statusValues := make([]string, 0, len(addresses))
	statusArgs := make([]interface{}, 0, len(addresses)*7)
	lag := uint64(0)
	if latestSeenBlock > lastScannedBlock {
		lag = latestSeenBlock - lastScannedBlock
	}
	for _, address := range addresses {
		checkpointValues = append(checkpointValues, "(?, ?, ?, ?, ?, ?)")
		checkpointArgs = append(checkpointArgs, indexerName, chainID, address, lastScannedBlock, nullableString(strings.ToLower(strings.TrimSpace(lastScannedBlockHash))), lastScannedBlock)
		statusValues = append(statusValues, "(?, ?, ?, ?, ?, ?, ?)")
		statusArgs = append(statusArgs, workerName, chainID, address, latestSeenBlock, lastScannedBlock, lag, lastRunAt)
	}
	if _, err := tx.Exec(`
		INSERT INTO indexer_checkpoints (
			indexer_name, chain_id, contract_address, last_scanned_block, last_scanned_block_hash, last_finalized_block
		) VALUES `+strings.Join(checkpointValues, ",")+`
		ON DUPLICATE KEY UPDATE
			last_scanned_block = VALUES(last_scanned_block),
			last_scanned_block_hash = VALUES(last_scanned_block_hash),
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

func (r *IndexerRepository) RewindForReorg(chainID int64, rewindBlock uint64) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	if rewindBlock == 0 {
		rewindBlock = 1
	}
	tx, err := r.store.DB().Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`DELETE FROM indexer_event_failures WHERE chain_id = ? AND block_number >= ?`, chainID, rewindBlock); err != nil && !isMissingDiagnosticTable(err) {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM chain_events WHERE chain_id = ? AND block_number >= ?`, chainID, rewindBlock); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM projects WHERE created_block >= ?`, rewindBlock); err != nil {
		return err
	}
	rewindCheckpoint := rewindBlock - 1
	if _, err := tx.Exec(`
		UPDATE indexer_checkpoints
		SET last_scanned_block = ?, last_scanned_block_hash = NULL,
		    last_finalized_block = ?, updated_at = CURRENT_TIMESTAMP(3)
		WHERE chain_id = ?
	`, rewindCheckpoint, rewindCheckpoint, chainID); err != nil {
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
		CreateParams   struct {
			NodeCount          string `json:"nodeCount"`
			NodePrice          string `json:"nodePrice"`
			MaxNodesPerAddress string `json:"maxNodesPerAddress"`
			AltToken           string `json:"altToken"`
			AltTokenPerNode    string `json:"altTokenPerNode"`
			MinSingleBuy       string `json:"minSingleBuy"`
			FeeNodeBps         uint16 `json:"feeNodeBps"`
			FeeIssuerBps       uint16 `json:"feeIssuerBps"`
			TaxNodeBps         uint16 `json:"taxNodeBps"`
			TaxIssuerBps       uint16 `json:"taxIssuerBps"`
		} `json:"createParams"`
	}
	_ = json.Unmarshal([]byte(event.RawJSON), &payload)
	if payload.ProjectAddress == "" {
		payload.ProjectAddress = event.ProjectAddress
	}
	feeFloorBps, feeNodeBps, feeIssuerBps, feePlatformBps := uint16(6_000), uint16(2_000), uint16(1_000), uint16(1_000)
	var buyFeeRatePPM, sellFeeRatePPM, profitTaxRatePPM uint64 = 30_000, 50_000, 200_000
	queryErr := r.store.DB().QueryRow(`
		SELECT buy_fee_rate_ppm, sell_fee_rate_ppm, profit_tax_rate_ppm,
			distribution_floor_bps, distribution_node_bps, distribution_issuer_bps, distribution_platform_bps
		FROM scale_tier_configs
		WHERE tier_id = ? AND effective_block <= ?
		ORDER BY version DESC, effective_block DESC LIMIT 1
	`, strings.ToLower(payload.ScaleTier), event.BlockNumber).Scan(
		&buyFeeRatePPM, &sellFeeRatePPM, &profitTaxRatePPM,
		&feeFloorBps, &feeNodeBps, &feeIssuerBps, &feePlatformBps,
	)
	if queryErr != nil && !errors.Is(queryErr, sql.ErrNoRows) {
		return fmt.Errorf("resolve project tier policies: %w", queryErr)
	}
	effectiveFeeNodeBps, effectiveFeeIssuerBps, err := resolveIndexedProjectSplit(
		payload.CreateParams.FeeNodeBps, payload.CreateParams.FeeIssuerBps, feeNodeBps, feeIssuerBps,
	)
	if err != nil {
		return fmt.Errorf("resolve ProjectCreated fee distribution: %w", err)
	}
	effectiveTaxNodeBps, effectiveTaxIssuerBps, err := resolveIndexedProjectSplit(
		payload.CreateParams.TaxNodeBps, payload.CreateParams.TaxIssuerBps, feeNodeBps, feeIssuerBps,
	)
	if err != nil {
		return fmt.Errorf("resolve ProjectCreated tax distribution: %w", err)
	}
	_, err = r.store.DB().Exec(`
		INSERT INTO projects (
			project_address, protocol_version, token_name, token_symbol, issuer_address, scale_tier, state,
			platform_payout_addr, alt_token_address, alt_token_per_node_wei,
			node_count, node_price_stable, max_nodes_per_address,
			buy_fee_rate, sell_fee_rate, profit_tax_rate,
			fee_floor_bps, fee_node_bps, fee_issuer_bps, fee_platform_bps,
			tax_floor_bps, tax_node_bps, tax_issuer_bps, tax_platform_bps,
			min_single_buy_stable, created_tx_hash, created_block, created_at
		)
		VALUES (?, ?, ?, ?, ?, ?, 'node_sale', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			protocol_version = VALUES(protocol_version),
			token_name = COALESCE(NULLIF(VALUES(token_name), ''), token_name),
			token_symbol = COALESCE(NULLIF(VALUES(token_symbol), ''), token_symbol),
			issuer_address = COALESCE(NULLIF(VALUES(issuer_address), ''), issuer_address),
			scale_tier = COALESCE(NULLIF(VALUES(scale_tier), ''), scale_tier),
			alt_token_address = VALUES(alt_token_address),
			alt_token_per_node_wei = VALUES(alt_token_per_node_wei),
			node_count = VALUES(node_count), node_price_stable = VALUES(node_price_stable), max_nodes_per_address = VALUES(max_nodes_per_address),
			buy_fee_rate = VALUES(buy_fee_rate), sell_fee_rate = VALUES(sell_fee_rate), profit_tax_rate = VALUES(profit_tax_rate),
			fee_floor_bps = VALUES(fee_floor_bps), fee_node_bps = VALUES(fee_node_bps), fee_issuer_bps = VALUES(fee_issuer_bps), fee_platform_bps = VALUES(fee_platform_bps),
			tax_floor_bps = VALUES(tax_floor_bps), tax_node_bps = VALUES(tax_node_bps), tax_issuer_bps = VALUES(tax_issuer_bps), tax_platform_bps = VALUES(tax_platform_bps),
			min_single_buy_stable = VALUES(min_single_buy_stable),
			created_tx_hash = COALESCE(created_tx_hash, VALUES(created_tx_hash)),
			created_block = COALESCE(created_block, VALUES(created_block)),
			updated_at = CURRENT_TIMESTAMP(3)
	`, strings.ToLower(payload.ProjectAddress), web.AppConfig.DefaultString("protocol_version", "seedx_robinhood_mainnet_20260831_01982a11"), payload.TokenName, strings.ToUpper(payload.TokenSymbol),
		strings.ToLower(payload.Issuer), payload.ScaleTier, nullableAddress(payload.CreateParams.AltToken), defaultStringRepo(payload.CreateParams.AltTokenPerNode, "0"),
		defaultStringRepo(payload.CreateParams.NodeCount, "0"), decimalFromStableString(payload.CreateParams.NodePrice), defaultStringRepo(payload.CreateParams.MaxNodesPerAddress, "0"),
		formatPPMRate(buyFeeRatePPM), formatPPMRate(sellFeeRatePPM), formatPPMRate(profitTaxRatePPM),
		feeFloorBps, effectiveFeeNodeBps, effectiveFeeIssuerBps, feePlatformBps,
		feeFloorBps, effectiveTaxNodeBps, effectiveTaxIssuerBps, feePlatformBps,
		decimalFromStableString(payload.CreateParams.MinSingleBuy),
		event.TxHash, event.BlockNumber, event.BlockTime)
	if err != nil {
		return fmt.Errorf("upsert project from ProjectCreated: %w", err)
	}
	return r.applyPendingProjectMetadata(strings.ToLower(payload.ProjectAddress), strings.ToLower(payload.Issuer), strings.ToUpper(payload.TokenSymbol), event.TxHash)
}

func resolveIndexedProjectSplit(nodeBps, issuerBps, defaultNodeBps, defaultIssuerBps uint16) (uint16, uint16, error) {
	if nodeBps == 0 && issuerBps == 0 {
		return defaultNodeBps, defaultIssuerBps, nil
	}
	if uint32(nodeBps)+uint32(issuerBps) != 3_000 {
		return 0, 0, errors.New("node and issuer shares must total 3000 bps")
	}
	return nodeBps, issuerBps, nil
}

func formatPPMRate(value uint64) string {
	return fmt.Sprintf("%d.%06d", value/1_000_000, value%1_000_000)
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

func (r *IndexerRepository) InsertChainEvent(event models.IndexedChainEvent) (bool, bool, error) {
	if !r.IsAvailable() {
		return false, false, errors.New("mysql store unavailable")
	}
	result, err := r.store.DB().Exec(`
		INSERT INTO chain_events (
			chain_id, contract_address, event_name, tx_hash, log_index, block_number,
			block_time, project_address, user_address, raw_json
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE event_status = VALUES(event_status)
	`, event.ChainID, strings.ToLower(event.ContractAddress), event.EventName, event.TxHash,
		event.LogIndex, event.BlockNumber, event.BlockTime, nullableAddress(event.ProjectAddress),
		nullableAddress(event.UserAddress), event.RawJSON)
	if err != nil {
		return false, false, err
	}
	affected, _ := result.RowsAffected()
	inserted := affected == 1
	var projectionStatus string
	if err := r.store.DB().QueryRow(`
		SELECT projection_status FROM chain_events WHERE tx_hash = ? AND log_index = ?
	`, strings.ToLower(event.TxHash), event.LogIndex).Scan(&projectionStatus); err != nil {
		return inserted, false, err
	}
	return inserted, projectionStatus != "applied", nil
}

func (r *IndexerRepository) RecordIndexerEventFailure(event models.IndexedChainEvent, stage string, cause error) error {
	if !r.IsAvailable() || cause == nil {
		return nil
	}
	stage = strings.TrimSpace(stage)
	if stage == "" {
		stage = "unknown"
	}
	_, _ = r.store.DB().Exec(`
		UPDATE chain_events
		SET projection_status = 'failed', projection_error = ?, projected_at = NULL
		WHERE tx_hash = ? AND log_index = ?
	`, cause.Error(), strings.ToLower(event.TxHash), event.LogIndex)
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
	if _, err := r.store.DB().Exec(`
		UPDATE chain_events
		SET projection_status = 'applied', projection_error = NULL, projected_at = CURRENT_TIMESTAMP(3)
		WHERE tx_hash = ? AND log_index = ?
	`, strings.ToLower(event.TxHash), event.LogIndex); err != nil {
		return err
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

// ApplyEventProjection serializes and commits one event's full read-model projection.
// A concurrent worker that reaches the same event observes the applied marker and skips it.
func (r *IndexerRepository) ApplyEventProjection(event models.IndexedChainEvent) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	tx, err := r.store.DB().Begin()
	if err != nil {
		return false, err
	}
	defer tx.Rollback()

	txRepo := NewIndexerRepository(r.store.WithTx(tx))
	var projectionStatus string
	if err := txRepo.store.DB().QueryRow(`
		SELECT projection_status
		FROM chain_events
		WHERE tx_hash = ? AND log_index = ?
		FOR UPDATE
	`, strings.ToLower(event.TxHash), event.LogIndex).Scan(&projectionStatus); err != nil {
		return false, err
	}
	if projectionStatus == "applied" {
		return false, nil
	}
	if event.EventName == "ProjectCreated" {
		if err := txRepo.UpsertProjectFromCreatedEvent(event); err != nil {
			return false, err
		}
	}
	if err := txRepo.ApplyBusinessEffects(event); err != nil {
		return false, err
	}
	if err := txRepo.MarkIndexerEventResolved(event); err != nil {
		return false, err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return true, nil
}

func (r *IndexerRepository) HasFailedEventProjections(chainID int64) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	var count int
	err := r.store.DB().QueryRow(`
		SELECT COUNT(1) FROM chain_events WHERE chain_id = ? AND projection_status = 'failed'
	`, chainID).Scan(&count)
	return count > 0, err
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
		if _, err := tx.Exec(`DELETE FROM platform_revenue_forwards`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM platform_revenue_claim_items`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM platform_revenue_claim_batches`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM multisig_approvals`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM multisig_transactions`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM external_pool_positions`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM graduation_announcements`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM treasury_income_records`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM lp_fee_distributions`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM user_transactions`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM operation_ledger WHERE source = 'chain'`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM fee_income_ledger WHERE source = 'chain'`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM project_fee_snapshots WHERE source = 'chain_event'`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM project_onchain_snapshots`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM project_pool_snapshots`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM project_runtime_summaries`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM scale_tier_configs WHERE created_by = 'chain-indexer'`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM config_audit_logs WHERE source = 'chain-indexer'`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM admin_action_audit_logs WHERE actor_address = '0x0000000000000000000000000000000000000000' AND tx_hash IS NOT NULL`); err != nil {
			return err
		}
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
		if _, err := tx.Exec(`DELETE FROM point_level_history`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM team_reward_rate_history`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM point_accounts`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM team_point_profiles`); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM referral_closure`); err != nil {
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
		if _, err := tx.Exec(`DELETE FROM kline_projection_versions`); err != nil {
			return err
		}
		return tx.Commit()
	}

	if _, err := tx.Exec(`DELETE FROM user_project_positions WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM platform_revenue_forwards WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM external_pool_positions WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM graduation_announcements WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM treasury_income_records WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM lp_fee_distributions WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM user_transactions WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM operation_ledger WHERE project_address = ? AND source = 'chain'`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM fee_income_ledger WHERE project_address = ? AND source = 'chain'`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM project_fee_snapshots WHERE project_address = ? AND source = 'chain_event'`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM project_onchain_snapshots WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM project_pool_snapshots WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM project_runtime_summaries WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM project_governance_votes WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM project_governance_proposals WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	// Points are global and referral rewards can cross project boundaries. A project-only
	// replay keeps the existing point projection; rebuilding points requires a global replay.
	if _, err := tx.Exec(`DELETE FROM messages WHERE project_address = ? AND published_by = 'system-indexer'`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM price_candles WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM kline_trade_events WHERE project_address = ?`, projectAddress); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM kline_projection_versions WHERE project_address = ?`, projectAddress); err != nil {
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
	tx, err := r.store.DB().Begin()
	if err != nil {
		_ = r.insertReplayRun(startedAt, "failed", report, err)
		return nil, err
	}
	txRepo := NewIndexerRepository(r.store.WithTx(tx))
	if err := txRepo.ResetIndexedDerivedReadModels(projectAddress); err != nil {
		_ = tx.Rollback()
		_ = r.insertReplayRun(startedAt, "failed", report, err)
		return nil, err
	}

	for _, event := range events {
		if projectAddress != "" && strings.ToLower(strings.TrimSpace(event.ProjectAddress)) != projectAddress {
			report.SkippedEvents++
			continue
		}
		if event.EventName == "ProjectCreated" {
			if err := txRepo.UpsertProjectFromCreatedEvent(event); err != nil {
				_ = tx.Rollback()
				_ = r.RecordIndexerEventFailure(event, "replay_project_created", err)
				_ = r.insertReplayRun(startedAt, "failed", report, err)
				return nil, err
			}
		}
		if err := txRepo.ApplyBusinessEffects(event); err != nil {
			_ = tx.Rollback()
			_ = r.RecordIndexerEventFailure(event, "replay_business_effects", err)
			_ = r.insertReplayRun(startedAt, "failed", report, err)
			return nil, err
		}
		if err := txRepo.MarkIndexerEventResolved(event); err != nil {
			_ = tx.Rollback()
			_ = r.RecordIndexerEventFailure(event, "replay_mark_resolved", err)
			_ = r.insertReplayRun(startedAt, "failed", report, err)
			return nil, err
		}
		report.AppliedEvents++
		report.EventCounts[event.EventName]++
		report.LastBlockNumber = event.BlockNumber
		report.LastTxHash = strings.ToLower(event.TxHash)
	}
	if err := tx.Commit(); err != nil {
		_ = r.insertReplayRun(startedAt, "failed", report, err)
		return nil, err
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
	case "ScaleTierUpdated":
		return r.upsertScaleTierFromEvent(event)
	case "ScaleTierVersionUpdated":
		return r.applyScaleTierVersionFromEvent(event)
	case "TierEconomicPolicyUpdated":
		return r.insertTierEconomicPolicyAudit(event)
	case "TierDistributionPolicyUpdated":
		return r.insertTierDistributionPolicyAudit(event)
	case "CreationFeeUpdated":
		return r.insertChainConfigAudit(event, "creation_fee")
	case "TransactionSubmitted", "TransactionApproved", "TransactionExecuted":
		return r.applyMultisigEvent(event)
	case "PlatformRevenueClaimProcessed", "PlatformRevenueBatchCompleted", "PlatformRevenueForwarded":
		return r.applyPlatformRevenueClaimEvent(event)
	case "RevenueRecipientUpdated":
		return r.insertChainConfigAudit(event, "revenue_recipient")
	case "SignerAdded", "SignerRemoved", "SignerReplaced", "ThresholdUpdated":
		return r.applyMultisigConfigEvent(event)
	case "UniswapV4Graduated":
		return r.upsertUniswapV4Position(event)
	case "ProjectCreated":
		if err := r.updateUserPositionForAddress(event, event.UserAddress, "0", "0", 0, "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		if err := r.insertMessage(event, "project_created", "项目已创建", "项目已在链上创建，并进入节点认购阶段。"); err != nil {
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
		altAmount := r.projectAltTokenAmount(event, stringFromPayload(event.RawJSON, "altTokenAmount"))
		if err := r.applyAltTokenLocked(event, altAmount); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "subscribe_node", decimalFromStableString(stringFromPayload(event.RawJSON, "usdtAmount")), nodeTokenAmount)
		return r.insertMessage(event, "node_subscribed", "已认购节点", "节点认购已记录到后台。")
	case "TradingStarted":
		return r.insertMessage(event, "trading_started", "交易已开启", "节点认购结束，SeedX 曲线交易已开启。")
	case "Buy":
		tokenOut := decimalFromWeiString(stringFromPayload(event.RawJSON, "tokenOut"))
		cashIn := decimalFromStableString(stringFromPayload(event.RawJSON, "cashIn"))
		if err := r.updateUserPosition(event, tokenOut, "0", 0, "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		if _, err := r.applyPointEffect(event); err != nil {
			return err
		}
		if err := r.recordTradeForKline(event, "buy", cashIn, tokenOut); err != nil {
			return err
		}
		if err := r.insertTradeFeeIncomeLedger(event, "buy_fee", decimalFromStableString(stringFromPayload(event.RawJSON, "fee"))); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "buy", cashIn, tokenOut)
		return r.insertMessage(event, "buy", "已买入代币", "一笔买入交易已完成并写入后台。")
	case "Sell":
		tokenIn := decimalFromWeiString(stringFromPayload(event.RawJSON, "tokenIn"))
		if err := r.updateUserPosition(event, "-"+tokenIn, "0", 0, "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		cashOut := decimalFromStableString(stringFromPayload(event.RawJSON, "cashOut"))
		if err := r.recordTradeForKline(event, "sell", cashOut, tokenIn); err != nil {
			return err
		}
		if err := r.insertTradeFeeIncomeLedger(event, "sell_fee", decimalFromStableString(stringFromPayload(event.RawJSON, "fee"))); err != nil {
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
		borrowedWei := stringFromPayload(event.RawJSON, "borrowed")
		userPayWei := stringFromPayload(event.RawJSON, "userPay")
		borrowed := decimalFromStableString(borrowedWei)
		tokenDelta := decimalSub(bought, pledged)
		if err := r.updateUserPosition(event, tokenDelta, "0", 0, pledged, borrowed, "0", "0", "0"); err != nil {
			return err
		}
		userPay := decimalFromStableString(userPayWei)
		if _, err := r.applyPointEffect(event); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "pledge_buy", userPay, bought)
		return r.insertMessage(event, "pledge_created", "已发起质押买入", "质押代币已转入项目合约，并记录了对应稳定币债务。")
	case "Unpledged":
		unpledged := decimalFromWeiString(stringFromPayload(event.RawJSON, "tokenAmount"))
		unlockCost := decimalFromStableString(stringFromPayload(event.RawJSON, "unlockCost"))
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
		if err := r.updateUserPosition(event, amount, "-"+amount, 0, "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		if err := r.resetClaimableCacheField(event, "unlocked"); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "claim_unlocked", "", amount)
		return r.insertMessage(event, "unlocked_claimed", "已领取解锁代币", "已领取解锁后的节点代币。")
	case "AltTokenClaimed":
		amount := r.projectAltTokenAmount(event, stringFromPayload(event.RawJSON, "amount"))
		if err := r.applyAltTokenClaimed(event, amount); err != nil {
			return err
		}
		if err := r.resetClaimableCacheField(event, "alt"); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "claim_alt_token", "", amount)
		return r.insertMessage(event, "alt_token_claimed", "已领取附带资产", "已领取当前已归属的附带资产。")
	case "CostBasisUpdated":
		costBasis := decimalFromStableString(stringFromPayload(event.RawJSON, "costBasis"))
		if err := r.setCostBasis(event, event.UserAddress, costBasis); err != nil {
			return err
		}
		return nil
	case "FeesClaimed":
		amount := decimalFromStableString(stringFromPayload(event.RawJSON, "amount"))
		if err := r.updateUserPosition(event, "0", "0", 0, "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		if err := r.resetClaimableCacheField(event, "fee"); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "claim_fees", amount, "")
		return r.insertMessage(event, "fees_claimed", "已领取手续费", "可领取的项目手续费已提取。")
	case "TaxesClaimed":
		amount := decimalFromStableString(stringFromPayload(event.RawJSON, "amount"))
		if err := r.updateUserPosition(event, "0", "0", 0, "0", "0", "0", "0", "0"); err != nil {
			return err
		}
		if err := r.resetClaimableCacheField(event, "tax"); err != nil {
			return err
		}
		r.insertUserTransaction(event, event.UserAddress, "claim_taxes", amount, "")
		return r.insertMessage(event, "taxes_claimed", "已领取税费", "可领取的项目税费已提取。")
	case "Transfer":
		return r.applySimpleTokenTransfer(event)
	case "FloorRatchet":
		return r.insertMessage(event, "floor_ratchet", "地板价已上调", "项目地板价已向上抬升。")
	case "FloorRatchetSkipped":
		return r.insertMessage(event, "floor_ratchet_skipped", "地板价调节未触发", "本次候选地板价未达到调节阈值，链上保持原地板价。")
	case "FloorPoolReconciled":
		return r.insertMessage(event, "floor_pool_reconciled", "地板池已对账", "超出地板负债的稳定币已从地板池转入市场池。")
	case "RatchetThresholdUpdated":
		return r.applyRatchetThresholdUpdated(event)
	case "LaunchFailed":
		return r.insertMessage(event, "launch_failed", "发射失败", "节点认购结束时未达到全部名额。")
	case "RefundClaimed":
		amount := decimalFromStableString(stringFromPayload(event.RawJSON, "usdtAmount"))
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
		if err := r.applyExecutedGovernancePolicy(event); err != nil {
			return err
		}
		return r.insertMessage(event, "proposal_executed", "提案已执行", "治理提案已执行完成。")
	case "ProposalTallied":
		if err := r.markGovernanceProposalTallied(event); err != nil {
			return err
		}
		return r.insertMessage(event, "proposal_tallied", "提案已计票", "治理提案已在链上完成计票。")
	case "FeePolicyUpdated":
		// ProposalExecuted disambiguates whether this shared split payload is fee or tax policy.
		return r.insertMessage(event, "fee_policy_updated", "分账参数已更新", "节点与发射方的手续费或盈利税分配比例已按链上治理结果更新。")
	case "GraduationAnnounced":
		// The contract freezes the LP split when graduation is announced.
		if err := r.initializeLPFeePolicy(event); err != nil {
			return err
		}
		graylistRepo := NewGraylistRepository(r.store)
		if graylistRepo.IsAvailable() {
			if err := graylistRepo.InsertGraduationAnnouncementFromEvent(event); err != nil {
				return err
			}
		}
		return r.insertMessage(event, "graduation_announced", "毕业公告已发布", "项目已进入毕业公告等待期。")
	case "ExternalPoolMigrationCreated":
		return r.insertMessage(event, "amm_migration_created", "外部池迁移已创建", "毕业适配器已创建外部流动性池迁移。")
	case "GraduationExecuted":
		if err := r.applyGraduationExecuted(event); err != nil {
			return err
		}
		return r.insertMessage(event, "graduated", "项目已毕业", "项目已完成 SeedX v1 毕业迁移流程。")
	case "LPFeeDistributed":
		if _, err := r.store.DB().Exec(`UPDATE external_pool_positions SET stable_dust = 0 WHERE project_address = ?`, strings.ToLower(event.ProjectAddress)); err != nil {
			return err
		}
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

func (r *IndexerRepository) resetClaimableCacheField(event models.IndexedChainEvent, claimableType string) error {
	if event.ProjectAddress == "" || event.UserAddress == "" {
		return nil
	}
	column := ""
	switch claimableType {
	case "fee":
		column = "claimable_fee_stable"
	case "tax":
		column = "claimable_tax_stable"
	case "unlocked":
		column = "claimable_unlocked_token"
	case "alt":
		column = "claimable_alt_token"
	default:
		return fmt.Errorf("unsupported claimable cache type %q", claimableType)
	}
	_, err := r.store.DB().Exec(fmt.Sprintf(`
		UPDATE user_project_positions
		SET %s = 0,
		    claimables_synced_at = NULL,
		    updated_block = GREATEST(updated_block, ?)
		WHERE address = ? AND project_address = ?
	`, column), event.BlockNumber, strings.ToLower(strings.TrimSpace(event.UserAddress)), strings.ToLower(strings.TrimSpace(event.ProjectAddress)))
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
	if shouldIgnorePlainUserTransfer(from, to, value, contractAddress) {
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

func shouldIgnorePlainUserTransfer(from, to, value, contractAddress string) bool {
	return from == "" || to == "" || from == zeroAddress() || to == zeroAddress() ||
		from == contractAddress || to == contractAddress || from == to || normalizeDecimal(value) == "0"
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

func (r *IndexerRepository) applyAltTokenLocked(event models.IndexedChainEvent, amount string) error {
	if event.ProjectAddress == "" || event.UserAddress == "" || normalizeDecimal(amount) == "0" {
		return nil
	}
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, strings.ToLower(event.UserAddress))
	_, err := r.store.DB().Exec(`
		INSERT INTO user_project_positions (address, project_address, alt_token_locked, updated_block)
		VALUES (?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			alt_token_locked = GREATEST(0, alt_token_locked + VALUES(alt_token_locked)),
			updated_block = GREATEST(updated_block, VALUES(updated_block)),
			updated_at = CURRENT_TIMESTAMP(3)
	`, strings.ToLower(event.UserAddress), strings.ToLower(event.ProjectAddress), normalizeDecimal(amount), event.BlockNumber)
	return err
}

func (r *IndexerRepository) projectAltTokenAmount(event models.IndexedChainEvent, rawAmount string) string {
	decimals := uint8(0)
	hasDecimals := false
	payload := map[string]interface{}{}
	if json.Unmarshal([]byte(event.RawJSON), &payload) == nil {
		if raw, ok := payload["altTokenDecimals"]; ok {
			if parsed, err := strconv.ParseUint(fmt.Sprint(raw), 10, 8); err == nil {
				decimals = uint8(parsed)
				hasDecimals = true
			}
		}
	}
	if !hasDecimals {
		if err := r.store.DB().QueryRow(`SELECT alt_token_decimals FROM projects WHERE project_address = ?`, strings.ToLower(event.ProjectAddress)).Scan(&decimals); err != nil {
			decimals = 18
		}
	}
	return decimalFromUnitsString(rawAmount, decimals)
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
	snapshotVotingPower := decimalFromWeiString(stringFromPayload(event.RawJSON, "snapshotTotalVotingPower"))
	snapshotNodeEpoch := uintFromPayload(event.RawJSON, "snapshotNodeEpoch")

	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, proposer)
	_, err := r.store.DB().Exec(`
		INSERT INTO project_governance_proposals (
			project_address, proposal_id, proposer_address, action, param_id, param_key, param_label,
			value_unit, old_value, new_value, old_value_display, new_value_display, change_summary, metadata_uri,
			vote_start_time, vote_end_time, queued_time, snapshot_total_voting_power, snapshot_node_epoch,
			status, created_tx_hash, created_at
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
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
			snapshot_total_voting_power = VALUES(snapshot_total_voting_power),
			snapshot_node_epoch = VALUES(snapshot_node_epoch),
			created_tx_hash = VALUES(created_tx_hash),
			created_at = VALUES(created_at),
			updated_at = CURRENT_TIMESTAMP(3)
	`, strings.ToLower(event.ProjectAddress), proposalID, proposer, governanceParamActionLabel(paramID),
		paramID, paramKey, paramLabel, valueUnit, oldValue, newValue, oldDisplay, newDisplay, changeSummary,
		"", voteStartTime, voteEndTime, queuedTime, snapshotVotingPower, snapshotNodeEpoch,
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
	weight := decimalFromWeiString(stringFromPayload(event.RawJSON, "weight"))
	support := boolFromPayload(event.RawJSON, "support")
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, voter)
	if _, err := r.store.DB().Exec(`
		INSERT INTO project_governance_votes (
			project_address, proposal_id, voter_address, support, weight, tx_hash, block_number, block_time
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			support = VALUES(support),
			weight = VALUES(weight),
			tx_hash = VALUES(tx_hash),
			block_number = VALUES(block_number),
			block_time = VALUES(block_time)
	`, strings.ToLower(event.ProjectAddress), proposalID, voter, support, weight,
		strings.ToLower(event.TxHash), event.BlockNumber, event.BlockTime); err != nil {
		return err
	}

	var forVotes, againstVotes string
	if err := r.store.DB().QueryRow(`
		SELECT
			COALESCE(SUM(CASE WHEN support = 1 THEN weight ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN support = 0 THEN weight ELSE 0 END), 0)
		FROM project_governance_votes
		WHERE project_address = ? AND proposal_id = ?
	`, strings.ToLower(event.ProjectAddress), proposalID).Scan(&forVotes, &againstVotes); err != nil {
		return err
	}
	_, err := r.store.DB().Exec(`
		UPDATE project_governance_proposals
		SET for_votes = ?,
		    against_votes = ?,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ? AND proposal_id = ?
	`, forVotes, againstVotes, strings.ToLower(event.ProjectAddress), proposalID)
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
		    executed_block_number = ?,
		    executed_log_index = ?,
		    executed_at = ?,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ? AND proposal_id = ?
	`, strings.ToLower(event.TxHash), event.BlockNumber, event.LogIndex, event.BlockTime,
		strings.ToLower(event.ProjectAddress), proposalID)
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

// governanceParamActionLabel derives the governance action label from the current paramId contract.
func governanceParamActionLabel(paramID uint64) string {
	switch paramID {
	case 5:
		return "set_fee_issuer_bps"
	case 8:
		return "set_tax_issuer_bps"
	case 10:
		return "set_lp_fee_creator_bps"
	case 11:
		return "set_lp_fee_platform_bps"
	case 12:
		return "set_ratchet_threshold_bps"
	case 13:
		return "set_graduation_min_trading_duration"
	default:
		return "update_param"
	}
}

func governanceActionLabel(actionID uint64) string {
	return governanceParamActionLabel(actionID)
}

func governanceParamMeta(paramID uint64) (string, string, string) {
	switch paramID {
	case 5:
		return "fee_issuer_bps", "手续费发射方分配比例", "bps"
	case 8:
		return "tax_issuer_bps", "盈利税发射方分配比例", "bps"
	case 10:
		return "lp_fee_creator_bps", "毕业后 LP 项目方分配比例", "bps"
	case 11:
		return "lp_fee_platform_bps", "毕业后 LP 平台分配比例", "bps"
	case 12:
		return "ratchet_threshold_bps", "地板价调节阈值", "bps"
	case 13:
		return "graduation_min_trading_duration", "毕业最短交易周期", "seconds"
	default:
		return "unknown", "未知治理参数", ""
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
	case 5, 8, 10, 11, 12:
		return bpsToPercentDisplay(raw)
	case 13:
		seconds, ok := new(big.Rat).SetString(raw)
		if !ok {
			return raw
		}
		seconds.Quo(seconds, big.NewRat(86400, 1))
		return seconds.FloatString(2) + " 天"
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
	case 5:
		column = "fee_issuer_bps"
	case 8:
		column = "tax_issuer_bps"
	case 10:
		column = "lp_fee_creator_bps"
	case 11:
		column = "lp_fee_platform_bps"
	case 12:
		column = "ratchet_threshold_bps"
	case 13:
		column = "graduation_min_trading_duration"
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

func (r *IndexerRepository) pointMultiplier(projectAddress string, eventTime time.Time) (string, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	var tierID sql.NullString
	err := r.store.DB().QueryRow(`
		SELECT scale_tier FROM projects WHERE project_address = ?
	`, projectAddress).Scan(&tierID)
	if errors.Is(err, sql.ErrNoRows) || !tierID.Valid {
		return "1", nil
	}
	if err != nil {
		return "", err
	}
	projectConfigKey := models.ProjectPointMultiplierConfigPrefix + projectAddress
	tierConfigKey := models.PointMultiplierConfigPrefix + strings.ToLower(strings.TrimSpace(tierID.String))
	var multiplier sql.NullString
	err = r.store.DB().QueryRow(`
		SELECT JSON_UNQUOTE(JSON_EXTRACT(config_value_json, '$.multiplier'))
		FROM platform_configs
		WHERE config_key IN (?, ?) AND effective_at <= ?
		ORDER BY CASE WHEN config_key = ? THEN 0 ELSE 1 END, effective_at DESC, version DESC
		LIMIT 1
	`, projectConfigKey, tierConfigKey, eventTime.UTC(), projectConfigKey).Scan(&multiplier)
	if errors.Is(err, sql.ErrNoRows) {
		return "1", nil
	}
	if err != nil {
		return "", err
	}
	if !multiplier.Valid || decimalSign(multiplier.String) <= 0 {
		return "", errors.New("invalid point multiplier configuration")
	}
	return normalizeDecimal(multiplier.String), nil
}

func (r *IndexerRepository) pledgePointBase(projectAddress, eventTime, borrowedWei, userPayWei string, eventBlock uint64, eventLogIndex uint) (string, error) {
	var buyFeeRate sql.NullString
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if _, err := parseIndexedEventTimeStrict(eventTime); err != nil {
		return "", fmt.Errorf("invalid PledgeCreated block time: %w", err)
	}
	err := r.store.DB().QueryRow(`
		SELECT new_value FROM project_governance_proposals
		WHERE project_address = ? AND param_id = 1 AND status = 'executed'
		  AND (executed_block_number < ? OR (executed_block_number = ? AND executed_log_index < ?))
		ORDER BY executed_block_number DESC, executed_log_index DESC, proposal_id DESC LIMIT 1
	`, projectAddress, eventBlock, eventBlock, eventLogIndex).Scan(&buyFeeRate)
	if errors.Is(err, sql.ErrNoRows) {
		// Before the first fee proposal, its old_value is the immutable creation value.
		err = r.store.DB().QueryRow(`
			SELECT old_value FROM project_governance_proposals
			WHERE project_address = ? AND param_id = 1 AND status = 'executed'
			ORDER BY executed_at ASC, proposal_id ASC LIMIT 1
		`, projectAddress).Scan(&buyFeeRate)
		if err == nil && buyFeeRate.Valid {
			buyFeeRate.String = decimalMul(normalizeDecimal(buyFeeRate.String), "0.000001")
		}
	} else if err == nil && buyFeeRate.Valid {
		buyFeeRate.String = decimalMul(normalizeDecimal(buyFeeRate.String), "0.000001")
	}
	if errors.Is(err, sql.ErrNoRows) {
		err = r.store.DB().QueryRow(`SELECT buy_fee_rate FROM projects WHERE project_address = ?`, projectAddress).Scan(&buyFeeRate)
	}
	if err != nil {
		return "", err
	}
	return pledgePointBaseFromRate(borrowedWei, userPayWei, nullStringValue(buyFeeRate))
}

func pledgePointBaseFromRate(borrowedWei, userPayWei, buyFeeRate string) (string, error) {
	borrowed, ok := new(big.Int).SetString(strings.TrimSpace(borrowedWei), 10)
	if !ok || borrowed.Sign() < 0 {
		return "", errors.New("invalid PledgeCreated borrowed amount")
	}
	userPay, ok := new(big.Int).SetString(strings.TrimSpace(userPayWei), 10)
	if !ok || userPay.Sign() < 0 {
		return "", errors.New("invalid PledgeCreated userPay amount")
	}
	rate, ok := new(big.Rat).SetString(normalizeDecimal(buyFeeRate))
	if !ok || rate.Sign() < 0 {
		return "", errors.New("invalid project buy fee rate")
	}
	ppmRat := new(big.Rat).Mul(rate, new(big.Rat).SetInt64(1_000_000))
	if !ppmRat.IsInt() || !ppmRat.Num().IsInt64() {
		return "", errors.New("project buy fee rate is not an exact ppm value")
	}
	ppm := ppmRat.Num().Int64()
	if ppm < 0 || ppm > 1_000_000 {
		return "", errors.New("project buy fee rate is outside ppm range")
	}
	total := new(big.Int).Add(new(big.Int).Set(borrowed), userPay)
	denominator := big.NewInt(1_000_000 + ppm)
	candidate := new(big.Int).Div(new(big.Int).Mul(total, big.NewInt(1_000_000)), denominator)
	curveCost := (*big.Int)(nil)
	for delta := int64(-2); delta <= 2; delta++ {
		value := new(big.Int).Add(new(big.Int).Set(candidate), big.NewInt(delta))
		if value.Sign() < 0 {
			continue
		}
		fee := ceilMulPPM(value, ppm)
		if new(big.Int).Add(new(big.Int).Set(value), fee).Cmp(total) == 0 {
			curveCost = value
			break
		}
	}
	if curveCost == nil {
		return "", errors.New("PledgeCreated amounts do not match the configured buy fee")
	}
	if borrowed.Cmp(curveCost) > 0 {
		return "", errors.New("PledgeCreated borrowed amount exceeds curve cost")
	}
	fee := ceilMulPPM(curveCost, ppm)
	base := new(big.Int).Sub(userPay, fee)
	if base.Sign() <= 0 {
		return "0", nil
	}
	return decimalFromStableString(base.String()), nil
}

func ceilMulPPM(value *big.Int, ppm int64) *big.Int {
	if value == nil || value.Sign() == 0 || ppm == 0 {
		return new(big.Int)
	}
	numerator := new(big.Int).Mul(new(big.Int).Set(value), big.NewInt(ppm))
	numerator.Add(numerator, big.NewInt(999_999))
	return numerator.Div(numerator, big.NewInt(1_000_000))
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
	price := decimalFromStableString(stringFromPayload(event.RawJSON, "currentPrice"))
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
	parsed, err := parseIndexedEventTimeStrict(value)
	if err != nil {
		return time.Unix(0, 0).UTC()
	}
	return parsed
}

func parseIndexedEventTimeStrict(value string) (time.Time, error) {
	value = strings.TrimSpace(value)
	for _, layout := range []string{
		time.RFC3339Nano,
		time.RFC3339,
	} {
		if parsed, err := time.Parse(layout, value); err == nil {
			return parsed, nil
		}
	}
	for _, layout := range []string{
		"2006-01-02 15:04:05.000000",
		"2006-01-02 15:04:05.000",
		"2006-01-02 15:04:05",
	} {
		if parsed, err := timeutil.ParseBeijing(layout, value); err == nil {
			return parsed, nil
		}
	}
	return time.Time{}, fmt.Errorf("unsupported indexed event time %q", value)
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
	if strings.TrimSpace(state.MarketPrice) == "" {
		state.MarketPrice = state.CurrentPrice
	}
	if strings.TrimSpace(state.MarketPriceSource) == "" {
		state.MarketPriceSource = "bonding_curve"
	}
	if state.MarketPriceSnapshotBlock == 0 {
		state.MarketPriceSnapshotBlock = state.BlockNumber
	}
	r.hydratePrivatePolicyState(&state)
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
			project_address, block_number, project_state, current_price, market_price, market_price_source, market_price_live, floor_price,
			supply_total, supply_user_total, supply_node, supply_pledged, floor_pool,
			market_pool, reserve_cash, ratchet_threshold, raw_json
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE
			project_state = VALUES(project_state),
			current_price = VALUES(current_price),
			market_price = VALUES(market_price),
			market_price_source = VALUES(market_price_source),
			market_price_live = VALUES(market_price_live),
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
		`, projectAddress, state.BlockNumber, state.ProjectState, state.CurrentPrice, state.MarketPrice, state.MarketPriceSource, state.MarketPriceLive, state.FloorPrice,
			state.SupplyTotal, state.SupplyUserTotal, state.SupplyNode, state.SupplyPledged, state.FloorPool,
			state.MarketPool, state.ReserveCash, state.RatchetThreshold, string(raw))
		if err != nil {
			return err
		}
	}

	_, err = r.store.DB().Exec(`
		INSERT INTO project_metrics (
			project_address, p, market_price, market_price_source, market_price_live, f,
			s_total, s_user_total, s_node, s_pledged, floor_pool, market_pool, r_cash,
			fdv, circulating_market_cap, locked_market_cap, total_market_cap,
			circulating_market_cap_pct, locked_market_cap_pct,
			floor_market_cap, node_progress_pct, block_number
		)
		VALUES (
			?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
			CAST(? AS DECIMAL(36,18)) * CAST(? AS DECIMAL(36,18)),
			CAST(? AS DECIMAL(36,18)) * CAST(? AS DECIMAL(36,18)),
			CAST(? AS DECIMAL(36,18)) * (CAST(? AS DECIMAL(36,18)) + CAST(? AS DECIMAL(36,18))),
			CAST(? AS DECIMAL(36,18)) * CAST(? AS DECIMAL(36,18)),
			CASE WHEN CAST(? AS DECIMAL(36,18)) > 0 THEN CAST(? AS DECIMAL(36,18)) / CAST(? AS DECIMAL(36,18)) * 100 ELSE 0 END,
			CASE WHEN CAST(? AS DECIMAL(36,18)) > 0 THEN (CAST(? AS DECIMAL(36,18)) + CAST(? AS DECIMAL(36,18))) / CAST(? AS DECIMAL(36,18)) * 100 ELSE 0 END,
			CAST(? AS DECIMAL(36,18)) * (CAST(? AS DECIMAL(36,18)) - CAST(? AS DECIMAL(36,18))),
			?, ?
		)
		ON DUPLICATE KEY UPDATE
			p = VALUES(p), market_price = VALUES(market_price), market_price_source = VALUES(market_price_source),
			market_price_live = VALUES(market_price_live), f = VALUES(f), s_total = VALUES(s_total),
			s_user_total = VALUES(s_user_total), s_node = VALUES(s_node), s_pledged = VALUES(s_pledged),
			floor_pool = VALUES(floor_pool), market_pool = VALUES(market_pool), r_cash = VALUES(r_cash),
			fdv = VALUES(fdv), circulating_market_cap = VALUES(circulating_market_cap),
			locked_market_cap = VALUES(locked_market_cap), total_market_cap = VALUES(total_market_cap),
			circulating_market_cap_pct = VALUES(circulating_market_cap_pct),
			locked_market_cap_pct = VALUES(locked_market_cap_pct), floor_market_cap = VALUES(floor_market_cap),
			node_progress_pct = VALUES(node_progress_pct), block_number = VALUES(block_number),
			updated_at = CURRENT_TIMESTAMP(3)
	`, projectAddress, state.CurrentPrice, state.MarketPrice, state.MarketPriceSource, state.MarketPriceLive, state.FloorPrice,
		state.SupplyTotal, state.SupplyUserTotal, state.SupplyNode, state.SupplyPledged, state.FloorPool, state.MarketPool, state.ReserveCash,
		state.MarketPrice, state.SupplyTotal, state.MarketPrice, state.SupplyUserTotal,
		state.MarketPrice, state.SupplyNode, state.SupplyPledged, state.MarketPrice, state.SupplyTotal,
		state.SupplyTotal, state.SupplyUserTotal, state.SupplyTotal,
		state.SupplyTotal, state.SupplyNode, state.SupplyPledged, state.SupplyTotal,
		state.FloorPrice, state.SupplyTotal, state.SupplyPledged, state.NodeProgressPct, state.BlockNumber)
	if err != nil {
		return err
	}

	_, err = r.store.DB().Exec(`
		UPDATE projects
		SET state = ?,
		    issuer_address = CASE WHEN ? <> '' THEN ? ELSE issuer_address END,
		    platform_payout_addr = CASE WHEN ? <> '' THEN ? ELSE platform_payout_addr END,
		    stable_token_address = CASE WHEN ? <> '' THEN ? ELSE stable_token_address END,
		    curve_table_address = CASE WHEN ? <> '' THEN ? ELSE curve_table_address END,
		    graduation_adapter_address = CASE WHEN ? <> '' THEN ? ELSE graduation_adapter_address END,
		    alt_token_address = CASE WHEN ? <> '' THEN ? ELSE alt_token_address END,
		    alt_token_per_node = CASE WHEN ? <> '' THEN ? ELSE alt_token_per_node END,
		    alt_token_per_node_wei = CASE WHEN ? <> '' THEN ? ELSE alt_token_per_node_wei END,
		    alt_token_decimals = ?,
		    node_sold = ?,
		    node_count = CASE WHEN ? > 0 THEN ? ELSE node_count END,
		    node_price_stable = CASE WHEN CAST(? AS DECIMAL(36,18)) > 0 THEN ? ELSE node_price_stable END,
		    node_target_stable = CASE WHEN CAST(? AS DECIMAL(36,18)) > 0 THEN ? ELSE node_target_stable END,
		    node_token_unit = CASE WHEN CAST(? AS DECIMAL(36,18)) > 0 THEN ? ELSE node_token_unit END,
		    node_sale_deadline = CASE WHEN ? > 0 THEN ? ELSE node_sale_deadline END,
		    min_single_buy_stable = CASE WHEN CAST(? AS DECIMAL(36,18)) > 0 THEN ? ELSE min_single_buy_stable END,
		    max_nodes_per_address = CASE WHEN ? > 0 THEN ? ELSE max_nodes_per_address END,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ?
	`, state.ProjectState,
		state.Issuer, state.Issuer, state.PlatformPayout, state.PlatformPayout, state.StableToken, state.StableToken,
		state.CurveTable, state.CurveTable, state.GraduationAdapter, state.GraduationAdapter, state.AltToken, state.AltToken,
		state.AltTokenPerNode, state.AltTokenPerNode,
		state.AltTokenPerNodeWei, state.AltTokenPerNodeWei,
		state.AltTokenDecimals,
		state.NodeSold, state.NodeCount, state.NodeCount, state.NodePriceStable, state.NodePriceStable,
		state.NodeTargetStable, state.NodeTargetStable, state.NodeTokenUnit, state.NodeTokenUnit,
		state.NodeSaleDeadline, state.NodeSaleDeadline, state.MinSingleBuyStable, state.MinSingleBuyStable,
		state.MaxNodesPerAddress, state.MaxNodesPerAddress, projectAddress)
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
	`, projectAddress, state.ProjectState, state.CurrentPrice, state.FloorPrice, state.MarketPrice, state.SupplyTotal,
		projectAddress, projectAddress, projectAddress, string(raw))
	if err != nil {
		return err
	}

	_, err = r.store.DB().Exec(`
		UPDATE projects
		SET state = ?,
		    max_nodes_per_address = ?,
		    node_vesting_cliff_duration = ?,
		    node_vesting_total_duration = ?,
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
		    ratchet_threshold_bps = ?,
		    graduation_min_trading_duration = ?,
		    graduation_turnover_threshold_bps = ?,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ?
	`, state.ProjectState, state.MaxNodesPerAddress, state.NodeVestingCliffDuration, state.NodeVestingTotalDuration,
		state.BuyFeeRate, state.SellFeeRate, state.ProfitTaxRate,
		state.FeeFloorBps, state.FeeNodeBps, state.FeeIssuerBps, state.FeePlatformBps,
		state.LPFeeNodeBps, state.LPFeeCreatorBps, state.LPFeePlatformBps, state.RatchetThresholdBps,
		state.GraduationTradingDuration, state.GraduationTurnoverBps, projectAddress)
	return err
}

func (r *IndexerRepository) hydratePrivatePolicyState(state *models.OnChainProjectState) {
	if state == nil {
		return
	}
	var taxFloor, taxNode, taxIssuer, taxPlatform, lpNode, lpCreator, lpPlatform uint64
	if err := r.store.DB().QueryRow(`
		SELECT tax_floor_bps, tax_node_bps, tax_issuer_bps, tax_platform_bps,
		       lp_fee_node_bps, lp_fee_creator_bps, lp_fee_platform_bps
		FROM projects WHERE project_address = ?
	`, strings.ToLower(state.ProjectAddress)).Scan(&taxFloor, &taxNode, &taxIssuer, &taxPlatform, &lpNode, &lpCreator, &lpPlatform); err == nil {
		state.TaxFloorBps = strconv.FormatUint(taxFloor, 10)
		state.TaxNodeBps = strconv.FormatUint(taxNode, 10)
		state.TaxIssuerBps = strconv.FormatUint(taxIssuer, 10)
		state.TaxPlatformBps = strconv.FormatUint(taxPlatform, 10)
		state.LPFeeNodeBps = strconv.FormatUint(lpNode, 10)
		state.LPFeeCreatorBps = strconv.FormatUint(lpCreator, 10)
		state.LPFeePlatformBps = strconv.FormatUint(lpPlatform, 10)
	}
	var executedAt sql.NullTime
	if err := r.store.DB().QueryRow(`
		SELECT execute_time FROM graduation_announcements
		WHERE project_address = ? AND status = 'executed'
		ORDER BY id DESC LIMIT 1
	`, strings.ToLower(state.ProjectAddress)).Scan(&executedAt); err == nil && executedAt.Valid {
		state.GraduatedAt = uint64(executedAt.Time.Unix())
	}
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

func (r *IndexerRepository) upsertScaleTierFromEvent(event models.IndexedChainEvent) error {
	tierID := strings.ToLower(stringFromPayload(event.RawJSON, "scaleTier"))
	if tierID == "" {
		return errors.New("ScaleTierUpdated missing scaleTier")
	}
	versionText := stringFromPayload(event.RawJSON, "version")
	if strings.TrimSpace(versionText) == "" {
		if err := r.store.DB().QueryRow(`
			SELECT JSON_UNQUOTE(JSON_EXTRACT(raw_json, '$.version'))
			FROM chain_events
			WHERE chain_id = ? AND tx_hash = ? AND event_name = 'ScaleTierVersionUpdated'
			  AND log_index > ? AND LOWER(JSON_UNQUOTE(JSON_EXTRACT(raw_json, '$.scaleTier'))) = ?
			ORDER BY log_index ASC
			LIMIT 1
		`, event.ChainID, strings.ToLower(event.TxHash), event.LogIndex, tierID).Scan(&versionText); err != nil {
			return fmt.Errorf("find matching ScaleTierVersionUpdated: %w", err)
		}
	}
	version, err := strconv.ParseUint(versionText, 10, 64)
	if err != nil || version == 0 {
		return errors.New("ScaleTierUpdated missing matching chain version")
	}
	buyFeeRate, sellFeeRate, profitTaxRate, floorBps, nodeBps, issuerBps, platformBps, err := r.latestTierPolicies(tierID)
	if err != nil {
		return err
	}
	tierName := tierID
	switch tierID {
	case "0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922":
		tierName = "robinhood-uniswap-v4-production"
	case "0x265a80412072af9b8a45686065947236b4aaaf24e2777b955e2dd9fbae24d854":
		tierName = "sepolia-uniswap-v4-production-v2"
	case "0xf69b93da33fec6f7651972351fc39d3f24f834aea61884625878a787325a93a6":
		tierName = "sepolia-uniswap-v4-production-v1"
	case "0x86522805da929082b0e571cebd9f40404c0c87d96205c3ddb13fe05baacda0ac":
		tierName = "sepolia-uniswap-v4-debug"
	case "0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4":
		tierName = "standard-debug"
	case "0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c":
		tierName = "standard-prod-sim"
	}
	_, err = r.store.DB().Exec(`
		INSERT INTO scale_tier_configs (
			tier_id, tier_name, curve_table_address, graduation_adapter, f_open,
			min_node_count, default_node_count, max_node_count,
			min_node_price, default_node_price, max_node_price, node_sale_duration,
			node_vesting_cliff_duration, node_vesting_total_duration,
			governance_voting_period, governance_timelock, graduation_min_trading_duration,
			graduation_notice, graduation_volume_window, graduation_turnover_threshold_bps, curve_params_hash, curve_points_hash,
			curve_code_hash, curve_runtime_code_hash, curve_factory_created, curve_registered, curve_production_table,
			dependency_integrity_verified, integrity_snapshot_block, enabled,
			version, effective_block, tx_hash, log_index, effective_at, created_by
		) VALUES (
			?, ?, ?, ?, ?,
			?, ?, ?, ?, ?, ?, ?, ?, ?,
			?, ?, ?, ?, ?, ?, ?, ?,
			?, ?, ?, ?, ?, ?, ?, ?,
			?, ?, ?, ?, ?,
			'chain-indexer'
		)
		ON DUPLICATE KEY UPDATE
			tier_name = VALUES(tier_name), curve_table_address = VALUES(curve_table_address), graduation_adapter = VALUES(graduation_adapter), f_open = VALUES(f_open),
			min_node_count = VALUES(min_node_count), default_node_count = VALUES(default_node_count), max_node_count = VALUES(max_node_count),
			min_node_price = VALUES(min_node_price), default_node_price = VALUES(default_node_price), max_node_price = VALUES(max_node_price),
			node_sale_duration = VALUES(node_sale_duration),
			node_vesting_cliff_duration = VALUES(node_vesting_cliff_duration), node_vesting_total_duration = VALUES(node_vesting_total_duration),
			governance_voting_period = VALUES(governance_voting_period), governance_timelock = VALUES(governance_timelock),
			graduation_min_trading_duration = VALUES(graduation_min_trading_duration), graduation_notice = VALUES(graduation_notice), graduation_volume_window = VALUES(graduation_volume_window),
			graduation_turnover_threshold_bps = VALUES(graduation_turnover_threshold_bps),
			curve_params_hash = VALUES(curve_params_hash), curve_points_hash = VALUES(curve_points_hash),
			curve_code_hash = VALUES(curve_code_hash), curve_runtime_code_hash = VALUES(curve_runtime_code_hash),
			curve_factory_created = VALUES(curve_factory_created), curve_registered = VALUES(curve_registered), curve_production_table = VALUES(curve_production_table),
			dependency_integrity_verified = VALUES(dependency_integrity_verified), integrity_snapshot_block = VALUES(integrity_snapshot_block), enabled = VALUES(enabled),
			effective_block = VALUES(effective_block), tx_hash = VALUES(tx_hash), log_index = VALUES(log_index), effective_at = VALUES(effective_at), created_by = VALUES(created_by)
	`, tierID, tierName, payloadAddress(event.RawJSON, "curveTable"), payloadAddress(event.RawJSON, "graduationAdapter"),
		decimalFromStableString(stringFromPayload(event.RawJSON, "fOpen")),
		stringFromPayload(event.RawJSON, "minNodeCount"), stringFromPayload(event.RawJSON, "defaultNodeCount"), stringFromPayload(event.RawJSON, "maxNodeCount"),
		decimalFromStableString(stringFromPayload(event.RawJSON, "minNodePrice")), decimalFromStableString(stringFromPayload(event.RawJSON, "defaultNodePrice")), decimalFromStableString(stringFromPayload(event.RawJSON, "maxNodePrice")),
		stringFromPayload(event.RawJSON, "nodeSaleDuration"),
		stringFromPayload(event.RawJSON, "nodeVestingCliffDuration"), stringFromPayload(event.RawJSON, "nodeVestingTotalDuration"),
		stringFromPayload(event.RawJSON, "governanceVotingPeriod"), stringFromPayload(event.RawJSON, "governanceTimelock"), stringFromPayload(event.RawJSON, "graduationMinTradingDuration"),
		stringFromPayload(event.RawJSON, "graduationNotice"), stringFromPayload(event.RawJSON, "graduationVolumeWindow"), stringFromPayload(event.RawJSON, "graduationTurnoverThresholdBps"), strings.ToLower(stringFromPayload(event.RawJSON, "curveParamsHash")), strings.ToLower(stringFromPayload(event.RawJSON, "curvePointsHash")),
		strings.ToLower(stringFromPayload(event.RawJSON, "curveCodeHash")), strings.ToLower(stringFromPayload(event.RawJSON, "curveRuntimeCodeHash")),
		boolFromPayload(event.RawJSON, "curveFactoryCreated"), boolFromPayload(event.RawJSON, "curveRegistered"), boolFromPayload(event.RawJSON, "curveProductionTable"),
		boolFromPayload(event.RawJSON, "dependencyIntegrityVerified"), event.BlockNumber, boolFromPayload(event.RawJSON, "enabled"),
		version, event.BlockNumber, strings.ToLower(event.TxHash), event.LogIndex, event.BlockTime)
	if err != nil {
		return err
	}
	_, err = r.store.DB().Exec(`
		UPDATE scale_tier_configs
		SET buy_fee_rate_ppm = ?, sell_fee_rate_ppm = ?, profit_tax_rate_ppm = ?,
			distribution_floor_bps = ?, distribution_node_bps = ?,
			distribution_issuer_bps = ?, distribution_platform_bps = ?
		WHERE tier_id = ? AND version = ?
	`, buyFeeRate, sellFeeRate, profitTaxRate, floorBps, nodeBps, issuerBps, platformBps, tierID, version)
	return err
}

func (r *IndexerRepository) latestTierPolicies(tierID string) (string, string, string, string, string, string, string, error) {
	values := []string{"30000", "50000", "200000", "6000", "2000", "1000", "1000"}
	err := r.store.DB().QueryRow(`
		SELECT CAST(buy_fee_rate_ppm AS CHAR), CAST(sell_fee_rate_ppm AS CHAR),
			CAST(profit_tax_rate_ppm AS CHAR), CAST(distribution_floor_bps AS CHAR),
			CAST(distribution_node_bps AS CHAR), CAST(distribution_issuer_bps AS CHAR),
			CAST(distribution_platform_bps AS CHAR)
		FROM scale_tier_configs WHERE tier_id = ? ORDER BY version DESC LIMIT 1
	`, tierID).Scan(&values[0], &values[1], &values[2], &values[3], &values[4], &values[5], &values[6])
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return values[0], values[1], values[2], values[3], values[4], values[5], values[6], err
}

func (r *IndexerRepository) applyScaleTierVersionFromEvent(event models.IndexedChainEvent) error {
	tierID := strings.ToLower(stringFromPayload(event.RawJSON, "scaleTier"))
	versionText := stringFromPayload(event.RawJSON, "version")
	version, err := strconv.ParseUint(versionText, 10, 64)
	if tierID == "" || err != nil || version == 0 {
		return errors.New("ScaleTierVersionUpdated has invalid scaleTier or version")
	}
	result, err := r.store.DB().Exec(`
		UPDATE scale_tier_configs
		SET version = ?
		WHERE tier_id = ? AND tx_hash = ? AND effective_block = ?
	`, version, tierID, strings.ToLower(event.TxHash), event.BlockNumber)
	if err != nil {
		return err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		var exists int
		if queryErr := r.store.DB().QueryRow(`
			SELECT COUNT(1) FROM scale_tier_configs
			WHERE tier_id = ? AND tx_hash = ? AND effective_block = ? AND version = ?
		`, tierID, strings.ToLower(event.TxHash), event.BlockNumber, version).Scan(&exists); queryErr != nil {
			return queryErr
		}
		if exists == 0 {
			return errors.New("ScaleTierVersionUpdated has no matching ScaleTierUpdated projection")
		}
	}
	return nil
}

func (r *IndexerRepository) insertChainConfigAudit(event models.IndexedChainEvent, key string) error {
	_, err := r.store.DB().Exec(`
		INSERT INTO config_audit_logs (param_key, old_value, new_value, operator_address, source, tx_hash, log_index)
		VALUES (?, ?, ?, ?, 'chain-indexer', ?, ?)
		ON DUPLICATE KEY UPDATE new_value = VALUES(new_value), operator_address = VALUES(operator_address)
	`, key, stringFromPayload(event.RawJSON, "oldFee"), stringFromPayload(event.RawJSON, "newFee"), strings.ToLower(event.ContractAddress), strings.ToLower(event.TxHash), event.LogIndex)
	return err
}

func (r *IndexerRepository) insertTierEconomicPolicyAudit(event models.IndexedChainEvent) error {
	tierID := strings.ToLower(stringFromPayload(event.RawJSON, "scaleTier"))
	versionText := stringFromPayload(event.RawJSON, "version")
	version, parseErr := strconv.ParseUint(versionText, 10, 64)
	if tierID == "" || parseErr != nil || version == 0 {
		return errors.New("TierEconomicPolicyUpdated has invalid scaleTier or version")
	}
	value, err := json.Marshal(map[string]string{
		"scaleTier":        tierID,
		"buyFeeRatePpm":    stringFromPayload(event.RawJSON, "buyFeeRate"),
		"sellFeeRatePpm":   stringFromPayload(event.RawJSON, "sellFeeRate"),
		"profitTaxRatePpm": stringFromPayload(event.RawJSON, "profitTaxRate"),
		"version":          stringFromPayload(event.RawJSON, "version"),
	})
	if err != nil {
		return err
	}
	if _, err = r.store.DB().Exec(`
		INSERT INTO config_audit_logs (param_key, old_value, new_value, operator_address, source, tx_hash, log_index)
		VALUES ('tier_economic_policy', NULL, ?, ?, 'chain-indexer', ?, ?)
		ON DUPLICATE KEY UPDATE new_value = VALUES(new_value), operator_address = VALUES(operator_address)
	`, string(value), strings.ToLower(event.ContractAddress), strings.ToLower(event.TxHash), event.LogIndex); err != nil {
		return err
	}

	result, err := r.store.DB().Exec(`
		INSERT INTO scale_tier_configs (
			tier_id, tier_name, curve_table_address, graduation_adapter, f_open,
			min_node_count, default_node_count, max_node_count,
			min_node_price, default_node_price, max_node_price,
			buy_fee_rate_ppm, sell_fee_rate_ppm, profit_tax_rate_ppm,
			distribution_floor_bps, distribution_node_bps, distribution_issuer_bps, distribution_platform_bps,
			node_sale_duration, node_vesting_cliff_duration, node_vesting_total_duration,
			governance_voting_period, governance_timelock, graduation_min_trading_duration,
			graduation_notice, graduation_volume_window, graduation_turnover_threshold_bps, curve_params_hash, curve_points_hash,
			curve_code_hash, curve_runtime_code_hash, curve_factory_created, curve_registered,
			curve_production_table, dependency_integrity_verified, integrity_snapshot_block,
			enabled, version, effective_block, tx_hash, log_index, effective_at, created_by
		)
		SELECT tier_id, tier_name, curve_table_address, graduation_adapter, f_open,
			min_node_count, default_node_count, max_node_count,
			min_node_price, default_node_price, max_node_price,
			buy_fee_rate_ppm, sell_fee_rate_ppm, profit_tax_rate_ppm,
			distribution_floor_bps, distribution_node_bps, distribution_issuer_bps, distribution_platform_bps,
			node_sale_duration, node_vesting_cliff_duration, node_vesting_total_duration,
			governance_voting_period, governance_timelock, graduation_min_trading_duration,
			graduation_notice, graduation_volume_window, graduation_turnover_threshold_bps, curve_params_hash, curve_points_hash,
			curve_code_hash, curve_runtime_code_hash, curve_factory_created, curve_registered,
			curve_production_table, dependency_integrity_verified, integrity_snapshot_block,
			enabled, ?, ?, ?, ?, ?, 'chain-indexer'
		FROM scale_tier_configs
		WHERE tier_id = ?
		ORDER BY version DESC
		LIMIT 1
		ON DUPLICATE KEY UPDATE
			effective_block = VALUES(effective_block), tx_hash = VALUES(tx_hash),
			log_index = VALUES(log_index), effective_at = VALUES(effective_at), created_by = VALUES(created_by)
	`, version, event.BlockNumber, strings.ToLower(event.TxHash), event.LogIndex, event.BlockTime, tierID)
	if err != nil {
		return err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		var exists int
		if queryErr := r.store.DB().QueryRow(`
			SELECT COUNT(1) FROM scale_tier_configs
			WHERE tier_id = ? AND version = ? AND tx_hash = ? AND effective_block = ?
		`, tierID, version, strings.ToLower(event.TxHash), event.BlockNumber).Scan(&exists); queryErr != nil {
			return queryErr
		}
		if exists == 0 {
			return errors.New("TierEconomicPolicyUpdated has no prior ScaleTierUpdated projection")
		}
	}
	_, err = r.store.DB().Exec(`
		UPDATE scale_tier_configs
		SET buy_fee_rate_ppm = ?, sell_fee_rate_ppm = ?, profit_tax_rate_ppm = ?
		WHERE tier_id = ? AND version = ?
	`, stringFromPayload(event.RawJSON, "buyFeeRate"), stringFromPayload(event.RawJSON, "sellFeeRate"), stringFromPayload(event.RawJSON, "profitTaxRate"), tierID, version)
	return err
}

func (r *IndexerRepository) insertTierDistributionPolicyAudit(event models.IndexedChainEvent) error {
	tierID := strings.ToLower(stringFromPayload(event.RawJSON, "scaleTier"))
	versionText := stringFromPayload(event.RawJSON, "version")
	version, parseErr := strconv.ParseUint(versionText, 10, 64)
	floorBps := stringFromPayload(event.RawJSON, "floorBps")
	nodeBps := stringFromPayload(event.RawJSON, "nodeBps")
	issuerBps := stringFromPayload(event.RawJSON, "issuerBps")
	platformBps := stringFromPayload(event.RawJSON, "platformBps")
	if tierID == "" || parseErr != nil || version == 0 || floorBps == "" || nodeBps == "" || issuerBps == "" || platformBps == "" {
		return errors.New("TierDistributionPolicyUpdated has invalid payload")
	}
	value, err := json.Marshal(map[string]string{
		"scaleTier": tierID, "floorBps": floorBps, "nodeBps": nodeBps,
		"issuerBps": issuerBps, "platformBps": platformBps, "version": versionText,
	})
	if err != nil {
		return err
	}
	if _, err = r.store.DB().Exec(`
		INSERT INTO config_audit_logs (param_key, old_value, new_value, operator_address, source, tx_hash, log_index)
		VALUES ('tier_distribution_policy', NULL, ?, ?, 'chain-indexer', ?, ?)
		ON DUPLICATE KEY UPDATE new_value = VALUES(new_value), operator_address = VALUES(operator_address)
	`, string(value), strings.ToLower(event.ContractAddress), strings.ToLower(event.TxHash), event.LogIndex); err != nil {
		return err
	}

	result, err := r.store.DB().Exec(`
		INSERT INTO scale_tier_configs (
			tier_id, tier_name, curve_table_address, graduation_adapter, f_open,
			min_node_count, default_node_count, max_node_count, min_node_price, default_node_price, max_node_price,
			buy_fee_rate_ppm, sell_fee_rate_ppm, profit_tax_rate_ppm,
			distribution_floor_bps, distribution_node_bps, distribution_issuer_bps, distribution_platform_bps,
			node_sale_duration, node_vesting_cliff_duration, node_vesting_total_duration,
			governance_voting_period, governance_timelock, graduation_min_trading_duration,
			graduation_notice, graduation_volume_window, graduation_turnover_threshold_bps, curve_params_hash, curve_points_hash,
			curve_code_hash, curve_runtime_code_hash, curve_factory_created, curve_registered,
			curve_production_table, dependency_integrity_verified, integrity_snapshot_block,
			enabled, version, effective_block, tx_hash, log_index, effective_at, created_by
		)
		SELECT tier_id, tier_name, curve_table_address, graduation_adapter, f_open,
			min_node_count, default_node_count, max_node_count, min_node_price, default_node_price, max_node_price,
			buy_fee_rate_ppm, sell_fee_rate_ppm, profit_tax_rate_ppm, ?, ?, ?, ?,
			node_sale_duration, node_vesting_cliff_duration, node_vesting_total_duration,
			governance_voting_period, governance_timelock, graduation_min_trading_duration,
			graduation_notice, graduation_volume_window, graduation_turnover_threshold_bps, curve_params_hash, curve_points_hash,
			curve_code_hash, curve_runtime_code_hash, curve_factory_created, curve_registered,
			curve_production_table, dependency_integrity_verified, integrity_snapshot_block,
			enabled, ?, ?, ?, ?, ?, 'chain-indexer'
		FROM scale_tier_configs WHERE tier_id = ? ORDER BY version DESC LIMIT 1
		ON DUPLICATE KEY UPDATE distribution_floor_bps = VALUES(distribution_floor_bps),
			distribution_node_bps = VALUES(distribution_node_bps), distribution_issuer_bps = VALUES(distribution_issuer_bps),
			distribution_platform_bps = VALUES(distribution_platform_bps), effective_block = VALUES(effective_block),
			tx_hash = VALUES(tx_hash), log_index = VALUES(log_index), effective_at = VALUES(effective_at)
	`, floorBps, nodeBps, issuerBps, platformBps, version, event.BlockNumber, strings.ToLower(event.TxHash), event.LogIndex, event.BlockTime, tierID)
	if err != nil {
		return err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		var exists int
		if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM scale_tier_configs WHERE tier_id = ? AND version = ?`, tierID, version).Scan(&exists); err != nil {
			return err
		}
		if exists == 0 {
			return errors.New("TierDistributionPolicyUpdated has no prior tier projection")
		}
	}
	return nil
}

func (r *IndexerRepository) applyRatchetThresholdUpdated(event models.IndexedChainEvent) error {
	project := strings.ToLower(strings.TrimSpace(event.ProjectAddress))
	if project == "" {
		return errors.New("RatchetThresholdUpdated missing project address")
	}
	newValue := stringFromPayload(event.RawJSON, "newThresholdBps")
	if newValue == "" {
		return errors.New("RatchetThresholdUpdated missing newThresholdBps")
	}
	if _, err := r.store.DB().Exec(`
		UPDATE projects SET ratchet_threshold_bps = ?, updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ?
	`, newValue, project); err != nil {
		return err
	}
	return r.insertMessage(event, "ratchet_threshold_updated", "地板价调节阈值已更新", "后续交易将按新的地板价调节阈值判断是否抬升地板价。")
}

func (r *IndexerRepository) applyMultisigEvent(event models.IndexedChainEvent) error {
	contract := strings.ToLower(event.ContractAddress)
	txID := stringFromPayload(event.RawJSON, "transactionId")
	configVersion := defaultStringRepo(stringFromPayload(event.RawJSON, "configVersion"), "0")
	switch event.EventName {
	case "TransactionSubmitted":
		_, err := r.store.DB().Exec(`
			INSERT INTO multisig_transactions (
				contract_address, transaction_id, proposer_address, target_address, value_wei, calldata,
				approval_count, config_version, created_at_chain, executed, stale, submitted_tx_hash, updated_block
			) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 0, 0, ?, ?)
			ON DUPLICATE KEY UPDATE target_address = VALUES(target_address), value_wei = VALUES(value_wei), calldata = VALUES(calldata), config_version = VALUES(config_version), stale = 0, updated_block = VALUES(updated_block)
		`, contract, txID, payloadAddress(event.RawJSON, "proposer"), payloadAddress(event.RawJSON, "target"),
			defaultStringRepo(stringFromPayload(event.RawJSON, "value"), "0"), defaultStringRepo(stringFromPayload(event.RawJSON, "data"), "0x"), configVersion, parseIndexedEventTime(event.BlockTime).Unix(), strings.ToLower(event.TxHash), event.BlockNumber)
		return err
	case "TransactionApproved":
		signer := payloadAddress(event.RawJSON, "signer")
		count := stringFromPayload(event.RawJSON, "approvalCount")
		if _, err := r.store.DB().Exec(`
			INSERT INTO multisig_approvals (contract_address, transaction_id, signer_address, approval_count, tx_hash, block_number, block_time)
			VALUES (?, ?, ?, ?, ?, ?, ?)
			ON DUPLICATE KEY UPDATE approval_count = VALUES(approval_count), tx_hash = VALUES(tx_hash), block_number = VALUES(block_number), block_time = VALUES(block_time)
		`, contract, txID, signer, count, strings.ToLower(event.TxHash), event.BlockNumber, event.BlockTime); err != nil {
			return err
		}
		_, err := r.store.DB().Exec(`UPDATE multisig_transactions SET approval_count = ?, updated_block = ? WHERE contract_address = ? AND transaction_id = ?`, count, event.BlockNumber, contract, txID)
		return err
	case "TransactionExecuted":
		_, err := r.store.DB().Exec(`UPDATE multisig_transactions SET executed = 1, stale = 0, executed_tx_hash = ?, updated_block = ? WHERE contract_address = ? AND transaction_id = ?`, strings.ToLower(event.TxHash), event.BlockNumber, contract, txID)
		return err
	}
	return nil
}

func (r *IndexerRepository) applyMultisigConfigEvent(event models.IndexedChainEvent) error {
	contract := strings.ToLower(event.ContractAddress)
	configVersion := defaultStringRepo(stringFromPayload(event.RawJSON, "configVersion"), "0")
	_, err := r.store.DB().Exec(`
		UPDATE multisig_transactions
		SET stale = CASE WHEN config_version <> ? THEN 1 ELSE 0 END,
		    updated_block = GREATEST(updated_block, ?)
		WHERE contract_address = ? AND executed = 0
	`, configVersion, event.BlockNumber, contract)
	return err
}

func (r *IndexerRepository) applyPlatformRevenueClaimEvent(event models.IndexedChainEvent) error {
	contract := strings.ToLower(event.ContractAddress)
	switch event.EventName {
	case "PlatformRevenueForwarded":
		_, err := r.store.DB().Exec(`
			INSERT INTO platform_revenue_forwards (
				multisig_address, project_address, token_address, recipient_address,
				revenue_type, amount_raw, tx_hash, log_index, block_number, block_time
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON DUPLICATE KEY UPDATE
				project_address = VALUES(project_address), token_address = VALUES(token_address),
				recipient_address = VALUES(recipient_address), revenue_type = VALUES(revenue_type),
				amount_raw = VALUES(amount_raw), block_number = VALUES(block_number), block_time = VALUES(block_time)
		`, contract, payloadAddress(event.RawJSON, "project"), payloadAddress(event.RawJSON, "token"),
			payloadAddress(event.RawJSON, "recipient"), defaultStringRepo(stringFromPayload(event.RawJSON, "revenueType"), "0"),
			defaultStringRepo(stringFromPayload(event.RawJSON, "amount"), "0"), strings.ToLower(event.TxHash),
			event.LogIndex, event.BlockNumber, event.BlockTime)
		return err
	case "PlatformRevenueClaimProcessed":
		_, err := r.store.DB().Exec(`
			INSERT INTO platform_revenue_claim_items (
				multisig_address, claim_index, project_address, revenue_type, success, result_data,
				tx_hash, log_index, block_number, block_time
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON DUPLICATE KEY UPDATE
				project_address = VALUES(project_address), revenue_type = VALUES(revenue_type),
				success = VALUES(success), result_data = VALUES(result_data), block_number = VALUES(block_number), block_time = VALUES(block_time)
		`, contract, defaultStringRepo(stringFromPayload(event.RawJSON, "claimIndex"), "0"), payloadAddress(event.RawJSON, "project"),
			defaultStringRepo(stringFromPayload(event.RawJSON, "revenueType"), "0"), boolFromPayload(event.RawJSON, "success"),
			defaultStringRepo(stringFromPayload(event.RawJSON, "result"), "0x"), strings.ToLower(event.TxHash), event.LogIndex, event.BlockNumber, event.BlockTime)
		return err
	case "PlatformRevenueBatchCompleted":
		_, err := r.store.DB().Exec(`
			INSERT INTO platform_revenue_claim_batches (
				multisig_address, requested_claims, successful_claims, failed_claims,
				tx_hash, log_index, block_number, block_time
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON DUPLICATE KEY UPDATE
				requested_claims = VALUES(requested_claims), successful_claims = VALUES(successful_claims),
				failed_claims = VALUES(failed_claims), block_number = VALUES(block_number), block_time = VALUES(block_time)
		`, contract, defaultStringRepo(stringFromPayload(event.RawJSON, "requestedClaims"), "0"),
			defaultStringRepo(stringFromPayload(event.RawJSON, "successfulClaims"), "0"), defaultStringRepo(stringFromPayload(event.RawJSON, "failedClaims"), "0"),
			strings.ToLower(event.TxHash), event.LogIndex, event.BlockNumber, event.BlockTime)
		return err
	}
	return nil
}

func (r *IndexerRepository) upsertUniswapV4Position(event models.IndexedChainEvent) error {
	_, err := r.store.DB().Exec(`
		INSERT INTO external_pool_positions (
			project_address, adapter_address, pool_id, token_id, stable_amount, stable_used, stable_dust,
			sqrt_price_x96, tick_lower, tick_upper, tx_hash, block_number, block_time, raw_json
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE token_id = VALUES(token_id), stable_amount = VALUES(stable_amount), stable_used = VALUES(stable_used), stable_dust = VALUES(stable_dust),
			sqrt_price_x96 = VALUES(sqrt_price_x96), tick_lower = VALUES(tick_lower), tick_upper = VALUES(tick_upper), raw_json = VALUES(raw_json)
	`, strings.ToLower(event.ProjectAddress), strings.ToLower(event.ContractAddress), strings.ToLower(stringFromPayload(event.RawJSON, "poolId")),
		stringFromPayload(event.RawJSON, "tokenId"), decimalFromStableString(stringFromPayload(event.RawJSON, "stableAmount")), decimalFromStableString(stringFromPayload(event.RawJSON, "stableUsed")), decimalSub(decimalFromStableString(stringFromPayload(event.RawJSON, "stableAmount")), decimalFromStableString(stringFromPayload(event.RawJSON, "stableUsed"))),
		stringFromPayload(event.RawJSON, "sqrtPriceX96"), stringFromPayload(event.RawJSON, "tickLower"), stringFromPayload(event.RawJSON, "tickUpper"),
		strings.ToLower(event.TxHash), event.BlockNumber, event.BlockTime, event.RawJSON)
	return err
}

func (r *IndexerRepository) initializeLPFeePolicy(event models.IndexedChainEvent) error {
	var nodeBps, issuerBps, platformBps uint64
	if err := r.store.DB().QueryRow(`SELECT fee_node_bps, fee_issuer_bps, fee_platform_bps FROM projects WHERE project_address = ?`, strings.ToLower(event.ProjectAddress)).Scan(&nodeBps, &issuerBps, &platformBps); err != nil {
		return err
	}
	nonFloor := nodeBps + issuerBps + platformBps
	if nonFloor == 0 {
		return errors.New("cannot freeze LP fee policy from an empty non-floor split")
	}
	lpNode := nodeBps * 10000 / nonFloor
	lpCreator := issuerBps * 10000 / nonFloor
	lpPlatform := uint64(10000) - lpNode - lpCreator
	_, err := r.store.DB().Exec(`UPDATE projects SET lp_fee_node_bps = ?, lp_fee_creator_bps = ?, lp_fee_platform_bps = ? WHERE project_address = ?`, lpNode, lpCreator, lpPlatform, strings.ToLower(event.ProjectAddress))
	return err
}

func (r *IndexerRepository) applyGraduationExecuted(event models.IndexedChainEvent) error {
	projectAddress := strings.ToLower(strings.TrimSpace(event.ProjectAddress))
	if projectAddress == "" {
		return errors.New("GraduationExecuted missing project address")
	}
	graduationPrice := stringFromPayload(event.RawJSON, "graduationPrice")
	migratedCash := decimalFromStableString(stringFromPayload(event.RawJSON, "migratedCash"))
	poolID := strings.ToLower(stringFromPayload(event.RawJSON, "poolId"))
	pledgedBurned := decimalFromWeiString(stringFromPayload(event.RawJSON, "pledgedBurned"))
	result, err := r.store.DB().Exec(`
		UPDATE graduation_announcements
		SET execute_tx_hash = ?, execute_time = ?, graduation_price = ?, r_cash_migrated = ?,
		    graduated_pool_id = ?, pledged_burned = ?, status = 'executed'
		WHERE project_address = ? AND status = 'announced'
		ORDER BY id DESC LIMIT 1
	`, strings.ToLower(event.TxHash), event.BlockTime, graduationPrice, migratedCash, poolID, pledgedBurned, projectAddress)
	if err != nil {
		return err
	}
	if affected, _ := result.RowsAffected(); affected == 0 {
		if _, err := r.store.DB().Exec(`
			INSERT INTO graduation_announcements (
				project_address, announce_tx_hash, announce_time, execute_tx_hash, execute_time,
				graduation_price, r_cash_migrated, graduated_pool_id, pledged_burned, status
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'executed')
			ON DUPLICATE KEY UPDATE execute_tx_hash = VALUES(execute_tx_hash), execute_time = VALUES(execute_time),
				graduation_price = VALUES(graduation_price), r_cash_migrated = VALUES(r_cash_migrated),
				graduated_pool_id = VALUES(graduated_pool_id), pledged_burned = VALUES(pledged_burned), status = 'executed'
		`, projectAddress, strings.ToLower(event.TxHash), event.BlockTime, strings.ToLower(event.TxHash), event.BlockTime,
			graduationPrice, migratedCash, poolID, pledgedBurned); err != nil {
			return err
		}
	}

	if _, err := r.store.DB().Exec(`
		UPDATE user_project_positions
		SET pledged_amount = 0, pledge_debt_stable = 0, pledge_cost_basis_stable = 0,
		    updated_block = ?, updated_at = CURRENT_TIMESTAMP(3)
		WHERE project_address = ?
	`, event.BlockNumber, projectAddress); err != nil {
		return err
	}
	return nil
}

func (r *IndexerRepository) applyExecutedGovernancePolicy(event models.IndexedChainEvent) error {
	paramID := intFromPayload(event.RawJSON, "paramId")
	newValue := defaultStringRepo(stringFromPayload(event.RawJSON, "newValue"), "0")
	project := strings.ToLower(event.ProjectAddress)
	switch paramID {
	case 1, 2, 3:
		return fmt.Errorf("unsupported governance paramId %d for the 20260830 protocol", paramID)
	}
	var feeFloor, feeIssuer, feePlatform, taxFloor, taxIssuer, taxPlatform, lpCreator, lpPlatform uint64
	if err := r.store.DB().QueryRow(`
		SELECT fee_floor_bps, fee_issuer_bps, fee_platform_bps, tax_floor_bps, tax_issuer_bps, tax_platform_bps, lp_fee_creator_bps, lp_fee_platform_bps
		FROM projects WHERE project_address = ?
	`, project).Scan(&feeFloor, &feeIssuer, &feePlatform, &taxFloor, &taxIssuer, &taxPlatform, &lpCreator, &lpPlatform); err != nil {
		return err
	}
	value, _ := strconv.ParseUint(newValue, 10, 64)
	switch paramID {
	case 4:
		feeFloor = value
	case 5:
		feeIssuer = value
	case 6:
		feePlatform = value
	case 7:
		taxFloor = value
	case 8:
		taxIssuer = value
	case 9:
		taxPlatform = value
	case 10:
		lpCreator = value
	case 11:
		lpPlatform = value
	case 12:
		_, err := r.store.DB().Exec(`UPDATE projects SET ratchet_threshold_bps = ? WHERE project_address = ?`, value, project)
		return err
	case 13:
		_, err := r.store.DB().Exec(`UPDATE projects SET graduation_min_trading_duration = ? WHERE project_address = ?`, value, project)
		return err
	default:
		return nil
	}
	if feeFloor+feeIssuer+feePlatform > 10000 || taxFloor+taxIssuer+taxPlatform > 10000 || lpCreator+lpPlatform > 10000 {
		return errors.New("executed governance policy produced an invalid distribution split")
	}
	feeNode := uint64(10000) - feeFloor - feeIssuer - feePlatform
	taxNode := uint64(10000) - taxFloor - taxIssuer - taxPlatform
	lpNode := uint64(10000) - lpCreator - lpPlatform
	_, err := r.store.DB().Exec(`
		UPDATE projects SET fee_floor_bps = ?, fee_node_bps = ?, fee_issuer_bps = ?, fee_platform_bps = ?,
			tax_floor_bps = ?, tax_node_bps = ?, tax_issuer_bps = ?, tax_platform_bps = ?,
			lp_fee_node_bps = ?, lp_fee_creator_bps = ?, lp_fee_platform_bps = ?
		WHERE project_address = ?
	`, feeFloor, feeNode, feeIssuer, feePlatform, taxFloor, taxNode, taxIssuer, taxPlatform, lpNode, lpCreator, lpPlatform, project)
	return err
}

func (r *IndexerRepository) insertPlatformIncomeRecord(event models.IndexedChainEvent) error {
	raw := event.RawJSON
	if strings.TrimSpace(raw) == "" {
		raw = "{}"
	}
	incomeID := stringFromPayload(raw, "incomeId")
	if incomeID == "" {
		incomeID = platformIncomeEventID(event.TxHash, event.LogIndex)
	}
	project := payloadAddress(raw, "project")
	token := payloadAddress(raw, "token")
	if token == "" {
		token = strings.ToLower(strings.TrimSpace(web.AppConfig.DefaultString("chain_stable_token", "")))
	}
	amount := decimalFromStableString(stringFromPayload(raw, "amount"))
	sourceCode := strings.TrimSpace(stringFromPayload(raw, "source"))
	source := "project_creation_fee"
	if sourceCode == "" {
		sourceCode = "0"
	}
	payer := payloadAddress(raw, "payer")
	payout := payloadAddress(raw, "payout")
	incomeReference := stringFromPayload(raw, "incomeReference")
	_, err := r.store.DB().Exec(`
		INSERT INTO treasury_income_records (
			income_id, project_address, token_address, amount, source, source_code, payer_address, payout_address, income_reference,
			tx_hash, block_number, block_time, raw_json
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
		ON DUPLICATE KEY UPDATE
			project_address = VALUES(project_address),
			token_address = VALUES(token_address),
			amount = VALUES(amount),
			source = VALUES(source),
			source_code = VALUES(source_code),
			payer_address = VALUES(payer_address), payout_address = VALUES(payout_address),
			income_reference = VALUES(income_reference),
			block_number = VALUES(block_number),
			block_time = VALUES(block_time),
			raw_json = VALUES(raw_json)
	`, incomeID, nullableString(project), token, amount, source, sourceCode, nullableAddress(payer), nullableAddress(payout), nullableString(incomeReference),
		strings.ToLower(event.TxHash), event.BlockNumber, event.BlockTime, raw)
	if err == nil {
		_, _ = r.store.DB().Exec(`
			INSERT IGNORE INTO admin_action_audit_logs (actor_address, action_type, target_type, target_id, tx_hash, metadata_json)
			VALUES ('0x0000000000000000000000000000000000000000', 'treasury_income_indexed', 'treasury_income', ?, ?, CAST(? AS JSON))
		`, incomeID, strings.ToLower(event.TxHash), raw)
	}
	return err
}

func platformIncomeEventID(txHash string, logIndex uint) string {
	// PlatformIncomeRecorded has no income ID, so derive one from the unique
	// chain-event coordinates rather than collapsing every log in a transaction.
	seed := fmt.Sprintf("%s:%d", strings.ToLower(strings.TrimSpace(txHash)), logIndex)
	return crypto.Keccak256Hash([]byte(seed)).Hex()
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
		decimalFromStableString(stringFromPayload(raw, "distributedUsdt")),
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
	ctx, err := r.latestFeeSplitContext(event.ProjectAddress)
	if err != nil {
		return err
	}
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
			TokenSymbol:      stableTokenSymbol(),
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
	totalTax := decimalFromStableString(stringFromPayload(raw, "tax"))
	if normalizeDecimal(totalTax) == "0" {
		return nil
	}
	ctx, err := r.latestFeeSplitContext(event.ProjectAddress)
	if err != nil {
		return err
	}
	floorPart := decimalFromStableString(stringFromPayload(raw, "floorPart"))
	issuerPart := decimalFromStableString(stringFromPayload(raw, "issuerPart"))
	platformPart := decimalFromStableString(stringFromPayload(raw, "platformPart"))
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
			TokenSymbol:      stableTokenSymbol(),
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
	recipient := payloadAddress(event.RawJSON, "payout")
	if recipient == "" && firstNonEmptyRepo(project, event.ProjectAddress) != "" {
		ctx, err := r.latestFeeSplitContext(firstNonEmptyRepo(project, event.ProjectAddress))
		if err != nil {
			return err
		}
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
		TokenSymbol:      stableTokenSymbol(),
		Amount:           decimalFromStableString(stringFromPayload(event.RawJSON, "amount")),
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
	distributed := decimalFromStableString(stringFromPayload(event.RawJSON, "distributedUsdt"))
	if normalizeDecimal(distributed) == "0" {
		return nil
	}
	ctx, err := r.latestFeeSplitContext(event.ProjectAddress)
	if err != nil {
		return err
	}
	entries := []struct {
		kind      string
		recipient string
		amount    string
	}{
		{"node", strings.ToLower(event.ProjectAddress), decimalFromStableString(stringFromPayload(event.RawJSON, "nodePart"))},
		{"creator", ctx.Issuer, decimalFromStableString(stringFromPayload(event.RawJSON, "creatorPart"))},
		{"platform", ctx.Platform, decimalFromStableString(stringFromPayload(event.RawJSON, "platformPart"))},
	}
	for _, entry := range entries {
		if entry.recipient == "" || normalizeDecimal(entry.amount) == "0" {
			continue
		}
		if err := NewMarketRepository(r.store).InsertFeeIncomeLedger(models.FeeIncomeLedgerItem{
			ProjectAddress:   event.ProjectAddress,
			RecipientAddress: entry.recipient,
			IncomeType:       "lp_fee_" + entry.kind,
			TokenSymbol:      stableTokenSymbol(),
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
	ctx, err := r.latestFeeSplitContext(event.ProjectAddress)
	if err != nil {
		return err
	}
	raw := event.RawJSON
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

func (r *IndexerRepository) latestFeeSplitContext(projectAddress string) (feeSplitContext, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	ctx := feeSplitContext{}
	if err := r.store.DB().QueryRow(`
		SELECT issuer_address, platform_payout_addr,
		       fee_floor_bps, fee_node_bps, fee_issuer_bps, fee_platform_bps,
		       lp_fee_node_bps, lp_fee_creator_bps, lp_fee_platform_bps
		FROM projects
		WHERE project_address = ?
	`, projectAddress).Scan(&ctx.Issuer, &ctx.Platform, &ctx.FloorBps, &ctx.NodeBps,
		&ctx.IssuerBps, &ctx.PlatformBps, &ctx.LPNodeBps, &ctx.LPCreatorBps, &ctx.LPPlatformBps); err != nil {
		return ctx, fmt.Errorf("load fee split for %s: %w", projectAddress, err)
	}
	if err := r.store.DB().QueryRow(`
		SELECT fee_floor_bps, fee_node_bps, fee_issuer_bps, fee_platform_bps,
		       lp_fee_node_bps, lp_fee_creator_bps, lp_fee_platform_bps, platform_payout_addr
		FROM project_fee_snapshots
		WHERE project_address = ? AND status = 'active'
		ORDER BY effective_block DESC, version DESC
		LIMIT 1
	`, projectAddress).Scan(&ctx.FloorBps, &ctx.NodeBps, &ctx.IssuerBps, &ctx.PlatformBps,
		&ctx.LPNodeBps, &ctx.LPCreatorBps, &ctx.LPPlatformBps, &ctx.Platform); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return ctx, fmt.Errorf("load active fee snapshot for %s: %w", projectAddress, err)
	}
	if ctx.FloorBps+ctx.NodeBps+ctx.IssuerBps+ctx.PlatformBps != 10000 {
		return ctx, fmt.Errorf("invalid fee split for %s", projectAddress)
	}
	lpTotal := ctx.LPNodeBps + ctx.LPCreatorBps + ctx.LPPlatformBps
	if lpTotal != 0 && lpTotal != 10000 {
		return ctx, fmt.Errorf("invalid LP fee split for %s", projectAddress)
	}
	ctx.Issuer = strings.ToLower(strings.TrimSpace(ctx.Issuer))
	ctx.Platform = strings.ToLower(strings.TrimSpace(ctx.Platform))
	return ctx, nil
}

func operationActionFromEvent(eventName string) string {
	replacer := strings.NewReplacer("ProjectCreated", "create_project", "NodeSubscribed", "subscribe_node",
		"Buy", "buy", "Sell", "sell", "ProfitTaxCharged", "profit_tax", "PledgeCreated", "pledge_buy",
		"Unpledged", "unpledge", "FeesClaimed", "claim_fees", "TaxesClaimed", "claim_taxes",
		"LPFeeDistributed", "lp_fee_distributed", "PlatformIncomeRecorded", "treasury_income",
		"FeePolicyUpdated", "fee_policy_updated")
	action := replacer.Replace(eventName)
	if action == eventName {
		return strings.ToLower(eventName)
	}
	return action
}

func operationAmountFromEvent(event models.IndexedChainEvent) string {
	switch event.EventName {
	case "Buy", "Sell":
		return decimalFromStableString(stringFromPayload(event.RawJSON, "fee"))
	case "ProfitTaxCharged":
		return decimalFromStableString(stringFromPayload(event.RawJSON, "tax"))
	case "NodeSubscribed":
		return decimalFromStableString(stringFromPayload(event.RawJSON, "usdtAmount"))
	case "PledgeCreated":
		return decimalFromStableString(stringFromPayload(event.RawJSON, "userPay"))
	case "LPFeeDistributed":
		return decimalFromStableString(stringFromPayload(event.RawJSON, "distributedUsdt"))
	case "PlatformIncomeRecorded", "FeesClaimed", "TaxesClaimed":
		return decimalFromStableString(stringFromPayload(event.RawJSON, "amount"))
	case "AltTokenClaimed":
		decimals := uintFromPayload(event.RawJSON, "altTokenDecimals")
		if decimals > 255 {
			decimals = 18
		}
		return decimalFromUnitsString(stringFromPayload(event.RawJSON, "amount"), uint8(decimals))
	default:
		return ""
	}
}

func operationTokenSymbol(eventName string) string {
	switch eventName {
	case "Buy", "Sell", "ProfitTaxCharged", "NodeSubscribed", "PledgeCreated", "LPFeeDistributed", "PlatformIncomeRecorded", "FeesClaimed", "TaxesClaimed":
		return stableTokenSymbol()
	case "AltTokenClaimed":
		return "AltToken"
	default:
		return ""
	}
}

func stableTokenSymbol() string {
	return web.AppConfig.DefaultString("chain_stable_token_symbol", "USDG")
}

func firstNonEmptyRepo(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func defaultStringRepo(value string, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return strings.TrimSpace(value)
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
	return decimalFromUnitsString(value, 18)
}

// USDG uses the 6-decimal unit specified by the active mainnet handoff. Keep
// project-token conversion separate because project tokens remain 18 decimals.
func decimalFromStableString(value string) string {
	decimals, err := web.AppConfig.Int("chain_stable_token_decimals")
	if err != nil || decimals <= 0 || decimals > 77 {
		decimals = 6
	}
	return decimalFromUnitsString(value, uint8(decimals))
}

func decimalFromUnitsString(value string, decimals uint8) string {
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
	rat := new(big.Rat).SetFrac(integer, new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(decimals)), nil))
	out := rat.FloatString(int(decimals))
	if sign == "-" && trimDecimal(out) != "0" {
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
