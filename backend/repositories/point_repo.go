package repositories

import (
	"errors"

	"seedx-launchpad/backend/models"
)

type PointRepository struct {
	store *Store
}

func NewPointRepository(store *Store) *PointRepository {
	return &PointRepository{store: store}
}

func (r *PointRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *PointRepository) BindReferrer(address string, referrerAddress string) (bool, error) {
	binding, err := NewInvitationRepository(r.store).BindReferrer(address, referrerAddress, "", "referral_link")
	return binding.Bound, err
}

func (r *PointRepository) BindReferrerWithInvite(address, referrerAddress, inviteCode, source string) (ReferralBinding, error) {
	if !r.IsAvailable() {
		return ReferralBinding{}, errors.New("mysql store unavailable")
	}
	return NewInvitationRepository(r.store).BindReferrer(address, referrerAddress, inviteCode, source)
}

func (r *PointRepository) GetUserPoints(address string) (*models.UserPointsSummary, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	return r.getUserPointsV2(address)

}
