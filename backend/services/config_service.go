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
	canonicalProtocolVersion             = "seedx_robinhood_mainnet_20260831_01982a11"
	canonicalReleaseType                 = "mainnet-deployment-manifest-declared"
	canonicalSourceBundleHash            = "0x01982a11831599cf680b715e4ca2ddd8e0df9a1ccf581265107c0931c4d1bc27"
	canonicalDeploymentStartBlock uint64 = 50460022
	canonicalDeploymentFile              = "robinhood-mainnet.json"
)

func NewConfigService() *ConfigService { return &ConfigService{} }

func (s *ConfigService) GetPublicConfig() (*models.PublicConfigResponse, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	tier, ok := loadScaleTierConfig(deployment.Params.ScaleTier)
	if !ok {
		return nil, errors.New("configured Robinhood mainnet scale tier is unavailable on chain")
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
		bridgeDisabledReason = "Cross-chain bridge is disabled by the active Robinhood mainnet profile."
	}
	return &models.PublicConfigResponse{
		ProtocolVersion: deployment.ProtocolVersion, ChainID: deployment.Network.ChainID, ChainName: deployment.Network.Name,
		ReleaseType: deployment.ReleaseType, DeploymentComplete: deployment.Status.DeploymentComplete,
		GraduationsComplete: deployment.Status.GraduationsComplete, ReleaseLive: deployment.Status.Live, ReleaseNote: deployment.Status.Note,
		RPCURL: deployment.Network.RPC, ExplorerURL: deployment.Network.Explorer,
		StableTokenAddress: strings.ToLower(deployment.Contracts.StableToken), StableTokenSymbol: "USDG", StableTokenDecimals: deployment.Params.StableDecimals,
		PlatformAddress: strings.ToLower(deployment.Contracts.SeedXPlatform), PlatformMultisig: strings.ToLower(deployment.Contracts.PlatformMultisig),
		PlatformPayout: strings.ToLower(deployment.Roles.PlatformPayout), PlatformAdmin: strings.ToLower(deployment.Roles.PlatformAdmin), CreationFeeAdmin: strings.ToLower(deployment.Roles.CreationFeeAdmin),
		CurveTableRegistry: strings.ToLower(deployment.Contracts.CurveTableRegistry), ProjectImplementation: strings.ToLower(deployment.Contracts.SeedXProjectImplementation), ProjectRules: strings.ToLower(deployment.Contracts.SeedXProjectRules),
		GraduationAdapter: strings.ToLower(deployment.Contracts.UniswapV4GraduationAdapter), GraduationEnabled: graduationEnabled,
		GraduationDisabledReason: graduationDisabledReason, BridgeEnabled: bridgeEnabled, BridgeDisabledReason: bridgeDisabledReason,
		UniswapV4Hook: strings.ToLower(deployment.Contracts.SeedXUniswapV4Hook), UniswapV4PositionManager: strings.ToLower(deployment.Contracts.UniswapV4PositionManager),
		UniswapV4PoolManager: strings.ToLower(deployment.Contracts.UniswapV4PoolManager), UniswapV4Permit2: strings.ToLower(deployment.Contracts.UniswapV4Permit2),
		CreationFee: formatDecimalUnits(creationFee, int(deployment.Params.StableDecimals)), NodeRaiseTarget: formatDecimalUnits(mustPositiveInteger(deployment.Params.NodeRaiseTarget), int(deployment.Params.StableDecimals)), SourceBundleHash: strings.ToLower(deployment.Build.SourceBundleHash), DeploymentStartBlock: deployment.DeploymentStartBlock,
		ScaleTiers: []models.ScaleTierSnapshot{scaleTierSnapshot(tier)}, DependencyIntegrity: dependencyIntegrity,
		CallerPolicy: models.CallerPolicyConfig{
			ChainCallerTypeRestriction: false,
			AcceptedCallers:            []string{"eoa", "eip7702", "contract"},
			IdentityBasis:              "msg.sender",
			ContractSignatureSupport:   "erc1271_not_implemented",
		},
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
	if !matchesCanonicalMainnetDeployment(&deployment) {
		return nil, errors.New("canonical deployment does not exactly match the SeedX Robinhood mainnet 20260831 release")
	}
	deployment.ReleaseType = canonicalReleaseType
	deployment.Status.DeploymentComplete = deployment.Status.ContractDeploymentComplete && deployment.Status.DualRPCVerified
	deployment.Status.Live = deployment.Status.DeploymentComplete
	deployment.Status.GraduationsComplete = deployment.Status.GraduationVerified && deployment.Status.GraduationTestedAgainstOfficialUniswapV4
	return &deployment, nil
}

func matchesCanonicalMainnetDeployment(deployment *models.SeedXDeployment) bool {
	if deployment == nil || !deployment.Status.ContractDeploymentComplete || !deployment.Status.DualRPCVerified ||
		!deployment.Status.CurveV2AcceptanceVerified || !deployment.Status.EconomicPolicyVerified ||
		!deployment.Status.DistributionPolicyVerified || !deployment.Status.CallerCompatibilityVerified ||
		!deployment.Status.GraduationVerified || !deployment.Status.GraduationTestedAgainstOfficialUniswapV4 ||
		deployment.Network.ChainID != 4663 || deployment.Params.StableDecimals != 6 ||
		deployment.Params.StableUnit != "1000000" || deployment.ProtocolVersion != canonicalProtocolVersion ||
		deployment.DeploymentStartBlock != canonicalDeploymentStartBlock ||
		!sameHash(deployment.Build.SourceBundleHash, canonicalSourceBundleHash) {
		return false
	}
	addresses := [][2]string{
		{deployment.Contracts.StableToken, "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168"},
		{deployment.Contracts.CurveTableRegistry, "0x88653aF9cA5Eb099C56c3C2Aa9Bb3a5f509BB329"},
		{deployment.Contracts.CurveTable, "0xD24C48030Fd52a165D5791547425E08Ff677088E"},
		{deployment.Contracts.SeedXProjectRules, "0xA6DA876fFDdaFe568F9368B024b6de4dFB3F76F1"},
		{deployment.Contracts.SeedXProjectImplementation, "0x68b72f27feD6B66c2EF251212553ACC145AAd83c"},
		{deployment.Contracts.PlatformMultisig, "0x9a0f377e38Bb28c57470E54029417c876AfE137d"},
		{deployment.Contracts.SeedXPlatform, "0x91D07C564F2576cf2cAb6AfC24C2992224150FeA"},
		{deployment.Contracts.UniswapV4GraduationAdapter, "0xaD14404b05844EF716477d52B8c1793c16C5a408"},
		{deployment.Contracts.SeedXUniswapV4Hook, "0xDcebD292B5C2F86Dd4050bb764f1F9E429126200"},
		{deployment.OfficialUniswapV4.PoolManager, "0x8366a39CC670B4001A1121B8F6A443A643e40951"},
		{deployment.OfficialUniswapV4.PositionManager, "0x58daec3116aae6D93017bAAea7749052E8a04fA7"},
		{deployment.OfficialUniswapV4.Permit2, "0x000000000022D473030F116dDEE9F6B43aC78BA3"},
		{deployment.OfficialUniswapV4.StateView, "0xF3334192D15450CdD385c8B70e03f9A6bD9E673b"},
		{deployment.OfficialUniswapV4.Quoter, "0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94"},
		{deployment.OfficialUniswapV4.UniversalRouter, "0x8876789976dEcBfCbBbe364623C63652db8C0904"},
		{deployment.OfficialUniswapV4.WETH, "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73"},
		{deployment.Roles.PlatformPayout, deployment.Contracts.PlatformMultisig},
		{deployment.Roles.CreationFeeAdmin, deployment.Contracts.PlatformMultisig},
		{deployment.Roles.PlatformAdmin, deployment.Contracts.PlatformMultisig},
	}
	for _, pair := range addresses {
		if !sameAddress(pair[0], pair[1]) {
			return false
		}
	}
	return deployment.Params.GraduationVenue == 1 && deployment.Params.NodeRaiseTarget == "30000000000" &&
		deployment.Params.NodeCount == 150 && deployment.Params.NodePrice == "200000000" &&
		deployment.Params.MaxNodesPerAddress == 150 &&
		deployment.Params.TimeConfig.NodeSaleDuration == 7_776_000 &&
		deployment.Params.TimeConfig.NodeVestingCliffDuration == 2_592_000 &&
		deployment.Params.TimeConfig.NodeVestingTotalDuration == 31_536_000 &&
		deployment.Params.TimeConfig.GovernanceVotingPeriod == 604_800 &&
		deployment.Params.TimeConfig.GovernanceTimelock == 86_400 &&
		deployment.Params.TimeConfig.GraduationMinTradingDuration == 15_552_000 &&
		deployment.Params.TimeConfig.GraduationNotice == 604_800 &&
		deployment.Params.TimeConfig.GraduationVolumeWindow == 2_592_000 &&
		deployment.Params.TimeConfig.GraduationTurnoverBps == 1_000 &&
		len(deployment.Projects) == 0 && deployment.LatestProject == "" &&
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
		sameHash(deployment.Params.ScaleTier, "0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922") &&
		sameHash(deployment.Params.CurveParamsHash, "0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a") &&
		sameHash(deployment.Params.CurvePointsHash, "0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62") &&
		sameHash(deployment.DependencyIntegrity.SeedXPlatformCodeHash, "0xe36d5ecdccaa1c3eb1a9dde3c7d5b73cbcc1cfbf4ea8a027ae462f2e63da3e02") &&
		sameHash(deployment.DependencyIntegrity.TrustedGraduationAdapterCodeHash, "0x901fca450278856834cf4f94ceab3634342e4cbc5d123ffd9d90a88d8d733adb") &&
		sameHash(deployment.DependencyIntegrity.SeedXUniswapV4HookCodeHash, "0x71f43d0094f81fdfed0c53e2ed583b4cb44e6559c046b6e044a6d91cc58bb9a1") &&
		sameHash(deployment.DependencyIntegrity.PositionManagerCodeHash, "0xc873e135dc9aaec88489cfbad146b4cb49d6a32e0d80326377784b7ba17670b2") &&
		sameHash(deployment.DependencyIntegrity.PoolManagerCodeHash, "0xbd3881180b547f5fe817545743cfb4343e96b1bc6640dcd70c106b0066e95626") &&
		sameHash(deployment.DependencyIntegrity.Permit2CodeHash, "0x5208783f52488f7d3493e5e38311ab707c1d75457fe472a19b0b4d57d66a7fca") &&
		sameHash(deployment.DependencyIntegrity.StableTokenCodeHash, "0x864cc9ad53b338b82da1f7cab85ab0b3d5c8861acb422b6fec63cf36234f36a6") &&
		sameAddress(deployment.DependencyIntegrity.StableTokenImplementation, "0x68184C449E1a8f34fA18d289737129FD27B66f8F") &&
		sameHash(deployment.DependencyIntegrity.StableTokenImplementationCodeHash, "0x3a551ac5c744af57e68a1d1431ac403c0f516ffd7d224a75746aee11fc4f3baf") &&
		sameHash(deployment.DependencyIntegrity.WETHCodeHash, "0x5706be52f64875fee65a2cec0d80e47a23d8793cbe85d214b48445e2d05f5353")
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
		GraduationVolumeWindow: tier.GraduationVolumeWindow, GraduationTurnoverBps: tier.GraduationTurnoverBps,
		CurveParamsHash: tier.CurveParamsHash, CurvePointsHash: tier.CurvePointsHash, Enabled: tier.Enabled,
		CurveCodeHash: tier.CurveCodeHash, CurveRuntimeCodeHash: tier.CurveRuntimeCodeHash, CurveFactoryCreated: tier.CurveFactoryCreated,
		CurveRegistered: tier.CurveRegistered, CurveProductionTable: tier.CurveProductionTable, DependencyIntegrityVerified: tier.DependencyIntegrityVerified,
		CurveFinalized: tier.CurveFinalized, CurveModel: tier.CurveModel, CurvePointCount: tier.CurvePointCount,
		CurveX1: tier.CurveX1, CurveX2: tier.CurveX2, CurveReferenceSupply: tier.CurveReferenceSupply, CurveReferencePrice: tier.CurveReferencePrice,
		BuyFeeRatePPM: tier.BuyFeeRatePPM, SellFeeRatePPM: tier.SellFeeRatePPM, ProfitTaxRatePPM: tier.ProfitTaxRatePPM,
		FeeFloorBps: tier.FeeFloorBps, FeeNodeBps: tier.FeeNodeBps, FeeIssuerBps: tier.FeeIssuerBps, FeePlatformBps: tier.FeePlatformBps,
		TaxFloorBps: tier.TaxFloorBps, TaxNodeBps: tier.TaxNodeBps, TaxIssuerBps: tier.TaxIssuerBps, TaxPlatformBps: tier.TaxPlatformBps,
		EconomicRatesMutable: false, EconomicPolicyMutable: true, EconomicPolicyScope: "future_projects", FloorShareMutable: true, PlatformShareMutable: true,
		DistributionPolicyMutable: true, DistributionPolicyScope: "future_projects",
		AllowedGovernanceParamIDs: []int{4, 5, 6, 7, 8, 9, 10, 11, 12, 13},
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

func protocolStableSymbol() string { return "USDG" }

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
