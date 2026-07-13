package services

import (
	"errors"
	"strings"

	"github.com/ethereum/go-ethereum/common"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type AnalyticsService struct{}

func NewAnalyticsService() *AnalyticsService {
	return &AnalyticsService{}
}

func (s *AnalyticsService) repo() *repositories.AnalyticsRepository {
	return repositories.NewAnalyticsRepository(app.Store())
}

func (s *AnalyticsService) PlatformAnalytics(window string) (*models.PlatformAnalyticsResponse, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.PlatformAnalytics(window)
	}
	resp, _ := repo.PlatformAnalytics(window)
	return resp, nil
}

func (s *AnalyticsService) QueryProjects(query models.AnalyticsListQuery) (*models.AnalyticsListResponse[models.AdminProjectQueryItem], error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.QueryProjects(query)
	}
	return emptyAnalyticsList[models.AdminProjectQueryItem](query, 30, "unavailable"), nil
}

func (s *AnalyticsService) QueryUsers(query models.AnalyticsListQuery) (*models.AnalyticsListResponse[models.AdminUserQueryItem], error) {
	if strings.TrimSpace(query.UserAddress) != "" && !common.IsHexAddress(query.UserAddress) {
		return nil, errors.New("userAddress must be a valid EVM address")
	}
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.QueryUsers(query)
	}
	return emptyAnalyticsList[models.AdminUserQueryItem](query, 30, "unavailable"), nil
}

func (s *AnalyticsService) QueryTransactions(query models.AnalyticsListQuery) (*models.AnalyticsListResponse[models.AdminTransactionQueryItem], error) {
	if strings.TrimSpace(query.UserAddress) != "" && !common.IsHexAddress(query.UserAddress) {
		return nil, errors.New("userAddress must be a valid EVM address")
	}
	if strings.TrimSpace(query.ProjectAddress) != "" && !common.IsHexAddress(query.ProjectAddress) {
		return nil, errors.New("projectAddress must be a valid EVM address")
	}
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.QueryTransactions(query)
	}
	return emptyAnalyticsList[models.AdminTransactionQueryItem](query, 50, "unavailable"), nil
}

func (s *AnalyticsService) UpsertTargetMetadata(targetType, targetID, actor string, req models.AdminTargetMetadataRequest) (*models.AdminTargetMetadata, error) {
	targetType = strings.ToLower(strings.TrimSpace(targetType))
	targetID = strings.ToLower(strings.TrimSpace(targetID))
	switch targetType {
	case "user", "member":
		if !common.IsHexAddress(targetID) {
			return nil, errors.New("targetId must be a valid user address")
		}
	case "project":
		if !common.IsHexAddress(targetID) {
			return nil, errors.New("targetId must be a valid project address")
		}
	default:
		return nil, errors.New("targetType must be user or project")
	}
	if len(strings.TrimSpace(req.Note)) > 2000 {
		return nil, errors.New("note is too long")
	}
	if len(strings.TrimSpace(req.Reason)) > 512 {
		return nil, errors.New("reason is too long")
	}
	if !validRiskLevel(req.RiskLevel) {
		return nil, errors.New("riskLevel must be empty, low, medium, high, or critical")
	}
	if !validAdminTargetStatus(req.Status) {
		return nil, errors.New("status must be empty, normal, watch, restricted, or blocked")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	return repo.UpsertTargetMetadata(targetType, targetID, actor, req)
}

func validAdminTargetStatus(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "", "normal", "watch", "restricted", "blocked":
		return true
	default:
		return false
	}
}

func emptyAnalyticsList[T any](query models.AnalyticsListQuery, fallbackLimit int, source string) *models.AnalyticsListResponse[T] {
	if query.Limit <= 0 {
		query.Limit = fallbackLimit
	}
	if query.Offset < 0 {
		query.Offset = 0
	}
	if query.SortOrder == "" {
		query.SortOrder = "desc"
	}
	return &models.AnalyticsListResponse[T]{
		Items:      []T{},
		Total:      0,
		Limit:      query.Limit,
		Offset:     query.Offset,
		Filters:    query,
		Sort:       models.AnalyticsSort{SortBy: query.SortBy, SortOrder: query.SortOrder},
		DataSource: source,
	}
}

func validRiskLevel(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "", "low", "medium", "high", "critical":
		return true
	default:
		return false
	}
}
