package models

type SeedXDeployment struct {
	Network struct {
		Name     string `json:"name"`
		ChainID  int64  `json:"chainId"`
		RPC      string `json:"rpc"`
		Explorer string `json:"explorer"`
	} `json:"network"`
	Compiler struct {
		Solc          string `json:"solc"`
		Optimizer     bool   `json:"optimizer"`
		OptimizerRuns int    `json:"optimizerRuns"`
		ViaIR         bool   `json:"viaIR"`
		EVMVersion    string `json:"evmVersion"`
	} `json:"compiler"`
	Build struct {
		SourceBundleHash string `json:"sourceBundleHash"`
	} `json:"build"`
	ExternalCodeHashes struct {
		PancakeInfinityCLPositionManager string `json:"pancakeInfinityCLPositionManager"`
		PancakeInfinityCLPoolManager     string `json:"pancakeInfinityCLPoolManager"`
		PancakeInfinityPermit2           string `json:"pancakeInfinityPermit2"`
	} `json:"externalCodeHashes"`
	DependencyIntegrity struct {
		Platform struct {
			CurveRegistry                    string `json:"curveRegistry"`
			TrustedGraduationAdapter         string `json:"trustedGraduationAdapter"`
			TrustedGraduationAdapterCodeHash string `json:"trustedGraduationAdapterCodeHash"`
		} `json:"platform"`
		Adapter struct {
			PositionManagerCodeHash string `json:"positionManagerCodeHash"`
			PoolManagerCodeHash     string `json:"poolManagerCodeHash"`
			Permit2CodeHash         string `json:"permit2CodeHash"`
		} `json:"adapter"`
		Curves struct {
			StandardDebug struct {
				FactoryCreated  bool   `json:"factoryCreated"`
				ParamsHash      string `json:"paramsHash"`
				PointsHash      string `json:"pointsHash"`
				CodeHash        string `json:"codeHash"`
				ProductionTable bool   `json:"productionTable"`
			} `json:"standardDebug"`
			StandardProdSim struct {
				FactoryCreated  bool   `json:"factoryCreated"`
				ParamsHash      string `json:"paramsHash"`
				PointsHash      string `json:"pointsHash"`
				CodeHash        string `json:"codeHash"`
				ProductionTable bool   `json:"productionTable"`
			} `json:"standardProdSim"`
		} `json:"curves"`
	} `json:"dependencyIntegrity"`
	Deployer struct {
		Owner            string `json:"owner"`
		PlatformPayout   string `json:"platformPayout"`
		PlatformAdmin    string `json:"platformAdmin"`
		CreationFeeAdmin string `json:"creationFeeAdmin"`
	} `json:"deployer"`
	Contracts struct {
		USDTTest                           string `json:"usdtTest"`
		CurveTableRegistry                 string `json:"curveTableRegistry"`
		StandardDebugCurveTable            string `json:"standardDebugCurveTable"`
		StandardProdSimCurveTable          string `json:"standardProdSimCurveTable"`
		PancakeInfinityCLGraduationAdapter string `json:"pancakeInfinityCLGraduationAdapter"`
		SeedXInfinityHook                  string `json:"seedXInfinityHook"`
		PancakeInfinityCLPositionManager   string `json:"pancakeInfinityCLPositionManager"`
		PancakeInfinityCLPoolManager       string `json:"pancakeInfinityCLPoolManager"`
		PancakeInfinityPermit2             string `json:"pancakeInfinityPermit2"`
		SeedXProjectRules                  string `json:"seedXProjectRules"`
		SeedXProjectImplementation         string `json:"seedXProjectImplementation"`
		PlatformMultisig                   string `json:"platformMultisig"`
		SeedXPlatform                      string `json:"seedXPlatform"`
		DemoProjectSDXT                    string `json:"demoProjectSDXT"`
	} `json:"contracts"`
	Params struct {
		CreationFee         string `json:"creationFee"`
		ScaleTier           string `json:"scaleTier"`
		ScaleTierName       string `json:"scaleTierName"`
		CurveParamsHash     string `json:"curveParamsHash"`
		CurvePointsHash     string `json:"curvePointsHash"`
		InfinityPoolFee     uint32 `json:"infinityPoolFee"`
		InfinityTickSpacing int32  `json:"infinityTickSpacing"`
	} `json:"params"`
	ScaleTiers []struct {
		Name string `json:"name"`
		ID   string `json:"id"`
	} `json:"scaleTiers"`
	Transactions struct {
		Deployments struct {
			SeedXPlatform string `json:"seedXPlatform"`
		} `json:"deployments"`
		CreateDemoProject string `json:"createDemoProject"`
	} `json:"transactions"`
	DeploymentStartBlock uint64 `json:"deploymentStartBlock"`
	ProtocolVersion      string `json:"protocolVersion"`
	LatestProject        string `json:"latestProject"`
	LatestProjectSymbol  string `json:"latestProjectSymbol"`
	GeneratedAt          string `json:"generatedAt"`
	DeployedAt           string `json:"deployedAt"`
}
