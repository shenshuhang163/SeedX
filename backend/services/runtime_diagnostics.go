package services

import (
	"fmt"
	"net/url"
	"strings"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/models"
)

func RuntimeConfigChecks() []models.RuntimeConfigCheck {
	checks := []models.RuntimeConfigCheck{}

	checks = append(checks, checkChainConfig()...)
	checks = append(checks, checkAuthConfig()...)
	checks = append(checks, checkWalletConnectConfig()...)
	checks = append(checks, checkAdminConfig()...)
	checks = append(checks, checkMultisigConfig()...)
	checks = append(checks, checkMySQLConfig()...)
	checks = append(checks, checkIndexerConfig()...)

	return checks
}

func checkIndexerConfig() []models.RuntimeConfigCheck {
	checks := []models.RuntimeConfigCheck{}
	inlineEnabled, _ := web.AppConfig.Bool("indexer_inline_enabled")
	if inlineEnabled {
		checks = append(checks, warnCheck("indexer.inline", "inline API indexer is enabled; disable it when the standalone worker is running"))
	} else {
		checks = append(checks, okCheck("indexer.inline", "standalone worker owns indexing"))
	}
	batchSize, err := web.AppConfig.Int("indexer_event_address_batch_size")
	if err != nil || batchSize <= 0 || batchSize > 500 {
		checks = append(checks, errorCheck("indexer.event_batch_size", "indexer_event_address_batch_size must be between 1 and 500"))
	} else {
		checks = append(checks, okCheck("indexer.event_batch_size", "event address batching configured"))
	}
	concurrency, err := web.AppConfig.Int("indexer_state_concurrency")
	if err != nil || concurrency <= 0 || concurrency > 64 {
		checks = append(checks, errorCheck("indexer.state_concurrency", "indexer_state_concurrency must be between 1 and 64"))
	} else {
		checks = append(checks, okCheck("indexer.state_concurrency", "state refresh concurrency configured"))
	}
	shardCount, countErr := web.AppConfig.Int("indexer_shard_count")
	shardIndex, indexErr := web.AppConfig.Int("indexer_shard_index")
	if countErr != nil || shardCount <= 0 || shardCount > 128 || indexErr != nil || shardIndex < 0 || shardIndex >= shardCount {
		checks = append(checks, errorCheck("indexer.shard", "indexer shard requires count 1-128 and index in [0,count)"))
	} else {
		checks = append(checks, okCheck("indexer.shard", "indexer shard configured"))
	}
	return checks
}

func RuntimeConfigStatus(checks []models.RuntimeConfigCheck) string {
	status := "ok"
	for _, check := range checks {
		if check.Status == "fail" && check.Severity == "error" {
			return "degraded"
		}
		if check.Status == "warn" && status == "ok" {
			status = "warning"
		}
	}
	return status
}

func RuntimeConfigErrorMessages(checks []models.RuntimeConfigCheck) []string {
	messages := []string{}
	for _, check := range checks {
		if check.Status == "fail" && check.Severity == "error" {
			messages = append(messages, check.Name+": "+check.Message)
		}
	}
	return messages
}

func StrictRuntimeConfigEnabled() bool {
	enabled, err := web.AppConfig.Bool("config_strict_startup")
	return err == nil && enabled
}

func checkChainConfig() []models.RuntimeConfigCheck {
	checks := []models.RuntimeConfigCheck{}
	if !chainEnabled() {
		return append(checks, okCheck("chain.enabled", "chain integration disabled"))
	}

	rpcURL := chainRPCURL()
	if rpcURL == "" {
		checks = append(checks, errorCheck("chain.rpc_url", "chain_enabled=true but chain_rpc_url is empty"))
	} else if parsed, err := url.Parse(rpcURL); err != nil || parsed.Scheme == "" || parsed.Host == "" {
		checks = append(checks, errorCheck("chain.rpc_url", "chain_rpc_url is not a valid absolute URL"))
	} else {
		checks = append(checks, okCheck("chain.rpc_url", "chain RPC URL configured"))
	}
	fallbacks := splitCSV(web.AppConfig.DefaultString("chain_rpc_urls", ""))
	validFallbacks := 0
	for _, fallback := range fallbacks {
		parsed, err := url.Parse(fallback)
		if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
			checks = append(checks, warnCheck("chain.rpc_pool", "chain_rpc_urls contains an invalid HTTP endpoint"))
			continue
		}
		validFallbacks++
	}
	if validFallbacks == 0 {
		checks = append(checks, warnCheck("chain.rpc_pool", "no standby RPC endpoint is configured"))
	} else {
		checks = append(checks, okCheck("chain.rpc_pool", fmt.Sprintf("%d configured RPC pool endpoints", validFallbacks)))
	}

	id := chainID()

	if !common.IsHexAddress(chainPlatformContract()) {
		checks = append(checks, errorCheck("chain.platform_contract", "chain_platform_contract is not a valid EVM address"))
	} else if isZeroAddress(chainPlatformContract()) {
		checks = append(checks, errorCheck("chain.platform_contract", "chain_platform_contract is zero address"))
	} else {
		checks = append(checks, okCheck("chain.platform_contract", "platform contract configured"))
	}

	stableToken := strings.TrimSpace(web.AppConfig.DefaultString("chain_stable_token", ""))
	if !common.IsHexAddress(stableToken) {
		checks = append(checks, errorCheck("chain.stable_token", "chain_stable_token is not a valid EVM address"))
	} else if isZeroAddress(stableToken) {
		checks = append(checks, errorCheck("chain.stable_token", "chain_stable_token is zero address"))
	} else {
		checks = append(checks, okCheck("chain.stable_token", "stable token configured"))
	}
	adapter := strings.TrimSpace(web.AppConfig.DefaultString("chain_graduation_adapter_contract", ""))
	if !common.IsHexAddress(adapter) || isZeroAddress(adapter) {
		checks = append(checks, errorCheck("chain.graduation_adapter", "chain_graduation_adapter_contract is invalid"))
	} else {
		checks = append(checks, okCheck("chain.graduation_adapter", "Uniswap v4 graduation adapter configured"))
	}
	stateView := chainUniswapV4StateView()
	if !common.IsHexAddress(stateView) || isZeroAddress(stateView) {
		checks = append(checks, errorCheck("chain.uniswap_v4_state_view", "chain_uniswap_v4_state_view is invalid"))
	} else {
		checks = append(checks, okCheck("chain.uniswap_v4_state_view", "Uniswap v4 StateView configured"))
	}

	for _, address := range splitCSV(web.AppConfig.DefaultString("chain_project_addresses", "")) {
		if !common.IsHexAddress(address) {
			checks = append(checks, warnCheck("chain.project_addresses", "chain_project_addresses contains an invalid EVM address: "+address))
		}
	}
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		checks = append(checks, errorCheck("chain.canonical_deployment", err.Error()))
		return checks
	}
	if id != deployment.Network.ChainID {
		checks = append(checks, errorCheck("chain.id", fmt.Sprintf("chain_id must match %s (%d)", deployment.Network.Name, deployment.Network.ChainID)))
	} else {
		checks = append(checks, okCheck("chain.id", deployment.Network.Name+" chain id configured"))
	}
	startBlock, startErr := web.AppConfig.Int64("chain_deployment_start_block")
	protocolVersion := strings.TrimSpace(web.AppConfig.DefaultString("protocol_version", ""))
	multisig := strings.TrimSpace(web.AppConfig.DefaultString("platform_multisig_contract", ""))
	if !strings.EqualFold(chainPlatformContract(), deployment.Contracts.SeedXPlatform) ||
		!strings.EqualFold(stableToken, deployment.Contracts.StableToken) ||
		!strings.EqualFold(adapter, deployment.Contracts.UniswapV4GraduationAdapter) ||
		!strings.EqualFold(multisig, deployment.Contracts.PlatformMultisig) || startErr != nil || startBlock != int64(deployment.DeploymentStartBlock) ||
		protocolVersion != deployment.ProtocolVersion {
		checks = append(checks, errorCheck("chain.canonical_deployment", "runtime chain addresses, start block or protocol version do not match the active deployment file"))
	} else {
		checks = append(checks, okCheck("chain.canonical_deployment", "runtime configuration matches the active SeedX canonical deployment"))
	}
	return checks
}

func checkAuthConfig() []models.RuntimeConfigCheck {
	checks := []models.RuntimeConfigCheck{}
	if strings.TrimSpace(web.AppConfig.DefaultString("auth_domain", "")) == "" {
		checks = append(checks, errorCheck("auth.domain", "auth_domain is empty"))
	} else {
		checks = append(checks, okCheck("auth.domain", "auth domain configured"))
	}

	authURI := strings.TrimSpace(web.AppConfig.DefaultString("auth_uri", ""))
	if parsed, err := url.Parse(authURI); authURI == "" || err != nil || parsed.Scheme == "" || parsed.Host == "" {
		checks = append(checks, errorCheck("auth.uri", "auth_uri is not a valid absolute URL"))
	} else if parsed.Scheme != "https" && !isLoopbackHostname(parsed.Hostname()) {
		checks = append(checks, errorCheck("auth.uri", "auth_uri must use https because browser sessions use a Secure cookie"))
	} else if parsed.Scheme != "https" {
		checks = append(checks, warnCheck("auth.uri", "auth_uri uses http for local development; browsers require https outside loopback"))
	} else {
		checks = append(checks, okCheck("auth.uri", "auth URI configured"))
	}
	return checks
}

func isLoopbackHostname(host string) bool {
	switch strings.ToLower(strings.TrimSpace(host)) {
	case "localhost", "127.0.0.1", "::1":
		return true
	default:
		return false
	}
}

func checkWalletConnectConfig() []models.RuntimeConfigCheck {
	projectID := strings.TrimSpace(web.AppConfig.DefaultString("walletconnect_project_id", ""))
	relayURL := strings.TrimSpace(web.AppConfig.DefaultString("walletconnect_relay_url", "wss://relay.walletconnect.com"))
	if projectID == "" {
		if StrictRuntimeConfigEnabled() {
			return []models.RuntimeConfigCheck{errorCheck("walletconnect.project_id", "walletconnect_project_id is empty while strict startup is enabled")}
		}
		return []models.RuntimeConfigCheck{okCheck("walletconnect.project_id", "WalletConnect is intentionally disabled for this backend-only deployment")}
	}
	if parsed, err := url.Parse(relayURL); relayURL == "" || err != nil || parsed.Scheme == "" || parsed.Host == "" {
		if StrictRuntimeConfigEnabled() {
			return []models.RuntimeConfigCheck{errorCheck("walletconnect.relay_url", "walletconnect_relay_url is not a valid absolute URL")}
		}
		return []models.RuntimeConfigCheck{warnCheck("walletconnect.relay_url", "walletconnect_relay_url is not a valid absolute URL")}
	}
	return []models.RuntimeConfigCheck{
		okCheck("walletconnect.project_id", "WalletConnect project id configured"),
		okCheck("walletconnect.relay_url", "WalletConnect relay URL configured"),
	}
}

func checkAdminConfig() []models.RuntimeConfigCheck {
	address := strings.TrimSpace(web.AppConfig.DefaultString("bootstrap_admin_address", ""))
	if address == "" {
		return []models.RuntimeConfigCheck{warnCheck("admin.bootstrap", "bootstrap_admin_address is empty; run RBAC bootstrap before admin operations")}
	}
	if !common.IsHexAddress(address) {
		return []models.RuntimeConfigCheck{errorCheck("admin.bootstrap", "bootstrap_admin_address is not a valid EVM address")}
	}
	return []models.RuntimeConfigCheck{okCheck("admin.bootstrap", "bootstrap admin address configured")}
}

func checkMultisigConfig() []models.RuntimeConfigCheck {
	address := strings.TrimSpace(web.AppConfig.DefaultString("platform_multisig_contract", ""))
	if !common.IsHexAddress(address) {
		return []models.RuntimeConfigCheck{errorCheck("platform.multisig_contract", "platform_multisig_contract is invalid")}
	}
	return []models.RuntimeConfigCheck{okCheck("platform.multisig_contract", "signers and threshold are read from PlatformMultisig")}
}

func checkMySQLConfig() []models.RuntimeConfigCheck {
	enabled, err := web.AppConfig.Bool("mysql_enabled")
	if err != nil || !enabled {
		return []models.RuntimeConfigCheck{errorCheck("mysql.enabled", "mysql_enabled=false; persistent project/indexing data is unavailable")}
	}
	dsn := strings.TrimSpace(web.AppConfig.DefaultString("mysql_dsn", ""))
	if dsn == "" {
		return []models.RuntimeConfigCheck{errorCheck("mysql.dsn", "mysql_enabled=true but mysql_dsn is empty")}
	}
	if strings.Contains(strings.ToLower(dsn), "root:") {
		return []models.RuntimeConfigCheck{warnCheck("mysql.dsn", "mysql_dsn uses root; production should use a least-privilege database user")}
	}
	return []models.RuntimeConfigCheck{okCheck("mysql.dsn", "mysql DSN configured")}
}

func okCheck(name string, message string) models.RuntimeConfigCheck {
	return models.RuntimeConfigCheck{Name: name, Status: "ok", Severity: "info", Message: message}
}

func warnCheck(name string, message string) models.RuntimeConfigCheck {
	return models.RuntimeConfigCheck{Name: name, Status: "warn", Severity: "warning", Message: message}
}

func errorCheck(name string, message string) models.RuntimeConfigCheck {
	return models.RuntimeConfigCheck{Name: name, Status: "fail", Severity: "error", Message: message}
}

func splitCSV(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" {
			out = append(out, part)
		}
	}
	return out
}

func isZeroAddress(address string) bool {
	return common.HexToAddress(address) == (common.Address{})
}
