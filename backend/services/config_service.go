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
	canonicalProtocolVersion             = "seedx_sepolia_20260726_1a7f3ee7"
	canonicalSourceBundleHash            = "0x1a7f3ee7fe7c7a2a37df3856636f1a48acb6243862044ab0a51f999f45993e6d"
	canonicalDeploymentStartBlock uint64 = 11354113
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
		RPCURL: strings.TrimSpace(deployment.Network.RPC), ExplorerURL: deployment.Network.Explorer,
		StableTokenAddress: strings.ToLower(deployment.Contracts.USDGTest), StableTokenSymbol: "USDGTest", StableTokenDecimals: deployment.Params.StableDecimals,
		PlatformAddress: strings.ToLower(deployment.Contracts.SeedXPlatform), PlatformMultisig: strings.ToLower(deployment.Contracts.PlatformMultisig),
		PlatformPayout: strings.ToLower(deployment.Roles.PlatformPayout), PlatformAdmin: strings.ToLower(deployment.Roles.PlatformAdmin), CreationFeeAdmin: strings.ToLower(deployment.Roles.CreationFeeAdmin),
		CurveTableRegistry: strings.ToLower(deployment.Contracts.CurveTableRegistry), ProjectImplementation: strings.ToLower(deployment.Contracts.SeedXProjectImplementation), ProjectRules: strings.ToLower(deployment.Contracts.SeedXProjectRules),
		GraduationAdapter: strings.ToLower(deployment.Contracts.UniswapV4GraduationAdapter), GraduationEnabled: graduationEnabled,
		GraduationDisabledReason: graduationDisabledReason, BridgeEnabled: bridgeEnabled, BridgeDisabledReason: bridgeDisabledReason,
		UniswapV4Hook: strings.ToLower(deployment.Contracts.SeedXUniswapV4Hook), UniswapV4PositionManager: strings.ToLower(deployment.Contracts.UniswapV4PositionManager),
		UniswapV4PoolManager: strings.ToLower(deployment.Contracts.UniswapV4PoolManager), UniswapV4Permit2: strings.ToLower(deployment.Contracts.UniswapV4Permit2),
		CreationFee: formatDecimalUnits(creationFee, int(deployment.Params.StableDecimals)), SourceBundleHash: strings.ToLower(deployment.Build.SourceBundleHash), DeploymentStartBlock: deployment.DeploymentStartBlock,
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
		return nil, errors.New("canonical deployment does not exactly match the SeedX Sepolia 20260726 handoff")
	}
	return &deployment, nil
}

func matchesCanonicalSepoliaDeployment(deployment *models.SeedXDeployment) bool {
	if deployment == nil || deployment.Network.ChainID != 11155111 || deployment.Params.StableDecimals != 6 ||
		deployment.Params.StableUnit != "1000000" || deployment.ProtocolVersion != canonicalProtocolVersion ||
		deployment.DeploymentStartBlock != canonicalDeploymentStartBlock ||
		!sameHash(deployment.Build.SourceBundleHash, canonicalSourceBundleHash) {
		return false
	}
	addresses := [][2]string{
		{deployment.Contracts.USDGTest, "0x4a9Aa559819F0614265C7D860952a370318C50fD"},
		{deployment.Contracts.CurveTableRegistry, "0x4b908c863C56CBD57c60Ed3ceCC34A1F4d6a5240"},
		{deployment.Contracts.CurveTable, "0xe1FbA9411Fd12f59bb6440C8B299b1Ced876F48A"},
		{deployment.Contracts.SeedXProjectRules, "0xc3A9Ceec9a468cA2bC3833C53e79B54C3ADE4932"},
		{deployment.Contracts.SeedXProjectImplementation, "0x03C77316D7f6Ce6f746Eedca4f8323fcDA2646f3"},
		{deployment.Contracts.PlatformMultisig, "0xda33C6909419e0010E381526D8dA802951b76cFa"},
		{deployment.Contracts.SeedXPlatform, "0x870235185e6FaF8dEBa62cc821e9A792d77C4558"},
		{deployment.Contracts.UniswapV4GraduationAdapter, "0xAc3f9b45860a9B07996dc943e272C23aFAB384F6"},
		{deployment.Contracts.SeedXUniswapV4Hook, "0x6f425EeBAf54e96Bf3ce266A6046adEaDe672200"},
		{deployment.Contracts.DemoNodeSaleProjectSXSN, "0x06Aa99A3246aA09f05628641009e7E769f00716a"},
		{deployment.Contracts.DemoGraduationProjectSXSG, "0x078B8A873A07f2B13D593Bc60a7aFa94d0e7BaaC"},
		{deployment.OfficialUniswapV4.PoolManager, "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543"},
		{deployment.OfficialUniswapV4.PositionManager, "0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4"},
		{deployment.OfficialUniswapV4.Permit2, "0x000000000022D473030F116dDEE9F6B43aC78BA3"},
		{deployment.Roles.PlatformPayout, deployment.Contracts.PlatformMultisig},
		{deployment.Roles.CreationFeeAdmin, deployment.Contracts.PlatformMultisig},
	}
	for _, pair := range addresses {
		if !sameAddress(pair[0], pair[1]) {
			return false
		}
	}
	return deployment.Params.GraduationVenue == 1 && deployment.Status.OfficialUniswapV4OnTestnet && deployment.Status.GraduationVerified &&
		sameHash(deployment.Params.ScaleTier, "0x86522805da929082b0e571cebd9f40404c0c87d96205c3ddb13fe05baacda0ac") &&
		sameHash(deployment.DependencyIntegrity.TrustedGraduationAdapterCodeHash, "0xc76a5080a588de51683bf1fbc3cd40e84f245a505943be7ab5eca46dabb4cd41") &&
		sameHash(deployment.DependencyIntegrity.PositionManagerCodeHash, "0xcffd746f78c2b50aafd19076bbe9c48f14446e5248fc5d76b9b4896610e51aab") &&
		sameHash(deployment.DependencyIntegrity.PoolManagerCodeHash, "0x09930125a49f5b95caf8052991cc14d1240dca8b43f42b899115b86867e4bce1") &&
		sameHash(deployment.DependencyIntegrity.Permit2CodeHash, "0x96d9f5c3f0fb0423426b7f970186235b7347027f4e5c19c40c412b7d97fc3751")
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
		MaxNodePurchaseBps: tier.MaxNodePurchaseBps, NodeSaleDuration: tier.NodeSaleDuration,
		GovernanceVotingPeriod: tier.GovernanceVotingPeriod, GovernanceTimelock: tier.GovernanceTimelock,
		GraduationMinTradingDuration: tier.GraduationMinTradingDuration, GraduationNotice: tier.GraduationNotice,
		GraduationVolumeWindow: tier.GraduationVolumeWindow, CurveParamsHash: tier.CurveParamsHash, CurvePointsHash: tier.CurvePointsHash, Enabled: tier.Enabled,
		CurveCodeHash: tier.CurveCodeHash, CurveRuntimeCodeHash: tier.CurveRuntimeCodeHash, CurveFactoryCreated: tier.CurveFactoryCreated,
		CurveRegistered: tier.CurveRegistered, CurveProductionTable: tier.CurveProductionTable, DependencyIntegrityVerified: tier.DependencyIntegrityVerified,
		IntegritySnapshotBlock: tier.IntegritySnapshotBlock,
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
