package models

type MultisigPolicy struct {
	ContractAddress  string   `json:"contractAddress"`
	RevenueRecipient string   `json:"revenueRecipient"`
	Signers          []string `json:"signers"`
	Threshold        uint64   `json:"threshold"`
	ConfigVersion    uint64   `json:"configVersion"`
}

type PlatformRevenueSummary struct {
	CreationFeeStable         string `json:"creationFeeStable"`
	ForwardedFeeStable        string `json:"forwardedFeeStable"`
	ForwardedTaxStable        string `json:"forwardedTaxStable"`
	ForwardedRevenueStable    string `json:"forwardedRevenueStable"`
	TotalPlatformIncomeStable string `json:"totalPlatformIncomeStable"`
	StableTokenAddress        string `json:"stableTokenAddress"`
	StableTokenSymbol         string `json:"stableTokenSymbol"`
	StableTokenDecimals       uint8  `json:"stableTokenDecimals"`
}

type MultisigTransactionItem struct {
	ID            uint64   `json:"id"`
	Target        string   `json:"target"`
	Value         string   `json:"value"`
	Calldata      string   `json:"calldata"`
	ApprovalCount uint64   `json:"approvalCount"`
	ConfigVersion uint64   `json:"configVersion"`
	CreatedAt     uint64   `json:"createdAt"`
	Executed      bool     `json:"executed"`
	Stale         bool     `json:"stale"`
	ApprovedBy    []string `json:"approvedBy"`
}

type AdminMultisigResponse struct {
	Policy  MultisigPolicy            `json:"policy"`
	Revenue PlatformRevenueSummary    `json:"revenue"`
	Items   []MultisigTransactionItem `json:"items"`
	Total   uint64                    `json:"total"`
	Limit   int                       `json:"limit"`
	Offset  int                       `json:"offset"`
	PaginationMeta
	SnapshotBlock uint64 `json:"snapshotBlock"`
}

type LPRevenueCollectionItem struct {
	ProjectAddress string               `json:"projectAddress"`
	TokenName      string               `json:"tokenName"`
	TokenSymbol    string               `json:"tokenSymbol"`
	ProjectState   string               `json:"projectState"`
	CollectPreview *LPFeeCollectPreview `json:"collectPreview"`
}

type PlatformRevenueHistoryQuery struct {
	MultisigAddress  string
	RecordTypes      []string
	ProjectAddress   string
	RevenueTypes     []uint8
	Success          *bool
	RecipientAddress string
	TxHash           string
	StartTime        string
	EndTime          string
	SortOrder        string
	Limit            int
	Offset           int
}

type PlatformRevenueHistoryItem struct {
	ID               uint64 `json:"id"`
	RecordType       string `json:"recordType"`
	MultisigAddress  string `json:"multisigAddress"`
	ClaimIndex       uint64 `json:"claimIndex,omitempty"`
	ProjectAddress   string `json:"projectAddress,omitempty"`
	TokenAddress     string `json:"tokenAddress,omitempty"`
	RecipientAddress string `json:"recipientAddress,omitempty"`
	RevenueType      string `json:"revenueType,omitempty"`
	RevenueTypeCode  uint8  `json:"revenueTypeCode,omitempty"`
	AmountStable     string `json:"amountStable,omitempty"`
	AmountRaw        string `json:"amountRaw,omitempty"`
	Success          *bool  `json:"success,omitempty"`
	ResultData       string `json:"resultData,omitempty"`
	RequestedClaims  uint64 `json:"requestedClaims,omitempty"`
	SuccessfulClaims uint64 `json:"successfulClaims,omitempty"`
	FailedClaims     uint64 `json:"failedClaims,omitempty"`
	TxHash           string `json:"txHash"`
	LogIndex         uint64 `json:"logIndex"`
	BlockNumber      uint64 `json:"blockNumber"`
	BlockTime        string `json:"blockTime"`
	CreatedAt        string `json:"createdAt"`
}

type MultisigTxParamsRequest struct {
	Action        string                        `json:"action"`
	Target        string                        `json:"target"`
	Value         string                        `json:"value"`
	Calldata      string                        `json:"calldata"`
	TransactionID uint64                        `json:"transactionId"`
	Signer        string                        `json:"signer"`
	OldSigner     string                        `json:"oldSigner"`
	NewSigner     string                        `json:"newSigner"`
	NewThreshold  uint64                        `json:"newThreshold"`
	RevenueClaims []PlatformRevenueClaimRequest `json:"revenueClaims"`
}

type PlatformRevenueClaimRequest struct {
	Project    string `json:"project"`
	ClaimFees  bool   `json:"claimFees"`
	ClaimTaxes bool   `json:"claimTaxes"`
}

type PlatformRevenueClaimPreview struct {
	Project            string `json:"project"`
	ClaimFees          bool   `json:"claimFees"`
	ClaimTaxes         bool   `json:"claimTaxes"`
	ClaimableFeeStable string `json:"claimableFeeStable"`
	ClaimableTaxStable string `json:"claimableTaxStable"`
}

type PlatformRevenueProjectItem struct {
	ProjectAddress       string `json:"projectAddress"`
	TokenName            string `json:"tokenName"`
	TokenSymbol          string `json:"tokenSymbol"`
	ProjectState         string `json:"projectState"`
	ClaimableFeeStable   string `json:"claimableFeeStable"`
	ClaimableTaxStable   string `json:"claimableTaxStable"`
	ClaimableTotalStable string `json:"claimableTotalStable"`
}

type MultisigTxParamsResponse struct {
	Target            string                        `json:"target"`
	Method            string                        `json:"method"`
	Calldata          string                        `json:"calldata"`
	Value             string                        `json:"value"`
	ChainID           int64                         `json:"chainId"`
	Args              map[string]string             `json:"args"`
	RequiredApprovals []RequiredApproval            `json:"requiredApprovals"`
	BalanceChecks     []BalanceCheck                `json:"balanceChecks"`
	Warnings          []string                      `json:"warnings"`
	SnapshotBlock     uint64                        `json:"snapshotBlock"`
	Preflight         TxPreflight                   `json:"preflight"`
	RevenueClaims     []PlatformRevenueClaimPreview `json:"revenueClaims,omitempty"`
}

type PlatformConfigActionResponse struct {
	Executed bool                `json:"executed"`
	Config   *PlatformConfigItem `json:"config"`
}
