package services

import (
	"errors"
	"strings"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type PointService struct{}

func NewPointService() *PointService {
	return &PointService{}
}

func (s *PointService) repo() *repositories.PointRepository {
	return repositories.NewPointRepository(app.Store())
}

func (s *PointService) GetUserPoints(address string) (*models.UserPointsSummary, error) {
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		return repo.GetUserPoints(address)
	}
	return nil, errors.New("mysql store is required for points queries")
}

func (s *PointService) BindReferrer(address string, referrerAddress string, inviteCode string) (*models.BindReferrerResponse, error) {
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	referrerAddress = strings.TrimSpace(referrerAddress)
	inviteCode = strings.TrimSpace(inviteCode)
	if referrerAddress == "" && inviteCode == "" {
		return nil, errors.New("referrerAddress or inviteCode is required")
	}
	if referrerAddress != "" && !isLikelyAddress(referrerAddress) {
		return nil, errors.New("invalid referrer address")
	}
	if inviteCode != "" && !repositories.ValidInviteCode(inviteCode) {
		return nil, errors.New("invalid invite code")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		source := "api_invite_code"
		if referrerAddress != "" {
			source = "referral_link"
		}
		binding, err := repo.BindReferrerWithInvite(address, referrerAddress, inviteCode, source)
		if err != nil {
			return nil, err
		}
		return repositories.ReferralBindingResponse(binding), nil
	}

	return nil, errors.New("mysql store is required to bind referrer")
}
