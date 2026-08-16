package models

type PointLevelRule struct {
	Level       string `json:"level"`
	NameZh      string `json:"nameZh"`
	MinPoints   string `json:"minPoints"`
	NextLevel   string `json:"nextLevel,omitempty"`
	NextMinimum string `json:"nextMinimum,omitempty"`
}

type TeamRewardTier struct {
	MinDownlineBasePoints string `json:"minDownlineBasePoints"`
	RewardRateBps         uint64 `json:"rewardRateBps"`
	RewardRate            string `json:"rewardRate"`
}

type PointRulesResponse struct {
	Version                  string           `json:"version"`
	Precision                int              `json:"precision"`
	Rounding                 string           `json:"rounding"`
	DirectReferralRateBps    uint64           `json:"directReferralRateBps"`
	BasePointSources         []string         `json:"basePointSources"`
	EffectivePointComponents []string         `json:"effectivePointComponents"`
	PersonalLevels           []PointLevelRule `json:"personalLevels"`
	TeamRewardTiers          []TeamRewardTier `json:"teamRewardTiers"`
	TeamRewardTiming         string           `json:"teamRewardTiming"`
}

type UserPointsSummary struct {
	Address                   string               `json:"address"`
	InviteCode                string               `json:"inviteCode"`
	TotalPoints               string               `json:"totalPoints"`
	PersonalEffectivePoints   string               `json:"personalEffectivePoints"`
	PersonalLevel             string               `json:"personalLevel"`
	PersonalLevelName         string               `json:"personalLevelName"`
	NextPersonalLevel         string               `json:"nextPersonalLevel"`
	PointsToNextPersonalLevel string               `json:"pointsToNextPersonalLevel"`
	BasePointsTotal           string               `json:"basePointsTotal"`
	DirectReferralRewardTotal string               `json:"directReferralRewardTotal"`
	TeamOperationRewardTotal  string               `json:"teamOperationRewardTotal"`
	ReferrerAddress           string               `json:"referrerAddress"`
	ReferrerInviteCode        string               `json:"referrerInviteCode"`
	ReferralRewardTotal       string               `json:"referralRewardTotal"`
	DirectReferralCount       int                  `json:"directReferralCount"`
	NetworkSummary            PointNetworkSummary  `json:"networkSummary"`
	RecentActivity            PointActivitySummary `json:"recentActivity"`
	DownlinePoints            string               `json:"downlinePoints"`
	TeamLeaderAddress         string               `json:"teamLeaderAddress"`
	IsTeamLeader              bool                 `json:"isTeamLeader"`
	TeamDownlineBasePoints    string               `json:"teamDownlineBasePoints"`
	TeamRewardRateBps         uint64               `json:"teamRewardRateBps"`
	NextTeamRewardThreshold   string               `json:"nextTeamRewardThreshold"`
	DirectReferrals           []DirectReferralItem `json:"directReferrals"`
	Ledger                    []PointLedgerItem    `json:"ledger"`
}

type DirectReferralItem struct {
	Address                 string `json:"address"`
	InviteCode              string `json:"inviteCode"`
	PersonalEffectivePoints string `json:"personalEffectivePoints"`
	PersonalLevel           string `json:"personalLevel"`
	BasePoints              string `json:"basePoints"`
	ReferralReward          string `json:"referralReward"`
	JoinedAt                string `json:"joinedAt"`
	Points                  string `json:"points"`
}

type BindReferrerRequest struct {
	ReferrerAddress string `json:"referrerAddress"`
	InviteCode      string `json:"inviteCode"`
}

type BindReferrerResponse struct {
	Address            string `json:"address"`
	InviteCode         string `json:"inviteCode"`
	ReferrerAddress    string `json:"referrerAddress"`
	ReferrerInviteCode string `json:"referrerInviteCode"`
	TeamLeaderAddress  string `json:"teamLeaderAddress"`
	Bound              bool   `json:"bound"`
	Status             string `json:"status"`
}

type PointNetworkSummary struct {
	Depth1Count  int    `json:"depth1Count"`
	Depth2Count  int    `json:"depth2Count"`
	Depth3Count  int    `json:"depth3Count"`
	TotalCount   int    `json:"totalCount"`
	Depth1Points string `json:"depth1Points"`
	Depth2Points string `json:"depth2Points"`
	Depth3Points string `json:"depth3Points"`
	TotalPoints  string `json:"totalPoints"`
}

type PointActivitySummary struct {
	WindowStart          string `json:"windowStart"`
	WindowEnd            string `json:"windowEnd"`
	TradePoints          string `json:"tradePoints"`
	ReferralPoints       string `json:"referralPoints"`
	TeamRewardPoints     string `json:"teamRewardPoints"`
	TradeRewardPoints    string `json:"tradeRewardPoints"`
	ReferralRewardPoints string `json:"referralRewardPoints"`
	TradeEvents          int    `json:"tradeEvents"`
	ReferralEvents       int    `json:"referralEvents"`
	TeamRewardEvents     int    `json:"teamRewardEvents"`
}

type PointLedgerItem struct {
	ID                uint64 `json:"id"`
	Address           string `json:"address"`
	ProjectAddress    string `json:"projectAddress"`
	SourceType        string `json:"sourceType"`
	SourceTxHash      string `json:"sourceTxHash"`
	SourceLogIndex    uint64 `json:"sourceLogIndex"`
	SourceBlockNumber uint64 `json:"sourceBlockNumber"`
	SourceUserAddress string `json:"sourceUserAddress"`
	TeamLeaderAddress string `json:"teamLeaderAddress"`
	NetCurveAmount    string `json:"netCurveAmount"`
	PointMultiplier   string `json:"pointMultiplier"`
	BasePoints        string `json:"basePoints"`
	RewardRateBps     uint64 `json:"rewardRateBps"`
	Points            string `json:"points"`
	ReferrerPoints    string `json:"referrerPoints"`
	BlockTime         string `json:"blockTime"`
	CreatedAt         string `json:"createdAt"`
}

type PointLedgerQuery struct {
	Address           string
	SourceUserAddress string
	TeamLeaderAddress string
	ProjectAddress    string
	SourceType        string
	TxHash            string
	StartTime         string
	EndTime           string
	Limit             int
	Offset            int
}

type TeamPointsSummary struct {
	Address                  string `json:"address"`
	TeamLeaderAddress        string `json:"teamLeaderAddress"`
	IsTeamLeader             bool   `json:"isTeamLeader"`
	DownlineCount            uint64 `json:"downlineCount"`
	CumulativeBasePoints     string `json:"cumulativeBasePoints"`
	CurrentRewardRateBps     uint64 `json:"currentRewardRateBps"`
	NextRewardThreshold      string `json:"nextRewardThreshold"`
	PointsToNextRewardTier   string `json:"pointsToNextRewardTier"`
	TeamOperationRewardTotal string `json:"teamOperationRewardTotal"`
}

type TeamMemberItem struct {
	Address                 string `json:"address"`
	DirectReferrerAddress   string `json:"directReferrerAddress"`
	Depth                   uint64 `json:"depth"`
	JoinedAt                string `json:"joinedAt"`
	PersonalEffectivePoints string `json:"personalEffectivePoints"`
	PersonalLevel           string `json:"personalLevel"`
	BasePoints              string `json:"basePoints"`
}

type TeamMemberQuery struct {
	TeamLeaderAddress string
	Keyword           string
	PersonalLevel     string
	MinBasePoints     string
	MaxBasePoints     string
	Depth             int
	Limit             int
	Offset            int
}

type PointLevelHistoryItem struct {
	ID              uint64 `json:"id"`
	Address         string `json:"address"`
	OldLevel        string `json:"oldLevel"`
	NewLevel        string `json:"newLevel"`
	EffectivePoints string `json:"effectivePoints"`
	SourceTxHash    string `json:"sourceTxHash"`
	SourceLogIndex  uint64 `json:"sourceLogIndex"`
	AchievedAt      string `json:"achievedAt"`
}

type TeamRewardRateHistoryItem struct {
	ID                   uint64 `json:"id"`
	RootAddress          string `json:"rootAddress"`
	OldRateBps           uint64 `json:"oldRateBps"`
	NewRateBps           uint64 `json:"newRateBps"`
	CumulativeBasePoints string `json:"cumulativeBasePoints"`
	SourceTxHash         string `json:"sourceTxHash"`
	SourceLogIndex       uint64 `json:"sourceLogIndex"`
	EffectiveAt          string `json:"effectiveAt"`
}

type AdminPointsOverview struct {
	TotalEffectivePoints       string         `json:"totalEffectivePoints"`
	TotalBasePoints            string         `json:"totalBasePoints"`
	TotalDirectReferralRewards string         `json:"totalDirectReferralRewards"`
	TotalTeamOperationRewards  string         `json:"totalTeamOperationRewards"`
	PointAccountCount          uint64         `json:"pointAccountCount"`
	TeamCount                  uint64         `json:"teamCount"`
	PersonalLevelDistribution  map[string]int `json:"personalLevelDistribution"`
}

type AdminPointUserItem struct {
	Address                   string `json:"address"`
	InviteCode                string `json:"inviteCode"`
	ReferrerAddress           string `json:"referrerAddress"`
	TeamLeaderAddress         string `json:"teamLeaderAddress"`
	PersonalEffectivePoints   string `json:"personalEffectivePoints"`
	PersonalLevel             string `json:"personalLevel"`
	BasePointsTotal           string `json:"basePointsTotal"`
	DirectReferralRewardTotal string `json:"directReferralRewardTotal"`
	TeamOperationRewardTotal  string `json:"teamOperationRewardTotal"`
	UpdatedAt                 string `json:"updatedAt"`
}

type AdminPointTeamItem struct {
	RootAddress              string `json:"rootAddress"`
	DownlineCount            uint64 `json:"downlineCount"`
	CumulativeBasePoints     string `json:"cumulativeBasePoints"`
	RewardRateBps            uint64 `json:"rewardRateBps"`
	NextRewardThreshold      string `json:"nextRewardThreshold"`
	TeamOperationRewardTotal string `json:"teamOperationRewardTotal"`
	UpdatedAt                string `json:"updatedAt"`
}

type AdminProjectPointMultiplierQuery struct {
	Keyword        string
	ProjectAddress string
	State          string
	ScaleTier      string
	ConfiguredOnly bool
	Limit          int
	Offset         int
}

type AdminProjectPointMultiplierItem struct {
	ProjectAddress       string `json:"projectAddress"`
	TokenName            string `json:"tokenName"`
	TokenSymbol          string `json:"tokenSymbol"`
	State                string `json:"state"`
	ScaleTier            string `json:"scaleTier"`
	EffectiveMultiplier  string `json:"effectiveMultiplier"`
	EffectiveSource      string `json:"effectiveSource"`
	ProjectMultiplier    string `json:"projectMultiplier"`
	ScaleTierMultiplier  string `json:"scaleTierMultiplier"`
	DefaultMultiplier    string `json:"defaultMultiplier"`
	HasProjectOverride   bool   `json:"hasProjectOverride"`
	CanModify            bool   `json:"canModify"`
	CurrentVersion       int    `json:"currentVersion"`
	EffectiveAt          string `json:"effectiveAt"`
	UpdatedBy            string `json:"updatedBy"`
	ScheduledMultiplier  string `json:"scheduledMultiplier"`
	ScheduledVersion     int    `json:"scheduledVersion"`
	ScheduledEffectiveAt string `json:"scheduledEffectiveAt"`
	CreatedAt            string `json:"createdAt"`
}

type AdminProjectPointMultiplierListResponse struct {
	Items             []AdminProjectPointMultiplierItem `json:"items"`
	Total             uint64                            `json:"total"`
	Limit             int                               `json:"limit"`
	Offset            int                               `json:"offset"`
	DefaultMultiplier string                            `json:"defaultMultiplier"`
}

type UpsertProjectPointMultiplierRequest struct {
	Multiplier  string `json:"multiplier"`
	EffectiveAt string `json:"effectiveAt"`
}

type AdminProjectPointMultiplierActionResponse struct {
	Executed bool                            `json:"executed"`
	Config   *PlatformConfigItem             `json:"config"`
	Project  AdminProjectPointMultiplierItem `json:"project"`
}

type PointReconciliationResponse struct {
	LedgerEffectivePoints  string `json:"ledgerEffectivePoints"`
	AccountEffectivePoints string `json:"accountEffectivePoints"`
	LedgerBasePoints       string `json:"ledgerBasePoints"`
	AccountBasePoints      string `json:"accountBasePoints"`
	TeamLedgerBasePoints   string `json:"teamLedgerBasePoints"`
	TeamProfileBasePoints  string `json:"teamProfileBasePoints"`
	AccountMismatchCount   uint64 `json:"accountMismatchCount"`
	TeamMismatchCount      uint64 `json:"teamMismatchCount"`
	Consistent             bool   `json:"consistent"`
	CheckedAt              string `json:"checkedAt"`
}
