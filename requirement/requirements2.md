# Requirements Document

> Caller-neutral revision: **2026-08-30 VERIFIED LIVE**. 前后端应使用 Ethereum Sepolia protocol `seedx_sepolia_20260830_ba689b51`、起始区块 `11596234`、source bundle `0xba689b51bb3ba62733b01c8a1c84012f810da325d42b822709e5b681b35754b7`、curve commitments `paramsHash=0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a` / `pointsHash=0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62` 对应的 manifest、integration config 与 ABI。三类 actor、六个入口的 18 笔业务交易已链上验证；合约层兼容不等于当前 SeedX 应用已支持 Safe，具体边界见 `docs/SeedX_Caller_Neutral_Contract_Release_20260830.md`。

> Robinhood 主网生产决议：**2026-08-31 CONFIRMED**。目标链为 Robinhood Chain Mainnet（Chain ID `4663`），计价资产为官方 6-decimal USDG，毕业场所为 Uniswap v4，只启用 `robinhood-uniswap-v4-production` 单一综合 Tier。创建费由 Platform 直接转给 PlatformMultisig 当前 `revenueRecipient`，不是先留在 Multisig。本文后续 BSC/USDC/三档/Pancake 或“创建费转入 Multisig”的旧句如与本决议冲突，以本决议和主网确认书为准。

## Introduction

本需求定义**基于 BSC 的 Token 发射平台（Launchpad Platform）**，作为调用样板 Token 模板（参见 `bsc-ana-token-template`）生成单个 Token 项目实例的运营层。

平台 MVP 包含三大模块：

1. **项目管理（Project Management）**：项目创建（含模板部署）、项目目录与详情、状态监控、治理入口、历史索引
2. **用户管理（User Management）**：钱包连接、签名登录、个人资产/历史展示、积分系统、消息中心
3. **平台自身功能（Platform Operations）**：平台多签合约管理收入

平台坚持去中心化原则：**任何人连钱包 + 支付创建费即可发起项目**，不设 Issuer 注册、KYC/KYB、白名单等准入机制。Token 项目部署后协议完全自主运行（参见 token-template 的相关 Requirement），平台无权暂停、冻结或下架。

**MVP 不包含**：平台 Token、平台 Token 经济捕获、数据看板、理财产品、推荐返佣（用积分替代）、KYC/KYB、Issuer 准入审批。

## Glossary

- **Platform_Multisig**：平台多签合约（基于自研简化版多签），统一管理平台收入领取权限和最终收款地址。项目创建费直接进入当前 `revenueRecipient`；Token 项目的"平台部分"分润和毕业 LP 手续费的"平台部分"仍先记账给 Multisig，由 Multisig 领取后在同一交易内把本次新增稳定币转给当前 `revenueRecipient`。
- **Project_Creation_Fee**：项目创建费，初始值 100 USDC，由 Platform_Multisig 通过多签流程可调。任何地址连接钱包后调用 `createProject()` 必须支付当前生效的创建费，并由 Platform 直接转给 Multisig 当前 `revenueRecipient`，**无论后续节点预售是否成功，创建费均不退**。
- **Referral_Link**：推荐链接，URL 形式（前端附带 `?ref=<referrerAddress>` 参数）。新用户首次连接钱包时，如有 referrer 参数则永久绑定为该用户的推荐人。
- **Referrer**：推荐人。被推荐用户每获得 1 积分，推荐人额外获得 0.1 积分（10% 单层返佣，无多级返佣）。
- **Points**：积分，链下记账，无链上代币形态。普通买入按 `(USDC_in − fee) × 该项目 Scale_Tier 对应的积分倍率` 发放给 buyer；质押加仓按 `(user_pay − 加仓手续费) × 该项目 Scale_Tier 对应的积分倍率` 发放给 buyer。积分倍率由平台后端配置表维护（每个 Scale_Tier 对应一个倍率值），运营可随时调整。MVP 不设积分兑换路径，作为未来平台 Token 转换的种子记账。
- **Session_Token**：用户登录会话凭证。用户用钱包签名 EIP-4361（SIWE）消息后，平台发放 session token，有效期持续到用户主动断开钱包或注销。
- **Project_Status_Feed**：消息中心呈现的项目状态动态时间线，所有消息均为公开广播（不针对个人）。涵盖：项目状态变化（node_sale → trading → graduating → graduated / launch_failed）、治理公告（提案创建、投票通过、Timelock 期满、提案执行）、毕业公告、项目方公告（由该项目的 issuer 地址通过链下 API 发布；本次应用层仅覆盖普通 EOA/EIP-7702 的 ECDSA 签名，合约 issuer 需后续 ERC-1271 适配）、平台公告（由 Platform_Multisig 通过链下 API 发布）。

---

## Requirements

### Requirement 1：钱包连接与签名登录

**User Story:** 作为平台用户，我希望连接 BSC 钱包并通过签名验证身份，以便平台展示与我地址相关的链上数据。

#### Acceptance Criteria

1. WHEN 用户访问平台前端，THE Platform SHALL 提供至少 MetaMask 与 WalletConnect 两种钱包连接方式。
2. WHEN 用户连接钱包成功，THE Platform SHALL 显示用户的 BSC 地址（缩略格式 `0x1234...abcd`）作为登录身份标识。
3. WHEN 用户首次进入需要个人化数据的页面（个人资产、积分、消息中心），THE Platform SHALL 弹出 EIP-4361（SIWE）签名请求，用户用钱包签名一段包含 `domain`、`address`、`nonce`、`issuedAt`、`expirationTime` 的标准消息。
4. WHEN 用户成功完成签名，THE Platform SHALL 在后端验证签名并发放 `session_token`，session 持续到用户主动断开钱包或显式注销。
5. IF 签名验证失败（地址不匹配、消息格式错误、nonce 已被使用），THEN THE Platform SHALL 拒绝发放 session_token 并返回指示具体失败原因的错误。
6. THE Platform SHALL 不收集、不要求、不验证用户的 KYC 信息；仅依据钱包地址进行身份识别。
7. WHEN 用户在已连接钱包后主动断开，THE Platform SHALL 立即销毁对应的 session_token 并清除前端会话状态。

### Requirement 2：项目创建

**User Story:** 作为 Issuer，我希望连接钱包、支付创建费、填写项目参数后部署一个新的 Token 项目实例，以便启动节点预售。

#### Acceptance Criteria

1. WHEN 用户填写项目创建页面，THE Platform SHALL 展示只读 `tierEconomicPolicy(scaleTier)` 与 `tierDistributionPolicy(scaleTier)`；未显式配置时分别为 3%/5%/20% 和 `floor/node/issuer/platform=6000/2000/1000/1000`。创建者不得编辑 fee/tax 的 floor 与 platform 初值，但 SHALL 可分别编辑 fee 与 tax 的 node/issuer 组合；每组必须合计 `3000 bps`，传 `0/0` 则使用当前 Tier 默认 node/issuer。fee 组合还必须通过毕业 LP 安全预检（归一化 creator+platform 至少 10%）；tax 组合只校验 3000 合计。附带锁仓 `alt_token_address/alt_token_per_node`、节点参数与风险预览继续保留。
2. WHEN 用户提交创建请求，THE Platform SHALL 校验：(a) 调用地址可支付 100 USDC，交易执行者可支付 Gas 费用；(b) Token 符号在全平台未被任何已创建且未废弃的项目占用。合约层 SHALL 不依据 `msg.sender` 的代码长度、`tx.origin` 或账户类型拒绝创建。
3. IF 创建请求任一校验失败，THEN THE Platform SHALL 拒绝提交并返回指示具体失败原因的错误，且不部署任何合约、不扣除任何 USDC。
4. WHEN 创建请求通过校验，THE Platform SHALL 发起一笔原子交易：(a) 从用户钱包转当前创建费到 Platform_Multisig 当前 `revenueRecipient`；(b) 调用 Token 模板的 `createProject()` 接口（该接口内部部署 Token 项目合约实例并将 issuer 地址永久固化为 `msg.sender`，参见 token-template Requirement 1）；(c) 触发 Token 项目合约进入 `node_sale` 状态。
5. IF 上述原子交易任一子步骤失败，THEN THE Platform SHALL 全额回滚交易（USDC 不扣除、合约不部署），并返回指示具体失败子步骤的错误。
6. THE Platform SHALL 在项目创建成功后向 `Project_Status_Feed` 推送一条 `ProjectCreated` 消息，事件负载包含项目合约地址、Token 名称、Token 符号、Scale_Tier、Issuer 地址。
7. THE Project_Creation_Fee 初始值为 100 USDC，由 Platform_Multisig 通过多签流程调整（发起 → 收集签名 → 阈值满足后生效）；调整后的新费用对后续所有项目创建立即生效，已创建的项目不受影响。
8. THE Platform SHALL 不限制单一地址的项目创建数量，同一地址可创建多个项目。
9. WHEN 用户签名 `createProject()` 交易，THE Platform SHALL 在 calldata 中包含用户接受的 `maxCreationFee`、签名时读取的 `expectedTierVersion` 和 `deadline`；IF 实际创建费高于上限、Tier version 已变化或交易已过期，THEN SHALL 回滚。`setScaleTier()`、`setTierEconomicPolicy()` 与 `setTierDistributionPolicy()` 每次成功均递增该 Tier version，因此管理员 policy 更新可使尚未提交的创建请求失效，但不会改变已创建 Project。
10. 前后端 SHALL 严格按最终 ABI 编码 `CreateProjectParams`：`tokenName, tokenSymbol, scaleTier, nodeCount, nodePrice, maxNodesPerAddress, altToken, altTokenPerNode, minSingleBuy, feeNodeBps, feeIssuerBps, taxNodeBps, taxIssuerBps, maxCreationFee, expectedTierVersion, deadline`。相对紧邻上一版，本次 tuple、selector 和完整 ABI schema 均不变；四个 split 字段恢复为创建者可选参数并使用 Criterion 1 的新校验。已接入上一版 ABI 的系统无需重新生成类型，但 SHALL 替换本次合约地址/config 并更新表单与后端校验语义；最终交付包 ABI 仍为权威副本。

### Requirement 3：项目目录与详情

**User Story:** 作为平台用户，我希望浏览所有已创建的项目、按状态筛选、查看项目详情，以便决定参与哪个项目。

#### Acceptance Criteria

1. WHEN 用户访问平台首页或项目目录页，THE Platform SHALL 在 2 秒内展示所有已创建项目列表，每条至少包含：Token 名称、Token 符号、ProjectState、市场价 P、流通市值、节点预售进度（仅 node_sale 状态）。
2. THE Platform SHALL 支持按 ProjectState 筛选项目目录：`node_sale`、`trading`、`graduating`、`graduated`、`launch_failed`。
3. THE Platform SHALL 支持按 Token 符号或名称的关键字搜索项目。
4. WHEN 用户点击项目进入详情页，THE Platform SHALL 展示本 spec Requirement 12 中定义的全部核心指标（Token 总数量、市场价、地板价、流通市值、FDV、地板市值），以及 Requirement 12 中的转账风险提示与质押加仓 unlock_cost 估算入口。
5. THE Platform SHALL 在项目详情页提供操作入口：`subscribeNode`（节点认购，仅 `node_sale` 状态可用）、买入、卖出、质押加仓、解除质押、`claim_unlocked`、`claim_fees`、`claim_taxes`、`lock_node`（参见 token-template）。WHEN 该项目启用附带锁仓（`alt_token_address != 零地址`）且用户发起 `subscribeNode`，THE Platform SHALL 在认购流程中先引导用户对其他 Token 合约执行 `approve`（额度 ≥ `认购份数 × alt_token_per_node`），再在同一认购交易内连同 USDC 一并存入应附带的其他 Token；并在确认页展示本次需支付的 USDC 金额与需附带存入的其他 Token 数量。
6. THE Platform SHALL 在项目详情页展示治理入口、投票 UI 与 Timelock 倒计时；创建提案表单开放 `paramId=4/5/6`（fee floor/issuer/platform）、`7/8/9`（tax floor/issuer/platform）、`10/11`（仅 Graduated 的 LP creator/platform）和 `12`（ratchet）。`1-3` 不得展示或提交。对 4-9，页面实时派生 node=`10000-floor-issuer-platform`，并提示目标 share 与派生 node 都受单次 20% 调整限制。
7. THE Platform SHALL 在项目详情页展示历史记录索引：节点购买记录、节点释放记录、买卖交易记录、质押/解锁记录、治理提案记录、毕业相关事件，每条记录附带交易哈希。

### Requirement 4：积分系统

**User Story:** 作为平台用户，我希望通过买入和推荐他人参与获得积分，以便未来享有平台提供的奖励。

#### Acceptance Criteria

1. WHEN 用户在任一 Token 项目中执行普通买入，THE Platform SHALL 在后端监听链上事件并按 `(USDC_in − fee) × 该项目 Scale_Tier 对应的积分倍率` 的规则发放积分到 buyer 地址。积分倍率由平台后端配置表维护（每个 Scale_Tier 对应一个倍率值），运营可随时调整，无需链上治理。
2. WHEN 用户在任一 Token 项目中执行质押加仓，THE Platform SHALL 按 `(user_pay − 加仓手续费) × 该项目 Scale_Tier 对应的积分倍率` 发放积分到 buyer 地址；`borrowed`（地板信用部分）和加仓手续费均不计入积分。
3. WHEN 用户首次连接钱包并访问平台前端时附带 `?ref=<referrerAddress>` 参数，THE Platform SHALL 在后端永久记录 `referrer[user] = referrerAddress` 绑定关系；该绑定一旦建立**永久不可修改**。
4. IF 用户首次连接钱包时无 `?ref` 参数或 referrerAddress 为该用户自己的地址，THEN THE Platform SHALL 不记录任何推荐关系；该用户的所有积分仅归属其本人，无返佣给任何第三方。
5. WHEN 用户获得积分且 `referrer[user]` 存在，THE Platform SHALL 同时发放 `floor(用户获得积分 × 10%)` 给 referrer 地址作为返佣积分。
6. THE Platform SHALL 仅支持单层返佣：referrer 自己也有 referrer 时，**不向上层 referrer 发放二次返佣**。
7. THE Platform SHALL 以链下记账方式维护所有地址的积分余额，不发行任何 ERC-20 形式的积分代币；积分目前不提供任何兑换、交易、转账路径，仅作为前端可视化展示。
8. WHEN 用户登录后访问个人积分页面，THE Platform SHALL 展示：当前积分总余额、最近 30 天积分增长明细（按交易/返佣分类）、推荐关系（referrer 地址、被推荐用户数量、累计返佣积分）。

### Requirement 5：消息中心

**User Story:** 作为平台用户，我希望在一个统一的消息中心查看所有项目的状态变化和公告，以便不错过重要信息。

#### Acceptance Criteria

1. WHEN 用户登录后访问消息中心，THE Platform SHALL 按时间倒序展示所有公开消息，包括：项目状态变化（node_sale 开始 / 节点预售 finalize / launch_failed / trading 开始 / graduating 开始 / graduated 完成）、治理公告（提案创建、投票期开始、投票结果、Timelock 倒计时开始、提案执行）、毕业公告、项目方公告、平台公告。
2. WHEN 任一 Token 项目合约触发上述链上事件，THE Platform SHALL 在 60 秒内将对应消息推送至 `Project_Status_Feed`，消息至少包含：消息类型、关联项目地址、关联 Token 符号、触发时间戳、相关链上交易哈希。
3. THE Platform SHALL 不针对单个用户发送任何个人化消息（无收件箱概念）；消息中心是公开的"动态时间线"，所有用户看到的内容相同。
4. WHEN Issuer 通过平台后端 API 发布项目方公告，THE Platform SHALL 校验调用方签名代表该项目的 issuer 地址后将公告推送至 `Project_Status_Feed`，公告内容包含：标题、正文、关联项目地址。本次应用层范围仅覆盖普通 EOA/EIP-7702 的 ECDSA 签名；合约 issuer 的公告签名需后续 ERC-1271 适配。
5. WHEN Platform_Multisig 的成员通过多签流程批准发布平台公告，THE Platform SHALL 通过链上事件或后端授权流程接收该公告并推送至 `Project_Status_Feed`，公告内容包含：标题、正文。
6. THE Platform SHALL 支持用户按项目筛选消息（仅展示某项目相关消息）和按消息类型筛选（仅展示治理 / 仅展示状态变化 等）。
7. THE Platform SHALL 不维护单用户的"已读/未读"状态，因消息为公开广播。

### Requirement 6：个人资产与交易历史

**User Story:** 作为平台用户，我希望在一个集中页面查看我在所有项目中的持仓、节点、可领分润和交易历史，以便统一管理资产。

#### Acceptance Criteria

1. WHEN 用户登录后访问个人资产页面，THE Platform SHALL 在 2 秒内展示用户在**所有 Token 项目**中的聚合资产：每个项目分别展示 `balance[user]`、`cost_basis[user]`、`S_user_total 中的该用户份额`、节点身份（如有）的 `unreleasedAmount`、`pledged_amount`（如有）、`claimable_fees`、`claimable_taxes`。
2. WHEN 用户在某项目中持有节点身份，THE Platform SHALL 在该项目卡片下展示：`totalLocked`、`unreleasedAmount`、释放进度条（cliff 倒计时或线性释放百分比）、`isFullNode` 状态、当前 `Voting_Power`。IF 该节点带有附带锁仓（`alt_token_locked > 0`），THEN THE Platform SHALL 额外展示：附带托管的其他 Token 符号/地址、`alt_token_locked`（附带托管总量）、已返还量 `alt_claimed`、待释放量（`alt_token_locked − alt_claimed`），并说明其随节点 vesting 进度同比例返还。
3. WHEN 用户在某项目中持有质押仓位，THE Platform SHALL 展示该用户的聚合质押数量 `S_pledged[user]`、当前 `unlock_cost` 实时估算（保留 2 位小数）；逐笔质押历史（每笔数量、`F_at_pledge` 等明细，仅作历史记录展示）SHALL 从链上 `PledgeCreated` / `Unpledged` 事件索引读取，不依赖合约 per-pledge 存储或 `pledge_id`。解除质押 UI SHALL 允许用户输入解除数量 `C`（`0 < C ≤ S_pledged[user]`）以支持部分赎回。
4. THE Platform SHALL 提供"一键 claim"入口聚合按钮，点击后展示用户在所有项目中可领的 `claim_unlocked` / `claim_fees` / `claim_taxes`，用户可勾选多项后由前端按顺序连续发起多笔链上交易（每笔交易需用户钱包逐次确认签名，无 gasless 代付）。
5. WHEN 用户访问个人交易历史页面，THE Platform SHALL 按时间倒序展示用户的所有交易记录，每条至少包含：交易类型（买入/卖出/质押加仓/解锁/lock_node/claim_*）、关联项目、关键金额（USDC、Token）、交易哈希、区块时间戳。
6. THE Platform SHALL 支持按项目和交易类型筛选个人交易历史。
7. IF 用户未签名登录，THEN THE Platform SHALL 仅展示通过链上数据可推导的资产信息（balance、节点身份、claimable_*），不展示需 session 鉴权的链下扩展数据（积分、推荐关系）。

### Requirement 7：平台多签合约（Platform_Multisig）

**User Story:** 作为平台运营方，我需要一个多签合约统一管理所有平台收入，以便资金安全且可审计。

#### Acceptance Criteria

1. THE Platform SHALL 在系统初始化时部署一个 `Platform_Multisig` 合约，基于自研简化版多签实现，至少 3 个签名成员，签名阈值 ≥ 2/3。
2. THE Platform_Multisig SHALL 是所有 Token 项目合约中"平台部分"分润的唯一记账与领取地址；项目创建费（100 USDC）的接收地址 SHALL 是 Multisig 当前 `revenueRecipient`。
3. WHEN 平台产生稳定币收入，THE Platform/Project SHALL 通过事件集合记录来源、金额和关联项目：创建费使用 `PlatformIncomeRecorded`；交易手续费、盈利税和毕业 LP 收入使用 Project 发出的结算/领取事件及 Multisig 的 `PlatformRevenueForwarded`，事件发出合约地址即关联项目。Platform_Multisig 无法感知裸 ERC-20 转账，后端 SHALL 按上述事件集合索引，不得宣称由多签自动识别来源。
4. THE Platform_Multisig 的成员变更、阈值调整、资金转出 SHALL 严格通过多签流程执行；成员数量始终至少为 3 且阈值始终不低于 2/3，并 SHALL 提供在仅剩当前合法 quorum 时可执行的原子 `replaceSigner(old,new)` 恢复路径。
5. THE Platform SHALL 不允许任何单一地址（包括平台开发方）直接支配 Platform_Multisig 中的资金。
6. THE Platform SHALL 在合约部署时固化成员初始名单，初始名单的修改也必须通过多签流程进行。
7. THE Platform_Multisig SHALL 允许签名人通过标准多签提案 self-call `batchClaimPlatformRevenue(claims)`，在一次批准执行中从最多 32 个 Project 聚合领取平台手续费和/或盈利税；Project 仍以 Platform_Multisig 作为 `msg.sender` 和记账收款方，每个成功 action SHALL 仅把该 action 新收到的 Project `stableToken()` 在同一交易内转给当前 `revenueRecipient`。任一领取或转发 action 失败不得回滚同批其他成功 action，并须发出逐项结果、转发和批次汇总事件；不得自动扫走 Multisig 既有 Token 余额。
8. THE Platform_Multisig 的 `revenueRecipient` SHALL 仅能通过达到当前阈值的 self-call 修改；零地址、Multisig 自身和重复设置 SHALL 被拒绝，并须发出 `RevenueRecipientUpdated(previousRecipient,newRecipient)`。

### Requirement 8：平台级可调参数

**User Story:** 作为平台运营方，我需要灵活调整影响新项目创建的全局参数，以便平台能随市场变化运营。

#### Acceptance Criteria

1. THE Platform SHALL 维护以下平台级可调参数，分为两类管理方式：
   - **多签管理（涉及资金流向）**：`项目创建费`（初始 100 USDC），由 Platform_Multisig 通过多签流程调整。
   - **platformAdmin 链上管理（不直接转移资金）**：`Scale_Tier` 的曲线、节点数量/价格范围和时间参数由 `setScaleTier()` 配置；该 Tier 的买入费率、卖出费率、盈利税率由 `setTierEconomicPolicy()` 配置；fee/tax 共用的 floor/platform 初值和 node/issuer 默认值由 `setTierDistributionPolicy()` 配置，且须满足 floor+platform=`7000`、node+issuer=`3000`。fallback 分别为 3%/5%/20% 与 `6000/2000/1000/1000`，仅影响之后创建的 Project。单地址节点认购上限仍由 issuer 提交 `maxNodesPerAddress`。
2. WHEN 项目创建时，THE Platform SHALL 从链上 Tier 读取当前曲线、时间、economic policy 和 distribution policy；fee/tax 的 floor/platform 使用 policy 值，node/issuer 则分别使用创建者所选合计 3000 的组合，或在该组为 `0/0` 时使用 policy 默认值。校验 `1≤maxNodesPerAddress≤nodeCount` 与 `nodeCount×nodePrice=30,000×stableUnit`。后续 Tier/policy 修改不得追溯影响存量 Project；存量 Project 仅可通过自身治理修改 split。
3. WHEN Platform_Multisig 调整项目创建费，THE Platform SHALL 发出 `CreationFeeUpdated(oldFee,newFee)`；实际生效时间由事件区块时间确定。
4. WHEN platformAdmin 变更档位时 SHALL 发出 `ScaleTierUpdated`；变更 economic policy 时 SHALL 发出 `TierEconomicPolicyUpdated`；变更 distribution policy 时 SHALL 发出 `TierDistributionPolicyUpdated`；三者都 SHALL 发出/对应新的 `ScaleTierVersionUpdated`，后端以事件作为审计日志并刷新创建缓存。
5. 为保持 ABI 向后兼容，Platform MAY 保留命名为 `FIXED_FLOOR_BPS()` / `FIXED_PLATFORM_BPS()` 的 legacy constant getter；它们在本版只表示未配置 Tier 的 fallback 默认 `6000/1000`，不表示当前 Tier policy 固定。前后端 SHALL 以 `tierDistributionPolicy(scaleTier)` 为实际配置来源。

### Requirement 9：发行人地址（Issuer）

**User Story:** 作为 Issuer，我希望直接用创建项目时固化的地址领取项目分润、发布公告，无需依赖平台额外部署的项目方多签合约。

#### Acceptance Criteria

1. THE Platform SHALL 不部署任何"项目方多签合约"或"项目国库合约"。每个项目的 issuer 就是调用 `createProject()` 时的 `msg.sender`，永久绑定，不可修改（参见 token-template Requirement 1.7）。
2. WHEN Issuer 通过平台后端 API 发布项目方公告，THE Platform SHALL 校验签名代表该项目的 issuer 地址后将公告推送至 `Project_Status_Feed`，公告内容包含：标题、正文、关联项目地址。普通 EOA 与 EIP-7702 可沿用 ECDSA；合约签名（例如 ERC-1271）属于应用层后续适配，不属于本次合约发布范围。
3. IF Issuer 的控制权丢失或被盗，THE Platform SHALL 不提供任何 issuer 地址变更或资金恢复机制。合约层不区分普通 EOA、EIP-7702、Safe、账户抽象钱包或代理合约；应用层是否提供对应连接、登录和多签执行体验属于独立集成范围，不改变链上 issuer 永久绑定语义。

### Requirement 10：去中心化与不可干预原则

**User Story:** 作为协议设计者，我希望平台对已部署的 Token 项目无任何特殊权限，确保协议自治。

#### Acceptance Criteria

1. THE Platform SHALL 不持有任何 Token 项目合约的管理员、Owner、Guardian 或紧急暂停权限。
2. THE Platform SHALL 不持有任何 Token 项目合约中"修改 F、修改曲线参数、暂停交易、销毁用户 Token、修改成本价"等任何会改变协议状态的特权。
3. THE Platform_Multisig 仅作为 Project 分润记账/领取方与最终收款地址管理方，对 Token 项目无特权；项目创建费由 Platform 直接发送给当前 `revenueRecipient`，Multisig 可与其他地址一样调用公开的 `claim_fees()` / `claim_taxes()` 领取其已记账收入并自动转发本次新增稳定币。
4. THE Platform SHALL 不提供任何"项目下架"接口或功能；项目状态仅由 Token 项目合约自身按 token-template 的 Requirement 16（毕业触发）和 Requirement 3（节点预售失败）自动转换。
5. IF 平台前端检测到某项目存在恶意行为或法律风险（仿盘、欺诈、合规问题），THE Platform SHALL 仅可通过前端的"灰名单/黑名单"标签影响其在项目目录中的展示顺序或附加风险提示，**不得**通过任何方式修改链上合约状态或资金流向。
6. THE Platform SHALL 公开其前端"灰名单/黑名单"判定规则与 Platform_Multisig 的成员名单，确保社区可监督。

### Requirement 11：合约调用代理与 Gas 体验

**User Story:** 作为平台用户，我希望前端能直接通过钱包发起合约调用，操作流畅。

#### Acceptance Criteria

1. WHEN 用户在前端发起任一合约写操作（subscribeNode、其他 Token approve、买入、卖出、质押加仓、解锁、lockNode、claim_*、createProposal、vote、tallyVotes、executeProposal、createProject、毕业相关调用），THE Platform SHALL 调用用户连接的钱包发起链上交易，由用户钱包支付 Gas。
2. THE Platform SHALL 不提供任何 gasless / meta-transaction / 代付 gas 机制；MVP 阶段所有合约调用 gas 由用户自行承担。
3. THE Platform SHALL 在每次发起合约调用前，于前端展示交易摘要（操作类型、关键参数、预估 gas 费用），用户必须显式确认后再调用钱包签名。
4. WHEN 链上交易被提交，THE Platform SHALL 跟踪该交易的链上状态（pending / confirmed / failed），并在前端实时显示进度。
5. IF 链上交易失败（被合约 revert），THEN THE Platform SHALL 解析失败原因（合约 revert reason 或自定义错误码）并以易懂语言向用户展示。

### Requirement 12：前端透明度与风险提示

**User Story:** 作为平台用户，我希望在项目详情页看到真实的核心市值/价格指标，并在转账、质押加仓等高风险操作前收到明确提示，以便做出知情决策。

#### Acceptance Criteria

1. WHEN 用户访问任一 Project 详情页，THE Platform SHALL 展示 `S_user_total+S_node+S_pledged=S_total`、P、F、流通市值、FDV、`Floor_Pool`、`totalPledgeDebt`、`Floor_Pool+totalPledgeDebt` 对 `F×S_total` 的覆盖，以及 `R_cash+totalPledgeDebt` 对完整有效曲线面积的覆盖；不得继续把 `F×S_redeemable` 当成 Curve V2 核心承诺。页面还 SHALL 读取 `floorAllocationBps`（canonical V2 为 3482）、`ratchetThresholdBps`（默认 200）与 Project 实际 fee/tax 四向 getter，并明确 3482 是曲线侧资金比例，不等于也不覆盖当前 fee/tax floor share。
2. WHEN 用户发起 Token 转账且尚未点击最终确认，THE Platform SHALL 以模态弹窗强制展示提示文案："接收地址收到 Token 后，该部分 Token 的成本价将按 0 计算，未来卖出时将按全部收入收取盈利税"，并要求用户勾选确认复选框后方可启用确认按钮。
3. IF 用户未勾选 Criterion 2 中的确认复选框，THEN THE Platform SHALL 保持确认按钮禁用状态并拒绝提交转账请求。
4. WHEN 用户发起质押加仓且进入确认步骤，THE Platform SHALL 展示本次新增 `borrowed`、本次新增 `user_pay`，并提示："旧 Token 将被锁定；解除时按用户聚合借款本金和解除数量比例偿还，体现借多少还多少。该成本与质押时或解除时的 F、其他用户活动无关。"。
5. WHEN 用户发起解除质押，THE Platform SHALL 通过 `pledgePosition(user)` 读取 amount/debt/costBasis，并按 `unlock_cost=ceil(debt×C/amount)` 展示本次应还本金。Curve V2 还款把债权一比一转换回现金，不应再展示“等待 Market_Pool buffer 后解锁”的旧提示。IF 估算无法获取，THEN 禁用确认按钮且不提交。
6. WHEN 后端索引到 `FloorPoolReconciled(excess)`，THE Platform SHALL 将其记录为 sell 内部的偿付证明后记账重分类，而不是失败交易或可接受的 dust 偏差；监控 SHALL 复核该笔提交态 `Floor_Pool<=R_cash`。前后端不得按点数、交易次数或固定数值实现 reconciliation tolerance。
