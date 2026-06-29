package models

type PublicConfigResponse struct {
	ProtocolVersion       string              `json:"protocolVersion"`
	ChainID               int64               `json:"chainId"`
	ChainName             string              `json:"chainName"`
	RPCURL                string              `json:"rpcUrl"`
	ExplorerURL           string              `json:"explorerUrl"`
	StableTokenAddress    string              `json:"stableTokenAddress"`
	StableTokenSymbol     string              `json:"stableTokenSymbol"`
	StableTokenDecimals   uint8               `json:"stableTokenDecimals"`
	PlatformAddress       string              `json:"platformAddress"`
	PlatformMultisig      string              `json:"platformMultisig"`
	CurveTableRegistry    string              `json:"curveTableRegistry"`
	ProjectImplementation string              `json:"projectImplementation"`
	CreationFee           string              `json:"creationFee"`
	DeploymentStartBlock  uint64              `json:"deploymentStartBlock"`
	ScaleTiers            []ScaleTierSnapshot `json:"scaleTiers"`
	WalletConnect         WalletConnectConfig `json:"walletConnect"`
}

type WalletConnectConfig struct {
	ProjectID        string `json:"projectId"`
	RelayURL         string `json:"relayUrl"`
	Enabled          bool   `json:"enabled"`
	AppUniversalLink string `json:"appUniversalLink"`
}
