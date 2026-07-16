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

type SupportRepository struct {
	store *Store
}

func NewSupportRepository(store *Store) *SupportRepository {
	return &SupportRepository{store: store}
}

func (r *SupportRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *SupportRepository) CreateConversation(userAddress string, req models.CreateSupportConversationRequest) (*models.SupportConversationDetail, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	userAddress = normalizeAddress(userAddress)
	now := time.Now().UTC()
	conversationNo := fmt.Sprintf("SEEDX-%s-%06d", now.Format("20060102"), now.UnixNano()%1000000)
	category := cleanDefault(req.Category, "general")
	priority := cleanDefault(req.Priority, "normal")
	attachments := cleanDefault(req.AttachmentsJSON, "[]")
	tx, err := r.store.DB().Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	result, err := tx.Exec(`
		INSERT INTO support_conversations (conversation_no, user_address, category, priority, status, subject, last_message_at)
		VALUES (?, ?, ?, ?, 'open', ?, ?)
	`, conversationNo, userAddress, category, priority, strings.TrimSpace(req.Subject), now)
	if err != nil {
		return nil, err
	}
	conversationID, _ := result.LastInsertId()
	if _, err := tx.Exec(`
		INSERT INTO support_messages (conversation_id, sender_type, sender_address, body, attachments_json, created_at)
		VALUES (?, 'user', ?, ?, CAST(? AS JSON), ?)
	`, conversationID, userAddress, strings.TrimSpace(req.Body), attachments, now); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`
		INSERT INTO support_audit_logs (conversation_id, actor_address, action_type, after_json)
		VALUES (?, ?, 'create_conversation', JSON_OBJECT('status','open','category',?,'priority',?))
	`, conversationID, userAddress, category, priority); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return r.GetConversation(uint64(conversationID), userAddress, false)
}

func (r *SupportRepository) ListConversations(query models.SupportConversationQuery) (*models.PagedResponse[models.SupportConversation], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if query.Limit <= 0 || query.Limit > 100 {
		query.Limit = 30
	}
	if query.Offset < 0 {
		query.Offset = 0
	}
	where := []string{"1=1"}
	args := []any{}
	if query.UserAddress != "" {
		where = append(where, "c.user_address = ?")
		args = append(args, normalizeAddress(query.UserAddress))
	}
	if query.Status != "" {
		where = append(where, "c.status = ?")
		args = append(args, query.Status)
	}
	if query.Category != "" {
		where = append(where, "c.category = ?")
		args = append(args, query.Category)
	}
	if query.Priority != "" {
		where = append(where, "c.priority = ?")
		args = append(args, query.Priority)
	}
	if query.AssignedAdmin != "" {
		where = append(where, "c.assigned_admin = ?")
		args = append(args, normalizeAddress(query.AssignedAdmin))
	}
	if query.Keyword != "" {
		where = append(where, "(c.conversation_no LIKE ? OR c.subject LIKE ? OR c.user_address LIKE ?)")
		like := "%" + query.Keyword + "%"
		args = append(args, like, like, like)
	}
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM support_conversations c
		WHERE `+strings.Join(where, " AND ")+`
	`, args...).Scan(&total); err != nil {
		return nil, err
	}
	pageArgs := append(append([]any{}, args...), query.Limit, query.Offset)
	rows, err := r.store.DB().Query(`
		SELECT c.id, c.conversation_no, c.user_address, c.category, c.priority, c.status, c.subject,
		       COALESCE(c.assigned_admin, ''), c.last_message_at, c.closed_at, c.created_at, c.updated_at,
		       COALESCE((
		           SELECT COUNT(1)
		           FROM support_messages m
		           LEFT JOIN support_conversation_reads rr
		             ON rr.conversation_id = c.id AND rr.reader_type = 'admin' AND rr.reader_address = COALESCE(c.assigned_admin, '')
		           WHERE m.conversation_id = c.id AND m.sender_type = 'user' AND m.id > COALESCE(rr.last_read_message_id, 0)
		       ), 0)
		FROM support_conversations c
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY COALESCE(c.last_message_at, c.updated_at) DESC, c.id DESC
		LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.SupportConversation{}
	for rows.Next() {
		item, err := scanSupportConversation(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, query.Limit, query.Offset), nil
}

func (r *SupportRepository) GetConversation(id uint64, requester string, admin bool) (*models.SupportConversationDetail, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	rows, err := r.store.DB().Query(`
		SELECT c.id, c.conversation_no, c.user_address, c.category, c.priority, c.status, c.subject,
		       COALESCE(c.assigned_admin, ''), c.last_message_at, c.closed_at, c.created_at, c.updated_at, 0
		FROM support_conversations c
		WHERE c.id = ?
	`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return nil, sql.ErrNoRows
	}
	conversation, err := scanSupportConversation(rows)
	if err != nil {
		return nil, err
	}
	if !admin && !strings.EqualFold(conversation.UserAddress, requester) {
		return nil, errors.New("conversation access denied")
	}
	messages, err := r.ListMessages(id, 200)
	if err != nil {
		return nil, err
	}
	return &models.SupportConversationDetail{Conversation: conversation, Messages: messages}, nil
}

func (r *SupportRepository) ListMessages(conversationID uint64, limit int) ([]models.SupportMessage, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	rows, err := r.store.DB().Query(`
		SELECT id, conversation_id, sender_type, COALESCE(sender_address, ''), body, CAST(attachments_json AS CHAR), created_at
		FROM support_messages
		WHERE conversation_id = ?
		ORDER BY id ASC
		LIMIT ?
	`, conversationID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.SupportMessage{}
	for rows.Next() {
		var item models.SupportMessage
		var createdAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.ConversationID, &item.SenderType, &item.SenderAddress, &item.Body, &item.AttachmentsJSON, &createdAt); err != nil {
			return nil, err
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *SupportRepository) AddMessage(conversationID uint64, senderType, senderAddress string, req models.SendSupportMessageRequest) (*models.SupportMessage, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	senderAddress = normalizeAddress(senderAddress)
	attachments := cleanDefault(req.AttachmentsJSON, "[]")
	now := time.Now().UTC()
	result, err := r.store.DB().Exec(`
		INSERT INTO support_messages (conversation_id, sender_type, sender_address, body, attachments_json, created_at)
		VALUES (?, ?, ?, ?, CAST(? AS JSON), ?)
	`, conversationID, senderType, nullableString(senderAddress), strings.TrimSpace(req.Body), attachments, now)
	if err != nil {
		return nil, err
	}
	id, _ := result.LastInsertId()
	status := "pending"
	if senderType == "user" {
		status = "open"
	}
	_, _ = r.store.DB().Exec(`
		UPDATE support_conversations
		SET status = CASE WHEN status = 'closed' THEN status ELSE ? END,
		    last_message_at = ?,
		    updated_at = CURRENT_TIMESTAMP(3)
		WHERE id = ?
	`, status, now, conversationID)
	_ = r.audit(conversationID, senderAddress, "send_"+senderType+"_message", "{}", fmt.Sprintf(`{"messageId":%d}`, id))
	return &models.SupportMessage{
		ID:              uint64(id),
		ConversationID:  conversationID,
		SenderType:      senderType,
		SenderAddress:   senderAddress,
		Body:            strings.TrimSpace(req.Body),
		AttachmentsJSON: attachments,
		CreatedAt:       timeutil.FormatBeijing(now, timeLayout),
	}, nil
}

func (r *SupportRepository) MarkRead(conversationID uint64, readerType, readerAddress string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	readerAddress = normalizeAddress(readerAddress)
	var maxID uint64
	_ = r.store.DB().QueryRow(`SELECT COALESCE(MAX(id), 0) FROM support_messages WHERE conversation_id = ?`, conversationID).Scan(&maxID)
	_, err := r.store.DB().Exec(`
		INSERT INTO support_conversation_reads (conversation_id, reader_type, reader_address, last_read_message_id, read_at)
		VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(3))
		ON DUPLICATE KEY UPDATE last_read_message_id = VALUES(last_read_message_id), read_at = CURRENT_TIMESTAMP(3)
	`, conversationID, readerType, readerAddress, maxID)
	return err
}

func (r *SupportRepository) Assign(conversationID uint64, actor, assignedAdmin string) error {
	before, _ := r.conversationAuditJSON(conversationID)
	_, err := r.store.DB().Exec(`
		UPDATE support_conversations
		SET assigned_admin = ?, status = CASE WHEN status = 'open' THEN 'pending' ELSE status END, updated_at = CURRENT_TIMESTAMP(3)
		WHERE id = ?
	`, normalizeAddress(assignedAdmin), conversationID)
	if err != nil {
		return err
	}
	after, _ := r.conversationAuditJSON(conversationID)
	return r.audit(conversationID, actor, "assign_conversation", before, after)
}

func (r *SupportRepository) UpdateStatus(conversationID uint64, actor, status, reason string) error {
	before, _ := r.conversationAuditJSON(conversationID)
	closedExpr := "NULL"
	if status == "closed" || status == "resolved" {
		closedExpr = "CURRENT_TIMESTAMP(3)"
	}
	_, err := r.store.DB().Exec(`
		UPDATE support_conversations
		SET status = ?, closed_at = `+closedExpr+`, updated_at = CURRENT_TIMESTAMP(3)
		WHERE id = ?
	`, status, conversationID)
	if err != nil {
		return err
	}
	after, _ := r.conversationAuditJSON(conversationID)
	if reason != "" {
		after = strings.TrimSuffix(after, "}") + fmt.Sprintf(`,"reason":%q}`, reason)
	}
	return r.audit(conversationID, actor, "update_status", before, after)
}

func (r *SupportRepository) Metrics() (models.SupportMetrics, error) {
	if !r.IsAvailable() {
		return models.SupportMetrics{}, errors.New("mysql store unavailable")
	}
	var out models.SupportMetrics
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM support_conversations WHERE status = 'open'`).Scan(&out.OpenCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM support_conversations WHERE status = 'pending'`).Scan(&out.PendingCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM support_conversations WHERE status = 'resolved'`).Scan(&out.ResolvedCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM support_conversations WHERE status = 'closed'`).Scan(&out.ClosedCount)
	_ = r.store.DB().QueryRow(`SELECT COUNT(1) FROM support_conversations WHERE assigned_admin IS NULL AND status IN ('open','pending')`).Scan(&out.UnassignedCount)
	_ = r.store.DB().QueryRow(`
		SELECT COALESCE(AVG(TIMESTAMPDIFF(MINUTE, c.created_at, first_admin.created_at)), 0)
		FROM support_conversations c
		JOIN (
			SELECT conversation_id, MIN(created_at) AS created_at
			FROM support_messages
			WHERE sender_type = 'admin'
			GROUP BY conversation_id
		) first_admin ON first_admin.conversation_id = c.id
	`).Scan(&out.AvgFirstReplyMinutes)
	return out, nil
}

func (r *SupportRepository) UpsertCannedReply(req models.UpsertSupportCannedReplyRequest, actor string) (*models.SupportCannedReply, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}
	if req.ID == 0 {
		result, err := r.store.DB().Exec(`
			INSERT INTO support_canned_replies (title, body, category, is_active, created_by)
			VALUES (?, ?, ?, ?, ?)
		`, strings.TrimSpace(req.Title), strings.TrimSpace(req.Body), cleanDefault(req.Category, "general"), active, normalizeAddress(actor))
		if err != nil {
			return nil, err
		}
		id, _ := result.LastInsertId()
		return r.GetCannedReply(uint64(id))
	}
	_, err := r.store.DB().Exec(`
		UPDATE support_canned_replies
		SET title = ?, body = ?, category = ?, is_active = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP(3)
		WHERE id = ?
	`, strings.TrimSpace(req.Title), strings.TrimSpace(req.Body), cleanDefault(req.Category, "general"), active, normalizeAddress(actor), req.ID)
	if err != nil {
		return nil, err
	}
	return r.GetCannedReply(req.ID)
}

func (r *SupportRepository) ListCannedReplies(category string, includeInactive bool, limit int, offset int) (*models.PagedResponse[models.SupportCannedReply], error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	if offset < 0 {
		offset = 0
	}
	where := []string{"1=1"}
	args := []any{}
	if category != "" {
		where = append(where, "category = ?")
		args = append(args, category)
	}
	if !includeInactive {
		where = append(where, "is_active = 1")
	}
	var total uint64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM support_canned_replies
		WHERE `+strings.Join(where, " AND ")+`
	`, args...).Scan(&total); err != nil {
		return nil, err
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT id, title, body, category, is_active, created_by, COALESCE(updated_by, ''), created_at, updated_at
		FROM support_canned_replies
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY category ASC, title ASC
		LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items, err := scanCannedReplies(rows)
	if err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

func (r *SupportRepository) GetCannedReply(id uint64) (*models.SupportCannedReply, error) {
	rows, err := r.store.DB().Query(`
		SELECT id, title, body, category, is_active, created_by, COALESCE(updated_by, ''), created_at, updated_at
		FROM support_canned_replies
		WHERE id = ?
	`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items, err := scanCannedReplies(rows)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, sql.ErrNoRows
	}
	return &items[0], nil
}

func (r *SupportRepository) DeleteCannedReply(id uint64, actor string) error {
	_, err := r.store.DB().Exec(`
		UPDATE support_canned_replies
		SET is_active = 0, updated_by = ?, updated_at = CURRENT_TIMESTAMP(3)
		WHERE id = ?
	`, normalizeAddress(actor), id)
	return err
}

func (r *SupportRepository) audit(conversationID uint64, actor, action, beforeJSON, afterJSON string) error {
	if beforeJSON == "" {
		beforeJSON = "{}"
	}
	if afterJSON == "" {
		afterJSON = "{}"
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO support_audit_logs (conversation_id, actor_address, action_type, before_json, after_json)
		VALUES (?, ?, ?, CAST(? AS JSON), CAST(? AS JSON))
	`, conversationID, normalizeAddress(actor), action, beforeJSON, afterJSON)
	return err
}

func (r *SupportRepository) conversationAuditJSON(id uint64) (string, error) {
	var status, assigned string
	err := r.store.DB().QueryRow(`SELECT status, COALESCE(assigned_admin, '') FROM support_conversations WHERE id = ?`, id).Scan(&status, &assigned)
	if err != nil {
		return "{}", err
	}
	return fmt.Sprintf(`{"status":%q,"assignedAdmin":%q}`, status, assigned), nil
}

func scanSupportConversation(rows *sql.Rows) (models.SupportConversation, error) {
	var item models.SupportConversation
	var lastMessageAt, closedAt, createdAt, updatedAt sql.NullTime
	err := rows.Scan(
		&item.ID,
		&item.ConversationNo,
		&item.UserAddress,
		&item.Category,
		&item.Priority,
		&item.Status,
		&item.Subject,
		&item.AssignedAdmin,
		&lastMessageAt,
		&closedAt,
		&createdAt,
		&updatedAt,
		&item.UnreadCount,
	)
	if err != nil {
		return item, err
	}
	if lastMessageAt.Valid {
		item.LastMessageAt = lastMessageAt.Time.Format(timeLayout)
	}
	if closedAt.Valid {
		item.ClosedAt = closedAt.Time.Format(timeLayout)
	}
	if createdAt.Valid {
		item.CreatedAt = createdAt.Time.Format(timeLayout)
	}
	if updatedAt.Valid {
		item.UpdatedAt = updatedAt.Time.Format(timeLayout)
	}
	return item, nil
}

func scanCannedReplies(rows *sql.Rows) ([]models.SupportCannedReply, error) {
	items := []models.SupportCannedReply{}
	for rows.Next() {
		var item models.SupportCannedReply
		var createdAt, updatedAt sql.NullTime
		if err := rows.Scan(&item.ID, &item.Title, &item.Body, &item.Category, &item.IsActive, &item.CreatedBy, &item.UpdatedBy, &createdAt, &updatedAt); err != nil {
			return nil, err
		}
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

func cleanDefault(value, fallback string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return fallback
	}
	return value
}
