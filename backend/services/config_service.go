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
	canonicalProtocolVersion             = "seedx_robinhood_20260725"
	canonicalSourceBundleHash            = "0x1c2c23a71f8473748d4e4b6515b8d6b24735de792846a810c0540ea90d4651e5"
	canonicalDeploymentStartBlock uint64 = 93176831
)

func NewConfigService() *ConfigService { return &ConfigService{} }

func (s *ConfigService) GetPublicConfig() (*models.PublicConfigResponse, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	tier, ok := loadScaleTierConfig(deployment.Params.ScaleTier)
	if !ok {
		return nil, errors.New("configured Robinhood scale tier is unavailable on chain")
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
	return &models.PublicConfigResponse{
		ProtocolVersion: deployment.ProtocolVersion, ChainID: deployment.Network.ChainID, ChainName: deployment.Network.Name,
		RPCURL: chainRPCURL(), ExplorerURL: deployment.Network.Explorer,
		StableTokenAddress: strings.ToLower(deployment.Contracts.USDGTest), StableTokenSymbol: "USDGTest", StableTokenDecimals: deployment.Params.StableDecimals,
		PlatformAddress: strings.ToLower(deployment.Contracts.SeedXPlatform), PlatformMultisig: strings.ToLower(deployment.Contracts.PlatformMultisig),
		PlatformPayout: strings.ToLower(deployment.Roles.PlatformPayout), PlatformAdmin: strings.ToLower(deployment.Roles.PlatformAdmin), CreationFeeAdmin: strings.ToLower(deployment.Roles.CreationFeeAdmin),
		CurveTableRegistry: strings.ToLower(deployment.Contracts.CurveTableRegistry), ProjectImplementation: strings.ToLower(deployment.Contracts.SeedXProjectImplementation), ProjectRules: strings.ToLower(deployment.Contracts.SeedXProjectRules),
		GraduationAdapter: strings.ToLower(deployment.Contracts.UniswapV4GraduationAdapter), GraduationEnabled: false,
		GraduationDisabledReason: "Graduation is disabled on Robinhood Testnet because the handoff only includes test-only Uniswap v4 dependencies.",
		UniswapV4Hook:            strings.ToLower(deployment.Contracts.SeedXUniswapV4Hook), UniswapV4PositionManager: strings.ToLower(deployment.Contracts.UniswapV4PositionManager),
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
		path := filepath.Join(directory, "deployments", "robinhood-testnet.json")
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
		return nil, errors.New("canonical deployments/robinhood-testnet.json is required")
	}
	var deployment models.SeedXDeployment
	if err := json.Unmarshal(raw, &deployment); err != nil {
		return nil, errors.New("invalid canonical deployment: " + err.Error())
	}
	deployment.ProtocolVersion = canonicalProtocolVersion
	deployment.DeploymentStartBlock = canonicalDeploymentStartBlock
	deployment.LatestProject = deployment.Contracts.DemoTradingProjectSXRT
	deployment.LatestProjectSymbol = "SXRT"
	if !matchesCanonicalRobinhoodDeployment(&deployment) {
		return nil, errors.New("canonical deployment does not exactly match the SeedX Robinhood 20260725 handoff")
	}
	return &deployment, nil
}

func matchesCanonicalRobinhoodDeployment(deployment *models.SeedXDeployment) bool {
	if deployment == nil || deployment.Network.ChainID != 46630 || deployment.Params.StableDecimals != 6 ||
		deployment.Params.StableUnit != "1000000" || !sameHash(deployment.Build.SourceBundleHash, canonicalSourceBundleHash) {
		return false
	}
	addresses := [][2]string{
		{deployment.Contracts.USDGTest, "0x4a9Aa559819F0614265C7D860952a370318C50fD"},
		{deployment.Contracts.CurveTableRegistry, "0xda33C6909419e0010E381526D8dA802951b76cFa"},
		{deployment.Contracts.CurveTable, "0x0a725A72e7210cFe04B4b24BC101F72Ab5Fa8ccE"},
		{deployment.Contracts.SeedXProjectRules, "0x870235185e6FaF8dEBa62cc821e9A792d77C4558"},
		{deployment.Contracts.SeedXProjectImplementation, "0x6fc68689f98Dd019fd126A01F714f10D093be4e3"},
		{deployment.Contracts.PlatformMultisig, "0x71e3d6BD7ce3D721AfcFb3E137b6E019765c59A6"},
		{deployment.Contracts.SeedXPlatform, "0xcBfC14A8e46ABe8e21dC584E357c1b4C08eD0F32"},
		{deployment.Contracts.UniswapV4GraduationAdapter, "0x23734abb1bc54E3C0aeF4e5D3169E188CBcb54Eb"},
		{deployment.Contracts.SeedXUniswapV4Hook, "0xCBB323D062246Cc63e43dA40F21Bd08e02CCe200"},
		{deployment.Contracts.DemoNodeSaleProjectSXRN, "0x1914c9b016355f210A747552B9DB0A5C8f2FCBA6"},
		{deployment.Contracts.DemoTradingProjectSXRT, "0xBb358FBD58c40566692154187a1480ecF8e19996"},
		{deployment.Roles.PlatformPayout, deployment.Contracts.PlatformMultisig},
		{deployment.Roles.CreationFeeAdmin, deployment.Contracts.PlatformMultisig},
	}
	for _, pair := range addresses {
		if !sameAddress(pair[0], pair[1]) {
			return false
		}
	}
	return deployment.Params.GraduationVenue == 1 && deployment.Status.GraduationFrontendMustBeDisabledOnChainID &&
		sameHash(deployment.Params.ScaleTier, "0x5f29312cab093eb64e4389e74702bf966d293cc5adcf2539d4ad56ec101ee7ff") &&
		sameHash(deployment.DependencyIntegrity.TrustedGraduationAdapterCodeHash, "0xb735e8046373b5d9e276e9163ea1e26ef158289731f8f2913d7414b9082be534") &&
		sameHash(deployment.DependencyIntegrity.PositionManagerCodeHash, "0x42cb2bb38cd93e376f2398f40f321081b56a970e6191426c210c9c54219a1bd2") &&
		sameHash(deployment.DependencyIntegrity.PoolManagerCodeHash, "0x0ad363cc5ed17ef94c87cd8e71fd435fec918eb180c89e56aa51d32fb4557185") &&
		sameHash(deployment.DependencyIntegrity.Permit2CodeHash, "0xb932753ef2da780e278ed1c6452b40928371e0805031600f13aaa4f3cf9f87e9")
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
