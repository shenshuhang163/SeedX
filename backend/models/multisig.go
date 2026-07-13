package models

type MultisigPolicy struct {
	ContractAddress string   `json:"contractAddress"`
	Signers         []string `json:"signers"`
	Threshold       uint64   `json:"threshold"`
	ConfigVersion   uint64   `json:"configVersion"`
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
	Policy        MultisigPolicy            `json:"policy"`
	Items         []MultisigTransactionItem `json:"items"`
	Total         uint64                    `json:"total"`
	Limit         int                       `json:"limit"`
	Offset        int                       `json:"offset"`
	SnapshotBlock uint64                    `json:"snapshotBlock"`
}

type MultisigTxParamsRequest struct {
	Action        string `json:"action"`
	Target        string `json:"target"`
	Value         string `json:"value"`
	Calldata      string `json:"calldata"`
	TransactionID uint64 `json:"transactionId"`
	Signer        string `json:"signer"`
	OldSigner     string `json:"oldSigner"`
	NewSigner     string `json:"newSigner"`
	NewThreshold  uint64 `json:"newThreshold"`
}

type MultisigTxParamsResponse struct {
	Target            string             `json:"target"`
	Method            string             `json:"method"`
	Calldata          string             `json:"calldata"`
	Value             string             `json:"value"`
	ChainID           int64              `json:"chainId"`
	Args              map[string]string  `json:"args"`
	RequiredApprovals []RequiredApproval `json:"requiredApprovals"`
	BalanceChecks     []BalanceCheck     `json:"balanceChecks"`
	Warnings          []string           `json:"warnings"`
	SnapshotBlock     uint64             `json:"snapshotBlock"`
	Preflight         TxPreflight        `json:"preflight"`
}

type PlatformConfigActionResponse struct {
	Executed bool                `json:"executed"`
	Config   *PlatformConfigItem `json:"config"`
}
