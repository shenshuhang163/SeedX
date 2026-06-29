package models

import "time"

// Badge 成就徽章定义
type Badge struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Icon        string `json:"icon"`
	Category    string `json:"category"` // trade/social/hold/governance
	Threshold   int64  `json:"threshold"`
}

// UserBadge 用户获得的徽章
type UserBadge struct {
	BadgeID     string    `json:"badgeId"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	Icon        string    `json:"icon"`
	EarnedAt    time.Time `json:"earnedAt"`
	Progress    int64     `json:"progress"`
	Threshold   int64     `json:"threshold"`
}

// BadgeProgress 用户徽章进度
type BadgeProgress struct {
	BadgeID   string `json:"badgeId"`
	Name      string `json:"name"`
	Icon      string `json:"icon"`
	Progress  int64  `json:"progress"`
	Threshold int64  `json:"threshold"`
	Earned    bool   `json:"earned"`
}

// UserBadgeResponse 用户徽章响应
type UserBadgeResponse struct {
	Address     string          `json:"address"`
	Badges      []BadgeProgress `json:"badges"`
	Earned      []UserBadge     `json:"earned"`
	TotalEarned int             `json:"totalEarned"`
	TotalBadges int             `json:"totalBadges"`
}

// AllBadges 返回所有可用徽章
func AllBadges() []Badge {
	return []Badge{
		// 交易类
		{ID: "first_trade", Name: "首笔交易", Description: "完成第一笔买入或卖出", Icon: "🎯", Category: "trade", Threshold: 1},
		{ID: "trader_10", Name: "活跃交易者", Description: "完成10笔交易", Icon: "📊", Category: "trade", Threshold: 10},
		{ID: "trader_100", Name: "资深交易者", Description: "完成100笔交易", Icon: "🏆", Category: "trade", Threshold: 100},
		{ID: "whale", Name: "巨鲸", Description: "单笔交易超过1000 Stable", Icon: "🐋", Category: "trade", Threshold: 1000},
		{ID: "diamond_hands", Name: "钻石手", Description: "持有Token超过30天不卖出", Icon: "💎", Category: "hold", Threshold: 30},

		// 社交类
		{ID: "first_referral", Name: "首次推荐", Description: "成功推荐1位好友", Icon: "🤝", Category: "social", Threshold: 1},
		{ID: "referral_5", Name: "推荐达人", Description: "成功推荐5位好友", Icon: "⭐", Category: "social", Threshold: 5},
		{ID: "referral_20", Name: "推荐之王", Description: "成功推荐20位好友", Icon: "👑", Category: "social", Threshold: 20},
		{ID: "social_butterfly", Name: "社交蝴蝶", Description: "获得100推荐积分", Icon: "🦋", Category: "social", Threshold: 100},

		// 持仓类
		{ID: "node_holder", Name: "节点持有者", Description: "认购至少1个节点", Icon: "🔌", Category: "hold", Threshold: 1},
		{ID: "staker", Name: "质押者", Description: "首次质押加仓", Icon: "🔒", Category: "hold", Threshold: 1},
		{ID: "pledge_1000", Name: "大额质押者", Description: "质押金额超过1000 Stable", Icon: "🏦", Category: "hold", Threshold: 1000},

		// 治理类
		{ID: "voter", Name: "投票者", Description: "参与首次治理投票", Icon: "🗳️", Category: "governance", Threshold: 1},
		{ID: "proposer", Name: "提案者", Description: "创建首个治理提案", Icon: "📜", Category: "governance", Threshold: 1},
		{ID: "governance_5", Name: "治理参与者", Description: "参与5次投票", Icon: "🏛️", Category: "governance", Threshold: 5},

		// 里程碑类
		{ID: "early_adopter", Name: "早期采用者", Description: "在项目创建后7天内参与", Icon: "🚀", Category: "milestone", Threshold: 7},
		{ID: "graduation_witness", Name: "毕业见证者", Description: "见证项目毕业", Icon: "🎓", Category: "milestone", Threshold: 1},
	}
}
