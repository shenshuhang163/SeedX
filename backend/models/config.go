package models

type PublicConfigResponse struct {
	ProtocolVersion          string                      `json:"protocolVersion"`
	ReleaseType              string                      `json:"releaseType"`
	DeploymentComplete       bool                        `json:"deploymentComplete"`
	GraduationsComplete      bool                        `json:"graduationsComplete"`
	ReleaseLive              bool                        `json:"releaseLive"`
	ReleaseNote              string                      `json:"releaseNote,omitempty"`
	ChainID                  int64                       `json:"chainId"`
	ChainName                string                      `json:"chainName"`
	RPCURL                   string                      `json:"rpcUrl"`
	ExplorerURL              string                      `json:"explorerUrl"`
	StableTokenAddress       string                      `json:"stableTokenAddress"`
	StableTokenSymbol        string                      `json:"stableTokenSymbol"`
	StableTokenDecimals      uint8                       `json:"stableTokenDecimals"`
	PlatformAddress          string                      `json:"platformAddress"`
	PlatformMultisig         string                      `json:"platformMultisig"`
	PlatformPayout           string                      `json:"platformPayout"`
	PlatformAdmin            string                      `json:"platformAdmin"`
	CreationFeeAdmin         string                      `json:"creationFeeAdmin"`
	CurveTableRegistry       string                      `json:"curveTableRegistry"`
	ProjectImplementation    string                      `json:"projectImplementation"`
	ProjectRules             string                      `json:"projectRules"`
	GraduationAdapter        string                      `json:"graduationAdapter"`
	GraduationEnabled        bool                        `json:"graduationEnabled"`
	GraduationDisabledReason string                      `json:"graduationDisabledReason,omitempty"`
	BridgeEnabled            bool                        `json:"bridgeEnabled"`
	BridgeDisabledReason     string                      `json:"bridgeDisabledReason,omitempty"`
	UniswapV4Hook            string                      `json:"uniswapV4Hook"`
	UniswapV4PositionManager string                      `json:"uniswapV4PositionManager"`
	UniswapV4PoolManager     string                      `json:"uniswapV4PoolManager"`
	UniswapV4Permit2         string                      `json:"uniswapV4Permit2"`
	CreationFee              string                      `json:"creationFee"`
	NodeRaiseTarget          string                      `json:"nodeRaiseTarget"`
	SourceBundleHash         string                      `json:"sourceBundleHash"`
	DeploymentStartBlock     uint64                      `json:"deploymentStartBlock"`
	ScaleTiers               []ScaleTierSnapshot         `json:"scaleTiers"`
	DependencyIntegrity      DependencyIntegritySnapshot `json:"dependencyIntegrity"`
	CallerPolicy             CallerPolicyConfig          `json:"callerPolicy"`
	WalletConnect            WalletConnectConfig         `json:"walletConnect"`
}

type CallerPolicyConfig struct {
	ChainCallerTypeRestriction bool     `json:"chainCallerTypeRestriction"`
	AcceptedCallers            []string `json:"acceptedCallers"`
	IdentityBasis              string   `json:"identityBasis"`
	ContractSignatureSupport   string   `json:"contractSignatureSupport"`
}

type DependencyIntegritySnapshot struct {
	Verified                                bool                                 `json:"verified"`
	SnapshotBlock                           uint64                               `json:"snapshotBlock"`
	PlatformCodeHash                        string                               `json:"platformCodeHash"`
	PlatformRuntimeCodeHash                 string                               `json:"platformRuntimeCodeHash"`
	HookAddress                             string                               `json:"hookAddress"`
	HookCodeHash                            string                               `json:"hookCodeHash"`
	HookRuntimeCodeHash                     string                               `json:"hookRuntimeCodeHash"`
	CurveRegistry                           string                               `json:"curveRegistry"`
	TrustedGraduationAdapter                string                               `json:"trustedGraduationAdapter"`
	TrustedGraduationAdapterCodeHash        string                               `json:"trustedGraduationAdapterCodeHash"`
	TrustedGraduationAdapterRuntimeCodeHash string                               `json:"trustedGraduationAdapterRuntimeCodeHash"`
	AdapterDependencies                     AdapterDependencyIntegritySnapshot   `json:"adapterDependencies"`
	ExternalDependencies                    map[string]DependencyRuntimeSnapshot `json:"externalDependencies"`
	StableTokenPaused                       bool                                 `json:"stableTokenPaused"`
	StableTokenImplementation               string                               `json:"stableTokenImplementation"`
}

type DependencyRuntimeSnapshot struct {
	Address          string `json:"address"`
	ExpectedCodeHash string `json:"expectedCodeHash"`
	RuntimeCodeHash  string `json:"runtimeCodeHash"`
	Verified         bool   `json:"verified"`
}

type AdapterDependencyIntegritySnapshot struct {
	Verified                       bool   `json:"verified"`
	PositionManagerCodeHash        string `json:"positionManagerCodeHash"`
	PositionManagerRuntimeCodeHash string `json:"positionManagerRuntimeCodeHash"`
	PoolManagerCodeHash            string `json:"poolManagerCodeHash"`
	PoolManagerRuntimeCodeHash     string `json:"poolManagerRuntimeCodeHash"`
	Permit2CodeHash                string `json:"permit2CodeHash"`
	Permit2RuntimeCodeHash         string `json:"permit2RuntimeCodeHash"`
}

type WalletConnectConfig struct {
	ProjectID        string `json:"projectId"`
	RelayURL         string `json:"relayUrl"`
	Enabled          bool   `json:"enabled"`
	AppUniversalLink string `json:"appUniversalLink"`
}
