export type StatusCategory =
  | 'projectState'
  | 'supportStatus'
  | 'supportPriority'
  | 'graylistLevel'
  | 'memberStatus'
  | 'runStatus'
  | 'healthStatus'
  | 'ledgerStatus'
  | 'riskLevel'
  | 'adminStatus'
  | 'booleanActive'
  | 'proposalStatus'
  | 'txType'
  | 'operationLedgerAction'
  | 'priceSource'
  | 'incomeType'
  | 'ledgerSource'
  | 'actorRole'
  | 'targetType'
  | 'adminActionType'
  | 'graduationStatus'
  | 'effectiveSource'
  | 'revenueRecordType'
  | 'generic';

export interface StatusMeta {
  label: string;
  color: string;
}

type StatusMap = Record<string, StatusMeta>;

const PROJECT_STATE_MAP: StatusMap = {
  node_sale: { label: '节点销售', color: 'orange' },
  launch_failed: { label: '发售失败', color: 'red' },
  trading: { label: '曲线交易', color: 'blue' },
  curve_trading: { label: '曲线交易', color: 'blue' },
  graduating: { label: '毕业中', color: 'cyan' },
  graduated: { label: '已毕业', color: 'green' },
  upcoming: { label: '未开始', color: 'default' },
};

const SUPPORT_STATUS_MAP: StatusMap = {
  open: { label: '待处理', color: 'blue' },
  pending: { label: '处理中', color: 'orange' },
  resolved: { label: '已解决', color: 'green' },
  closed: { label: '已关闭', color: 'default' },
  assigned: { label: '已分配', color: 'cyan' },
  read: { label: '已读', color: 'default' },
  disabled: { label: '已停用', color: 'default' },
};

const SUPPORT_PRIORITY_MAP: StatusMap = {
  low: { label: '低', color: 'default' },
  normal: { label: '普通', color: 'blue' },
  medium: { label: '中', color: 'orange' },
  high: { label: '高', color: 'red' },
  urgent: { label: '紧急', color: 'red' },
};

const GRAYLIST_LEVEL_MAP: StatusMap = {
  gray: { label: '灰名单', color: 'orange' },
  black: { label: '黑名单', color: 'red' },
  empty: { label: '无记录', color: 'default' },
};

const MEMBER_STATUS_MAP: StatusMap = {
  active: { label: '正常', color: 'green' },
  inactive: { label: '未激活', color: 'default' },
  disabled: { label: '禁用', color: 'red' },
  frozen: { label: '冻结', color: 'orange' },
  enabled: { label: '启用', color: 'green' },
  banned: { label: '封禁', color: 'red' },
  suspended: { label: '暂停', color: 'orange' },
};

const RUN_STATUS_MAP: StatusMap = {
  running: { label: '运行中', color: 'processing' },
  pending: { label: '等待中', color: 'orange' },
  success: { label: '成功', color: 'green' },
  succeeded: { label: '成功', color: 'green' },
  completed: { label: '已完成', color: 'green' },
  failed: { label: '失败', color: 'red' },
  error: { label: '错误', color: 'red' },
  registered: { label: '已注册', color: 'cyan' },
  ok: { label: '正常', color: 'green' },
  idle: { label: '空闲', color: 'default' },
  stopped: { label: '已停止', color: 'default' },
};

const HEALTH_STATUS_MAP: StatusMap = {
  ok: { label: '正常', color: 'green' },
  healthy: { label: '健康', color: 'green' },
  pass: { label: '通过', color: 'green' },
  passed: { label: '通过', color: 'green' },
  warn: { label: '告警', color: 'orange' },
  warning: { label: '告警', color: 'orange' },
  degraded: { label: '降级', color: 'orange' },
  error: { label: '异常', color: 'red' },
  failed: { label: '失败', color: 'red' },
  critical: { label: '严重', color: 'red' },
  unknown: { label: '未知', color: 'default' },
  mismatch: { label: '不一致', color: 'orange' },
  stale: { label: '过期', color: 'orange' },
  lagging: { label: '滞后', color: 'orange' },
};

const LEDGER_STATUS_MAP: StatusMap = {
  pending: { label: '待确认', color: 'orange' },
  confirmed: { label: '已确认', color: 'green' },
  success: { label: '成功', color: 'green' },
  failed: { label: '失败', color: 'red' },
  reverted: { label: '已回滚', color: 'red' },
  indexed: { label: '已索引', color: 'green' },
};

const RISK_LEVEL_MAP: StatusMap = {
  low: { label: '低风险', color: 'green' },
  medium: { label: '中风险', color: 'orange' },
  high: { label: '高风险', color: 'red' },
  critical: { label: '严重风险', color: 'red' },
};

const ADMIN_STATUS_MAP: StatusMap = {
  normal: { label: '正常', color: 'green' },
  watch: { label: '观察', color: 'orange' },
  restricted: { label: '限制', color: 'red' },
  verified: { label: '已验证', color: 'green' },
  flagged: { label: '已标记', color: 'orange' },
};

const PROPOSAL_STATUS_MAP: StatusMap = {
  active: { label: '进行中', color: 'blue' },
  pending_tally: { label: '计票中', color: 'orange' },
  passed: { label: '已通过', color: 'green' },
  rejected: { label: '已拒绝', color: 'red' },
  executed: { label: '已执行', color: 'green' },
};

const BOOLEAN_ACTIVE_MAP: StatusMap = {
  true: { label: '启用', color: 'green' },
  false: { label: '停用', color: 'default' },
};

const TX_TYPE_MAP: StatusMap = {
  // ProjectAction
  buy: { label: '买入', color: 'green' },
  sell: { label: '卖出', color: 'red' },
  subscribenode: { label: '节点认购', color: 'cyan' },
  subscribe_node: { label: '节点认购', color: 'cyan' },
  marklaunchfailed: { label: '标记发售失败', color: 'red' },
  mark_launch_failed: { label: '标记发售失败', color: 'red' },
  claimrefund: { label: '领取退款', color: 'green' },
  claim_refund: { label: '领取退款', color: 'green' },
  pledgebuy: { label: '质押买入', color: 'orange' },
  pledge_buy: { label: '质押买入', color: 'orange' },
  pledge: { label: '质押', color: 'orange' },
  unpledge: { label: '解押', color: 'default' },
  locknode: { label: '锁定节点', color: 'orange' },
  lock_node: { label: '锁定节点', color: 'orange' },
  claimunlocked: { label: '领取解锁', color: 'green' },
  claim_unlocked: { label: '领取解锁', color: 'green' },
  claimalttoken: { label: '领取附属代币', color: 'green' },
  claim_alt_token: { label: '领取附属代币', color: 'green' },
  alttokenclaimed: { label: '领取附属代币', color: 'green' },
  claimfees: { label: '领取手续费', color: 'green' },
  claim_fees: { label: '领取手续费', color: 'green' },
  claimtaxes: { label: '领取盈利税', color: 'green' },
  claim_taxes: { label: '领取盈利税', color: 'green' },
  createproposal: { label: '创建提案', color: 'purple' },
  create_proposal: { label: '创建提案', color: 'purple' },
  vote: { label: '投票', color: 'purple' },
  tallyvotes: { label: '计票', color: 'purple' },
  tally_votes: { label: '计票', color: 'purple' },
  executeproposal: { label: '执行提案', color: 'green' },
  execute_proposal: { label: '执行提案', color: 'green' },
  triggergraduation: { label: '触发毕业', color: 'cyan' },
  trigger_graduation: { label: '触发毕业', color: 'cyan' },
  executegraduation: { label: '执行毕业', color: 'green' },
  execute_graduation: { label: '执行毕业', color: 'green' },
  collectanddistribute: { label: '收集并分配', color: 'default' },
  collect_and_distribute: { label: '收集并分配', color: 'default' },
  createproject: { label: '创建项目', color: 'blue' },
  create_project: { label: '创建项目', color: 'blue' },
  // 链上事件 / 别名
  curvebuy: { label: '曲线买入', color: 'green' },
  curve_buy: { label: '曲线买入', color: 'green' },
  curvesell: { label: '曲线卖出', color: 'red' },
  curve_sell: { label: '曲线卖出', color: 'red' },
  nodebuy: { label: '节点认购', color: 'cyan' },
  node_buy: { label: '节点认购', color: 'cyan' },
  nodesubscribed: { label: '节点认购', color: 'cyan' },
  pledgecreated: { label: '质押', color: 'orange' },
  unpledged: { label: '解押', color: 'default' },
  projectcreated: { label: '项目创建', color: 'blue' },
  tradingstarted: { label: '曲线交易开启', color: 'blue' },
  trading_started: { label: '曲线交易开启', color: 'blue' },
  graduationannounced: { label: '毕业公告', color: 'cyan' },
  graduationcancelled: { label: '毕业取消', color: 'default' },
  graduationexecuted: { label: '池子毕业', color: 'green' },
  graduation: { label: '池子毕业', color: 'green' },
  lpfedistributed: { label: 'LP 手续费分配', color: 'default' },
  launchfailed: { label: '发售失败', color: 'red' },
  votecast: { label: '治理投票', color: 'purple' },
  proposalcreated: { label: '治理提案', color: 'purple' },
  proposalexecuted: { label: '提案执行', color: 'green' },
  nodesale: { label: '节点销售', color: 'orange' },
  transferout: { label: '转出', color: 'orange' },
  transfer_out: { label: '转出', color: 'orange' },
  transferin: { label: '转入', color: 'cyan' },
  transfer_in: { label: '转入', color: 'cyan' },
  deposit: { label: '历史存入抵押物', color: 'orange' },
  withdraw: { label: '历史提取抵押物', color: 'orange' },
  borrow: { label: '历史借款', color: 'orange' },
  repay: { label: '历史还款', color: 'green' },
  // 链上事件（eventType 归一化后）
  approval: { label: '代币授权', color: 'default' },
  costbasisupdated: { label: '成本基准更新', color: 'default' },
  creationfeeupdated: { label: '项目创建费更新', color: 'blue' },
  curvetablecommitmentregistered: { label: '曲线表承诺登记', color: 'blue' },
  curvetableregistered: { label: '曲线表登记', color: 'blue' },
  externalpoolmigrationcreated: { label: '外部池迁移创建', color: 'cyan' },
  feesclaimed: { label: '领取手续费', color: 'green' },
  floorratchet: { label: '地板价上调', color: 'blue' },
  lpfeedistributed: { label: 'LP 手续费分配', color: 'default' },
  nativereceived: { label: '收到原生币', color: 'orange' },
  nodelocked: { label: '节点锁定', color: 'orange' },
  productioncurvecreated: { label: '生产曲线创建', color: 'blue' },
  profittaxcharged: { label: '盈利税计提', color: 'orange' },
  refundclaimed: { label: '领取退款', color: 'green' },
  scaletierupdated: { label: '规模档位更新', color: 'blue' },
  scaletierversionupdated: { label: '规模档位版本更新', color: 'blue' },
  signeradded: { label: '新增多签人', color: 'orange' },
  signerremoved: { label: '移除多签人', color: 'orange' },
  signerreplaced: { label: '替换多签人', color: 'orange' },
  taxesclaimed: { label: '领取盈利税', color: 'green' },
  thresholdupdated: { label: '多签阈值更新', color: 'orange' },
  transactionapproved: { label: '多签交易批准', color: 'orange' },
  transactionexecuted: { label: '多签交易执行', color: 'green' },
  transactionsubmitted: { label: '多签交易提交', color: 'orange' },
  transfer: { label: '代币转账', color: 'default' },
  uniswapv4graduated: { label: 'Uniswap v4 毕业回调', color: 'cyan' },
  unlockedclaimed: { label: '领取解锁代币', color: 'green' },
  // 操作账本
  fee_policy_updated: { label: '费率策略更新', color: 'blue' },
  feepolicyupdated: { label: '费率策略更新', color: 'blue' },
  proposal_tallied: { label: '提案计票', color: 'purple' },
  proposaltallied: { label: '提案计票', color: 'purple' },
  treasury_income: { label: '国库收入', color: 'green' },
  treasuryincome: { label: '国库收入', color: 'green' },
  platformincomerecorded: { label: '平台收入入账', color: 'green' },
  platform_income_recorded: { label: '平台收入入账', color: 'green' },
};

const OPERATION_LEDGER_ACTION_MAP: StatusMap = {
  create_project: { label: '创建项目', color: 'blue' },
  subscribe_node: { label: '认购节点', color: 'cyan' },
  tradingstarted: { label: '开启交易', color: 'blue' },
  buy: { label: '买入', color: 'green' },
  sell: { label: '卖出', color: 'red' },
  profit_tax: { label: '利润税入账', color: 'orange' },
  pledge_buy: { label: '质押买入', color: 'orange' },
  unpledge: { label: '解除质押', color: 'default' },
  nodelocked: { label: '节点锁定', color: 'orange' },
  unlockedclaimed: { label: '领取解锁代币', color: 'green' },
  alttokenclaimed: { label: '领取 Alt Token', color: 'green' },
  approval: { label: 'ERC20 授权', color: 'default' },
  costbasisupdated: { label: '成本基准更新', color: 'default' },
  claim_fees: { label: '领取手续费', color: 'green' },
  claim_taxes: { label: '领取利润税', color: 'green' },
  transfer: { label: 'ERC20 Transfer 转账', color: 'default' },
  floorratchet: { label: '地板价上调', color: 'blue' },
  launchfailed: { label: '发射失败', color: 'red' },
  refundclaimed: { label: '领取退款', color: 'green' },
  proposalcreated: { label: '提案创建', color: 'purple' },
  votecast: { label: '治理投票', color: 'purple' },
  proposalexecuted: { label: '提案执行', color: 'green' },
  proposaltallied: { label: '提案计票', color: 'purple' },
  fee_policy_updated: { label: '费率策略更新', color: 'blue' },
  graduationannounced: { label: '毕业公告', color: 'cyan' },
  graduationcancelled: { label: '毕业取消', color: 'default' },
  externalpoolmigrationcreated: { label: '外部流动性池迁移创建', color: 'cyan' },
  graduationexecuted: { label: '毕业执行', color: 'green' },
  lp_fee_distributed: { label: 'LP 分账', color: 'default' },
  treasury_income: { label: '平台收入', color: 'green' },
  platformincomerecorded: { label: '平台收入入账', color: 'green' },
  platform_income_recorded: { label: '平台收入入账', color: 'green' },
  scaletierupdated: { label: '平台 Scale Tier 更新', color: 'blue' },
  scaletierversionupdated: { label: '平台 Scale Tier 链上版本更新', color: 'blue' },
  creationfeeupdated: { label: '发射手续费更新', color: 'blue' },
  transactionsubmitted: { label: '多签交易提交', color: 'orange' },
  transactionapproved: { label: '多签交易批准', color: 'orange' },
  transactionexecuted: { label: '多签交易执行', color: 'green' },
  signeradded: { label: '多签签名人新增', color: 'orange' },
  signerremoved: { label: '多签签名人移除', color: 'orange' },
  signerreplaced: { label: '多签签名人替换', color: 'orange' },
  thresholdupdated: { label: '多签阈值更新', color: 'orange' },
  nativereceived: { label: '多签收到原生币', color: 'orange' },
  uniswapv4graduated: { label: 'Uniswap v4 Adapter 毕业回调', color: 'cyan' },
  infinitygraduated: { label: 'Infinity Adapter 毕业回调', color: 'cyan' },
  productioncurvecreated: { label: '生产曲线创建', color: 'blue' },
  curvetableregistered: { label: '曲线表登记', color: 'blue' },
  curvetablecommitmentregistered: { label: '曲线表承诺登记', color: 'blue' },
  upsert_config: { label: '新增平台后端配置版本', color: 'blue' },
  project_point_multiplier_upsert: { label: '修改项目积分倍率', color: 'blue' },
  publish_announcement: { label: '发布平台公告', color: 'cyan' },
  graylist_upsert: { label: '新增或更新灰/黑名单', color: 'orange' },
  graylist_remove: { label: '移除灰/黑名单', color: 'default' },
  admin_target_metadata_upsert: { label: '更新运营标签/风险备注', color: 'blue' },
  support_reply: { label: '客服回复', color: 'blue' },
  support_assign: { label: '客服分配', color: 'cyan' },
  support_update_status: { label: '客服状态更新', color: 'orange' },
  support_upsert_canned_reply: { label: '新增或更新快捷回复', color: 'blue' },
  support_delete_canned_reply: { label: '删除快捷回复', color: 'red' },
  admin_role_bind: { label: '授予管理员角色', color: 'green' },
  admin_role_revoke: { label: '撤销管理员角色', color: 'red' },
  admin_role_unbind: { label: '撤销管理员角色（管理元数据历史别名）', color: 'red' },
  treasury_income_indexed: { label: '平台收入索引入库', color: 'green' },
};

const PRICE_SOURCE_MAP: StatusMap = {
  curve: { label: '曲线表', color: 'blue' },
  curve_table: { label: '曲线表', color: 'blue' },
  curvetable: { label: '曲线表', color: 'blue' },
  effective_price: { label: '有效价格', color: 'blue' },
  effectiveprice: { label: '有效价格', color: 'blue' },
  trade: { label: '成交价格', color: 'green' },
  computed: { label: '计算价格', color: 'cyan' },
  on_chain: { label: '链上', color: 'blue' },
  onchain: { label: '链上', color: 'blue' },
  chain: { label: '链上', color: 'blue' },
  pool: { label: '池子', color: 'cyan' },
  snapshot: { label: '快照', color: 'default' },
  kline: { label: 'K 线', color: 'default' },
  quote: { label: '报价', color: 'orange' },
  api: { label: '接口', color: 'default' },
  event: { label: '事件', color: 'default' },
  ratio: { label: '比率', color: 'default' },
};

const INCOME_TYPE_MAP: StatusMap = {
  fee: { label: '手续费', color: 'green' },
  tax: { label: '税费', color: 'orange' },
  buy_fee: { label: '买入手续费', color: 'green' },
  buy_fee_floor: { label: '买入手续费（地板池）', color: 'default' },
  buy_fee_node: { label: '买入手续费（节点）', color: 'cyan' },
  buy_fee_issuer: { label: '买入手续费（项目方）', color: 'purple' },
  buy_fee_platform: { label: '买入手续费（平台）', color: 'blue' },
  sell_fee: { label: '卖出手续费', color: 'red' },
  sell_fee_floor: { label: '卖出手续费（地板池）', color: 'default' },
  sell_fee_node: { label: '卖出手续费（节点）', color: 'cyan' },
  sell_fee_issuer: { label: '卖出手续费（项目方）', color: 'purple' },
  sell_fee_platform: { label: '卖出手续费（平台）', color: 'blue' },
  profit_tax: { label: '利润税', color: 'orange' },
  profit_tax_floor: { label: '盈利税（地板池）', color: 'default' },
  profit_tax_node: { label: '盈利税（节点）', color: 'cyan' },
  profit_tax_issuer: { label: '盈利税（项目方）', color: 'purple' },
  profit_tax_platform: { label: '盈利税（平台）', color: 'blue' },
  platform_fee: { label: '平台手续费', color: 'blue' },
  platform_income: { label: '平台收入', color: 'blue' },
  node_fee: { label: '节点手续费', color: 'cyan' },
  issuer_fee: { label: '发行方手续费', color: 'purple' },
  floor_fee: { label: '底价手续费', color: 'default' },
  fee_floor: { label: '底价手续费', color: 'default' },
  fee_node: { label: '节点手续费', color: 'cyan' },
  fee_issuer: { label: '发行方手续费', color: 'purple' },
  fee_platform: { label: '平台手续费', color: 'blue' },
  tax_floor: { label: '底价税费', color: 'default' },
  tax_node: { label: '节点税费', color: 'cyan' },
  tax_issuer: { label: '发行方税费', color: 'purple' },
  tax_platform: { label: '平台税费', color: 'blue' },
  lp_fee: { label: 'LP 手续费', color: 'default' },
  lp_fee_node: { label: 'LP 节点分成', color: 'cyan' },
  lp_fee_creator: { label: 'LP 创建者分成', color: 'purple' },
  lp_fee_platform: { label: 'LP 平台分成', color: 'blue' },
  trading_fee: { label: '交易手续费', color: 'green' },
  node_subscription: { label: '节点认购', color: 'cyan' },
  project_creation_fee: { label: '项目创建费', color: 'purple' },
  fees: { label: '手续费', color: 'green' },
  taxes: { label: '盈利税', color: 'orange' },
};

const REVENUE_RECORD_TYPE_MAP: StatusMap = {
  claim: { label: '单项领取', color: 'blue' },
  batch: { label: '批次汇总', color: 'purple' },
  forward: { label: '实际到账', color: 'green' },
};

const LEDGER_SOURCE_MAP: StatusMap = {
  on_chain: { label: '链上', color: 'blue' },
  onchain: { label: '链上', color: 'blue' },
  chain: { label: '链上', color: 'blue' },
  indexer: { label: '索引器', color: 'cyan' },
  worker: { label: 'Worker', color: 'cyan' },
  api: { label: '接口', color: 'default' },
  manual: { label: '手动', color: 'orange' },
  admin: { label: '后台', color: 'purple' },
  treasury: { label: '金库', color: 'green' },
  contract: { label: '合约', color: 'blue' },
  event: { label: '事件', color: 'default' },
  system: { label: '系统', color: 'default' },
};

const ACTOR_ROLE_MAP: StatusMap = {
  user: { label: '用户', color: 'blue' },
  chain_user: { label: '链上用户', color: 'blue' },
  member: { label: '会员', color: 'blue' },
  issuer: { label: '发行方', color: 'purple' },
  creator: { label: '创建者', color: 'purple' },
  platform: { label: '平台', color: 'cyan' },
  admin: { label: '后台管理员', color: 'orange' },
  operator: { label: '运营', color: 'orange' },
  node_holder: { label: '节点持有者', color: 'cyan' },
  nodeholder: { label: '节点持有者', color: 'cyan' },
  node: { label: '节点', color: 'cyan' },
  system: { label: '系统', color: 'default' },
  contract: { label: '合约', color: 'blue' },
};

const TARGET_TYPE_MAP: StatusMap = {
  project: { label: '项目', color: 'blue' },
  member: { label: '会员', color: 'blue' },
  user: { label: '用户', color: 'blue' },
  config: { label: '配置', color: 'default' },
  conversation: { label: '会话', color: 'cyan' },
  role: { label: '角色', color: 'purple' },
  permission: { label: '权限', color: 'purple' },
  graylist: { label: '灰名单', color: 'orange' },
  proposal: { label: '提案', color: 'purple' },
  announcement: { label: '公告', color: 'cyan' },
  treasury: { label: '金库', color: 'green' },
  platform: { label: '平台', color: 'cyan' },
  multisig: { label: '多签', color: 'orange' },
  smoke_run: { label: '烟雾测试', color: 'default' },
  indexer: { label: '索引器', color: 'cyan' },
  income_record: { label: '收入记录', color: 'green' },
  fee_income: { label: '费用收入', color: 'green' },
  operation_ledger: { label: '操作账本', color: 'default' },
};

const ADMIN_ACTION_TYPE_MAP: StatusMap = {
  create: { label: '创建', color: 'green' },
  update: { label: '更新', color: 'blue' },
  delete: { label: '删除', color: 'red' },
  upsert: { label: '更新或创建', color: 'blue' },
  grant: { label: '授权', color: 'green' },
  revoke: { label: '撤销', color: 'red' },
  assign: { label: '分配', color: 'cyan' },
  unassign: { label: '取消分配', color: 'orange' },
  resolve: { label: '解决', color: 'green' },
  close: { label: '关闭', color: 'default' },
  reopen: { label: '重新打开', color: 'blue' },
  enable: { label: '启用', color: 'green' },
  disable: { label: '停用', color: 'red' },
  upload: { label: '上传', color: 'blue' },
  login: { label: '登录', color: 'cyan' },
  logout: { label: '登出', color: 'default' },
  bind: { label: '绑定', color: 'green' },
  unbind: { label: '解绑', color: 'orange' },
  approve: { label: '批准', color: 'green' },
  reject: { label: '拒绝', color: 'red' },
  execute: { label: '执行', color: 'green' },
  reconcile: { label: '对账', color: 'orange' },
  rebuild: { label: '重建', color: 'orange' },
  trigger: { label: '触发', color: 'cyan' },
  reply: { label: '回复', color: 'blue' },
  read: { label: '已读', color: 'default' },
  metadata_update: { label: '元数据更新', color: 'blue' },
  status_change: { label: '状态变更', color: 'orange' },
  // 管理员审计动作机器码
  upsert_config: { label: '新增平台后端配置版本', color: 'blue' },
  project_point_multiplier_upsert: { label: '修改项目积分倍率', color: 'blue' },
  publish_announcement: { label: '发布平台公告', color: 'cyan' },
  graylist_upsert: { label: '新增或更新灰/黑名单', color: 'orange' },
  graylist_remove: { label: '移除灰/黑名单', color: 'default' },
  admin_target_metadata_upsert: { label: '更新运营标签/风险备注', color: 'blue' },
  support_reply: { label: '客服回复', color: 'blue' },
  support_assign: { label: '客服分配', color: 'cyan' },
  support_update_status: { label: '客服状态更新', color: 'orange' },
  support_upsert_canned_reply: { label: '新增或更新快捷回复', color: 'blue' },
  support_delete_canned_reply: { label: '删除快捷回复', color: 'red' },
  admin_role_bind: { label: '授予管理员角色', color: 'green' },
  admin_role_revoke: { label: '撤销管理员角色', color: 'red' },
  admin_role_unbind: { label: '撤销管理员角色（管理元数据历史别名）', color: 'red' },
  treasury_income_indexed: { label: '平台收入索引入库', color: 'green' },
  // 客服会话审计动作机器码
  create_conversation: { label: '用户创建客服会话', color: 'cyan' },
  send_user_message: { label: '用户发送消息', color: 'blue' },
  send_admin_message: { label: '管理员回复消息', color: 'blue' },
  assign_conversation: { label: '分配处理人', color: 'cyan' },
  update_status: { label: '更新会话状态', color: 'orange' },
};

const GRADUATION_STATUS_MAP: StatusMap = {
  announced: { label: '已公告', color: 'cyan' },
  pending: { label: '待执行', color: 'orange' },
  pending_execute: { label: '待执行', color: 'orange' },
  executed: { label: '已执行', color: 'green' },
  cancelled: { label: '已取消', color: 'default' },
  canceled: { label: '已取消', color: 'default' },
  failed: { label: '失败', color: 'red' },
  active: { label: '进行中', color: 'blue' },
};

const EFFECTIVE_SOURCE_MAP: StatusMap = {
  project: { label: '项目覆盖', color: 'green' },
  scale_tier: { label: 'Scale Tier', color: 'blue' },
  default: { label: '默认', color: 'default' },
};

const CATEGORY_MAPS: Record<StatusCategory, StatusMap> = {
  projectState: PROJECT_STATE_MAP,
  supportStatus: SUPPORT_STATUS_MAP,
  supportPriority: SUPPORT_PRIORITY_MAP,
  graylistLevel: GRAYLIST_LEVEL_MAP,
  memberStatus: MEMBER_STATUS_MAP,
  runStatus: RUN_STATUS_MAP,
  healthStatus: HEALTH_STATUS_MAP,
  ledgerStatus: LEDGER_STATUS_MAP,
  riskLevel: RISK_LEVEL_MAP,
  adminStatus: ADMIN_STATUS_MAP,
  proposalStatus: PROPOSAL_STATUS_MAP,
  booleanActive: BOOLEAN_ACTIVE_MAP,
  txType: TX_TYPE_MAP,
  operationLedgerAction: OPERATION_LEDGER_ACTION_MAP,
  priceSource: PRICE_SOURCE_MAP,
  incomeType: INCOME_TYPE_MAP,
  ledgerSource: LEDGER_SOURCE_MAP,
  actorRole: ACTOR_ROLE_MAP,
  targetType: TARGET_TYPE_MAP,
  adminActionType: ADMIN_ACTION_TYPE_MAP,
  graduationStatus: GRADUATION_STATUS_MAP,
  effectiveSource: EFFECTIVE_SOURCE_MAP,
  revenueRecordType: REVENUE_RECORD_TYPE_MAP,
  generic: {},
};

const GLOBAL_STATUS_MAP: StatusMap = {
  ...PROJECT_STATE_MAP,
  ...SUPPORT_STATUS_MAP,
  ...SUPPORT_PRIORITY_MAP,
  ...GRAYLIST_LEVEL_MAP,
  ...MEMBER_STATUS_MAP,
  ...RUN_STATUS_MAP,
  ...HEALTH_STATUS_MAP,
  ...LEDGER_STATUS_MAP,
  ...RISK_LEVEL_MAP,
  ...ADMIN_STATUS_MAP,
  ...PROPOSAL_STATUS_MAP,
  ...BOOLEAN_ACTIVE_MAP,
  ...TX_TYPE_MAP,
  ...OPERATION_LEDGER_ACTION_MAP,
  ...PRICE_SOURCE_MAP,
  ...INCOME_TYPE_MAP,
  ...LEDGER_SOURCE_MAP,
  ...ACTOR_ROLE_MAP,
  ...TARGET_TYPE_MAP,
  ...ADMIN_ACTION_TYPE_MAP,
  ...GRADUATION_STATUS_MAP,
  ...EFFECTIVE_SOURCE_MAP,
  ...REVENUE_RECORD_TYPE_MAP,
};

function normalizeTxTypeKey(value: unknown): string {
  return normalizeKey(value).replace(/[_\s-]+/g, '');
}

function resolveTxTypeMeta(value: unknown): StatusMeta {
  const normalized = normalizeTxTypeKey(value);

  if (!normalized) {
    return { label: '-', color: 'default' };
  }

  const matched =
    TX_TYPE_MAP[normalized] ||
    OPERATION_LEDGER_ACTION_MAP[normalized] ||
    OPERATION_LEDGER_ACTION_MAP[normalizeKey(value)];
  if (matched) {
    return matched;
  }

  if (normalized.includes('unpledge')) {
    return TX_TYPE_MAP.unpledged;
  }

  if (normalized.includes('pledge')) {
    return TX_TYPE_MAP.pledge;
  }

  if ((normalized.includes('node') && normalized.includes('buy')) || normalized === 'nodesubscribed') {
    return TX_TYPE_MAP.nodesubscribed;
  }

  if (normalized.includes('sell') || normalized === 'curvesell') {
    return TX_TYPE_MAP.sell;
  }

  if (normalized.includes('buy') || normalized === 'curvebuy') {
    return TX_TYPE_MAP.buy;
  }

  return {
    label: String(value),
    color: 'default',
  };
}

function normalizeKey(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }

  if (typeof value === 'boolean') {
    return String(value);
  }

  return String(value).trim().toLowerCase();
}

function formatFallbackLabel(value: unknown): string {
  return String(value).replace(/[_-]+/g, ' ').trim() || '-';
}

export function resolveStatusMeta(
  value: unknown,
  category: StatusCategory = 'generic',
): StatusMeta {
  if (category === 'txType') {
    return resolveTxTypeMeta(value);
  }

  const key = normalizeKey(value);

  if (!key) {
    return { label: '-', color: 'default' };
  }

  const categoryMap = CATEGORY_MAPS[category];
  const matched = categoryMap[key] || GLOBAL_STATUS_MAP[key];

  if (matched) {
    return matched;
  }

  return {
    label: formatFallbackLabel(value),
    color: 'default',
  };
}

export function getStatusOptions(category: StatusCategory) {
  const optionsByLabel = new Map<string, { value: string; label: string }>();

  Object.entries(CATEGORY_MAPS[category]).forEach(([value, meta]) => {
    const existing = optionsByLabel.get(meta.label);
    const option = { value, label: meta.label };

    if (!existing || (!existing.value.includes('_') && value.includes('_'))) {
      optionsByLabel.set(meta.label, option);
    }
  });

  return Array.from(optionsByLabel.values());
}
