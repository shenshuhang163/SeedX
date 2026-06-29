package models

type MultisigPolicy struct {
	ContractAddress string   `json:"contractAddress"`
	Signers         []string `json:"signers"`
	Threshold       uint64   `json:"threshold"`
}

type MultisigTransactionItem struct {
	ID            uint64   `json:"id"`
	Target        string   `json:"target"`
	Value         string   `json:"value"`
	Calldata      string   `json:"calldata"`
	ApprovalCount uint64   `json:"approvalCount"`
	CreatedAt     uint64   `json:"createdAt"`
	Executed      bool     `json:"executed"`
	ApprovedBy    []string `json:"approvedBy"`
}

type AdminMultisigResponse struct {
	Policy        MultisigPolicy            `json:"policy"`
	Transactions  []MultisigTransactionItem `json:"transactions"`
	SnapshotBlock uint64                    `json:"snapshotBlock"`
}

type MultisigTxParamsRequest struct {
	Action        string `json:"action"`
	Target        string `json:"target"`
	Value         string `json:"value"`
	Calldata      string `json:"calldata"`
	TransactionID uint64 `json:"transactionId"`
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
}

type PlatformConfigActionResponse struct {
	Executed bool                `json:"executed"`
	Config   *PlatformConfigItem `json:"config"`
}
