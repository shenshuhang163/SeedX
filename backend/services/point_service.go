package services

import (
	"database/sql"
	"errors"
	"math/big"
	"regexp"
	"strings"
	"time"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type PointService struct{}

var pointFilterDecimalPattern = regexp.MustCompile(`^\d+(?:\.\d{1,6})?$`)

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

func (s *PointService) Rules() models.PointRulesResponse {
	return s.repo().Rules()
}

func (s *PointService) ListLedger(address string, query models.PointLedgerQuery) (*models.PagedResponse[models.PointLedgerItem], error) {
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	query.Address = address
	if err := validatePointLedgerQuery(query); err != nil {
		return nil, err
	}
	return s.repo().ListPointLedger(query)
}

func (s *PointService) ListDirectReferrals(address string, limit, offset int) (*models.PagedResponse[models.DirectReferralItem], error) {
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	return s.repo().ListDirectReferrals(address, limit, offset)
}

func (s *PointService) TeamSummary(address string) (*models.TeamPointsSummary, error) {
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	return s.repo().GetTeamSummary(address)
}

func (s *PointService) TeamMembers(address string, query models.TeamMemberQuery) (*models.PagedResponse[models.TeamMemberItem], error) {
	if err := validatePointTeamMemberQuery(query); err != nil {
		return nil, err
	}
	team, err := s.TeamSummary(address)
	if err != nil {
		return nil, err
	}
	query.TeamLeaderAddress = team.TeamLeaderAddress
	return s.repo().ListTeamMembers(query)
}

func (s *PointService) TeamContributions(address string, query models.PointLedgerQuery) (*models.PagedResponse[models.PointLedgerItem], error) {
	if err := validatePointLedgerQuery(query); err != nil {
		return nil, err
	}
	team, err := s.TeamSummary(address)
	if err != nil {
		return nil, err
	}
	return s.repo().ListTeamContributions(team.TeamLeaderAddress, query)
}

func (s *PointService) LevelHistory(address string, limit, offset int) (*models.PagedResponse[models.PointLevelHistoryItem], error) {
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	return s.repo().ListLevelHistory(address, limit, offset)
}

func (s *PointService) AdminOverview() (*models.AdminPointsOverview, error) {
	return s.repo().AdminOverview()
}

func (s *PointService) AdminUsers(keyword, level string, limit, offset int) (*models.PagedResponse[models.AdminPointUserItem], error) {
	if level != "" && !validPersonalPointLevel(level) {
		return nil, errors.New("personalLevel must be L0-L5")
	}
	return s.repo().AdminUsers(keyword, level, limit, offset)
}

func (s *PointService) AdminUser(address string) (*models.UserPointsSummary, error) {
	return s.GetUserPoints(address)
}

func (s *PointService) AdminLedger(query models.PointLedgerQuery) (*models.PagedResponse[models.PointLedgerItem], error) {
	if err := validatePointLedgerQuery(query); err != nil {
		return nil, err
	}
	return s.repo().ListPointLedger(query)
}

func (s *PointService) AdminTeams(limit, offset int) (*models.PagedResponse[models.AdminPointTeamItem], error) {
	return s.repo().AdminTeams(limit, offset)
}

func (s *PointService) AdminTeamMembers(root string, query models.TeamMemberQuery) (*models.PagedResponse[models.TeamMemberItem], error) {
	if !isLikelyAddress(root) {
		return nil, errors.New("invalid team leader address")
	}
	if err := validatePointTeamMemberQuery(query); err != nil {
		return nil, err
	}
	team, err := s.TeamSummary(root)
	if err != nil {
		return nil, err
	}
	if !team.IsTeamLeader {
		return nil, errors.New("address is not an active team leader")
	}
	query.TeamLeaderAddress = team.TeamLeaderAddress
	return s.repo().ListTeamMembers(query)
}

func (s *PointService) AdminLevelHistory(address string, limit, offset int) (*models.PagedResponse[models.PointLevelHistoryItem], error) {
	if address != "" && !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	return s.repo().ListLevelHistory(address, limit, offset)
}

func (s *PointService) AdminRewardRateHistory(root string, limit, offset int) (*models.PagedResponse[models.TeamRewardRateHistoryItem], error) {
	if root != "" && !isLikelyAddress(root) {
		return nil, errors.New("invalid team leader address")
	}
	return s.repo().ListRewardRateHistory(root, limit, offset)
}

func (s *PointService) AdminProjectMultipliers(query models.AdminProjectPointMultiplierQuery) (*models.AdminProjectPointMultiplierListResponse, error) {
	if query.ProjectAddress != "" && !isLikelyAddress(query.ProjectAddress) {
		return nil, errors.New("invalid projectAddress")
	}
	if query.ScaleTier != "" && !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(strings.TrimSpace(query.ScaleTier)) {
		return nil, errors.New("scaleTier must be a bytes32 value")
	}
	return s.repo().ListProjectPointMultipliers(query)
}

func (s *PointService) AdminProjectMultiplier(projectAddress string) (*models.AdminProjectPointMultiplierItem, error) {
	if !isLikelyAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	item, err := s.repo().GetProjectPointMultiplier(projectAddress)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errors.New("project not found")
	}
	return item, err
}

func (s *PointService) UpsertProjectMultiplier(projectAddress string, req models.UpsertProjectPointMultiplierRequest, operator string) (*models.AdminProjectPointMultiplierActionResponse, error) {
	if !isLikelyAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	if _, err := s.repo().GetProjectPointMultiplier(projectAddress); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errors.New("project not found")
		}
		return nil, err
	}
	multiplier, err := parseDecimalToWei(strings.TrimSpace(req.Multiplier))
	if err != nil || multiplier.Sign() <= 0 {
		return nil, errors.New("multiplier must be a positive decimal with at most 18 places")
	}
	normalizedMultiplier := formatDecimalUnits(multiplier, 18)
	effectiveAt := strings.TrimSpace(req.EffectiveAt)
	if effectiveAt != "" {
		parsed, err := time.Parse(time.RFC3339, effectiveAt)
		if err != nil {
			return nil, errors.New("effectiveAt must be RFC3339")
		}
		if parsed.Before(time.Now().Add(-time.Minute)) {
			return nil, errors.New("effectiveAt cannot be in the past")
		}
		effectiveAt = parsed.UTC().Format(time.RFC3339)
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	valueJSON := `{"multiplier":"` + normalizedMultiplier + `"}`
	config, err := repositories.NewAdminRepository(app.Store()).UpsertPlatformConfig(models.UpsertPlatformConfigRequest{
		ConfigKey:       models.ProjectPointMultiplierConfigPrefix + projectAddress,
		ConfigValueJSON: valueJSON, EffectiveAt: effectiveAt, CreatedBy: strings.ToLower(strings.TrimSpace(operator)),
	})
	if err != nil {
		return nil, err
	}
	project, err := s.repo().GetProjectPointMultiplier(projectAddress)
	if err != nil {
		return nil, err
	}
	return &models.AdminProjectPointMultiplierActionResponse{Executed: true, Config: config, Project: *project}, nil
}

func (s *PointService) Reconciliation() (*models.PointReconciliationResponse, error) {
	return s.repo().Reconciliation()
}

func validatePointLedgerQuery(query models.PointLedgerQuery) error {
	if query.Address != "" && !isLikelyAddress(query.Address) {
		return errors.New("invalid address")
	}
	if query.ProjectAddress != "" && !isLikelyAddress(query.ProjectAddress) {
		return errors.New("invalid projectAddress")
	}
	if query.SourceUserAddress != "" && !isLikelyAddress(query.SourceUserAddress) {
		return errors.New("invalid sourceUserAddress")
	}
	if query.TeamLeaderAddress != "" && !isLikelyAddress(query.TeamLeaderAddress) {
		return errors.New("invalid teamLeaderAddress")
	}
	if query.SourceType != "" {
		switch strings.TrimSpace(query.SourceType) {
		case "base_buy", "base_pledge", "direct_referral_reward", "team_operation_reward":
		default:
			return errors.New("invalid sourceType")
		}
	}
	if query.TxHash != "" && !isLikelyTxHash(query.TxHash) {
		return errors.New("invalid txHash")
	}
	start, startSet, err := parseOptionalPointTime(query.StartTime, "startTime")
	if err != nil {
		return err
	}
	end, endSet, err := parseOptionalPointTime(query.EndTime, "endTime")
	if err != nil {
		return err
	}
	if startSet && endSet && start.After(end) {
		return errors.New("startTime must not be after endTime")
	}
	return nil
}

func parseOptionalPointTime(value, field string) (time.Time, bool, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return time.Time{}, false, nil
	}
	parsed, err := time.Parse(time.RFC3339, value)
	if err != nil {
		return time.Time{}, false, errors.New(field + " must be RFC3339")
	}
	return parsed, true, nil
}

func validatePointTeamMemberQuery(query models.TeamMemberQuery) error {
	if query.Depth < 0 || query.Depth > 64 {
		return errors.New("depth must be 0 (all levels) or between 1 and 64")
	}
	if query.PersonalLevel != "" && !validPersonalPointLevel(query.PersonalLevel) {
		return errors.New("personalLevel must be L0-L5")
	}
	minimum, minimumSet, err := parsePointFilterDecimal(query.MinBasePoints, "minBasePoints")
	if err != nil {
		return err
	}
	maximum, maximumSet, err := parsePointFilterDecimal(query.MaxBasePoints, "maxBasePoints")
	if err != nil {
		return err
	}
	if minimumSet && maximumSet && minimum.Cmp(maximum) > 0 {
		return errors.New("minBasePoints must not exceed maxBasePoints")
	}
	return nil
}

func parsePointFilterDecimal(value, field string) (*big.Rat, bool, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, false, nil
	}
	if !pointFilterDecimalPattern.MatchString(value) {
		return nil, false, errors.New(field + " must be a non-negative decimal string with at most 6 places")
	}
	parsed, ok := new(big.Rat).SetString(value)
	if !ok || parsed.Sign() < 0 {
		return nil, false, errors.New(field + " must be a non-negative decimal string with at most 6 places")
	}
	return parsed, true, nil
}

func validPersonalPointLevel(level string) bool {
	level = strings.ToUpper(strings.TrimSpace(level))
	return level == "L0" || level == "L1" || level == "L2" || level == "L3" || level == "L4" || level == "L5"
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
