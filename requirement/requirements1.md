# Requirements Document

> Caller-neutral revision: **2026-08-30 VERIFIED LIVE**. Ethereum Sepolia protocol `seedx_sepolia_20260830_ba689b51`，deployment start block `11596234`，source bundle `0xba689b51bb3ba62733b01c8a1c84012f810da325d42b822709e5b681b35754b7`，curve commitments `paramsHash=0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a` / `pointsHash=0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62`。权威 manifest 的 caller-compatibility 记录已验证三类 actor、六个入口共 18 笔业务交易；当前交接口径见 `docs/SeedX_Caller_Neutral_Contract_Release_20260830.md`。

> Robinhood 主网生产决议：**2026-08-31 CONFIRMED**。本次生产部署目标为 Robinhood Chain Mainnet（Chain ID `4663`），项目 Token 使用 ERC-20 语义，计价资产为官方 6-decimal USDG，毕业场所为 Uniswap v4，只启用 `robinhood-uniswap-v4-production` 单一综合 Tier。本文后续出现的 BSC、BEP-20、Pancake Infinity、USDC 和 `standard/growth/large` 属于历史/通用表述；如与本决议冲突，以本决议和 `docs/SeedX_Robinhood_Mainnet_Predeployment_Confirmation_20260831.md` 为准。

## Introduction

本需求定义一套**基于 BSC（BNB Smart Chain）的样板 Token 模板（Template）**，借鉴 ANA/Nirvana 协议的 AVM（Assured Value Machine）设计，作为发射平台调用以生成单个 Token 项目实例的合约模板。模板吸收两个核心亮点：

1. **联合价格曲线（Bonding Curve）**：协议作为唯一交易对手，用户买入时按曲线 mint 代币，卖出时按曲线 burn 代币并支付 USDC；价格由供应量沿三段曲线（floor / shoulder / main curve）定位。
2. **地板价作为借贷抵押**：协议承诺每枚已发行代币都有一个只升不降的地板价 F；用户可以用已持有代币的"地板承兑权"作为担保，原子化地在协议内加仓（Atomic Pledge-Buy），降低拉盘的现金成本。

MVP 的最小闭环包含：项目创建 → 节点预售建立初始地板 → AVM 曲线开盘 → 用户买入 / 卖出 → 手续费与盈利税分配（含分润 pull-over-push 领取）→ 用户质押加仓与解除质押 → 地板自动棘轮（默认 2% 阈值，治理 `paramId=12` 可调）→ 节点身份与主动锁定 → 节点投票治理（24 小时 Timelock）→ 毕业触发与 AMM 迁移 → 毕业后 LP 手续费分配（Token 部分 burn、USDC 部分按节点/创作者/平台三向分配）。

**范围说明**：本需求只覆盖单个 Token 项目实例（由发射平台调用模板生成）的内部机制。

## Glossary

- **Platform**：Launchpad 平台合约与前端，负责项目创建、节点募集、参数校验和全局治理约束。
- **Issuer**：项目方，调用 Platform 的 `createProject()` 创建 Token 项目的调用地址。Issuer 在创建时永久固化为 `msg.sender`，可以是普通 EOA、EIP-7702 委托账户或合约账户，创建后不可修改。
- **Project**：单个 Token 项目实例，包含一条独立的 AVM 曲线、独立的储备、独立的节点名册。
- **Token**：某个 Project 发行的项目代币，遵循 BEP-20 标准。
- **USDC**：项目的唯一计价资产。所有节点募集、买入、卖出、手续费均以 USDC 结算。实际部署时 Platform 可治理选择具体稳定币（USDC / USDT / BUSD 等），本文档以 USDC 为代称；所有金额以该稳定币合约实际 `decimals()` 对应的最小单位整数存储，禁止在合约中写死 6 位或 18 位精度。
- **AVM_Curve**：Assured Value Machine 联合价格曲线，分为 floor / shoulder / main curve 三段；用来定位买入 / 卖出的边际价格与累计成本。
- **K**：shoulder 段从 `F_open` 上升的绝对价格幅度。K 由 Scale_Tier 的 Curve_Table 固化；它与 `x1`、`x2`、`S_ref` 一起决定绝对 Supply 坐标上的曲线深度，不随项目实际节点募集形成的开盘供应量 `S_open` 横向缩放。
- **ProjectState**：Project 生命周期状态枚举，取值之一：`node_sale`（节点预售中）、`launch_failed`（节点预售失败）、`trading`（曲线开盘交易中）、`graduating`（毕业预告期，时长由创建时冻结的 `graduation_notice` 决定，生产默认 7 天）、`graduated`（已毕业，迁移至 AMM）。状态转换由协议事件驱动，一旦进入 `trading` 状态则不可被任何角色冻结或暂停。
- **S_total**：当前 Project 已 mint Token 的总数量，无硬上限（受 uint256 自然约束）。
- **S_user**：用户自由持有、可随时卖出的 Token 数量。
- **S_node**：节点认购且尚未释放的锁仓 Token 数量。
- **S_pledged**：因质押加仓而锁定的 Token 数量。
- **S_redeemable**：`S_user + S_node = S_total − S_pledged`，用于描述当前非质押供应构成；Curve V2 的地板候选值与核心偿付不变式不再以该值作为分母，而使用完整 `S_total` 并把 `totalPledgeDebt` 作为协议应收债权计入资产。
- **S_sellable**：`S_user`（全局所有用户 S_user 之和），即当前可自由卖出的供应量。等价于 `S_total − S_pledged − S_node`。
- **P_raw(S)**：AVM 曲线在供应量 S 处的原始市场价。
- **F**：Project 当前地板价，只升不降。
- **P_eff(S)**：`max(P_raw(S), F)`，买入、卖出、质押加仓、地板承兑实际使用的有效价格。
- **A(S)**：`∫₀^S P_eff(x) dx`，按有效价格计算的曲线面积，表示把供应量推进到 S 所需的累计 USDC。
- **R_cash**：Project 协议合约真实持有的 USDC 余额（与曲线相关的现金储备）。**不包含**已分配给节点、发行人、平台的 `claimable_fees` 与 `claimable_taxes` 余额——后两者一旦分配即视为已离开 R_cash，等待对应地址领取。
- **Floor_Pool**：独立存储的稳定币现金地板池记账值。Curve V2 将质押释放的 `borrowed` 从 Floor_Pool 扣除并同额记入 `totalPledgeDebt`，因此覆盖关系为 `Floor_Pool + totalPledgeDebt ≥ F × S_total`，且提交态始终满足 `Floor_Pool ≤ R_cash`。
- **Market_Pool**：`R_cash − Floor_Pool`，市场池记账值（派生值）。
- **L_cash**：`effectiveAreaBetween(0, S_total, F)`，即在当前有效地板下完整供应量的曲线负债。Curve V2 的偿付资产为 `R_cash + totalPledgeDebt`，必须满足 `R_cash + totalPledgeDebt ≥ L_cash`；质押本金是可收回债权，不再从负债公式中减去 `F × S_pledged`。
- **pledge_debt**：按用户聚合的未偿还质押借款本金累加器（USDC 计）。质押加仓时累加 `borrowed` 部分（`pledge_debt[user] += borrowed`），解除质押时按比例归还（`pledge_debt[user] -= unlock_cost`）。该值与 F 的历史变化无关——F 上涨期间锁仓 Token 的升值收益完全归用户所有，是质押加仓提供给用户的真实杠杆收益。一个用户在同一项目内的所有质押笔次共用一个 `pledge_debt[user]`，逐笔本金明细由 `PledgeCreated` 事件承载，前端从事件索引读取；项目同时维护 `totalPledgeDebt`，并始终以现金加该应收本金覆盖完整供应量的地板承诺和曲线负债。
- **Atomic_Pledge_Buy**：质押加仓操作；用户质押 C 枚自有 Token（C ≤ N），获得不超过 `C × F` 的协议内买入信用，用信用 + 自付现金按曲线 mint N 枚新 Token。`borrowed` 同时从 Floor_Pool 释放并记入用户 `pledge_debt` 与全局 `totalPledgeDebt`；完整 `S_total` 不因锁仓而退出地板/曲线负债。解除时按本金比例归还，现金增加与债权减少同额完成，体现“借多少还多少”。
- **Node**：节点身份持有者。两种来源：(a) 节点预售认购获得；(b) 任何持币人通过 `lock_node()` 主动锁定 ≥ 1 倍单节点 Token 数量获得节点身份。两类节点享有同等的投票权、分润权、地板担保权。一个地址同时只能持有一个节点身份（不可追加锁定，需先全部释放后才能再次锁定）。
- **Node_Token_Unit**：单节点 Token 数量，等于 `floor(单节点金额 / F_open)`，节点预售时一份对应的 Token 数。主动锁定的最小门槛即此数量。
- **Node_Release**：节点锁定 Token 的释放过程。无论来源（预售或主动锁定），均采用所选 Scale_Tier 固化的 `node_vesting_cliff_duration` 与 `node_vesting_total_duration`；生产式配置为 30 天 cliff、365 天总周期，测试 Tier 可使用明确标记的加速时长。
- **Active_Lock**：主动锁定。任何持币人调用 `lock_node(amount)` 锁定 `amount ≥ Node_Token_Unit` 的 Token，获得节点身份。锁定时不修改 `cost_basis`（Token 只是临时锁定，不视为转出）。
- **Full_Node**：完全节点，当前"未释放节点 Token 数量 ≥ Node_Token_Unit"的节点。锁定多份的节点在释放推进的过程中能更长时间保持完全节点身份。只有完全节点能发起治理提案。
- **Voting_Power**：节点的投票权重，等于该节点当前未释放的节点 Token 数量（含预售未释放部分与主动锁定未释放部分）。释放或 claim 走后对应部分不再计入投票权。
- **Profit_Tax**：盈利税，仅对卖出盈利部分征收的额外税费。
- **Ratchet**：自动棘轮事件。候选值为 `floor((Floor_Pool + totalPledgeDebt) / S_total)`；达到当前 `Ratchet_Threshold` 且新地板仍满足全曲线偿付时上调 F。若候选值不可负担则保留原 F 并发出 `FloorRatchetSkipped`，不得回滚并卡死正常交易。
- **Ratchet_Threshold**：自动棘轮触发阈值，Project 默认 `200 bps = 2%`；仅节点治理 `paramId=12` 可在 `100..2000 bps` 绝对范围内按既有单次 20% 调整限制修改。任何角色均不可直接设置 F。
- **LTV**：Loan-To-Value，质押加仓时地板信用与质押 Token 地板价值的比值上限。
- **Scale_Tier**：项目规模档位。平台初始提供 standard / growth / large，并可后续新增已验证档位；每个档位绑定 Curve_Table、节点数量/价格范围、节点销售期和节点 vesting 时间参数。Issuer 创建时只能选择已启用档位，并在该档位范围内选择节点数量与价格；项目创建后所选档位及其固化参数不可修改。
- **Curve_Table**：离线生成、链上使用的绝对 Supply 坐标分段线性曲线查找表，用于整数化定价与积分。生产表必须由确定性生成器生成，以 `paramsHash` 与 `pointsHash` 承诺全部参数和点表，完成 `finalize` 后不可修改。
- **Alt_Token**：附带锁仓的其他 Token（由 Issuer 在创建时通过 `alt_token_address` 指定的 BEP-20，可选）。节点认购时按 `alt_token_per_node` 同步存入，由 Project 合约托管，并通过独立的 `claimAltToken()` 按节点释放进度领取。Alt_Token 与节点定价、稳定币退款、核心交易、地板、储备、毕业、分润、投票**完全隔离**；Alt_Token 的 `balanceOf` 或转账失败只能使其自身认购/领取失败，不得阻断稳定币退款、项目 Token 释放或核心生命周期。

---

## Requirements

### Requirement 1：Token 项目创建

**User Story:** 作为 Issuer，我希望在 Platform 上创建一个基于 BSC 的 Token 项目，并选择规模档位与节点参数，以便用 AVM 曲线启动发行。

#### Acceptance Criteria

1. WHEN Issuer 提交项目创建请求并附带 Token 名称（UTF-8 字节长度 1-32）、符号（长度 1-10 个字符、仅允许大写字母 A-Z 与数字 0-9）、Scale_Tier、节点数量、单节点金额、`max_nodes_per_address`、fee 的 `node_bps/issuer_bps`、tax 的 `node_bps/issuer_bps`、`min_single_buy`、`alt_token_address` 与 `alt_token_per_node`，THE Platform SHALL 从所选 Scale_Tier 加载当前曲线、时间参数、`TierEconomicPolicy` 与 `TierDistributionPolicy`，执行参数校验后创建 Project，不得依据调用地址的 `code.length` 或 `tx.origin` 拒绝请求。Issuer SHALL 可配置 `min_single_buy`、`max_nodes_per_address` 以及 fee/tax 各自的 node/issuer 组合，但不得提交或覆盖 Tier 的买入费率、卖出费率、盈利税率、floor share 或 platform share。
2. IF Scale_Tier 未在 Platform 链上配置中启用，THEN THE Platform SHALL 拒绝项目创建；standard / growth / large 是初始档位而非硬编码枚举，平台可新增档位。
3. THE `platformAdmin` SHALL 可按已启用 Scale_Tier 调用 `setTierEconomicPolicy()` 配置买入手续费率、卖出手续费率和盈利税率；合法范围仍为买/卖 `0.01%-5.00%`、盈利税 `0%-30.00%`，步长 `0.01%`。未显式配置的 Tier 使用默认 `3%/5%/20%`。每次更新递增 Tier version，仅影响后续新建 Project，存量 Project 的已固化费率不变。
4. THE Platform SHALL 要求节点数量和单节点金额均在所选 Tier 范围内，并严格满足 `node_count × node_price == 30,000 USDC`（链上按 `node_count × node_price == 30,000 × stableUnit` 比较，不允许近似值或取整容差）；同时要求 `min_single_buy ≥ 1 USDC` 且 `1 ≤ max_nodes_per_address ≤ node_count`。任一条件不满足时 SHALL 拒绝创建并保持链上状态不变。建议 Tier 以 `100 × 300`、`150 × 200`、`200 × 150` 作为最小/默认/最大示例组合；实际可创建组合仍须同时满足 Tier 范围与 30,000 USDC 等式。
5. THE `platformAdmin` SHALL 可按已启用 Scale_Tier 调用 `setTierDistributionPolicy(floorBps,nodeBps,issuerBps,platformBps)` 配置四项默认值；必须同时满足 `floorBps+platformBps==7000`、`nodeBps+issuerBps==3000`，且由 node/issuer/platform 归一化出的毕业 LP 分配满足创作者加平台至少 10%。未显式配置的 Tier 使用默认 `6000/2000/1000/1000`。每次更新递增 Tier version，仅影响后续新建 Project；存量 Project 不受管理员更新追溯影响。
6. `CreateProjectParams` SHALL 保留 fee/tax 各自的 `nodeBps/issuerBps` 四个字段并维持上一版 tuple 与 selector。fee 与 tax 分别解析：一组为 `0/0` 时使用当前 Tier 的默认 node/issuer；否则该组必须精确满足 `nodeBps+issuerBps==3000`，并将调用方所选值写入 Project。两组互相独立。Project 的 fee/tax floor 与 platform 初值始终来自创建时的 `TierDistributionPolicy`，不属于创建 tuple。fee 自选组合还 SHALL 满足毕业 LP 安全约束，即将 fee 的 node/issuer/platform 归一化后 creator+platform 至少为 10%；tax 自选组合不参与毕业 LP 派生，因此除 3000 合计外不增加该约束。
   为保持 ABI 向后兼容，Platform 保留的 `FIXED_FLOOR_BPS()` 与 `FIXED_PLATFORM_BPS()` legacy getter 仅表示未配置 Tier 的 fallback 默认值，不表示实际 policy 固定；集成方 SHALL 读取 `tierDistributionPolicy(scaleTier)`。
7. WHEN Project 创建成功，THE Platform SHALL 在同一原子交易内：(a) 不执行 EOA、EIP-7702 或合约账户类型筛选；(b) 部署 Token 项目合约实例，将发行人地址（issuer）永久固化为 `msg.sender`、将平台分润收款地址永久固化为传入的 `platform_payout_addr`（即 Platform_Multisig），二者均不可后续修改（后续手续费/盈利税分配中"发行人账户"即 issuer、"平台账户"即 platform_payout_addr）；(c) 初始化 `S_total = 0`、`S_user = 0`、`S_node = 0`、`S_pledged = 0`、`R_cash = 0`、`F = 0`、`P_eff = 0`、`Floor_Pool = 0`、`ProjectState = node_sale`，并将 `F_open` 作为曲线参数固化但暂不生效；F 在节点预售成功（Requirement 3.5）后由合约设置为 `F_open_actual`。
8. THE Platform SHALL 根据 Issuer 选择的 Scale_Tier，加载已经 Curve_Table Registry 登记并完成 `finalize` 的生产 Curve_Table，并同时校验、固化 `curveTable`、`paramsHash` 与 `pointsHash` 承诺。`paramsHash` SHALL 承诺 `(curve_model, F_open, P_ref, S_ref, α, β, c0, K, x1, x2)`；Issuer 不可自定义曲线参数；项目创建后，任何角色（Issuer、治理、Guardian）SHALL 不得替换 Curve_Table 或修改上述承诺。
9. THE Platform SHALL 不设置 Issuer 准入校验（无 KYC/KYB、无注册、无白名单、无调用者账户类型限制）；任何地址均可调用 `createProject()` 创建项目，唯一门槛为满足链上参数并支付 100 USDC 创建费。
10. IF 请求中的 Token 符号已被同一 Platform 上已创建且未废弃的 Project 占用，THEN THE Platform SHALL 拒绝项目创建并返回指示 Token 符号重复的拒绝结果，且不创建任何链上状态。
11. THE Platform SHALL 校验附带锁仓参数的一致性：IF `alt_token_address == 零地址` 且 `alt_token_per_node != 0`，或 `alt_token_address != 零地址` 且 `alt_token_per_node == 0`，或 `alt_token_address != 零地址` 且 `alt_token_address` 不是合约地址（`code.length == 0`），或 `alt_token_address` 等于本项目 Token 地址或所选稳定币地址，THEN THE Platform SHALL 拒绝项目创建并返回指示附带锁仓参数非法的拒绝结果，且不创建任何链上状态。
12. THE Platform SHALL 在部署时拒绝无代码的 Project implementation，并在收取创建费和登记项目之前校验 clone 初始化后的 issuer、stableToken 与 curveTable；任一校验失败时整笔创建交易回滚。
13. THE Platform 管理员 SHALL 可按 Scale_Tier 配置 `node_sale_duration`（> 0）、`node_vesting_cliff_duration`（> 0）与 `node_vesting_total_duration`（> cliff），并使 Tier version 递增；`setTierEconomicPolicy()` 与 `setTierDistributionPolicy()` 也 SHALL 递增同一 Tier version。Project 创建时 SHALL 按调用方提交的 `expectedTierVersion` 防止并发配置变化，并将创建时的时间参数、费率和初始四向分配固化。生产式节点 vesting 为 30 天 cliff、365 天总周期；Sepolia 可使用 7 天节点销售期、120 秒 cliff、1200 秒总周期执行加速测试。协议 SHALL 不包含按现金金额或交易前总供应量比例计算的普通买入、普通卖出、质押加仓单笔上限；`max_single_buy`、`max_single_trade_bps` 及其 sentinel/error/config/getter 语义均不属于本版本 ABI。余额、授权、状态、`min_single_buy`、曲线报价、滑点、储备覆盖、质押自付比例与总质押率等真实安全约束仍须执行。

### Requirement 2：AVM 联合价格曲线链上实现

**User Story:** 作为 Platform，我需要一条可在 BSC 上整数化运行的三段 AVM 联合价格曲线，以便所有买入 / 卖出 / 质押加仓都能产生确定、无套利的报价。

#### Acceptance Criteria

1. THE AVM_Curve SHALL 由三段连续函数组成。对绝对 Token Supply `S`：`p0(S) = F_open`，作用于 `[0, x1]`；令 `u = (S - x1) / (x2 - x1)`，则 shoulder 段在 `(x1, x2]` 使用端点归一化函数 `G(u) = [tanh(α × (u - β)) - tanh(-α × β)] / [tanh(α × (1 - β)) - tanh(-α × β)]`，并令 `p1(S) = F_open + K × G(u)`；main curve 段在 `(x2, +∞)` 使用 `p2(S) = m2 × S + b2`。该归一化 SHALL 精确保证 `G(0) = 0`、`G(1) = 1`，且 `p0(x1) = p1(x1)`、`p1(x2) = p2(x2)`；main curve 无设计硬上限，仅受 uint256 与报价计算定义域约束。
2. Standard Production Curve V2 的模型标识 SHALL 为 `seedx-derived-endpoint-normalized-tanh-v2`。固定产品输入为 `F_open=0.001` 稳定币/Token、`x1=30,000,000 Token`、`x3=S_ref=300,000,000 Token`、`P(x3)=5×F_open`、`rho=m2/m1=96/170`、`α=3.830016096309075`、`β=0.5`。生成器 SHALL 以 `lambda=sqrt(1/(1-rho))` 派生 `x2=lambda×x1`（18 位 Token 下为 `45,470,513.165870116091000250 Token`），再派生 `m1/m2/b1/b2/K/c0`；不得硬编码 `x2=2×x1`，不得强制 `b2=0`，不得把 `x2` 或 `x3` 按项目 `S_open` 横向缩放。main 段在 x3 后沿同一直线无界外推，仅受 uint256 与报价定义域限制。
3. Standard Production Curve V2 SHALL 由确定性离线生成器生成恰好 513 个点：`0`、`x1`、510 个 `(x1,x2]` shoulder 间隔终点和 `x3`，并由最后一段直线向 x3 以上外推。价格计算使用 1e36 内部定点精度；非负除法采用 deterministic round-half-up，链上不得实时计算 tanh。全部点写入 `ChunkedCurveTable` 后 SHALL finalize，任何后续写入 SHALL 被拒绝。Project 初始化 SHALL 从实际点表计算 `thetaBps=roundHalfUp(F_open×x3×10000/effectiveAreaBetween(0,x3,F_open))`，canonical V2 表必须精确得到 `3482`，不得写成 `3481`。稳定币精度会改变价格整数和 commitments；任何部署都必须从自身 manifest 读取 `paramsHash/pointsHash`，不得跨稳定币精度或跨部署复用 hash。
4. THE Curve_Table SHALL 在 `[0, x1]`、`(x1, x2]`、`(x2, +∞)` 全部区间内单调非减，且任意相邻分段点处的相邻价格差非负。
5. WHEN 调用 `buyCost(S_old, N)`，且同时满足 `N ≥ 1`、`S_old + N ≤ uint256.max` 与数学成本可由 `uint256` 表示，THE AVM_Curve SHALL 返回 `⌈A(S_old + N) − A(S_old)⌉`（向上取整）。
6. WHEN 调用 `sellReturn(S_old, N)`，且同时满足 `N ≥ 1`、`N ≤ S_old` 与数学返回值可由 `uint256` 表示，THE AVM_Curve SHALL 返回 `⌊A(S_old) − A(S_old − N)⌋`（向下取整）。
7. WHEN 由用户投入的 USDC 金额 `userInput` 在当前供应量 `S_cur` 下反解新增 mint 数量，THE AVM_Curve SHALL 返回满足 `buyCost(S_cur, amount) ≤ userInput < buyCost(S_cur, amount + 1)` 且 `S_cur + amount ≤ uint256.max` 的最大非负整数 `amount`；若 `userInput < buyCost(S_cur, 1)`，THE AVM_Curve SHALL 返回 `amount = 0`。
8. THE AVM_Curve SHALL 对任意满足 `0 ≤ S`、`S + N ≤ uint256.max`、`N ≥ 1` 且买卖数学结果均可由 `uint256` 表示的供应量 `S` 与 mint 数量 `N`，保证在同一笔交易内按 `buyCost(S, N)` 买入后立即卖出 `N` 枚时，`sellReturn(S + N, N) ≤ buyCost(S, N)` 恒成立（买卖回环无套利）。
9. THE AVM_Curve SHALL 在所有买入、卖出、反解以及面积计算中使用 `P_eff(x) = max(P_raw(x), F)` 作为有效价格，而非 `P_raw(x)`。
10. WHEN F 通过棘轮机制上调至新值 F_new，THE AVM_Curve SHALL 基于 `P_eff(x) = max(P_raw(x), F_new)` 重新计算曲线面积 `A(S)`，且在此之后所有 `buyCost`、`sellReturn` 与反解调用 SHALL 引用更新后的有效价格。
11. IF 任一调用 `buyCost` 或 `sellReturn` 时输入参数违反其定义域，或其数学金额超过 `uint256.max`（包含但不限于 `N = 0`、`S_old + N` 触发 uint256 溢出、`N > S_old`），THEN THE AVM_Curve SHALL 拒绝该调用且不产生任何状态变更与代币转移。反解函数对任意 `uint256 cashAmount` 不得因候选区间成本超过 `uint256.max` 而 panic，而应把该候选视为不可支付并继续返回满足 Criterion 7 的最大 amount。
12. WHEN 普通买入需要反解 Token 数量时，THE Curve_Table SHALL 以单次顺序分段遍历定位目标区间，并只在最终命中的分段或 tail 内进行局部二分，不得针对每个候选数量反复从头积分全部 513 点。优化前后 `tokensForCash` SHALL 对相同输入逐 wei 返回一致结果，并覆盖 flat、shoulder、main、tail 及跨全部区间的大额输入。部署验收应证明合法大额交易的估算 Gas 保持在目标链单笔 Gas 上限内。

### Requirement 3：节点预售

**User Story:** 作为早期参与者，我希望在 AVM 曲线开盘前以固定价购买节点份额，以便用低成本建立初始地板并获得长期分润。

#### Acceptance Criteria

1. WHEN Project 进入节点预售阶段，THE Project SHALL 允许 Node 候选者认购整数个节点名额，且单笔认购数量 ≥ 1 且 ≤ 100；每份节点以全额 USDC 支付，`USDC 部分 = 单节点金额`（单节点金额即节点实际拍卖定价，全部以 USDC 结算）；IF `alt_token_address != 零地址`（启用附带锁仓），THEN 认购方还 SHALL 在同一交易内向 Project 合约存入 `认购份数 × alt_token_per_node` 数量的其他 Token，该其他 Token 不参与任何定价、不计入 USDC 募集额。IF 单笔认购数量 < 1 或 > 100，或启用附带锁仓时其他 Token 余额/授权不足应存数量，THEN THE Project SHALL 拒绝该认购请求、不扣除任何资产，并返回指示认购数量超限或其他 Token 不足的错误。
2. WHILE 节点预售阶段未结束，THE Project SHALL 拒绝任何 Token 买入、卖出、质押加仓操作，不改变任何账户余额与协议状态变量，并返回指示当前阶段不允许该操作的错误。
3. IF 单地址累计认购节点数 + 本次新增认购数 > 创建时永久固化的 `max_nodes_per_address`，THEN THE Project SHALL 拒绝该新认购请求、不扣除任何 USDC、Alt_Token 或节点名额，并返回指示超过单地址上限的错误。该上限必须满足 `1 ≤ max_nodes_per_address ≤ node_count`，不得由总节点数百分比派生。
4. WHEN Project 初始化，THE Project SHALL 使用创建时从 Scale_Tier 冻结的 `node_sale_duration` 计算 `nodeSaleDeadline = block.timestamp + node_sale_duration`；Issuer 与认购者均不得修改该截止时间，Platform 后续更新 Tier 也不得追溯影响已创建 Project。WHEN 节点预售时间窗到达截止时刻且累计认购额 < 目标节点募集总额，THE Project SHALL 转为 `launch_failed`；Node 通过 `claimRefund()` 独立领取原额稳定币，通过 `claimAltToken()` 独立领取托管的其他 Token。Alt_Token 故障不得阻断稳定币退款。
5. WHEN 节点预售累计认购额首次达到目标节点募集总额（即满足 `累计认购额 == 总节点数 × 单节点金额` 的那一笔认购），THE Project SHALL 在同一交易内自动执行 finalize：按单节点先取整计算 `Node_Token_Unit = floor(单节点金额 × 10^18 / F_open)`，再计算 `节点总 Token = 总节点数 × Node_Token_Unit` 并一次性 mint 为 `S_node`、将所有 USDC（等于节点募集总额）计入 `R_cash`、为每个节点地址记录其附带托管的其他 Token 数量 `alt_token_locked[地址] = 该地址认购份数 × alt_token_per_node`（其他 Token 已存入 Project 合约且不计入 R_cash、Floor_Pool 与任何 S_* 供应量）、将 `ProjectState` 从 `node_sale` 转为 `trading`，无需额外触发器。
6. WHEN 节点预售已达标（`ProjectState == trading`）后到来的任何节点认购请求，THE Project SHALL 拒绝该认购、不扣除任何 USDC、不写入任何认购记录，并返回指示节点已售罄的错误；节点预售不允许超募。
7. WHEN 节点预售自动 finalize 完成，THE Project SHALL 将节点募集 USDC 中 `曲线认购成本` 部分（等于 `F_open × 节点总 Token`）记入 Floor_Pool 的曲线自然贡献、将 `节点溢价` 部分（即 `节点募集总额 − F_open × 节点总 Token`，可为 0）记入 Floor_Pool 的额外地板储备，两部分合计使 `F_open_actual = Floor_Pool / S_node ≥ F_open` 成立。
8. THE Project SHALL 不依据参与地址的 `code.length`、`tx.origin` 或账户类型拒绝节点认购、买入、卖出、质押加仓、主动锁节点等公开操作；所有资产、节点、成本与权限仍按实际 `msg.sender` 记账。`subscribeNode` SHALL 阻止上一笔认购尚未结束时的嵌套认购，尤其是 Alt Token `transferFrom` 回调；上一笔调用完整返回后的顺序批量认购 SHALL 正常执行。

### Requirement 4：普通买入

**User Story:** 作为用户，我希望用 USDC 按 AVM 曲线从协议买入项目 Token，以便以透明的边际价格建仓。

#### Acceptance Criteria

1. WHILE Project 处于 `trading` 状态，THE Project SHALL 接受用户的买入请求；IF Project 未处于 `trading` 状态，THEN THE Project SHALL 拒绝买入请求并返回状态不可交易错误。
2. WHEN 用户提交买入请求，THE Project SHALL 校验 `USDC_in ≥ min_single_buy`、`min_token_out ≥ 0`，并校验用户 USDC 余额与授权额度均不小于 `USDC_in`。协议不设置最大买入金额或按供应量比例计算的单笔上限。
3. IF 买入请求任一入参校验失败，THEN THE Project SHALL 回滚交易并返回入参非法错误，且不修改任何账户余额、`R_cash`、`Floor_Pool`、`Market_Pool`、`S_total`、`S_user`、`S_redeemable`、`cost_basis`、`balance` 状态。
4. WHEN 买入请求通过入参校验，THE Project SHALL 先计算 `fee = USDC_in × 买入手续费率`，然后用 `USDC_in − fee` 沿 AVM 曲线反解得到 `token_out = amount`。
5. IF `token_out < min_token_out`，THEN THE Project SHALL 回滚交易并返回滑点超限错误，且不修改任何账户余额与协议状态。
6. WHEN 买入被接受，THE Project SHALL 快照 `F_tx = F_current`（本笔交易全程使用 F_tx 定价），将 `USDC_in − fee` 计入 `R_cash`。
7. WHEN 买入被接受，THE Project SHALL 执行 `S_total += token_out`、`S_user[buyer] += token_out`，并把曲线侧地板贡献记为 `max((USDC_in-fee)×floorAllocationBps/10000, floorCommitment(S_after,F_tx)-floorCommitment(S_before,F_tx))`。canonical V2 的 `floorAllocationBps=3482`；该曲线几何比例与 Project 当前手续费 `feeFloorBps` 是两套独立规则。
8. WHEN 买入被接受，THE Project SHALL 将手续费地板部分 Δfloor 累加进 Floor_Pool：`Floor_Pool += Δfloor`，并将剩余手续费按协议配置的分配比例分别累加进节点分润账户的 `claimable_fees`、发行人账户的 `claimable_fees`、平台账户的 `claimable_fees`，对应地址通过 `claim_fees()` 主动领取（pull-over-push 模式）。
9. WHEN 买入被接受，THE Project SHALL 记录 `buyer` 的钱包平均成本：`cost_basis[buyer] += USDC_in`，`balance[buyer] += token_out`。
10. WHEN 本笔交易所有状态更新完成后，THE Project SHALL 计算 `F_candidate=floor((Floor_Pool+totalPledgeDebt)/S_total)`；IF 达到 `ratchetThresholdBps`（默认 2%）且 `R_cash+totalPledgeDebt` 可覆盖候选 F 下完整 `A(S_total)`，THEN 更新 F；若达到阈值但不可负担，SHALL 发出 `FloorRatchetSkipped` 并保留原 F，不回滚本笔正常交易。
11. IF 买入完成后 `R_cash + totalPledgeDebt < effectiveAreaBetween(0,S_total,F)`，THEN THE Project SHALL 回滚交易并返回储备低于负债错误，且不修改任何账户余额与协议状态。
12. THE Project SHALL 不因 `USDC_in`、`token_out` 或其相对交易前总供应量的大小要求用户拆分合法买入；大额买入仍必须满足 Criteria 2、3、5、11 及其他买入约束。

### Requirement 5：普通卖出

**User Story:** 作为用户，我希望用持有的自由 Token 按 AVM 曲线卖回协议换得 USDC，以便退出仓位。

#### Acceptance Criteria

1. WHILE Project 处于 `trading` 状态，THE Project SHALL 接受用户的卖出请求并按顺序执行参数校验、费用计算、余额更新与结算。
2. WHEN 用户提交卖出请求并附带 `token_in`（要求 `token_in > 0`）与 `min_usdc_out`（要求 `min_usdc_out ≥ 0`），THE Project SHALL 计算 `gross_return = sellReturn(S_total, token_in)`。
3. IF `token_in ≤ 0` 或 `token_in > S_user[seller]`（即超过用户钱包当前可自由卖出 Token 数量），THEN THE Project SHALL 拒绝该卖出请求，不修改任何账户或池子余额，并向调用方返回指示 `token_in` 参数无效或超出可卖出数量的错误。
4. THE Project SHALL 不设置按交易前总供应量比例计算的单笔卖出上限；合法卖出可一次提交至用户全部可自由卖出余额，但仍须满足曲线回款、滑点与储备覆盖等其他卖出约束。
5. WHEN 卖出被接受，THE Project SHALL 计算 `sell_fee = gross_return × 卖出手续费率`、`cost_basis_portion = avg_cost[seller] × token_in`、`profit = max(0, gross_return − cost_basis_portion)`、`profit_tax = profit × 盈利税率`。
6. WHEN 卖出被接受，THE Project SHALL 快照 `F_tx = F_current`（本笔交易全程使用 F_tx 定价），且当 `user_receive = gross_return − sell_fee − profit_tax ≥ min_usdc_out` 时，将 `user_receive` 的 USDC 支付给卖出地址。
7. WHEN 卖出被接受，THE Project SHALL 执行 `S_total -= token_in`、`S_user[seller] -= token_in`，从 Floor_Pool 扣除 `floorCommitment(S_before,F_tx)-floorCommitment(S_after,F_tx)`，支付 `user_receive` 并 burn 对应 Token。
8. WHEN 卖出被接受，THE Project SHALL 将 `sell_fee` 与 `profit_tax` 按配置比例拆分，地板部分累加进 Floor_Pool（`Floor_Pool += Δfloor`），剩余部分按类别分别累加进节点分润账户、发行人账户、平台账户的 `claimable_fees`（来自 `sell_fee`）与 `claimable_taxes`（来自 `profit_tax`），对应地址通过 `claim_fees()` 与 `claim_taxes()` 主动领取（pull-over-push 模式）。
9. WHEN 卖出被接受，THE Project SHALL 执行 `cost_basis[seller] -= cost_basis_portion`、`balance[seller] -= token_in`。
10. WHEN 本笔交易所有状态更新完成后，THE Project SHALL 按 Requirement 8 的全供应量/债权候选值和当前 `ratchetThresholdBps` 执行棘轮检查。
11. IF 卖出完成后 `R_cash + totalPledgeDebt < effectiveAreaBetween(0,S_total,F)`，THEN THE Project SHALL 回滚交易。若 CurveTable 方向舍入或 ratchet price tick 余数使 `Floor_Pool>R_cash`，仅可先独立证明 `R_cash+totalPledgeDebt` 覆盖 post-sell 完整曲线负债，并证明以 `R_cash` 替换 `Floor_Pool` 后仍有 `R_cash+totalPledgeDebt >= F×S_total`。任一证明失败必须回滚；两项均通过后才可把 excess 从地板记账重分类至 Market_Pool、设置 `Floor_Pool=R_cash` 并发出 `FloorPoolReconciled(excess)`。该路径不是 dust tolerance。
12. IF `user_receive = gross_return − sell_fee − profit_tax < min_usdc_out`，THEN THE Project SHALL 拒绝该卖出请求，不修改任何账户或池子余额，并向调用方返回指示实际到账金额低于 `min_usdc_out`、滑点超出容忍度的错误。
13. IF Project 不处于 `trading` 状态并收到卖出请求，THEN THE Project SHALL 拒绝该请求，不修改任何账户或池子余额，并向调用方返回指示当前状态不允许卖出的错误。

### Requirement 6：质押加仓（Atomic Pledge-Buy）

**User Story:** 作为已持有 Token 的用户，我希望用已有 Token 的地板承兑权作为担保，在协议内原子化地加仓，以便以更低现金成本扩大仓位。

#### Acceptance Criteria

1. WHEN 用户提交质押加仓请求并附带 `C`（质押数量）与 `N`（新买数量），THE Project SHALL 校验 `C > 0`、`N > 0`、`C ≤ S_user[user]` 且 `C ≤ N`（即质押数量大于 0 且不大于新买数量，体现 1:1 杠杆约束）。
2. IF Criterion 1 中的任一校验不成立，THEN THE Project SHALL 拒绝该请求、保持所有状态变量不变、并返回指示具体失败原因（数量非正、`S_user[user]` 不足或违反 `C ≤ N` 约束）的错误响应。协议不设置按交易前总供应量比例计算的质押加仓单笔上限，但质押余额、曲线成本、20% 自付比例、70% 总质押率、储备覆盖与其他质押约束仍全部生效。
3. WHEN 质押加仓请求通过 Criterion 1 的全部校验，THE Project SHALL 计算 `borrow_limit = C × F × LTV`（默认 `LTV = 100%`）与 `curve_cost = buyCost(S_total, N)`。
4. WHEN 质押加仓请求通过 Criterion 1 的全部校验，THE Project SHALL 计算 `加仓手续费 = curve_cost × 买入手续费率`、`borrowed = min(borrow_limit, curve_cost)` 与 `user_pay = curve_cost − borrowed + 加仓手续费`；质押加仓不设独立费率，统一按买入手续费率对 `curve_cost` 收费。
5. IF `user_pay < curve_cost × 20%`，THEN THE Project SHALL 拒绝该质押加仓请求、保持所有状态变量不变、并返回指示「自付比例低于 20% 阈值」的错误响应，以避免纯信用拉盘。
6. WHEN 质押加仓被接受，THE Project SHALL 快照 `F_tx=F_current`，执行 `S_user[user]-=C`、`S_pledged[user]+=C`、`S_pledged+=C`，从 Floor_Pool 释放 `borrowed`，并同时执行 `pledge_debt[user]+=borrowed`、`totalPledgeDebt+=borrowed`；锁仓只改变供应构成，`S_total` 不因 C 改变。
7. WHEN 质押加仓被接受，THE Project SHALL 执行 `S_total+=N`、`S_user[user]+=N`、`R_cash+=user_pay`，并把曲线侧地板贡献记为 `max(curve_cost×floorAllocationBps/10000, floorCommitment(S_after,F_tx)-floorCommitment(S_before,F_tx))`；手续费地板部分另按 Project 当前 `feeFloorBps` 累加，剩余手续费按 node/issuer/platform 规则记账。
8. WHEN 质押加仓被接受，THE Project SHALL 以按用户聚合的两个变量 `S_pledged[user]`（锁仓数量累加）与 `pledge_debt[user]`（借款本金累加）作为该用户唯一的链上质押记录，并通过 `pledgePosition(user)` 统一返回 `(amount, debt, costBasis)`，同时发出 `PledgeCreated` 事件（负载含 `user`、本次质押数量 `C`、新买数量 `N`、本笔 `borrowed`、`F_tx` 快照地板价）；其中 `F_tx` 与本笔 `borrowed` 仅供事件追溯与前端展示、不影响后续解锁定价。THE Project SHALL 不分配 `pledge_id`，不维护任何 `pledged_amount[user, pledge_id]` 或 `borrowed[user, pledge_id]` 等按笔（per-pledge）存储的映射——逐笔质押明细一律由链上事件承载，前端从事件索引读取。
9. WHEN 质押加仓被接受，THE Project SHALL 将新 mint Token 的成本价按 `user_pay − 加仓手续费` 计入 `cost_basis[user]`，不把 `borrowed`（地板信用部分）和加仓手续费计入成本价。
10. WHEN 本笔交易所有状态更新完成后，THE Project SHALL 按 Requirement 8 的全供应量/债权候选值和当前 `ratchetThresholdBps` 执行棘轮检查。
11. IF 质押加仓状态更新完成后 `S_pledged / S_total > 70%`，THEN THE Project SHALL 回滚本次交易的全部状态变更、将所有状态变量还原至事务开始前的值，并返回指示「超出质押率 70% 上限」的错误响应。
12. IF 质押加仓状态更新完成后 `R_cash+totalPledgeDebt < effectiveAreaBetween(0,S_total,F)`，THEN THE Project SHALL 回滚本次交易的全部状态变更、将所有状态变量还原至事务开始前的值，并返回指示「现金加质押应收债权不足以覆盖完整曲线负债」的错误响应。
13. IF 质押加仓请求的质押对象包含 `S_node` 中尚未释放的 Token，THEN THE Project SHALL 拒绝该请求、保持所有状态变量不变、并返回指示「节点未释放 Token 不可作为质押对象」的错误响应。
14. WHEN 质押加仓被接受，THE Project SHALL 在单一原子事务内执行 Criterion 6 至 Criterion 10 的全部状态更新；IF 任一中间步骤失败或 Criterion 11、Criterion 12 的后置校验未通过，THEN THE Project SHALL 回滚全部状态变量至事务开始前的值并不保留任何部分更新。
15. NOTE（Curve V2 债权口径）：
    - `borrowed` 从 Floor_Pool 释放时，按用户累加 `pledge_debt[user]` 并按项目累加 `totalPledgeDebt`；现金减少与应收债权增加同额发生。
    - 地板覆盖使用 `Floor_Pool + totalPledgeDebt ≥ F × S_total`，曲线偿付使用 `R_cash + totalPledgeDebt ≥ A(S_total,F)`；质押 Token 仍属于完整供应量负债，不能通过从 `S_redeemable` 排除来降低协议责任。
    - 解锁按聚合本金比例还款，现金与 Floor_Pool 增加、债权减少同额发生，因此不依赖额外 Market_Pool buffer；只要用户余额/授权、状态和数量合法，旧“等待 buffer 才能解锁”的产品语义不得保留。
    - 用户与全局债务分别由 `pledge_debt[user]` 和 `totalPledgeDebt` 表示；逐笔明细仍仅由 `PledgeCreated` / `Unpledged` 事件承载，不增加 per-pledge 存储。

### Requirement 7：解除质押与还款

**User Story:** 作为已质押加仓的用户，我希望按当前曲线状态还清债务以赎回被锁定的旧 Token，或永久不赎回也不被清算。

#### Acceptance Criteria

1. WHEN 用户提交解除质押请求并附带 `C`（本次解除数量），且 `0 < C ≤ S_pledged[user]`，THE Project SHALL 计算 `unlock_cost = ceil(pledge_debt[user] × C / S_pledged[user])`（按本金比例归还，整数除法向上取整避免协议本金漂移；最后一次解锁时 `C == S_pledged[user]`，`unlock_cost == pledge_debt[user]`，自动归零）；用户可按任意 `C ≤ S_pledged[user]` 部分解除，分多次结清其聚合质押。**说明**：unlock_cost 仅依赖借款本金与本次解锁数量比例，与质押时 F、解锁时 F、其他用户活动均无关——体现"借多少还多少"的语义。
2. IF 用户提交的 `C ≤ 0` 或 `C > S_pledged[user]`，THEN THE Project SHALL 拒绝该解除质押请求，返回指示「解除数量无效或超出该用户质押余额」的错误，并保持所有状态变量（`S_pledged`、`S_pledged[user]`、`pledge_debt[user]`、`S_user[user]`、`S_redeemable`、`Floor_Pool`、`R_cash`）不变。
3. IF `user_pay < unlock_cost`，THEN THE Project SHALL 拒绝该解除质押请求，返回指示支付不足的错误，退还全部 `user_pay` 给用户，并保持所有状态变量不变。
4. WHEN 解除质押被接受，THE Project SHALL 在单一原子交易中执行 `S_pledged-=C`、`S_pledged[user]-=C`、`pledge_debt[user]-=unlock_cost`、`totalPledgeDebt-=unlock_cost`、`S_user[user]+=C`、`Floor_Pool+=unlock_cost`、`R_cash+=unlock_cost`，并发出 `Unpledged(user,C,unlock_cost,F_tx)`。还款把应收债权一比一转换为现金，不按当前 F 重算本金。
5. THE Project SHALL 在解除质押后继续执行完整 `S_total`、地板覆盖、`Floor_Pool<=R_cash` 和 `R_cash+totalPledgeDebt>=A(S_total,F)` 校验。由于 `R_cash` 与 Floor_Pool 增加量等于 `totalPledgeDebt` 减少量，合法还款不得再由旧的 Market_Pool buffer 条件阻断；若核心不变式失败，说明存在会计错误并 SHALL 原子回滚，而不是要求用户等待更多交易。
6. THE Project SHALL 永远不对未解除质押的仓位触发强制清算，不设置任何还款截止时间、违约倒计时、滞纳金或惩罚费用，无论 F 或 P 如何变化。
7. WHERE 用户选择永久不解锁，THE Project SHALL 允许 `S_pledged`、`S_pledged[user]`、`pledge_debt[user]` 永久保持其当前值，不将该仓位标记为违约状态（default），不触发任何清算、扣押或状态转换。
8. NOTE：前端在解锁确认前 SHALL 调用 `pledgePosition(user)` 获取 `(amount,debt,costBasis)` 并以相同 ceil 规则计算 `unlock_cost`；无需再计算或展示旧的“buffer 不足，等待解锁”条件。后端应同时读取 `totalPledgeDebt` 用于项目级资产/债权展示。

### Requirement 8：地板价棘轮（Ratchet）机制

**User Story:** 作为协议，我需要让地板价 F 在储备增长时只升不降地上调，以便持续增厚用户保底。

#### Acceptance Criteria

1. THE Project SHALL 保证任何状态转换提交后 `F(t+1) ≥ F(t)`（地板价单调非递减），任何会导致 `F` 下降的操作必须被原子性回滚至操作前的状态并返回指示地板价单调性违规的错误。
2. THE Project SHALL 将 Floor_Pool 作为独立存储变量维护。每笔买入、卖出、质押加仓交易的手续费地板部分 Δfloor 全额累加进 Floor_Pool（`Floor_Pool += Δfloor`）。F 是独立存储变量，仅在自动棘轮（Criterion 3）触发时更新，两次棘轮之间 F 保持不变，不与 Floor_Pool 连续派生同步。
3. WHEN 每笔相关交易状态更新完成且 `S_total>0`，THE Project SHALL 计算 `F_candidate=floor((Floor_Pool+totalPledgeDebt)/S_total)`；IF `F_candidate` 达到 `F_current×(10000+ratchetThresholdBps)/10000` 且 `R_cash+totalPledgeDebt` 可覆盖候选 F 下完整曲线面积，THEN 更新 F；若候选不可负担则发出 `FloorRatchetSkipped` 并保持 F，不回滚正常交易。`S_total==0` 时跳过。
4. THE Project SHALL 在每笔交易开始时快照 `F_tx=F_current`，本笔曲线定价与 floor commitment 更新使用 F_tx；自动棘轮产生的 F_new 从下一笔交易开始生效。
5. THE Project SHALL 不提供任何治理主动设置 F 的接口。F 仅由自动棘轮更新；治理只能通过 `paramId=12` 调整 `ratchetThresholdBps`，默认 200，绝对范围 100..2000 bps，并受单次 20% 变化限制。
6. THE Project SHALL 在自动棘轮完成后，对所有后续买卖请求使用基于最新 `F` 重算的 `P_eff` 与 `A(S)`。

### Requirement 9：手续费与盈利税分配

**User Story:** 作为协议，我需要将每一笔手续费与盈利税按治理规则分配给 Floor_Pool、节点、发行人、平台，以便形成长期收益闭环。

#### Acceptance Criteria

1. WHEN 用户执行买入或质押加仓交易，THE Project SHALL 按创建时从 Tier 固化的 `buyFeeRate` 收取手续费：普通买入按 `USDC_in`，质押加仓按 `curve_cost`。WHEN 用户执行卖出交易，SHALL 按同一 Project 固化的 `sellFeeRate` 对 `gross_return` 收取。默认分别为 3%/5%，但前后端必须读取 Project getter，不得假定管理员从未调整新项目的 Tier policy。
2. WHEN 用户执行卖出交易，THE Project SHALL 按 `profit=max(0,gross_return-cost_basis_portion)` 计算盈利，并按创建时从 Tier 固化的 `profitTaxRate` 征税；默认 20%，合法范围/步长由 Platform policy 校验。Project 创建后该三项费率不可由项目治理修改。
3. THE Project SHALL 按当前 `feeFloorBps/feeNodeBps/feeIssuerBps/feePlatformBps` 四向拆分每笔手续费，四项始终合计 `10000`。Project 初始 floor/platform 来自创建时的 Tier distribution，node/issuer 来自创建者选择或 `0/0` 所选 Tier 默认值；治理 `paramId=4/5/6` 分别调整 floor/issuer/platform，node 自动派生为 `10000-floor-issuer-platform`。
4. THE Project SHALL 按当前 `taxFloorBps/taxNodeBps/taxIssuerBps/taxPlatformBps` 四向拆分每笔盈利税，四项始终合计 `10000`。Project 初始 floor/platform 来自创建时的 Tier distribution，tax node/issuer 独立取创建者的 tax 组合或 `0/0` 默认值，不要求与 fee 相同；创建后继续独立治理，`paramId=7/8/9` 分别调整 tax floor/issuer/platform，node 自动派生为 `10000-floor-issuer-platform`。
5. WHEN 手续费或盈利税的地板部分进入 Floor_Pool，THE Project SHALL 在同一交易尾部按 Requirement 8 执行 2% 默认阈值和偿付可负担性检查；地板未达到阈值或候选不可负担时不强制上调。
6. WHEN 手续费或盈利税的节点部分被分配，THE Project SHALL 以该交易结算时每个节点地址的 `unreleasedAmount`（未释放节点 Token 数量）作为分润权重，并使用不低于 `1e36` 的内部累计器精度与全精度乘除法累计分润；全局分配尾差与单地址结算尾差 SHALL 跨交易保留，已确定的整稳定币最小单位尾差归入 Floor_Pool（毕业后 LP 分配归入平台部分）。`claimableFees(address)` 与 `claimableTaxes(address)` SHALL 同时返回已记账余额和 lazy 节点累计收益，应用不得依赖内部 accumulator、debt 或 remainder getter。
7. IF 某节点地址结算时的 `unreleasedAmount = 0`，THEN THE Project SHALL 不将任何节点分润分配给该地址，且不将其计入分母。
8. IF 全体节点的 `Σ unreleasedAmount = 0`，THEN THE Project SHALL 不执行节点部分分配，并将该笔节点部分全额归入 Floor_Pool。
9. THE Project SHALL 以 pull-over-push 模式分别为每个节点地址、发行人地址、平台地址维护以 USDC 计价的两类可领取余额：`claimable_fees`（手续费分润累积）与 `claimable_taxes`（盈利税分润累积），余额在每次分配后原子递增，且在领取成功后原子递减至 0。
10. THE Project SHALL 提供 `claim_fees()` 接口供任意地址领取自己的 `claimable_fees` 余额；提供 `claim_taxes()` 接口供任意地址领取自己的 `claimable_taxes` 余额；两个接口对节点地址、发行人地址、平台地址通用，按调用方地址（msg.sender）查询对应余额。
11. WHEN 地址调用 `claim_fees()` 或 `claim_taxes()` 且对应余额大于 0，THE Project SHALL 将该地址该类别的全部可领取余额以 USDC 转出至调用地址，并将该余额置为 0；IF 对应余额为 0 或 USDC 转账失败，THEN THE Project SHALL 拒绝本次领取、保持余额不变，并返回指示余额不足或转账失败的错误。
12. THE Platform_Multisig SHALL 提供 `batchClaimPlatformRevenue(claims)` 聚合入口，使平台签名人通过现有多签提案把 `target` 设为 Multisig 自身，在一次批准执行中从最多 32 个 Project 领取平台手续费和/或盈利税。批次 SHALL 在执行外调前校验非空、长度不超过 32、每个 Project 有合约代码且至少选择一种收入；任一领取或转发失败 SHALL 记录逐项失败事件但不得回滚同批其他 Project 的成功领取，批次结束 SHALL 记录请求、成功与失败项数。Project 的 `claim_fees()` / `claim_taxes()` 调用者仍必须是 Platform_Multisig；每个成功 action 仅将本次新收到的 Project `stableToken()` 数量在同一交易内自动转给当前 `revenueRecipient`，不得自动扫走 Multisig 的既有 Token 余额。`revenueRecipient` SHALL 仅能通过达到当前阈值的 Multisig self-call 修改，并发出 `RevenueRecipientUpdated`。

### Requirement 10：盈利税成本价记录

**User Story:** 作为协议，我需要准确记录每个钱包的 Token 平均成本价，以便在卖出时正确征收盈利税，且不被多钱包转账绕开。

#### Acceptance Criteria

1. WHEN 用户普通买入成功结算，THE Project SHALL 执行 `cost_basis[user] += USDC_in`、`balance[user] += token_out`，其中 `USDC_in` 为用户实际支付的含手续费 USDC 数量（以 USDC 最小单位的无符号整数表示），`token_out` 为本次买入铸造或释放给用户的 Token 数量（以 Token 最小单位的无符号整数表示）；IF 该加法会导致 `cost_basis[user]` 或 `balance[user]` 超过 `2^256 - 1`，THEN THE Project SHALL 回滚整笔交易并返回溢出错误指示。
2. WHEN 用户普通卖出且 `balance[user] > 0` 且 `0 < token_in ≤ balance[user]`，THE Project SHALL 按顺序执行：`cost_basis_portion = (cost_basis[user] × token_in) / balance[user]`（整数除法，向下取整）、`cost_basis[user] -= cost_basis_portion`、`balance[user] -= token_in`，其中 `token_in` 为用户本次卖出的 Token 数量。
3. IF 用户普通卖出时 `balance[user] = 0` 或 `token_in = 0` 或 `token_in > balance[user]`，THEN THE Project SHALL 回滚整笔交易并返回余额不足或参数非法错误指示，`cost_basis[user]` 与 `balance[user]` 保持原值不变。
4. WHEN 用户质押加仓成功结算，THE Project SHALL 只将用户实际支付的 USDC 中扣除加仓手续费的部分计入成本：执行 `cost_basis[user] += (user_pay − 加仓手续费)`、`balance[user] += N`，其中 `N` 为本次质押为用户新增的 Token 数量；`borrowed`（协议代垫 USDC 部分）和加仓手续费均不计入 `cost_basis[user]`。
5. WHEN Token 通过 BEP-20 `transfer` 或 `transferFrom` 从地址 A 成功转到地址 B 且 `A ≠ B` 且 `0 < amount ≤ balance[A]` 且 `balance[A] > 0`，THE Project SHALL 按顺序执行：`cost_basis_portion = (cost_basis[A] × amount) / balance[A]`（整数除法，向下取整）、`cost_basis[A] -= cost_basis_portion`、`balance[A] -= amount`、`balance[B] += amount`，且 `cost_basis[B]` 保持原值不变（新增部分按成本价 0 处理）。
6. IF Token 通过 BEP-20 `transfer` 或 `transferFrom` 调用时出现以下任一情况：`balance[A] = 0`、`amount = 0`、`amount > balance[A]`、`A = B`、或 `balance[B] += amount` 会导致 `balance[B]` 超过 `2^256 - 1`，THEN THE Project SHALL 回滚整笔交易并返回相应错误指示，`cost_basis[A]`、`cost_basis[B]`、`balance[A]`、`balance[B]` 保持原值不变。
7. WHEN 节点预售完成并向节点地址分配锁仓 Token，THE Project SHALL 将节点实际支付的 USDC 数量（以 USDC 最小单位的无符号整数表示）作为节点地址的初始 `cost_basis[节点地址]`，并将分配的 Token 数量累加至 `balance[节点地址]`。
8. IF `balance[user] = 0`，THEN THE Project SHALL 强制设置 `cost_basis[user] = 0`。
9. THE Project SHALL 在 BEP-20 Token 合约中不提供任何允许调用方在转账时同步写入或迁移 `cost_basis` 的外部或公开函数。

### Requirement 11：节点释放与主动锁定

**User Story:** 作为节点参与者（节点预售认购者或主动锁定者），我希望节点 Token 按统一规则线性释放为普通 Token，并希望任何持币人都能通过主动锁定加入节点治理体系。

#### Acceptance Criteria

1. WHEN 节点预售成功，THE Project SHALL 为每个节点地址初始化一个 `NodeInfo` 记录：`totalLocked = 该地址认购份数 × Node_Token_Unit`（多份认购合并为单一节点身份，单一释放时间线）、`unreleasedAmount = totalLocked`、`lockStartTime = 预售结束时刻`、`isPresaleNode = true`、`claimed = 0`。一个预售地址只对应一个 NodeInfo 记录，无论该地址认购了多少份。
2. WHEN 任意地址调用 `lock_node(amount)` 主动锁定 Token 成为节点，且满足 `balance[caller] ≥ amount` 且 `amount ≥ Node_Token_Unit` 且 `caller` 当前不持有节点身份（`unreleasedAmount == 0`），THE Project SHALL 执行：`balance[caller] -= amount`、`S_user_total -= amount`、`S_node += amount`、`R_cash` 不变、`Floor_Pool` 不变（S_user_total 释放的地板承诺被等量 S_node 接收，净变化为 0）、`cost_basis[caller]` 保持不变（锁定不视为转出）；并初始化 `NodeInfo[caller]`：`totalLocked = amount`、`unreleasedAmount = amount`、`lockStartTime = block.timestamp`、`isPresaleNode = false`、`claimed = 0`。
3. IF `lock_node(amount)` 调用时 `amount < Node_Token_Unit`，THEN THE Project SHALL 拒绝该请求并返回指示「锁定数量低于单节点门槛」的错误。
4. IF `lock_node(amount)` 调用时 `caller` 已持有节点身份（包括预售节点或主动锁定且未完全释放结束），THEN THE Project SHALL 拒绝该请求并返回指示「地址已是节点，需等待全部释放完成后才能再次锁定」的错误。
5. THE Project SHALL 对每个节点（无论预售或主动锁定）应用统一且按 Project 固化的 vesting 规则：自 `lockStartTime` 起 `node_vesting_cliff_duration` 为 cliff 期，期间不释放；从 cliff 结束到 `node_vesting_total_duration` 按秒线性释放，公式为 `floor(totalLocked × (elapsed − cliff) / (total − cliff))`；达到 total 后全部释放。生产式配置为 30 天 cliff、365 天 total；测试 Tier 可使用加速值。
6. WHILE 节点的 `unreleasedAmount > 0`，THE Project SHALL 允许该节点地址调用 `claim_unlocked()` 将已到期且未领取的部分从节点 Token 状态转为用户自由 Token 状态。
7. WHEN 节点地址调用 `claimUnlocked()` 且 `now ≥ lockStartTime + node_vesting_cliff_duration`，THE Project SHALL 按 Criterion 5 计算 `vested_total`；执行 `claim_amount = vested_total − claimed`、`S_node -= claim_amount`、`S_user_total += claim_amount`、`balance[caller] += claim_amount`、`unreleasedAmount = totalLocked − vested_total`、`claimed += claim_amount`。此调用不得外调 Alt_Token；可按任意频率调用，无需额外“释放频率”参数。
8. IF 节点地址调用 `claimUnlocked()` 时 `now < lockStartTime + node_vesting_cliff_duration`（仍在 cliff 期内）或计算出的 `claim_amount = 0`，THEN THE Project SHALL 拒绝该次调用、返回指示「无可领取数量」的错误、保持所有状态不变。
9. THE Project SHALL 在节点 Token 释放为用户自由 Token 后，允许该部分参与普通卖出、转账、质押加仓，完全等同普通 Token；释放后该部分 Token 不再计入 S_node、不再享有节点投票权与分润权。
10. THE Project SHALL 在节点 Token 释放为用户自由 Token 之前，物理上不将这部分 Token 计入节点地址的 BEP-20 `balance` 中——它们由 Project 合约统一托管在 `S_node` 状态变量中，不存在被用户卖出、转账、质押加仓的可能性。节点地址的 `balance` 仅在 `claim_unlocked()` 成功后增加。
11. THE Project SHALL 在节点释放操作（含 `claim_unlocked()` 的成功与失败路径）中保持 `S_total`、`Floor_Pool` 不变；S_redeemable 不变（因为释放只是从 S_node 移到 S_user_total，二者都属于 S_redeemable）。
12. THE Project SHALL 在 `lock_node()` 操作中保持 `S_total` 不变；`S_redeemable` 不变（因为锁定只是从 S_user_total 移到 S_node，二者都属于 S_redeemable）；`Floor_Pool` 不变（S_user_total 释放出的 `F × amount` 地板承诺被等量 S_node 接收，净变化为 0）。
13. THE Project SHALL 维护 `Voting_Power(addr) = NodeInfo[addr].unreleasedAmount`，作为治理投票权重。
14. THE Project SHALL 维护 `isFullNode(addr) = (NodeInfo[addr].unreleasedAmount ≥ Node_Token_Unit)`，作为提案权判定。
15. WHEN 某节点地址的 `unreleasedAmount` 降为 0，THE Project SHALL 停止向该地址分配后续节点手续费分润和盈利税分润；该地址可调用 `lock_node()` 再次锁定 Token 重新成为节点。
16. WHEN 节点地址调用 `claimAltToken()`，THE Project SHALL 按节点累计释放比例计算可领取 Alt_Token 并单独转账；该调用失败不得回滚已在其他交易中完成的稳定币退款或项目 Token 释放。

### Requirement 12：节点治理与 Timelock

**User Story:** 作为完全节点，我希望发起、参与和执行治理提案，以便在协议长期运行中调整经济参数；同时治理过程必须受高门槛和时间锁约束，防止恶意操纵。

#### Acceptance Criteria

1. THE Project SHALL 只允许以下 `paramId`：`4/5/6` 分别修改手续费 floor/issuer/platform bps；`7/8/9` 分别修改盈利税 floor/issuer/platform bps；node 均派生为 `10000-floor-issuer-platform`；`10/11` 在 Graduated 状态修改 LP 创作者/平台 bps 并由节点承接剩余值；`12` 修改棘轮阈值。`1-3` 与其他 id 均 SHALL 以 `InvalidProposal` 拒绝。买/卖手续费率、盈利税率、F 和曲线参数仍不属于项目治理。
2. THE Project SHALL 强制：param 4-9 调整后对应四向分配合计 `10000` 且 node 不得为负；fee 的 4-6 还必须保证按非地板 node/issuer/platform 归一化出的毕业 LP 分配满足创作者加平台至少 10%；param 10/11 三向合计 100% 且创作者加平台至少 10%；param 12 绝对范围 100..2000 bps。
3. THE Project SHALL 限制单次治理参数调整幅度相对于当前值的变化率绝对值不超过 20%（当前值为 0 时以对应硬上限的 1% 作为基准）；对 param 4-9，既校验调用方直接调整的目标 share，也校验自动派生的 node share，任一变化超限都 SHALL 以 `AdjustmentTooLarge` 拒绝。
4. THE Project SHALL 仅允许完全节点（`isFullNode(msg.sender) == true`）调用 `createProposal(参数标识, 新值)` 发起提案；IF 调用方不是完全节点，THEN THE Project SHALL 拒绝该提案并返回指示「仅完全节点可发起提案」的错误。
5. WHEN `createProposal()` 成功，THE Project SHALL 同时记录 `snapshotTotalVotingPower = Σ NodeInfo[*].unreleasedAmount` 与当前节点资格世代 `snapshotNodeEpoch`，并创建提案及发出 `ProposalCreated` 事件。
6. WHILE 提案处于投票期，只有在 `snapshotNodeEpoch` 时已经存在的节点仓位可以参与；个人投票权取投票时该仓位的当前 `unreleasedAmount`，重新投票以最新权重和选择覆盖旧票。
7. IF 地址当前投票权为 0，或其节点仓位是在提案创建后新增/重新锁定，THEN THE Project SHALL 拒绝该提案投票；该仓位只能参与后续提案。
8. WHEN `block.timestamp ≥ voteEndTime`，THE Project SHALL 标记该提案为投票期结束；任何地址可调用 `tallyVotes(proposal_id)` 进行计票：IF `yesVotes ≥ snapshotTotalVotingPower × 51%`，THEN 标记 `status = passed` 并记录 `queuedTime = block.timestamp`；ELSE 标记 `status = rejected`。
9. WHEN 提案状态为 passed 且 `block.timestamp>=queuedTime+governanceTimelock`，THE Project SHALL 允许任意地址调用 `executeProposal(proposalId)`，重新校验参数后写入并发出 `ProposalExecuted`；param 12 还 SHALL 发出 `RatchetThresholdUpdated`。
10. IF 调用 `executeProposal()` 时提案未通过、已执行、Timelock 未到或参数按当前状态已不合法，THEN SHALL 拒绝并保持目标参数不变。
11. WHEN `executeProposal()` 成功，THE Project SHALL 在该交易 commit 后立即对后续适用操作使用新参数。
12. THE Project SHALL 不设置任何 Guardian、紧急暂停或人工冻结机制。一旦 `ProjectState` 进入 `trading`，协议完全自主运行，任何角色 SHALL 不得暂停、冻结或停止协议的核心操作。

### Requirement 13：核心不变式

**User Story:** 作为协议，我需要在每一笔操作后校验一组强不变式，以便在任何异常路径下立即回滚交易，保证账目安全。

#### Acceptance Criteria

1. THE Project SHALL 只通过可负担的自动棘轮上调 F，任何状态路径不得降低已存储的 F。
2. WHEN 核心写路径提交前，THE Project SHALL 断言 `Floor_Pool + totalPledgeDebt >= F × S_total / 1e18`（`InvariantViolation(2)`）；覆盖对象是完整供应量，质押债权作为地板资产计入。
3. THE Project SHALL 断言 `R_cash + totalPledgeDebt >= effectiveAreaBetween(0,S_total,F)`（`InvariantViolation(3)`），以现金加应收本金覆盖当前有效地板下的完整曲线负债。
4. THE Project SHALL 断言提交态 `Floor_Pool<=R_cash`（`InvariantViolation(4)`）。旧的 `0.20×F×S_redeemable+S_redeemable`、随供应增长的 dust 容差 SHALL 完全删除。sell 后如出现 excess，只能在独立证明 I2/I3 后把 excess 从地板记账重分类至 Market_Pool、设置 `Floor_Pool=R_cash` 并发出 `FloorPoolReconciled`。该路径没有任何数值 dust tolerance；任一证明失败即回滚，提交态必须严格满足 I4。
5. THE Project SHALL 维护 `S_user_total` 并断言 `S_total == S_user_total + S_node + S_pledged`（`InvariantViolation(5)`），以常数时间完成，禁止遍历用户。
6. `S_redeemable=S_total-S_pledged` 只作为可派生展示值，不是 Curve V2 地板/偿付公式的分母，也不需要独立存储槽。
7. WHEN 一笔写操作执行至状态提交前，THE Project SHALL 断言 `S_pledged ≤ S_total × 70%`。
8. IF 第 2、3、4、5、7 条中任一强不变式在写操作结束时不成立，THEN THE Project SHALL revert 整笔交易、回滚本次交易内全部状态修改，并返回对应编号。
9. THE Project SHALL 不依赖任何"违反不变式但允许交易完成"的降级路径——EVM 中 revert 是原子的，回滚机制在合约层面不可绕过；任何检测到不变式违反的写操作都将被 revert，调用方收到错误响应。
10. WHEN 核心不变式被检测为不成立，THE Project SHALL 以 `InvariantViolation(uint8 invariantId)` 回滚并在 revert data 中返回具体编号。由于 EVM revert 会回滚本次日志，off-chain 监控 SHALL 使用交易哈希、receipt 状态、revert data 或 trace 定位失败。
11. Alt_Token 余额 SHALL 不出现在第 1–7 条核心不变式或任何稳定币/项目 Token 写路径中。`claimAltToken()` 可对本次实际托管扣减做局部校验并在异常时回滚自身，但不得把任意 Alt_Token 的 `balanceOf()` 可用性提升为核心生命周期前提。

### Requirement 14：规模档位测算输出

**User Story:** 作为 Issuer 与用户，我希望在项目创建前看到项目从实际开盘供应推进到 Curve V2 派生 shoulder 终点 x2 与固定 5× 价格锚点 x3 所需的稳定币、地板池和市场池，以便量化启动可行性。

#### Acceptance Criteria

1. THE Platform SHALL 对每个 Scale_Tier 提供链下测算工具，并输出：节点数量/价格/募集总额、开盘 S_total、派生 `x2` 及 `P(x2)`、从开盘到 x2 的净曲线资金、`x3=S_ref=300,000,000`、`P(x3)=5×F_open`、从开盘到 x3 的净曲线资金、x3 时市值/F/Floor_Pool/Market_Pool/F/P，以及质押情景的外部现金需求。x2 是 `rho` 派生的 shoulder 终点，既不是 2× 价格点也不是 `2×S_open`；x3 是 5× 价格锚点，不得继续展示旧 10× 锚点。
2. IF 任一必需输入参数（Scale_Tier、曲线参数、节点数量、单节点金额、`max_nodes_per_address`）缺失或超出已定义的合法范围，或节点数量与单节点金额的稳定币最小单位整数乘积不严格等于 `30,000 × stableUnit`，THEN THE Platform SHALL 拒绝生成测算结果，并返回错误指示说明缺失或越界的具体字段，不输出部分结果。
3. WHEN Issuer 在项目创建向导中提交项目创建请求，THE Platform SHALL 在提交页面展示该 Scale_Tier 的完整测算结果，并要求 Issuer 显式勾选"已阅读测算结果"确认项，未勾选时提交按钮保持不可用状态。
4. THE Platform SHALL 保证链下测算与链上 CurveTable 使用相同 V2 参数链、513 点表和整数取整规则，并覆盖全部合法节点组合。不得从 `S_open` 派生 x2/x3，不得保留 `P(2×S_open)=2×F_open` 或 `P(10×S_open)=10×F_open` 断言；链下应从最终 manifest 的 CurveTable commitments 绑定同一表。
5. IF 链下测算结果与链上 Curve_Table 在同一组输入参数下产生的任一字段相对偏差超过 0.1%，THEN THE Platform SHALL 阻止使用该测算结果创建项目，并返回错误指示说明偏差超限的字段及其双方数值。

### Requirement 15：链上数值与取整规则

**User Story:** 作为合约开发者，我需要一套明确的定点数精度与取整规则，以便所有 Token、USDC、价格、面积计算在 EVM 整数运算下无漂移。

#### Acceptance Criteria

1. MVP 通用稳定币接口支持 `6 <= decimals() <= 18`、非 rebase、无转账税、转入转出均精确到账的标准 ERC-20/BEP-20 稳定币。Platform 部署时 SHALL 校验代码并固化 `stableDecimals/stableUnit`；Project 再次验证，每次转入/转出比较双方实际余额差。Standard Production Curve V2 在低于 6 位精度时无法稳定复现 513 点 tanh shoulder 与 `floorAllocationBps=3482`，因此部署与生成器均 SHALL 拒绝；稳定币精度变化时必须重新生成 curve commitments。
2. THE Project SHALL 将所有 Token 金额以最小单位（18 位小数）无符号整数存储，取值范围为 0 到 2^256−1 最小单位。
3. THE Project SHALL 将 `F` 与 `P_eff(S)` 表示为“稳定币最小单位 / 1 枚完整 Token”的非负整数，最小价格步长为 `10^(-stableDecimals)` 稳定币/Token；面积计算再按 Token 的 18 位最小单位缩放。Curve_Table、Project、链下报价与生成器 SHALL 使用同一计价单位，不得把 6 位测试稳定币的原始价格整数直接复用于不同精度的生产稳定币；任意合法 S 下结果不得溢出 uint256。
4. WHEN 计算买入成本 `buyCost`，THE Project SHALL 对最小单位整数结果使用向上取整（ceil），使 `buyCost` 不小于真实数学值。
5. WHEN 计算卖出收入 `sellReturn`，THE Project SHALL 对最小单位整数结果使用向下取整（floor），使 `sellReturn` 不大于真实数学值。
6. WHEN 计算手续费或盈利税金额，THE Project SHALL 对用户应得部分使用向下取整（floor）、对协议应收部分使用向上取整（ceil），并保证用户部分与协议部分之和等于税前总额。
7. WHEN 自动棘轮检查时，THE Project SHALL 计算 `F_candidate=floor((Floor_Pool+totalPledgeDebt)×1e18/S_total)`，并仅在达到当前 `ratchetThresholdBps` 且完整曲线偿付可负担时更新；默认阈值 200 bps，治理 param 12 可按规则修改。
8. IF 任意取整后的中间或最终数值会导致 uint256 溢出、除零或 `sellReturn` 超过当前储备，THEN THE Project SHALL 回滚该笔交易并返回指示溢出、除零或储备不足的错误。
9. THE Project SHALL 在 CI 中运行 `avm_fixed_point_boundary_check` 类型的边界测试，覆盖极小额（1 最小单位）、极大额（接近 uint256 上限的合法值）、分段边界（各价格分段的首末点）、买卖回环（连续买入后立即卖出同等数量）、以及随机供应量反解（随机 S 下验证正反解一致），且在买卖回环下用户最终 USDC 不大于初始 USDC。

### Requirement 16：毕业条件与触发

**User Story:** 作为 Issuer，当项目满足毕业条件时，我需要发起不可逆的毕业公告；公告期结束后任何地址都可以完成从曲线模式到 AMM 模式的迁移，以兼顾项目方控制权与协议活性。

#### Acceptance Criteria

1. THE Project SHALL 维护可配置窗口内的滚动交易量（主网默认 30 天）：普通买入计 `cashIn`，卖出计 `grossReturn`，质押买入计 `curveCost`。时间桶大小 SHALL 向上取整或强制窗口可整除，确保非 30 倍数窗口不会覆盖仍有效的桶。
2. THE Project SHALL 在每笔交易时计算 `turnover_rate = volume_30d / (S_total × P)`（30 天换手率，P 为当前曲线价格）。
3. THE Project SHALL 要求 `ProjectState == trading` 且项目进入 trading 状态后已运行至少 180 天（6 个月），才有资格进入毕业检查。
4. WHEN `turnover_rate < 10%` 且满足 Criterion 3 的资格条件，THE Project SHALL 仅允许创建时永久固化的 Issuer 调用 `triggerGraduation()`；任何其他地址调用 SHALL 以 `Unauthorized` 拒绝，且不得改变项目状态。
5. WHEN `triggerGraduation()` 被 Issuer 成功调用，THE Project SHALL 将 `ProjectState` 从 `trading` 转为 `graduating`，记录 `graduation_announce_time = block.timestamp`，并发出 `GraduationAnnounced` 链上事件；事件的 `caller` SHALL 等于永久固化的 Issuer。
6. WHILE `ProjectState == graduating`，THE Project SHALL 禁止买入和卖出操作，仅允许用户支付 unlock_cost 赎回质押 Token（解除质押）；IF 用户尝试买入或卖出，THEN THE Project SHALL 拒绝并返回指示"毕业预告期内仅允许赎回质押"的错误。
7. WHEN `block.timestamp ≥ graduation_announce_time + graduation_notice` 且 `ProjectState == graduating`，THE Project SHALL 允许任何地址调用 `executeGraduation()` 函数以执行毕业迁移；`executeGraduation()` SHALL 保持 permissionless，不要求调用者为 Issuer，以避免公告后因 Issuer 离线而永久阻断迁移（生产默认 `graduation_notice = 7 天`）。
8. WHEN `triggerGraduation()` 被成功调用并进入 `graduating` 状态，毕业流程不可逆转，THE Project SHALL 不提供任何取消毕业的机制。

### Requirement 17：AMM 流动性迁移

**User Story:** 作为协议，毕业执行时我需要将协议储备迁移到目标 V4/Infinity CLAMM 的单边稳定币流动性池，以便持有者在 AMM 上获得退出流动性。

#### Acceptance Criteria

1. WHEN `executeGraduation()` 被调用且条件满足，THE Project SHALL 在单一原子交易内 burn 全部 `S_pledged`、将全局质押供应与债务归零，并使统一查询 `pledgePosition(address)` 对所有用户在 O(1) 时间逻辑返回 `(0, 0, 0)`；禁止为逐用户物理清零而遍历地址。随后记录毕业价格并转为 `graduated`。
2. WHEN 毕业执行，THE Project SHALL 使用 PancakeSwap Infinity CLAMM 的官方 TickMath/LiquidityAmounts 等价整数公式创建 Token/稳定币池，初始化价格为 `P_graduation`，并选择位于当前价格单侧的 tick 区间注入稳定币。
3. THE Project SHALL 使用自定义 Hook 地址创建池子，确保该池子唯一且不可被第三方抢先创建。
4. WHEN 毕业执行完成，THE Project SHALL 停止接受曲线模式的买入、卖出、质押加仓、解除质押操作（解除质押已无对象，因 S_pledged 在毕业时全部 burn）；所有后续 Token 二级交易通过 Uniswap V4 池子进行。THE Project SHALL 继续允许 `lock_node()`、`claim_unlocked()`、`claim_fees()`、`claim_taxes()`、`collectAndDistribute()` 调用；毕业后的 `lock_node()` 会计跳过 Floor_Pool 相关步骤（毕业后 Floor_Pool 已不存在），仅执行 `balance[caller] −= amount`、`S_user_total −= amount`、`S_node += amount`、初始化 NodeInfo 并起算 vesting。
5. THE Project SHALL 将 LP 仓位 NFT 永久锁定在协议合约内，任何角色 SHALL 不得移除或减少该 LP 仓位的流动性。
6. THE Project SHALL 通过自定义 Hook 的 `beforeRemoveLiquidity` 钩子拒绝任何移除流动性的请求。
7. WHEN 毕业执行完成，S_node 中尚未释放的节点 Token SHALL 继续按原计划线性释放，释放后的 Token 可在 AMM 上自由交易。
8. WHEN 毕业执行完成，未领取的节点/发行人/平台分润 USDC SHALL 保留在协议合约中，对应地址可继续调用领取接口提取；Platform_Multisig 可通过 Requirement 9.12 的聚合入口跨 Project 批量提取平台部分。
9. THE Project SHALL 在毕业执行完成后发出 `GraduationExecuted` 链上事件，事件负载包含 `P_graduation`、`R_cash_migrated`、`S_pledged_burned`、`AMM_pool_id`。
10. Adapter SHALL 部署在给定 tick 区间与 `R_cash` 下可表示的最大流动性；因 CL 整数舍入不可使用的稳定币 dust SHALL 显式记录，并在下一次 `collectAndDistribute()` 时作为稳定币收入返还 Project，不得因固定 1 wei 阈值永久阻断毕业。

### Requirement 18：毕业后 LP 手续费分配

**User Story:** 作为协议，毕业后 AMM 池子产生的 LP 手续费需要在节点、创作者、平台之间分配，并通过 Token 直接 burn 让所有持有者间接受益。

#### Acceptance Criteria

1. THE Project SHALL 允许任何地址调用 `collectAndDistribute()` 函数，从 Uniswap V4 PositionManager 中 collect 协议 LP 仓位累积的手续费（USDC + Token 两种资产）；THE Project SHALL 不限制调用频率，任何人可在任意时刻调用。
2. IF `collectAndDistribute()` 被调用时 collect 到的 USDC 与 Token 均为 0，THEN THE Project SHALL 跳过分配，不产生任何状态变更。
3. WHEN collect 到的 Token 数量 > 0，THE Project SHALL 将该 Token 全额直接 burn（减少 Token 总供应量），不分配给任何角色。
4. WHEN collect 到的 USDC 数量 > 0，THE Project SHALL 按 `毕业后 LP 手续费三向分配比例`（`节点部分` / `创作者部分` / `平台部分`，三者之和 = 100%）拆分该 USDC：(a) `节点部分` 按各节点地址当前 `unreleasedAmount` 权重累加进各节点的 `claimable_fees`（与毕业前节点分润同一记账与领取口径）；(b) `创作者部分` 累加进 issuer 的 `claimable_fees`；(c) `平台部分` 累加进 `platform_payout_addr`（Platform_Multisig）的 `claimable_fees`；三部分之和与 USDC 总额的偏差不超过 1 最小 USDC 单位（取整尾差归入 `平台部分`）。
5. WHEN 毕业触发时，THE Project SHALL 丢弃当时手续费的 floor share，将当时实际的 node/issuer/platform 在其非地板总额内归一化为 LP 节点/创作者/平台比例。默认 `6000/2000/1000/1000` 中的非地板 `2000/1000/1000` 精确派生为 `5000/2500/2500`（50%/25%/25%）；若治理 param 4-6 在毕业前已改变 fee 四向分配，则使用触发时实际值。
6. THE `毕业后 LP 手续费三向分配比例` SHALL 可由节点治理（Requirement 12）调整；调整须同时满足：三部分之和 = 100%、每部分 ≥ 0、`创作者部分 + 平台部分 ≥ 10%`（防止节点治理将创作者与平台归零）、单次调整幅度 ≤ 20%（与 Requirement 12 一致）。IF 提案目标比例违反任一约束，THEN THE Project SHALL 拒绝执行并保持当前比例不变。
7. IF `collectAndDistribute()` 分配时全体节点 `Σ unreleasedAmount = 0`（无任何活跃节点），THEN THE Project SHALL 将该次 `节点部分` 全额并入 `平台部分`（累加进 Platform_Multisig 的 `claimable_fees`）。NOTE：此为极窄窗口的兜底；任何人可先调用 `lock_node()` 成为节点再调用 `collectAndDistribute()` 以捕获节点部分。
8. THE 节点地址、issuer、平台 SHALL 通过与毕业前相同的 `claim_fees()` 接口领取毕业后累积的 `claimable_fees`；毕业前后机制完全一致。Platform_Multisig 可通过 Requirement 9.12 的聚合入口批量调用多个 Project 的该接口。
9. THE Project SHALL 在每次 `collectAndDistribute()` 成功分配后发出 `LPFeeDistributed` 事件，负载包含：burned Token 数量、分配 USDC 总额、节点部分、创作者部分、平台部分。
