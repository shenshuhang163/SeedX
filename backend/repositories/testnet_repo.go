package repositories

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"time"

	"seedx-launchpad/backend/models"
)

type TestnetRepository struct {
	store *Store
}

func NewTestnetRepository(store *Store) *TestnetRepository {
	return &TestnetRepository{store: store}
}

func (r *TestnetRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *TestnetRepository) GetStats() (models.TestnetStats, error) {
	if !r.IsAvailable() {
		return models.TestnetStats{}, errors.New("mysql store unavailable")
	}
	var stats models.TestnetStats
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM projects`).Scan(&stats.ProjectCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM projects WHERE state = 'trading'`).Scan(&stats.TradingCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM projects WHERE state = 'graduated'`).Scan(&stats.GraduatedCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM chain_events`).Scan(&stats.EventsIndexed)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM user_transactions`).Scan(&stats.Transactions)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM messages`).Scan(&stats.Messages)
	_ = r.store.DB().QueryRow(`SELECT COALESCE(MAX(block_number), 0) FROM chain_events`).Scan(&stats.LastIndexedBlock)
	return stats, nil
}

func (r *TestnetRepository) ListRecentProjects(limit int) ([]models.ProjectListItem, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 50 {
		limit = 8
	}
	rows, err := r.store.DB().Query(`
		SELECT
			p.project_address,
			p.token_name,
			p.token_symbol,
			p.issuer_address,
			p.scale_tier,
			p.state,
			pm.p,
			pm.f,
			pm.s_user_total,
			p.node_price_stable * p.node_sold,
			pm.circulating_market_cap,
			pm.fdv,
			p.node_sold,
			p.node_count,
			pm.node_progress_pct,
			p.created_at,
			pm.updated_at
		FROM projects p
		LEFT JOIN project_metrics pm ON pm.project_address = p.project_address
		ORDER BY p.created_at DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []models.ProjectListItem{}
	for rows.Next() {
		var item models.ProjectListItem
		var currentPrice, floorPrice, currentSupply sql.NullString
		var nodeFundraise, circulatingMarketCap, fdv, nodeProgressPct sql.NullString
		var nodeSold, nodeCount sql.NullInt64
		var createdAt, updatedAt sql.NullTime
		if err := rows.Scan(
			&item.ProjectAddress,
			&item.TokenName,
			&item.TokenSymbol,
			&item.IssuerAddress,
			&item.ScaleTier,
			&item.State,
			&currentPrice,
			&floorPrice,
			&currentSupply,
			&nodeFundraise,
			&circulatingMarketCap,
			&fdv,
			&nodeSold,
			&nodeCount,
			&nodeProgressPct,
			&createdAt,
			&updatedAt,
		); err != nil {
			return nil, err
		}
		item.CurrentPrice = displayStoredDecimal(currentPrice)
		item.FloorPrice = displayStoredDecimal(floorPrice)
		item.CurrentSupply = displayStoredDecimal(currentSupply)
		item.NodeFundraiseStable = displayStoredDecimal(nodeFundraise)
		item.CirculatingMarketCap = displayStoredDecimal(circulatingMarketCap)
		item.FDV = displayStoredDecimal(fdv)
		if nodeSold.Valid {
			item.NodeSold = nodeSold.Int64
		}
		if nodeCount.Valid {
			item.NodeCount = nodeCount.Int64
		}
		item.NodeProgressPct = displayStoredDecimal(nodeProgressPct)
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		if updatedAt.Valid {
			item.UpdatedAt = updatedAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *TestnetRepository) GetLatestWorkerRun() (models.WorkerRunSummary, error) {
	if !r.IsAvailable() {
		return models.WorkerRunSummary{}, errors.New("mysql store unavailable")
	}
	var out models.WorkerRunSummary
	var lastRun sql.NullTime
	var latestEventBlock uint64
	err := r.store.DB().QueryRow(`
		SELECT worker_name, latest_seen_block, last_scanned_block, block_lag, last_run_at
		FROM worker_status
		ORDER BY last_run_at DESC
		LIMIT 1
	`).Scan(&out.WorkerName, &out.LatestSeenBlock, &out.LastScannedBlock, &out.BlockLag, &lastRun)
	if errors.Is(err, sql.ErrNoRows) {
		out.Status = "not_started"
		return out, nil
	}
	if err != nil {
		return out, err
	}
	out.Status = "healthy"
	if out.BlockLag > 20 {
		out.Status = "syncing"
	}
	if lastRun.Valid {
		out.LastRunAt = lastRun.Time.Format(time.RFC3339)
	}
	_ = r.store.DB().QueryRow(`SELECT COALESCE(MAX(block_number), 0) FROM chain_events`).Scan(&latestEventBlock)
	if out.LatestSeenBlock > latestEventBlock {
		out.EventLag = out.LatestSeenBlock - latestEventBlock
	}
	_ = r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(events_indexed), 0)
		FROM worker_run_history
		WHERE worker_name = ?
	`, out.WorkerName).Scan(&out.EventsIndexed)
	var successAt, errorAt sql.NullTime
	_ = r.store.DB().QueryRow(`
		SELECT finished_at
		FROM worker_run_history
		WHERE status = 'success' AND finished_at IS NOT NULL
		ORDER BY id DESC
		LIMIT 1
	`).Scan(&successAt)
	_ = r.store.DB().QueryRow(`
		SELECT finished_at
		FROM worker_run_history
		WHERE status <> 'success' AND finished_at IS NOT NULL
		ORDER BY id DESC
		LIMIT 1
	`).Scan(&errorAt)
	if successAt.Valid {
		out.LastSuccessAt = successAt.Time.Format(time.RFC3339)
	}
	if errorAt.Valid {
		out.LastErrorAt = errorAt.Time.Format(time.RFC3339)
	}
	return out, nil
}

func (r *TestnetRepository) ListWorkerRuns(limit int, offset int) (*models.PagedResponse[models.WorkerRunSummary], error) {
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
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM worker_run_history`).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT id, worker_name, status, latest_seen_block, last_scanned_block, events_indexed,
		       COALESCE(error_message, ''), started_at, finished_at
		FROM worker_run_history
		ORDER BY id DESC
		LIMIT ? OFFSET ?
	`, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.WorkerRunSummary{}
	for rows.Next() {
		var item models.WorkerRunSummary
		var started, finished sql.NullTime
		var id uint64
		if err := rows.Scan(&id, &item.WorkerName, &item.Status, &item.LatestSeenBlock, &item.LastScannedBlock, &item.EventsIndexed, &item.ErrorMessage, &started, &finished); err != nil {
			return nil, err
		}
		item.RunID = "worker-" + strconv.FormatUint(id, 10)
		if item.LatestSeenBlock > item.LastScannedBlock {
			item.BlockLag = item.LatestSeenBlock - item.LastScannedBlock
		}
		if finished.Valid {
			item.LastRunAt = finished.Time.Format(time.RFC3339)
			if item.Status == "success" {
				item.LastSuccessAt = item.LastRunAt
			} else {
				item.LastErrorAt = item.LastRunAt
			}
		} else if started.Valid {
			item.LastRunAt = started.Time.Format(time.RFC3339)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

func (r *TestnetRepository) UpsertSmokeRun(req models.SmokeRunRegisterRequest) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	runID := strings.TrimSpace(req.RunID)
	if runID == "" {
		runID = time.Now().UTC().Format("20060102T150405.000")
	}
	started := parseOptionalTime(req.StartedAt)
	finished := parseOptionalTime(req.FinishedAt)
	summary := strings.TrimSpace(req.SummaryJSON)
	if summary == "" {
		summary = "{}"
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO smoke_runs (
			run_id, network, chain_id, deployment_profile, platform_address, project_address,
			project_symbol, status, current_stage, started_at, finished_at, summary_json, report_path
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), ?)
		ON DUPLICATE KEY UPDATE
			network = VALUES(network),
			chain_id = VALUES(chain_id),
			deployment_profile = VALUES(deployment_profile),
			platform_address = VALUES(platform_address),
			project_address = VALUES(project_address),
			project_symbol = VALUES(project_symbol),
			status = VALUES(status),
			current_stage = VALUES(current_stage),
			started_at = VALUES(started_at),
			finished_at = VALUES(finished_at),
			summary_json = VALUES(summary_json),
			report_path = VALUES(report_path),
			updated_at = CURRENT_TIMESTAMP(3)
	`, runID, req.Network, req.ChainID, req.DeploymentProfile, normalizeAddress(req.PlatformAddress), nullableAddress(req.ProjectAddress),
		req.ProjectSymbol, req.Status, req.CurrentStage, started, finished, summary, req.ReportPath)
	return err
}

func (r *TestnetRepository) ListSmokeRuns(limit int, offset int) (*models.PagedResponse[models.SmokeRunSummary], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	if offset < 0 {
		offset = 0
	}
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM smoke_runs`).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT run_id, status, COALESCE(current_stage, ''), COALESCE(project_address, ''),
		       COALESCE(project_symbol, ''), started_at, finished_at, COALESCE(report_path, ''),
		       CAST(summary_json AS CHAR)
		FROM smoke_runs
		ORDER BY id DESC
		LIMIT ? OFFSET ?
	`, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.SmokeRunSummary{}
	for rows.Next() {
		var item models.SmokeRunSummary
		var started, finished sql.NullTime
		if err := rows.Scan(&item.RunID, &item.Status, &item.CurrentStage, &item.ProjectAddress, &item.ProjectSymbol, &started, &finished, &item.ReportPath, &item.SummaryJSON); err != nil {
			return nil, err
		}
		if started.Valid {
			item.StartedAt = started.Time.Format(time.RFC3339)
		}
		if finished.Valid {
			item.FinishedAt = finished.Time.Format(time.RFC3339)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

func (r *TestnetRepository) SaveRPCHealthSample(sample models.RPCHealthSummary, chainID int64) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	hash := sha256.Sum256([]byte(sample.RPCURL))
	_, err := r.store.DB().Exec(`
		INSERT INTO rpc_health_samples (
			rpc_url_hash, rpc_url, chain_id, status, latest_block, latency_ms, error_message, sampled_at
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3))
	`, hex.EncodeToString(hash[:]), sample.RPCURL, chainID, sample.Status, sample.LatestBlock, sample.LatencyMS, nullableString(sample.ErrorMessage))
	return err
}

func (r *TestnetRepository) LatestRPCHealth() (models.RPCHealthSummary, error) {
	if !r.IsAvailable() {
		return models.RPCHealthSummary{}, errors.New("mysql store unavailable")
	}
	var out models.RPCHealthSummary
	var sampled sql.NullTime
	err := r.store.DB().QueryRow(`
		SELECT rpc_url, status, latest_block, latency_ms, COALESCE(error_message, ''), sampled_at
		FROM rpc_health_samples
		ORDER BY id DESC
		LIMIT 1
	`).Scan(&out.RPCURL, &out.Status, &out.LatestBlock, &out.LatencyMS, &out.ErrorMessage, &sampled)
	if errors.Is(err, sql.ErrNoRows) {
		out.Status = "not_sampled"
		return out, nil
	}
	if err != nil {
		return out, err
	}
	if sampled.Valid {
		out.SampledAt = sampled.Time.Format(time.RFC3339)
	}
	return out, nil
}

func normalizeAddress(address string) string {
	return strings.ToLower(strings.TrimSpace(address))
}

func parseOptionalTime(value string) interface{} {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02 15:04:05.000"} {
		if parsed, err := time.Parse(layout, value); err == nil {
			return parsed
		}
	}
	return nil
}
