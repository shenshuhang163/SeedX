package models

import (
	"encoding/json"
	"errors"
	"strconv"
	"strings"
)

// NormalizeManagedLogoURL keeps locally uploaded logos portable across domain changes.
func NormalizeManagedLogoURL(value string) string {
	value = strings.TrimSpace(value)
	for _, origin := range []string{
		"https://seedx.cc",
		"https://www.seedx.cc",
		"https://47.236.43.234",
		"http://47.236.43.234",
	} {
		prefix := origin + "/uploads/logos/"
		if strings.HasPrefix(value, prefix) {
			return "/uploads/logos/" + strings.TrimPrefix(value, prefix)
		}
	}
	return value
}

type FlexibleUint64 uint64

func (v *FlexibleUint64) UnmarshalJSON(data []byte) error {
	raw := strings.TrimSpace(string(data))
	if raw == "" || raw == "null" {
		*v = 0
		return nil
	}
	if len(raw) >= 2 && raw[0] == '"' && raw[len(raw)-1] == '"' {
		var text string
		if err := json.Unmarshal(data, &text); err != nil {
			return err
		}
		text = strings.TrimSpace(text)
		if text == "" {
			*v = 0
			return nil
		}
		parsed, err := strconv.ParseUint(text, 10, 64)
		if err != nil {
			return errors.New("must be an unsigned integer string")
		}
		*v = FlexibleUint64(parsed)
		return nil
	}
	parsed, err := strconv.ParseUint(raw, 10, 64)
	if err != nil {
		return errors.New("must be an unsigned integer")
	}
	*v = FlexibleUint64(parsed)
	return nil
}

type ProjectPreviewRequest struct {
	TokenName          string `json:"tokenName"`
	TokenSymbol        string `json:"tokenSymbol"`
	LogoURL            string `json:"logoUrl"`
	Website            string `json:"website"`
	Twitter            string `json:"twitter"`
	Telegram           string `json:"telegram"`
	Description        string `json:"description"`
	ScaleTier          string `json:"scaleTier"`
	NodeCount          int64  `json:"nodeCount"`
	NodePrice          string `json:"nodePrice"`
	MaxNodesPerAddress int64  `json:"maxNodesPerAddress"`
	MinSingleBuy       string `json:"minSingleBuy"`
	FeeNodeBps         uint16 `json:"feeNodeBps"`
	FeeIssuerBps       uint16 `json:"feeIssuerBps"`
	TaxNodeBps         uint16 `json:"taxNodeBps"`
	TaxIssuerBps       uint16 `json:"taxIssuerBps"`
	AltTokenAddress    string `json:"altTokenAddress"`
	AltTokenPerNode    string `json:"altTokenPerNode"`
}

type ScaleTierSnapshot struct {
	ScaleTier                    string `json:"scaleTier"`
	TierName                     string `json:"tierName"`
	Version                      uint64 `json:"version"`
	CurveTableAddress            string `json:"curveTableAddress"`
	GraduationAdapter            string `json:"graduationAdapter"`
	FOpen                        string `json:"fOpen"`
	MinNodeCount                 string `json:"minNodeCount"`
	DefaultNodeCount             string `json:"defaultNodeCount"`
	MaxNodeCount                 string `json:"maxNodeCount"`
	MinNodePrice                 string `json:"minNodePrice"`
	DefaultNodePrice             string `json:"defaultNodePrice"`
	MaxNodePrice                 string `json:"maxNodePrice"`
	NodeSaleDuration             uint64 `json:"nodeSaleDuration"`
	NodeVestingCliffDuration     uint64 `json:"nodeVestingCliffDuration"`
	NodeVestingTotalDuration     uint64 `json:"nodeVestingTotalDuration"`
	GovernanceVotingPeriod       uint64 `json:"governanceVotingPeriod"`
	GovernanceTimelock           uint64 `json:"governanceTimelock"`
	GraduationMinTradingDuration uint64 `json:"graduationMinTradingDuration"`
	GraduationNotice             uint64 `json:"graduationNotice"`
	GraduationVolumeWindow       uint64 `json:"graduationVolumeWindow"`
	GraduationTurnoverBps        uint64 `json:"graduationTurnoverThresholdBps"`
	CurveParamsHash              string `json:"curveParamsHash"`
	CurvePointsHash              string `json:"curvePointsHash"`
	CurveCodeHash                string `json:"curveCodeHash"`
	CurveRuntimeCodeHash         string `json:"curveRuntimeCodeHash"`
	CurveFactoryCreated          bool   `json:"curveFactoryCreated"`
	CurveRegistered              bool   `json:"curveRegistered"`
	CurveProductionTable         bool   `json:"curveProductionTable"`
	CurveFinalized               bool   `json:"curveFinalized"`
	CurveModel                   string `json:"curveModel"`
	CurvePointCount              uint64 `json:"curvePointCount"`
	CurveX1                      string `json:"curveX1"`
	CurveX2                      string `json:"curveX2"`
	CurveReferenceSupply         string `json:"curveReferenceSupply"`
	CurveReferencePrice          string `json:"curveReferencePrice"`
	BuyFeeRatePPM                uint64 `json:"buyFeeRatePpm"`
	SellFeeRatePPM               uint64 `json:"sellFeeRatePpm"`
	ProfitTaxRatePPM             uint64 `json:"profitTaxRatePpm"`
	FeeFloorBps                  uint16 `json:"feeFloorBps"`
	FeeNodeBps                   uint16 `json:"feeNodeBps"`
	FeeIssuerBps                 uint16 `json:"feeIssuerBps"`
	FeePlatformBps               uint16 `json:"feePlatformBps"`
	TaxFloorBps                  uint16 `json:"taxFloorBps"`
	TaxNodeBps                   uint16 `json:"taxNodeBps"`
	TaxIssuerBps                 uint16 `json:"taxIssuerBps"`
	TaxPlatformBps               uint16 `json:"taxPlatformBps"`
	EconomicRatesMutable         bool   `json:"economicRatesMutable"`
	EconomicPolicyMutable        bool   `json:"economicPolicyMutable"`
	EconomicPolicyScope          string `json:"economicPolicyScope"`
	FloorShareMutable            bool   `json:"floorShareMutable"`
	PlatformShareMutable         bool   `json:"platformShareMutable"`
	DistributionPolicyMutable    bool   `json:"distributionPolicyMutable"`
	DistributionPolicyScope      string `json:"distributionPolicyScope"`
	AllowedGovernanceParamIDs    []int  `json:"allowedGovernanceParamIds"`
	DependencyIntegrityVerified  bool   `json:"dependencyIntegrityVerified"`
	IntegritySnapshotBlock       uint64 `json:"integritySnapshotBlock"`
	Enabled                      bool   `json:"enabled"`
}

type ProjectionSummary struct {
	NodeCount                         string `json:"nodeCount"`
	NodePrice                         string `json:"nodePrice"`
	MaxNodesPerAddress                string `json:"maxNodesPerAddress"`
	NodeTargetStable                  string `json:"nodeTargetStable"`
	OpeningTotalSupply                string `json:"openingTotalSupply"`
	ShoulderMarketPrice               string `json:"shoulderMarketPrice"`
	ShoulderTotalSupply               string `json:"shoulderTotalSupply"`
	ShoulderAdditionalStable          string `json:"shoulderAdditionalStable"`
	ReferenceMarketPrice              string `json:"referenceMarketPrice"`
	ReferenceTotalSupply              string `json:"referenceTotalSupply"`
	ReferenceMarketCap                string `json:"referenceMarketCap"`
	ReferenceAdditionalStable         string `json:"referenceAdditionalStable"`
	ReferenceFloorPrice               string `json:"referenceFloorPrice"`
	ReferenceFloorPool                string `json:"referenceFloorPool"`
	ReferenceMarketPool               string `json:"referenceMarketPool"`
	ReferenceFloorToPriceRatio        string `json:"referenceFloorToPriceRatio"`
	ReferenceExternalStableWithPledge string `json:"referenceExternalStableWithPledge"`
	NodeTokenUnit                     string `json:"nodeTokenUnit"`
	NodeSupply                        string `json:"nodeSupply"`
	FloorPrice                        string `json:"floorPrice"`
	MinSingleBuy                      string `json:"minSingleBuy"`
	NodeSaleDuration                  uint64 `json:"nodeSaleDuration"`
	NodeVestingCliffDuration          uint64 `json:"nodeVestingCliffDuration"`
	NodeVestingTotalDuration          uint64 `json:"nodeVestingTotalDuration"`
	CurveSnapshotBlock                uint64 `json:"curveSnapshotBlock"`
	CurveTableVerified                bool   `json:"curveTableVerified"`
	ProjectionModel                   string `json:"projectionModel"`
}

type AltTokenConfigSnapshot struct {
	Enabled          bool   `json:"enabled"`
	Address          string `json:"address"`
	Symbol           string `json:"symbol"`
	Decimals         uint8  `json:"decimals"`
	AmountPerNode    string `json:"amountPerNode"`
	AmountPerNodeWei string `json:"amountPerNodeWei"`
}

type NormalizedProjectConfig struct {
	TokenName                 string                 `json:"tokenName"`
	TokenSymbol               string                 `json:"tokenSymbol"`
	ScaleTier                 string                 `json:"scaleTier"`
	NodeCount                 int64                  `json:"nodeCount"`
	NodePrice                 string                 `json:"nodePrice"`
	MaxNodesPerAddress        int64                  `json:"maxNodesPerAddress"`
	BuyFeeRatePPM             uint64                 `json:"buyFeeRatePpm"`
	SellFeeRatePPM            uint64                 `json:"sellFeeRatePpm"`
	ProfitTaxRatePPM          uint64                 `json:"profitTaxRatePpm"`
	MinSingleBuy              string                 `json:"minSingleBuy"`
	FeeFloorBps               uint16                 `json:"feeFloorBps"`
	FeeNodeBps                uint16                 `json:"feeNodeBps"`
	FeeIssuerBps              uint16                 `json:"feeIssuerBps"`
	FeePlatformBps            uint16                 `json:"feePlatformBps"`
	TaxFloorBps               uint16                 `json:"taxFloorBps"`
	TaxNodeBps                uint16                 `json:"taxNodeBps"`
	TaxIssuerBps              uint16                 `json:"taxIssuerBps"`
	TaxPlatformBps            uint16                 `json:"taxPlatformBps"`
	EconomicRatesMutable      bool                   `json:"economicRatesMutable"`
	EconomicPolicyMutable     bool                   `json:"economicPolicyMutable"`
	EconomicPolicyScope       string                 `json:"economicPolicyScope"`
	FloorShareMutable         bool                   `json:"floorShareMutable"`
	PlatformShareMutable      bool                   `json:"platformShareMutable"`
	DistributionPolicyMutable bool                   `json:"distributionPolicyMutable"`
	DistributionPolicyScope   string                 `json:"distributionPolicyScope"`
	AllowedGovernanceParamIDs []int                  `json:"allowedGovernanceParamIds"`
	AltToken                  AltTokenConfigSnapshot `json:"altToken"`
}

type ProjectPreviewResponse struct {
	Valid             bool                    `json:"valid"`
	SymbolAvailable   bool                    `json:"symbolAvailable"`
	Warnings          []string                `json:"warnings"`
	NormalizedConfig  NormalizedProjectConfig `json:"normalizedConfig"`
	ScaleTierSnapshot ScaleTierSnapshot       `json:"scaleTierSnapshot"`
	Projection        ProjectionSummary       `json:"projection"`
}

type CreateTxParamsRequest struct {
	ProjectPreviewRequest
}

type CreateTxParamsResponse struct {
	Target              string                  `json:"target"`
	Method              string                  `json:"method"`
	Value               string                  `json:"value"`
	ChainID             int64                   `json:"chainId"`
	Calldata            string                  `json:"calldata"`
	Args                map[string]string       `json:"args"`
	MaxCreationFee      string                  `json:"maxCreationFee"`
	MaxCreationFeeWei   string                  `json:"maxCreationFeeWei"`
	ExpectedTierVersion uint64                  `json:"expectedTierVersion"`
	Deadline            uint64                  `json:"deadline"`
	NormalizedConfig    NormalizedProjectConfig `json:"normalizedConfig"`
	ScaleTierSnapshot   ScaleTierSnapshot       `json:"scaleTierSnapshot"`
	RequiredApprovals   []RequiredApproval      `json:"requiredApprovals"`
	BalanceChecks       []BalanceCheck          `json:"balanceChecks"`
	Warnings            []string                `json:"warnings"`
	SnapshotBlock       uint64                  `json:"snapshotBlock"`
	Preflight           TxPreflight             `json:"preflight"`
}

type ProjectActionTxParamsRequest struct {
	Action      string         `json:"action"`
	NodeAmount  int64          `json:"nodeAmount"`
	CashIn      string         `json:"cashIn"`
	TokenIn     string         `json:"tokenIn"`
	PledgeToken string         `json:"pledgeToken"`
	BuyToken    string         `json:"buyToken"`
	MaxUserPay  string         `json:"maxUserPay"`
	TokenAmount string         `json:"tokenAmount"`
	MinTokenOut string         `json:"minTokenOut"`
	MinCashOut  string         `json:"minCashOut"`
	ProposalID  FlexibleUint64 `json:"proposalId"`
	Support     bool           `json:"support"`
	ParamID     uint8          `json:"paramId"`
	NewValue    string         `json:"newValue"`
}

type ProjectActionTxParamsResponse struct {
	Target            string               `json:"target"`
	Method            string               `json:"method"`
	Value             string               `json:"value"`
	ChainID           int64                `json:"chainId"`
	Calldata          string               `json:"calldata"`
	Args              map[string]string    `json:"args"`
	RequiredApprovals []RequiredApproval   `json:"requiredApprovals"`
	BalanceChecks     []BalanceCheck       `json:"balanceChecks"`
	Warnings          []string             `json:"warnings"`
	SnapshotBlock     uint64               `json:"snapshotBlock"`
	Preflight         TxPreflight          `json:"preflight"`
	CollectPreview    *LPFeeCollectPreview `json:"collectPreview,omitempty"`
}

// LPFeeCollectPreview is the exact adapter collectFees result simulated at SnapshotBlock.
type LPFeeCollectPreview struct {
	CanCollect           bool   `json:"canCollect"`
	StableFees           string `json:"stableFees"`
	StableFeesWei        string `json:"stableFeesWei"`
	TokenFees            string `json:"tokenFees"`
	TokenFeesWei         string `json:"tokenFeesWei"`
	StableTokenAddress   string `json:"stableTokenAddress"`
	StableTokenSymbol    string `json:"stableTokenSymbol"`
	StableTokenDecimals  uint8  `json:"stableTokenDecimals"`
	ProjectTokenAddress  string `json:"projectTokenAddress"`
	ProjectTokenSymbol   string `json:"projectTokenSymbol"`
	ProjectTokenDecimals uint8  `json:"projectTokenDecimals"`
	SnapshotBlock        uint64 `json:"snapshotBlock"`
	DataSource           string `json:"dataSource"`
	UnavailableReason    string `json:"unavailableReason,omitempty"`
}

type RequiredApproval struct {
	TokenAddress        string `json:"tokenAddress"`
	TokenSymbol         string `json:"tokenSymbol"`
	TokenDecimals       uint8  `json:"tokenDecimals"`
	Spender             string `json:"spender"`
	Amount              string `json:"amount"`
	AmountWei           string `json:"amountWei"`
	CurrentAllowanceWei string `json:"currentAllowanceWei"`
	ApprovalRequired    bool   `json:"approvalRequired"`
	Reason              string `json:"reason"`
}

type BalanceCheck struct {
	TokenAddress      string `json:"tokenAddress"`
	TokenSymbol       string `json:"tokenSymbol"`
	TokenDecimals     uint8  `json:"tokenDecimals"`
	Owner             string `json:"owner,omitempty"`
	Amount            string `json:"amount"`
	AmountWei         string `json:"amountWei"`
	CurrentBalanceWei string `json:"currentBalanceWei"`
	Sufficient        bool   `json:"sufficient"`
	ShortfallWei      string `json:"shortfallWei"`
	Reason            string `json:"reason"`
}

type TxPreflight struct {
	ReadyToSubmit           bool   `json:"readyToSubmit"`
	WalletType              string `json:"walletType"`
	ApprovalsComplete       bool   `json:"approvalsComplete"`
	SimulationStatus        string `json:"simulationStatus"`
	ReasonCode              string `json:"reasonCode"`
	Reason                  string `json:"reason"`
	NextAction              string `json:"nextAction"`
	EstimatedGas            string `json:"estimatedGas"`
	NativeBalanceWei        string `json:"nativeBalanceWei"`
	EstimatedGasCostWei     string `json:"estimatedGasCostWei"`
	NativeBalanceSufficient bool   `json:"nativeBalanceSufficient"`
}

type ProjectListItem struct {
	ProjectAddress          string `json:"projectAddress"`
	TokenName               string `json:"tokenName"`
	TokenSymbol             string `json:"tokenSymbol"`
	IssuerAddress           string `json:"issuerAddress"`
	ScaleTier               string `json:"scaleTier"`
	State                   string `json:"state"`
	CurrentPrice            string `json:"currentPrice"`
	MarketPrice             string `json:"marketPrice"`
	MarketPriceSource       string `json:"marketPriceSource"`
	FloorPrice              string `json:"floorPrice"`
	CurrentSupply           string `json:"currentSupply"`
	LockedSupply            string `json:"lockedSupply"`
	NodeFundraiseStable     string `json:"nodeFundraiseStable"`
	CirculatingMarketCap    string `json:"circulatingMarketCap"`
	LockedMarketCap         string `json:"lockedMarketCap"`
	TotalMarketCap          string `json:"totalMarketCap"`
	MarketCap               string `json:"marketCap"`
	CirculatingMarketCapPct string `json:"circulatingMarketCapPct"`
	LockedMarketCapPct      string `json:"lockedMarketCapPct"`
	FDV                     string `json:"fdv"`
	NodeSold                int64  `json:"nodeSold"`
	NodeCount               int64  `json:"nodeCount"`
	NodeProgressPct         string `json:"nodeProgressPct"`
	CreatedAt               string `json:"createdAt"`
	UpdatedAt               string `json:"updatedAt"`
	CurveNodeCount          int    `json:"curveNodeCount"`
	CurveCurrentSupply      string `json:"curveCurrentSupply"`
	CurveCurrentPrice       string `json:"curveCurrentPrice"`
	LogoURL                 string `json:"logoUrl"`
	Website                 string `json:"website"`
	Twitter                 string `json:"twitter"`
	Telegram                string `json:"telegram"`
}

type ProjectListResponse struct {
	Items  []ProjectListItem `json:"items"`
	Total  uint64            `json:"total"`
	Limit  int               `json:"limit"`
	Offset int               `json:"offset"`
	PaginationMeta
}

type ProjectDetail struct {
	ProjectAddress     string              `json:"projectAddress"`
	TokenName          string              `json:"tokenName"`
	TokenSymbol        string              `json:"tokenSymbol"`
	IssuerAddress      string              `json:"issuerAddress"`
	ScaleTier          string              `json:"scaleTier"`
	State              string              `json:"state"`
	Description        string              `json:"description"`
	PlatformPayoutAddr string              `json:"platformPayoutAddr"`
	AltTokenAddress    string              `json:"altTokenAddress"`
	AltTokenPerNode    string              `json:"altTokenPerNode"`
	AltTokenDecimals   uint8               `json:"altTokenDecimals"`
	NodeCount          int64               `json:"nodeCount"`
	NodeSold           int64               `json:"nodeSold"`
	NodePriceStable    string              `json:"nodePriceStable"`
	MaxNodesPerAddress int64               `json:"maxNodesPerAddress"`
	BuyFeeRate         string              `json:"buyFeeRate"`
	SellFeeRate        string              `json:"sellFeeRate"`
	ProfitTaxRate      string              `json:"profitTaxRate"`
	MinSingleBuyStable string              `json:"minSingleBuyStable"`
	CreatedAt          string              `json:"createdAt"`
	LogoURL            string              `json:"logoUrl"`
	Website            string              `json:"website"`
	Twitter            string              `json:"twitter"`
	Telegram           string              `json:"telegram"`
	Metrics            ProjectMetrics      `json:"metrics"`
	OnChainState       OnChainProjectState `json:"onChainState"`
	UserPosition       *UserPosition       `json:"userPosition,omitempty"`
	ScaleTierSnapshot  ScaleTierSnapshot   `json:"scaleTierSnapshot"`
}

type ProjectMetrics struct {
	ProjectAddress           string `json:"projectAddress"`
	CurrentPrice             string `json:"currentPrice"`
	MarketPrice              string `json:"marketPrice"`
	MarketPriceSource        string `json:"marketPriceSource"`
	MarketPriceLive          bool   `json:"marketPriceLive"`
	MarketPriceSnapshotBlock uint64 `json:"marketPriceSnapshotBlock"`
	FloorPrice               string `json:"floorPrice"`
	SupplyTotal              string `json:"supplyTotal"`
	SupplyUserTotal          string `json:"supplyUserTotal"`
	SupplyNode               string `json:"supplyNode"`
	SupplyPledged            string `json:"supplyPledged"`
	LockedSupply             string `json:"lockedSupply"`
	FloorPool                string `json:"floorPool"`
	MarketPool               string `json:"marketPool"`
	ReserveCash              string `json:"reserveCash"`
	CirculatingMarketCap     string `json:"circulatingMarketCap"`
	LockedMarketCap          string `json:"lockedMarketCap"`
	TotalMarketCap           string `json:"totalMarketCap"`
	MarketCap                string `json:"marketCap"`
	CirculatingMarketCapPct  string `json:"circulatingMarketCapPct"`
	LockedMarketCapPct       string `json:"lockedMarketCapPct"`
	FDV                      string `json:"fdv"`
	NodeSold                 int64  `json:"nodeSold"`
	NodeCount                int64  `json:"nodeCount"`
	NodeProgressPct          string `json:"nodeProgressPct"`
	AvailableReserve         string `json:"availableReserve"`
	RedeemableValue          string `json:"redeemableValue"`
	FloorCoverageRatio       string `json:"floorCoverageRatio"`
	MaxSafeFloor             string `json:"maxSafeFloor"`
	IsFloorSolvent           bool   `json:"isFloorSolvent"`
	LastUpdatedAt            string `json:"lastUpdatedAt"`
}

type UserPosition struct {
	Address                string `json:"address"`
	TokenBalance           string `json:"tokenBalance"`
	ZeroCostBalance        string `json:"zeroCostBalance"`
	CostBasisStable        string `json:"costBasisStable"`
	NodeTokenAmount        string `json:"nodeTokenAmount"`
	NodeLockedTotal        string `json:"nodeLockedTotal"`
	UnreleasedNodeToken    string `json:"unreleasedNodeToken"`
	NodeReleaseProgressPct string `json:"nodeReleaseProgressPct"`
	NodeStartedAt          string `json:"nodeStartedAt"`
	VotingPower            string `json:"votingPower"`
	IsFullNode             bool   `json:"isFullNode"`
	NodeCount              int64  `json:"nodeCount"`
	PledgedAmount          string `json:"pledgedAmount"`
	PledgeDebtStable       string `json:"pledgeDebtStable"`
	PledgeCostBasisStable  string `json:"pledgeCostBasisStable"`
	ClaimableFeeStable     string `json:"claimableFeeStable"`
	ClaimableTaxStable     string `json:"claimableTaxStable"`
	ClaimableUnlockedToken string `json:"claimableUnlockedToken"`
	ClaimableAltToken      string `json:"claimableAltToken"`
	AltTokenLocked         string `json:"altTokenLocked"`
	AltTokenClaimed        string `json:"altTokenClaimed"`
	NodeCostBasisTotal     string `json:"nodeCostBasisTotal"`
	NodeCostBasisClaimed   string `json:"nodeCostBasisClaimed"`
	Points                 string `json:"points"`
	ReferrerAddress        string `json:"referrerAddress"`
}

type UserPortfolioSummary struct {
	Address                     string          `json:"address"`
	ProjectCount                int             `json:"projectCount"`
	TotalBalance                string          `json:"totalBalance"`
	TotalCostBasis              string          `json:"totalCostBasis"`
	TotalNodeCount              int64           `json:"totalNodeCount"`
	TotalVotingPower            string          `json:"totalVotingPower"`
	TotalPledged                string          `json:"totalPledged"`
	TotalDebtStable             string          `json:"totalDebtStable"`
	TotalPledgeCostBasisStable  string          `json:"totalPledgeCostBasisStable"`
	TotalClaimable              string          `json:"totalClaimableStable"`
	TotalClaimableFeesStable    string          `json:"totalClaimableFeesStable"`
	TotalClaimableTaxesStable   string          `json:"totalClaimableTaxesStable"`
	TotalClaimableUnlockedToken string          `json:"totalClaimableUnlockedToken"`
	TotalAltClaimable           string          `json:"totalAltClaimable"`
	Positions                   []PortfolioItem `json:"positions"`
}

type CreatedProjectItem struct {
	ProjectAddress               string `json:"projectAddress"`
	TokenName                    string `json:"tokenName"`
	TokenSymbol                  string `json:"tokenSymbol"`
	State                        string `json:"state"`
	ScaleTier                    string `json:"scaleTier"`
	LogoURL                      string `json:"logoUrl"`
	CreatedAt                    string `json:"createdAt"`
	UpdatedAt                    string `json:"updatedAt"`
	CurrentPrice                 string `json:"currentPrice"`
	FloorPrice                   string `json:"floorPrice"`
	CurrentSupply                string `json:"currentSupply"`
	NodeSold                     int64  `json:"nodeSold"`
	NodeCount                    int64  `json:"nodeCount"`
	NodeProgressPct              string `json:"nodeProgressPct"`
	ClaimableFeeStable           string `json:"claimableFeeStable"`
	ClaimableTaxStable           string `json:"claimableTaxStable"`
	ClaimableTotalStable         string `json:"claimableTotalStable"`
	ClaimedFeeStable             string `json:"claimedFeeStable"`
	ClaimedTaxStable             string `json:"claimedTaxStable"`
	ClaimedTotalStable           string `json:"claimedTotalStable"`
	TotalEarnedFeeStable         string `json:"totalEarnedFeeStable"`
	TotalEarnedTaxStable         string `json:"totalEarnedTaxStable"`
	TotalEarnedStable            string `json:"totalEarnedStable"`
	TotalCreatorLPFeeDistributed string `json:"totalCreatorLpFeeDistributedStable"`
}

type CreatedProjectsSummary struct {
	Address                            string               `json:"address"`
	ProjectCount                       int                  `json:"projectCount"`
	TotalClaimableFeeStable            string               `json:"totalClaimableFeeStable"`
	TotalClaimableTaxStable            string               `json:"totalClaimableTaxStable"`
	TotalClaimableStable               string               `json:"totalClaimableStable"`
	TotalClaimedFeeStable              string               `json:"totalClaimedFeeStable"`
	TotalClaimedTaxStable              string               `json:"totalClaimedTaxStable"`
	TotalClaimedStable                 string               `json:"totalClaimedStable"`
	TotalEarnedFeeStable               string               `json:"totalEarnedFeeStable"`
	TotalEarnedTaxStable               string               `json:"totalEarnedTaxStable"`
	TotalEarnedStable                  string               `json:"totalEarnedStable"`
	TotalCreatorLPFeeDistributedStable string               `json:"totalCreatorLpFeeDistributedStable"`
	Items                              []CreatedProjectItem `json:"items"`
	Total                              uint64               `json:"total"`
	Limit                              int                  `json:"limit"`
	Offset                             int                  `json:"offset"`
	PaginationMeta
}

type UserBusinessSummary struct {
	Address       string                `json:"address"`
	Member        *MemberSummary        `json:"member,omitempty"`
	Portfolio     *UserPortfolioSummary `json:"portfolio"`
	Transactions  []UserTransactionItem `json:"transactions"`
	Notifications []NotificationItem    `json:"notifications"`
	DataSource    string                `json:"dataSource"`
	Indexing      ProjectIndexingStatus `json:"indexing"`
}

type PortfolioItem struct {
	ProjectAddress         string `json:"projectAddress"`
	TokenName              string `json:"tokenName"`
	TokenSymbol            string `json:"tokenSymbol"`
	State                  string `json:"state"`
	UpdatedAt              string `json:"updatedAt"`
	TokenBalance           string `json:"tokenBalance"`
	CostBasisStable        string `json:"costBasisStable"`
	NodeTokenAmount        string `json:"nodeTokenAmount"`
	NodeLockedTotal        string `json:"nodeLockedTotal"`
	UnreleasedNodeToken    string `json:"unreleasedNodeToken"`
	NodeReleaseProgressPct string `json:"nodeReleaseProgressPct"`
	NodeStartedAt          string `json:"nodeStartedAt"`
	VotingPower            string `json:"votingPower"`
	IsFullNode             bool   `json:"isFullNode"`
	NodeCount              int64  `json:"nodeCount"`
	PledgedAmount          string `json:"pledgedAmount"`
	PledgeDebtStable       string `json:"pledgeDebtStable"`
	PledgeCostBasisStable  string `json:"pledgeCostBasisStable"`
	ClaimableFeeStable     string `json:"claimableFeeStable"`
	ClaimableTaxStable     string `json:"claimableTaxStable"`
	ClaimableUnlockedToken string `json:"claimableUnlockedToken"`
	ClaimableAltToken      string `json:"claimableAltToken"`
	AltTokenLocked         string `json:"altTokenLocked"`
	AltTokenClaimed        string `json:"altTokenClaimed"`
	NodeCostBasisTotal     string `json:"nodeCostBasisTotal"`
	NodeCostBasisClaimed   string `json:"nodeCostBasisClaimed"`
}

type ProjectHistoryItem struct {
	EventType    string `json:"eventType"`
	TxHash       string `json:"txHash"`
	BlockNumber  uint64 `json:"blockNumber"`
	BlockTime    string `json:"blockTime"`
	ActorAddress string `json:"actorAddress"`
	Summary      string `json:"summary"`
	AmountStable string `json:"amountStable,omitempty"`
	AmountToken  string `json:"amountToken,omitempty"`
	Price        string `json:"price,omitempty"`
	PriceSource  string `json:"priceSource,omitempty"`
}

// ProjectHistoryQuery is applied identically to both the history count and
// the page query, keeping filtered pagination metadata accurate.
type ProjectHistoryQuery struct {
	EventTypes   []string
	ActorAddress string
	StartTime    string
	EndTime      string
	SortOrder    string
	Limit        int
	Offset       int
}

var projectHistoryEventTypes = []string{
	"AltTokenClaimed", "Approval", "Buy", "CostBasisUpdated", "CreationFeeUpdated",
	"CurveTableCommitmentRegistered", "CurveTableRegistered", "ExternalPoolMigrationCreated",
	"FeePolicyUpdated", "FeesClaimed", "FloorPoolReconciled", "FloorRatchet",
	"FloorRatchetSkipped", "RatchetThresholdUpdated", "GraduationAnnounced", "GraduationExecuted",
	"LaunchFailed", "LPFeeDistributed", "NativeReceived", "NodeLocked", "NodeSubscribed",
	"PlatformIncomeRecorded", "PledgeCreated", "ProductionCurveCreated", "ProfitTaxCharged",
	"ProjectCreated", "ProposalCreated", "ProposalExecuted", "ProposalTallied", "RefundClaimed",
	"ScaleTierUpdated", "ScaleTierVersionUpdated", "TierEconomicPolicyUpdated",
	"TierDistributionPolicyUpdated", "Sell", "SignerAdded", "SignerRemoved", "SignerReplaced",
	"TaxesClaimed", "ThresholdUpdated", "TradingStarted", "TransactionApproved",
	"TransactionExecuted", "TransactionSubmitted", "Transfer", "PlatformRevenueClaimProcessed",
	"PlatformRevenueBatchCompleted", "UniswapV4Graduated", "UnlockedClaimed", "Unpledged", "VoteCast",
}

// ParseProjectHistoryTypes accepts repeated or comma-separated type values.
// Empty or all means the complete raw event ledger; other values must be a
// known chain event type and are matched case-insensitively for client use.
func ParseProjectHistoryTypes(rawValues []string) ([]string, error) {
	values := make([]string, 0, len(rawValues))
	for _, raw := range rawValues {
		values = append(values, strings.Split(raw, ",")...)
	}

	types := make([]string, 0, len(values))
	seen := make(map[string]struct{})
	all := false
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		if strings.EqualFold(value, "all") {
			all = true
			continue
		}
		canonical := ""
		for _, candidate := range projectHistoryEventTypes {
			if strings.EqualFold(value, candidate) {
				canonical = candidate
				break
			}
		}
		if canonical == "" {
			return nil, errors.New("invalid type; use a ProjectHistoryItem eventType or all")
		}
		if _, exists := seen[canonical]; !exists {
			seen[canonical] = struct{}{}
			types = append(types, canonical)
		}
	}
	if all {
		if len(types) > 0 {
			return nil, errors.New("type all cannot be combined with specific event types")
		}
		return nil, nil
	}
	return types, nil
}

type PledgeHistoryItem struct {
	EventType        string `json:"eventType"`
	TxHash           string `json:"txHash"`
	BlockNumber      uint64 `json:"blockNumber"`
	BlockTime        string `json:"blockTime"`
	Address          string `json:"address"`
	TokenAmount      string `json:"tokenAmount"`
	BoughtToken      string `json:"boughtToken,omitempty"`
	FloorPrice       string `json:"floorPrice"`
	BorrowedStable   string `json:"borrowedStable,omitempty"`
	UserPayStable    string `json:"userPayStable,omitempty"`
	UnlockCostStable string `json:"unlockCostStable,omitempty"`
	Summary          string `json:"summary"`
}

type PledgeHistoryQuery struct {
	EventType  string
	EventTypes []string
	StartBlock uint64
	EndBlock   uint64
	StartTime  string
	EndTime    string
	SortOrder  string
	Limit      int
	Offset     int
}

func ParsePledgeHistoryTypes(rawValues []string) ([]string, error) {
	types, err := ParseProjectHistoryTypes(rawValues)
	if err != nil {
		return nil, err
	}
	for _, eventType := range types {
		if eventType != "PledgeCreated" && eventType != "Unpledged" {
			return nil, errors.New("eventType must be PledgeCreated or Unpledged")
		}
	}
	return types, nil
}

type GovernanceProposalItem struct {
	ProposalID          uint64               `json:"proposalId"`
	ProjectAddress      string               `json:"projectAddress"`
	ProposerAddress     string               `json:"proposerAddress"`
	Action              string               `json:"action"`
	ParamID             uint8                `json:"paramId"`
	ParamKey            string               `json:"paramKey"`
	ParamLabel          string               `json:"paramLabel"`
	ValueUnit           string               `json:"valueUnit"`
	OldValue            string               `json:"oldValue"`
	NewValue            string               `json:"newValue"`
	OldValueDisplay     string               `json:"oldValueDisplay"`
	NewValueDisplay     string               `json:"newValueDisplay"`
	ChangeSummary       string               `json:"changeSummary"`
	MetadataURI         string               `json:"metadataUri"`
	VoteStartTime       uint64               `json:"voteStartTime"`
	VoteEndTime         uint64               `json:"voteEndTime"`
	QueuedTime          uint64               `json:"queuedTime"`
	SnapshotVotingPower string               `json:"snapshotTotalVotingPower"`
	SnapshotNodeEpoch   uint64               `json:"snapshotNodeEpoch"`
	ForVotes            string               `json:"forVotes"`
	ForVotesDisplay     string               `json:"forVotesDisplay"`
	AgainstVotes        string               `json:"againstVotes"`
	AgainstVotesDisplay string               `json:"againstVotesDisplay"`
	Status              string               `json:"status"`
	CreatedTxHash       string               `json:"createdTxHash"`
	ExecutedTxHash      string               `json:"executedTxHash,omitempty"`
	CreatedAt           string               `json:"createdAt"`
	ExecutedAt          string               `json:"executedAt,omitempty"`
	Votes               []GovernanceVoteItem `json:"votes,omitempty"`
}

type GovernanceVoteItem struct {
	ProposalID     uint64 `json:"proposalId"`
	ProjectAddress string `json:"projectAddress"`
	VoterAddress   string `json:"voterAddress"`
	Support        bool   `json:"support"`
	Weight         string `json:"weight"`
	WeightDisplay  string `json:"weightDisplay"`
	TxHash         string `json:"txHash"`
	BlockNumber    uint64 `json:"blockNumber"`
	BlockTime      string `json:"blockTime"`
}

type ProjectGovernanceResponse struct {
	ProjectAddress string                   `json:"projectAddress"`
	ProposalCount  int                      `json:"proposalCount"`
	Items          []GovernanceProposalItem `json:"items"`
	Total          uint64                   `json:"total"`
	Limit          int                      `json:"limit"`
	Offset         int                      `json:"offset"`
	PaginationMeta
	NodeTokenUnit       string  `json:"nodeTokenUnit"`
	AllowedParamIDs     []uint8 `json:"allowedParamIds"`
	RecommendedParamIDs []uint8 `json:"recommendedParamIds"`
	UnavailableParamIDs []uint8 `json:"unavailableParamIds"`
}

type ProjectIndexingStatus struct {
	ProjectAddress     string `json:"projectAddress"`
	ChainID            int64  `json:"chainId"`
	Status             string `json:"status"`
	LastEventBlock     uint64 `json:"lastEventBlock"`
	LastEventAt        string `json:"lastEventAt"`
	LastSnapshotBlock  uint64 `json:"lastSnapshotBlock"`
	LastSnapshotAt     string `json:"lastSnapshotAt"`
	MetricsBlock       uint64 `json:"metricsBlock"`
	MetricsUpdatedAt   string `json:"metricsUpdatedAt"`
	ProjectCheckpoint  uint64 `json:"projectCheckpoint"`
	PlatformCheckpoint uint64 `json:"platformCheckpoint"`
	EventsIndexed      uint64 `json:"eventsIndexed"`
	UnappliedEventLag  uint64 `json:"unappliedEventLag"`
	SnapshotLag        uint64 `json:"snapshotLag"`
	CheckpointLag      uint64 `json:"checkpointLag"`
	NeedsReconcile     bool   `json:"needsReconcile"`
	RecommendedAction  string `json:"recommendedAction"`
	DataSource         string `json:"dataSource"`
}

type OnChainProjectState struct {
	ProjectAddress             string `json:"projectAddress"`
	ChainID                    int64  `json:"chainId"`
	BlockNumber                uint64 `json:"blockNumber"`
	ProjectState               string `json:"projectState"`
	Issuer                     string `json:"issuer"`
	PlatformPayout             string `json:"platformPayout"`
	StableToken                string `json:"stableToken"`
	StableTokenDecimals        uint8  `json:"stableTokenDecimals"`
	CurveTable                 string `json:"curveTable"`
	CurveParamsHash            string `json:"curveParamsHash"`
	AltToken                   string `json:"altToken"`
	AltTokenDecimals           uint8  `json:"altTokenDecimals"`
	AltTokenPerNode            string `json:"altTokenPerNode"`
	AltTokenPerNodeWei         string `json:"altTokenPerNodeWei"`
	CurrentPrice               string `json:"currentPrice"`
	MarketPrice                string `json:"marketPrice"`
	MarketPriceSource          string `json:"marketPriceSource"`
	MarketPriceLive            bool   `json:"marketPriceLive"`
	MarketPriceSnapshotBlock   uint64 `json:"marketPriceSnapshotBlock"`
	FloorPrice                 string `json:"floorPrice"`
	SupplyTotal                string `json:"supplyTotal"`
	SupplyUserTotal            string `json:"supplyUserTotal"`
	SupplyNode                 string `json:"supplyNode"`
	SupplyPledged              string `json:"supplyPledged"`
	TotalPledgeDebtStable      string `json:"totalPledgeDebtStable"`
	CurveSupply                string `json:"curveSupply"`
	FloorPool                  string `json:"floorPool"`
	MarketPool                 string `json:"marketPool"`
	ReserveCash                string `json:"reserveCash"`
	FloorAllocationBps         string `json:"floorAllocationBps"`
	RatchetThresholdBps        string `json:"ratchetThresholdBps"`
	RatchetThreshold           string `json:"ratchetThreshold"`
	BuyFeeRate                 string `json:"buyFeeRate"`
	SellFeeRate                string `json:"sellFeeRate"`
	ProfitTaxRate              string `json:"profitTaxRate"`
	MinSingleBuyStable         string `json:"minSingleBuyStable"`
	NodeSold                   uint64 `json:"nodeSold"`
	NodeCount                  uint64 `json:"nodeCount"`
	NodePriceStable            string `json:"nodePriceStable"`
	NodeTargetStable           string `json:"nodeTargetStable"`
	NodeTokenUnit              string `json:"nodeTokenUnit"`
	NodeSaleDeadline           uint64 `json:"nodeSaleDeadline"`
	PresaleLockStart           uint64 `json:"presaleLockStart"`
	NodeProgressPct            string `json:"nodeProgressPct"`
	TradingStartedAt           uint64 `json:"tradingStartedAt"`
	GraduationWindowVolume     string `json:"graduationWindowVolume"`
	MaxNodesPerAddress         uint64 `json:"maxNodesPerAddress"`
	NodeVestingCliffDuration   uint64 `json:"nodeVestingCliffDuration"`
	NodeVestingTotalDuration   uint64 `json:"nodeVestingTotalDuration"`
	GraduationAnnounceTime     uint64 `json:"graduationAnnounceTime"`
	GraduatedPoolID            string `json:"graduatedPoolId"`
	GraduationAdapter          string `json:"graduationAdapter"`
	GraduationHookOrLock       string `json:"graduationHookOrLock"`
	GraduatedAt                uint64 `json:"graduatedAt"`
	GraduationReserveThreshold string `json:"graduationReserveThreshold"`
	GraduationTradingDuration  uint64 `json:"graduationTradingDuration"`
	GraduationAnnounceDelay    uint64 `json:"graduationAnnounceDelay"`
	GraduationVolumeWindow     uint64 `json:"graduationVolumeWindow"`
	GraduationTurnoverBps      uint64 `json:"graduationTurnoverThresholdBps"`
	VotingPeriodDuration       uint64 `json:"votingPeriodDuration"`
	TimelockDelayDuration      uint64 `json:"timelockDelayDuration"`
	FeeFloorBps                string `json:"feeFloorBps"`
	FeeNodeBps                 string `json:"feeNodeBps"`
	FeeIssuerBps               string `json:"feeIssuerBps"`
	FeePlatformBps             string `json:"feePlatformBps"`
	TaxFloorBps                string `json:"taxFloorBps"`
	TaxNodeBps                 string `json:"taxNodeBps"`
	TaxIssuerBps               string `json:"taxIssuerBps"`
	TaxPlatformBps             string `json:"taxPlatformBps"`
	LPFeeNodeBps               string `json:"lpFeeNodeBps"`
	LPFeeCreatorBps            string `json:"lpFeeCreatorBps"`
	LPFeePlatformBps           string `json:"lpFeePlatformBps"`
	NextProposalID             uint64 `json:"nextProposalId"`
	NodeVotingEpoch            uint64 `json:"nodeVotingEpoch"`
	TotalVotingPower           string `json:"totalVotingPower"`
	LastSyncedAt               string `json:"lastSyncedAt"`
	DataSource                 string `json:"dataSource"`
}

// UpdateProjectMetadataRequest updates project metadata.
type UpdateProjectMetadataRequest struct {
	LogoURL     string `json:"logoUrl"`
	Website     string `json:"website"`
	Twitter     string `json:"twitter"`
	Telegram    string `json:"telegram"`
	Description string `json:"description"`
}

// ProjectMetadataResponse is the project metadata API response.
type ProjectMetadataResponse struct {
	ProjectAddress string `json:"projectAddress"`
	TokenName      string `json:"tokenName"`
	TokenSymbol    string `json:"tokenSymbol"`
	LogoURL        string `json:"logoUrl"`
	Website        string `json:"website"`
	Twitter        string `json:"twitter"`
	Telegram       string `json:"telegram"`
	Description    string `json:"description"`
}
