package repositories

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"seedx-launchpad/backend/models"
)

type MessageRepository struct {
	store *Store
}

func (r *MessageRepository) GetProjectIssuer(projectAddress string) (string, string, error) {
	if !r.IsAvailable() {
		return "", "", errors.New("mysql store unavailable")
	}
	var issuer, symbol string
	err := r.store.DB().QueryRow(`
		SELECT issuer_address, token_symbol
		FROM projects
		WHERE project_address = ?
	`, strings.ToLower(strings.TrimSpace(projectAddress))).Scan(&issuer, &symbol)
	return strings.ToLower(issuer), symbol, err
}

func (r *MessageRepository) PublishProjectAnnouncement(projectAddress string, tokenSymbol string, issuerAddress string, req models.PublishProjectAnnouncementRequest) (*models.PublishProjectAnnouncementResponse, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	now := time.Now()
	result, err := r.store.DB().Exec(`
		INSERT INTO messages (message_type, project_address, token_symbol, title, body, tx_hash, published_by, published_at)
		VALUES ('project_announcement', ?, ?, ?, ?, NULL, ?, ?)
	`, strings.ToLower(projectAddress), strings.ToUpper(tokenSymbol), req.Title, req.Body, strings.ToLower(issuerAddress), now)
	if err != nil {
		return nil, err
	}
	id, _ := result.LastInsertId()
	return &models.PublishProjectAnnouncementResponse{
		Published: true,
		Message: models.MessageItem{
			ID:             uint64(id),
			MessageType:    "project_announcement",
			ProjectAddress: strings.ToLower(projectAddress),
			TokenSymbol:    strings.ToUpper(tokenSymbol),
			Title:          req.Title,
			Body:           req.Body,
			PublishedBy:    strings.ToLower(issuerAddress),
			PublishedAt:    now.Format(time.RFC3339),
		},
	}, nil
}

func NewMessageRepository(store *Store) *MessageRepository {
	return &MessageRepository{store: store}
}

func (r *MessageRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *MessageRepository) ListMessages(projectAddress string, messageType string, limit int, offset int) (*models.PagedResponse[models.MessageItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	if limit <= 0 || limit > 100 {
		limit = 20
	}
	if offset < 0 {
		offset = 0
	}

	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	messageType = strings.ToLower(strings.TrimSpace(messageType))
	where := []string{"1=1"}
	args := []any{}
	if projectAddress != "" {
		where = append(where, "project_address = ?")
		args = append(args, projectAddress)
	}
	if messageType != "" {
		where = append(where, "message_type = ?")
		args = append(args, messageType)
	}
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM messages
		WHERE `+strings.Join(where, " AND ")+`
	`, args...).Scan(&total); err != nil {
		return nil, err
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT id, message_type, COALESCE(project_address, ''), COALESCE(token_symbol, ''), title, body,
		       COALESCE(tx_hash, ''), published_by, published_at
		FROM messages
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY published_at DESC, id DESC
		LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []models.MessageItem
	for rows.Next() {
		var item models.MessageItem
		var publishedAt sql.NullTime
		if err := rows.Scan(
			&item.ID,
			&item.MessageType,
			&item.ProjectAddress,
			&item.TokenSymbol,
			&item.Title,
			&item.Body,
			&item.TxHash,
			&item.PublishedBy,
			&publishedAt,
		); err != nil {
			return nil, err
		}
		if publishedAt.Valid {
			item.PublishedAt = publishedAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}
