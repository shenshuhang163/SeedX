package models

type BuyQuoteRequest struct {
	ProjectAddress string `json:"projectAddress"`
	CashIn         string `json:"cashIn"`
}

type BuyQuoteResponse struct {
	TokenOut       string `json:"tokenOut"`
	FeeStable      string `json:"feeStable"`
	NetCash        string `json:"netCash"`
	CurrentPrice   string `json:"currentPrice"`
	NewPrice       string `json:"newPrice"`
	AveragePrice   string `json:"averagePrice"`
	PriceImpactPct string `json:"priceImpactPct"`
	SnapshotBlock  uint64 `json:"snapshotBlock"`
}

type BuyByTokenQuoteRequest struct {
	ProjectAddress string `json:"projectAddress"`
	TokenOut       string `json:"tokenOut"`
}

type BuyByTokenQuoteResponse struct {
	RequestedTokenOut string `json:"requestedTokenOut"`
	CashIn            string `json:"cashIn"`
	TokenOut          string `json:"tokenOut"`
	FeeStable         string `json:"feeStable"`
	NetCash           string `json:"netCash"`
	CurrentPrice      string `json:"currentPrice"`
	NewPrice          string `json:"newPrice"`
	AveragePrice      string `json:"averagePrice"`
	PriceImpactPct    string `json:"priceImpactPct"`
	SnapshotBlock     uint64 `json:"snapshotBlock"`
}

type SellQuoteRequest struct {
	ProjectAddress string `json:"projectAddress"`
	UserAddress    string `json:"userAddress"`
	TokenIn        string `json:"tokenIn"`
}

type SellQuoteResponse struct {
	GrossStable     string `json:"grossStable"`
	FeeStable       string `json:"feeStable"`
	ProfitStable    string `json:"profitStable"`
	ProfitTaxStable string `json:"profitTaxStable"`
	CashOut         string `json:"cashOut"`
	CurrentPrice    string `json:"currentPrice"`
	NewPrice        string `json:"newPrice"`
	AveragePrice    string `json:"averagePrice"`
	PriceImpactPct  string `json:"priceImpactPct"`
	SnapshotBlock   uint64 `json:"snapshotBlock"`
}

type SellByCashQuoteRequest struct {
	ProjectAddress string `json:"projectAddress"`
	UserAddress    string `json:"userAddress"`
	CashOut        string `json:"cashOut"`
}

type SellByCashQuoteResponse struct {
	RequestedCashOut string `json:"requestedCashOut"`
	TokenIn          string `json:"tokenIn"`
	GrossStable      string `json:"grossStable"`
	FeeStable        string `json:"feeStable"`
	ProfitStable     string `json:"profitStable"`
	ProfitTaxStable  string `json:"profitTaxStable"`
	CashOut          string `json:"cashOut"`
	CurrentPrice     string `json:"currentPrice"`
	NewPrice         string `json:"newPrice"`
	AveragePrice     string `json:"averagePrice"`
	PriceImpactPct   string `json:"priceImpactPct"`
	SnapshotBlock    uint64 `json:"snapshotBlock"`
}

type PledgeQuoteRequest struct {
	ProjectAddress string `json:"projectAddress"`
	PledgeToken    string `json:"pledgeToken"`
	BuyToken       string `json:"buyToken"`
}

type PledgeQuoteResponse struct {
	CurveCostStable    string `json:"curveCostStable"`
	BorrowedStable     string `json:"borrowedStable"`
	FeeStable          string `json:"feeStable"`
	UserPayStable      string `json:"userPayStable"`
	SelfPayPct         string `json:"selfPayPct"`
	PostPledgeRatioPct string `json:"postPledgeRatioPct"`
	SnapshotBlock      uint64 `json:"snapshotBlock"`
}

type PledgeBuyRangeRequest struct {
	ProjectAddress string `json:"projectAddress"`
	UserAddress    string `json:"userAddress"`
	PledgeToken    string `json:"pledgeToken"`
}

type PledgeQuoteErrorData struct {
	ReasonCode      string `json:"reasonCode"`
	Direction       string `json:"direction"`
	BoundBuyToken   string `json:"boundBuyToken,omitempty"`
	SuggestedAction string `json:"suggestedAction"`
	SnapshotBlock   uint64 `json:"snapshotBlock,omitempty"`
}

type PledgeBuyConstraint struct {
	ReasonCode    string `json:"reasonCode"`
	Direction     string `json:"direction"`
	BoundBuyToken string `json:"boundBuyToken,omitempty"`
	BoundStable   string `json:"boundStable,omitempty"`
	CurrentValue  string `json:"currentValue,omitempty"`
	Satisfied     bool   `json:"satisfied"`
}

type PledgeBuyRangeResponse struct {
	ProjectAddress         string                `json:"projectAddress"`
	UserAddress            string                `json:"userAddress"`
	PledgeToken            string                `json:"pledgeToken"`
	RangeAvailable         bool                  `json:"rangeAvailable"`
	ProtocolRangeAvailable bool                  `json:"protocolRangeAvailable"`
	CollateralSufficient   bool                  `json:"collateralSufficient"`
	MinBuyToken            string                `json:"minBuyToken"`
	MaxBuyToken            string                `json:"maxBuyToken"`
	MaxAffordableBuyToken  string                `json:"maxAffordableBuyToken"`
	EffectiveMaxBuyToken   string                `json:"effectiveMaxBuyToken"`
	RecommendedBuyToken    string                `json:"recommendedBuyToken"`
	ProjectTokenBalance    string                `json:"projectTokenBalance"`
	StableBalance          string                `json:"stableBalance"`
	StableTokenAddress     string                `json:"stableTokenAddress"`
	StableTokenSymbol      string                `json:"stableTokenSymbol"`
	StableTokenDecimals    uint8                 `json:"stableTokenDecimals"`
	SnapshotBlock          uint64                `json:"snapshotBlock"`
	Constraints            []PledgeBuyConstraint `json:"constraints"`
}

type UnpledgeQuoteRequest struct {
	ProjectAddress string `json:"projectAddress"`
	UserAddress    string `json:"userAddress"`
	TokenAmount    string `json:"tokenAmount"`
}

type UnpledgeQuoteResponse struct {
	PledgedAmount    string `json:"pledgedAmount"`
	PledgeDebtStable string `json:"pledgeDebtStable"`
	UnlockCostStable string `json:"unlockCostStable"`
	SnapshotBlock    uint64 `json:"snapshotBlock"`
}

type CurvePoint struct {
	Index          uint64 `json:"index"`
	Supply         string `json:"supply"`
	RawPrice       string `json:"rawPrice"`
	EffectivePrice string `json:"effectivePrice"`
}

type ProjectCurveResponse struct {
	ProjectAddress    string       `json:"projectAddress"`
	CurveTableAddress string       `json:"curveTableAddress"`
	CurveParamsHash   string       `json:"curveParamsHash"`
	CurvePointsHash   string       `json:"curvePointsHash"`
	CurrentSupply     string       `json:"currentSupply"`
	FloorPrice        string       `json:"floorPrice"`
	CurrentPrice      string       `json:"currentPrice"`
	Points            []CurvePoint `json:"points"`
	SnapshotBlock     uint64       `json:"snapshotBlock"`
}

type ProjectFeesResponse struct {
	ProjectAddress   string `json:"projectAddress"`
	PlatformPayout   string `json:"platformPayout"`
	BuyFeeRatePPM    uint64 `json:"buyFeeRatePpm"`
	SellFeeRatePPM   uint64 `json:"sellFeeRatePpm"`
	ProfitTaxRatePPM uint64 `json:"profitTaxRatePpm"`
	FeeFloorBps      uint16 `json:"feeFloorBps"`
	FeeNodeBps       uint16 `json:"feeNodeBps"`
	FeeIssuerBps     uint16 `json:"feeIssuerBps"`
	FeePlatformBps   uint16 `json:"feePlatformBps"`
	TaxFloorBps      uint16 `json:"taxFloorBps"`
	TaxNodeBps       uint16 `json:"taxNodeBps"`
	TaxIssuerBps     uint16 `json:"taxIssuerBps"`
	TaxPlatformBps   uint16 `json:"taxPlatformBps"`
	LPFeeNodeBps     uint16 `json:"lpFeeNodeBps"`
	LPFeeCreatorBps  uint16 `json:"lpFeeCreatorBps"`
	LPFeePlatformBps uint16 `json:"lpFeePlatformBps"`
	SnapshotBlock    uint64 `json:"snapshotBlock"`
}
