package models

import "time"

// ProjectGraylist 项目灰名单/黑名单记录
type ProjectGraylist struct {
	ID             int64     `json:"id"`
	ProjectAddress string    `json:"projectAddress"`
	Level          string    `json:"level"` // gray / black
	Reason         string    `json:"reason"`
	JudgmentRule   string    `json:"judgmentRule"` // 判定规则，公开透明
	AddedBy        string    `json:"addedBy"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

// GraylistUpsertRequest 灰名单添加/更新请求
type GraylistUpsertRequest struct {
	ProjectAddress string `json:"projectAddress"`
	Level          string `json:"level"` // gray / black
	Reason         string `json:"reason"`
	JudgmentRule   string `json:"judgmentRule"`
}

// ConfigAuditLog 配置变更审计日志
type ConfigAuditLog struct {
	ID              int64     `json:"id"`
	ParamKey        string    `json:"paramKey"`
	OldValue        string    `json:"oldValue"`
	NewValue        string    `json:"newValue"`
	OperatorAddress string    `json:"operatorAddress"`
	CreatedAt       time.Time `json:"createdAt"`
}

// GraduationAnnouncement 毕业预告记录
type GraduationAnnouncement struct {
	ID              int64      `json:"id"`
	ProjectAddress  string     `json:"projectAddress"`
	AnnounceTxHash  string     `json:"announceTxHash"`
	AnnounceTime    time.Time  `json:"announceTime"`
	ExecutableAt    *time.Time `json:"executableAt"`
	RollingVolume   string     `json:"rollingVolume"`
	TurnoverRateBps uint64     `json:"turnoverRateBps"`
	ExecuteTxHash   *string    `json:"executeTxHash"`
	ExecuteTime     *time.Time `json:"executeTime"`
	GraduationPrice *string    `json:"graduationPrice"`
	RCashMigrated   *string    `json:"rCashMigrated"`
	GraduatedPoolID *string    `json:"graduatedPoolId"`
	PledgedBurned   string     `json:"pledgedBurned"`
	Status          string     `json:"status"` // announced / executed / cancelled
	CreatedAt       time.Time  `json:"createdAt"`
}

type ExternalPoolPosition struct {
	ProjectAddress string    `json:"projectAddress"`
	AdapterAddress string    `json:"adapterAddress"`
	PoolID         string    `json:"poolId"`
	TokenID        string    `json:"tokenId"`
	StableAmount   string    `json:"stableAmount"`
	StableUsed     string    `json:"stableUsed"`
	StableDust     string    `json:"stableDust"`
	SqrtPriceX96   string    `json:"sqrtPriceX96"`
	TickLower      int32     `json:"tickLower"`
	TickUpper      int32     `json:"tickUpper"`
	TxHash         string    `json:"txHash"`
	BlockNumber    uint64    `json:"blockNumber"`
	BlockTime      time.Time `json:"blockTime"`
}

// LPFeeDistribution LP手续费分配记录
type LPFeeDistribution struct {
	ID             int64     `json:"id"`
	ProjectAddress string    `json:"projectAddress"`
	TxHash         string    `json:"txHash"`
	Stable         string    `json:"stableAmount"`
	Token          string    `json:"tokenAmount"`
	NodeShare      string    `json:"nodeShare"`
	CreatorShare   string    `json:"creatorShare"`
	PlatformShare  string    `json:"platformShare"`
	BlockNumber    uint64    `json:"blockNumber"`
	BlockTime      time.Time `json:"blockTime"`
}
