package repositories

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"seedx-launchpad/backend/internal/timeutil"
	"seedx-launchpad/backend/models"
)

const klineProjectionVersion = "beijing_chart_v2"

type KlineRepository struct {
	store *Store
}

func NewKlineRepository(store *Store) *KlineRepository {
	return &KlineRepository{store: store}
}

func (r *KlineRepository) IsAvailable() bool {
	return r.store != nil && r.store.Enabled()
}

func (r *KlineRepository) UpsertCandle(candle models.PriceCandle) error {
	if !r.IsAvailable() {
		return nil
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO price_candles (project_address, interval_type, open_time, open_price, high_price, low_price, close_price, volume_stable, volume_token, trade_count)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE
			high_price = GREATEST(high_price, VALUES(high_price)),
			low_price = LEAST(low_price, VALUES(low_price)),
			close_price = VALUES(close_price),
			volume_stable = volume_stable + VALUES(volume_stable),
			volume_token = volume_token + VALUES(volume_token),
			trade_count = trade_count + VALUES(trade_count),
			updated_at = CURRENT_TIMESTAMP(3)
	`, strings.ToLower(candle.ProjectAddress), candle.IntervalType, candle.OpenTime,
		candle.OpenPrice, candle.HighPrice, candle.LowPrice, candle.ClosePrice,
		candle.VolumeStable, candle.VolumeToken, candle.TradeCount)
	return err
}

func (r *KlineRepository) InsertTradeIfNew(trade models.TradeEvent) (bool, error) {
	if !r.IsAvailable() {
		return false, nil
	}
	result, err := r.store.DB().Exec(`
		INSERT IGNORE INTO kline_trade_events
			(project_address, tx_hash, log_index, event_type, block_number, block_time, price, amount_stable, amount_token)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, strings.ToLower(trade.ProjectAddress), strings.ToLower(trade.TxHash), trade.LogIndex,
		trade.EventType, trade.BlockNumber, trade.BlockTime, trade.Price, trade.AmountStable, trade.AmountToken)
	if err != nil {
		return false, err
	}
	affected, err := result.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

func (r *KlineRepository) QueryCandles(projectAddress string, interval string, limit int, startTime, endTime *time.Time) ([]models.PriceCandle, error) {
	if !r.IsAvailable() {
		return nil, nil
	}

	query := `SELECT id, project_address, interval_type, open_time, open_price, high_price, low_price, close_price, volume_stable, volume_token, trade_count
		FROM price_candles
		WHERE project_address = ? AND interval_type = ?`
	args := []interface{}{strings.ToLower(projectAddress), interval}

	if startTime != nil {
		query += ` AND open_time >= ?`
		args = append(args, *startTime)
	}
	if endTime != nil {
		query += ` AND open_time <= ?`
		args = append(args, *endTime)
	}

	query += ` ORDER BY open_time DESC`
	if limit > 0 {
		query += ` LIMIT ?`
		args = append(args, limit)
	}

	rows, err := r.store.DB().Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var candles []models.PriceCandle
	for rows.Next() {
		var c models.PriceCandle
		err := rows.Scan(&c.ID, &c.ProjectAddress, &c.IntervalType, &c.OpenTime,
			&c.OpenPrice, &c.HighPrice, &c.LowPrice, &c.ClosePrice,
			&c.VolumeStable, &c.VolumeToken, &c.TradeCount)
		if err != nil {
			return nil, err
		}
		candles = append(candles, c)
	}
	return candles, rows.Err()
}

func (r *KlineRepository) HasCandleBefore(projectAddress, interval string, before time.Time) (bool, error) {
	if !r.IsAvailable() {
		return false, nil
	}
	var count int
	err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM price_candles
		WHERE project_address = ? AND interval_type = ? AND open_time < ?
	`, strings.ToLower(projectAddress), interval, before).Scan(&count)
	return count > 0, err
}

func (r *KlineRepository) LatestCandlesForAllProjects() ([]models.PriceCandle, error) {
	if !r.IsAvailable() {
		return nil, nil
	}
	rows, err := r.store.DB().Query(`
		SELECT candle.id, candle.project_address, candle.interval_type, candle.open_time,
		       candle.open_price, candle.high_price, candle.low_price, candle.close_price,
		       candle.volume_stable, candle.volume_token, candle.trade_count
		FROM price_candles candle
		JOIN (
			SELECT project_address, interval_type, MAX(open_time) AS open_time
			FROM price_candles
			GROUP BY project_address, interval_type
		) latest ON latest.project_address = candle.project_address
		        AND latest.interval_type = candle.interval_type
		        AND latest.open_time = candle.open_time
		ORDER BY candle.project_address, FIELD(candle.interval_type, '1m', '5m', '15m', '1h', '4h', '1d', '1w', '1mo')
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	candles := make([]models.PriceCandle, 0, 6)
	for rows.Next() {
		var candle models.PriceCandle
		if err := rows.Scan(&candle.ID, &candle.ProjectAddress, &candle.IntervalType, &candle.OpenTime,
			&candle.OpenPrice, &candle.HighPrice, &candle.LowPrice, &candle.ClosePrice,
			&candle.VolumeStable, &candle.VolumeToken, &candle.TradeCount); err != nil {
			return nil, err
		}
		candles = append(candles, candle)
	}
	return candles, rows.Err()
}

func (r *KlineRepository) RebuildCandlesFromChainEvents(projectAddress string) (int, error) {
	if !r.IsAvailable() {
		return 0, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	trades, err := r.TradesFromChainEvents(projectAddress, 0)
	if err != nil {
		return 0, err
	}
	if len(trades) == 0 {
		return 0, nil
	}
	tx, err := r.store.DB().Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	txRepo := NewKlineRepository(r.store.WithTx(tx))
	if _, err := tx.Exec(`DELETE FROM price_candles WHERE project_address = ?`, projectAddress); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(`DELETE FROM kline_trade_events WHERE project_address = ?`, projectAddress); err != nil {
		return 0, err
	}
	for _, trade := range trades {
		if err := txRepo.AggregateTradesToCandles(trade); err != nil {
			return 0, err
		}
	}
	if _, err := tx.Exec(`
		INSERT INTO kline_projection_versions (project_address, projection_version, trade_count, rebuilt_at)
		VALUES (?, ?, ?, CURRENT_TIMESTAMP(3))
		ON DUPLICATE KEY UPDATE projection_version = VALUES(projection_version), trade_count = VALUES(trade_count), rebuilt_at = CURRENT_TIMESTAMP(3)
	`, projectAddress, klineProjectionVersion, len(trades)); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	// Close the narrow race where a new chain event is committed while the
	// historical transaction is rebuilding. Existing events are skipped by the
	// unique key; only events not present in the rebuilt projection are applied.
	latestTrades, err := r.TradesFromChainEvents(projectAddress, 0)
	if err != nil {
		return 0, err
	}
	for _, trade := range latestTrades {
		if err := r.AggregateTradesToCandles(trade); err != nil {
			return 0, err
		}
	}
	return len(trades), nil
}

func (r *KlineRepository) BackfillChartHistory() (int, error) {
	if !r.IsAvailable() {
		return 0, nil
	}
	rows, err := r.store.DB().Query(`
		SELECT DISTINCT LOWER(e.project_address)
		FROM chain_events e
		LEFT JOIN kline_projection_versions v ON v.project_address = LOWER(e.project_address)
		WHERE e.event_name IN ('Buy','Sell')
		  AND (v.project_address IS NULL OR v.projection_version <> ?)
	`, klineProjectionVersion)
	if err != nil {
		return 0, err
	}
	projects := make([]string, 0)
	for rows.Next() {
		var projectAddress string
		if err := rows.Scan(&projectAddress); err != nil {
			rows.Close()
			return 0, err
		}
		projects = append(projects, projectAddress)
	}
	if err := rows.Close(); err != nil {
		return 0, err
	}
	rebuilt := 0
	for _, projectAddress := range projects {
		if _, err := r.RebuildCandlesFromChainEvents(projectAddress); err != nil {
			return rebuilt, err
		}
		rebuilt++
	}
	return rebuilt, nil
}

func (r *KlineRepository) TradesFromChainEvents(projectAddress string, limit int) ([]models.TradeEvent, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	query := `
		SELECT event_name, tx_hash, log_index, block_number, block_time,
		       CAST(raw_json AS CHAR)
		FROM chain_events
		WHERE project_address = ? AND event_name IN ('Buy','Sell')
		ORDER BY block_number ASC, log_index ASC`
	args := []interface{}{strings.ToLower(strings.TrimSpace(projectAddress))}
	if limit > 0 {
		if limit > 100000 {
			limit = 100000
		}
		query += ` LIMIT ?`
		args = append(args, limit)
	}
	rows, err := r.store.DB().Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	trades := []models.TradeEvent{}
	for rows.Next() {
		var eventName, txHash, rawJSON string
		var logIndex int
		var blockNumber int64
		var blockTime time.Time
		if err := rows.Scan(&eventName, &txHash, &logIndex, &blockNumber, &blockTime, &rawJSON); err != nil {
			return nil, err
		}
		trade := models.TradeEvent{
			ProjectAddress: strings.ToLower(projectAddress),
			TxHash:         strings.ToLower(txHash),
			LogIndex:       logIndex,
			BlockNumber:    blockNumber,
			BlockTime:      blockTime,
			EventType:      strings.ToLower(eventName),
			Price:          decimalFromStableString(stringFromPayload(rawJSON, "currentPrice")),
		}
		if eventName == "Buy" {
			trade.AmountStable = decimalFromStableString(stringFromPayload(rawJSON, "cashIn"))
			trade.AmountToken = decimalFromWeiString(stringFromPayload(rawJSON, "tokenOut"))
		} else {
			trade.AmountStable = decimalFromStableString(stringFromPayload(rawJSON, "cashOut"))
			trade.AmountToken = decimalFromWeiString(stringFromPayload(rawJSON, "tokenIn"))
		}
		if trade.Price != "0" {
			trades = append(trades, trade)
		}
	}
	return trades, rows.Err()
}

func (r *KlineRepository) InsertPriceSnapshot(snapshot models.PriceSnapshot) error {
	if !r.IsAvailable() {
		return nil
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO price_snapshots (project_address, price, floor_price, supply_total, reserve_cash, block_number, tx_hash)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, strings.ToLower(snapshot.ProjectAddress), snapshot.Price, snapshot.FloorPrice,
		snapshot.SupplyTotal, snapshot.ReserveCash, snapshot.BlockNumber, snapshot.TxHash)
	return err
}

func (r *KlineRepository) GetLatestPrice(projectAddress string) (*models.PriceSnapshot, error) {
	if !r.IsAvailable() {
		return nil, nil
	}
	var s models.PriceSnapshot
	err := r.store.DB().QueryRow(`
		SELECT id, project_address, price, floor_price, supply_total, reserve_cash, block_number, COALESCE(tx_hash, ''), created_at
		FROM price_snapshots
		WHERE project_address = ?
		ORDER BY created_at DESC
		LIMIT 1
	`, strings.ToLower(projectAddress)).Scan(&s.ID, &s.ProjectAddress, &s.Price, &s.FloorPrice,
		&s.SupplyTotal, &s.ReserveCash, &s.BlockNumber, &s.TxHash, &s.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &s, nil
}

func (r *KlineRepository) QueryFloorSeries(projectAddress string, start, end time.Time, limit int) ([]models.KlineFloorPoint, error) {
	if !r.IsAvailable() {
		return []models.KlineFloorPoint{}, nil
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	start = timeutil.InBeijing(start)
	end = timeutil.InBeijing(end)
	if limit <= 0 || limit > 5000 {
		limit = 5000
	}
	if ratchetPoints, available, err := r.queryRatchetFloorSeries(projectAddress, start, end, limit); err != nil {
		return nil, err
	} else if available {
		return ratchetPoints, nil
	}
	points := make([]models.KlineFloorPoint, 0)
	var anchorPrice string
	var anchorBlock uint64
	var anchorAt time.Time
	err := r.store.DB().QueryRow(`
		SELECT CAST(floor_price AS CHAR), block_number, synced_at
		FROM project_onchain_snapshots
		WHERE project_address = ? AND synced_at <= ?
		ORDER BY synced_at DESC, block_number DESC LIMIT 1
	`, projectAddress, start).Scan(&anchorPrice, &anchorBlock, &anchorAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = r.store.DB().QueryRow(`
			SELECT CAST(floor_price AS CHAR), block_number, synced_at
			FROM project_onchain_snapshots
			WHERE project_address = ? AND synced_at <= ?
			ORDER BY synced_at ASC, block_number ASC LIMIT 1
		`, projectAddress, end).Scan(&anchorPrice, &anchorBlock, &anchorAt)
		if err == nil {
			points = append(points, models.KlineFloorPoint{
				Time: start.UnixMilli(), At: start, FloorPrice: anchorPrice,
				BlockNumber: anchorBlock, Synthetic: true, Source: "earliest_snapshot_backfill",
			})
		}
	} else if err == nil {
		points = append(points, models.KlineFloorPoint{
			Time: start.UnixMilli(), At: start, FloorPrice: anchorPrice,
			BlockNumber: anchorBlock, Synthetic: anchorAt.Before(start), Source: "snapshot_carry",
		})
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	rows, err := r.store.DB().Query(`
		SELECT CAST(floor_price AS CHAR), block_number, synced_at
		FROM project_onchain_snapshots
		WHERE project_address = ? AND synced_at > ? AND synced_at <= ?
		ORDER BY synced_at ASC, block_number ASC LIMIT ?
	`, projectAddress, start, end, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	lastPrice := ""
	if len(points) > 0 {
		lastPrice = points[len(points)-1].FloorPrice
	}
	for rows.Next() {
		var price string
		var block uint64
		var at time.Time
		if err := rows.Scan(&price, &block, &at); err != nil {
			return nil, err
		}
		if price == lastPrice {
			continue
		}
		at = timeutil.InBeijing(at)
		points = append(points, models.KlineFloorPoint{
			Time: at.UnixMilli(), At: at, FloorPrice: price,
			BlockNumber: block, Source: "project_onchain_snapshot",
		})
		lastPrice = price
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(points) == 0 {
		var floorPrice string
		var block uint64
		if err := r.store.DB().QueryRow(`
			SELECT CAST(f AS CHAR), block_number FROM project_metrics WHERE project_address = ?
		`, projectAddress).Scan(&floorPrice, &block); err == nil {
			points = append(points, models.KlineFloorPoint{
				Time: start.UnixMilli(), At: start, FloorPrice: floorPrice,
				BlockNumber: block, Synthetic: true, Source: "current_snapshot_fallback",
			})
		}
	}
	return points, nil
}

func (r *KlineRepository) queryRatchetFloorSeries(projectAddress string, start, end time.Time, limit int) ([]models.KlineFloorPoint, bool, error) {
	var eventCount int
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1) FROM chain_events WHERE project_address = ? AND event_name = 'FloorRatchet'
	`, projectAddress).Scan(&eventCount); err != nil {
		return nil, false, err
	}
	if eventCount == 0 {
		return nil, false, nil
	}

	points := make([]models.KlineFloorPoint, 0)
	var rawJSON string
	var block uint64
	var at time.Time
	err := r.store.DB().QueryRow(`
		SELECT CAST(raw_json AS CHAR), block_number, block_time
		FROM chain_events
		WHERE project_address = ? AND event_name = 'FloorRatchet' AND block_time <= ?
		ORDER BY block_number DESC, log_index DESC LIMIT 1
	`, projectAddress, start).Scan(&rawJSON, &block, &at)
	if err == nil {
		points = append(points, models.KlineFloorPoint{
			Time: start.UnixMilli(), At: start,
			FloorPrice:  decimalFromStableString(stringFromPayload(rawJSON, "newFloorPrice")),
			BlockNumber: block, Synthetic: true, Source: "floor_ratchet_carry",
		})
	} else if errors.Is(err, sql.ErrNoRows) {
		err = r.store.DB().QueryRow(`
			SELECT CAST(raw_json AS CHAR), block_number, block_time
			FROM chain_events
			WHERE project_address = ? AND event_name = 'FloorRatchet'
			ORDER BY block_number ASC, log_index ASC LIMIT 1
		`, projectAddress).Scan(&rawJSON, &block, &at)
		if err == nil {
			points = append(points, models.KlineFloorPoint{
				Time: start.UnixMilli(), At: start,
				FloorPrice:  decimalFromStableString(stringFromPayload(rawJSON, "oldFloorPrice")),
				BlockNumber: block, Synthetic: true, Source: "floor_ratchet_initial_backfill",
			})
		}
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, true, err
	}

	rows, err := r.store.DB().Query(`
		SELECT CAST(raw_json AS CHAR), block_number, block_time
		FROM chain_events
		WHERE project_address = ? AND event_name = 'FloorRatchet' AND block_time > ? AND block_time <= ?
		ORDER BY block_number ASC, log_index ASC LIMIT ?
	`, projectAddress, start, end, limit)
	if err != nil {
		return nil, true, err
	}
	defer rows.Close()
	lastPrice := ""
	if len(points) > 0 {
		lastPrice = points[len(points)-1].FloorPrice
	}
	for rows.Next() {
		if err := rows.Scan(&rawJSON, &block, &at); err != nil {
			return nil, true, err
		}
		price := decimalFromStableString(stringFromPayload(rawJSON, "newFloorPrice"))
		if price == lastPrice {
			continue
		}
		at = timeutil.InBeijing(at)
		points = append(points, models.KlineFloorPoint{
			Time: at.UnixMilli(), At: at, FloorPrice: price,
			BlockNumber: block, Source: "floor_ratchet_event",
		})
		lastPrice = price
	}
	return points, true, rows.Err()
}

func (r *KlineRepository) GetChartSummary(projectAddress string, since time.Time) (models.KlineChartSummary, error) {
	out := models.KlineChartSummary{}
	if !r.IsAvailable() {
		return out, nil
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	err := r.store.DB().QueryRow(`
		SELECT p.token_name, p.token_symbol, COALESCE(p.logo_url, ''),
		       CAST(COALESCE(m.p, 0) AS CHAR),
		       CAST(COALESCE(m.f, 0) AS CHAR), COALESCE(m.block_number, 0)
		FROM projects p
		LEFT JOIN project_metrics m ON m.project_address = p.project_address
		WHERE p.project_address = ? LIMIT 1
	`, projectAddress).Scan(&out.TokenName, &out.TokenSymbol, &out.LogoURL,
		&out.CurrentPrice, &out.FloorPrice, &out.SnapshotBlock)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return out, err
	}
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	if err := r.store.DB().QueryRow(`
		SELECT CAST(COALESCE(MAX(price), 0) AS CHAR), CAST(COALESCE(MIN(price), 0) AS CHAR),
		       CAST(COALESCE(SUM(amount_stable), 0) AS CHAR), CAST(COALESCE(SUM(amount_token), 0) AS CHAR), COUNT(1)
		FROM kline_trade_events WHERE project_address = ? AND block_time >= ?
	`, projectAddress, since).Scan(&out.High24h, &out.Low24h, &out.Volume24hStable, &out.Volume24hToken, &out.Trades24h); err != nil {
		return out, err
	}
	var firstAt, lastAt time.Time
	_ = r.store.DB().QueryRow(`
		SELECT CAST(price AS CHAR), block_time FROM kline_trade_events
		WHERE project_address = ? AND block_time >= ? ORDER BY block_time ASC, block_number ASC, log_index ASC LIMIT 1
	`, projectAddress, since).Scan(&out.Open24h, &firstAt)
	_ = r.store.DB().QueryRow(`
		SELECT CAST(price AS CHAR), block_time FROM kline_trade_events
		WHERE project_address = ? AND block_time >= ? ORDER BY block_time DESC, block_number DESC, log_index DESC LIMIT 1
	`, projectAddress, since).Scan(&out.Close24h, &lastAt)
	if out.Open24h == "" {
		out.Open24h = out.CurrentPrice
		out.High24h = out.CurrentPrice
		out.Low24h = out.CurrentPrice
	}
	if out.Close24h == "" {
		out.Close24h = out.CurrentPrice
	}
	if !lastAt.IsZero() {
		out.LastTradeAt = timeutil.FormatBeijing(lastAt, time.RFC3339Nano)
	}
	return out, nil
}

func (r *KlineRepository) GetCandleStats(projectAddress string) (map[string]interface{}, error) {
	if !r.IsAvailable() {
		return nil, nil
	}

	stats := make(map[string]interface{})

	var volume24h string
	err := r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(volume_stable), 0)
		FROM price_candles
		WHERE project_address = ? AND interval_type = '1h' AND open_time >= ?
	`, strings.ToLower(projectAddress), time.Now().Add(-24*time.Hour)).Scan(&volume24h)
	if err != nil {
		return nil, err
	}
	stats["volume24h"] = volume24h

	var trades24h int
	err = r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(trade_count), 0)
		FROM price_candles
		WHERE project_address = ? AND interval_type = '1h' AND open_time >= ?
	`, strings.ToLower(projectAddress), time.Now().Add(-24*time.Hour)).Scan(&trades24h)
	if err != nil {
		return nil, err
	}
	stats["trades24h"] = trades24h

	var openPrice, closePrice string
	err = r.store.DB().QueryRow(`
		SELECT open_price, close_price
		FROM price_candles
		WHERE project_address = ? AND interval_type = '1d'
		ORDER BY open_time DESC
		LIMIT 1
	`, strings.ToLower(projectAddress)).Scan(&openPrice, &closePrice)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	stats["openPrice24h"] = openPrice
	stats["closePrice24h"] = closePrice

	return stats, nil
}

func (r *KlineRepository) GetKlineHealth(projectAddress string) (models.KlineHealthResponse, error) {
	out := models.KlineHealthResponse{
		ProjectAddress:    strings.ToLower(strings.TrimSpace(projectAddress)),
		Status:            "unavailable",
		DataSource:        "mysql",
		RecommendedAction: "start mysql and worker",
	}
	if !r.IsAvailable() {
		return out, errors.New("mysql store unavailable")
	}
	projectAddress = out.ProjectAddress
	_ = r.store.DB().QueryRow(`
		SELECT COUNT(1), COALESCE(MAX(block_number), 0), COALESCE(DATE_FORMAT(MAX(block_time), '%Y-%m-%dT%H:%i:%s+08:00'), '')
		FROM kline_trade_events
		WHERE project_address = ?
	`, projectAddress).Scan(&out.TradeEvents, &out.LastTradeBlock, &out.LastTradeAt)
	_ = r.store.DB().QueryRow(`
		SELECT COUNT(1), COALESCE(DATE_FORMAT(MAX(open_time), '%Y-%m-%dT%H:%i:%s+08:00'), '')
		FROM price_candles
		WHERE project_address = ?
	`, projectAddress).Scan(&out.CandleCount, &out.LastCandleAt)
	var chainTrades int64
	_ = r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM chain_events
		WHERE project_address = ? AND event_name IN ('Buy','Sell')
	`, projectAddress).Scan(&chainTrades)
	out.DuplicateEvents = chainTrades - out.TradeEvents
	if out.DuplicateEvents < 0 {
		out.DuplicateEvents = 0
	}
	_ = r.store.DB().QueryRow(`
		SELECT COALESCE(MAX(block_lag), 0)
		FROM worker_status
	`).Scan(&out.WorkerBlockLag)
	switch {
	case chainTrades == 0:
		out.Status = "no_trades"
		out.RecommendedAction = "wait for buy or sell transactions"
	case out.CandleCount == 0 || out.TradeEvents == 0:
		out.Status = "needs_rebuild"
		out.NeedsRebuild = true
		out.RecommendedAction = "run kline rebuild from chain_events"
	case out.WorkerBlockLag > 200:
		out.Status = "stale"
		out.RecommendedAction = "run worker to catch up"
	default:
		out.Status = "healthy"
		out.RecommendedAction = "none"
	}
	return out, nil
}

func (r *KlineRepository) AggregateTradesToCandles(trade models.TradeEvent) error {
	if !r.IsAvailable() {
		return nil
	}
	inserted, err := r.InsertTradeIfNew(trade)
	if err != nil {
		return err
	}
	if !inserted {
		return nil
	}

	intervals := []string{"1m", "5m", "15m", "1h", "4h", "1d", "1w", "1mo"}

	for _, interval := range intervals {
		candle := models.PriceCandle{
			ProjectAddress: strings.ToLower(trade.ProjectAddress),
			IntervalType:   interval,
			OpenTime:       timeutil.KlineBucketStart(trade.BlockTime, interval),
			OpenPrice:      trade.Price,
			HighPrice:      trade.Price,
			LowPrice:       trade.Price,
			ClosePrice:     trade.Price,
			VolumeStable:   trade.AmountStable,
			VolumeToken:    trade.AmountToken,
			TradeCount:     1,
		}

		if err := r.UpsertCandle(candle); err != nil {
			return fmt.Errorf("failed to upsert %s candle: %w", interval, err)
		}
	}

	return nil
}
