package repositories

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"seedx-launchpad/backend/models"
)

func (r *IndexerRepository) applyPointEffect(event models.IndexedChainEvent) (bool, error) {
	switch event.EventName {
	case "Buy":
		cashIn := decimalFromStableString(stringFromPayload(event.RawJSON, "cashIn"))
		fee := decimalFromStableString(stringFromPayload(event.RawJSON, "fee"))
		return true, r.applyPointEvent(event, "buy", decimalSub(cashIn, fee))
	case "PledgeCreated":
		base, err := r.pledgePointBase(event.ProjectAddress, event.BlockTime,
			stringFromPayload(event.RawJSON, "borrowed"), stringFromPayload(event.RawJSON, "userPay"),
			event.BlockNumber, event.LogIndex)
		if err != nil {
			return true, err
		}
		if decimalSign(base) <= 0 {
			return true, nil
		}
		return true, r.applyPointEvent(event, "pledge_buy", base)
	default:
		return false, nil
	}
}

func (r *IndexerRepository) ResetPointDerivedReadModels() error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	tx, err := r.store.DB().Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, statement := range []string{
		`DELETE FROM point_level_history WHERE id > 0`,
		`DELETE FROM team_reward_rate_history WHERE id > 0`,
		`DELETE FROM team_point_profiles WHERE root_address <> ''`,
		`DELETE FROM referral_closure WHERE ancestor_address <> ''`,
		`DELETE FROM point_accounts WHERE address <> ''`,
		`DELETE FROM points_ledger WHERE id > 0`,
	} {
		if _, err := tx.Exec(statement); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *IndexerRepository) ReplayPointProjections(events []models.IndexedChainEvent) (*models.IndexedReplayReport, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	ordered := append([]models.IndexedChainEvent(nil), events...)
	sort.SliceStable(ordered, func(i, j int) bool {
		if ordered[i].BlockNumber != ordered[j].BlockNumber {
			return ordered[i].BlockNumber < ordered[j].BlockNumber
		}
		if ordered[i].LogIndex != ordered[j].LogIndex {
			return ordered[i].LogIndex < ordered[j].LogIndex
		}
		return strings.ToLower(ordered[i].TxHash) < strings.ToLower(ordered[j].TxHash)
	})

	report := &models.IndexedReplayReport{
		TotalEvents: len(ordered), ResetReadModels: true, EventCounts: map[string]int{},
	}
	if len(ordered) > 0 {
		report.ChainID = ordered[0].ChainID
	}
	tx, err := r.store.DB().Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	txRepo := NewIndexerRepository(r.store.WithTx(tx))
	if err := lockPointProjectionTx(txRepo.store.sqlRunner()); err != nil {
		return nil, err
	}
	if err := txRepo.ResetPointDerivedReadModels(); err != nil {
		return nil, err
	}
	for _, event := range ordered {
		applied, err := txRepo.applyPointEffect(event)
		if err != nil {
			return nil, err
		}
		if !applied {
			report.SkippedEvents++
			continue
		}
		report.AppliedEvents++
		report.EventCounts[event.EventName]++
		report.LastBlockNumber = event.BlockNumber
		report.LastTxHash = strings.ToLower(event.TxHash)
	}

	// Event-time settlement is complete. Rebuild the current tree once so late-bound
	// subtrees contribute historical base points to their new root without backpaying rewards.
	projectionAt, err := pointProjectionHorizon(tx, ordered)
	if err != nil {
		return nil, err
	}
	if err := rebuildReferralProjectionTx(tx, projectionAt); err != nil {
		return nil, err
	}
	if err := refreshCurrentTeamProfilesTx(tx, projectionAt); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return report, nil
}

func pointProjectionHorizon(runner sqlRunner, events []models.IndexedChainEvent) (time.Time, error) {
	latest := time.Unix(0, 0).UTC()
	for _, event := range events {
		if event.EventName != "Buy" && event.EventName != "PledgeCreated" {
			continue
		}
		parsed, err := parseIndexedEventTimeStrict(event.BlockTime)
		if err != nil {
			return time.Time{}, err
		}
		if parsed.After(latest) {
			latest = parsed.UTC()
		}
	}
	var latestCreated, latestBinding sql.NullTime
	if err := runner.QueryRow(`SELECT MAX(created_at), MAX(referrer_bound_at) FROM users`).Scan(&latestCreated, &latestBinding); err != nil {
		return time.Time{}, err
	}
	for _, candidate := range []sql.NullTime{latestCreated, latestBinding} {
		if candidate.Valid && candidate.Time.UTC().After(latest) {
			latest = candidate.Time.UTC()
		}
	}
	return latest, nil
}

func (r *IndexerRepository) PointProjectionFingerprint() (string, error) {
	if !r.IsAvailable() {
		return "", errors.New("mysql store unavailable")
	}
	queries := []struct {
		name string
		sql  string
	}{
		{"points_ledger", `
			SELECT CONCAT_WS('|', address, COALESCE(project_address, ''), source_type,
				COALESCE(source_tx_hash, ''), source_log_index, source_block_number,
				COALESCE(DATE_FORMAT(source_block_time, '%Y-%m-%dT%H:%i:%s.%f'), ''),
				COALESCE(source_user_address, ''), COALESCE(team_leader_address, ''),
				net_curve_amount, point_multiplier, base_points, reward_rate_bps, points,
				COALESCE(referrer_address, ''), referrer_points)
			FROM points_ledger
			ORDER BY source_tx_hash, source_log_index, address, source_type`},
		{"point_accounts", `
			SELECT CONCAT_WS('|', address, effective_points, base_points, direct_referral_reward,
				team_operation_reward, personal_level,
				COALESCE(DATE_FORMAT(level_achieved_at, '%Y-%m-%dT%H:%i:%s.%f'), ''))
			FROM point_accounts ORDER BY address`},
		{"referral_closure", `
			SELECT CONCAT_WS('|', ancestor_address, descendant_address, depth,
				DATE_FORMAT(active_from, '%Y-%m-%dT%H:%i:%s.%f'))
			FROM referral_closure ORDER BY ancestor_address, descendant_address`},
		{"team_point_profiles", `
			SELECT CONCAT_WS('|', root_address, downline_count, cumulative_base_points,
				reward_rate_bps, COALESCE(next_reward_threshold, ''),
				COALESCE(DATE_FORMAT(relation_snapshot_at, '%Y-%m-%dT%H:%i:%s.%f'), ''),
				active, COALESCE(merged_into_root, ''))
			FROM team_point_profiles ORDER BY root_address`},
		{"point_level_history", `
			SELECT CONCAT_WS('|', address, old_level, new_level, effective_points,
				COALESCE(source_tx_hash, ''), source_log_index,
				DATE_FORMAT(achieved_at, '%Y-%m-%dT%H:%i:%s.%f'))
			FROM point_level_history ORDER BY address, achieved_at, new_level`},
		{"team_reward_rate_history", `
			SELECT CONCAT_WS('|', root_address, old_rate_bps, new_rate_bps,
				cumulative_base_points, COALESCE(source_tx_hash, ''), source_log_index,
				DATE_FORMAT(effective_at, '%Y-%m-%dT%H:%i:%s.%f'))
			FROM team_reward_rate_history ORDER BY root_address, effective_at, new_rate_bps`},
	}

	hasher := sha256.New()
	for _, query := range queries {
		if _, err := fmt.Fprintf(hasher, "[%s]\n", query.name); err != nil {
			return "", err
		}
		rows, err := r.store.DB().Query(query.sql)
		if err != nil {
			return "", err
		}
		for rows.Next() {
			var line string
			if err := rows.Scan(&line); err != nil {
				rows.Close()
				return "", err
			}
			if _, err := fmt.Fprintln(hasher, line); err != nil {
				rows.Close()
				return "", err
			}
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return "", err
		}
		if err := rows.Close(); err != nil {
			return "", err
		}
	}
	return hex.EncodeToString(hasher.Sum(nil)), nil
}
