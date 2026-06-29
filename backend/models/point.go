package models

type UserPointsSummary struct {
	Address             string               `json:"address"`
	InviteCode          string               `json:"inviteCode"`
	TotalPoints         string               `json:"totalPoints"`
	ReferrerAddress     string               `json:"referrerAddress"`
	ReferrerInviteCode  string               `json:"referrerInviteCode"`
	ReferralRewardTotal string               `json:"referralRewardTotal"`
	DirectReferralCount int                  `json:"directReferralCount"`
	NetworkSummary      PointNetworkSummary  `json:"networkSummary"`
	RecentActivity      PointActivitySummary `json:"recentActivity"`
	DownlinePoints      string               `json:"downlinePoints"`
	DirectReferrals     []DirectReferralItem `json:"directReferrals"`
	Ledger              []PointLedgerItem    `json:"ledger"`
}

type DirectReferralItem struct {
	Address        string `json:"address"`
	InviteCode     string `json:"inviteCode"`
	Points         string `json:"points"`
	ReferralReward string `json:"referralReward"`
	JoinedAt       string `json:"joinedAt"`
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
	Bound              bool   `json:"bound"`
	Status             string `json:"status"`
}

type PointNetworkSummary struct {
	Depth1Count  int    `json:"depth1Count"`
	Depth2Count  int    `json:"depth2Count"`
	Depth3Count  int    `json:"depth3Count"`
	Depth1Points string `json:"depth1Points"`
	Depth2Points string `json:"depth2Points"`
	Depth3Points string `json:"depth3Points"`
}

type PointActivitySummary struct {
	WindowStart          string `json:"windowStart"`
	WindowEnd            string `json:"windowEnd"`
	TradePoints          string `json:"tradePoints"`
	ReferralPoints       string `json:"referralPoints"`
	TradeRewardPoints    string `json:"tradeRewardPoints"`
	ReferralRewardPoints string `json:"referralRewardPoints"`
	TradeEvents          int    `json:"tradeEvents"`
	ReferralEvents       int    `json:"referralEvents"`
}

type PointLedgerItem struct {
	ProjectAddress string `json:"projectAddress"`
	SourceType     string `json:"sourceType"`
	SourceTxHash   string `json:"sourceTxHash"`
	Points         string `json:"points"`
	ReferrerPoints string `json:"referrerPoints"`
	CreatedAt      string `json:"createdAt"`
}
