package services

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type MarketService struct{}

func NewMarketService() *MarketService { return &MarketService{} }

func (s *MarketService) repo() *repositories.MarketRepository {
	return repositories.NewMarketRepository(app.Store())
}

func (s *MarketService) OperationLedger(query models.OperationLedgerQuery) (*models.PagedResponse[models.OperationLedgerItem], error) {
	limit, offset := normalizePage(query.Limit, query.Offset, 50, 500)
	if !s.repo().IsAvailable() {
		return models.NewPagedResponse([]models.OperationLedgerItem{}, 0, limit, offset), nil
	}
	return s.repo().ListOperationLedger(query)
}

func (s *MarketService) FeeIncomeLedger(query models.FeeIncomeLedgerQuery) (*models.PagedResponse[models.FeeIncomeLedgerItem], error) {
	limit, offset := normalizePage(query.Limit, query.Offset, 50, 500)
	if !s.repo().IsAvailable() {
		return models.NewPagedResponse([]models.FeeIncomeLedgerItem{}, 0, limit, offset), nil
	}
	return s.repo().ListFeeIncomeLedger(query)
}

func (s *MarketService) ProjectFeeIncomeSummary(projectAddress string) models.FeeSummary {
	if !s.repo().IsAvailable() {
		return models.FeeSummary{ProjectAddress: strings.ToLower(strings.TrimSpace(projectAddress)), DataSource: "unavailable"}
	}
	summary, err := s.repo().ProjectFeeIncomeSummary(projectAddress)
	if err != nil {
		return models.FeeSummary{ProjectAddress: strings.ToLower(strings.TrimSpace(projectAddress)), DataSource: "unavailable"}
	}
	return summary
}

func (s *MarketService) UserFeeSummary(address string) models.FeeSummary {
	address = strings.ToLower(strings.TrimSpace(address))
	summary := models.FeeSummary{ActorAddress: address, TotalFeePaid: "0", TotalTaxPaid: "0", TotalClaimedFees: "0", TotalClaimedTaxes: "0", DataSource: "mysql"}
	if !s.repo().IsAvailable() {
		summary.DataSource = "unavailable"
		return summary
	}
	ops, err := s.repo().ListOperationLedger(models.OperationLedgerQuery{ActorAddress: address, Limit: 500})
	if err != nil {
		summary.DataSource = "unavailable"
		return summary
	}
	var feePaid, taxPaid, claimedFees, claimedTaxes float64
	for _, op := range ops.Items {
		amount, _ := strconv.ParseFloat(op.Amount, 64)
		switch op.Action {
		case "buy", "sell", "pledge_buy":
			feePaid += amount
		case "profit_tax":
			taxPaid += amount
		case "claim_fees":
			claimedFees += amount
		case "claim_taxes":
			claimedTaxes += amount
		}
	}
	summary.TotalFeePaid = formatFloatAmount(feePaid)
	summary.TotalTaxPaid = formatFloatAmount(taxPaid)
	summary.TotalClaimedFees = formatFloatAmount(claimedFees)
	summary.TotalClaimedTaxes = formatFloatAmount(claimedTaxes)
	return summary
}

func normalizePage(limit, offset, fallback, max int) (int, int) {
	if limit <= 0 {
		limit = fallback
	}
	if limit > max {
		limit = max
	}
	if offset < 0 {
		offset = 0
	}
	return limit, offset
}

func (s *MarketService) OperationStats(projectAddress string) models.OperationStats {
	if !s.repo().IsAvailable() {
		return models.OperationStats{ByAction: map[string]uint64{}, DataSource: "unavailable"}
	}
	stats, err := s.repo().OperationStats(projectAddress)
	if err != nil {
		return models.OperationStats{ByAction: map[string]uint64{}, DataSource: "unavailable"}
	}
	return stats
}

func (s *MarketService) ProjectMarketCatalog(query models.ProjectMarketQuery) (*models.ProjectMarketResponse, error) {
	if !s.repo().IsAvailable() {
		limit, offset := query.Limit, query.Offset
		if limit <= 0 {
			limit = 30
		}
		if limit > 200 {
			limit = 200
		}
		if offset < 0 {
			offset = 0
		}
		return &models.ProjectMarketResponse{
			Query:          query,
			Items:          []models.ProjectMarketItem{},
			Facets:         models.ProjectMarketFacets{States: map[string]uint64{}, ScaleTiers: map[string]uint64{}, Verified: map[string]uint64{}},
			Summary:        models.ProjectMarketSummary{DataSource: "unavailable"},
			Limit:          limit,
			Offset:         offset,
			PaginationMeta: models.NewPaginationMeta(0, limit, offset),
			GeneratedAt:    time.Now().Format(time.RFC3339),
		}, nil
	}
	return s.repo().ProjectMarketCatalog(query)
}

func formatFloatAmount(value float64) string {
	return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.18f", value), "0"), ".")
}
