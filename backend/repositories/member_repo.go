package repositories

import (
	"database/sql"
	"errors"
	"strings"

	"seedx-launchpad/backend/models"
)

type MemberRepository struct {
	store *Store
}

func NewMemberRepository(store *Store) *MemberRepository {
	return &MemberRepository{store: store}
}

func (r *MemberRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *MemberRepository) EnsureMember(address string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	address = normalizeAddress(address)
	if address == "" {
		return errors.New("address is required")
	}
	if _, err := NewInvitationRepository(r.store).EnsureUserInviteCode(address); err != nil {
		return err
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO member_profiles (address, risk_flags, last_active_at)
		VALUES (?, CAST('[]' AS JSON), CURRENT_TIMESTAMP(3))
		ON DUPLICATE KEY UPDATE last_active_at = CURRENT_TIMESTAMP(3)
	`, address)
	if err != nil {
		return err
	}
	_, err = r.store.DB().Exec(`
		INSERT INTO member_preferences (address, notification_channels, display_settings)
		VALUES (?, CAST('{"support":true,"system":true,"project":true}' AS JSON), CAST('{}' AS JSON))
		ON DUPLICATE KEY UPDATE address = VALUES(address)
	`, address)
	return err
}

func (r *MemberRepository) GetProfile(address string) (models.MemberProfile, models.MemberPreferences, error) {
	if !r.IsAvailable() {
		return models.MemberProfile{}, models.MemberPreferences{}, errors.New("mysql store unavailable")
	}
	address = normalizeAddress(address)
	if err := r.EnsureMember(address); err != nil {
		return models.MemberProfile{}, models.MemberPreferences{}, err
	}

	var profile models.MemberProfile
	var prefs models.MemberPreferences
	var displayName, avatarURL, lastActive sql.NullString
	var createdAt, updatedAt, prefsUpdated sql.NullTime
	err := r.store.DB().QueryRow(`
		SELECT mp.address, COALESCE(u.invite_code, ''), COALESCE(mp.display_name, ''), COALESCE(mp.avatar_url, ''), mp.member_level, mp.status,
		       CAST(mp.risk_flags AS CHAR), COALESCE(DATE_FORMAT(mp.last_active_at, '%Y-%m-%dT%H:%i:%s+00:00'), ''),
		       mp.created_at, mp.updated_at
		FROM member_profiles mp
		LEFT JOIN users u ON u.address = mp.address
		WHERE mp.address = ?
	`, address).Scan(
		&profile.Address,
		&profile.InviteCode,
		&displayName,
		&avatarURL,
		&profile.MemberLevel,
		&profile.Status,
		&profile.RiskFlagsJSON,
		&lastActive,
		&createdAt,
		&updatedAt,
	)
	if err != nil {
		return profile, prefs, err
	}
	profile.DisplayName = displayName.String
	profile.AvatarURL = avatarURL.String
	profile.LastActiveAt = lastActive.String
	if createdAt.Valid {
		profile.CreatedAt = createdAt.Time.Format(timeLayout)
	}
	if updatedAt.Valid {
		profile.UpdatedAt = updatedAt.Time.Format(timeLayout)
	}

	err = r.store.DB().QueryRow(`
		SELECT address, language, CAST(notification_channels AS CHAR), CAST(display_settings AS CHAR), updated_at
		FROM member_preferences
		WHERE address = ?
	`, address).Scan(&prefs.Address, &prefs.Language, &prefs.NotificationChannelsJSON, &prefs.DisplaySettingsJSON, &prefsUpdated)
	if err != nil {
		return profile, prefs, err
	}
	if prefsUpdated.Valid {
		prefs.UpdatedAt = prefsUpdated.Time.Format(timeLayout)
	}
	return profile, prefs, nil
}

func (r *MemberRepository) UpdateProfile(address string, req models.UpdateMemberProfileRequest) (models.MemberProfile, models.MemberPreferences, error) {
	if !r.IsAvailable() {
		return models.MemberProfile{}, models.MemberPreferences{}, errors.New("mysql store unavailable")
	}
	address = normalizeAddress(address)
	if err := r.EnsureMember(address); err != nil {
		return models.MemberProfile{}, models.MemberPreferences{}, err
	}
	if strings.TrimSpace(req.DisplayName) != "" || strings.TrimSpace(req.AvatarURL) != "" {
		_, err := r.store.DB().Exec(`
			UPDATE member_profiles
			SET display_name = COALESCE(NULLIF(?, ''), display_name),
			    avatar_url = COALESCE(NULLIF(?, ''), avatar_url),
			    updated_at = CURRENT_TIMESTAMP(3)
			WHERE address = ?
		`, strings.TrimSpace(req.DisplayName), strings.TrimSpace(req.AvatarURL), address)
		if err != nil {
			return models.MemberProfile{}, models.MemberPreferences{}, err
		}
	}
	language := strings.TrimSpace(req.Language)
	notificationJSON := strings.TrimSpace(req.NotificationChannelsJSON)
	displayJSON := strings.TrimSpace(req.DisplaySettingsJSON)
	if language != "" || notificationJSON != "" || displayJSON != "" {
		if notificationJSON == "" {
			notificationJSON = `{"support":true,"system":true,"project":true}`
		}
		if displayJSON == "" {
			displayJSON = `{}`
		}
		if language == "" {
			language = "zh-CN"
		}
		_, err := r.store.DB().Exec(`
			INSERT INTO member_preferences (address, language, notification_channels, display_settings)
			VALUES (?, ?, CAST(? AS JSON), CAST(? AS JSON))
			ON DUPLICATE KEY UPDATE
				language = VALUES(language),
				notification_channels = VALUES(notification_channels),
				display_settings = VALUES(display_settings),
				updated_at = CURRENT_TIMESTAMP(3)
		`, address, language, notificationJSON, displayJSON)
		if err != nil {
			return models.MemberProfile{}, models.MemberPreferences{}, err
		}
	}
	_ = r.InsertActivity(address, "member_profile_updated", "member", address, `{"source":"api"}`)
	return r.GetProfile(address)
}

func (r *MemberRepository) InsertActivity(address, activityType, targetType, targetID, metadataJSON string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	metadataJSON = strings.TrimSpace(metadataJSON)
	if metadataJSON == "" {
		metadataJSON = "{}"
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO member_activity_logs (address, activity_type, target_type, target_id, metadata_json)
		VALUES (?, ?, ?, ?, CAST(? AS JSON))
	`, normalizeAddress(address), activityType, nullableString(targetType), nullableString(targetID), metadataJSON)
	return err
}

func (r *MemberRepository) ListActivity(address string, limit int, offset int) (*models.PagedResponse[models.MemberActivityLog], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	if offset < 0 {
		offset = 0
	}
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM member_activity_logs
		WHERE address = ?
	`, normalizeAddress(address)).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT id, address, activity_type, COALESCE(target_type, ''), COALESCE(target_id, ''),
		       CAST(metadata_json AS CHAR), created_at
		FROM member_activity_logs
		WHERE address = ?
		ORDER BY id DESC
		LIMIT ? OFFSET ?
	`, normalizeAddress(address), limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.MemberActivityLog{}
	for rows.Next() {
		var item models.MemberActivityLog
		var createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.Address, &item.ActivityType, &item.TargetType, &item.TargetID, &item.MetadataJSON, &createdAt); err != nil {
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

func (r *MemberRepository) Summary(address string) (models.MemberSummary, error) {
	if !r.IsAvailable() {
		return models.MemberSummary{}, errors.New("mysql store unavailable")
	}
	profile, prefs, err := r.GetProfile(address)
	if err != nil {
		return models.MemberSummary{}, err
	}
	out := models.MemberSummary{Profile: profile, Preferences: prefs}
	_ = r.store.DB().QueryRow(`SELECT COALESCE(SUM(points), 0) FROM points_ledger WHERE address = ?`, profile.Address).Scan(&out.PointBalance)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM user_badges WHERE user_address = ?`, profile.Address).Scan(&out.BadgeCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(DISTINCT project_address) FROM user_positions WHERE user_address = ?`, profile.Address).Scan(&out.ProjectCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM user_transactions WHERE user_address = ?`, profile.Address).Scan(&out.TransactionCount)
	_ = r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM support_conversations c
		LEFT JOIN support_conversation_reads r ON r.conversation_id = c.id AND r.reader_type = 'user' AND r.reader_address = c.user_address
		LEFT JOIN support_messages m ON m.conversation_id = c.id
		WHERE c.user_address = ? AND m.sender_type <> 'user' AND m.id > COALESCE(r.last_read_message_id, 0)
	`, profile.Address).Scan(&out.UnreadSupport)
	if recent, _ := r.ListActivity(profile.Address, 10, 0); recent != nil {
		out.RecentActivity = recent.Items
	}
	return out, nil
}

func (r *MemberRepository) ListMembers(keyword, status string, limit, offset int) (*models.PagedResponse[models.AdminMemberListItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	if offset < 0 {
		offset = 0
	}
	where := []string{"1=1"}
	args := []any{}
	if strings.TrimSpace(status) != "" {
		where = append(where, "mp.status = ?")
		args = append(args, strings.TrimSpace(status))
	}
	if strings.TrimSpace(keyword) != "" {
		where = append(where, "(mp.address LIKE ? OR mp.display_name LIKE ?)")
		like := "%" + strings.TrimSpace(keyword) + "%"
		args = append(args, like, like)
	}
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM member_profiles mp
		LEFT JOIN users u ON u.address = mp.address
		WHERE `+strings.Join(where, " AND ")+`
	`, args...).Scan(&total); err != nil {
		return nil, err
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT mp.address, COALESCE(u.invite_code, ''), COALESCE(mp.display_name, ''), COALESCE(mp.avatar_url, ''), mp.member_level, mp.status,
		       CAST(mp.risk_flags AS CHAR), COALESCE(DATE_FORMAT(mp.last_active_at, '%Y-%m-%dT%H:%i:%s+00:00'), ''),
		       mp.created_at, mp.updated_at,
		       COALESCE((SELECT SUM(points) FROM points_ledger WHERE address = mp.address), 0),
		       COALESCE((SELECT COUNT(1) FROM support_conversations WHERE user_address = mp.address AND status IN ('open','pending')), 0),
		       COALESCE((SELECT DATE_FORMAT(MAX(last_message_at), '%Y-%m-%dT%H:%i:%s+00:00') FROM support_conversations WHERE user_address = mp.address), '')
		FROM member_profiles mp
		LEFT JOIN users u ON u.address = mp.address
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY mp.updated_at DESC
		LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.AdminMemberListItem{}
	for rows.Next() {
		var item models.AdminMemberListItem
		var createdAt, updatedAt sql.NullTime
		if err := rows.Scan(
			&item.Profile.Address,
			&item.Profile.InviteCode,
			&item.Profile.DisplayName,
			&item.Profile.AvatarURL,
			&item.Profile.MemberLevel,
			&item.Profile.Status,
			&item.Profile.RiskFlagsJSON,
			&item.Profile.LastActiveAt,
			&createdAt,
			&updatedAt,
			&item.PointBalance,
			&item.SupportOpenCount,
			&item.LastSupportAt,
		); err != nil {
			return nil, err
		}
		if createdAt.Valid {
			item.Profile.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		if updatedAt.Valid {
			item.Profile.UpdatedAt = updatedAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

func (r *MemberRepository) ListNotifications(address string, limit int, offset int) (*models.PagedResponse[models.NotificationItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	if offset < 0 {
		offset = 0
	}
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM notification_outbox
		WHERE recipient_address IS NULL OR recipient_address = ?
	`, normalizeAddress(address)).Scan(&total); err != nil {
		return nil, err
	}
	rows, err := r.store.DB().Query(`
		SELECT id, COALESCE(recipient_address, ''), notification_type, title, body,
		       CAST(payload_json AS CHAR), status, delivered_at, created_at
		FROM notification_outbox
		WHERE recipient_address IS NULL OR recipient_address = ?
		ORDER BY id DESC
		LIMIT ? OFFSET ?
	`, normalizeAddress(address), limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.NotificationItem{}
	for rows.Next() {
		var item models.NotificationItem
		var deliveredAt, createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.RecipientAddress, &item.NotificationType, &item.Title, &item.Body, &item.PayloadJSON, &item.Status, &deliveredAt, &createdAt); err != nil {
			return nil, err
		}
		if deliveredAt.Valid {
			item.DeliveredAt = deliveredAt.Time.Format(timeLayout)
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

func (r *MemberRepository) MarkNotificationsRead(address string, ids []uint64) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	if len(ids) == 0 {
		_, err := r.store.DB().Exec(`
			UPDATE notification_outbox
			SET status = 'delivered', delivered_at = COALESCE(delivered_at, CURRENT_TIMESTAMP(3))
			WHERE status = 'pending' AND (recipient_address IS NULL OR recipient_address = ?)
		`, normalizeAddress(address))
		return err
	}
	for _, id := range ids {
		_, err := r.store.DB().Exec(`
			UPDATE notification_outbox
			SET status = 'delivered', delivered_at = COALESCE(delivered_at, CURRENT_TIMESTAMP(3))
			WHERE id = ? AND (recipient_address IS NULL OR recipient_address = ?)
		`, id, normalizeAddress(address))
		if err != nil {
			return err
		}
	}
	return nil
}
