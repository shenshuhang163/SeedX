package routers

import (
	"net/url"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/beego/beego/v2/server/web/filter/cors"

	"seedx-launchpad/backend/controllers"
	"seedx-launchpad/backend/middleware"
)

func Init() {
	web.SetStaticPath("/uploads/logos", "uploads/logos")
	web.InsertFilter("/api/*", web.BeforeRouter, middleware.SecurityHeadersMiddleware())

	// CORS configuration
	web.InsertFilter("*", web.BeforeRouter, cors.Allow(&cors.Options{
		AllowOrigins:     configuredCORSOrigins(),
		AllowMethods:     []string{"GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Authorization", "Accept", "X-SeedX-Client"},
		ExposeHeaders:    []string{"Content-Length"},
		AllowCredentials: true,
		MaxAge:           86400,
	}))

	web.InsertFilter("/api/*", web.BeforeRouter, middleware.APIRequestRateLimitMiddleware(configuredRateLimit(), time.Minute))

	if configuredBool("websocket_enabled", false) {
		web.Router("/api/ws", &controllers.WebSocketController{}, "get:HandleWebSocket")
	}
	if configuredBool("swagger_enabled", web.BConfig.RunMode != "prod") {
		web.Router("/api/swagger.json", &controllers.SwaggerController{}, "get:GetSwaggerJSON")
		web.Router("/api/docs", &controllers.SwaggerController{}, "get:GetSwaggerUI")
	}
	web.Router("/api/metrics", &controllers.MetricsController{}, "get:GetMetrics")
	web.Router("/api/health/detailed", &controllers.MetricsController{}, "get:GetHealth")

	web.Router("/api/health", &controllers.HealthController{})
	web.Router("/api/auth/nonce", &controllers.AuthController{}, "get:Nonce")
	web.Router("/api/auth/login", &controllers.AuthController{}, "post:Login")
	web.Router("/api/auth/logout", &controllers.AuthController{}, "post:Logout")
	web.Router("/api/auth/session", &controllers.AuthController{}, "get:Session")
	web.Router("/api/admin/meta", &controllers.AdminController{}, "get:Metadata")
	web.Router("/api/admin/configs", &controllers.AdminController{}, "get:ListConfigs;post:UpsertConfig")
	web.Router("/api/admin/platform", &controllers.AdminController{}, "get:ChainPlatformConfig")
	web.Router("/api/admin/platform/scale-tier-tx-params", &controllers.AdminController{}, "post:ScaleTierTxParams")
	web.Router("/api/admin/platform/tier-economic-policy-tx-params", &controllers.AdminController{}, "post:TierEconomicPolicyTxParams")
	web.Router("/api/admin/platform/tier-distribution-policy-tx-params", &controllers.AdminController{}, "post:TierDistributionPolicyTxParams")
	web.Router("/api/admin/platform/creation-fee-tx-params", &controllers.AdminController{}, "post:CreationFeeTxParams")
	web.Router("/api/admin/diagnostics", &controllers.AdminController{}, "get:Diagnostics")
	web.Router("/api/admin/multisig", &controllers.AdminController{}, "get:Multisig")
	web.Router("/api/admin/multisig/tx-params", &controllers.AdminController{}, "post:MultisigTxParams")
	web.Router("/api/admin/multisig/platform-revenue", &controllers.AdminController{}, "get:PlatformRevenueClaimables")
	web.Router("/api/admin/multisig/lp-revenue", &controllers.AdminController{}, "get:LPRevenueCollections")
	web.Router("/api/admin/multisig/platform-revenue/history", &controllers.AdminController{}, "get:PlatformRevenueHistory")
	web.Router("/api/admin/platform-announcements", &controllers.AdminController{}, "post:PublishPlatformAnnouncement")
	web.Router("/api/admin/platform-announcements/authorization-message", &controllers.AdminController{}, "post:PlatformAnnouncementAuthorization")
	web.Router("/api/admin/graylist", &controllers.AdminController{}, "get:Graylist;post:UpsertGraylist")
	web.Router("/api/admin/graylist/:address", &controllers.AdminController{}, "delete:RemoveGraylist")
	web.Router("/api/admin/config-audit-logs", &controllers.AdminController{}, "get:ConfigAuditLogs")
	web.Router("/api/admin/audit-logs", &controllers.AdminController{}, "get:AdminActionAuditLogs")
	web.Router("/api/admin/rbac/roles", &controllers.AdminController{}, "get:AdminRoles")
	web.Router("/api/admin/rbac/bindings", &controllers.AdminController{}, "get:AdminRoleBindings;post:UpsertAdminRoleBinding")
	web.Router("/api/admin/rbac/bindings/:address/:role", &controllers.AdminController{}, "delete:DeleteAdminRoleBinding")
	web.Router("/api/admin/operation-ledger", &controllers.MarketController{}, "get:AdminOperationLedger")
	web.Router("/api/admin/fee-income-ledger", &controllers.MarketController{}, "get:AdminFeeIncomeLedger")
	web.Router("/api/admin/dashboard", &controllers.AdminOpsController{}, "get:Dashboard")
	web.Router("/api/admin/analytics/overview", &controllers.AnalyticsController{}, "get:AdminPlatform")
	web.Router("/api/admin/analytics/projects", &controllers.AnalyticsController{}, "get:AdminProjects")
	web.Router("/api/admin/analytics/users", &controllers.AnalyticsController{}, "get:AdminUsers")
	web.Router("/api/admin/analytics/transactions", &controllers.AnalyticsController{}, "get:AdminTransactions")
	web.Router("/api/admin/targets/:targetType/:targetId/metadata", &controllers.AnalyticsController{}, "post:UpsertTargetMetadata")
	web.Router("/api/admin/projects", &controllers.AdminOpsController{}, "get:Projects")
	web.Router("/api/admin/projects/market", &controllers.MarketController{}, "get:AdminProjectMarketCatalog")
	web.Router("/api/admin/projects/:address/full", &controllers.AdminOpsController{}, "get:ProjectFull")
	web.Router("/api/admin/projects/:address/reconcile", &controllers.AdminOpsController{}, "get:ProjectReconcile")
	web.Router("/api/admin/projects/:address/kline-health", &controllers.AdminOpsController{}, "get:ProjectKlineHealth")
	web.Router("/api/admin/members", &controllers.AdminOpsController{}, "get:Members")
	web.Router("/api/admin/members/:address/full", &controllers.AdminOpsController{}, "get:MemberFull")
	web.Router("/api/admin/support/conversations", &controllers.AdminOpsController{}, "get:SupportConversations")
	web.Router("/api/admin/support/conversations/:id", &controllers.AdminOpsController{}, "get:SupportConversationDetail")
	web.Router("/api/admin/support/conversations/:id/assign", &controllers.AdminOpsController{}, "post:SupportAssign")
	web.Router("/api/admin/support/conversations/:id/messages", &controllers.AdminOpsController{}, "post:SupportReply")
	web.Router("/api/admin/support/conversations/:id/status", &controllers.AdminOpsController{}, "post:SupportStatus")
	web.Router("/api/admin/support/metrics", &controllers.AdminOpsController{}, "get:SupportMetrics")
	web.Router("/api/admin/support/canned-replies", &controllers.AdminOpsController{}, "get:CannedReplies;post:UpsertCannedReply")
	web.Router("/api/admin/support/canned-replies/:id", &controllers.AdminOpsController{}, "delete:DeleteCannedReply")
	web.Router("/api/admin/treasury/income-records", &controllers.AdminOpsController{}, "get:TreasuryIncomeRecords")
	web.Router("/api/admin/smoke-runs", &controllers.TestnetController{}, "get:SmokeRuns;post:RegisterSmokeRun")
	web.Router("/api/admin/indexer/runs", &controllers.TestnetController{}, "get:IndexerRuns")
	web.Router("/api/admin/rpc-health", &controllers.TestnetController{}, "get:RPCHealth")
	web.Router("/api/admin/points/overview", &controllers.PointController{}, "get:AdminOverview")
	web.Router("/api/admin/points/users", &controllers.PointController{}, "get:AdminUsers")
	web.Router("/api/admin/points/users/:address", &controllers.PointController{}, "get:AdminUser")
	web.Router("/api/admin/points/ledger", &controllers.PointController{}, "get:AdminLedger")
	web.Router("/api/admin/points/teams", &controllers.PointController{}, "get:AdminTeams")
	web.Router("/api/admin/points/teams/:address/members", &controllers.PointController{}, "get:AdminTeamMembers")
	web.Router("/api/admin/points/level-history", &controllers.PointController{}, "get:AdminLevelHistory")
	web.Router("/api/admin/points/reward-rate-history", &controllers.PointController{}, "get:AdminRewardRateHistory")
	web.Router("/api/admin/points/project-multipliers", &controllers.PointController{}, "get:AdminProjectMultipliers")
	web.Router("/api/admin/points/projects/:address/multiplier", &controllers.PointController{}, "get:AdminProjectMultiplier;post:UpsertProjectMultiplier")
	web.Router("/api/admin/points/reconciliation", &controllers.PointController{}, "get:AdminReconciliation")
	web.Router("/api/admin/public/graylist-rules", &controllers.AdminController{}, "get:PublicGraylistRules")
	web.Router("/api/admin/public/multisig-members", &controllers.AdminController{}, "get:PublicMultisigMembers")
	web.Router("/api/config/public", &controllers.ConfigController{}, "get:Public")
	web.Router("/api/bridge/config", &controllers.BridgeController{}, "get:Config")
	web.Router("/api/bridge/quote", &controllers.BridgeController{}, "post:Quote")
	web.Router("/api/bridge/status/:requestId", &controllers.BridgeController{}, "get:Status")
	web.Router("/api/bridge/orders", &controllers.BridgeController{}, "get:Orders")
	web.Router("/api/bridge/orders/:orderId/transactions", &controllers.BridgeController{}, "post:RecordTransactions")
	web.Router("/api/admin/bridge/orders", &controllers.BridgeController{}, "get:AdminOrders")
	web.Router("/api/analytics/platform", &controllers.AnalyticsController{}, "get:Platform")
	web.Router("/api/testnet/overview", &controllers.TestnetController{}, "get:Overview")
	web.Router("/api/network/overview", &controllers.TestnetController{}, "get:Overview")
	web.Router("/api/messages", &controllers.MessageController{}, "get:List")
	web.Router("/api/members/me", &controllers.MemberController{}, "get:Me;patch:UpdateMe")
	web.Router("/api/members/me/dashboard", &controllers.MemberController{}, "get:Dashboard")
	web.Router("/api/members/me/activity", &controllers.MemberController{}, "get:Activity")
	web.Router("/api/members/:address/summary", &controllers.MemberController{}, "get:Summary")
	web.Router("/api/support/conversations", &controllers.SupportController{}, "get:ListConversations;post:CreateConversation")
	web.Router("/api/support/conversations/:id", &controllers.SupportController{}, "get:ConversationDetail")
	web.Router("/api/support/conversations/:id/messages", &controllers.SupportController{}, "post:SendMessage")
	web.Router("/api/support/conversations/:id/read", &controllers.SupportController{}, "post:MarkRead")
	web.Router("/api/support/conversations/:id/close", &controllers.SupportController{}, "post:Close")
	web.Router("/api/support/conversations/:id/reopen", &controllers.SupportController{}, "post:Reopen")
	web.Router("/api/projects/:address/announcements", &controllers.MessageController{}, "post:PublishProjectAnnouncement")
	web.Router("/api/projects", &controllers.ProjectController{}, "get:List")
	web.Router("/api/projects/market", &controllers.MarketController{}, "get:ProjectMarketCatalog")
	web.Router("/api/projects/preview", &controllers.ProjectController{}, "post:Preview")
	web.Router("/api/projects/create-tx-params", &controllers.ProjectController{}, "post:CreateTxParams")
	web.Router("/api/projects/symbol-available", &controllers.ProjectController{}, "get:SymbolAvailable")
	web.Router("/api/projects/:address/action-tx-params", &controllers.ProjectController{}, "post:ActionTxParams")
	web.Router("/api/projects/:address/runtime", &controllers.TestnetController{}, "get:ProjectRuntime")
	web.Router("/api/projects/:address/fees", &controllers.ProjectController{}, "get:Fees")
	web.Router("/api/projects/:address/curve", &controllers.ProjectController{}, "get:Curve")
	web.Router("/api/projects/:address/fee-ledger", &controllers.MarketController{}, "get:ProjectFeeLedger")
	web.Router("/api/projects/:address/pool", &controllers.TestnetController{}, "get:ProjectPool")
	web.Router("/api/projects/:address/governance/summary", &controllers.TestnetController{}, "get:ProjectGovernanceSummary")
	web.Router("/api/projects/:address", &controllers.ProjectController{}, "get:Detail")
	web.Router("/api/projects/:address/metrics", &controllers.ProjectController{}, "get:Metrics")
	web.Router("/api/projects/:address/user-position", &controllers.ProjectController{}, "get:UserPosition")
	web.Router("/api/users/:address/portfolio", &controllers.ProjectController{}, "get:Portfolio")
	web.Router("/api/users/:address/created-projects", &controllers.ProjectController{}, "get:CreatedProjects")
	web.Router("/api/users/:address/analytics", &controllers.AnalyticsController{}, "get:UserAnalytics")
	web.Router("/api/users/:address/business-summary", &controllers.MemberController{}, "get:BusinessSummary")
	web.Router("/api/projects/:address/history", &controllers.ProjectController{}, "get:History")
	web.Router("/api/projects/:address/pledge-history", &controllers.ProjectController{}, "get:PledgeHistory")
	web.Router("/api/projects/:address/governance", &controllers.ProjectController{}, "get:Governance")
	web.Router("/api/projects/:address/onchain-state", &controllers.ProjectController{}, "get:OnChainState")
	web.Router("/api/projects/:address/indexing-status", &controllers.ProjectController{}, "get:IndexingStatus")
	web.Router("/api/transactions/:hash/status", &controllers.ProjectController{}, "get:TransactionStatus")
	web.Router("/api/points/rules", &controllers.PointController{}, "get:Rules")
	web.Router("/api/users/:address/points", &controllers.PointController{}, "get:UserPoints")
	web.Router("/api/users/:address/points/ledger", &controllers.PointController{}, "get:UserLedger")
	web.Router("/api/users/:address/points/level-history", &controllers.PointController{}, "get:LevelHistory")
	web.Router("/api/users/:address/referrals/direct", &controllers.PointController{}, "get:DirectReferrals")
	web.Router("/api/users/:address/team/summary", &controllers.PointController{}, "get:TeamSummary")
	web.Router("/api/users/:address/team/members", &controllers.PointController{}, "get:TeamMembers")
	web.Router("/api/users/:address/team/contributions", &controllers.PointController{}, "get:TeamContributions")
	web.Router("/api/users/:address/referrer", &controllers.PointController{}, "post:BindReferrer")
	web.Router("/api/quotes/preview-buy", &controllers.QuoteController{}, "post:PreviewBuy")
	web.Router("/api/quotes/preview-buy-by-token", &controllers.QuoteController{}, "post:PreviewBuyByToken")
	web.Router("/api/quotes/preview-sell", &controllers.QuoteController{}, "post:PreviewSell")
	web.Router("/api/quotes/preview-sell-by-cash", &controllers.QuoteController{}, "post:PreviewSellByCash")
	web.Router("/api/quotes/pledge-buy-range", &controllers.QuoteController{}, "post:PledgeBuyRange")
	web.Router("/api/quotes/preview-pledge", &controllers.QuoteController{}, "post:PreviewPledge")
	web.Router("/api/quotes/preview-unpledge", &controllers.QuoteController{}, "post:PreviewUnpledge")
	web.Router("/api/projects/:address/klines", &controllers.KlineController{}, "get:QueryKlines")
	web.Router("/api/projects/:address/kline-stats", &controllers.KlineController{}, "get:GetKlineStats")
	web.Router("/api/upload/logo", &controllers.UploadController{}, "post:UploadLogo")
	web.Router("/api/projects/:address/metadata", &controllers.ProjectController{}, "post:UpdateMetadata")
	web.Router("/api/users/:address/transactions", &controllers.UserTransactionController{}, "get:List")
	web.Router("/api/users/:address/operation-ledger", &controllers.MarketController{}, "get:UserOperationLedger")
	web.Router("/api/users/:address/fee-summary", &controllers.MarketController{}, "get:UserFeeSummary")
	web.Router("/api/users/:address/badges", &controllers.BadgeController{}, "get:GetUserBadges")
}

func configuredCORSOrigins() []string {
	raw := strings.TrimSpace(web.AppConfig.DefaultString("cors_allowed_origins", ""))
	if raw == "" {
		if web.BConfig.RunMode == "prod" {
			return []string{}
		}
		return []string{"http://localhost:5173", "http://127.0.0.1:5173"}
	}
	origins := []string{}
	seen := map[string]struct{}{}
	for _, part := range strings.Split(raw, ",") {
		origin := normalizeCORSOrigin(part)
		if origin == "" {
			continue
		}
		if _, exists := seen[origin]; !exists {
			seen[origin] = struct{}{}
			origins = append(origins, origin)
		}
	}
	return origins
}

func normalizeCORSOrigin(raw string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed == nil {
		return ""
	}
	scheme := strings.ToLower(parsed.Scheme)
	if parsed.User != nil || parsed.Host == "" || (scheme != "http" && scheme != "https") {
		return ""
	}
	if parsed.Path != "" && parsed.Path != "/" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return ""
	}
	return strings.ToLower(scheme + "://" + parsed.Host)
}

func configuredRateLimit() int {
	value, err := web.AppConfig.Int("rate_limit_per_minute")
	if err != nil || value <= 0 {
		return 100
	}
	return value
}

func configuredBool(key string, fallback bool) bool {
	value, err := web.AppConfig.Bool(key)
	if err != nil {
		return fallback
	}
	return value
}
