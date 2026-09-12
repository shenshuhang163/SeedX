package models

// SeedXDeployment mirrors the active handoff deployment record. It intentionally
// excludes test-account private keys: backend integration only needs public protocol data.
type SeedXDeployment struct {
	SchemaVersion int    `json:"schemaVersion"`
	ReleaseType   string `json:"releaseType"`
	Network       struct {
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
		ContractDeploymentComplete               bool   `json:"contractDeploymentComplete"`
		DualRPCVerified                          bool   `json:"dualRpcVerified"`
		SourcePublicationDeferred                bool   `json:"sourcePublicationDeferred"`
		Signer3GasWaiverRecorded                 bool   `json:"signer3GasWaiverRecorded"`
		ProjectCreationPerformed                 bool   `json:"projectCreationPerformed"`
		LiveAcceptanceVerified                   bool   `json:"liveAcceptanceVerified"`
		CurveV2AcceptanceVerified                bool   `json:"curveV2AcceptanceVerified"`
		EconomicPolicyVerified                   bool   `json:"economicPolicyVerified"`
		DistributionPolicyVerified               bool   `json:"distributionPolicyVerified"`
		CallerCompatibilityVerified              bool   `json:"callerCompatibilityVerified"`
		GraduationTestedAgainstOfficialUniswapV4 bool   `json:"graduationTestedAgainstOfficialUniswapV4"`
		DeploymentComplete                       bool   `json:"deploymentComplete"`
		GraduationsComplete                      bool   `json:"graduationsComplete"`
		Live                                     bool   `json:"live"`
		Note                                     string `json:"note"`
		StableTokenMode                          string `json:"stableTokenMode"`
		GraduationVerified                       bool   `json:"graduationVerified"`
	} `json:"status"`
	Roles struct {
		PlatformPayout    string   `json:"platformPayout"`
		PlatformAdmin     string   `json:"platformAdmin"`
		CreationFeeAdmin  string   `json:"creationFeeAdmin"`
		MultisigSigners   []string `json:"multisigSigners"`
		MultisigThreshold uint64   `json:"multisigThreshold"`
	} `json:"roles"`
	Contracts struct {
		StableToken                   string `json:"stableToken"`
		CurveTableRegistry            string `json:"curveTableRegistry"`
		CurveTable                    string `json:"curveTable"`
		SeedXProjectRules             string `json:"seedXProjectRules"`
		SeedXProjectImplementation    string `json:"seedXProjectImplementation"`
		PlatformMultisig              string `json:"platformMultisig"`
		SeedXPlatform                 string `json:"seedXPlatform"`
		UniswapV4GraduationAdapter    string `json:"uniswapV4GraduationAdapter"`
		SeedXUniswapV4Hook            string `json:"seedXUniswapV4Hook"`
		UniswapV4Permit2              string `json:"-"`
		UniswapV4PoolManager          string `json:"-"`
		UniswapV4PositionManager      string `json:"-"`
		DemoNodeSaleProjectSXSN       string `json:"demoNodeSaleProjectSXSN"`
		DemoGraduationProjectSXSG     string `json:"demoGraduationProjectSXSG"`
		DemoTradingRevenueProjectSXSR string `json:"demoTradingRevenueProjectSXSR"`
	} `json:"contracts"`
	OfficialUniswapV4 struct {
		PoolManager     string `json:"poolManager"`
		PositionManager string `json:"positionManager"`
		Permit2         string `json:"permit2"`
		UniversalRouter string `json:"universalRouter"`
		StateView       string `json:"stateView"`
		Quoter          string `json:"quoter"`
		WETH            string `json:"weth"`
	} `json:"officialUniswapV4"`
	Params struct {
		StableDecimals         uint8  `json:"stableDecimals"`
		StableUnit             string `json:"stableUnit"`
		CreationFee            string `json:"creationFee"`
		ScaleTierName          string `json:"scaleTierName"`
		ScaleTier              string `json:"scaleTier"`
		CurveParamsHash        string `json:"curveParamsHash"`
		CurvePointsHash        string `json:"curvePointsHash"`
		CurveModel             string `json:"curveModel"`
		CurvePointCount        uint64 `json:"curvePointCount"`
		CurveProductionTable   bool   `json:"curveProductionTable"`
		CurveShoulderIntervals uint64 `json:"curveShoulderIntervals"`
		CurveParameters        struct {
			FOpen    string `json:"fOpen"`
			PRef     string `json:"pRef"`
			SRef     string `json:"sRef"`
			AlphaWad string `json:"alphaWad"`
			BetaWad  string `json:"betaWad"`
			C0       string `json:"c0"`
			K        string `json:"k"`
			X1       string `json:"x1"`
			X2       string `json:"x2"`
		} `json:"curveParameters"`
		CurveAnchors struct {
			X1          string `json:"x1"`
			PriceAtX1   string `json:"priceAtX1"`
			X2          string `json:"x2"`
			PriceAtX2   string `json:"priceAtX2"`
			SRef        string `json:"sRef"`
			PriceAtSRef string `json:"priceAtSRef"`
		} `json:"curveAnchors"`
		FloorAllocationBps  uint16 `json:"floorAllocationBps"`
		RatchetThresholdBps uint16 `json:"ratchetThresholdBps"`
		TierVersion         uint64 `json:"tierVersion"`
		EconomicPolicy      struct {
			BuyFeeRate       uint64 `json:"buyFeeRate"`
			SellFeeRate      uint64 `json:"sellFeeRate"`
			ProfitTaxRate    uint64 `json:"profitTaxRate"`
			FloorBps         uint16 `json:"floorBps"`
			PlatformBps      uint16 `json:"platformBps"`
			FlexibleBps      uint16 `json:"flexibleBps"`
			DefaultNodeBps   uint16 `json:"defaultNodeBps"`
			DefaultIssuerBps uint16 `json:"defaultIssuerBps"`
		} `json:"economicPolicy"`
		DistributionPolicy struct {
			FloorBps    uint16 `json:"floorBps"`
			NodeBps     uint16 `json:"nodeBps"`
			IssuerBps   uint16 `json:"issuerBps"`
			PlatformBps uint16 `json:"platformBps"`
		} `json:"distributionPolicy"`
		TierVersions struct {
			ScaleTier          uint64 `json:"scaleTier"`
			EconomicPolicy     uint64 `json:"economicPolicy"`
			DistributionPolicy uint64 `json:"distributionPolicy"`
		} `json:"tierVersions"`
		FOpen              string `json:"fOpen"`
		NodeCount          uint64 `json:"nodeCount"`
		NodePrice          string `json:"nodePrice"`
		NodeRaiseTarget    string `json:"nodeRaiseTarget"`
		MaxNodesPerAddress uint64 `json:"maxNodesPerAddress"`
		GraduationVenue    uint8  `json:"graduationVenue"`
		PoolFee            uint32 `json:"poolFee"`
		TickSpacing        int32  `json:"tickSpacing"`
		TimeConfig         struct {
			NodeSaleDuration             uint64 `json:"nodeSaleDuration"`
			NodeVestingCliffDuration     uint64 `json:"nodeVestingCliffDuration"`
			NodeVestingTotalDuration     uint64 `json:"nodeVestingTotalDuration"`
			GovernanceVotingPeriod       uint64 `json:"governanceVotingPeriod"`
			GovernanceTimelock           uint64 `json:"governanceTimelock"`
			GraduationMinTradingDuration uint64 `json:"graduationMinTradingDuration"`
			GraduationNotice             uint64 `json:"graduationNotice"`
			GraduationVolumeWindow       uint64 `json:"graduationVolumeWindow"`
			GraduationTurnoverBps        uint64 `json:"graduationTurnoverThresholdBps"`
		} `json:"timeConfig"`
	} `json:"params"`
	DependencyIntegrity struct {
		SeedXPlatformCodeHash              string `json:"seedXPlatformCodeHash"`
		UniswapV4GraduationAdapterCodeHash string `json:"uniswapV4GraduationAdapterCodeHash"`
		SeedXUniswapV4HookCodeHash         string `json:"seedXUniswapV4HookCodeHash"`
		TrustedGraduationAdapterCodeHash   string `json:"trustedGraduationAdapterCodeHash"`
		PositionManagerCodeHash            string `json:"positionManagerCodeHash"`
		PoolManagerCodeHash                string `json:"poolManagerCodeHash"`
		Permit2CodeHash                    string `json:"permit2CodeHash"`
		StableTokenCodeHash                string `json:"stableTokenCodeHash"`
		StableTokenImplementation          string `json:"stableTokenImplementation"`
		StableTokenImplementationCodeHash  string `json:"stableTokenImplementationCodeHash"`
		WETHCodeHash                       string `json:"wethCodeHash"`
		OfficialUniswapV4CodeHashes        struct {
			PoolManager     string `json:"poolManager"`
			PositionManager string `json:"positionManager"`
			Permit2         string `json:"permit2"`
			UniversalRouter string `json:"universalRouter"`
			StateView       string `json:"stateView"`
			Quoter          string `json:"quoter"`
		} `json:"officialUniswapV4CodeHashes"`
	} `json:"dependencyIntegrity"`
	Projects []struct {
		Symbol  string `json:"symbol"`
		Name    string `json:"name"`
		Address string `json:"address"`
	} `json:"projects"`
	ProtocolVersion      string `json:"protocolVersion"`
	LatestProject        string `json:"latestProject"`
	LatestProjectSymbol  string `json:"latestProjectSymbol"`
	DeploymentStartBlock uint64 `json:"deploymentStartBlock"`
	GeneratedAt          string `json:"generatedAt"`
}
