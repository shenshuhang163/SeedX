package services

import (
	"errors"
	"strconv"
	"strings"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type MessageService struct{}

func NewMessageService() *MessageService {
	return &MessageService{}
}

func (s *MessageService) repo() *repositories.MessageRepository {
	return repositories.NewMessageRepository(app.Store())
}

func (s *MessageService) ListMessages(projectAddress string, messageType string, limit string, offset int) (*models.PagedResponse[models.MessageItem], error) {
	pageSize := 20
	if limit != "" {
		if parsed, err := strconv.Atoi(limit); err == nil {
			pageSize = parsed
		}
	}

	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListMessages(projectAddress, messageType, pageSize, offset)
	}
	return nil, errors.New("mysql store unavailable")
}

func (s *MessageService) PublishProjectAnnouncement(projectAddress string, publisherAddress string, req models.PublishProjectAnnouncementRequest) (*models.PublishProjectAnnouncementResponse, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	publisherAddress = strings.ToLower(strings.TrimSpace(publisherAddress))
	if !isLikelyAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	if strings.TrimSpace(req.Title) == "" {
		return nil, errors.New("title is required")
	}
	if strings.TrimSpace(req.Body) == "" {
		return nil, errors.New("body is required")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		issuer, symbol, err := repo.GetProjectIssuer(projectAddress)
		if err != nil {
			return nil, err
		}
		if !strings.EqualFold(issuer, publisherAddress) {
			return nil, errors.New("issuer permission required")
		}
		return repo.PublishProjectAnnouncement(projectAddress, symbol, publisherAddress, req)
	}
	return nil, errors.New("mysql store unavailable")
}
