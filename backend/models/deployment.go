package models

type SeedXDeployment struct {
	Network struct {
		Name     string `json:"name"`
		ChainID  int64  `json:"chainId"`
		RPC      string `json:"rpc"`
		Explorer string `json:"explorer"`
	} `json:"network"`
	Deployer struct {
		Owner          string `json:"owner"`
		PlatformPayout string `json:"platformPayout"`
	} `json:"deployer"`
	Contracts struct {
		USDTTest                   string `json:"usdtTest"`
		CurveTableRegistry         string `json:"curveTableRegistry"`
		StandardCurveTable         string `json:"standardCurveTable"`
		MockGraduationAdapter      string `json:"mockGraduationAdapter"`
		SeedXProjectImplementation string `json:"seedXProjectImplementation"`
		PlatformMultisig           string `json:"platformMultisig"`
		SeedXPlatform              string `json:"seedXPlatform"`
		DemoProjectSDXT            string `json:"demoProjectSDXT"`
	} `json:"contracts"`
	Params struct {
		CreationFee     string `json:"creationFee"`
		ScaleTier       string `json:"scaleTier"`
		CurveParamsHash string `json:"curveParamsHash"`
	} `json:"params"`
	Transactions struct {
		Deployments struct {
			SeedXPlatform string `json:"seedXPlatform"`
		} `json:"deployments"`
		CreateDemoProject string `json:"createDemoProject"`
	} `json:"transactions"`
	DeploymentStartBlock uint64 `json:"deploymentStartBlock"`
	ProtocolVersion      string `json:"protocolVersion"`
}
