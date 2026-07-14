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
		ScaleTiers: tiers,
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
	for _, path := range []string{filepath.Join(root, "deployments", "bsc-testnet.json"), filepath.Join(root, "..", "deployments", "bsc-testnet.json")} {
		if data, readErr := os.ReadFile(path); readErr == nil {
			raw = data
			break
		}
	}
	if len(raw) == 0 {
		return nil, errors.New("canonical deployments/bsc-testnet.json is required")
	}
	var deployment models.SeedXDeployment
	if err := json.Unmarshal(raw, &deployment); err != nil {
		return nil, errors.New("invalid canonical deployment: " + err.Error())
	}
	if deployment.ProtocolVersion != "seedx_20260714_9db55ede" || !strings.EqualFold(deployment.Build.SourceBundleHash, "0x9db55ede060394925c36c5b302ba91cdfe5721cc642dbde79cf665f7178fbac7") || deployment.DeploymentStartBlock == 0 || deployment.Network.ChainID == 0 ||
		!common.IsHexAddress(deployment.Contracts.SeedXPlatform) || !common.IsHexAddress(deployment.Contracts.USDTTest) ||
		!common.IsHexAddress(deployment.Contracts.PlatformMultisig) || !common.IsHexAddress(deployment.Contracts.CurveTableRegistry) || !common.IsHexAddress(deployment.Contracts.SeedXProjectRules) ||
		!common.IsHexAddress(deployment.Contracts.SeedXProjectImplementation) || !common.IsHexAddress(deployment.Contracts.PancakeInfinityCLGraduationAdapter) ||
		!common.IsHexAddress(deployment.Contracts.SeedXInfinityHook) || !isBytes32Hex(deployment.Params.ScaleTier) {
		return nil, errors.New("canonical deployment is missing required SeedX 20260714 fields")
	}
	return &deployment, nil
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
