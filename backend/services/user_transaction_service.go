package services

import (
	"errors"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type UserTransactionService struct{}

func NewUserTransactionService() *UserTransactionService {
	return &UserTransactionService{}
}

func (s *UserTransactionService) repo() *repositories.UserTransactionRepository {
	return repositories.NewUserTransactionRepository(app.Store())
}

// GetUserTransactions 获取用户个人交易历史
func (s *UserTransactionService) GetUserTransactions(address string, query models.UserTransactionQuery) (*models.UserTransactionHistoryResponse, error) {
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListUserTransactions(address, query)
	}

	limit := query.Limit
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	offset := query.Offset
	if offset < 0 {
		offset = 0
	}
	return &models.UserTransactionHistoryResponse{
		Items:          []models.UserTransactionItem{},
		Total:          0,
		Limit:          limit,
		Offset:         offset,
		PaginationMeta: models.NewPaginationMeta(0, limit, offset),
	}, nil
}

// GetTransferRiskMetadata 获取转账风险提示元数据
func (s *UserTransactionService) GetTransferRiskMetadata() *models.TransferRiskMetadata {
	return &models.TransferRiskMetadata{
		WarningTitle:    "转账风险提示",
		WarningBody:     "接收地址收到 Token 后，该部分 Token 的成本价将按 0 计算，未来卖出时将按全部收入收取盈利税。请确认接收方了解此风险。",
		CostBasisReset:  true,
		ProfitTaxImpact: "接收方的成本价为 0，卖出时全额收入视为盈利，需缴纳盈利税。",
		Enabled:         true,
	}
}
