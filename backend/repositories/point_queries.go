package repositories

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"seedx-launchpad/backend/models"
)

func (r *PointRepository) Rules() models.PointRulesResponse {
	return PointRules()
}

func (r *PointRepository) getUserPointsV2(address string) (*models.UserPointsSummary, error) {
	address = normalizeAddress(address)
	invitationRepo := NewInvitationRepository(r.store)
	inviteCode, err := invitationRepo.EnsureUserInviteCode(address)
	if err != nil {
		return nil, err
	}
	if _, err := r.store.DB().Exec(`INSERT IGNORE INTO point_accounts (address) VALUES (?)`, address); err != nil {
		return nil, err
	}

	summary := &models.UserPointsSummary{Address: address, InviteCode: inviteCode}
	var level string
	if err := r.store.DB().QueryRow(`
		SELECT effective_points, base_points, direct_referral_reward, team_operation_reward, personal_level
		FROM point_accounts WHERE address = ?
	`, address).Scan(&summary.PersonalEffectivePoints, &summary.BasePointsTotal,
		&summary.DirectReferralRewardTotal, &summary.TeamOperationRewardTotal, &level); err != nil {
		return nil, err
	}
	summary.TotalPoints = summary.PersonalEffectivePoints
	summary.ReferralRewardTotal = summary.DirectReferralRewardTotal
	levelRule := personalLevelForPoints(summary.PersonalEffectivePoints)
	summary.PersonalLevel = levelRule.Level
	summary.PersonalLevelName = levelRule.NameZh
	summary.NextPersonalLevel = levelRule.NextLevel
	if levelRule.NextMinimum != "" {
		summary.PointsToNextPersonalLevel = decimalPositiveDifference(levelRule.NextMinimum, summary.PersonalEffectivePoints)
	} else {
		summary.PointsToNextPersonalLevel = "0.000000"
	}

	var referrer, referrerCode sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT u.referrer_address, parent.invite_code
		FROM users u LEFT JOIN users parent ON parent.address = u.referrer_address
		WHERE u.address = ?
	`, address).Scan(&referrer, &referrerCode); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	summary.ReferrerAddress = nullString(referrer)
	summary.ReferrerInviteCode = nullString(referrerCode)
	team, err := r.GetTeamSummary(address)
	if err != nil {
		return nil, err
	}
	summary.TeamLeaderAddress = team.TeamLeaderAddress
	summary.IsTeamLeader = team.IsTeamLeader
	summary.TeamDownlineBasePoints = team.CumulativeBasePoints
	summary.TeamRewardRateBps = team.CurrentRewardRateBps
	summary.NextTeamRewardThreshold = team.NextRewardThreshold

	summary.NetworkSummary, err = r.networkSummaryV2(address)
	if err != nil {
		return nil, err
	}
	summary.DownlinePoints = summary.NetworkSummary.TotalPoints
	summary.DirectReferralCount = summary.NetworkSummary.Depth1Count
	summary.RecentActivity = r.loadRecentActivitySummaryV2(address)
	directPage, err := r.ListDirectReferrals(address, 25, 0)
	if err != nil {
		return nil, err
	}
	summary.DirectReferrals = directPage.Items
	ledgerPage, err := r.ListPointLedger(models.PointLedgerQuery{Address: address, Limit: 100})
	if err != nil {
		return nil, err
	}
	summary.Ledger = ledgerPage.Items
	return summary, nil
}

func (r *PointRepository) ListPointLedger(query models.PointLedgerQuery) (*models.PagedResponse[models.PointLedgerItem], error) {
	limit, offset := normalizePointPage(query.Limit, query.Offset, 30, 200)
	where := []string{"1=1"}
	args := []interface{}{}
	appendEqual := func(column, value string) {
		value = normalizeAddress(value)
		if value != "" {
			where = append(where, column+" = ?")
			args = append(args, value)
		}
	}
	appendEqual("address", query.Address)
	appendEqual("source_user_address", query.SourceUserAddress)
	appendEqual("team_leader_address", query.TeamLeaderAddress)
	appendEqual("project_address", query.ProjectAddress)
	if sourceType := strings.TrimSpace(query.SourceType); sourceType != "" {
		where = append(where, "source_type = ?")
		args = append(args, sourceType)
	}
	appendEqual("source_tx_hash", query.TxHash)
	if start, ok := parsePointQueryTime(query.StartTime); ok {
		where = append(where, "source_block_time >= ?")
		args = append(args, start)
	}
	if end, ok := parsePointQueryTime(query.EndTime); ok {
		where = append(where, "source_block_time <= ?")
		args = append(args, end)
	}
	whereSQL := strings.Join(where, " AND ")
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM points_ledger WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT id, address, COALESCE(project_address, ''), source_type, COALESCE(source_tx_hash, ''),
			source_log_index, source_block_number, COALESCE(source_user_address, ''),
			COALESCE(team_leader_address, ''), net_curve_amount, point_multiplier, base_points,
			reward_rate_bps, points, referrer_points, source_block_time, created_at
		FROM points_ledger WHERE `+whereSQL+`
		ORDER BY source_block_number DESC, source_log_index DESC, id DESC LIMIT ? OFFSET ?
	`, append(args, limit, offset)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.PointLedgerItem{}
	for rows.Next() {
		var item models.PointLedgerItem
		var blockTime, createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.Address, &item.ProjectAddress, &item.SourceType, &item.SourceTxHash,
			&item.SourceLogIndex, &item.SourceBlockNumber, &item.SourceUserAddress, &item.TeamLeaderAddress,
			&item.NetCurveAmount, &item.PointMultiplier, &item.BasePoints, &item.RewardRateBps,
			&item.Points, &item.ReferrerPoints, &blockTime, &createdAt); err != nil {
			return nil, err
		}
		item.BlockTime = pointAPITime(blockTime)
		item.CreatedAt = pointAPITime(createdAt)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

func (r *PointRepository) ListDirectReferrals(address string, limit, offset int) (*models.PagedResponse[models.DirectReferralItem], error) {
	address = normalizeAddress(address)
	limit, offset = normalizePointPage(limit, offset, 30, 200)
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM users WHERE referrer_address = ?`, address).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT u.address, COALESCE(u.invite_code, ''), COALESCE(u.referrer_bound_at, u.created_at),
			COALESCE(pa.effective_points, 0), COALESCE(pa.personal_level, 'L0'),
			COALESCE(pa.base_points, 0), COALESCE(rewards.points, 0)
		FROM users u LEFT JOIN point_accounts pa ON pa.address = u.address
		LEFT JOIN (
			SELECT source_user_address, SUM(points) AS points
			FROM points_ledger
			WHERE address = ? AND source_type = 'direct_referral_reward'
			GROUP BY source_user_address
		) rewards ON rewards.source_user_address = u.address
		WHERE u.referrer_address = ?
		ORDER BY COALESCE(u.referrer_bound_at, u.created_at) DESC, u.address ASC LIMIT ? OFFSET ?
	`, address, address, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.DirectReferralItem{}
	for rows.Next() {
		var item models.DirectReferralItem
		var joinedAt time.Time
		if err := rows.Scan(&item.Address, &item.InviteCode, &joinedAt, &item.PersonalEffectivePoints,
			&item.PersonalLevel, &item.BasePoints, &item.ReferralReward); err != nil {
			return nil, err
		}
		item.Points = item.PersonalEffectivePoints
		item.JoinedAt = joinedAt.UTC().Format(time.RFC3339)
		items = append(items, item)
	}
	return models.NewPagedResponse(items, total, limit, offset), rows.Err()
}

func (r *PointRepository) GetTeamSummary(address string) (*models.TeamPointsSummary, error) {
	address = normalizeAddress(address)
	now := time.Now().UTC()
	tx, err := r.store.DB().Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if err := lockPointProjectionTx(tx); err != nil {
		return nil, err
	}
	if err := ensureReferralProjectionTx(tx, now); err != nil {
		return nil, err
	}
	root, err := currentReferralRoot(tx, address)
	if err != nil {
		return nil, err
	}
	if root == "" {
		root = address
	}
	if err := NewIndexerRepository(r.store.WithTx(tx)).syncTeamProfileAt(root, now); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	response := &models.TeamPointsSummary{Address: address, TeamLeaderAddress: root, IsTeamLeader: root == address}
	var next sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT downline_count, cumulative_base_points, reward_rate_bps, next_reward_threshold
		FROM team_point_profiles WHERE root_address = ?
	`, root).Scan(&response.DownlineCount, &response.CumulativeBasePoints,
		&response.CurrentRewardRateBps, &next); err != nil {
		return nil, err
	}
	response.NextRewardThreshold = nullString(next)
	response.PointsToNextRewardTier = decimalPositiveDifference(response.NextRewardThreshold, response.CumulativeBasePoints)
	_ = r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(points), 0) FROM points_ledger
		WHERE address = ? AND source_type = 'team_operation_reward'
	`, root).Scan(&response.TeamOperationRewardTotal)
	return response, nil
}

func (r *PointRepository) ListTeamMembers(query models.TeamMemberQuery) (*models.PagedResponse[models.TeamMemberItem], error) {
	root := normalizeAddress(query.TeamLeaderAddress)
	limit, offset := normalizePointPage(query.Limit, query.Offset, 30, 200)
	where := []string{"rc.ancestor_address = ?", "rc.depth > 0"}
	args := []interface{}{root}
	if query.Depth > 0 {
		where = append(where, "rc.depth = ?")
		args = append(args, query.Depth)
	}
	if level := strings.ToUpper(strings.TrimSpace(query.PersonalLevel)); level != "" {
		where = append(where, "COALESCE(pa.personal_level, 'L0') = ?")
		args = append(args, level)
	}
	if keyword := strings.ToLower(strings.TrimSpace(query.Keyword)); keyword != "" {
		where = append(where, "u.address LIKE ?")
		args = append(args, "%"+keyword+"%")
	}
	if minimum := strings.TrimSpace(query.MinBasePoints); minimum != "" {
		where = append(where, "COALESCE(pa.base_points, 0) >= ?")
		args = append(args, minimum)
	}
	if maximum := strings.TrimSpace(query.MaxBasePoints); maximum != "" {
		where = append(where, "COALESCE(pa.base_points, 0) <= ?")
		args = append(args, maximum)
	}
	whereSQL := strings.Join(where, " AND ")
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1) FROM referral_closure rc
		JOIN users u ON u.address = rc.descendant_address
		LEFT JOIN point_accounts pa ON pa.address = u.address WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT u.address, COALESCE(u.referrer_address, ''), rc.depth, rc.active_from,
			COALESCE(pa.effective_points, 0), COALESCE(pa.personal_level, 'L0'), COALESCE(pa.base_points, 0)
		FROM referral_closure rc JOIN users u ON u.address = rc.descendant_address
		LEFT JOIN point_accounts pa ON pa.address = u.address WHERE `+whereSQL+`
		ORDER BY pa.base_points DESC, rc.depth ASC, u.address ASC LIMIT ? OFFSET ?
	`, append(args, limit, offset)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.TeamMemberItem{}
	for rows.Next() {
		var item models.TeamMemberItem
		var joinedAt time.Time
		if err := rows.Scan(&item.Address, &item.DirectReferrerAddress, &item.Depth, &joinedAt,
			&item.PersonalEffectivePoints, &item.PersonalLevel, &item.BasePoints); err != nil {
			return nil, err
		}
		item.JoinedAt = joinedAt.UTC().Format(time.RFC3339)
		items = append(items, item)
	}
	return models.NewPagedResponse(items, total, limit, offset), rows.Err()
}

func (r *PointRepository) ListTeamContributions(root string, query models.PointLedgerQuery) (*models.PagedResponse[models.PointLedgerItem], error) {
	root = normalizeAddress(root)
	limit, offset := normalizePointPage(query.Limit, query.Offset, 30, 200)
	where := []string{"rc.ancestor_address = ?", "rc.depth > 0", "pl.source_type IN ('base_buy', 'base_pledge')"}
	args := []interface{}{root}
	if project := normalizeAddress(query.ProjectAddress); project != "" {
		where = append(where, "pl.project_address = ?")
		args = append(args, project)
	}
	if sourceUser := normalizeAddress(query.SourceUserAddress); sourceUser != "" {
		where = append(where, "pl.source_user_address = ?")
		args = append(args, sourceUser)
	}
	if start, ok := parsePointQueryTime(query.StartTime); ok {
		where = append(where, "pl.source_block_time >= ?")
		args = append(args, start)
	}
	if end, ok := parsePointQueryTime(query.EndTime); ok {
		where = append(where, "pl.source_block_time <= ?")
		args = append(args, end)
	}
	whereSQL := strings.Join(where, " AND ")
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1) FROM points_ledger pl
		JOIN referral_closure rc ON rc.descendant_address = pl.source_user_address
		WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT pl.id, pl.address, COALESCE(pl.project_address, ''), pl.source_type,
			COALESCE(pl.source_tx_hash, ''), pl.source_log_index, pl.source_block_number,
			COALESCE(pl.source_user_address, ''), COALESCE(pl.team_leader_address, ''),
			pl.net_curve_amount, pl.point_multiplier, pl.base_points, pl.reward_rate_bps,
			pl.points, pl.referrer_points, pl.source_block_time, pl.created_at
		FROM points_ledger pl
		JOIN referral_closure rc ON rc.descendant_address = pl.source_user_address
		WHERE `+whereSQL+`
		ORDER BY pl.source_block_number DESC, pl.source_log_index DESC, pl.id DESC LIMIT ? OFFSET ?
	`, append(args, limit, offset)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.PointLedgerItem{}
	for rows.Next() {
		var item models.PointLedgerItem
		var blockTime, createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.Address, &item.ProjectAddress, &item.SourceType,
			&item.SourceTxHash, &item.SourceLogIndex, &item.SourceBlockNumber, &item.SourceUserAddress,
			&item.TeamLeaderAddress, &item.NetCurveAmount, &item.PointMultiplier, &item.BasePoints,
			&item.RewardRateBps, &item.Points, &item.ReferrerPoints, &blockTime, &createdAt); err != nil {
			return nil, err
		}
		item.BlockTime = pointAPITime(blockTime)
		item.CreatedAt = pointAPITime(createdAt)
		items = append(items, item)
	}
	return models.NewPagedResponse(items, total, limit, offset), rows.Err()
}

func (r *PointRepository) ListLevelHistory(address string, limit, offset int) (*models.PagedResponse[models.PointLevelHistoryItem], error) {
	limit, offset = normalizePointPage(limit, offset, 30, 200)
	where, args := "1=1", []interface{}{}
	if address = normalizeAddress(address); address != "" {
		where = "address = ?"
		args = append(args, address)
	}
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM point_level_history WHERE `+where, args...).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT id, address, old_level, new_level, effective_points, COALESCE(source_tx_hash, ''),
			source_log_index, achieved_at FROM point_level_history WHERE `+where+`
		ORDER BY achieved_at DESC, id DESC LIMIT ? OFFSET ?
	`, append(args, limit, offset)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.PointLevelHistoryItem{}
	for rows.Next() {
		var item models.PointLevelHistoryItem
		var achievedAt time.Time
		if err := rows.Scan(&item.ID, &item.Address, &item.OldLevel, &item.NewLevel, &item.EffectivePoints,
			&item.SourceTxHash, &item.SourceLogIndex, &achievedAt); err != nil {
			return nil, err
		}
		item.AchievedAt = achievedAt.UTC().Format(time.RFC3339)
		items = append(items, item)
	}
	return models.NewPagedResponse(items, total, limit, offset), rows.Err()
}

func (r *PointRepository) AdminOverview() (*models.AdminPointsOverview, error) {
	response := &models.AdminPointsOverview{PersonalLevelDistribution: map[string]int{}}
	if err := r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(effective_points), 0), COALESCE(SUM(base_points), 0),
			COALESCE(SUM(direct_referral_reward), 0), COALESCE(SUM(team_operation_reward), 0), COUNT(1)
		FROM point_accounts
	`).Scan(&response.TotalEffectivePoints, &response.TotalBasePoints,
		&response.TotalDirectReferralRewards, &response.TotalTeamOperationRewards, &response.PointAccountCount); err != nil {
		return nil, err
	}
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM team_point_profiles WHERE active = 1`).Scan(&response.TeamCount); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`SELECT personal_level, COUNT(1) FROM point_accounts GROUP BY personal_level`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var level string
		var count int
		if err := rows.Scan(&level, &count); err != nil {
			return nil, err
		}
		response.PersonalLevelDistribution[level] = count
	}
	return response, rows.Err()
}

func (r *PointRepository) AdminUsers(keyword, level string, limit, offset int) (*models.PagedResponse[models.AdminPointUserItem], error) {
	limit, offset = normalizePointPage(limit, offset, 30, 200)
	where := []string{"1=1"}
	args := []interface{}{}
	if keyword = strings.ToLower(strings.TrimSpace(keyword)); keyword != "" {
		where = append(where, "u.address LIKE ?")
		args = append(args, "%"+keyword+"%")
	}
	if level = strings.ToUpper(strings.TrimSpace(level)); level != "" {
		where = append(where, "COALESCE(pa.personal_level, 'L0') = ?")
		args = append(args, level)
	}
	whereSQL := strings.Join(where, " AND ")
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM users u LEFT JOIN point_accounts pa ON pa.address = u.address WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT u.address, COALESCE(u.invite_code, ''), COALESCE(u.referrer_address, ''),
			COALESCE((SELECT ancestor_address FROM referral_closure WHERE descendant_address = u.address ORDER BY depth DESC LIMIT 1), u.address),
			COALESCE(pa.effective_points, 0), COALESCE(pa.personal_level, 'L0'), COALESCE(pa.base_points, 0),
			COALESCE(pa.direct_referral_reward, 0), COALESCE(pa.team_operation_reward, 0), COALESCE(pa.updated_at, u.updated_at)
		FROM users u LEFT JOIN point_accounts pa ON pa.address = u.address WHERE `+whereSQL+`
		ORDER BY pa.effective_points DESC, u.address ASC LIMIT ? OFFSET ?
	`, append(args, limit, offset)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.AdminPointUserItem{}
	for rows.Next() {
		var item models.AdminPointUserItem
		var updatedAt time.Time
		if err := rows.Scan(&item.Address, &item.InviteCode, &item.ReferrerAddress, &item.TeamLeaderAddress,
			&item.PersonalEffectivePoints, &item.PersonalLevel, &item.BasePointsTotal,
			&item.DirectReferralRewardTotal, &item.TeamOperationRewardTotal, &updatedAt); err != nil {
			return nil, err
		}
		item.UpdatedAt = updatedAt.UTC().Format(time.RFC3339)
		items = append(items, item)
	}
	return models.NewPagedResponse(items, total, limit, offset), rows.Err()
}

func (r *PointRepository) AdminTeams(limit, offset int) (*models.PagedResponse[models.AdminPointTeamItem], error) {
	limit, offset = normalizePointPage(limit, offset, 30, 200)
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM team_point_profiles WHERE active = 1`).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT tp.root_address, tp.downline_count, tp.cumulative_base_points, tp.reward_rate_bps,
			COALESCE(tp.next_reward_threshold, ''), COALESCE(SUM(pl.points), 0), tp.updated_at
		FROM team_point_profiles tp LEFT JOIN points_ledger pl
			ON pl.address = tp.root_address AND pl.source_type = 'team_operation_reward'
		WHERE tp.active = 1 GROUP BY tp.root_address
		ORDER BY tp.cumulative_base_points DESC, tp.root_address ASC LIMIT ? OFFSET ?
	`, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.AdminPointTeamItem{}
	for rows.Next() {
		var item models.AdminPointTeamItem
		var updatedAt time.Time
		if err := rows.Scan(&item.RootAddress, &item.DownlineCount, &item.CumulativeBasePoints,
			&item.RewardRateBps, &item.NextRewardThreshold, &item.TeamOperationRewardTotal, &updatedAt); err != nil {
			return nil, err
		}
		item.UpdatedAt = updatedAt.UTC().Format(time.RFC3339)
		items = append(items, item)
	}
	return models.NewPagedResponse(items, total, limit, offset), rows.Err()
}

func (r *PointRepository) ListRewardRateHistory(root string, limit, offset int) (*models.PagedResponse[models.TeamRewardRateHistoryItem], error) {
	limit, offset = normalizePointPage(limit, offset, 30, 200)
	where, args := "1=1", []interface{}{}
	if root = normalizeAddress(root); root != "" {
		where = "root_address = ?"
		args = append(args, root)
	}
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM team_reward_rate_history WHERE `+where, args...).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT id, root_address, old_rate_bps, new_rate_bps, cumulative_base_points,
			COALESCE(source_tx_hash, ''), source_log_index, effective_at
		FROM team_reward_rate_history WHERE `+where+` ORDER BY effective_at DESC, id DESC LIMIT ? OFFSET ?
	`, append(args, limit, offset)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.TeamRewardRateHistoryItem{}
	for rows.Next() {
		var item models.TeamRewardRateHistoryItem
		var effectiveAt time.Time
		if err := rows.Scan(&item.ID, &item.RootAddress, &item.OldRateBps, &item.NewRateBps,
			&item.CumulativeBasePoints, &item.SourceTxHash, &item.SourceLogIndex, &effectiveAt); err != nil {
			return nil, err
		}
		item.EffectiveAt = effectiveAt.UTC().Format(time.RFC3339)
		items = append(items, item)
	}
	return models.NewPagedResponse(items, total, limit, offset), rows.Err()
}

func (r *PointRepository) Reconciliation() (*models.PointReconciliationResponse, error) {
	response := &models.PointReconciliationResponse{CheckedAt: time.Now().UTC().Format(time.RFC3339)}
	if err := r.store.DB().QueryRow(`SELECT COALESCE(SUM(points), 0) FROM points_ledger`).Scan(&response.LedgerEffectivePoints); err != nil {
		return nil, err
	}
	if err := r.store.DB().QueryRow(`SELECT COALESCE(SUM(effective_points), 0), COALESCE(SUM(base_points), 0) FROM point_accounts`).Scan(
		&response.AccountEffectivePoints, &response.AccountBasePoints); err != nil {
		return nil, err
	}
	if err := r.store.DB().QueryRow(`SELECT COALESCE(SUM(points), 0) FROM points_ledger WHERE source_type IN ('base_buy', 'base_pledge')`).Scan(&response.LedgerBasePoints); err != nil {
		return nil, err
	}
	if err := r.store.DB().QueryRow(`SELECT COALESCE(SUM(cumulative_base_points), 0) FROM team_point_profiles WHERE active = 1`).Scan(&response.TeamProfileBasePoints); err != nil {
		return nil, err
	}
	if err := r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(pl.points), 0)
		FROM points_ledger pl
		JOIN referral_closure rc ON rc.descendant_address = pl.source_user_address AND rc.depth > 0
		JOIN team_point_profiles tp ON tp.root_address = rc.ancestor_address AND tp.active = 1
		WHERE pl.source_type IN ('base_buy', 'base_pledge')
	`).Scan(&response.TeamLedgerBasePoints); err != nil {
		return nil, err
	}
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1) FROM (
			SELECT addresses.address,
				COALESCE(pa.effective_points, 0) account_effective,
				COALESCE(pa.base_points, 0) account_base,
				COALESCE(pa.direct_referral_reward, 0) account_direct,
				COALESCE(pa.team_operation_reward, 0) account_team,
				COALESCE(pa.personal_level, '') account_level,
				COALESCE(ledger.effective, 0) ledger_effective,
				COALESCE(ledger.base, 0) ledger_base,
				COALESCE(ledger.direct_points, 0) ledger_direct,
				COALESCE(ledger.team_points, 0) ledger_team,
				CASE
					WHEN COALESCE(ledger.effective, 0) >= 10000000 THEN 'L5'
					WHEN COALESCE(ledger.effective, 0) >= 2000000 THEN 'L4'
					WHEN COALESCE(ledger.effective, 0) >= 500000 THEN 'L3'
					WHEN COALESCE(ledger.effective, 0) >= 100000 THEN 'L2'
					WHEN COALESCE(ledger.effective, 0) >= 10000 THEN 'L1'
					ELSE 'L0'
				END expected_level
			FROM (
				SELECT address FROM point_accounts
				UNION SELECT address FROM points_ledger
			) addresses
			LEFT JOIN point_accounts pa ON pa.address = addresses.address
			LEFT JOIN (
				SELECT address, SUM(points) effective,
					SUM(CASE WHEN source_type IN ('base_buy', 'base_pledge') THEN points ELSE 0 END) base,
					SUM(CASE WHEN source_type = 'direct_referral_reward' THEN points ELSE 0 END) direct_points,
					SUM(CASE WHEN source_type = 'team_operation_reward' THEN points ELSE 0 END) team_points
				FROM points_ledger GROUP BY address
			) ledger ON ledger.address = addresses.address
		) balances
		WHERE account_effective <> ledger_effective OR account_base <> ledger_base
		   OR account_direct <> ledger_direct OR account_team <> ledger_team
		   OR account_level <> expected_level
	`).Scan(&response.AccountMismatchCount); err != nil {
		return nil, err
	}
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1) FROM (
			SELECT aggregate.*,
				CASE
					WHEN expected_base >= 100000000 THEN 300
					WHEN expected_base >= 20000000 THEN 200
					WHEN expected_base >= 5000000 THEN 150
					WHEN expected_base >= 1000000 THEN 100
					WHEN expected_base >= 100000 THEN 50
					ELSE 0
				END expected_rate,
				CASE
					WHEN expected_base >= 100000000 THEN NULL
					WHEN expected_base >= 20000000 THEN 100000000
					WHEN expected_base >= 5000000 THEN 20000000
					WHEN expected_base >= 1000000 THEN 5000000
					WHEN expected_base >= 100000 THEN 1000000
					ELSE 100000
				END expected_next_threshold
			FROM (
				SELECT tp.root_address, tp.downline_count, tp.cumulative_base_points,
					tp.reward_rate_bps, tp.next_reward_threshold,
					COUNT(DISTINCT rc.descendant_address) expected_count,
					COALESCE(SUM(pl.points), 0) expected_base
				FROM team_point_profiles tp
				LEFT JOIN referral_closure rc
				  ON rc.ancestor_address = tp.root_address AND rc.depth > 0
				LEFT JOIN points_ledger pl
				  ON pl.source_user_address = rc.descendant_address
				 AND pl.source_type IN ('base_buy', 'base_pledge')
				WHERE tp.active = 1
				GROUP BY tp.root_address, tp.downline_count, tp.cumulative_base_points,
					tp.reward_rate_bps, tp.next_reward_threshold
			) aggregate
		) compared
		WHERE downline_count <> expected_count
		   OR cumulative_base_points <> expected_base
		   OR reward_rate_bps <> expected_rate
		   OR NOT (next_reward_threshold <=> expected_next_threshold)
	`).Scan(&response.TeamMismatchCount); err != nil {
		return nil, err
	}
	response.Consistent = response.AccountMismatchCount == 0 && response.TeamMismatchCount == 0 &&
		decimalCompare(response.LedgerEffectivePoints, response.AccountEffectivePoints) == 0 &&
		decimalCompare(response.LedgerBasePoints, response.AccountBasePoints) == 0
	return response, nil
}

func (r *PointRepository) networkSummaryV2(address string) (models.PointNetworkSummary, error) {
	summary := models.PointNetworkSummary{}
	rows, err := r.store.DB().Query(`
		SELECT rc.depth, COUNT(1), COALESCE(SUM(pa.base_points), 0)
		FROM referral_closure rc LEFT JOIN point_accounts pa ON pa.address = rc.descendant_address
		WHERE rc.ancestor_address = ? AND rc.depth > 0 GROUP BY rc.depth
	`, normalizeAddress(address))
	if err != nil {
		return summary, err
	}
	defer rows.Close()
	for rows.Next() {
		var depth, count int
		var points string
		if err := rows.Scan(&depth, &count, &points); err != nil {
			return summary, err
		}
		summary.TotalCount += count
		summary.TotalPoints = decimalFloor6(decimalAdd(summary.TotalPoints, points))
		switch depth {
		case 1:
			summary.Depth1Count, summary.Depth1Points = count, points
		case 2:
			summary.Depth2Count, summary.Depth2Points = count, points
		case 3:
			summary.Depth3Count, summary.Depth3Points = count, points
		}
	}
	return summary, rows.Err()
}

func (r *PointRepository) loadRecentActivitySummaryV2(address string) models.PointActivitySummary {
	summary := models.PointActivitySummary{}
	var start, end time.Time
	_ = r.store.DB().QueryRow(`
		SELECT DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 30 DAY), UTC_TIMESTAMP(3),
			COALESCE(SUM(CASE WHEN source_type IN ('base_buy', 'base_pledge') THEN points ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN source_type = 'direct_referral_reward' THEN points ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN source_type = 'team_operation_reward' THEN points ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN source_type IN ('base_buy', 'base_pledge') THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN source_type = 'direct_referral_reward' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN source_type = 'team_operation_reward' THEN 1 ELSE 0 END), 0)
		FROM points_ledger WHERE address = ? AND source_block_time >= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 30 DAY)
	`, normalizeAddress(address)).Scan(&start, &end, &summary.TradePoints, &summary.ReferralPoints,
		&summary.TeamRewardPoints, &summary.TradeEvents, &summary.ReferralEvents, &summary.TeamRewardEvents)
	summary.WindowStart = start.UTC().Format(time.RFC3339)
	summary.WindowEnd = end.UTC().Format(time.RFC3339)
	summary.TradeRewardPoints = summary.ReferralPoints
	summary.ReferralRewardPoints = summary.ReferralPoints
	return summary
}

func currentReferralRoot(runner sqlRunner, address string) (string, error) {
	var root sql.NullString
	err := runner.QueryRow(`
		SELECT ancestor_address FROM referral_closure
		WHERE descendant_address = ? ORDER BY depth DESC LIMIT 1
	`, normalizeAddress(address)).Scan(&root)
	if errors.Is(err, sql.ErrNoRows) {
		return normalizeAddress(address), nil
	}
	return normalizeAddress(root.String), err
}

func normalizePointPage(limit, offset, defaultLimit, maxLimit int) (int, int) {
	if limit <= 0 {
		limit = defaultLimit
	}
	if limit > maxLimit {
		limit = maxLimit
	}
	if offset < 0 {
		offset = 0
	}
	return limit, offset
}

func parsePointQueryTime(raw string) (time.Time, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, false
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02"} {
		if parsed, err := time.Parse(layout, raw); err == nil {
			return parsed.UTC(), true
		}
	}
	return time.Time{}, false
}

func pointAPITime(value sql.NullTime) string {
	if !value.Valid {
		return ""
	}
	return value.Time.UTC().Format(time.RFC3339)
}
