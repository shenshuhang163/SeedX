package services

import (
	"errors"
	"strings"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type MemberService struct{}

func NewMemberService() *MemberService {
	return &MemberService{}
}

func (s *MemberService) repo() *repositories.MemberRepository {
	return repositories.NewMemberRepository(app.Store())
}

func (s *MemberService) GetMe(address string) (*models.MemberSummary, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	summary, err := repo.Summary(address)
	if err != nil {
		return nil, err
	}
	return &summary, nil
}

func (s *MemberService) UpdateMe(address string, req models.UpdateMemberProfileRequest) (*models.MemberSummary, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	if len(strings.TrimSpace(req.DisplayName)) > 64 {
		return nil, errors.New("displayName is too long")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if _, _, err := repo.UpdateProfile(address, req); err != nil {
		return nil, err
	}
	summary, err := repo.Summary(address)
	if err != nil {
		return nil, err
	}
	return &summary, nil
}

func (s *MemberService) PublicSummary(address string) (*models.MemberSummary, error) {
	return s.GetMe(address)
}

func (s *MemberService) Activity(address string, limit int, offset int) (*models.PagedResponse[models.MemberActivityLog], error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	return repo.ListActivity(address, limit, offset)
}

func (s *MemberService) Notifications(address string, limit int, offset int) (*models.PagedResponse[models.NotificationItem], error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	return repo.ListNotifications(address, limit, offset)
}

func (s *MemberService) MarkNotificationsRead(address string, ids []uint64) error {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return errors.New("invalid wallet address")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	return repo.MarkNotificationsRead(address, ids)
}

func (s *MemberService) BusinessSummary(address string, includePrivate bool) (*models.UserBusinessSummary, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	summary := &models.UserBusinessSummary{
		Address:       address,
		Portfolio:     emptyUserPortfolio(address),
		Transactions:  []models.UserTransactionItem{},
		Notifications: []models.NotificationItem{},
		DataSource:    "mysql",
		Indexing: models.ProjectIndexingStatus{
			ProjectAddress: "",
			Status:         "not_applicable",
			DataSource:     "member_read_model",
		},
	}

	member, err := s.PublicSummary(address)
	if err != nil {
		return nil, err
	}
	summary.Member = member

	if portfolio, err := NewProjectService().GetUserPortfolio(address); err == nil {
		summary.Portfolio = portfolio
	}
	if txHistory, err := NewUserTransactionService().GetUserTransactions(address, models.UserTransactionQuery{Limit: 20}); err == nil && txHistory != nil {
		summary.Transactions = txHistory.Items
	}
	if includePrivate {
		if notifications, err := s.Notifications(address, 20, 0); err == nil && notifications != nil {
			summary.Notifications = notifications.Items
		}
	}
	return summary, nil
}

func emptyUserPortfolio(address string) *models.UserPortfolioSummary {
	return &models.UserPortfolioSummary{
		Address:                     strings.ToLower(strings.TrimSpace(address)),
		TotalBalance:                "0",
		TotalCostBasis:              "0",
		TotalVotingPower:            "0",
		TotalPledged:                "0",
		TotalDebtStable:             "0",
		TotalClaimable:              "0",
		TotalClaimableFeesStable:    "0",
		TotalClaimableTaxesStable:   "0",
		TotalClaimableUnlockedToken: "0",
		TotalAltClaimable:           "0",
		Positions:                   []models.PortfolioItem{},
	}
}

func (s *MemberService) AdminList(keyword, status string, limit, offset int) (*models.PagedResponse[models.AdminMemberListItem], error) {
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	return repo.ListMembers(keyword, status, limit, offset)
}

func (s *MemberService) AdminFull(address string) (*models.AdminMemberFullView, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	summary, err := repo.Summary(address)
	if err != nil {
		return nil, err
	}
	activityPage, _ := repo.ListActivity(address, 50, 0)
	activity := []models.MemberActivityLog{}
	if activityPage != nil {
		activity = activityPage.Items
	}
	supportPage, _ := repositories.NewSupportRepository(app.Store()).ListConversations(models.SupportConversationQuery{
		UserAddress: address,
		Limit:       20,
	})
	support := []models.SupportConversation{}
	if supportPage != nil {
		support = supportPage.Items
	}
	txHistory, _ := NewUserTransactionService().GetUserTransactions(address, models.UserTransactionQuery{Limit: 20})
	transactions := []models.UserTransactionItem{}
	if txHistory != nil {
		transactions = txHistory.Items
	}
	return &models.AdminMemberFullView{
		Summary:      summary,
		Support:      support,
		Activity:     activity,
		Transactions: transactions,
	}, nil
}
