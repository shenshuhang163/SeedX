package repositories

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"seedx-launchpad/backend/models"
)

type pointMultiplierConfigVersion struct {
	Multiplier  string
	Version     int
	EffectiveAt time.Time
	CreatedBy   string
}

type pointMultiplierConfigSnapshot struct {
	Current   *pointMultiplierConfigVersion
	Scheduled *pointMultiplierConfigVersion
}

func (r *PointRepository) ListProjectPointMultipliers(query models.AdminProjectPointMultiplierQuery) (*models.AdminProjectPointMultiplierListResponse, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	limit, offset := normalizePointPage(query.Limit, query.Offset, 30, 200)
	where := []string{"1=1"}
	args := []interface{}{}
	if keyword := strings.TrimSpace(query.Keyword); keyword != "" {
		like := "%" + keyword + "%"
		where = append(where, "(p.project_address LIKE ? OR p.token_name LIKE ? OR p.token_symbol LIKE ?)")
		args = append(args, like, like, like)
	}
	if address := normalizeAddress(query.ProjectAddress); address != "" {
		where = append(where, "p.project_address = ?")
		args = append(args, address)
	}
	if state := strings.ToLower(strings.TrimSpace(query.State)); state != "" {
		where = append(where, "LOWER(p.state) = ?")
		args = append(args, state)
	}
	if tier := strings.ToLower(strings.TrimSpace(query.ScaleTier)); tier != "" {
		where = append(where, "LOWER(p.scale_tier) = ?")
		args = append(args, tier)
	}
	if query.ConfiguredOnly {
		where = append(where, `EXISTS (
			SELECT 1 FROM platform_configs configured
			WHERE configured.config_key = CONCAT(?, LOWER(p.project_address))
		)`)
		args = append(args, models.ProjectPointMultiplierConfigPrefix)
	}
	whereSQL := strings.Join(where, " AND ")

	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM projects p WHERE `+whereSQL, args...).Scan(&total); err != nil {
		return nil, err
	}
	rowsArgs := append(append([]interface{}{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT p.project_address, p.token_name, p.token_symbol, p.state, p.scale_tier, p.created_at
		FROM projects p
		WHERE `+whereSQL+`
		ORDER BY p.created_at DESC, p.project_address ASC
		LIMIT ? OFFSET ?
	`, rowsArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]models.AdminProjectPointMultiplierItem, 0, limit)
	configKeys := make([]string, 0, limit*2)
	for rows.Next() {
		var item models.AdminProjectPointMultiplierItem
		var createdAt time.Time
		if err := rows.Scan(&item.ProjectAddress, &item.TokenName, &item.TokenSymbol, &item.State, &item.ScaleTier, &createdAt); err != nil {
			return nil, err
		}
		item.ProjectAddress = normalizeAddress(item.ProjectAddress)
		item.ScaleTier = strings.ToLower(strings.TrimSpace(item.ScaleTier))
		item.DefaultMultiplier = "1"
		item.CanModify = true
		item.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		items = append(items, item)
		configKeys = append(configKeys,
			models.ProjectPointMultiplierConfigPrefix+item.ProjectAddress,
			models.PointMultiplierConfigPrefix+item.ScaleTier,
		)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	snapshots, err := r.loadPointMultiplierConfigSnapshots(configKeys, time.Now().UTC())
	if err != nil {
		return nil, err
	}
	for index := range items {
		item := &items[index]
		projectSnapshot := snapshots[models.ProjectPointMultiplierConfigPrefix+item.ProjectAddress]
		tierSnapshot := snapshots[models.PointMultiplierConfigPrefix+item.ScaleTier]
		item.ScaleTierMultiplier = "1"
		if tierSnapshot.Current != nil {
			item.ScaleTierMultiplier = tierSnapshot.Current.Multiplier
		}
		item.EffectiveMultiplier = item.ScaleTierMultiplier
		item.EffectiveSource = "scale_tier"
		if tierSnapshot.Current == nil {
			item.EffectiveSource = "default"
		}
		if projectSnapshot.Current != nil {
			current := projectSnapshot.Current
			item.ProjectMultiplier = current.Multiplier
			item.EffectiveMultiplier = current.Multiplier
			item.EffectiveSource = "project"
			item.HasProjectOverride = true
			item.CurrentVersion = current.Version
			item.EffectiveAt = current.EffectiveAt.UTC().Format(time.RFC3339)
			item.UpdatedBy = current.CreatedBy
		} else if tierSnapshot.Current != nil {
			current := tierSnapshot.Current
			item.CurrentVersion = current.Version
			item.EffectiveAt = current.EffectiveAt.UTC().Format(time.RFC3339)
			item.UpdatedBy = current.CreatedBy
		}
		if projectSnapshot.Scheduled != nil {
			scheduled := projectSnapshot.Scheduled
			item.ScheduledMultiplier = scheduled.Multiplier
			item.ScheduledVersion = scheduled.Version
			item.ScheduledEffectiveAt = scheduled.EffectiveAt.UTC().Format(time.RFC3339)
		}
	}
	return &models.AdminProjectPointMultiplierListResponse{
		Items:             items,
		Total:             total,
		Limit:             limit,
		Offset:            offset,
		PaginationMeta:    models.NewPaginationMeta(total, limit, offset),
		DefaultMultiplier: "1",
	}, nil
}

func (r *PointRepository) GetProjectPointMultiplier(projectAddress string) (*models.AdminProjectPointMultiplierItem, error) {
	page, err := r.ListProjectPointMultipliers(models.AdminProjectPointMultiplierQuery{
		ProjectAddress: projectAddress, Limit: 1,
	})
	if err != nil {
		return nil, err
	}
	if len(page.Items) == 0 {
		return nil, sql.ErrNoRows
	}
	return &page.Items[0], nil
}

func (r *PointRepository) loadPointMultiplierConfigSnapshots(configKeys []string, now time.Time) (map[string]pointMultiplierConfigSnapshot, error) {
	result := make(map[string]pointMultiplierConfigSnapshot)
	if len(configKeys) == 0 {
		return result, nil
	}
	unique := make([]string, 0, len(configKeys))
	seen := make(map[string]struct{}, len(configKeys))
	for _, key := range configKeys {
		key = strings.ToLower(strings.TrimSpace(key))
		if key == "" {
			continue
		}
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		unique = append(unique, key)
	}
	if len(unique) == 0 {
		return result, nil
	}
	placeholders := strings.TrimRight(strings.Repeat("?,", len(unique)), ",")
	args := make([]interface{}, 0, len(unique))
	for _, key := range unique {
		args = append(args, key)
	}
	rows, err := r.store.DB().Query(`
		SELECT config_key, CAST(config_value_json AS CHAR), version, effective_at, created_by
		FROM platform_configs
		WHERE config_key IN (`+placeholders+`)
		ORDER BY config_key ASC, effective_at ASC, version ASC
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var key, valueJSON, createdBy string
		var version int
		var effectiveAt time.Time
		if err := rows.Scan(&key, &valueJSON, &version, &effectiveAt, &createdBy); err != nil {
			return nil, err
		}
		var value struct {
			Multiplier string `json:"multiplier"`
		}
		if err := json.Unmarshal([]byte(valueJSON), &value); err != nil || decimalSign(value.Multiplier) <= 0 {
			return nil, errors.New("invalid point multiplier configuration for " + key)
		}
		candidate := &pointMultiplierConfigVersion{
			Multiplier: normalizeDecimal(value.Multiplier), Version: version,
			EffectiveAt: effectiveAt, CreatedBy: createdBy,
		}
		key = strings.ToLower(strings.TrimSpace(key))
		snapshot := result[key]
		if !effectiveAt.After(now) {
			if snapshot.Current == nil || effectiveAt.After(snapshot.Current.EffectiveAt) ||
				(effectiveAt.Equal(snapshot.Current.EffectiveAt) && version > snapshot.Current.Version) {
				snapshot.Current = candidate
			}
		} else if snapshot.Scheduled == nil || effectiveAt.Before(snapshot.Scheduled.EffectiveAt) ||
			(effectiveAt.Equal(snapshot.Scheduled.EffectiveAt) && version > snapshot.Scheduled.Version) {
			snapshot.Scheduled = candidate
		}
		result[key] = snapshot
	}
	return result, rows.Err()
}
