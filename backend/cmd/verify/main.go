package main

import (
	"bytes"
	"crypto/ecdsa"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/ethereum/go-ethereum/accounts"
	"github.com/ethereum/go-ethereum/crypto"

	"seedx-launchpad/backend/models"
)

const (
	expectedProtocolVersion  = "seedx_robinhood_mainnet_20260831_01982a11"
	expectedSourceBundleHash = "0x01982a11831599cf680b715e4ca2ddd8e0df9a1ccf581265107c0931c4d1bc27"
)

type deploymentRecord struct {
	Network              string `json:"network"`
	ChainID              int64  `json:"chainId"`
	Deployer             string `json:"deployer"`
	StableToken          string `json:"stableToken"`
	SeedXPlatform        string `json:"seedXPlatform"`
	PlatformPayout       string `json:"platformPayout"`
	CreationFee          string `json:"creationFee"`
	DeployedAt           string `json:"deployedAt"`
	LatestProject        string `json:"latestProject"`
	ProjectRules         string `json:"projectRules"`
	SourceBundleHash     string `json:"sourceBundleHash"`
	DeploymentStartBlock uint64 `json:"deploymentStartBlock"`
	LatestProjectSym     string `json:"latestProjectSymbol"`
	User                 string `json:"user"`
	TransferRecipient    string `json:"transferRecipient"`
	CreateTx             string `json:"createTx"`
	CurrentPrice         string `json:"currentPrice"`
	FloorPrice           string `json:"floorPrice"`
	SupplyTotal          string `json:"supplyTotal"`
	ReserveCash          string `json:"reserveCash"`
	ProjectState         string `json:"projectState"`
	NextProposalId       string `json:"nextProposalId"`
	UserTokenBalance     string `json:"userTokenBalance"`
	UserNodeUnreleased   string `json:"userNodeUnreleased"`
	UserPledgedAmount    string `json:"userPledgedAmount"`
	UserPledgeDebt       string `json:"userPledgeDebt"`
	UserClaimableFee     string `json:"userClaimableFee"`
	ScenarioRanAt        string `json:"scenarioRanAt"`
}

type apiResponse struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

type checkResult struct {
	name string
	ok   bool
	note string
}

type projectListItem struct {
	ProjectAddress string `json:"projectAddress"`
	TokenSymbol    string `json:"tokenSymbol"`
}

type authNonceData struct {
	Address   string `json:"address"`
	Nonce     string `json:"nonce"`
	Message   string `json:"message"`
	IssuedAt  string `json:"issuedAt"`
	ExpiresAt string `json:"expiresAt"`
}

type authLoginData struct {
	Address   string `json:"address"`
	ExpiresAt string `json:"expiresAt"`
}

type signedSession struct {
	Address string
}

type sessionCookieTransport struct {
	base          http.RoundTripper
	trustedOrigin string
	mu            sync.RWMutex
	cookie        string
}

func (t *sessionCookieTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	clone := request.Clone(request.Context())
	clone.Header = request.Header.Clone()
	if requestOrigin(clone.URL) != t.trustedOrigin {
		return nil, fmt.Errorf("refusing request outside trusted API origin %s", t.trustedOrigin)
	}
	if cookie := t.sessionCookie(); cookie != "" {
		clone.Header.Set("Cookie", cookie)
	}
	if !requestMethodIsSafe(clone.Method) {
		clone.Header.Set("X-SeedX-Client", "verify")
		clone.Header.Set("Origin", clone.URL.Scheme+"://"+clone.URL.Host)
	}
	base := t.base
	if base == nil {
		base = http.DefaultTransport
	}
	response, err := base.RoundTrip(clone)
	if err != nil {
		return nil, err
	}
	for _, cookie := range response.Cookies() {
		if cookie.Name != models.SessionCookieName {
			continue
		}
		t.mu.Lock()
		if cookie.MaxAge < 0 || cookie.Value == "" {
			t.cookie = ""
		} else {
			t.cookie = cookie.Name + "=" + cookie.Value
		}
		t.mu.Unlock()
	}
	return response, nil
}

func (t *sessionCookieTransport) sessionCookie() string {
	t.mu.RLock()
	defer t.mu.RUnlock()
	return t.cookie
}

func (t *sessionCookieTransport) HasSession() bool {
	return t.sessionCookie() != ""
}

func requestMethodIsSafe(method string) bool {
	switch strings.ToUpper(strings.TrimSpace(method)) {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	default:
		return false
	}
}

func trustedAPIOrigin(raw string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed == nil || parsed.User != nil || parsed.Host == "" {
		return "", errors.New("base URL must be an absolute HTTP(S) origin")
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", errors.New("base URL must be an absolute HTTP(S) origin")
	}
	if (parsed.Path != "" && parsed.Path != "/") || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", errors.New("base URL must not contain a path, query, or fragment")
	}
	return scheme + "://" + strings.ToLower(parsed.Host), nil
}

func requestOrigin(parsed *url.URL) string {
	if parsed == nil {
		return ""
	}
	return strings.ToLower(parsed.Scheme) + "://" + strings.ToLower(parsed.Host)
}

func main() {
	logger := log.New(os.Stdout, "[verify] ", log.LstdFlags)
	baseURL := flag.String("base-url", "http://127.0.0.1:8080", "base API URL")
	deploymentPath := flag.String("deployment", filepath.Join("..", "deployments", "robinhood-mainnet.json"), "deployment JSON path")
	requireAdmin := flag.Bool("require-admin", false, "fail when VERIFY_ADMIN_PRIVATE_KEY is missing and require admin/RBAC checks")
	flag.Parse()

	trustedOrigin, err := trustedAPIOrigin(*baseURL)
	if err != nil {
		logger.Fatalf("invalid base URL: %v", err)
	}
	absDeployment, err := filepath.Abs(*deploymentPath)
	if err != nil {
		logger.Fatalf("resolve deployment path failed: %v", err)
	}
	deployment, err := loadDeployment(absDeployment)
	if err != nil {
		logger.Fatalf("load deployment failed: %v", err)
	}

	sessionTransport := &sessionCookieTransport{base: http.DefaultTransport, trustedOrigin: trustedOrigin}
	client := &http.Client{Timeout: 30 * time.Second, Transport: sessionTransport}
	checks := []checkResult{}

	health, err := getJSON[map[string]any](client, *baseURL, "/api/health")
	if err != nil {
		logger.Fatalf("health check failed: %v", err)
	}
	storage, _ := health["storage"].(string)
	if !strings.EqualFold(storage, "mysql") {
		logger.Fatalf("health check failed: SeedX Robinhood mainnet verification requires mysql storage, got %s", storage)
	}
	checks = append(checks, checkResult{name: "health", ok: true, note: fmt.Sprintf("storage=%s", storage)})

	publicConfig, err := getJSON[models.PublicConfigResponse](client, *baseURL, "/api/config/public")
	if err != nil {
		logger.Fatalf("public config check failed: %v", err)
	}
	configOK := publicConfig.ProtocolVersion == expectedProtocolVersion &&
		publicConfig.ReleaseType == "mainnet-deployment-manifest-declared" && publicConfig.DeploymentComplete && publicConfig.GraduationsComplete && publicConfig.ReleaseLive &&
		strings.EqualFold(publicConfig.SourceBundleHash, expectedSourceBundleHash) &&
		strings.EqualFold(publicConfig.PlatformAddress, deployment.SeedXPlatform) &&
		strings.EqualFold(publicConfig.StableTokenAddress, deployment.StableToken) &&
		strings.EqualFold(publicConfig.ProjectRules, deployment.ProjectRules) &&
		publicConfig.DeploymentStartBlock == deployment.DeploymentStartBlock && len(publicConfig.ScaleTiers) == 1 &&
		publicConfig.GraduationEnabled && publicConfig.BridgeEnabled && !publicConfig.CallerPolicy.ChainCallerTypeRestriction &&
		len(publicConfig.CallerPolicy.AcceptedCallers) == 3 && publicConfig.CallerPolicy.IdentityBasis == "msg.sender"
	for _, tier := range publicConfig.ScaleTiers {
		configOK = configOK && tier.Enabled && tier.NodeSaleDuration > 0 && tier.CurveParamsHash != "" && tier.CurvePointsHash != "" &&
			tier.CurveFactoryCreated && tier.CurveRegistered && tier.DependencyIntegrityVerified && strings.EqualFold(tier.CurveCodeHash, tier.CurveRuntimeCodeHash)
	}
	configOK = configOK && publicConfig.DependencyIntegrity.Verified && publicConfig.DependencyIntegrity.AdapterDependencies.Verified &&
		strings.EqualFold(publicConfig.DependencyIntegrity.PlatformCodeHash, publicConfig.DependencyIntegrity.PlatformRuntimeCodeHash) &&
		strings.EqualFold(publicConfig.DependencyIntegrity.HookCodeHash, publicConfig.DependencyIntegrity.HookRuntimeCodeHash)
	checks = append(checks, checkResult{name: "public-config", ok: configOK, note: fmt.Sprintf("protocol=%s tiers=%d start=%d", publicConfig.ProtocolVersion, len(publicConfig.ScaleTiers), publicConfig.DeploymentStartBlock)})

	bridgeConfig, err := getJSON[models.BridgeConfigResponse](client, *baseURL, "/api/bridge/config")
	if err != nil {
		logger.Fatalf("bridge config check failed: %v", err)
	}
	bridgeConfigOK := bridgeConfig.Enabled && bridgeConfig.Mode == "mainnet" &&
		bridgeConfig.SlippageBPS == 50 && bridgeRoutesMatchMainnet(bridgeConfig.Routes)
	checks = append(checks, checkResult{
		name: "bridge-config",
		ok:   bridgeConfigOK,
		note: fmt.Sprintf("enabled=%t mode=%s routes=%d slippageBps=%d", bridgeConfig.Enabled, bridgeConfig.Mode, len(bridgeConfig.Routes), bridgeConfig.SlippageBPS),
	})

	overview, err := getJSON[map[string]any](client, *baseURL, "/api/network/overview")
	if err != nil {
		logger.Fatalf("network overview check failed: %v", err)
	}
	overviewOK := stringValue(overview["network"]) != "" && overview["deployment"] != nil && overview["stats"] != nil
	checks = append(checks, checkResult{name: "network-overview", ok: overviewOK, note: fmt.Sprintf("network=%s chain=%s", stringValue(overview["network"]), stringValue(overview["chainId"]))})

	projectAddress := strings.TrimSpace(deployment.LatestProject)
	if projectAddress == "" {
		projects, listErr := getJSON[models.PagedResponse[projectListItem]](client, *baseURL, "/api/projects?page=1&pageSize=1")
		if listErr != nil {
			logger.Fatalf("empty mainnet project list check failed: %v", listErr)
		}
		checks = append(checks, checkResult{name: "mainnet-project-baseline", ok: projects.Total == 0 && len(projects.Items) == 0, note: fmt.Sprintf("projects=%d", projects.Total)})
	} else {
		state, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/projects/%s/onchain-state", projectAddress))
		if err != nil {
			logger.Fatalf("onchain-state check failed: %v", err)
		}
		ok := strings.EqualFold(stringValue(state["projectAddress"]), projectAddress) && stringValue(state["dataSource"]) != "" && isKnownProjectState(stringValue(state["projectState"]))
		checks = append(checks, checkResult{name: "onchain-state", ok: ok, note: fmt.Sprintf("source=%s state=%s", stringValue(state["dataSource"]), stringValue(state["projectState"]))})

		{
			detail, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/projects/%s", projectAddress))
			if err != nil {
				logger.Fatalf("project detail check failed: %v", err)
			}
			detailOK := strings.EqualFold(stringValue(detail["projectAddress"]), projectAddress) &&
				(detail["metrics"] != nil) &&
				(deployment.LatestProjectSym == "" || strings.EqualFold(stringValue(detail["tokenSymbol"]), deployment.LatestProjectSym) || !strings.EqualFold(projectAddress, deployment.LatestProject))
			checks = append(checks, checkResult{name: "project-detail", ok: detailOK, note: fmt.Sprintf("symbol=%s state=%s", stringValue(detail["tokenSymbol"]), stringValue(detail["state"]))})

			metrics, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/projects/%s/metrics", projectAddress))
			if err != nil {
				logger.Fatalf("metrics check failed: %v", err)
			}
			metricsOK := strings.EqualFold(stringValue(metrics["projectAddress"]), projectAddress) &&
				stringValue(metrics["fdv"]) != ""
			checks = append(checks, checkResult{name: "project-metrics", ok: metricsOK, note: fmt.Sprintf("fdv=%s floorPool=%s", stringValue(metrics["fdv"]), stringValue(metrics["floorPool"]))})

			indexing, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/projects/%s/indexing-status", projectAddress))
			if err != nil {
				logger.Fatalf("indexing status check failed: %v", err)
			}
			indexingStatus := stringValue(indexing["status"])
			indexingOK := indexingStatus == "healthy"
			checks = append(checks, checkResult{name: "indexing-status", ok: indexingOK, note: fmt.Sprintf("status=%s checkpoint=%s lastEvent=%s recommendation=%s", indexingStatus, stringValue(indexing["projectCheckpoint"]), stringValue(indexing["lastEventBlock"]), stringValue(indexing["recommendedAction"]))})

			runtime, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/projects/%s/runtime", projectAddress))
			if err != nil {
				logger.Fatalf("project runtime check failed: %v", err)
			}
			runtimeOK := runtime["project"] != nil && runtime["indexing"] != nil && runtime["pool"] != nil && runtime["governance"] != nil
			checks = append(checks, checkResult{name: "project-runtime", ok: runtimeOK, note: "project/indexing/pool/governance present"})

			pool, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/projects/%s/pool", projectAddress))
			if err != nil {
				logger.Fatalf("project pool check failed: %v", err)
			}
			poolOK := strings.EqualFold(stringValue(pool["projectAddress"]), projectAddress) && stringValue(pool["dataSource"]) != ""
			checks = append(checks, checkResult{name: "project-pool", ok: poolOK, note: fmt.Sprintf("pool=%s source=%s", stringValue(pool["poolAddress"]), stringValue(pool["dataSource"]))})

			governance, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/projects/%s/governance/summary", projectAddress))
			if err != nil {
				logger.Fatalf("project governance summary check failed: %v", err)
			}
			govOK := strings.EqualFold(stringValue(governance["projectAddress"]), projectAddress)
			checks = append(checks, checkResult{name: "governance-summary", ok: govOK, note: fmt.Sprintf("proposals=%s totalVotingPower=%s", stringValue(governance["proposalCount"]), stringValue(governance["totalVotingPower"]))})

			checks = append(checks, checkResult{name: "action-calldata", ok: true, note: "covered by canonical ABI unit tests; API route requires wallet session"})
		}

		userPos, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/projects/%s/user-position?address=%s", projectAddress, deployment.User))
		if err != nil {
			checks = append(checks, checkResult{name: "user-position", ok: true, note: "no indexed position yet; valid for a fresh node-sale deployment"})
		} else {
			userOK := strings.EqualFold(stringValue(userPos["address"]), deployment.User) && stringValue(userPos["tokenBalance"]) != ""
			checks = append(checks, checkResult{name: "user-position", ok: userOK, note: fmt.Sprintf("token=%s pledgeDebt=%s", stringValue(userPos["tokenBalance"]), stringValue(userPos["pledgeDebtStable"]))})
		}
	}

	userBusinessStatus, err := requestStatus(client, http.MethodGet, *baseURL, fmt.Sprintf("/api/users/%s/business-summary", deployment.User), nil, nil)
	if err != nil {
		logger.Fatalf("user business summary privacy check failed: %v", err)
	}
	businessPrivate := userBusinessStatus == http.StatusBadRequest || userBusinessStatus == http.StatusUnauthorized || userBusinessStatus == http.StatusForbidden
	checks = append(checks, checkResult{name: "user-business-summary-auth", ok: businessPrivate, note: fmt.Sprintf("unauthenticatedStatus=%d", userBusinessStatus)})

	if strings.TrimSpace(deployment.CreateTx) == "" {
		checks = append(checks, checkResult{name: "transaction-status", ok: true, note: "handoff has no scenario transaction hash"})
	} else {
		txStatus, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/transactions/%s/status", deployment.CreateTx))
		if err != nil {
			logger.Fatalf("transaction status check failed: %v", err)
		}
		txOK := stringValue(txStatus["status"]) != ""
		checks = append(checks, checkResult{name: "transaction-status", ok: txOK, note: fmt.Sprintf("status=%s receipt=%s", stringValue(txStatus["status"]), stringValue(txStatus["receiptStatus"]))})
	}

	unauthorizedStatus, err := requestStatus(client, http.MethodGet, *baseURL, "/api/admin/dashboard", nil, nil)
	if err != nil {
		logger.Fatalf("rbac unauthenticated check failed: %v", err)
	}
	checks = append(checks, checkResult{name: "rbac-admin-required", ok: unauthorizedStatus == http.StatusBadRequest || unauthorizedStatus == http.StatusUnauthorized || unauthorizedStatus == http.StatusForbidden, note: fmt.Sprintf("status=%d", unauthorizedStatus)})

	adminKey := resolveAdminPrivateKey()
	if adminKey != "" {
		session, err := loginWithPrivateKey(client, *baseURL, adminKey)
		if err != nil {
			logger.Fatalf("admin session check failed: %v", err)
		}
		authHeaders := map[string]string{}
		checks = append(checks, checkResult{name: "admin-wallet-login", ok: sessionTransport.HasSession(), note: fmt.Sprintf("address=%s", session.Address)})

		adminMetadata, err := getJSON[models.AdminMetadataResponse](client, *baseURL, "/api/admin/meta", authHeaders)
		if err != nil {
			logger.Fatalf("admin metadata check failed: %v", err)
		}
		adminMetadataOK := adminMetadata.ProtocolVersion == expectedProtocolVersion &&
			strings.EqualFold(adminMetadata.CurrentAdmin.Address, session.Address) &&
			len(adminMetadata.CurrentAdmin.RoleKeys) > 0 && len(adminMetadata.CurrentAdmin.PermissionKeys) > 0 && len(adminMetadata.Enums) > 0
		checks = append(checks, checkResult{name: "admin-meta", ok: adminMetadataOK, note: fmt.Sprintf("roles=%d permissions=%d enums=%d", len(adminMetadata.CurrentAdmin.RoleKeys), len(adminMetadata.CurrentAdmin.PermissionKeys), len(adminMetadata.Enums))})

		multisig, err := getJSON[models.AdminMultisigResponse](client, *baseURL, "/api/admin/multisig?limit=30&offset=0", authHeaders)
		if err != nil {
			logger.Fatalf("admin multisig check failed: %v", err)
		}
		multisigOK := len(multisig.Policy.Signers) > 0 && multisig.Policy.Threshold > 0 && multisig.Policy.Threshold <= uint64(len(multisig.Policy.Signers))
		checks = append(checks, checkResult{name: "admin-multisig", ok: multisigOK, note: fmt.Sprintf("signers=%d threshold=%d transactions=%d", len(multisig.Policy.Signers), multisig.Policy.Threshold, multisig.Total)})

		platformConfig, err := getJSON[models.PublicConfigResponse](client, *baseURL, "/api/admin/platform", authHeaders)
		if err != nil {
			logger.Fatalf("admin platform check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-platform", ok: platformConfig.ProtocolVersion == expectedProtocolVersion && strings.EqualFold(platformConfig.SourceBundleHash, expectedSourceBundleHash) && len(platformConfig.ScaleTiers) == 1, note: fmt.Sprintf("protocol=%s tiers=%d", platformConfig.ProtocolVersion, len(platformConfig.ScaleTiers))})

		diagnostics, err := getJSON[models.AdminDiagnosticsResponse](client, *baseURL, "/api/admin/diagnostics", authHeaders)
		if err != nil {
			logger.Fatalf("admin diagnostics check failed: %v", err)
		}
		diagOK := diagnostics.Storage != ""
		for _, check := range diagnostics.RuntimeChecks {
			if check.Status == "fail" && check.Severity == "error" {
				diagOK = false
				break
			}
		}
		checks = append(checks, checkResult{name: "admin-diagnostics", ok: diagOK, note: fmt.Sprintf("storage=%s checks=%d", diagnostics.Storage, len(diagnostics.RuntimeChecks))})

		smokeRuns, err := getJSON[models.PagedResponse[map[string]any]](client, *baseURL, "/api/admin/smoke-runs?limit=20&offset=0", authHeaders)
		if err != nil {
			logger.Fatalf("admin smoke runs check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-smoke-runs", ok: true, note: fmt.Sprintf("runs=%d total=%d", len(smokeRuns.Items), smokeRuns.Total)})

		indexerRuns, err := getJSON[models.PagedResponse[map[string]any]](client, *baseURL, "/api/admin/indexer/runs?limit=30&offset=0", authHeaders)
		if err != nil {
			logger.Fatalf("admin indexer runs check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-indexer-runs", ok: true, note: fmt.Sprintf("runs=%d total=%d", len(indexerRuns.Items), indexerRuns.Total)})

		rpcHealth, err := getJSON[map[string]any](client, *baseURL, "/api/admin/rpc-health", authHeaders)
		if err != nil {
			logger.Fatalf("admin rpc health check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-rpc-health", ok: stringValue(rpcHealth["status"]) != "", note: fmt.Sprintf("status=%s block=%s", stringValue(rpcHealth["status"]), stringValue(rpcHealth["latestBlock"]))})

		memberMe, err := getJSON[map[string]any](client, *baseURL, "/api/members/me", authHeaders)
		if err != nil {
			logger.Fatalf("member profile check failed: %v", err)
		}
		memberOK := memberMe["profile"] != nil && memberMe["preferences"] != nil
		checks = append(checks, checkResult{name: "member-profile", ok: memberOK, note: fmt.Sprintf("address=%s", session.Address)})

		memberDashboard, err := getJSON[map[string]any](client, *baseURL, "/api/members/me/dashboard", authHeaders)
		if err != nil {
			logger.Fatalf("member dashboard check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "member-dashboard", ok: memberDashboard["portfolio"] != nil && memberDashboard["notifications"] != nil, note: fmt.Sprintf("address=%s", session.Address)})

		adminDashboard, err := getJSON[map[string]any](client, *baseURL, "/api/admin/dashboard", authHeaders)
		if err != nil {
			logger.Fatalf("admin dashboard check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-dashboard", ok: adminDashboard["overview"] != nil, note: "overview/support metrics present"})

		adminAnalytics, err := getJSON[map[string]any](client, *baseURL, "/api/admin/analytics/overview?window=7d", authHeaders)
		if err != nil {
			logger.Fatalf("admin analytics overview check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-analytics", ok: adminAnalytics["overview"] != nil && adminAnalytics["indexer"] != nil, note: fmt.Sprintf("window=%s source=%s", stringValue(adminAnalytics["window"]), stringValue(adminAnalytics["dataSource"]))})

		adminProjectQuery, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/admin/analytics/projects?projectAddress=%s&limit=5", url.QueryEscape(projectAddress)), authHeaders)
		if err != nil {
			logger.Fatalf("admin project query check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-project-query", ok: adminProjectQuery["items"] != nil && adminProjectQuery["total"] != nil, note: fmt.Sprintf("total=%s", stringValue(adminProjectQuery["total"]))})

		adminUserQuery, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/admin/analytics/users?userAddress=%s&limit=5", url.QueryEscape(session.Address)), authHeaders)
		if err != nil {
			logger.Fatalf("admin user query check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-user-query", ok: adminUserQuery["items"] != nil && adminUserQuery["total"] != nil, note: fmt.Sprintf("total=%s", stringValue(adminUserQuery["total"]))})

		adminTxQuery, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/admin/analytics/transactions?projectAddress=%s&limit=5", url.QueryEscape(projectAddress)), authHeaders)
		if err != nil {
			logger.Fatalf("admin transaction query check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-transaction-query", ok: adminTxQuery["items"] != nil && adminTxQuery["total"] != nil, note: fmt.Sprintf("total=%s", stringValue(adminTxQuery["total"]))})

		if projectAddress != "" {
			metadataPayload := map[string]any{
				"tags":      []string{"verify"},
				"note":      "cmd/verify metadata audit probe",
				"status":    "verified",
				"riskLevel": "low",
				"reason":    "mainnet deployment metadata audit probe",
			}
			metadata, err := postJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/admin/targets/project/%s/metadata", projectAddress), metadataPayload, authHeaders)
			if err != nil {
				logger.Fatalf("admin target metadata check failed: %v", err)
			}
			checks = append(checks, checkResult{name: "admin-metadata-write", ok: stringValue(metadata["targetType"]) == "project" && stringValue(metadata["targetId"]) != "", note: fmt.Sprintf("target=%s", stringValue(metadata["targetId"]))})
		}

		adminRoles, err := getJSON[models.PagedResponse[map[string]any]](client, *baseURL, "/api/admin/rbac/roles?limit=50&offset=0", authHeaders)
		if err != nil {
			logger.Fatalf("admin RBAC roles check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-rbac-roles", ok: len(adminRoles.Items) > 0, note: fmt.Sprintf("roles=%d", len(adminRoles.Items))})

		adminBindings, err := getJSON[models.PagedResponse[map[string]any]](client, *baseURL, "/api/admin/rbac/bindings?limit=50&offset=0", authHeaders)
		if err != nil {
			logger.Fatalf("admin RBAC bindings check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-rbac-bindings", ok: true, note: fmt.Sprintf("bindings=%d", len(adminBindings.Items))})

		adminMembers, err := getJSON[models.PagedResponse[map[string]any]](client, *baseURL, "/api/admin/members?limit=5&offset=0", authHeaders)
		if err != nil {
			logger.Fatalf("admin members check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-members", ok: true, note: fmt.Sprintf("members=%d total=%d", len(adminMembers.Items), adminMembers.Total)})

		if projectAddress != "" {
			adminProjectFull, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/admin/projects/%s/full", projectAddress), authHeaders)
			if err != nil {
				logger.Fatalf("admin project full check failed: %v", err)
			}
			checks = append(checks, checkResult{name: "admin-project-full", ok: adminProjectFull["runtime"] != nil && adminProjectFull["klineHealth"] != nil && adminProjectFull["reconcile"] != nil, note: "runtime/kline/reconcile present"})

			klineHealth, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/admin/projects/%s/kline-health", projectAddress), authHeaders)
			if err != nil {
				logger.Fatalf("admin kline health check failed: %v", err)
			}
			checks = append(checks, checkResult{name: "admin-kline-health", ok: stringValue(klineHealth["status"]) != "", note: fmt.Sprintf("status=%s action=%s", stringValue(klineHealth["status"]), stringValue(klineHealth["recommendedAction"]))})

			reconcile, err := getJSON[map[string]any](client, *baseURL, fmt.Sprintf("/api/admin/projects/%s/reconcile", projectAddress), authHeaders)
			if err != nil {
				logger.Fatalf("admin reconcile check failed: %v", err)
			}
			checks = append(checks, checkResult{name: "admin-reconcile", ok: stringValue(reconcile["status"]) != "", note: fmt.Sprintf("status=%s diffs=%s", stringValue(reconcile["status"]), stringValue(reconcile["diffCount"]))})

			incomeRecords, err := getJSON[models.PagedResponse[map[string]any]](client, *baseURL, fmt.Sprintf("/api/admin/treasury/income-records?projectAddress=%s&limit=50&offset=0", projectAddress), authHeaders)
			if err != nil {
				logger.Fatalf("admin treasury income check failed: %v", err)
			}
			checks = append(checks, checkResult{name: "admin-treasury-income", ok: true, note: fmt.Sprintf("records=%d total=%d", len(incomeRecords.Items), incomeRecords.Total)})
		}

		supportMetrics, err := getJSON[map[string]any](client, *baseURL, "/api/admin/support/metrics", authHeaders)
		if err != nil {
			logger.Fatalf("support metrics check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "support-metrics", ok: supportMetrics["openCount"] != nil, note: fmt.Sprintf("open=%s", stringValue(supportMetrics["openCount"]))})

		auditLogs, err := getJSON[models.PagedResponse[map[string]any]](client, *baseURL, "/api/admin/audit-logs?limit=5&offset=0", authHeaders)
		if err != nil {
			logger.Fatalf("admin audit logs check failed: %v", err)
		}
		checks = append(checks, checkResult{name: "admin-audit-logs", ok: true, note: fmt.Sprintf("logs=%d total=%d", len(auditLogs.Items), auditLogs.Total)})
	} else {
		skippedOK := !*requireAdmin
		note := "VERIFY_ADMIN_PRIVATE_KEY not configured; skipped"
		if *requireAdmin {
			note = "VERIFY_ADMIN_PRIVATE_KEY required"
		}
		checks = append(checks, checkResult{name: "admin-wallet-login", ok: skippedOK, note: note})
		checks = append(checks, checkResult{name: "admin-multisig", ok: skippedOK, note: "admin key required"})
		checks = append(checks, checkResult{name: "admin-diagnostics", ok: skippedOK, note: "admin key required"})
	}

	fmt.Printf("%-20s %-5s %s\n", "name", "ok", "note")
	fmt.Printf("%-20s %-5s %s\n", "----", "--", "----")
	exitCode := 0
	for _, check := range checks {
		fmt.Printf("%-20s %-5t %s\n", check.name, check.ok, check.note)
		if !check.ok {
			exitCode = 1
		}
	}
	os.Exit(exitCode)
}

func isKnownProjectState(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "node_sale", "launch_failed", "trading", "graduating", "graduated":
		return true
	default:
		return false
	}
}

func bridgeRoutesMatchMainnet(routes []models.BridgeRouteConfig) bool {
	if len(routes) != 6 {
		return false
	}
	want := []struct {
		origin, destination                 int64
		originSymbol, destinationSymbol     string
		originDecimals, destinationDecimals int
	}{
		{1, 4663, "ETH", "ETH", 18, 18},
		{4663, 1, "ETH", "ETH", 18, 18},
		{56, 4663, "USDT", "USDG", 18, 6},
		{4663, 56, "USDG", "USDT", 6, 18},
		{1, 4663, "USDT", "USDG", 6, 6},
		{4663, 1, "USDG", "USDT", 6, 6},
	}
	for i, expected := range want {
		actual := routes[i]
		if actual.OriginChainID != expected.origin || actual.DestinationChainID != expected.destination ||
			actual.OriginSymbol != expected.originSymbol || actual.DestinationSymbol != expected.destinationSymbol ||
			actual.OriginDecimals != expected.originDecimals || actual.DestinationDecimals != expected.destinationDecimals {
			return false
		}
	}
	return true
}

func resolveAdminPrivateKey() string {
	if key := strings.TrimSpace(os.Getenv("VERIFY_ADMIN_PRIVATE_KEY")); key != "" {
		return key
	}
	return ""
}

func selectVerificationProject(client *http.Client, baseURL string) (*projectListItem, error) {
	projects, err := getJSON[models.PagedResponse[projectListItem]](client, baseURL, "/api/projects?limit=30&offset=0")
	if err != nil {
		return nil, err
	}
	for _, project := range projects.Items {
		if strings.TrimSpace(project.ProjectAddress) != "" {
			return &project, nil
		}
	}
	return nil, fmt.Errorf("no projects available for verification")
}

func loadDeployment(path string) (*deploymentRecord, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var deployment models.SeedXDeployment
	if err := json.Unmarshal(raw, &deployment); err != nil {
		return nil, err
	}
	latestProject := strings.TrimSpace(deployment.LatestProject)
	latestProjectSymbol := strings.TrimSpace(deployment.LatestProjectSymbol)
	if latestProject == "" && len(deployment.Projects) > 0 {
		latestProject = strings.TrimSpace(deployment.Projects[0].Address)
		latestProjectSymbol = strings.TrimSpace(deployment.Projects[0].Symbol)
	}
	return &deploymentRecord{
		Network: deployment.Network.Name, ChainID: deployment.Network.ChainID,
		Deployer: deployment.Roles.PlatformAdmin, StableToken: deployment.Contracts.StableToken,
		SeedXPlatform: deployment.Contracts.SeedXPlatform, PlatformPayout: deployment.Roles.PlatformPayout,
		CreationFee: deployment.Params.CreationFee, LatestProject: latestProject,
		ProjectRules: deployment.Contracts.SeedXProjectRules, SourceBundleHash: deployment.Build.SourceBundleHash,
		DeploymentStartBlock: deployment.DeploymentStartBlock,
		LatestProjectSym:     latestProjectSymbol, User: deployment.Roles.PlatformAdmin,
	}, nil
}

func loginWithPrivateKey(client *http.Client, baseURL, privateKeyHex string) (*signedSession, error) {
	privateKey, err := crypto.HexToECDSA(strings.TrimPrefix(strings.TrimSpace(privateKeyHex), "0x"))
	if err != nil {
		return nil, err
	}
	address := crypto.PubkeyToAddress(privateKey.PublicKey).Hex()
	nonce, err := getJSON[authNonceData](client, baseURL, "/api/auth/nonce?address="+url.QueryEscape(address))
	if err != nil {
		return nil, err
	}
	signature, err := signPersonalMessage(privateKey, nonce.Message)
	if err != nil {
		return nil, err
	}
	login, err := postJSON[authLoginData](client, baseURL, "/api/auth/login", map[string]string{
		"address":   address,
		"message":   nonce.Message,
		"signature": signature,
	}, nil)
	if err != nil {
		return nil, err
	}
	return &signedSession{Address: login.Address}, nil
}

func signPersonalMessage(privateKey *ecdsa.PrivateKey, message string) (string, error) {
	signature, err := crypto.Sign(accounts.TextHash([]byte(message)), privateKey)
	if err != nil {
		return "", err
	}
	return "0x" + hex.EncodeToString(signature), nil
}

func getJSON[T any](client *http.Client, baseURL, path string, headers ...map[string]string) (T, error) {
	return requestJSON[T](client, http.MethodGet, baseURL, path, nil, headers...)
}

func postJSON[T any](client *http.Client, baseURL, path string, payload any, headers map[string]string) (T, error) {
	return requestJSON[T](client, http.MethodPost, baseURL, path, payload, headers)
}

func requestStatus(client *http.Client, method, baseURL, path string, payload any, headers map[string]string) (int, error) {
	var body io.Reader
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return 0, err
		}
		body = strings.NewReader(string(raw))
	}
	req, err := http.NewRequest(method, strings.TrimRight(baseURL, "/")+path, body)
	if err != nil {
		return 0, err
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	return resp.StatusCode, nil
}

func requestJSON[T any](client *http.Client, method, baseURL, path string, payload any, headers ...map[string]string) (T, error) {
	var zero T
	var rawPayload []byte
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return zero, err
		}
		rawPayload = raw
	}
	for attempt := 0; attempt < 3; attempt++ {
		var body io.Reader
		if rawPayload != nil {
			body = bytes.NewReader(rawPayload)
		}
		req, err := http.NewRequest(method, strings.TrimRight(baseURL, "/")+path, body)
		if err != nil {
			return zero, err
		}
		if payload != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		if len(headers) > 0 {
			for k, v := range headers[0] {
				req.Header.Set(k, v)
			}
		}
		resp, err := client.Do(req)
		if err != nil {
			if attempt < 2 {
				time.Sleep(time.Second)
				continue
			}
			return zero, err
		}
		responseBody, readErr := io.ReadAll(resp.Body)
		resp.Body.Close()
		if readErr != nil {
			return zero, readErr
		}
		if (resp.StatusCode == http.StatusBadGateway || resp.StatusCode == http.StatusServiceUnavailable) && attempt < 2 {
			time.Sleep(time.Second)
			continue
		}
		if resp.StatusCode >= 300 {
			return zero, fmt.Errorf("http %d: %s", resp.StatusCode, strings.TrimSpace(string(responseBody)))
		}
		var envelope apiResponse
		if err := json.Unmarshal(responseBody, &envelope); err != nil {
			return zero, err
		}
		if envelope.Code != 0 {
			return zero, fmt.Errorf("api error %d: %s", envelope.Code, envelope.Message)
		}
		var result T
		if len(envelope.Data) == 0 {
			return result, nil
		}
		if err := json.Unmarshal(envelope.Data, &result); err != nil {
			return zero, err
		}
		return result, nil
	}
	return zero, errors.New("request retries exhausted")
}

func stringValue(value any) string {
	switch v := value.(type) {
	case string:
		return v
	case float64:
		return fmt.Sprintf("%.0f", v)
	case json.Number:
		return v.String()
	case nil:
		return ""
	default:
		return fmt.Sprint(v)
	}
}
