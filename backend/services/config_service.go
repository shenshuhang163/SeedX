package services

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/models"
)

type ConfigService struct{}

const (
	canonicalProtocolVersion             = "seedx_sepolia_20260827_bb16375e"
	canonicalSourceBundleHash            = "0xbb16375e2ae3b15487b5002389c91a8a1a07a85a67be6a1c09421744a3eefdff"
	canonicalDeploymentStartBlock uint64 = 11578393
	canonicalDeploymentFile              = "sepolia.json"
)

func NewConfigService() *ConfigService { return &ConfigService{} }

func (s *ConfigService) GetPublicConfig() (*models.PublicConfigResponse, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	tier, ok := loadScaleTierConfig(deployment.Params.ScaleTier)
	if !ok {
		return nil, errors.New("configured Sepolia scale tier is unavailable on chain")
	}
	tier.TierName = deployment.Params.ScaleTierName
	creationFee, err := currentPlatformCreationFee()
	if err != nil {
		return nil, err
	}
	dependencyIntegrity, err := loadDependencyIntegritySnapshot()
	if err != nil {
		return nil, err
	}
	walletConnectProjectID := strings.TrimSpace(web.AppConfig.DefaultString("walletconnect_project_id", ""))
	graduationEnabled, _ := web.AppConfig.Bool("chain_graduation_enabled")
	bridgeEnabled, _ := web.AppConfig.Bool("chain_bridge_enabled")
	graduationDisabledReason := ""
	if !graduationEnabled {
		graduationDisabledReason = "Graduation is disabled by the active network profile."
	}
	bridgeDisabledReason := ""
	if !bridgeEnabled {
		bridgeDisabledReason = "Cross-chain bridge is not part of the SeedX Sepolia deployment profile."
	}
	return &models.PublicConfigResponse{
		ProtocolVersion: deployment.ProtocolVersion, ChainID: deployment.Network.ChainID, ChainName: deployment.Network.Name,
		ReleaseType: deployment.ReleaseType, DeploymentComplete: deployment.Status.DeploymentComplete,
		GraduationsComplete: deployment.Status.GraduationsComplete, ReleaseLive: deployment.Status.Live, ReleaseNote: deployment.Status.Note,
		RPCURL: chainRPCURL(), ExplorerURL: deployment.Network.Explorer,
		StableTokenAddress: strings.ToLower(deployment.Contracts.USDGTest), StableTokenSymbol: "USDGTest", StableTokenDecimals: deployment.Params.StableDecimals,
		PlatformAddress: strings.ToLower(deployment.Contracts.SeedXPlatform), PlatformMultisig: strings.ToLower(deployment.Contracts.PlatformMultisig),
		PlatformPayout: strings.ToLower(deployment.Roles.PlatformPayout), PlatformAdmin: strings.ToLower(deployment.Roles.PlatformAdmin), CreationFeeAdmin: strings.ToLower(deployment.Roles.CreationFeeAdmin),
		CurveTableRegistry: strings.ToLower(deployment.Contracts.CurveTableRegistry), ProjectImplementation: strings.ToLower(deployment.Contracts.SeedXProjectImplementation), ProjectRules: strings.ToLower(deployment.Contracts.SeedXProjectRules),
		GraduationAdapter: strings.ToLower(deployment.Contracts.UniswapV4GraduationAdapter), GraduationEnabled: graduationEnabled,
		GraduationDisabledReason: graduationDisabledReason, BridgeEnabled: bridgeEnabled, BridgeDisabledReason: bridgeDisabledReason,
		UniswapV4Hook: strings.ToLower(deployment.Contracts.SeedXUniswapV4Hook), UniswapV4PositionManager: strings.ToLower(deployment.Contracts.UniswapV4PositionManager),
		UniswapV4PoolManager: strings.ToLower(deployment.Contracts.UniswapV4PoolManager), UniswapV4Permit2: strings.ToLower(deployment.Contracts.UniswapV4Permit2),
		CreationFee: formatDecimalUnits(creationFee, int(deployment.Params.StableDecimals)), NodeRaiseTarget: formatDecimalUnits(mustPositiveInteger(deployment.Params.NodeRaiseTarget), int(deployment.Params.StableDecimals)), SourceBundleHash: strings.ToLower(deployment.Build.SourceBundleHash), DeploymentStartBlock: deployment.DeploymentStartBlock,
		ScaleTiers: []models.ScaleTierSnapshot{scaleTierSnapshot(tier)}, DependencyIntegrity: dependencyIntegrity,
		WalletConnect: models.WalletConnectConfig{
			ProjectID: walletConnectProjectID, RelayURL: strings.TrimSpace(web.AppConfig.DefaultString("walletconnect_relay_url", "wss://relay.walletconnect.com")),
			Enabled: walletConnectProjectID != "", AppUniversalLink: strings.TrimSpace(web.AppConfig.DefaultString("walletconnect_app_universal_link", "")),
		},
	}, nil
}

func loadCanonicalDeployment() (*models.SeedXDeployment, error) {
	root, err := os.Getwd()
	if err != nil {
		return nil, err
	}
	var raw []byte
	for directory, depth := root, 0; depth < 4; depth++ {
		deploymentFile := filepath.Base(strings.TrimSpace(web.AppConfig.DefaultString("chain_deployment_file", canonicalDeploymentFile)))
		if deploymentFile == "." || deploymentFile == "" {
			deploymentFile = canonicalDeploymentFile
		}
		path := filepath.Join(directory, "deployments", deploymentFile)
		if data, readErr := os.ReadFile(path); readErr == nil {
			raw = data
			break
		}
		parent := filepath.Dir(directory)
		if parent == directory {
			break
		}
		directory = parent
	}
	if len(raw) == 0 {
		return nil, errors.New("canonical deployments/" + canonicalDeploymentFile + " is required")
	}
	var deployment models.SeedXDeployment
	if err := json.Unmarshal(raw, &deployment); err != nil {
		return nil, errors.New("invalid canonical deployment: " + err.Error())
	}
	deployment.Contracts.UniswapV4PositionManager = deployment.OfficialUniswapV4.PositionManager
	deployment.Contracts.UniswapV4PoolManager = deployment.OfficialUniswapV4.PoolManager
	deployment.Contracts.UniswapV4Permit2 = deployment.OfficialUniswapV4.Permit2
	if !matchesCanonicalSepoliaDeployment(&deployment) {
		return nil, errors.New("canonical deployment does not exactly match the SeedX Sepolia 20260827 graduation patch")
	}
	return &deployment, nil
}

func matchesCanonicalSepoliaDeployment(deployment *models.SeedXDeployment) bool {
	if deployment == nil || deployment.SchemaVersion != 1 || deployment.ReleaseType != "graduation-adapter-patch" ||
		!deployment.Status.DeploymentComplete || !deployment.Status.Live || deployment.Network.ChainID != 11155111 || deployment.Params.StableDecimals != 6 ||
		deployment.Params.StableUnit != "1000000" || deployment.ProtocolVersion != canonicalProtocolVersion ||
		deployment.DeploymentStartBlock != canonicalDeploymentStartBlock ||
		!sameHash(deployment.Build.SourceBundleHash, canonicalSourceBundleHash) {
		return false
	}
	addresses := [][2]string{
		{deployment.Contracts.USDGTest, "0x657C6BDb1490A8dC539b2fE84654D3909349C5fb"},
		{deployment.Contracts.CurveTableRegistry, "0xFC77777992194FCDD6451b5FA86768F996F7F32E"},
		{deployment.Contracts.CurveTable, "0x620770Db8337a4c1C28207a34B2D7b1B5B9ABfF7"},
		{deployment.Contracts.SeedXProjectRules, "0xBbB006Fd612123462C5FcA23332Fa4aA86E859DE"},
		{deployment.Contracts.SeedXProjectImplementation, "0xEd433736C100885B17190ee8f05D688881e676cD"},
		{deployment.Contracts.PlatformMultisig, "0x2D3CB06C1F2eaEE4DA392c5556B24a14aC369EfD"},
		{deployment.Contracts.SeedXPlatform, "0xa1A812E1a2BB7Cf6B1D06480ED59031C943bd2a6"},
		{deployment.Contracts.UniswapV4GraduationAdapter, "0x384b0925eA922d4298CE32Ed7378eCFa4dE42956"},
		{deployment.Contracts.SeedXUniswapV4Hook, "0x76e9fA87A8Af4fdE3ED62eBE632deD96181CA200"},
		{deployment.OfficialUniswapV4.PoolManager, "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543"},
		{deployment.OfficialUniswapV4.PositionManager, "0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4"},
		{deployment.OfficialUniswapV4.Permit2, "0x000000000022D473030F116dDEE9F6B43aC78BA3"},
		{deployment.Roles.PlatformPayout, deployment.Contracts.PlatformMultisig},
		{deployment.Roles.CreationFeeAdmin, deployment.Contracts.PlatformMultisig},
		{deployment.Roles.PlatformAdmin, "0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92"},
	}
	for _, pair := range addresses {
		if !sameAddress(pair[0], pair[1]) {
			return false
		}
	}
	return deployment.Params.GraduationVenue == 1 && deployment.Params.NodeRaiseTarget == "30000000000" &&
		deployment.Params.MaxNodesPerAddress > 0 && deployment.Params.MaxNodesPerAddress <= deployment.Params.NodeCount &&
		deployment.Params.TimeConfig.NodeSaleDuration == 604_800 &&
		deployment.Params.TimeConfig.NodeVestingCliffDuration == 120 &&
		deployment.Params.TimeConfig.NodeVestingTotalDuration == 1_200 &&
		matchesCanonicalPatchProjects(deployment) &&
		deployment.Params.CurveModel == "seedx-derived-endpoint-normalized-tanh-v2" && deployment.Params.CurvePointCount == 513 &&
		deployment.Params.CurveProductionTable && deployment.Params.CurveShoulderIntervals == 510 &&
		deployment.Params.CurveParameters.X1 == "30000000000000000000000000" && deployment.Params.CurveParameters.X2 == "45470513165870116091000250" &&
		deployment.Params.CurveParameters.SRef == "300000000000000000000000000" && deployment.Params.CurveParameters.PRef == "5000" &&
		deployment.Params.FloorAllocationBps == 3482 && deployment.Params.RatchetThresholdBps == 200 && deployment.Params.TierVersion == 3 &&
		deployment.Params.EconomicPolicy.BuyFeeRate == 30_000 && deployment.Params.EconomicPolicy.SellFeeRate == 50_000 &&
		deployment.Params.EconomicPolicy.ProfitTaxRate == 200_000 && deployment.Params.EconomicPolicy.FloorBps == 6_000 &&
		deployment.Params.EconomicPolicy.PlatformBps == 1_000 && deployment.Params.EconomicPolicy.FlexibleBps == 3_000 &&
		deployment.Params.EconomicPolicy.DefaultNodeBps == 2_000 && deployment.Params.EconomicPolicy.DefaultIssuerBps == 1_000 &&
		deployment.Params.DistributionPolicy.FloorBps == 6_000 && deployment.Params.DistributionPolicy.NodeBps == 2_000 &&
		deployment.Params.DistributionPolicy.IssuerBps == 1_000 && deployment.Params.DistributionPolicy.PlatformBps == 1_000 &&
		sameHash(deployment.Params.ScaleTier, "0x265a80412072af9b8a45686065947236b4aaaf24e2777b955e2dd9fbae24d854") &&
		sameHash(deployment.Params.CurveParamsHash, "0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a") &&
		sameHash(deployment.Params.CurvePointsHash, "0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62") &&
		sameHash(deployment.DependencyIntegrity.SeedXPlatformCodeHash, "0x7c7115c6b1bd2a0befb7e57439c90aed48476ff0fdcb8e6b291404bfd0ca04a1") &&
		sameHash(deployment.DependencyIntegrity.UniswapV4GraduationAdapterCodeHash, "0x1db70d87f32581742de0566317864dd535988ba37beb39db6d2c6551f892156f") &&
		sameHash(deployment.DependencyIntegrity.SeedXUniswapV4HookCodeHash, "0xf02244621c0e199d0ae0a0882d59986812401e5615e65c1c0b4bb705998bb722") &&
		sameHash(deployment.DependencyIntegrity.TrustedGraduationAdapterCodeHash, "0x1db70d87f32581742de0566317864dd535988ba37beb39db6d2c6551f892156f") &&
		sameHash(deployment.DependencyIntegrity.PositionManagerCodeHash, "0xcffd746f78c2b50aafd19076bbe9c48f14446e5248fc5d76b9b4896610e51aab") &&
		sameHash(deployment.DependencyIntegrity.PoolManagerCodeHash, "0x09930125a49f5b95caf8052991cc14d1240dca8b43f42b899115b86867e4bce1") &&
		sameHash(deployment.DependencyIntegrity.Permit2CodeHash, "0x96d9f5c3f0fb0423426b7f970186235b7347027f4e5c19c40c412b7d97fc3751")
}

func matchesCanonicalPatchProjects(deployment *models.SeedXDeployment) bool {
	if deployment == nil || len(deployment.Projects) != 3 {
		return false
	}
	expected := map[string]string{
		"GMF1": "0xBd3adF7B4437e3eB7DeF462596c241bb7F107C6a",
		"GMF2": "0xda6310590a8473380B731D6611CdDE37A14C2E02",
		"GMF3": "0x35B049731a175b2E0588bFD6b901f2A4ad0eCfB4",
	}
	for _, project := range deployment.Projects {
		address, ok := expected[strings.ToUpper(strings.TrimSpace(project.Symbol))]
		if !ok || !sameAddress(project.Address, address) {
			return false
		}
	}
	return true
}

func sameAddress(actual, expected string) bool {
	return common.IsHexAddress(actual) && common.IsHexAddress(expected) && strings.EqualFold(actual, expected)
}

func sameHash(actual, expected string) bool {
	return isBytes32Hex(actual) && isBytes32Hex(expected) && strings.EqualFold(actual, expected)
}

func scaleTierSnapshot(tier scaleTierConfig) models.ScaleTierSnapshot {
	return models.ScaleTierSnapshot{
		ScaleTier: tier.ScaleTier, TierName: tier.TierName, Version: tier.Version, CurveTableAddress: tier.CurveTableAddress, GraduationAdapter: tier.GraduationAdapter,
		FOpen: tier.FOpen, MinNodeCount: tier.MinNodeCount, DefaultNodeCount: tier.DefaultNodeCount, MaxNodeCount: tier.MaxNodeCount,
		MinNodePrice: tier.MinNodePrice, DefaultNodePrice: tier.DefaultNodePrice, MaxNodePrice: tier.MaxNodePrice,
		NodeSaleDuration:         tier.NodeSaleDuration,
		NodeVestingCliffDuration: tier.NodeVestingCliffDuration, NodeVestingTotalDuration: tier.NodeVestingTotalDuration,
		GovernanceVotingPeriod: tier.GovernanceVotingPeriod, GovernanceTimelock: tier.GovernanceTimelock,
		GraduationMinTradingDuration: tier.GraduationMinTradingDuration, GraduationNotice: tier.GraduationNotice,
		GraduationVolumeWindow: tier.GraduationVolumeWindow, CurveParamsHash: tier.CurveParamsHash, CurvePointsHash: tier.CurvePointsHash, Enabled: tier.Enabled,
		CurveCodeHash: tier.CurveCodeHash, CurveRuntimeCodeHash: tier.CurveRuntimeCodeHash, CurveFactoryCreated: tier.CurveFactoryCreated,
		CurveRegistered: tier.CurveRegistered, CurveProductionTable: tier.CurveProductionTable, DependencyIntegrityVerified: tier.DependencyIntegrityVerified,
		CurveFinalized: tier.CurveFinalized, CurveModel: tier.CurveModel, CurvePointCount: tier.CurvePointCount,
		CurveX1: tier.CurveX1, CurveX2: tier.CurveX2, CurveReferenceSupply: tier.CurveReferenceSupply, CurveReferencePrice: tier.CurveReferencePrice,
		BuyFeeRatePPM: tier.BuyFeeRatePPM, SellFeeRatePPM: tier.SellFeeRatePPM, ProfitTaxRatePPM: tier.ProfitTaxRatePPM,
		FeeFloorBps: tier.FeeFloorBps, FeeNodeBps: tier.FeeNodeBps, FeeIssuerBps: tier.FeeIssuerBps, FeePlatformBps: tier.FeePlatformBps,
		TaxFloorBps: tier.TaxFloorBps, TaxNodeBps: tier.TaxNodeBps, TaxIssuerBps: tier.TaxIssuerBps, TaxPlatformBps: tier.TaxPlatformBps,
		EconomicRatesMutable: false, EconomicPolicyMutable: true, EconomicPolicyScope: "future_projects", FloorShareMutable: true, PlatformShareMutable: true,
		DistributionPolicyMutable: true, DistributionPolicyScope: "future_projects",
		AllowedGovernanceParamIDs: []int{4, 5, 6, 7, 8, 9, 10, 11, 12},
		IntegritySnapshotBlock:    tier.IntegritySnapshotBlock,
	}
}

func canonicalScaleTierName(tierID string) string {
	deployment, err := loadCanonicalDeployment()
	if err != nil || !strings.EqualFold(deployment.Params.ScaleTier, tierID) {
		return ""
	}
	return deployment.Params.ScaleTierName
}

func protocolStableDecimals() int {
	deployment, err := loadCanonicalDeployment()
	if err != nil || deployment.Params.StableDecimals == 0 {
		return 6
	}
	return int(deployment.Params.StableDecimals)
}

func protocolStableSymbol() string { return "USDGTest" }

func isBytes32Hex(value string) bool {
	if len(value) != 66 || !strings.HasPrefix(value, "0x") {
		return false
	}
	for _, ch := range value[2:] {
		if !((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F')) {
			return false
		}
	}
	return true
}
