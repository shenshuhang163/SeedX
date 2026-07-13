package models

type PublicConfigResponse struct {
	ProtocolVersion         string              `json:"protocolVersion"`
	ChainID                 int64               `json:"chainId"`
	ChainName               string              `json:"chainName"`
	RPCURL                  string              `json:"rpcUrl"`
	ExplorerURL             string              `json:"explorerUrl"`
	StableTokenAddress      string              `json:"stableTokenAddress"`
	StableTokenSymbol       string              `json:"stableTokenSymbol"`
	StableTokenDecimals     uint8               `json:"stableTokenDecimals"`
	PlatformAddress         string              `json:"platformAddress"`
	PlatformMultisig        string              `json:"platformMultisig"`
	PlatformPayout          string              `json:"platformPayout"`
	PlatformAdmin           string              `json:"platformAdmin"`
	CreationFeeAdmin        string              `json:"creationFeeAdmin"`
	CurveTableRegistry      string              `json:"curveTableRegistry"`
	ProjectImplementation   string              `json:"projectImplementation"`
	ProjectRules            string              `json:"projectRules"`
	GraduationAdapter       string              `json:"graduationAdapter"`
	InfinityHook            string              `json:"infinityHook"`
	InfinityPositionManager string              `json:"infinityPositionManager"`
	InfinityPoolManager     string              `json:"infinityPoolManager"`
	InfinityPermit2         string              `json:"infinityPermit2"`
	CreationFee             string              `json:"creationFee"`
	SourceBundleHash        string              `json:"sourceBundleHash"`
	DeploymentStartBlock    uint64              `json:"deploymentStartBlock"`
	ScaleTiers              []ScaleTierSnapshot `json:"scaleTiers"`
	WalletConnect           WalletConnectConfig `json:"walletConnect"`
}

type WalletConnectConfig struct {
	ProjectID        string `json:"projectId"`
	RelayURL         string `json:"relayUrl"`
	Enabled          bool   `json:"enabled"`
	AppUniversalLink string `json:"appUniversalLink"`
}
