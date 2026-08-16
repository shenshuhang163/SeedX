package repositories

import (
	"math/big"
	"strings"

	"seedx-launchpad/backend/models"
)

const pointSystemVersion = "seedx-points-20260807"

var personalLevelRules = []models.PointLevelRule{
	{Level: "L0", NameZh: "普通", MinPoints: "0", NextLevel: "L1", NextMinimum: "10000"},
	{Level: "L1", NameZh: "青铜", MinPoints: "10000", NextLevel: "L2", NextMinimum: "100000"},
	{Level: "L2", NameZh: "白银", MinPoints: "100000", NextLevel: "L3", NextMinimum: "500000"},
	{Level: "L3", NameZh: "黄金", MinPoints: "500000", NextLevel: "L4", NextMinimum: "2000000"},
	{Level: "L4", NameZh: "铂金", MinPoints: "2000000", NextLevel: "L5", NextMinimum: "10000000"},
	{Level: "L5", NameZh: "黑金", MinPoints: "10000000"},
}

var teamRewardRules = []models.TeamRewardTier{
	{MinDownlineBasePoints: "0", RewardRateBps: 0, RewardRate: "0%"},
	{MinDownlineBasePoints: "100000", RewardRateBps: 50, RewardRate: "0.5%"},
	{MinDownlineBasePoints: "1000000", RewardRateBps: 100, RewardRate: "1%"},
	{MinDownlineBasePoints: "5000000", RewardRateBps: 150, RewardRate: "1.5%"},
	{MinDownlineBasePoints: "20000000", RewardRateBps: 200, RewardRate: "2%"},
	{MinDownlineBasePoints: "100000000", RewardRateBps: 300, RewardRate: "3%"},
}

func PointRules() models.PointRulesResponse {
	levels := append([]models.PointLevelRule(nil), personalLevelRules...)
	tiers := append([]models.TeamRewardTier(nil), teamRewardRules...)
	return models.PointRulesResponse{
		Version:                  pointSystemVersion,
		Precision:                6,
		Rounding:                 "floor",
		DirectReferralRateBps:    1000,
		BasePointSources:         []string{"base_buy", "base_pledge"},
		EffectivePointComponents: []string{"base_points", "direct_referral_reward", "team_operation_reward"},
		PersonalLevels:           levels,
		TeamRewardTiers:          tiers,
		TeamRewardTiming:         "the pre-event team rate applies; a crossed threshold affects the next base-point event",
	}
}

func personalLevelForPoints(points string) models.PointLevelRule {
	current := personalLevelRules[0]
	for _, rule := range personalLevelRules {
		if decimalCompare(points, rule.MinPoints) < 0 {
			break
		}
		current = rule
	}
	return current
}

func teamRewardForBasePoints(points string) models.TeamRewardTier {
	current := teamRewardRules[0]
	for _, rule := range teamRewardRules {
		if decimalCompare(points, rule.MinDownlineBasePoints) < 0 {
			break
		}
		current = rule
	}
	return current
}

func nextTeamRewardThreshold(points string) string {
	for _, rule := range teamRewardRules {
		if decimalCompare(points, rule.MinDownlineBasePoints) < 0 {
			return rule.MinDownlineBasePoints
		}
	}
	return ""
}

func decimalFloor6(value string) string {
	rat, ok := new(big.Rat).SetString(strings.TrimSpace(value))
	if !ok || rat.Sign() <= 0 {
		return "0.000000"
	}
	scaled := new(big.Rat).Mul(rat, big.NewRat(1_000_000, 1))
	whole := new(big.Int).Quo(scaled.Num(), scaled.Denom())
	integer := new(big.Int).Quo(whole, big.NewInt(1_000_000))
	fraction := new(big.Int).Mod(whole, big.NewInt(1_000_000))
	return integer.String() + "." + leftPad6(fraction.String())
}

func decimalFloor6Mul(left, right string) string {
	l, ok := new(big.Rat).SetString(strings.TrimSpace(left))
	if !ok {
		return "0.000000"
	}
	r, ok := new(big.Rat).SetString(strings.TrimSpace(right))
	if !ok {
		return "0.000000"
	}
	return decimalFloor6(new(big.Rat).Mul(l, r).RatString())
}

func decimalFloor6BPS(points string, bps uint64) string {
	return decimalFloor6Mul(points, new(big.Rat).SetFrac(new(big.Int).SetUint64(bps), big.NewInt(10000)).RatString())
}

type pointSettlementPlan struct {
	DirectRecipient  string
	DirectReward     string
	TeamRecipient    string
	TeamReward       string
	CountsTowardTeam bool
}

func buildPointSettlementPlan(user, referrer, root, basePoints string, teamRateBPS uint64) pointSettlementPlan {
	plan := pointSettlementPlan{DirectReward: "0.000000", TeamReward: "0.000000"}
	if referrer != "" {
		plan.DirectRecipient = referrer
		plan.DirectReward = decimalFloor6BPS(basePoints, 1000)
	}
	if root != "" && root != user {
		plan.TeamRecipient = root
		plan.CountsTowardTeam = true
		plan.TeamReward = decimalFloor6BPS(basePoints, teamRateBPS)
	}
	return plan
}

func decimalCompare(left, right string) int {
	l, ok := new(big.Rat).SetString(strings.TrimSpace(left))
	if !ok {
		l = new(big.Rat)
	}
	r, ok := new(big.Rat).SetString(strings.TrimSpace(right))
	if !ok {
		r = new(big.Rat)
	}
	return l.Cmp(r)
}

func decimalPositiveDifference(target, current string) string {
	t, ok := new(big.Rat).SetString(strings.TrimSpace(target))
	if !ok {
		return "0.000000"
	}
	c, ok := new(big.Rat).SetString(strings.TrimSpace(current))
	if !ok {
		c = new(big.Rat)
	}
	diff := new(big.Rat).Sub(t, c)
	if diff.Sign() <= 0 {
		return "0.000000"
	}
	return decimalFloor6(diff.RatString())
}

func leftPad6(value string) string {
	for len(value) < 6 {
		value = "0" + value
	}
	return value
}
