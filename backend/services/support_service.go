package services

import (
	"encoding/json"
	"errors"
	"strconv"
	"strings"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type SupportService struct{}

func NewSupportService() *SupportService {
	return &SupportService{}
}

func (s *SupportService) repo() *repositories.SupportRepository {
	return repositories.NewSupportRepository(app.Store())
}

func (s *SupportService) CreateConversation(userAddress string, req models.CreateSupportConversationRequest) (*models.SupportConversationDetail, error) {
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	if !isLikelyAddress(userAddress) {
		return nil, errors.New("invalid wallet address")
	}
	if strings.TrimSpace(req.Subject) == "" {
		return nil, errors.New("subject is required")
	}
	if strings.TrimSpace(req.Body) == "" {
		return nil, errors.New("body is required")
	}
	if req.AttachmentsJSON == "" {
		req.AttachmentsJSON = "[]"
	}
	if !json.Valid([]byte(req.AttachmentsJSON)) {
		return nil, errors.New("attachmentsJson must be valid JSON")
	}
	memberRepo := repositories.NewMemberRepository(app.Store())
	if memberRepo.IsAvailable() {
		_ = memberRepo.EnsureMember(userAddress)
		_ = memberRepo.InsertActivity(userAddress, "support_conversation_created", "support", "", `{"source":"api"}`)
	}
	detail, err := s.repo().CreateConversation(userAddress, req)
	if err != nil {
		return nil, err
	}
	GlobalWebSocketHub.BroadcastSupportConversationUpdated(detail.Conversation.ID, detail.Conversation.UserAddress, detail.Conversation)
	return detail, nil
}

func (s *SupportService) ListUserConversations(userAddress string, limit, offset int) (*models.PagedResponse[models.SupportConversation], error) {
	if !isLikelyAddress(userAddress) {
		return nil, errors.New("invalid wallet address")
	}
	return s.repo().ListConversations(models.SupportConversationQuery{
		UserAddress: strings.ToLower(userAddress),
		Limit:       limit,
		Offset:      offset,
	})
}

func (s *SupportService) GetUserConversation(userAddress string, id uint64) (*models.SupportConversationDetail, error) {
	if !isLikelyAddress(userAddress) {
		return nil, errors.New("invalid wallet address")
	}
	return s.repo().GetConversation(id, strings.ToLower(userAddress), false)
}

func (s *SupportService) SendUserMessage(userAddress string, id uint64, req models.SendSupportMessageRequest) (*models.SupportMessage, error) {
	if !isLikelyAddress(userAddress) {
		return nil, errors.New("invalid wallet address")
	}
	if strings.TrimSpace(req.Body) == "" {
		return nil, errors.New("body is required")
	}
	if req.AttachmentsJSON == "" {
		req.AttachmentsJSON = "[]"
	}
	if !json.Valid([]byte(req.AttachmentsJSON)) {
		return nil, errors.New("attachmentsJson must be valid JSON")
	}
	if _, err := s.repo().GetConversation(id, strings.ToLower(userAddress), false); err != nil {
		return nil, err
	}
	msg, err := s.repo().AddMessage(id, "user", userAddress, req)
	if err != nil {
		return nil, err
	}
	GlobalWebSocketHub.BroadcastSupportMessage(id, strings.ToLower(userAddress), msg)
	return msg, nil
}

func (s *SupportService) MarkRead(userAddress string, id uint64, admin bool) error {
	readerType := "user"
	if admin {
		readerType = "admin"
	} else if _, err := s.repo().GetConversation(id, strings.ToLower(userAddress), false); err != nil {
		return err
	}
	return s.repo().MarkRead(id, readerType, userAddress)
}

func (s *SupportService) CloseUserConversation(userAddress string, id uint64) error {
	if _, err := s.repo().GetConversation(id, strings.ToLower(userAddress), false); err != nil {
		return err
	}
	if err := s.repo().UpdateStatus(id, userAddress, "closed", "closed by user"); err != nil {
		return err
	}
	GlobalWebSocketHub.BroadcastSupportConversationUpdated(id, strings.ToLower(userAddress), map[string]interface{}{"id": id, "status": "closed"})
	return nil
}

func (s *SupportService) ReopenUserConversation(userAddress string, id uint64) error {
	if _, err := s.repo().GetConversation(id, strings.ToLower(userAddress), false); err != nil {
		return err
	}
	if err := s.repo().UpdateStatus(id, userAddress, "open", "reopened by user"); err != nil {
		return err
	}
	GlobalWebSocketHub.BroadcastSupportConversationUpdated(id, strings.ToLower(userAddress), map[string]interface{}{"id": id, "status": "open"})
	return nil
}

func (s *SupportService) AdminList(query models.SupportConversationQuery) (*models.PagedResponse[models.SupportConversation], error) {
	return s.repo().ListConversations(query)
}

func (s *SupportService) AdminGet(id uint64) (*models.SupportConversationDetail, error) {
	return s.repo().GetConversation(id, "", true)
}

func (s *SupportService) AdminSend(adminAddress string, id uint64, req models.SendSupportMessageRequest) (*models.SupportMessage, error) {
	if strings.TrimSpace(req.Body) == "" {
		return nil, errors.New("body is required")
	}
	if req.AttachmentsJSON == "" {
		req.AttachmentsJSON = "[]"
	}
	if !json.Valid([]byte(req.AttachmentsJSON)) {
		return nil, errors.New("attachmentsJson must be valid JSON")
	}
	detail, err := s.repo().GetConversation(id, "", true)
	if err != nil {
		return nil, err
	}
	msg, err := s.repo().AddMessage(id, "admin", adminAddress, req)
	if err != nil {
		return nil, err
	}
	_ = repositories.NewAdminRepository(app.Store()).InsertAdminActionAuditLog(
		adminAddress,
		"support_reply",
		"support_conversation",
		strconv.FormatUint(id, 10),
		"",
		`{"source":"support"}`,
	)
	GlobalWebSocketHub.BroadcastSupportMessage(id, detail.Conversation.UserAddress, msg)
	return msg, nil
}

func (s *SupportService) AdminAssign(adminAddress string, id uint64, req models.AssignSupportConversationRequest) error {
	assigned := strings.ToLower(strings.TrimSpace(req.AssignedAdmin))
	if !isLikelyAddress(assigned) {
		return errors.New("assignedAdmin is invalid")
	}
	if err := s.repo().Assign(id, adminAddress, assigned); err != nil {
		return err
	}
	_ = repositories.NewAdminRepository(app.Store()).InsertAdminActionAuditLog(
		adminAddress,
		"support_assign",
		"support_conversation",
		strconv.FormatUint(id, 10),
		"",
		`{"assignedAdmin":"`+assigned+`"}`,
	)
	detail, _ := s.repo().GetConversation(id, "", true)
	if detail != nil {
		GlobalWebSocketHub.BroadcastSupportConversationUpdated(id, detail.Conversation.UserAddress, detail.Conversation)
	}
	return nil
}

func (s *SupportService) AdminUpdateStatus(adminAddress string, id uint64, req models.UpdateSupportStatusRequest) error {
	status := strings.ToLower(strings.TrimSpace(req.Status))
	if status != "open" && status != "pending" && status != "resolved" && status != "closed" {
		return errors.New("status must be open, pending, resolved or closed")
	}
	detailBefore, err := s.repo().GetConversation(id, "", true)
	if err != nil {
		return err
	}
	if !validSupportStatusTransition(detailBefore.Conversation.Status, status) {
		return errors.New("invalid support status transition")
	}
	if err := s.repo().UpdateStatus(id, adminAddress, status, req.Reason); err != nil {
		return err
	}
	_ = repositories.NewAdminRepository(app.Store()).InsertAdminActionAuditLog(
		adminAddress,
		"support_update_status",
		"support_conversation",
		strconv.FormatUint(id, 10),
		"",
		`{"status":"`+status+`"}`,
	)
	detail, _ := s.repo().GetConversation(id, "", true)
	if detail != nil {
		GlobalWebSocketHub.BroadcastSupportConversationUpdated(id, detail.Conversation.UserAddress, detail.Conversation)
	}
	return nil
}

func (s *SupportService) Metrics() (models.SupportMetrics, error) {
	return s.repo().Metrics()
}

func (s *SupportService) ListCannedReplies(category string, includeInactive bool, limit int, offset int) (*models.PagedResponse[models.SupportCannedReply], error) {
	return s.repo().ListCannedReplies(category, includeInactive, limit, offset)
}

func (s *SupportService) UpsertCannedReply(req models.UpsertSupportCannedReplyRequest, actor string) (*models.SupportCannedReply, error) {
	if strings.TrimSpace(req.Title) == "" {
		return nil, errors.New("title is required")
	}
	if strings.TrimSpace(req.Body) == "" {
		return nil, errors.New("body is required")
	}
	reply, err := s.repo().UpsertCannedReply(req, actor)
	if err != nil {
		return nil, err
	}
	_ = repositories.NewAdminRepository(app.Store()).InsertAdminActionAuditLog(
		actor,
		"support_upsert_canned_reply",
		"support_canned_reply",
		strconv.FormatUint(reply.ID, 10),
		"",
		`{"source":"support"}`,
	)
	return reply, nil
}

func (s *SupportService) DeleteCannedReply(id uint64, actor string) error {
	if err := s.repo().DeleteCannedReply(id, actor); err != nil {
		return err
	}
	_ = repositories.NewAdminRepository(app.Store()).InsertAdminActionAuditLog(
		actor,
		"support_delete_canned_reply",
		"support_canned_reply",
		strconv.FormatUint(id, 10),
		"",
		`{"source":"support"}`,
	)
	return nil
}

func (s *SupportService) CanAccessConversation(address string, id uint64, admin bool) bool {
	_, err := s.repo().GetConversation(id, strings.ToLower(address), admin)
	return err == nil
}

func validSupportStatusTransition(from, to string) bool {
	from = strings.ToLower(strings.TrimSpace(from))
	to = strings.ToLower(strings.TrimSpace(to))
	if from == to {
		return true
	}
	switch from {
	case "open":
		return to == "pending" || to == "resolved" || to == "closed"
	case "pending":
		return to == "open" || to == "resolved" || to == "closed"
	case "resolved":
		return to == "open" || to == "closed"
	case "closed":
		return to == "open"
	default:
		return false
	}
}
