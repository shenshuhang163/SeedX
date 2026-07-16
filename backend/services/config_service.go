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
	canonicalProtocolVersion             = "seedx_20260715_26360957"
	canonicalSourceBundleHash            = "0x263609570a3c74040cae2a18184c3851de4104c5077ae9e9724af76750cf355f"
	canonicalDeploymentStartBlock uint64 = 119288707
)

func NewConfigService() *ConfigService { return &ConfigService{} }

func (s *ConfigService) GetPublicConfig() (*models.PublicConfigResponse, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	tiers := make([]models.ScaleTierSnapshot, 0, len(deployment.ScaleTiers))
	for _, configured := range deployment.ScaleTiers {
		tier, ok := loadScaleTierConfig(configured.ID)
		if !ok {
			return nil, errors.New("configured scale tier is unavailable on chain: " + configured.Name)
		}
		tier.TierName = configured.Name
		tiers = append(tiers, scaleTierSnapshot(tier))
	}
	if len(tiers) == 0 {
		return nil, errors.New("canonical deployment has no scale tiers")
	}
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
		StableTokenAddress: strings.ToLower(deployment.Contracts.USDTTest), StableTokenSymbol: "USDTTest", StableTokenDecimals: 18,
		PlatformAddress: strings.ToLower(deployment.Contracts.SeedXPlatform), PlatformMultisig: strings.ToLower(deployment.Contracts.PlatformMultisig),
		PlatformPayout: strings.ToLower(deployment.Deployer.PlatformPayout), PlatformAdmin: strings.ToLower(deployment.Deployer.PlatformAdmin), CreationFeeAdmin: strings.ToLower(deployment.Deployer.CreationFeeAdmin),
		CurveTableRegistry: strings.ToLower(deployment.Contracts.CurveTableRegistry), ProjectImplementation: strings.ToLower(deployment.Contracts.SeedXProjectImplementation), ProjectRules: strings.ToLower(deployment.Contracts.SeedXProjectRules),
		GraduationAdapter: strings.ToLower(deployment.Contracts.PancakeInfinityCLGraduationAdapter), InfinityHook: strings.ToLower(deployment.Contracts.SeedXInfinityHook),
		InfinityPositionManager: strings.ToLower(deployment.Contracts.PancakeInfinityCLPositionManager), InfinityPoolManager: strings.ToLower(deployment.Contracts.PancakeInfinityCLPoolManager), InfinityPermit2: strings.ToLower(deployment.Contracts.PancakeInfinityPermit2),
		CreationFee: formatDecimalUnits(creationFee, 18), SourceBundleHash: strings.ToLower(deployment.Build.SourceBundleHash), DeploymentStartBlock: deployment.DeploymentStartBlock,
		ScaleTiers: tiers, DependencyIntegrity: dependencyIntegrity,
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
		path := filepath.Join(directory, "deployments", "bsc-testnet.json")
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
		return nil, errors.New("canonical deployments/bsc-testnet.json is required")
	}
	var deployment models.SeedXDeployment
	if err := json.Unmarshal(raw, &deployment); err != nil {
		return nil, errors.New("invalid canonical deployment: " + err.Error())
	}
	if !matchesCanonical20260715Deployment(&deployment) {
		return nil, errors.New("canonical deployment does not exactly match the SeedX 20260715 handoff")
	}
	return &deployment, nil
}

func matchesCanonical20260715Deployment(deployment *models.SeedXDeployment) bool {
	if deployment == nil || deployment.ProtocolVersion != canonicalProtocolVersion ||
		!sameHash(deployment.Build.SourceBundleHash, canonicalSourceBundleHash) ||
		deployment.DeploymentStartBlock != canonicalDeploymentStartBlock || deployment.Network.ChainID != 97 {
		return false
	}
	addresses := [][2]string{
		{deployment.Contracts.USDTTest, "0x4d4d433Ca851f147A95350aF1c9bC05d3253fBff"},
		{deployment.Contracts.CurveTableRegistry, "0x44491cbCb4B8C886906dA02f652B8b3e098e1f98"},
		{deployment.Contracts.StandardDebugCurveTable, "0x7B4d8BFc3c16A7c0C144b650A839bC66181D0094"},
		{deployment.Contracts.StandardProdSimCurveTable, "0x465352E31032e54fe4203FBe59ab83B2ca34d299"},
		{deployment.Contracts.PancakeInfinityCLGraduationAdapter, "0x91B788BB29d2FA4Aaa008352B08eDfb6165A578D"},
		{deployment.Contracts.SeedXInfinityHook, "0x410cfE9fBe1f29280EdFD46320106e477D6630a3"},
		{deployment.Contracts.SeedXProjectRules, "0xD5D1ECc29D94697ac9CbbfcbE7120CebC066f10d"},
		{deployment.Contracts.PancakeInfinityCLPositionManager, "0x77DedB52EC6260daC4011313DBEE09616d30d122"},
		{deployment.Contracts.PancakeInfinityCLPoolManager, "0x36A12c70c9Cf64f24E89ee132BF93Df2DCD199d4"},
		{deployment.Contracts.PancakeInfinityPermit2, "0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768"},
		{deployment.Contracts.SeedXProjectImplementation, "0x31D3B0366A03BC0D96F20eDA9a31933bD710B3A8"},
		{deployment.Contracts.PlatformMultisig, "0xDb11Ba2E85dbfcD00d57c6790eb38540E4E6F5f2"},
		{deployment.Contracts.SeedXPlatform, "0x4810c17427eE96ef030824Cb913677159FA3d840"},
		{deployment.Contracts.DemoProjectSDXT, "0x7191C6bA87985AA63C0f215613C6E8995649236f"},
		{deployment.Deployer.Owner, "0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92"},
		{deployment.Deployer.PlatformPayout, "0xDb11Ba2E85dbfcD00d57c6790eb38540E4E6F5f2"},
		{deployment.Deployer.PlatformAdmin, "0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92"},
		{deployment.Deployer.CreationFeeAdmin, "0xDb11Ba2E85dbfcD00d57c6790eb38540E4E6F5f2"},
	}
	for _, pair := range addresses {
		if !sameAddress(pair[0], pair[1]) {
			return false
		}
	}

	hashes := [][2]string{
		{deployment.ExternalCodeHashes.PancakeInfinityCLPositionManager, "0x9fce71cc1babd30d64dcdb650b945f1e88266e3a9b102f64c216a4408732b8c8"},
		{deployment.ExternalCodeHashes.PancakeInfinityCLPoolManager, "0x192138d14ba967c6305d8d8a08b522c643fc3cd7749c6def5b1ab45c586ff21d"},
		{deployment.ExternalCodeHashes.PancakeInfinityPermit2, "0x1deb48ad28de823cb81b30a5709610395d483db4d377fdcf0dbf3f7df8ea94d7"},
		{deployment.DependencyIntegrity.Platform.TrustedGraduationAdapterCodeHash, "0x7ca1b64930aadb3121a1dee64ac83ce8b808f3343b2a42cbcfc9e043777886e4"},
		{deployment.DependencyIntegrity.Adapter.PositionManagerCodeHash, "0x9fce71cc1babd30d64dcdb650b945f1e88266e3a9b102f64c216a4408732b8c8"},
		{deployment.DependencyIntegrity.Adapter.PoolManagerCodeHash, "0x192138d14ba967c6305d8d8a08b522c643fc3cd7749c6def5b1ab45c586ff21d"},
		{deployment.DependencyIntegrity.Adapter.Permit2CodeHash, "0x1deb48ad28de823cb81b30a5709610395d483db4d377fdcf0dbf3f7df8ea94d7"},
		{deployment.DependencyIntegrity.Curves.StandardDebug.ParamsHash, "0xad52a1baa3ae174936c46811fe41252ae12f6b0a20ec374e6df735d9c4e86c5b"},
		{deployment.DependencyIntegrity.Curves.StandardDebug.PointsHash, "0x930506fc8107dce459fb8e6ac0a83c41602d7e8b6020496b53f4a4cfbba7acf3"},
		{deployment.DependencyIntegrity.Curves.StandardDebug.CodeHash, "0x98ca28d674b29108968ad9530890965e1bf5c8c0a151d97e39ed9cf485d04e5e"},
		{deployment.DependencyIntegrity.Curves.StandardProdSim.ParamsHash, "0x84fc393fc1e00c6ae6db4e46ce3355f7999066e7f88e70f0f7fe36a82d566bb9"},
		{deployment.DependencyIntegrity.Curves.StandardProdSim.PointsHash, "0x566c311629d4c809645f94f02bbd4ee14f35f90256fab8c12b09f6bfc8d8b115"},
		{deployment.DependencyIntegrity.Curves.StandardProdSim.CodeHash, "0xe6a815f2acff3db2e082d9884349542c7cde69adf779e2504740ee94f293e6fe"},
	}
	for _, pair := range hashes {
		if !sameHash(pair[0], pair[1]) {
			return false
		}
	}
	if !sameAddress(deployment.DependencyIntegrity.Platform.CurveRegistry, deployment.Contracts.CurveTableRegistry) ||
		!sameAddress(deployment.DependencyIntegrity.Platform.TrustedGraduationAdapter, deployment.Contracts.PancakeInfinityCLGraduationAdapter) ||
		!deployment.DependencyIntegrity.Curves.StandardDebug.FactoryCreated || deployment.DependencyIntegrity.Curves.StandardDebug.ProductionTable ||
		!deployment.DependencyIntegrity.Curves.StandardProdSim.FactoryCreated || !deployment.DependencyIntegrity.Curves.StandardProdSim.ProductionTable ||
		len(deployment.ScaleTiers) != 2 || deployment.ScaleTiers[0].Name != "standard-debug" ||
		!sameHash(deployment.ScaleTiers[0].ID, "0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4") ||
		deployment.ScaleTiers[1].Name != "standard-prod-sim" ||
		!sameHash(deployment.ScaleTiers[1].ID, "0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c") ||
		!sameHash(deployment.Params.ScaleTier, deployment.ScaleTiers[0].ID) ||
		!sameHash(deployment.Params.CurveParamsHash, deployment.DependencyIntegrity.Curves.StandardDebug.ParamsHash) ||
		!sameHash(deployment.Params.CurvePointsHash, deployment.DependencyIntegrity.Curves.StandardDebug.PointsHash) {
		return false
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
	if err != nil {
		return ""
	}
	for _, tier := range deployment.ScaleTiers {
		if strings.EqualFold(tier.ID, tierID) {
			return tier.Name
		}
	}
	return ""
}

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
