package models

// SeedXDeployment mirrors the Robinhood handoff deployment record. It intentionally
// excludes test-account private keys: backend integration only needs public protocol data.
type SeedXDeployment struct {
	Network struct {
		Name     string `json:"name"`
		ChainID  int64  `json:"chainId"`
		RPC      string `json:"rpc"`
		Explorer string `json:"explorer"`
		Faucet   string `json:"faucet"`
		GasToken string `json:"gasToken"`
	} `json:"network"`
	Build struct {
		SourceBundleHash string `json:"sourceBundleHash"`
	} `json:"build"`
	Status struct {
		StableTokenMode                           string `json:"stableTokenMode"`
		GraduationFrontendMustBeDisabledOnChainID bool   `json:"graduationFrontendMustBeDisabledOnChainId46630"`
	} `json:"status"`
	Roles struct {
		PlatformPayout    string   `json:"platformPayout"`
		PlatformAdmin     string   `json:"platformAdmin"`
		CreationFeeAdmin  string   `json:"creationFeeAdmin"`
		MultisigSigners   []string `json:"multisigSigners"`
		MultisigThreshold uint64   `json:"multisigThreshold"`
	} `json:"roles"`
	Contracts struct {
		USDGTest                   string `json:"usdGTest"`
		CurveTableRegistry         string `json:"curveTableRegistry"`
		CurveTable                 string `json:"curveTable"`
		SeedXProjectRules          string `json:"seedXProjectRules"`
		SeedXProjectImplementation string `json:"seedXProjectImplementation"`
		PlatformMultisig           string `json:"platformMultisig"`
		SeedXPlatform              string `json:"seedXPlatform"`
		UniswapV4GraduationAdapter string `json:"uniswapV4GraduationAdapterTestOnly"`
		SeedXUniswapV4Hook         string `json:"seedXUniswapV4HookTestOnly"`
		UniswapV4Permit2           string `json:"mockPermit2TestOnly"`
		UniswapV4PoolManager       string `json:"mockUniswapV4PoolManagerTestOnly"`
		UniswapV4PositionManager   string `json:"mockUniswapV4PositionManagerTestOnly"`
		DemoNodeSaleProjectSXRN    string `json:"demoNodeSaleProjectSXRN"`
		DemoTradingProjectSXRT     string `json:"demoTradingProjectSXRT"`
	} `json:"contracts"`
	Params struct {
		StableDecimals  uint8  `json:"stableDecimals"`
		StableUnit      string `json:"stableUnit"`
		CreationFee     string `json:"creationFee"`
		ScaleTierName   string `json:"scaleTierName"`
		ScaleTier       string `json:"scaleTier"`
		CurveParamsHash string `json:"curveParamsHash"`
		CurvePointsHash string `json:"curvePointsHash"`
		FOpen           string `json:"fOpen"`
		NodeCount       uint64 `json:"nodeCount"`
		NodePrice       string `json:"nodePrice"`
		GraduationVenue uint8  `json:"graduationVenue"`
		PoolFee         uint32 `json:"poolFee"`
		TickSpacing     int32  `json:"tickSpacing"`
		TimeConfig      struct {
			NodeSaleDuration             uint64 `json:"nodeSaleDuration"`
			GovernanceVotingPeriod       uint64 `json:"governanceVotingPeriod"`
			GovernanceTimelock           uint64 `json:"governanceTimelock"`
			GraduationMinTradingDuration uint64 `json:"graduationMinTradingDuration"`
			GraduationNotice             uint64 `json:"graduationNotice"`
			GraduationVolumeWindow       uint64 `json:"graduationVolumeWindow"`
		} `json:"timeConfig"`
	} `json:"params"`
	DependencyIntegrity struct {
		TrustedGraduationAdapterCodeHash string `json:"trustedGraduationAdapterCodeHash"`
		PositionManagerCodeHash          string `json:"positionManagerCodeHash"`
		PoolManagerCodeHash              string `json:"poolManagerCodeHash"`
		Permit2CodeHash                  string `json:"permit2CodeHash"`
	} `json:"dependencyIntegrity"`
	// Derived by the backend from the immutable handoff baseline; it is not a
	// field in the public deployment JSON.
	ProtocolVersion      string `json:"-"`
	LatestProject        string `json:"-"`
	LatestProjectSymbol  string `json:"-"`
	DeploymentStartBlock uint64 `json:"deploymentStartBlock"`
	GeneratedAt          string `json:"generatedAt"`
}
