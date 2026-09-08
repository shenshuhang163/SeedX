package services

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum/common"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type AdminService struct{}

func NewAdminService() *AdminService {
	return &AdminService{}
}

func (s *AdminService) repo() *repositories.AdminRepository {
	return repositories.NewAdminRepository(app.Store())
}

func (s *AdminService) ListPlatformConfigs() ([]models.PlatformConfigItem, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListPlatformConfigs()
	}
	return nil, errors.New("mysql store unavailable")
}

func (s *AdminService) GetMetadata(adminAddress string) (*models.AdminMetadataResponse, error) {
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	roles, err := repo.ListAdminRoles(100, 0)
	if err != nil {
		return nil, err
	}
	bindings, err := repo.ListAdminRoleBindings(adminAddress, 200, 0)
	if err != nil {
		return nil, err
	}
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	return buildAdminMetadata(deployment.ProtocolVersion, adminAddress, roles.Items, bindings.Items), nil
}

func buildAdminMetadata(protocolVersion, adminAddress string, roles []models.AdminRoleItem, bindings []models.AdminRoleBindingItem) *models.AdminMetadataResponse {
	roleSet := map[string]struct{}{}
	for _, binding := range bindings {
		roleSet[binding.RoleKey] = struct{}{}
	}
	roleKeys := make([]string, 0, len(roleSet))
	permissionSet := map[string]models.AdminPermissionItem{}
	currentPermissionSet := map[string]struct{}{}
	for _, role := range roles {
		_, currentRole := roleSet[role.RoleKey]
		for _, permission := range role.Permissions {
			permissionSet[permission.PermissionKey] = permission
			if currentRole {
				currentPermissionSet[permission.PermissionKey] = struct{}{}
			}
		}
	}
	for key := range roleSet {
		roleKeys = append(roleKeys, key)
	}
	permissionKeys := make([]string, 0, len(currentPermissionSet))
	for key := range currentPermissionSet {
		permissionKeys = append(permissionKeys, key)
	}
	availablePermissions := make([]models.AdminPermissionItem, 0, len(permissionSet))
	for _, permission := range permissionSet {
		availablePermissions = append(availablePermissions, permission)
	}
	sort.Strings(roleKeys)
	sort.Strings(permissionKeys)
	sort.Slice(availablePermissions, func(i, j int) bool {
		return availablePermissions[i].PermissionKey < availablePermissions[j].PermissionKey
	})

	return &models.AdminMetadataResponse{
		ProtocolVersion: protocolVersion,
		CurrentAdmin: models.AdminCurrentIdentity{
			Address: strings.ToLower(strings.TrimSpace(adminAddress)), RoleKeys: roleKeys, PermissionKeys: permissionKeys,
		},
		Roles: roles, AvailablePermissions: availablePermissions,
		Enums: adminEnumDefinitions(), Conventions: adminAPIConventions(), Actions: adminActionDefinitions(),
	}
}

func adminEnumDefinitions() []models.AdminEnumDefinition {
	option := func(value, label, description, effect string, terminal bool) models.AdminEnumOption {
		return models.AdminEnumOption{Value: value, LabelZh: label, Description: description, Terminal: terminal, ChangeEffect: effect}
	}
	dictionary := func(entries ...string) []models.AdminEnumOption {
		options := make([]models.AdminEnumOption, 0, len(entries)/2)
		for index := 0; index+1 < len(entries); index += 2 {
			options = append(options, option(entries[index], entries[index+1], "稳定机器枚举值；前端按值判断并展示对应中文。", "只影响筛选和展示，不改变链上状态。", false))
		}
		return options
	}
	return []models.AdminEnumDefinition{
		{Key: "pointEntryType", LabelZh: "积分流水类型", Strict: true, Description: "积分只由基础积分、直属邀请奖励和根团队长运营奖励组成。", Options: []models.AdminEnumOption{
			option("base_buy", "买入基础积分", "按真实进入曲线的买入净资金乘项目倍率生成。", "增加用户基础积分和个人有效积分。", false),
			option("base_pledge", "质押基础积分", "按质押加仓真实进入曲线的净资金乘项目倍率生成。", "增加用户基础积分和个人有效积分。", false),
			option("direct_referral_reward", "直属邀请奖励", "实际邀请人获得被邀请人基础积分的 10%。", "增加邀请人的个人有效积分，不计团队业绩。", false),
			option("team_operation_reward", "团队运营奖励", "推荐树根节点按交易前有效比例获得全部下线新增基础积分的 0%-3%。", "增加团队长个人有效积分，不递归产生奖励。", false),
		}},
		{Key: "personalPointLevel", LabelZh: "个人积分等级", Strict: true, Description: "按个人累计获得的全部有效积分确定，达到后永久保留。", Options: []models.AdminEnumOption{
			option("L0", "普通", "个人有效积分 0-9,999。", "仅用于个人等级展示。", false),
			option("L1", "青铜", "个人有效积分达到 10,000。", "升级后永久保留。", false),
			option("L2", "白银", "个人有效积分达到 100,000。", "升级后永久保留。", false),
			option("L3", "黄金", "个人有效积分达到 500,000。", "升级后永久保留。", false),
			option("L4", "铂金", "个人有效积分达到 2,000,000。", "升级后永久保留。", false),
			option("L5", "黑金", "个人有效积分达到 10,000,000。", "最高个人等级。", true),
		}},
		{Key: "userTransactionType", LabelZh: "用户交易类型", Strict: true, Description: "用户交易历史 txType 字典；summary 始终由后台生成中文。", Options: dictionary(
			"create_project", "创建项目", "subscribe_node", "认购节点", "buy", "买入", "sell", "卖出",
			"pledge_buy", "质押买入", "unpledge", "解除质押", "lock_node", "锁定节点",
			"claim_unlocked", "领取解锁代币", "claim_alt_token", "领取附属代币",
			"claim_fees", "领取手续费", "claim_taxes", "领取盈利税", "claim_refund", "领取退款",
			"transfer_in", "转入", "transfer_out", "转出",
		)},
		{Key: "projectHistoryEventType", LabelZh: "链上事件类型", Strict: true, Description: "项目历史、最近事件和池子事件 eventType 字典；大小写固定。", Options: dictionary(
			"AltTokenClaimed", "领取附属代币", "Approval", "代币授权", "Buy", "买入",
			"CostBasisUpdated", "成本基准更新", "CreationFeeUpdated", "项目创建费更新",
			"CurveTableCommitmentRegistered", "曲线表承诺登记", "CurveTableRegistered", "曲线表登记",
			"ExternalPoolMigrationCreated", "外部池迁移创建", "FeePolicyUpdated", "费率策略更新",
			"FeesClaimed", "领取手续费", "FloorPoolReconciled", "地板池对账", "FloorRatchet", "地板价上调",
			"FloorRatchetSkipped", "地板价上调跳过", "RatchetThresholdUpdated", "棘轮阈值更新",
			"GraduationAnnounced", "毕业公告", "GraduationExecuted", "毕业执行",
			"LaunchFailed", "发射失败", "LPFeeDistributed", "LP 手续费分配", "NativeReceived", "收到原生币",
			"NodeLocked", "节点锁定", "NodeSubscribed", "节点认购", "PlatformIncomeRecorded", "平台收入登记",
			"PledgeCreated", "质押买入", "ProductionCurveCreated", "生产曲线创建",
			"ProfitTaxCharged", "盈利税计提", "ProjectCreated", "项目创建",
			"ProposalCreated", "提案创建", "ProposalExecuted", "提案执行", "ProposalTallied", "提案计票",
			"RefundClaimed", "领取退款", "ScaleTierUpdated", "规模档位更新",
			"ScaleTierVersionUpdated", "规模档位版本更新", "TierEconomicPolicyUpdated", "档位费率策略更新",
			"TierDistributionPolicyUpdated", "档位默认分配更新", "Sell", "卖出",
			"SignerAdded", "新增多签人", "SignerRemoved", "移除多签人", "SignerReplaced", "替换多签人",
			"TaxesClaimed", "领取盈利税", "ThresholdUpdated", "多签阈值更新", "TradingStarted", "曲线交易开启",
			"TransactionApproved", "多签交易批准", "TransactionExecuted", "多签交易执行",
			"TransactionSubmitted", "多签交易提交", "Transfer", "代币转账",
			"PlatformRevenueClaimProcessed", "平台收入领取结果", "PlatformRevenueBatchCompleted", "平台收入批量领取完成",
			"UniswapV4Graduated", "Uniswap v4 毕业回调", "UnlockedClaimed", "领取解锁代币",
			"Unpledged", "解除质押", "VoteCast", "治理投票",
		)},
		{Key: "operationLedgerAction", LabelZh: "操作账本动作", Strict: true, Description: "操作分布和操作账本 action 字典；链上事件与后台审计动作的并集。", Options: dictionary(
			"create_project", "创建项目", "subscribe_node", "认购节点", "tradingstarted", "开启交易",
			"buy", "买入", "sell", "卖出", "profit_tax", "盈利税入账", "pledge_buy", "质押买入",
			"unpledge", "解除质押", "nodelocked", "节点锁定", "unlockedclaimed", "领取解锁代币",
			"alttokenclaimed", "领取附属代币", "approval", "代币授权", "costbasisupdated", "成本基准更新",
			"claim_fees", "领取手续费", "claim_taxes", "领取盈利税", "transfer", "代币转账",
			"floorpoolreconciled", "地板池对账", "floorratchet", "地板价上调", "floorratchetskipped", "地板价上调跳过",
			"ratchetthresholdupdated", "棘轮阈值更新", "launchfailed", "发射失败", "refundclaimed", "领取退款",
			"proposalcreated", "提案创建", "votecast", "治理投票", "proposalexecuted", "提案执行",
			"proposaltallied", "提案计票", "fee_policy_updated", "费率策略更新",
			"graduationannounced", "毕业公告", "externalpoolmigrationcreated", "外部池迁移创建",
			"graduationexecuted", "毕业执行", "lp_fee_distributed", "LP 手续费分配",
			"treasury_income", "平台收入", "scaletierupdated", "规模档位更新",
			"scaletierversionupdated", "规模档位版本更新", "creationfeeupdated", "项目创建费更新",
			"tiereconomicpolicyupdated", "档位费率策略更新", "tierdistributionpolicyupdated", "档位默认分配更新",
			"transactionsubmitted", "多签交易提交", "transactionapproved", "多签交易批准",
			"transactionexecuted", "多签交易执行", "signeradded", "新增多签人",
			"signerremoved", "移除多签人", "signerreplaced", "替换多签人",
			"thresholdupdated", "多签阈值更新", "nativereceived", "收到原生币",
			"platformrevenueclaimprocessed", "平台收入领取结果", "platformrevenuebatchcompleted", "平台收入批量领取完成",
			"uniswapv4graduated", "Uniswap v4 毕业回调", "productioncurvecreated", "生产曲线创建",
			"curvetableregistered", "曲线表登记", "curvetablecommitmentregistered", "曲线表承诺登记",
			"upsert_config", "新增后台配置版本", "project_point_multiplier_upsert", "修改项目积分倍率",
			"publish_announcement", "发布平台公告", "graylist_upsert", "更新灰黑名单",
			"graylist_remove", "移除灰黑名单", "admin_target_metadata_upsert", "更新运营标签",
			"support_reply", "客服回复", "support_assign", "客服分配", "support_update_status", "客服状态更新",
			"support_upsert_canned_reply", "更新快捷回复", "support_delete_canned_reply", "删除快捷回复",
			"admin_role_bind", "授予管理员角色", "admin_role_revoke", "撤销管理员角色",
			"admin_role_unbind", "撤销管理员角色（历史别名）", "treasury_income_indexed", "平台收入索引入库",
		)},
		{Key: "feeIncomeType", LabelZh: "费用收入类型", Strict: true, Description: "费用收入账本 incomeType 字典；前缀表示收入来源，后缀表示受益方。", Options: dictionary(
			"buy_fee_floor", "买入手续费-地板池", "buy_fee_node", "买入手续费-节点",
			"buy_fee_issuer", "买入手续费-项目方", "buy_fee_platform", "买入手续费-平台",
			"sell_fee_floor", "卖出手续费-地板池", "sell_fee_node", "卖出手续费-节点",
			"sell_fee_issuer", "卖出手续费-项目方", "sell_fee_platform", "卖出手续费-平台",
			"profit_tax_floor", "盈利税-地板池", "profit_tax_node", "盈利税-节点",
			"profit_tax_issuer", "盈利税-项目方", "profit_tax_platform", "盈利税-平台",
			"project_creation_fee", "项目创建费", "lp_fee_node", "LP 手续费-节点",
			"lp_fee_creator", "LP 手续费-项目方", "lp_fee_platform", "LP 手续费-平台",
		)},
		{Key: "operationActorRole", LabelZh: "操作人角色", Strict: true, Description: "操作账本 actorRole 字典。", Options: dictionary(
			"chain_user", "链上用户", "admin", "后台管理员",
		)},
		{Key: "recordSource", LabelZh: "记录来源", Strict: true, Description: "操作账本和费用收入账本 source 字典。", Options: dictionary(
			"chain", "链上事件", "admin", "后台管理操作",
		)},
		{Key: "operationStatus", LabelZh: "操作状态", Strict: true, Description: "操作账本 status 字典。", Options: dictionary(
			"success", "成功", "failed", "失败", "pending", "处理中",
		)},
		{Key: "historyPriceSource", LabelZh: "历史价格来源", Strict: true, Description: "项目历史 priceSource 字典；空值表示该事件不适用价格。", Options: dictionary(
			"event.currentPrice", "链上事件快照价格", "derived.amounts", "按事件金额推导价格",
		)},
		{Key: "treasuryIncomeSource", LabelZh: "平台收入来源", Strict: true, Description: "收入记录 source/sourceCode 字典；当前合约仅定义代码 0。", Options: dictionary(
			"project_creation_fee", "项目创建费", "0", "项目创建费（链上代码）",
		)},
		{Key: "platformRevenueRecordType", LabelZh: "平台收入记录类型", Strict: true, Description: "平台收入执行历史 recordType 字典。", Options: dictionary(
			"claim", "单项领取结果", "batch", "批量领取汇总", "forward", "实际到账转账",
		)},
		{Key: "platformRevenueType", LabelZh: "平台收入类型", Strict: true, Description: "平台收入 claim/forward 的 revenueType 字典。", Options: dictionary(
			"fees", "平台手续费", "taxes", "平台盈利税",
		)},
		{Key: "projectState", LabelZh: "项目链上状态", Strict: true, Description: "由项目合约状态机决定，后台只能读取，不能直接修改。", Options: []models.AdminEnumOption{
			option("node_sale", "节点认购中", "项目处于首轮且唯一一轮节点认购阶段。", "允许节点认购；尚不能进行曲线买卖。", false),
			option("launch_failed", "发射失败", "认购截止后未满足合约发射条件。", "停止认购和交易，只允许符合条件的退款操作。", true),
			option("trading", "曲线交易中", "节点认购成功并进入联合曲线交易。", "允许买卖、质押及参数 4/5/6/7/8/9/12 的治理提案。", false),
			option("graduating", "毕业公告中", "毕业条件已满足且公告等待期正在进行。", "停止新买入；等待公告期完成后执行毕业。", false),
			option("graduated", "已毕业", "流动性已迁移至 Uniswap v4。", "曲线交易已结束，后续交易和 LP 管理由 Uniswap v4 承接。", true),
		}},
		{Key: "supportStatus", LabelZh: "工单状态", Strict: true, Description: "写入接口会校验状态和值之间的流转关系。", Options: []models.AdminEnumOption{
			option("open", "待处理", "工单已打开，等待或正在处理。", "进入待办统计；允许分配、回复和转为其他状态。", false),
			option("pending", "等待反馈", "后台已处理一部分，等待用户或外部信息。", "进入等待统计；仍可回复、恢复待处理或结案。", false),
			option("resolved", "已解决", "问题已解决但仍可由用户或管理员重新打开。", "移出待处理统计；可重新打开或关闭。", false),
			option("closed", "已关闭", "工单流程结束。", "移出活跃工单；如需继续沟通必须重新打开。", true),
		}},
		{Key: "supportPriority", LabelZh: "工单优先级", Strict: false, Description: "当前为推荐值，数据库兼容历史自定义值。", Options: []models.AdminEnumOption{
			option("low", "低", "一般咨询或无时效要求。", "仅影响筛选和人工处理顺序。", false),
			option("normal", "普通", "默认优先级。", "仅影响筛选和人工处理顺序。", false),
			option("high", "高", "明显影响用户核心操作。", "应提高人工处理顺序。", false),
			option("urgent", "紧急", "资金、安全或大面积服务异常。", "应置顶并立即人工介入。", false),
		}},
		{Key: "riskLevel", LabelZh: "运营风险等级", Strict: true, Description: "用于项目或用户的后台标签，不会改变链上状态。", Options: []models.AdminEnumOption{
			option("", "未评级", "尚未进行风险评级。", "清除风险筛选标签，不解除灰黑名单。", false),
			option("low", "低风险", "常规观察对象。", "仅影响后台筛选和展示。", false),
			option("medium", "中风险", "存在需持续关注的信号。", "仅影响后台筛选和展示。", false),
			option("high", "高风险", "存在明显风险，需要运营介入。", "仅影响后台筛选和展示。", false),
			option("critical", "严重风险", "可能涉及资金或安全事件。", "仅影响后台筛选；如需限制项目必须另行设置灰黑名单。", false),
		}},
		{Key: "adminTargetStatus", LabelZh: "运营处理状态", Strict: true, Description: "项目或用户的内部处理状态，不会改变账户或合约权限。", Options: []models.AdminEnumOption{
			option("", "未设置", "没有运营处理状态。", "清除状态标签。", false),
			option("normal", "正常", "已核对且暂无异常。", "标记为正常，仅影响后台展示。", false),
			option("watch", "观察中", "需要持续观察。", "进入观察筛选，不限制链上行为。", false),
			option("restricted", "限制建议", "运营建议限制，但此字段本身不执行限制。", "仅记录建议；实际限制必须使用灰黑名单或链上治理。", false),
			option("blocked", "阻断建议", "运营建议阻断，但此字段本身不执行阻断。", "仅记录建议；实际阻断必须使用灰黑名单或链上治理。", true),
		}},
		{Key: "graylistLevel", LabelZh: "项目名单级别", Strict: true, Description: "灰黑名单由独立管理接口维护。", Options: []models.AdminEnumOption{
			option("gray", "灰名单", "项目存在风险信号，需要显著提示。", "公开规则接口会展示该记录；不直接修改合约状态。", false),
			option("black", "黑名单", "项目被运营判定为高风险。", "公开规则接口会展示该记录；前端应阻止常规入口，但链上限制以合约为准。", true),
		}},
		{Key: "simulationStatus", LabelZh: "交易预检状态", Strict: true, Description: "生成链上交易参数时的模拟结果。", Options: []models.AdminEnumOption{
			option("not_run", "未模拟", "尚未执行 eth_call 模拟。", "不得据此直接发送交易。", false),
			option("blocked_by_approval", "等待授权", "ERC-20 allowance 不足。", "先提交授权交易并确认，再重新请求参数。", false),
			option("insufficient_balance", "余额不足", "钱包余额小于所需金额。", "禁止提交交易，补充余额后重试。", true),
			option("passed", "模拟通过", "授权、余额和 eth_call 模拟均通过。", "可按返回的 target/value/calldata 发送钱包交易。", true),
		}},
		{Key: "sortOrder", LabelZh: "排序方向", Strict: true, Description: "列表排序方向；未传或非法值会回退 desc。", Options: []models.AdminEnumOption{
			option("asc", "升序", "从小到大或从早到晚。", "改变列表顺序，不改变数据。", false),
			option("desc", "降序", "从大到小或从晚到早，默认值。", "改变列表顺序，不改变数据。", false),
		}},
	}
}

func adminAPIConventions() models.AdminAPIConventions {
	return models.AdminAPIConventions{
		ResponseEnvelope: "成功固定为 {code:0,message:\"ok\",data}; 失败 data 为 null，401 表示未登录，403 表示 RBAC 权限不足。",
		Pagination:       "列表统一使用 offset 分页并返回 items/total/limit/offset；total 是当前筛选条件下总数。",
		TimeFormat:       "数据库时间使用 RFC3339/ISO-8601 字符串；链上时间字段使用 Unix 秒，具体以字段类型为准。",
		DecimalEncoding:  "Token、稳定币、价格和大整数统一使用十进制字符串，前端不得转 JavaScript Number。",
		RateUnits:        "BPS: 10000=100%；PPM: 1000000=100%。",
		AddressFormat:    "EVM 地址为 0x 开头 20 字节十六进制；比较时不区分大小写，展示可使用 checksum。",
	}
}

func adminActionDefinitions() []models.AdminActionDefinition {
	return []models.AdminActionDefinition{
		{Key: "platform_config_upsert", LabelZh: "更新后台版本化配置", Permission: "admin.write", Effect: "新增配置版本；effectiveAt 之后的新业务事件使用新值，不回写历史数据。", Confirmation: "API 成功即落库，无链上交易。", RiskLevel: "medium"},
		{Key: "project_point_multiplier_upsert", LabelZh: "修改项目积分倍率", Permission: "points.write", Effect: "为单个项目新增版本化倍率；项目配置优先于档位配置，只影响生效时间后的买入和质押基础积分。", Confirmation: "API 成功即落库并写审计；历史积分流水不重算。", RiskLevel: "medium"},
		{Key: "scale_tier_tx_params", LabelZh: "生成档位更新交易", Permission: "admin.write", Effect: "只生成并模拟 setScaleTier calldata，不会自动修改链上配置。", Confirmation: "必须由 platformAdmin 钱包发送并等待交易确认。", RiskLevel: "high"},
		{Key: "creation_fee_tx_params", LabelZh: "发起创建费多签", Permission: "admin.write", Effect: "只生成 Multisig submit 包装交易，提交后仍需达到多签阈值并执行。", Confirmation: "以多签 execute 成功和链上 creationFee 更新为准。", RiskLevel: "high"},
		{Key: "platform_announcement", LabelZh: "发布平台公告", Permission: "admin.write + PlatformMultisig threshold approvals", Effect: "校验当前多签配置和阈值签名后写入公开消息时间线；授权摘要不可重放。", Confirmation: "先生成 authorization message，收集足额成员签名后再发布。", RiskLevel: "high"},
		{Key: "graylist_upsert", LabelZh: "设置灰黑名单", Permission: "admin.write", Effect: "更新公开风险名单和判断依据；不会直接修改项目合约状态。", Confirmation: "API 成功即生效并写审计日志。", RiskLevel: "high"},
		{Key: "admin_target_metadata_upsert", LabelZh: "更新运营标签", Permission: "admin.write", Effect: "更新标签、备注、处理状态和风险等级；不改变链上或登录权限。", Confirmation: "API 成功即生效并写审计日志。", RiskLevel: "low"},
		{Key: "admin_role_bind", LabelZh: "授予管理角色", Permission: "admin.rbac.write", Effect: "立即改变目标钱包可访问的管理接口；只有超级管理员持有该权限。", Confirmation: "API 成功后目标管理员下一次请求立即按新权限校验。", RiskLevel: "critical"},
		{Key: "admin_role_unbind", LabelZh: "撤销管理角色", Permission: "admin.rbac.write", Effect: "立即撤销该角色带来的权限；禁止撤销最后一个超级管理员。", Confirmation: "API 成功后目标管理员下一次请求立即按剩余权限校验。", RiskLevel: "critical"},
		{Key: "support_update_status", LabelZh: "流转工单状态", Permission: "support.write", Effect: "更新工单待办归属和统计状态，并向相关用户推送更新。", Confirmation: "API 成功即生效。", RiskLevel: "low"},
	}
}

func (s *AdminService) UpsertPlatformConfig(req models.UpsertPlatformConfigRequest, operator string) (*models.PlatformConfigActionResponse, error) {
	req.ConfigKey = strings.TrimSpace(req.ConfigKey)
	if req.ConfigKey == "" {
		return nil, errors.New("configKey is required")
	}
	if strings.TrimSpace(req.ConfigValueJSON) == "" {
		return nil, errors.New("configValueJson is required")
	}
	if err := validatePointMultiplierConfig(req.ConfigKey, req.ConfigValueJSON); err != nil {
		return nil, err
	}
	req.ConfigKey = normalizePointMultiplierConfigKey(req.ConfigKey)

	item, err := s.repo().UpsertPlatformConfig(models.UpsertPlatformConfigRequest{ConfigKey: req.ConfigKey, ConfigValueJSON: req.ConfigValueJSON, EffectiveAt: req.EffectiveAt, CreatedBy: operator})
	if err != nil {
		return nil, err
	}
	return &models.PlatformConfigActionResponse{Executed: true, Config: item}, nil
}

func validatePointMultiplierConfig(configKey, valueJSON string) error {
	configKey = strings.TrimSpace(configKey)
	suffix := ""
	suffixDescription := ""
	suffixPattern := ""
	switch {
	case strings.HasPrefix(configKey, models.PointMultiplierConfigPrefix):
		suffix = strings.TrimPrefix(configKey, models.PointMultiplierConfigPrefix)
		suffixDescription = "a bytes32 scale tier id"
		suffixPattern = `^0x[0-9a-fA-F]{64}$`
	case strings.HasPrefix(configKey, models.ProjectPointMultiplierConfigPrefix):
		suffix = strings.TrimPrefix(configKey, models.ProjectPointMultiplierConfigPrefix)
		suffixDescription = "an EVM project address"
		suffixPattern = `^0x[0-9a-fA-F]{40}$`
	default:
		return nil
	}
	if !regexp.MustCompile(suffixPattern).MatchString(suffix) {
		return errors.New("point multiplier config key must end with " + suffixDescription)
	}
	var value struct {
		Multiplier string `json:"multiplier"`
	}
	if err := json.Unmarshal([]byte(valueJSON), &value); err != nil {
		return errors.New("point multiplier configValueJson must be valid JSON")
	}
	multiplier, err := parseDecimalToWei(value.Multiplier)
	if err != nil || multiplier.Sign() <= 0 {
		return errors.New("point multiplier must be a positive decimal with at most 18 places")
	}
	return nil
}

func normalizePointMultiplierConfigKey(configKey string) string {
	configKey = strings.TrimSpace(configKey)
	for _, prefix := range []string{models.PointMultiplierConfigPrefix, models.ProjectPointMultiplierConfigPrefix} {
		if strings.HasPrefix(configKey, prefix) {
			return prefix + strings.ToLower(strings.TrimPrefix(configKey, prefix))
		}
	}
	return configKey
}

func (s *AdminService) PublishPlatformAnnouncement(req models.PublishPlatformAnnouncementRequest, operator string) (*models.PublishPlatformAnnouncementResponse, error) {
	authorization, err := s.BuildPlatformAnnouncementAuthorization(req)
	if err != nil {
		return nil, err
	}
	liveSigners := make(map[string]struct{}, len(authorization.Policy.Signers))
	for _, signer := range authorization.Policy.Signers {
		liveSigners[strings.ToLower(signer)] = struct{}{}
	}
	approved := map[string]struct{}{}
	for _, approval := range req.Approvals {
		signer := strings.ToLower(strings.TrimSpace(approval.Signer))
		if _, ok := liveSigners[signer]; !ok {
			return nil, fmt.Errorf("approval signer %s is not in the current multisig", signer)
		}
		if _, duplicate := approved[signer]; duplicate {
			return nil, fmt.Errorf("duplicate approval signer %s", signer)
		}
		recovered, err := recoverPersonalSignAddress(authorization.Message, approval.Signature)
		if err != nil || !strings.EqualFold(recovered, signer) {
			return nil, fmt.Errorf("invalid approval signature for %s", signer)
		}
		approved[signer] = struct{}{}
	}
	if uint64(len(approved)) < authorization.Policy.Threshold {
		return nil, fmt.Errorf("multisig approvals are incomplete: got %d, need %d", len(approved), authorization.Policy.Threshold)
	}
	req.Title = strings.TrimSpace(req.Title)
	req.Body = strings.TrimSpace(req.Body)
	req.PublishedBy = authorization.Policy.ContractAddress
	req.Operator = strings.ToLower(strings.TrimSpace(operator))
	req.AuthDigest = authorization.Digest
	req.Policy = authorization.Policy
	message, err := s.repo().PublishPlatformAnnouncement(req)
	if err != nil {
		return nil, err
	}
	return message, nil
}

func (s *AdminService) BuildPlatformAnnouncementAuthorization(req models.PublishPlatformAnnouncementRequest) (*models.PlatformAnnouncementAuthorizationResponse, error) {
	title := strings.TrimSpace(req.Title)
	body := strings.TrimSpace(req.Body)
	if title == "" || len(title) > 160 {
		return nil, errors.New("title must be 1-160 characters")
	}
	if body == "" || len(body) > 10000 {
		return nil, errors.New("body must be 1-10000 characters")
	}
	now := time.Now().Unix()
	if req.Deadline <= now || req.Deadline > now+15*60 {
		return nil, errors.New("deadline must be within the next 15 minutes")
	}
	overview, err := s.GetMultisigOverview(1, 0)
	if err != nil {
		return nil, err
	}
	titleHash := sha256.Sum256([]byte(title))
	bodyHash := sha256.Sum256([]byte(body))
	message := fmt.Sprintf("SeedX Platform Announcement Authorization\nChain ID: %d\nMultisig: %s\nConfig Version: %d\nTitle SHA-256: %x\nBody SHA-256: %x\nDeadline: %d",
		chainID(), overview.Policy.ContractAddress, overview.Policy.ConfigVersion, titleHash, bodyHash, req.Deadline)
	digest := sha256.Sum256([]byte(message))
	return &models.PlatformAnnouncementAuthorizationResponse{
		Message: message, Digest: fmt.Sprintf("%x", digest), Deadline: req.Deadline, Policy: overview.Policy,
	}, nil
}

func (s *AdminService) GetDiagnostics() (*models.AdminDiagnosticsResponse, error) {
	response := &models.AdminDiagnosticsResponse{
		Storage:            "unavailable",
		RuntimeChecks:      RuntimeConfigChecks(),
		IndexerCheckpoints: []models.IndexerCheckpointItem{},
		WorkerStatusRows:   []models.WorkerStatusItem{},
		IndustrialGate: models.IndustrialGateSummary{
			Status:               "blocked",
			LocalModeAvailable:   true,
			VerifyAdminRequired:  true,
			RequiredAuditActions: requiredIndustrialAuditActions(),
			RecommendedAction:    "enable MySQL, worker, RPC health, smoke evidence, and VERIFY_ADMIN_PRIVATE_KEY for the mainnet evidence gate",
		},
	}

	repo := s.repo()
	if repo.IsAvailable() {
		response.Storage = "mysql"
		checkpoints, latestEventBlock, latestSnapshotBlock, err := repo.GetDiagnostics()
		if err != nil {
			return nil, err
		}
		statusRows, err := repo.ListWorkerStatuses()
		if err != nil {
			return nil, err
		}
		response.IndexerCheckpoints = checkpoints
		response.WorkerStatusRows = statusRows
		response.LatestEventBlock = latestEventBlock
		response.LatestSnapshotBlock = latestSnapshotBlock
	}
	operationsRepo := repositories.NewTestnetRepository(app.Store())
	if operationsRepo.IsAvailable() {
		if worker, err := operationsRepo.GetLatestWorkerRun(); err == nil {
			worker.ConfirmationWindow = configuredConfirmationWindow()
			response.LatestWorkerRun = worker
		}
		if smokeRuns, err := operationsRepo.ListSmokeRuns(1, 0); err == nil && len(smokeRuns.Items) > 0 {
			response.LatestSmokeRun = smokeRuns.Items[0]
		}
		if rpc, err := operationsRepo.LatestRPCHealth(); err == nil {
			response.LatestRPCHealth = rpc
		}
	}
	response.IndustrialGate = buildIndustrialGateSummary(response)
	return response, nil
}

func buildIndustrialGateSummary(response *models.AdminDiagnosticsResponse) models.IndustrialGateSummary {
	summary := models.IndustrialGateSummary{
		Status:               "blocked",
		LocalModeAvailable:   true,
		VerifyAdminRequired:  true,
		LastIndexedBlock:     response.LatestEventBlock,
		LatestWorkerStatus:   response.LatestWorkerRun.Status,
		LatestSmokeStatus:    response.LatestSmokeRun.Status,
		LatestRPCStatus:      response.LatestRPCHealth.Status,
		RequiredAuditActions: requiredIndustrialAuditActions(),
		RecommendedAction:    "run npm run check:industrial -- -Mode mainnet-evidence after backend, worker, MySQL, and the admin verify key are ready",
	}
	hasError := false
	for _, check := range response.RuntimeChecks {
		if check.Status == "fail" && check.Severity == "error" {
			hasError = true
			break
		}
	}
	workerOK := response.LatestWorkerRun.Status == "healthy" || response.LatestWorkerRun.Status == "success"
	smokeOK := response.LatestSmokeRun.Status == "success" || response.LatestSmokeRun.Status == "completed"
	rpcOK := response.LatestRPCHealth.Status == "healthy"
	indexOK := response.LatestEventBlock > 0
	summary.OperationalEvidenceReady = !hasError && workerOK && smokeOK && rpcOK && indexOK
	if summary.OperationalEvidenceReady {
		summary.Status = "ready"
		summary.RecommendedAction = "run the mainnet evidence gate and archive the generated run log"
	} else if !hasError && (workerOK || smokeOK || rpcOK || indexOK) {
		summary.Status = "degraded"
	}
	return summary
}

func requiredIndustrialAuditActions() []string {
	return []string{
		"execute_multisig",
		"graylist_upsert",
		"graylist_remove",
		"support_assign",
		"support_reply",
		"support_update_status",
		"support_upsert_canned_reply",
		"support_delete_canned_reply",
		"treasury_income_indexed",
	}
}

func (s *AdminService) graylistRepo() *repositories.GraylistRepository {
	return repositories.NewGraylistRepository(app.Store())
}

// ListGraylist 查询灰名单/黑名单
func (s *AdminService) ListGraylist(level string, limit int, offset int) (*models.PagedResponse[models.ProjectGraylist], error) {
	repo := s.graylistRepo()
	if repo.IsAvailable() {
		return repo.List(level, limit, offset)
	}
	limit, offset = normalizePage(limit, offset, 50, 200)
	return models.NewPagedResponse([]models.ProjectGraylist{}, 0, limit, offset), nil
}

// UpsertGraylist 添加或更新灰名单
func (s *AdminService) UpsertGraylist(req models.GraylistUpsertRequest, operator string) error {
	repo := s.graylistRepo()
	if !repo.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	// 记录审计日志 (AC-8-4)，写入失败时打印日志而非静默丢弃
	if err := repo.InsertConfigAuditLog("graylist_"+req.Level, req.ProjectAddress, req.Reason, operator); err != nil {
		log.Printf("[admin] 灰名单配置审计日志写入失败 operator=%s project=%s: %v", operator, req.ProjectAddress, err)
	}
	if err := s.repo().InsertAdminActionAuditLog(operator, "graylist_upsert", "project", req.ProjectAddress, "", `{"source":"graylist"}`); err != nil {
		log.Printf("[admin] 灰名单操作审计日志写入失败 operator=%s project=%s: %v", operator, req.ProjectAddress, err)
	}
	return repo.Upsert(req, operator)
}

// RemoveGraylist 移除灰名单
func (s *AdminService) RemoveGraylist(projectAddress, operator string) error {
	repo := s.graylistRepo()
	if !repo.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	// 记录审计日志，写入失败时打印日志而非静默丢弃
	if err := repo.InsertConfigAuditLog("graylist_remove", projectAddress, "", operator); err != nil {
		log.Printf("[admin] 灰名单移除配置审计日志写入失败 operator=%s project=%s: %v", operator, projectAddress, err)
	}
	if err := s.repo().InsertAdminActionAuditLog(operator, "graylist_remove", "project", projectAddress, "", `{"source":"graylist"}`); err != nil {
		log.Printf("[admin] 灰名单移除操作审计日志写入失败 operator=%s project=%s: %v", operator, projectAddress, err)
	}
	return repo.Remove(projectAddress)
}

// ListConfigAuditLogs 查询配置变更审计日志
func (s *AdminService) ListConfigAuditLogs(paramKey string, limit int, offset int) (*models.PagedResponse[models.ConfigAuditLog], error) {
	repo := s.graylistRepo()
	if repo.IsAvailable() {
		return repo.ListConfigAuditLogs(paramKey, limit, offset)
	}
	limit, offset = normalizePage(limit, offset, 50, 200)
	return models.NewPagedResponse([]models.ConfigAuditLog{}, 0, limit, offset), nil
}

// GetPublicGraylistRules 公开灰名单判定规则 (AC-10-6)
func (s *AdminService) GetPublicGraylistRules() (interface{}, error) {
	// 返回所有灰名单/黑名单项目及其判定规则，公开透明
	repo := s.graylistRepo()
	if repo.IsAvailable() {
		page, err := repo.List("", 200, 0)
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{
			"rule":  "灰名单/黑名单由平台运营团队根据项目安全性、合规性和社区反馈判定。所有判定规则和记录均公开透明。",
			"items": page.Items,
		}, nil
	}
	return map[string]interface{}{
		"rule":  "灰名单/黑名单由平台运营团队根据项目安全性、合规性和社区反馈判定。所有判定规则和记录均公开透明。",
		"items": []interface{}{},
	}, nil
}

// GetPublicMultisigMembers 公开多签成员名单 (AC-10-6)
func (s *AdminService) GetPublicMultisigMembers() (interface{}, error) {
	overview, err := s.GetMultisigOverview(1, 0)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"contractAddress": overview.Policy.ContractAddress,
		"signers":         overview.Policy.Signers,
		"threshold":       overview.Policy.Threshold,
		"snapshotBlock":   overview.SnapshotBlock,
	}, nil
}

func (s *AdminService) ListAdminActionAuditLogs(actionType string, actor string, limit int, offset int) (*models.PagedResponse[models.AdminActionAuditLog], error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListAdminActionAuditLogs(actionType, actor, limit, offset)
	}
	limit, offset = normalizePage(limit, offset, 50, 200)
	return models.NewPagedResponse([]models.AdminActionAuditLog{}, 0, limit, offset), nil
}

func (s *AdminService) ListAdminRoles(limit int, offset int) (*models.PagedResponse[models.AdminRoleItem], error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListAdminRoles(limit, offset)
	}
	limit, offset = normalizePage(limit, offset, 50, 100)
	return models.NewPagedResponse([]models.AdminRoleItem{}, 0, limit, offset), nil
}

func (s *AdminService) ListAdminRoleBindings(address string, limit int, offset int) (*models.PagedResponse[models.AdminRoleBindingItem], error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListAdminRoleBindings(address, limit, offset)
	}
	limit, offset = normalizePage(limit, offset, 50, 200)
	return models.NewPagedResponse([]models.AdminRoleBindingItem{}, 0, limit, offset), nil
}

func (s *AdminService) UpsertAdminRoleBinding(req models.AdminRoleBindingRequest, operator string) (*models.AdminRoleBindingResponse, error) {
	address := strings.ToLower(strings.TrimSpace(req.AdminAddress))
	roleKey := strings.TrimSpace(req.RoleKey)
	if !common.IsHexAddress(address) {
		return nil, errors.New("adminAddress must be a valid EVM address")
	}
	if roleKey == "" {
		return nil, errors.New("roleKey is required")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	binding, err := repo.UpsertAdminRoleBinding(address, roleKey, operator)
	if err != nil {
		return nil, err
	}
	return &models.AdminRoleBindingResponse{Binding: *binding}, nil
}

func (s *AdminService) DeleteAdminRoleBinding(address string, roleKey string, operator string) (bool, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	roleKey = strings.TrimSpace(roleKey)
	if !common.IsHexAddress(address) {
		return false, errors.New("adminAddress must be a valid EVM address")
	}
	if roleKey == "" {
		return false, errors.New("roleKey is required")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	return repo.DeleteAdminRoleBinding(address, roleKey, operator)
}

func (s *AdminService) HasPermission(address string, permission string) bool {
	address = strings.ToLower(strings.TrimSpace(address))
	if address == "" {
		return false
	}
	repo := s.repo()
	if repo.IsAvailable() {
		ok, err := repo.HasPermission(address, permission)
		return err == nil && ok
	}
	return false
}
