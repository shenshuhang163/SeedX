package repositories

import (
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"seedx-launchpad/backend/models"
)

type referralNode struct {
	address   string
	parent    string
	boundAt   time.Time
	createdAt time.Time
}

func (r *IndexerRepository) applyPointEvent(event models.IndexedChainEvent, legacySourceType, netCurveAmount string) error {
	if event.ProjectAddress == "" || event.UserAddress == "" || decimalSign(netCurveAmount) <= 0 {
		return nil
	}
	eventTime, err := parseIndexedEventTimeStrict(event.BlockTime)
	if err != nil {
		return fmt.Errorf("invalid point event block time: %w", err)
	}
	eventTime = eventTime.UTC()
	userAddress := normalizeAddress(event.UserAddress)
	projectAddress := normalizeAddress(event.ProjectAddress)
	entryType := "base_buy"
	if legacySourceType == "pledge_buy" || legacySourceType == "base_pledge" {
		entryType = "base_pledge"
	}
	if err := lockPointProjectionTx(r.store.sqlRunner()); err != nil {
		return err
	}
	multiplier, err := r.pointMultiplier(projectAddress, eventTime)
	if err != nil {
		return err
	}
	basePoints := decimalFloor6Mul(netCurveAmount, multiplier)
	if decimalSign(basePoints) <= 0 {
		return nil
	}

	if err := ensureUserTx(r.store.sqlRunner(), userAddress); err != nil {
		return err
	}
	if err := ensureReferralProjectionTx(r.store.sqlRunner(), eventTime); err != nil {
		return err
	}

	var exists int
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1) FROM points_ledger
		WHERE source_tx_hash = ? AND source_log_index = ? AND address = ? AND source_type = ?
	`, normalizeAddress(event.TxHash), event.LogIndex, userAddress, entryType).Scan(&exists); err != nil {
		return err
	}
	if exists > 0 {
		return nil
	}

	referrer, err := referralParentAt(r.store.sqlRunner(), userAddress, eventTime)
	if err != nil {
		return err
	}
	root, err := referralRootAt(r.store.sqlRunner(), userAddress, eventTime)
	if err != nil {
		return err
	}
	if root == "" {
		root = userAddress
	}
	preEventRate := uint64(0)
	if root != userAddress {
		preEventRate, err = r.teamRateBeforeEvent(root, eventTime)
		if err != nil {
			return err
		}
	}
	settlement := buildPointSettlementPlan(userAddress, referrer, root, basePoints, preEventRate)

	baseLedgerID, inserted, err := r.creditPointLedger(pointCredit{
		Address: userAddress, ProjectAddress: projectAddress, SourceType: entryType,
		TxHash: normalizeAddress(event.TxHash), LogIndex: uint64(event.LogIndex), BlockNumber: event.BlockNumber,
		BlockTime: eventTime, SourceUserAddress: userAddress, TeamLeaderAddress: root,
		ReferrerAddress: referrer, ReferrerPoints: settlement.DirectReward,
		NetCurveAmount: netCurveAmount, Multiplier: multiplier, BasePoints: basePoints, Points: basePoints,
	})
	if err != nil || !inserted {
		return err
	}

	if settlement.DirectRecipient != "" {
		if decimalSign(settlement.DirectReward) > 0 {
			if err := ensureUserTx(r.store.sqlRunner(), settlement.DirectRecipient); err != nil {
				return err
			}
			if _, _, err := r.creditPointLedger(pointCredit{
				Address: settlement.DirectRecipient, ProjectAddress: projectAddress, SourceType: "direct_referral_reward",
				TxHash: normalizeAddress(event.TxHash), LogIndex: uint64(event.LogIndex), BlockNumber: event.BlockNumber,
				BlockTime: eventTime, SourceUserAddress: userAddress, TeamLeaderAddress: root,
				BasePoints: basePoints, RewardRateBPS: 1000, Points: settlement.DirectReward, RelatedLedgerID: baseLedgerID,
			}); err != nil {
				return err
			}
		}
	}

	if settlement.TeamRecipient != "" && preEventRate > 0 {
		if decimalSign(settlement.TeamReward) > 0 {
			if err := ensureUserTx(r.store.sqlRunner(), settlement.TeamRecipient); err != nil {
				return err
			}
			if _, _, err := r.creditPointLedger(pointCredit{
				Address: settlement.TeamRecipient, ProjectAddress: projectAddress, SourceType: "team_operation_reward",
				TxHash: normalizeAddress(event.TxHash), LogIndex: uint64(event.LogIndex), BlockNumber: event.BlockNumber,
				BlockTime: eventTime, SourceUserAddress: userAddress, TeamLeaderAddress: root,
				BasePoints: basePoints, RewardRateBPS: preEventRate, Points: settlement.TeamReward, RelatedLedgerID: baseLedgerID,
			}); err != nil {
				return err
			}
		}
	}

	if settlement.CountsTowardTeam {
		if err := r.addTeamBasePoints(root, basePoints, event); err != nil {
			return err
		}
	}
	return nil
}

func lockPointProjectionTx(runner sqlRunner) error {
	var lockName string
	return runner.QueryRow(`
		SELECT lock_name FROM point_projection_locks WHERE lock_name = 'global' FOR UPDATE
	`).Scan(&lockName)
}

type pointCredit struct {
	Address           string
	ProjectAddress    string
	SourceType        string
	TxHash            string
	LogIndex          uint64
	BlockNumber       uint64
	BlockTime         time.Time
	SourceUserAddress string
	TeamLeaderAddress string
	ReferrerAddress   string
	ReferrerPoints    string
	NetCurveAmount    string
	Multiplier        string
	BasePoints        string
	RewardRateBPS     uint64
	Points            string
	RelatedLedgerID   int64
}

func (r *IndexerRepository) creditPointLedger(credit pointCredit) (int64, bool, error) {
	if credit.Multiplier == "" {
		credit.Multiplier = "1.000000"
	}
	if credit.NetCurveAmount == "" {
		credit.NetCurveAmount = "0"
	}
	if credit.BasePoints == "" {
		credit.BasePoints = "0"
	}
	result, err := r.store.DB().Exec(`
		INSERT IGNORE INTO points_ledger (
			address, project_address, source_type, source_tx_hash, source_log_index,
			source_block_number, source_block_time, source_user_address, team_leader_address,
			net_curve_amount, point_multiplier, base_points, reward_rate_bps, related_ledger_id,
			points, referrer_address, referrer_points, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, normalizeAddress(credit.Address), nullableAddress(credit.ProjectAddress), credit.SourceType,
		normalizeAddress(credit.TxHash), credit.LogIndex, credit.BlockNumber, credit.BlockTime,
		nullableAddress(credit.SourceUserAddress), nullableAddress(credit.TeamLeaderAddress),
		normalizeDecimal(credit.NetCurveAmount), normalizeDecimal(credit.Multiplier), decimalFloor6(credit.BasePoints),
		credit.RewardRateBPS, nullableID(credit.RelatedLedgerID), decimalFloor6(credit.Points),
		nullableAddress(credit.ReferrerAddress), decimalFloor6(credit.ReferrerPoints), credit.BlockTime)
	if err != nil {
		return 0, false, err
	}
	affected, _ := result.RowsAffected()
	if affected == 0 {
		return 0, false, nil
	}
	id, _ := result.LastInsertId()
	if err := r.creditPointAccount(credit, decimalFloor6(credit.Points)); err != nil {
		return 0, false, err
	}
	return id, true, nil
}

func (r *IndexerRepository) creditPointAccount(credit pointCredit, points string) error {
	address := normalizeAddress(credit.Address)
	if _, err := r.store.DB().Exec(`INSERT IGNORE INTO point_accounts (address) VALUES (?)`, address); err != nil {
		return err
	}
	var effective, base, direct, team, oldLevel string
	if err := r.store.DB().QueryRow(`
		SELECT effective_points, base_points, direct_referral_reward, team_operation_reward, personal_level
		FROM point_accounts WHERE address = ? FOR UPDATE
	`, address).Scan(&effective, &base, &direct, &team, &oldLevel); err != nil {
		return err
	}
	effective = decimalFloor6(decimalAdd(effective, points))
	switch credit.SourceType {
	case "base_buy", "base_pledge":
		base = decimalFloor6(decimalAdd(base, points))
	case "direct_referral_reward":
		direct = decimalFloor6(decimalAdd(direct, points))
	case "team_operation_reward":
		team = decimalFloor6(decimalAdd(team, points))
	}
	newRule := personalLevelForPoints(effective)
	levelChanged := oldLevel != newRule.Level
	if _, err := r.store.DB().Exec(`
		UPDATE point_accounts
		SET effective_points = ?, base_points = ?, direct_referral_reward = ?,
		    team_operation_reward = ?,
		    level_achieved_at = CASE WHEN ? THEN ? ELSE level_achieved_at END,
		    personal_level = ?
		WHERE address = ?
	`, effective, base, direct, team, levelChanged, credit.BlockTime, newRule.Level, address); err != nil {
		return err
	}
	if levelChanged {
		if err := r.recordCrossedPersonalLevels(address, oldLevel, newRule.Level, effective, credit); err != nil {
			return err
		}
	}
	return nil
}

func (r *IndexerRepository) recordCrossedPersonalLevels(address, oldLevel, newLevel, points string, credit pointCredit) error {
	oldIndex, newIndex := levelIndex(oldLevel), levelIndex(newLevel)
	for i := oldIndex + 1; i <= newIndex; i++ {
		if i <= 0 || i >= len(personalLevelRules) {
			continue
		}
		from := personalLevelRules[i-1].Level
		if i == oldIndex+1 {
			from = oldLevel
		}
		if _, err := r.store.DB().Exec(`
			INSERT IGNORE INTO point_level_history (
				address, old_level, new_level, effective_points, source_tx_hash,
				source_log_index, achieved_at
			) VALUES (?, ?, ?, ?, ?, ?, ?)
		`, address, from, personalLevelRules[i].Level, points, nullableString(credit.TxHash), credit.LogIndex, credit.BlockTime); err != nil {
			return err
		}
	}
	return nil
}

func (r *IndexerRepository) teamRateBeforeEvent(root string, eventTime time.Time) (uint64, error) {
	if err := r.syncTeamProfileAt(root, eventTime); err != nil {
		return 0, err
	}
	var rate uint64
	if err := r.store.DB().QueryRow(`
		SELECT reward_rate_bps FROM team_point_profiles WHERE root_address = ? FOR UPDATE
	`, normalizeAddress(root)).Scan(&rate); err != nil {
		return 0, err
	}
	return rate, nil
}

func (r *IndexerRepository) addTeamBasePoints(root, basePoints string, event models.IndexedChainEvent) error {
	root = normalizeAddress(root)
	var current string
	var oldRate uint64
	if err := r.store.DB().QueryRow(`
		SELECT cumulative_base_points, reward_rate_bps
		FROM team_point_profiles WHERE root_address = ? FOR UPDATE
	`, root).Scan(&current, &oldRate); err != nil {
		return err
	}
	updated := decimalFloor6(decimalAdd(current, basePoints))
	newTier := teamRewardForBasePoints(updated)
	next := nextTeamRewardThreshold(updated)
	if _, err := r.store.DB().Exec(`
		UPDATE team_point_profiles
		SET cumulative_base_points = ?, reward_rate_bps = ?, next_reward_threshold = ?, active = 1
		WHERE root_address = ?
	`, updated, newTier.RewardRateBps, nullableDecimal(next), root); err != nil {
		return err
	}
	if newTier.RewardRateBps != oldRate {
		_, err := r.store.DB().Exec(`
			INSERT IGNORE INTO team_reward_rate_history (
				root_address, old_rate_bps, new_rate_bps, cumulative_base_points,
				source_tx_hash, source_log_index, effective_at
			) VALUES (?, ?, ?, ?, ?, ?, ?)
		`, root, oldRate, newTier.RewardRateBps, updated, normalizeAddress(event.TxHash), event.LogIndex,
			parseIndexedEventTime(event.BlockTime).UTC())
		return err
	}
	return nil
}

func (r *IndexerRepository) syncTeamProfileAt(root string, eventTime time.Time) error {
	root = normalizeAddress(root)
	if _, err := r.store.DB().Exec(`
		INSERT IGNORE INTO team_point_profiles (root_address, relation_snapshot_at) VALUES (?, ?)
	`, root, time.Unix(0, 0).UTC()); err != nil {
		return err
	}
	var snapshot sql.NullTime
	var oldRate uint64
	if err := r.store.DB().QueryRow(`
		SELECT relation_snapshot_at, reward_rate_bps
		FROM team_point_profiles WHERE root_address = ? FOR UPDATE
	`, root).Scan(&snapshot, &oldRate); err != nil {
		return err
	}
	latestBinding, err := latestReferralBindingAt(r.store.sqlRunner(), eventTime)
	if err != nil {
		return err
	}
	if snapshot.Valid && !latestBinding.After(snapshot.Time) {
		return nil
	}
	nodes, err := loadReferralNodes(r.store.sqlRunner())
	if err != nil {
		return err
	}
	baseByUser, err := loadBasePointsByUserAt(r.store.sqlRunner(), eventTime)
	if err != nil {
		return err
	}
	count := uint64(0)
	total := "0.000000"
	for address := range nodes {
		resolved, resolveErr := referralRootFromNodes(nodes, address, eventTime)
		if resolveErr != nil {
			return resolveErr
		}
		if resolved == root && address != root {
			count++
			total = decimalFloor6(decimalAdd(total, baseByUser[address]))
		}
	}
	tier := teamRewardForBasePoints(total)
	next := nextTeamRewardThreshold(total)
	if _, err := r.store.DB().Exec(`
		UPDATE team_point_profiles SET downline_count = ?, cumulative_base_points = ?,
			reward_rate_bps = ?, next_reward_threshold = ?, relation_snapshot_at = ?, active = 1
		WHERE root_address = ?
	`, count, total, tier.RewardRateBps, nullableDecimal(next), latestBinding, root); err != nil {
		return err
	}
	if tier.RewardRateBps != oldRate {
		_, err = r.store.DB().Exec(`
			INSERT IGNORE INTO team_reward_rate_history (
				root_address, old_rate_bps, new_rate_bps, cumulative_base_points, effective_at
			) VALUES (?, ?, ?, ?, ?)
		`, root, oldRate, tier.RewardRateBps, total, latestBinding)
	}
	return err
}

func ensureReferralProjectionTx(runner sqlRunner, now time.Time) error {
	var missing int
	if err := runner.QueryRow(`
		SELECT EXISTS(
			SELECT 1 FROM users u
			LEFT JOIN referral_closure rc
			  ON rc.ancestor_address = u.address AND rc.descendant_address = u.address AND rc.depth = 0
			WHERE rc.ancestor_address IS NULL LIMIT 1
		)
	`).Scan(&missing); err != nil {
		return err
	}
	if missing == 0 {
		return nil
	}
	return rebuildReferralProjectionTx(runner, now)
}

func rebuildReferralProjectionTx(runner sqlRunner, changedAt time.Time) error {
	nodes, err := loadReferralNodes(runner)
	if err != nil {
		return err
	}
	if _, err := runner.Exec(`DELETE FROM referral_closure`); err != nil {
		return err
	}
	addresses := make([]string, 0, len(nodes))
	for address := range nodes {
		addresses = append(addresses, address)
	}
	sort.Strings(addresses)
	for _, descendant := range addresses {
		node := nodes[descendant]
		activeFrom := node.createdAt
		if activeFrom.IsZero() {
			activeFrom = changedAt
		}
		if _, err := runner.Exec(`
			INSERT INTO referral_closure (ancestor_address, descendant_address, depth, active_from)
			VALUES (?, ?, 0, ?)
		`, descendant, descendant, activeFrom); err != nil {
			return err
		}
		ancestor := node.parent
		for depth := 1; ancestor != "" && depth <= referralMaxDepth; depth++ {
			parentNode, ok := nodes[ancestor]
			if !ok {
				break
			}
			if node.boundAt.After(activeFrom) {
				activeFrom = node.boundAt
			}
			if _, err := runner.Exec(`
				INSERT INTO referral_closure (ancestor_address, descendant_address, depth, active_from)
				VALUES (?, ?, ?, ?)
			`, ancestor, descendant, depth, activeFrom); err != nil {
				return err
			}
			node = parentNode
			ancestor = parentNode.parent
		}
		if ancestor != "" {
			return fmt.Errorf("referral chain exceeds %d levels", referralMaxDepth)
		}
	}
	if _, err := runner.Exec(`UPDATE team_point_profiles SET active = 0`); err != nil {
		return err
	}
	for _, address := range addresses {
		if nodes[address].parent != "" {
			continue
		}
		if _, err := runner.Exec(`
			INSERT INTO team_point_profiles (root_address, relation_snapshot_at, active)
			VALUES (?, ?, 1)
			ON DUPLICATE KEY UPDATE relation_snapshot_at = VALUES(relation_snapshot_at), active = 1,
				merged_into_root = NULL
		`, address, changedAt); err != nil {
			return err
		}
	}
	return nil
}

func refreshCurrentTeamProfilesTx(runner sqlRunner, changedAt time.Time) error {
	nodes, err := loadReferralNodes(runner)
	if err != nil {
		return err
	}
	baseByUser, err := loadBasePointsByUserAt(runner, changedAt)
	if err != nil {
		return err
	}
	type teamAggregate struct {
		count uint64
		base  string
	}
	aggregates := map[string]teamAggregate{}
	for address := range nodes {
		root, resolveErr := referralRootFromNodes(nodes, address, changedAt)
		if resolveErr != nil {
			return resolveErr
		}
		if _, exists := aggregates[root]; !exists {
			aggregates[root] = teamAggregate{base: "0.000000"}
		}
		if address == root {
			continue
		}
		aggregate := aggregates[root]
		aggregate.count++
		aggregate.base = decimalFloor6(decimalAdd(aggregate.base, baseByUser[address]))
		aggregates[root] = aggregate
	}

	rows, err := runner.Query(`SELECT root_address FROM team_point_profiles WHERE active = 0`)
	if err != nil {
		return err
	}
	inactiveRoots := []string{}
	for rows.Next() {
		var root string
		if err := rows.Scan(&root); err != nil {
			rows.Close()
			return err
		}
		inactiveRoots = append(inactiveRoots, normalizeAddress(root))
	}
	if err := rows.Close(); err != nil {
		return err
	}
	for _, oldRoot := range inactiveRoots {
		mergedInto, resolveErr := referralRootFromNodes(nodes, oldRoot, changedAt)
		if resolveErr != nil {
			return resolveErr
		}
		if mergedInto != oldRoot {
			if _, err := runner.Exec(`
				UPDATE team_point_profiles SET merged_into_root = ? WHERE root_address = ?
			`, mergedInto, oldRoot); err != nil {
				return err
			}
		}
	}

	for root, aggregate := range aggregates {
		var oldRate uint64
		var existing int
		if err := runner.QueryRow(`SELECT COUNT(1) FROM team_point_profiles WHERE root_address = ?`, root).Scan(&existing); err != nil {
			return err
		}
		if existing > 0 {
			if err := runner.QueryRow(`SELECT reward_rate_bps FROM team_point_profiles WHERE root_address = ?`, root).Scan(&oldRate); err != nil {
				return err
			}
		}
		tier := teamRewardForBasePoints(aggregate.base)
		next := nextTeamRewardThreshold(aggregate.base)
		if _, err := runner.Exec(`
			INSERT INTO team_point_profiles (
				root_address, downline_count, cumulative_base_points, reward_rate_bps,
				next_reward_threshold, relation_snapshot_at, active, merged_into_root
			) VALUES (?, ?, ?, ?, ?, ?, 1, NULL)
			ON DUPLICATE KEY UPDATE downline_count = VALUES(downline_count),
				cumulative_base_points = VALUES(cumulative_base_points), reward_rate_bps = VALUES(reward_rate_bps),
				next_reward_threshold = VALUES(next_reward_threshold), relation_snapshot_at = VALUES(relation_snapshot_at),
				active = 1, merged_into_root = NULL
		`, root, aggregate.count, aggregate.base, tier.RewardRateBps, nullableDecimal(next), changedAt); err != nil {
			return err
		}
		if tier.RewardRateBps != oldRate {
			if _, err := runner.Exec(`
				INSERT IGNORE INTO team_reward_rate_history (
					root_address, old_rate_bps, new_rate_bps, cumulative_base_points, effective_at
				) VALUES (?, ?, ?, ?, ?)
			`, root, oldRate, tier.RewardRateBps, aggregate.base, changedAt); err != nil {
				return err
			}
		}
	}
	return nil
}

func loadReferralNodes(runner sqlRunner) (map[string]referralNode, error) {
	rows, err := runner.Query(`
		SELECT address, COALESCE(referrer_address, ''), referrer_bound_at, created_at FROM users
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	nodes := map[string]referralNode{}
	for rows.Next() {
		var address, parent string
		var boundAt sql.NullTime
		var createdAt time.Time
		if err := rows.Scan(&address, &parent, &boundAt, &createdAt); err != nil {
			return nil, err
		}
		node := referralNode{address: normalizeAddress(address), parent: normalizeAddress(parent), createdAt: createdAt.UTC()}
		if boundAt.Valid {
			node.boundAt = boundAt.Time.UTC()
		}
		nodes[node.address] = node
	}
	return nodes, rows.Err()
}

func referralRootFromNodes(nodes map[string]referralNode, address string, at time.Time) (string, error) {
	current := normalizeAddress(address)
	for depth := 0; depth < referralMaxDepth; depth++ {
		node, ok := nodes[current]
		if !ok || node.parent == "" || node.boundAt.IsZero() || node.boundAt.After(at) {
			return current, nil
		}
		current = node.parent
	}
	return "", fmt.Errorf("referral chain exceeds %d levels", referralMaxDepth)
}

func referralRootAt(runner sqlRunner, address string, at time.Time) (string, error) {
	nodes, err := loadReferralNodes(runner)
	if err != nil {
		return "", err
	}
	return referralRootFromNodes(nodes, address, at)
}

func referralParentAt(runner sqlRunner, address string, at time.Time) (string, error) {
	var parent sql.NullString
	var boundAt sql.NullTime
	err := runner.QueryRow(`SELECT referrer_address, referrer_bound_at FROM users WHERE address = ?`, normalizeAddress(address)).Scan(&parent, &boundAt)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if !parent.Valid || !boundAt.Valid || boundAt.Time.UTC().After(at) {
		return "", nil
	}
	return normalizeAddress(parent.String), nil
}

func latestReferralBindingAt(runner sqlRunner, at time.Time) (time.Time, error) {
	var latest sql.NullTime
	if err := runner.QueryRow(`
		SELECT MAX(referrer_bound_at) FROM users WHERE referrer_bound_at <= ?
	`, at).Scan(&latest); err != nil {
		return time.Time{}, err
	}
	if latest.Valid {
		return latest.Time.UTC(), nil
	}
	return time.Unix(0, 0).UTC(), nil
}

func loadBasePointsByUserAt(runner sqlRunner, at time.Time) (map[string]string, error) {
	rows, err := runner.Query(`
		SELECT source_user_address, COALESCE(SUM(points), 0)
		FROM points_ledger
		WHERE source_type IN ('base_buy', 'base_pledge') AND source_block_time <= ?
		GROUP BY source_user_address
	`, at)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var address sql.NullString
		var points string
		if err := rows.Scan(&address, &points); err != nil {
			return nil, err
		}
		if address.Valid {
			out[normalizeAddress(address.String)] = decimalFloor6(points)
		}
	}
	return out, rows.Err()
}

func ensureUserTx(runner sqlRunner, address string) error {
	_, err := runner.Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, normalizeAddress(address))
	return err
}

func levelIndex(level string) int {
	for i, rule := range personalLevelRules {
		if rule.Level == level {
			return i
		}
	}
	return 0
}

func nullableID(id int64) interface{} {
	if id <= 0 {
		return nil
	}
	return id
}

func nullableDecimal(value string) interface{} {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	return decimalFloor6(value)
}
