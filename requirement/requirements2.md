# Requirements Document

## Introduction

本需求定义**基于 BSC 的 Token 发射平台（Launchpad Platform）**，作为调用样板 Token 模板（参见 `bsc-ana-token-template`）生成单个 Token 项目实例的运营层。

平台 MVP 包含三大模块：

1. **项目管理（Project Management）**：项目创建（含模板部署）、项目目录与详情、状态监控、治理入口、历史索引
2. **用户管理（User Management）**：钱包连接、签名登录、个人资产/历史展示、积分系统、消息中心
3. **平台自身功能（Platform Operations）**：平台多签合约管理收入

平台坚持去中心化原则：**任何人连钱包 + 支付创建费即可发起项目**，不设 Issuer 注册、KYC/KYB、白名单等准入机制。Token 项目部署后协议完全自主运行（参见 token-template 的相关 Requirement），平台无权暂停、冻结或下架。

**MVP 不包含**：平台 Token、平台 Token 经济捕获、数据看板、理财产品、推荐返佣（用积分替代）、KYC/KYB、Issuer 准入审批。

## Glossary

- **Platform_Multisig**：平台多签合约（基于自研简化版多签），统一管理平台所有收入。Token 项目的"平台部分"分润、项目创建费、毕业 LP 手续费的"平台部分"均最终归集至此。
- **Project_Creation_Fee**：项目创建费，初始值 100 USDC，由 Platform_Multisig 通过多签流程可调。任何地址连接钱包后调用 `createProject()` 必须支付当前生效的创建费，进入 Platform_Multisig，**无论后续节点预售是否成功，创建费均不退**。
- **Referral_Link**：推荐链接，URL 形式（前端附带 `?ref=<referrerAddress>` 参数）。新用户首次连接钱包时，如有 referrer 参数则永久绑定为该用户的推荐人。
- **Referrer**：推荐人。被推荐用户每获得 1 积分，推荐人额外获得 0.1 积分（10% 单层返佣，无多级返佣）。
- **Points**：积分，链下记账，无链上代币形态。普通买入按 `(USDC_in − fee) × 该项目 Scale_Tier 对应的积分倍率` 发放给 buyer；质押加仓按 `(user_pay − 加仓手续费) × 该项目 Scale_Tier 对应的积分倍率` 发放给 buyer。积分倍率由平台后端配置表维护（每个 Scale_Tier 对应一个倍率值），运营可随时调整。MVP 不设积分兑换路径，作为未来平台 Token 转换的种子记账。
- **Session_Token**：用户登录会话凭证。用户用钱包签名 EIP-4361（SIWE）消息后，平台发放 session token，有效期持续到用户主动断开钱包或注销。
- **Project_Status_Feed**：消息中心呈现的项目状态动态时间线，所有消息均为公开广播（不针对个人）。涵盖：项目状态变化（node_sale → trading → graduating → graduated / launch_failed）、治理公告（提案创建、投票通过、Timelock 期满、提案执行）、毕业公告、项目方公告（由该项目的 issuer EOA 通过链下 API 发布）、平台公告（由 Platform_Multisig 通过链下 API 发布）。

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

1. WHEN 用户在项目创建页面填写所有必需参数（参见 token-template 的 Requirement 1），THE Platform SHALL 在提交前显示参数预览页面，包括 Scale_Tier 测算结果（参见 token-template 的 Requirement 14）。其中创建表单 SHALL 显式提供「附带锁仓」可选项：`alt_token_address`（其他 Token 合约地址，留空 = 不启用）与 `alt_token_per_node`（每节点附带托管的其他 Token 数量）；参数预览 SHALL 展示是否启用附带锁仓、其他 Token 地址/符号、每节点附带数量，并提示该其他 Token 不参与节点定价、随节点释放节奏返还。
2. WHEN 用户提交创建请求，THE Platform SHALL 校验：(a) 用户钱包余额 ≥ 100 USDC + Gas 费用；(b) Token 符号在全平台未被任何已创建且未废弃的项目占用；(c) `msg.sender` 必须为 EOA（普通钱包地址，code.length == 0）。
3. IF 创建请求任一校验失败，THEN THE Platform SHALL 拒绝提交并返回指示具体失败原因的错误，且不部署任何合约、不扣除任何 USDC。
4. WHEN 创建请求通过校验，THE Platform SHALL 发起一笔原子交易：(a) 从用户钱包转 100 USDC 到 Platform_Multisig；(b) 调用 Token 模板的 `createProject()` 接口（该接口内部部署 Token 项目合约实例并将 issuer 地址永久固化为 `msg.sender`，参见 token-template Requirement 1）；(c) 触发 Token 项目合约进入 `node_sale` 状态。
5. IF 上述原子交易任一子步骤失败，THEN THE Platform SHALL 全额回滚交易（USDC 不扣除、合约不部署），并返回指示具体失败子步骤的错误。
6. THE Platform SHALL 在项目创建成功后向 `Project_Status_Feed` 推送一条 `ProjectCreated` 消息，事件负载包含项目合约地址、Token 名称、Token 符号、Scale_Tier、Issuer 地址。
7. THE Project_Creation_Fee 初始值为 100 USDC，由 Platform_Multisig 通过多签流程调整（发起 → 收集签名 → 阈值满足后生效）；调整后的新费用对后续所有项目创建立即生效，已创建的项目不受影响。
8. THE Platform SHALL 不限制单一地址的项目创建数量，同一地址可创建多个项目。
9. WHEN 用户签名 `createProject()` 交易，THE Platform SHALL 在 calldata 中包含用户接受的 `maxCreationFee`、签名时读取的 `expectedTierVersion` 和交易 `deadline`；IF 实际创建费高于上限、档位版本已变化或交易已过期，THEN THE Platform SHALL 回滚整笔创建交易。每次 `setScaleTier()` 成功执行均 SHALL 递增该档位版本，包括相同参数重写或停用档位。

### Requirement 3：项目目录与详情

**User Story:** 作为平台用户，我希望浏览所有已创建的项目、按状态筛选、查看项目详情，以便决定参与哪个项目。

#### Acceptance Criteria

1. WHEN 用户访问平台首页或项目目录页，THE Platform SHALL 在 2 秒内展示所有已创建项目列表，每条至少包含：Token 名称、Token 符号、ProjectState、市场价 P、流通市值、节点预售进度（仅 node_sale 状态）。
2. THE Platform SHALL 支持按 ProjectState 筛选项目目录：`node_sale`、`trading`、`graduating`、`graduated`、`launch_failed`。
3. THE Platform SHALL 支持按 Token 符号或名称的关键字搜索项目。
4. WHEN 用户点击项目进入详情页，THE Platform SHALL 展示本 spec Requirement 12 中定义的全部核心指标（Token 总数量、市场价、地板价、流通市值、FDV、地板市值），以及 Requirement 12 中的转账风险提示与质押加仓 unlock_cost 估算入口。
5. THE Platform SHALL 在项目详情页提供操作入口：`subscribeNode`（节点认购，仅 `node_sale` 状态可用）、买入、卖出、质押加仓、解除质押、`claim_unlocked`、`claim_fees`、`claim_taxes`、`lock_node`（参见 token-template）。WHEN 该项目启用附带锁仓（`alt_token_address != 零地址`）且用户发起 `subscribeNode`，THE Platform SHALL 在认购流程中先引导用户对其他 Token 合约执行 `approve`（额度 ≥ `认购份数 × alt_token_per_node`），再在同一认购交易内连同 USDC 一并存入应附带的其他 Token；并在确认页展示本次需支付的 USDC 金额与需附带存入的其他 Token 数量。
6. THE Platform SHALL 在项目详情页展示治理入口：当前活跃提案列表、投票 UI（按 token-template Requirement 12）、Timelock 倒计时。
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
4. WHEN Issuer 通过平台后端 API 发布项目方公告，THE Platform SHALL 校验调用方签名是该项目的 issuer 地址（EOA 签名验证）后将公告推送至 `Project_Status_Feed`，公告内容包含：标题、正文、关联项目地址。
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
2. THE Platform_Multisig SHALL 是所有 Token 项目合约中"平台部分"分润的唯一接收地址，以及项目创建费（100 USDC）的唯一接收地址。
3. WHEN 平台产生稳定币收入，THE Platform/Project SHALL 通过事件集合记录来源、金额和关联项目：创建费使用 `PlatformIncomeRecorded`；交易手续费、盈利税和毕业 LP 收入使用 Project 发出的结算/领取事件，事件发出合约地址即关联项目。Platform_Multisig 无法感知裸 ERC-20 转账，后端 SHALL 按上述事件集合索引，不得宣称由多签自动识别来源。
4. THE Platform_Multisig 的成员变更、阈值调整、资金转出 SHALL 严格通过多签流程执行；成员数量始终至少为 3 且阈值始终不低于 2/3，并 SHALL 提供在仅剩当前合法 quorum 时可执行的原子 `replaceSigner(old,new)` 恢复路径。
5. THE Platform SHALL 不允许任何单一地址（包括平台开发方）直接支配 Platform_Multisig 中的资金。
6. THE Platform SHALL 在合约部署时固化成员初始名单，初始名单的修改也必须通过多签流程进行。
7. THE Platform_Multisig SHALL 允许签名人通过标准多签提案 self-call `batchClaimPlatformRevenue(claims)`，在一次批准执行中从最多 32 个 Project 聚合领取平台手续费和/或盈利税；Project 仍以 Platform_Multisig 作为 `msg.sender` 和最终收款方，任一领取 action 失败不得回滚同批其他成功 action，并须发出逐项结果与批次汇总事件。

### Requirement 8：平台级可调参数

**User Story:** 作为平台运营方，我需要灵活调整影响新项目创建的全局参数，以便平台能随市场变化运营。

#### Acceptance Criteria

1. THE Platform SHALL 维护以下平台级可调参数，分为两类管理方式：
   - **多签管理（涉及资金流向）**：`项目创建费`（初始 100 USDC），由 Platform_Multisig 通过多签流程调整。
   - **platformAdmin 链上管理（不直接转移资金）**：`Scale_Tier` 的曲线、节点数量/价格范围和时间参数，由 `platformAdmin` 调用 `setScaleTier()` 配置。平台可新增档位；用户只能选择已启用档位。单地址节点认购上限不属于 Tier 参数，由 issuer 在创建请求中提交 `maxNodesPerAddress`。
2. WHEN 项目创建时，THE Platform SHALL 从链上 Scale_Tier 读取当前曲线与时间参数并复制到新 Project 固化；同时校验 issuer 提交的 `1 ≤ maxNodesPerAddress ≤ nodeCount`，并把该绝对节点数上限永久固化。后续档位修改不得追溯影响已创建项目。
3. WHEN Platform_Multisig 调整项目创建费，THE Platform SHALL 发出 `CreationFeeUpdated(oldFee,newFee)`；实际生效时间由事件区块时间确定。
4. WHEN platformAdmin 变更档位时，THE Platform SHALL 发出完整的 `ScaleTierUpdated` 事件，后端以链上事件作为审计变更日志。

### Requirement 9：发行人地址（Issuer）

**User Story:** 作为 Issuer，我希望直接用我的 EOA 地址领取项目分润、发布公告，无需依赖任何额外的多签合约。

#### Acceptance Criteria

1. THE Platform SHALL 不部署任何"项目方多签合约"或"项目国库合约"。每个项目的 issuer 就是创建项目时连接钱包的 EOA 地址，永久绑定，不可修改（参见 token-template Requirement 1.6）。
2. WHEN Issuer 通过平台后端 API 发布项目方公告，THE Platform SHALL 校验调用方签名是该项目的 issuer 地址（EOA 签名验证）后将公告推送至 `Project_Status_Feed`，公告内容包含：标题、正文、关联项目地址。
3. IF Issuer 私钥丢失或被盗，THE Platform SHALL 不提供任何地址变更或资金恢复机制。Issuer 必须以满足 `msg.sender == tx.origin` 且 `code.length == 0` 的 EOA 创建项目；Safe、账户抽象钱包或代理合约不能作为 issuer。可使用硬件钱包或不改变链上 EOA 调用模型的密钥管理方案。

### Requirement 10：去中心化与不可干预原则

**User Story:** 作为协议设计者，我希望平台对已部署的 Token 项目无任何特殊权限，确保协议自治。

#### Acceptance Criteria

1. THE Platform SHALL 不持有任何 Token 项目合约的管理员、Owner、Guardian 或紧急暂停权限。
2. THE Platform SHALL 不持有任何 Token 项目合约中"修改 F、修改曲线参数、暂停交易、销毁用户 Token、修改成本价"等任何会改变协议状态的特权。
3. THE Platform_Multisig 仅作为分润接收方与项目创建费收款方，对 Token 项目无特权；它可与其他地址一样调用公开的 `claim_fees()` / `claim_taxes()` 领取其已记账收入。
4. THE Platform SHALL 不提供任何"项目下架"接口或功能；项目状态仅由 Token 项目合约自身按 token-template 的 Requirement 16（毕业触发）和 Requirement 3（节点预售失败）自动转换。
5. IF 平台前端检测到某项目存在恶意行为或法律风险（仿盘、欺诈、合规问题），THE Platform SHALL 仅可通过前端的"灰名单/黑名单"标签影响其在项目目录中的展示顺序或附加风险提示，**不得**通过任何方式修改链上合约状态或资金流向。
6. THE Platform SHALL 公开其前端"灰名单/黑名单"判定规则与 Platform_Multisig 的成员名单，确保社区可监督。

### Requirement 11：合约调用代理与 Gas 体验

**User Story:** 作为平台用户，我希望前端能直接通过钱包发起合约调用，操作流畅。

#### Acceptance Criteria

1. WHEN 用户在前端发起任一合约写操作（subscribeNode、其他 Token approve、买入、卖出、质押加仓、解锁、lock_node、claim_*、propose、vote、execute、createProject、graduate），THE Platform SHALL 调用用户连接的钱包发起链上交易，由用户钱包支付 BSC Gas 费用。
2. THE Platform SHALL 不提供任何 gasless / meta-transaction / 代付 gas 机制；MVP 阶段所有合约调用 gas 由用户自行承担。
3. THE Platform SHALL 在每次发起合约调用前，于前端展示交易摘要（操作类型、关键参数、预估 gas 费用），用户必须显式确认后再调用钱包签名。
4. WHEN 链上交易被提交，THE Platform SHALL 跟踪该交易的链上状态（pending / confirmed / failed），并在前端实时显示进度。
5. IF 链上交易失败（被合约 revert），THEN THE Platform SHALL 解析失败原因（合约 revert reason 或自定义错误码）并以易懂语言向用户展示。

### Requirement 12：前端透明度与风险提示

**User Story:** 作为平台用户，我希望在项目详情页看到真实的核心市值/价格指标，并在转账、质押加仓等高风险操作前收到明确提示，以便做出知情决策。

#### Acceptance Criteria

1. WHEN 用户访问任一 Project 详情页，THE Platform SHALL 在 2 秒内同时展示以下核心指标：`Token 总数量`（按构成展示 `S_user_total + S_node + S_pledged = S_total`）、`市场价 P`、`地板价 F`、`流通市值`（`P × S_user_total`）、`FDV`（`P × S_total`）、`最低地板承诺`（`F × S_total`，地板承兑全部已铸 Token）和实际地板承兑能力（`Floor_Pool + Pledge_Debt_Total`，含质押应收）；自动棘轮前可包含尚未达到棘轮阈值（默认 2%，可治理）的 buffer，因此二者不强制相等。
2. WHEN 用户发起 Token 转账且尚未点击最终确认，THE Platform SHALL 以模态弹窗强制展示提示文案："接收地址收到 Token 后，该部分 Token 的成本价将按 0 计算，未来卖出时将按全部收入收取盈利税"，并要求用户勾选确认复选框后方可启用确认按钮。
3. IF 用户未勾选 Criterion 2 中的确认复选框，THEN THE Platform SHALL 保持确认按钮禁用状态并拒绝提交转账请求。
4. WHEN 用户发起质押加仓且进入确认步骤，THE Platform SHALL 展示本次新增 `borrowed`、本次新增 `user_pay`，并提示："旧 Token 将被锁定；解除时按用户聚合借款本金和解除数量比例偿还，体现借多少还多少。该成本与质押时或解除时的 F、其他用户活动无关。"。
5. WHEN 用户发起解除质押，THE Platform SHALL 实时读取 `pledge_debt[user]` 与 `S_pledged[user]`，按 `unlock_cost = ceil(pledge_debt[user] × C / S_pledged[user])` 展示本次应还本金（保留 2 位小数）。IF 估算无法在 2 秒内获取，THEN THE Platform SHALL 禁用确认按钮并展示错误提示，且不提交解除质押请求。
