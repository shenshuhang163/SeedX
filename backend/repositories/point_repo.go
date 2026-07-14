package repositories

import (
	"database/sql"
	"errors"
	"strings"

	"seedx-launchpad/backend/models"
)

type PointRepository struct {
	store *Store
}

func NewPointRepository(store *Store) *PointRepository {
	return &PointRepository{store: store}
}

func (r *PointRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *PointRepository) BindReferrer(address string, referrerAddress string) (bool, error) {
	binding, err := NewInvitationRepository(r.store).BindReferrer(address, referrerAddress, "", "referral_link")
	return binding.Bound, err
}

func (r *PointRepository) BindReferrerWithInvite(address, referrerAddress, inviteCode, source string) (ReferralBinding, error) {
	if !r.IsAvailable() {
		return ReferralBinding{}, errors.New("mysql store unavailable")
	}
	return NewInvitationRepository(r.store).BindReferrer(address, referrerAddress, inviteCode, source)
}

func (r *PointRepository) GetUserPoints(address string) (*models.UserPointsSummary, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	address = strings.ToLower(strings.TrimSpace(address))
	invitationRepo := NewInvitationRepository(r.store)
	if _, err := invitationRepo.EnsureUserInviteCode(address); err != nil {
		return nil, err
	}
	summary := &models.UserPointsSummary{Address: address}

	var total sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(points), 0)
		FROM points_ledger
		WHERE address = ?
	`, address).Scan(&total); err != nil {
		return nil, err
	}
	summary.TotalPoints = nullString(total)

	var referrerAddress, inviteCode, referrerInviteCode sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT COALESCE(u.referrer_address, ''), COALESCE(u.invite_code, ''), COALESCE(r.invite_code, '')
		FROM users u
		LEFT JOIN users r ON r.address = u.referrer_address
		WHERE u.address = ?
	`, address).Scan(&referrerAddress, &inviteCode, &referrerInviteCode); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	summary.ReferrerAddress = nullString(referrerAddress)
	summary.InviteCode = nullString(inviteCode)
	summary.ReferrerInviteCode = nullString(referrerInviteCode)

	var referralRewardTotal sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(points), 0)
		FROM points_ledger
		WHERE address = ? AND source_type = 'referrer_bonus'
	`, address).Scan(&referralRewardTotal); err != nil {
		return nil, err
	}
	summary.ReferralRewardTotal = nullString(referralRewardTotal)

	var downlinePoints sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(pl.points), 0)
		FROM users u
		INNER JOIN points_ledger pl ON pl.address = u.address
		WHERE u.referrer_address = ?
	`, address).Scan(&downlinePoints); err != nil {
		return nil, err
	}
	summary.DownlinePoints = nullString(downlinePoints)
	summary.NetworkSummary = r.loadNetworkSummary(address)
	summary.RecentActivity = r.loadRecentActivitySummary(address)
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM users WHERE referrer_address = ?`, address).Scan(&summary.DirectReferralCount); err != nil {
		return nil, err
	}

	referralRows, err := r.store.DB().Query(`
		SELECT u.address,
		       COALESCE(u.invite_code, ''),
		       COALESCE(SUM(pl.points), 0) AS total_points,
		       COALESCE(SUM(pl.referrer_points), 0) AS referral_reward,
		       MIN(u.created_at) AS joined_at
		FROM users u
		LEFT JOIN points_ledger pl ON pl.address = u.address
		WHERE u.referrer_address = ?
		GROUP BY u.address
		ORDER BY joined_at DESC, u.address ASC
		LIMIT 25
	`, address)
	if err != nil {
		return nil, err
	}
	defer referralRows.Close()

	for referralRows.Next() {
		var item models.DirectReferralItem
		var points sql.NullString
		var referralReward sql.NullString
		var joinedAt sql.NullTime
		if err := referralRows.Scan(&item.Address, &item.InviteCode, &points, &referralReward, &joinedAt); err != nil {
			return nil, err
		}
		item.Points = nullString(points)
		item.ReferralReward = nullString(referralReward)
		if joinedAt.Valid {
			item.JoinedAt = joinedAt.Time.Format(timeLayout)
		}
		summary.DirectReferrals = append(summary.DirectReferrals, item)
	}
	if err := referralRows.Err(); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT project_address, source_type, COALESCE(source_tx_hash, ''), points, referrer_points, created_at
		FROM points_ledger
		WHERE address = ?
		ORDER BY created_at DESC, id DESC
		LIMIT 100
	`, address)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var item models.PointLedgerItem
		var createdAt sql.NullTime
		if err := rows.Scan(
			&item.ProjectAddress,
			&item.SourceType,
			&item.SourceTxHash,
			&item.Points,
			&item.ReferrerPoints,
			&createdAt,
		); err != nil {
			return nil, err
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		summary.Ledger = append(summary.Ledger, item)
	}

	return summary, rows.Err()
}

func (r *PointRepository) loadRecentActivitySummary(address string) models.PointActivitySummary {
	summary := models.PointActivitySummary{}
	if !r.IsAvailable() {
		return summary
	}

	var windowStart, windowEnd sql.NullTime
	var tradePoints, referralPoints, tradeRewardPoints, referralRewardPoints sql.NullString
	var tradeEvents, referralEvents sql.NullInt64
	if err := r.store.DB().QueryRow(`
		SELECT
			DATE_SUB(NOW(), INTERVAL 30 DAY) AS window_start,
			NOW() AS window_end,
			COALESCE(SUM(CASE WHEN source_type IN ('buy', 'sell', 'pledge_buy', 'unpledge') THEN points ELSE 0 END), 0) AS trade_points,
			COALESCE(SUM(CASE WHEN source_type = 'referrer_bonus' THEN points ELSE 0 END), 0) AS referral_points,
			COALESCE(SUM(CASE WHEN source_type IN ('buy', 'sell', 'pledge_buy', 'unpledge') THEN referrer_points ELSE 0 END), 0) AS trade_reward_points,
			COALESCE(SUM(CASE WHEN source_type = 'referrer_bonus' THEN points ELSE 0 END), 0) AS referral_reward_points,
			COALESCE(SUM(CASE WHEN source_type IN ('buy', 'sell', 'pledge_buy', 'unpledge') THEN 1 ELSE 0 END), 0) AS trade_events,
			COALESCE(SUM(CASE WHEN source_type = 'referrer_bonus' THEN 1 ELSE 0 END), 0) AS referral_events
		FROM points_ledger
		WHERE address = ?
		  AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
	`, address).Scan(&windowStart, &windowEnd, &tradePoints, &referralPoints, &tradeRewardPoints, &referralRewardPoints, &tradeEvents, &referralEvents); err != nil {
		return summary
	}

	if windowStart.Valid {
		summary.WindowStart = windowStart.Time.Format(timeLayout)
	}
	if windowEnd.Valid {
		summary.WindowEnd = windowEnd.Time.Format(timeLayout)
	}
	summary.TradePoints = nullString(tradePoints)
	summary.ReferralPoints = nullString(referralPoints)
	summary.TradeRewardPoints = nullString(tradeRewardPoints)
	summary.ReferralRewardPoints = nullString(referralRewardPoints)
	summary.TradeEvents = int(tradeEvents.Int64)
	summary.ReferralEvents = int(referralEvents.Int64)
	return summary
}

func (r *PointRepository) loadNetworkSummary(address string) models.PointNetworkSummary {
	summary := models.PointNetworkSummary{}
	if !r.IsAvailable() {
		return summary
	}
	type node struct {
		Address string
		Depth   int
	}
	queue := []node{{Address: address, Depth: 0}}
	seen := map[string]bool{address: true}
	levels := map[int][]string{1: {}, 2: {}, 3: {}}
	for len(queue) > 0 {
		current := queue[0]
		queue = queue[1:]
		if current.Depth >= 3 {
			continue
		}
		rows, err := r.store.DB().Query(`
			SELECT address
			FROM users
			WHERE referrer_address = ?
			ORDER BY created_at ASC, address ASC
			LIMIT 50
		`, current.Address)
		if err != nil {
			continue
		}
		for rows.Next() {
			var child string
			if err := rows.Scan(&child); err != nil {
				continue
			}
			child = strings.ToLower(strings.TrimSpace(child))
			if child == "" || seen[child] {
				continue
			}
			seen[child] = true
			depth := current.Depth + 1
			if depth >= 1 && depth <= 3 {
				levels[depth] = append(levels[depth], child)
			}
			queue = append(queue, node{Address: child, Depth: depth})
		}
		rows.Close()
	}

	summary.Depth1Count = len(levels[1])
	summary.Depth2Count = len(levels[2])
	summary.Depth3Count = len(levels[3])
	summary.Depth1Points = r.sumPointsForAddresses(levels[1])
	summary.Depth2Points = r.sumPointsForAddresses(levels[2])
	summary.Depth3Points = r.sumPointsForAddresses(levels[3])
	return summary
}

func (r *PointRepository) sumPointsForAddresses(addresses []string) string {
	if len(addresses) == 0 || !r.IsAvailable() {
		return "0"
	}
	placeholders := strings.Repeat("?,", len(addresses))
	placeholders = strings.TrimSuffix(placeholders, ",")
	args := make([]any, 0, len(addresses))
	for _, address := range addresses {
		args = append(args, address)
	}
	query := `SELECT COALESCE(SUM(points), 0) FROM points_ledger WHERE address IN (` + placeholders + `)`
	var total sql.NullString
	if err := r.store.DB().QueryRow(query, args...).Scan(&total); err != nil {
		return "0"
	}
	return nullString(total)
}
