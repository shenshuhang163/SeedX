# SeedX Curve V2 合约交接说明（VERIFIED LIVE）

> 状态：**VERIFIED LIVE / ETHEREUM SEPOLIA**
> 日期：2026-08-22
> 适用范围：Curve V2 合约源码、Tier 四向分配策略、Project 分配治理与前后端对接。
> 权威 manifest：`deployments/sepolia.json`；protocol version：`seedx_sepolia_20260822_d2e90b84`；deployment start block：`11541453`。
> source bundle hash：`0xd2e90b847b9edeee7322eef2e9a84958ae14ff39e11b63acf00757328e5c067f`。

## 1. 最终业务口径

本交接以以下规则为唯一口径。其他文档、ABI、地址或 verifier 结果与本表冲突时，以本次 manifest、同一 source bundle 生成的 ABI 和本表为准。

| 项目 | Curve V2 规则 |
| --- | --- |
| 生产曲线 | `seedx-derived-endpoint-normalized-tanh-v2`，目标价差为 `P(x3) = 5 × F_open` |
| CurveTable | 必须是 finalized、Registry 已登记且**恰好 513 点**的生产表 |
| 曲线地板分配 `theta` | 从 CurveTable 面积链上派生，canonical V2 表按 round-half-up 得到**精确 `3482 bps`** |
| 地板棘轮 | 默认阈值 `200 bps = 2%`；治理 `paramId=12` 可调 |
| Tier 交易费率 | 默认买入 `3%`、卖出 `5%`、盈利税 `20%`；仅 `platformAdmin` 按 Tier 配置，只冻结到之后创建的新 Project |
| Tier 四向分配 | `platformAdmin` 按 Tier 配置；fallback `floor/node/issuer/platform=6000/2000/1000/1000`；同一初始值应用于 fee/tax；只影响未来 Project |
| 创建分配字段 | fee/tax 的 legacy node/issuer 各自传 `0/0` 表示接受 Tier policy；非零值必须与当前 policy 完全一致，不再由创建者配置 |
| Project 分配治理 | fee 使用 `4/5/6`，tax 使用 `7/8/9` 调整 floor/issuer/platform，node 为剩余值；两套创建后独立治理 |
| 默认毕业后 LP | 节点 `5000`、创作者 `2500`、平台 `2500`，即 `50% / 25% / 25%` |
| 单笔交易限制 | 不存在现金上限、最大买入额或按交易前 Supply 比例限制；真实余额、授权、状态、最小买入、曲线定义域、滑点和偿付约束仍生效 |
| 节点规则 | `nodeCount × nodePrice == 30,000 × stableUnit`；Tier 的 min/default/max 与 `maxNodesPerAddress` 规则保留 |

## 2. Curve V2 与 `theta=3482`

Curve V2 不再把 `x2` 硬编码为 `2 × x1`，也不再把 main 段强制为零截距。参数由同一条确定性设计链派生：

```text
x1   = 30,000,000 Token
x3   = S_ref = 300,000,000 Token
span = P(x3) / F_open = 5
rho  = m2 / m1 = 96 / 170
lambda = sqrt(1 / (1 - rho))
x2   = lambda × x1
```

对于 18 位项目 Token，生成器得到：

```text
x2 = 45,470,513.165870116091000250 Token
c0 = (x1 + x2) / 2
P(x3) = 0.005 stable / Token（F_open = 0.001 时）
```

`x2` 是由 `rho` 和 treasury 设计约束派生的 shoulder 终点，不是“2 倍价格点”，也不是 `2 × S_open`。`x3` 是 5 倍价格锚点；main 段在 `x3` 后继续线性外推，没有业务硬上限，仅受 `uint256` 和报价数学定义域约束。

生产表仍为 513 点：`0`、`x1`、510 个 shoulder 间隔终点、`x3`，链上使用分段线性积分与最后一段 tail 外推。本版只接受 `6 <= stableDecimals <= 18`；低于 6 位时 shoulder 价格量化和 `floorAllocationBps=3482` 均无法稳定复现。当前 Sepolia 使用 6 位 `USDGTest`，对应 `paramsHash=0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a`、`pointsHash=0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62`。生产稳定币精度变化时必须重新生成 commitments，不能复用这两个 Sepolia hash。

Project 初始化时从实际 CurveTable 计算：

```text
thetaBps = roundHalfUp(
  F_open × x3 × 10,000 / effectiveAreaBetween(0, x3, F_open)
)
```

canonical Curve V2 表的结果必须是 `3482`，不是 `3481`。实现使用余数与 `ceil(totalArea / 2)` 判定 half-up；不得用浮点数、向下取整或文档手算替代链上结果。

普通买入和质押买入的曲线侧地板贡献为：

```text
max(curveSideCash × 3482 / 10,000,
    floorCommitmentAfter - floorCommitmentBefore)
```

这里的 `3482 bps` 是**净曲线资金的几何分配比例**；手续费/盈利税的 floor share 来自 Project 当前四向 policy（fallback 为 `6000 bps`），两者不能混写。

## 3. 全供应量、债权与核心不变式

Curve V2 以完整 Token Supply 和质押债权共同记账。`totalPledgeDebt` 是 Project 对全部未偿还质押本金的聚合债权。

每条需要核心校验的路径必须保持：

```text
I5: totalSupply == supplyUserTotal + supplyNode + supplyPledged

I2: floorPool + totalPledgeDebt
    >= floorPrice × totalSupply / 1e18

I4: floorPool <= reserveCash

I3: reserveCash + totalPledgeDebt
    >= effectiveAreaBetween(0, totalSupply, floorPrice)

I7: supplyPledged <= 70% × totalSupply
```

质押时从现金地板池释放的 `borrowed` 同额记入 `totalPledgeDebt`；解除质押时用户归还本金，`reserveCash` 与 `floorPool` 同额增加、`totalPledgeDebt` 同额减少。资产从“应收债权”转换回现金，不需要等待额外 buffer，也不应被旧的 `A(S_total) - F × S_pledged` 口径阻断。

旧的 supply-proportional/unbounded dust 容差已经删除。Curve V2 不再使用类似下面的上界来放行不平衡状态：

```text
floorPool - F × S_redeemable
  < 20% × F × S_redeemable + S_redeemable
```

替代规则是量纲一致且有明确边界的 `floorPool <= reserveCash`，同时由 I2/I3 校验地板覆盖和全曲线偿付。

CurveTable 分段方向舍入与 ratchet price tick 余数在 sell 后仍可能使现金地板记账值暂时高于实际现金。实现不把该差值作为“允许违反不变式的 dust”，而是只提供一个显式 reconciliation：

```text
excess = floorPool - reserveCash
prove reserveCash + totalPledgeDebt >= full curve liability
replacementFloorPool = reserveCash
prove replacementFloorPool + totalPledgeDebt >= floorPrice × supplyAfter
floorPool = reserveCash
emit FloorPoolReconciled(excess)
```

任一偿付证明失败都必须按 I2/I3 回滚；两项证明均通过后才可把 excess 从 Floor_Pool 重分类至 Market_Pool，且夹紧后的提交态严格满足 I4。该路径没有 point-count、交易次数或任何固定数值 dust tolerance；最终 verifier 必须校验事件、证明条件和提交态，而不是恢复旧的 supply-proportional dust 公式。

节点 `1e36` 分润累计器的有限取整余数、LP 分配尾差、CL 仓位的可回收取整余量仍是各自独立的精度机制；它们也不是被删除的“无界不变式 dust 容差”。

## 4. 2% 棘轮与治理 `paramId=12`

棘轮候选值使用全供应量与债权：

```text
candidate = (floorPool + totalPledgeDebt) × 1e18 / totalSupply
threshold = floorPrice × (10,000 + ratchetThresholdBps) / 10,000
```

- Project 初始化默认 `ratchetThresholdBps = 200`，即 2%。
- candidate 未达到 threshold 时不更新。
- candidate 达标但会破坏 I3 偿付覆盖时，交易本身不应被旧候选值卡死；Project 发出 `FloorRatchetSkipped` 并保留当前地板，后续交易继续累积并重试。
- candidate 可负担时更新 `floorPrice/currentPrice` 并发出 `FloorRatchet`。
- 没有任何角色可直接设置 `floorPrice`。
- `paramId=12` 只调整触发阈值，合法绝对范围为 `100..2000 bps`，仍受单次相对当前值最多 20% 的治理调整限制；成功执行发出 `RatchetThresholdUpdated` 和 `ProposalExecuted`。

## 5. 平台 Tier 费率与项目分配

### 5.1 Tier 交易费率

`buyFeeRate`、`sellFeeRate`、`profitTaxRate` 从 `CreateProjectParams` 删除。`platformAdmin` 使用：

```solidity
setTierEconomicPolicy(
    bytes32 scaleTier,
    uint256 buyFeeRate,
    uint256 sellFeeRate,
    uint256 profitTaxRate
)
```

若该 Tier 尚未写入显式 policy，`tierEconomicPolicy(scaleTier)` 返回默认 `30000 / 50000 / 200000`（分母 `1e6`，对应 3% / 5% / 20%）。更新 policy 会递增 `scaleTierVersion` 并发出 `TierEconomicPolicyUpdated` 与 `ScaleTierVersionUpdated`。

Project 创建时复制并永久固化当时的 Tier policy；管理员后续修改只影响之后创建的 Project，不追溯修改存量 Project。前后端必须读取 policy 和最新 `scaleTierVersion`，不能把默认值当作永不变化的全局常量。当前 Sepolia Tier 为 version `3`：scale 配置后为 `1`，economic policy 后为 `2`，distribution policy 后为 `3`。

### 5.2 fee/tax 四向分配

`platformAdmin` 使用以下 Tier 级接口配置未来 Project 的初始四向分配：

```solidity
setTierDistributionPolicy(
    bytes32 scaleTier,
    uint16 floorBps,
    uint16 nodeBps,
    uint16 issuerBps,
    uint16 platformBps
)
```

`tierDistributionPolicy(scaleTier)` 返回当前实际 policy。未显式配置时返回：

```text
floor/node/issuer/platform = 6000/2000/1000/1000
```

设置时四项必须精确合计 `10000`，非地板总额必须大于 0，且归一化后的 LP creator+platform 至少为 10%。更新会递增 `scaleTierVersion`，发出 `TierDistributionPolicyUpdated` 和 `ScaleTierVersionUpdated`，并且只影响之后创建的新 Project。创建时同一组 Tier policy 同时复制成 fee 与 tax 的初始四向值；存量 Project 不被管理员追溯修改。

`CreateProjectParams` 继续保留 fee/tax 各自的 `nodeBps/issuerBps`，但仅作为 policy 确认字段。每一组 `0/0` 都表示接受当前 Tier policy；任何非零组合必须与当前 Tier 的 node/issuer 完全一致，否则回滚。实际写入的 floor/node/issuer/platform 全部来自 Tier policy。

为保持旧 getter ABI，Platform 仍公开 `FIXED_FLOOR_BPS()` 与 `FIXED_PLATFORM_BPS()`；名称中的 `FIXED` 是历史兼容，返回值现在只代表 fallback 默认 `6000/1000`。任何 UI、后端或脚本都必须以 `tierDistributionPolicy(scaleTier)` 为实际值来源。

### 5.3 治理参数白名单

| paramId | 含义 | Curve V2 行为 |
| ---: | --- | --- |
| 1-3 | 买入费/卖出费/盈利税率 | 禁用，`InvalidProposal`；费率仍仅由 Platform Tier policy 决定新项目初值 |
| 4 | 手续费 floor bps | 允许；node 派生为四向总额的剩余值 |
| 5 | 手续费 issuer bps | 允许；node 派生为四向总额的剩余值 |
| 6 | 手续费 platform bps | 允许；node 派生为四向总额的剩余值 |
| 7 | 盈利税 floor bps | 允许；node 派生为四向总额的剩余值 |
| 8 | 盈利税 issuer bps | 允许；node 派生为四向总额的剩余值 |
| 9 | 盈利税 platform bps | 允许；node 派生为四向总额的剩余值 |
| 10 | 毕业后 LP 创作者 bps | 保持原行为，仅 Graduated 状态可改，节点为剩余值 |
| 11 | 毕业后 LP 平台 bps | 保持原行为，仅 Graduated 状态可改，节点为剩余值 |
| 12 | 棘轮阈值 bps | 保持治理入口；默认 200，绝对范围 100..2000 |

`paramId=4-12` 的合法路径都保留既有单次调整不超过当前值 20% 的限制。对 `4-9`，合约同时校验直接目标 share 和自动派生 node share 的变化幅度；任一超限都回滚。fee 的 `4-6` 还必须保持可派生合法毕业 LP；fee 与 tax 在创建后分别治理、互不自动同步。前端不得展示或提交 `1-3`。

### 5.4 默认 LP 三向比例

毕业触发时丢弃手续费的地板部分，将 `node/issuer/platform` 在非地板总额内归一化：

```text
nonFloor = 2000 + 1000 + 1000 = 4000
LP node     = 2000 / 4000 = 50%
LP creator  = 1000 / 4000 = 25%
LP platform = 1000 / 4000 = 25%
```

因此 fallback 默认值仍为 `5000/2500/2500`。若 Tier 初始 policy 或毕业前 `paramId=4-6` 已改变手续费四向分配，毕业触发时丢弃当时实际 fee floor，并按当时实际 node/issuer/platform 重新归一化；毕业后由 `paramId=10/11` 管理 LP 创作者/平台值，节点为剩余值。

## 6. 节点与交易边界保持不变

- `nodeRaiseTarget = 30,000 × stableUnit`。
- 创建时严格要求 `nodeCount × nodePrice == nodeRaiseTarget`，无近似容差。
- Tier 的 `minNodeCount/defaultNodeCount/maxNodeCount` 与价格 min/default/max 仍由 `setScaleTier` 管理；`nodeCount=0` 或 `nodePrice=0` 使用 Tier 默认值。
- `1 <= maxNodesPerAddress <= nodeCount`，创建后永久固化；`subscribeNode` 按 `nodeSoldBy[user] + amount` 检查。
- 单次 `subscribeNode(amount)` 的既有 `1..100` 限制保留。
- 普通 buy/sell/pledgeBuy 没有 `maxSingleBuy`、`maxSingleTradeBps` 或 Supply 百分比上限；不能把节点上限错误套用到交易额度。

## 7. 前后端必须同步的 ABI

### 7.1 `SeedXPlatform.CreateProjectParams`

必须按最终 ABI 的真实 tuple 顺序编码：

```text
tokenName
tokenSymbol
scaleTier
nodeCount
nodePrice
maxNodesPerAddress
altToken
altTokenPerNode
minSingleBuy
feeNodeBps
feeIssuerBps
taxNodeBps
taxIssuerBps
maxCreationFee
expectedTierVersion
deadline
```

相对上一版 `20260821`，本次 tuple 顺序与 `createProject` selector 不变。四个 node/issuer 字段的新语义是 policy 确认：每组 `0/0` 接受当前 Tier policy，非零值必须完全匹配。已删除的旧字段仍不得恢复：`buyFeeRate`、`sellFeeRate`、`profitTaxRate`、`feeFloorBps`、`feePlatformBps`、`taxFloorBps`、`taxPlatformBps`。

### 7.2 新增/重要 Platform 接口

- `setTierEconomicPolicy(bytes32,uint256,uint256,uint256)`：仅 `platformAdmin`。
- `tierEconomicPolicy(bytes32) returns (buyFeeRate,sellFeeRate,profitTaxRate)`。
- `setTierDistributionPolicy(bytes32,uint16,uint16,uint16,uint16)`：仅 `platformAdmin`。
- `tierDistributionPolicy(bytes32) returns (floorBps,nodeBps,issuerBps,platformBps)`。
- 常量 getter：`DEFAULT_BUY_FEE_RATE`、`DEFAULT_SELL_FEE_RATE`、`DEFAULT_PROFIT_TAX_RATE`、`FIXED_FLOOR_BPS`、`FIXED_PLATFORM_BPS`、`FLEXIBLE_SPLIT_BPS`、`DEFAULT_NODE_BPS`、`DEFAULT_ISSUER_BPS`、`PRODUCTION_CURVE_POINT_COUNT`。其中 legacy `FIXED_*` 只表示 distribution fallback 默认，不是当前 Tier 实际值。
- 事件：`TierEconomicPolicyUpdated`、`TierDistributionPolicyUpdated`；两种更新都同时发出 `ScaleTierVersionUpdated`。

### 7.3 新增/重要 Project 读取与事件

- `floorAllocationBps()`：canonical V2 项目必须返回 `3482`。
- `ratchetThresholdBps()`：初始返回 `200`，治理后读取实际值。
- `totalPledgeDebt()`：全项目未偿还质押本金。
- fee：`feeFloorBps()` / `feeNodeBps()` / `feeIssuerBps()` / `feePlatformBps()`。
- tax：`taxPolicy() returns (floorBps,nodeBps,issuerBps,platformBps)`。
- 事件：`FloorRatchet`、`FloorRatchetSkipped`、`RatchetThresholdUpdated`、`FloorPoolReconciled`、`FeePolicyUpdated`、`ProposalExecuted`、`LPFeeDistributed`。

LP 三向比例没有新增独立 public getter。索引器应从毕业触发时的 fee policy 派生初始值，并按 `ProposalExecuted(paramId=10/11)` 更新；不得虚构 getter 或继续读取旧私有槽位。

Project 外部函数 selector 在本次增量中保持；但 `createProposal`/`executeProposal` 对 `paramId=4-9` 的允许集合与语义改变，前后端必须更新治理配置。Platform ABI 是加法变更，管理后台与索引器不能只替换地址。

### 7.4 Curve、地址与索引起点

- Curve 函数 selector 大体保持，但当前 CurveTable 地址、runtime code、`paramsHash`、`pointsHash` 和点表必须整体按本次 manifest 校验，不能与其他部署混用。
- 所有合约地址、Project 地址、`deploymentStartBlock=11541453` 与外部 AMM 地址必须从本次 manifest/integration config 读取，不能与上一版状态混合。
- 索引器必须从 `11541453` 开始。
- 根 `abi/` 已由同一 source bundle 重新导出；前后端覆盖旧 ABI 后重新生成类型绑定。

## 8. VERIFIED LIVE manifest

| 字段 | 已验证值 |
| --- | --- |
| network / chainId | `Ethereum Sepolia / 11155111` |
| protocol version | `seedx_sepolia_20260822_d2e90b84` |
| deployed at | `2026-08-22T07:23:09.475Z` |
| source bundle hash | `0xd2e90b847b9edeee7322eef2e9a84958ae14ff39e11b63acf00757328e5c067f` |
| deployment start block | `11541453` |
| Curve params hash | `0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a` |
| Curve points hash | `0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62` |
| USDGTest | `0x8f2E997840c5B9D2a81441497551a15514EC7223` |
| CurveTableRegistry | `0x314D97828C0d17859412160DE226F3060D44C82f` |
| CurveTable | `0xf56e9E67730E46b4C61A464e63f47F24e8d1889F` |
| SeedXProjectRules | `0x7afF83Cc4C796944C1bFA70510069e1eC9d5083D` |
| SeedXProject implementation | `0x7151d7b6B61930D98E64593DE1FBdb14ED307448` |
| PlatformMultisig | `0x0e3Ea5C6002c4f12B76542031c3dc96B4e28877c` |
| SeedXPlatform | `0x996693F9EFD6AD6852A21E9D32fA5fc53cacB71c` |
| Uniswap V4 graduation adapter | `0x0092dD2Ee00ba9CbFd46d69c8748C87176f59b0B` |
| SeedX Uniswap V4 hook | `0x2234e364480d8a45324531f940F89064C07cE200` |
| Official V4 PoolManager | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` |
| Official V4 PositionManager | `0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4` |
| Permit2 / UniversalRouter | `0x000000000022D473030F116dDEE9F6B43aC78BA3` / `0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b` |
| Demo node-sale Project (SXSN) | `0x3Bc809887c1a208F7E7D507dfAc119519d3E0821` |
| Demo graduated Project (SXSG) | `0x411561Fe78C567AF8F8C6f812bc94C66dD9e86dB` |
| Demo revenue Project (SXSR) | `0x24d21599235BFD1b823ae908409294771dc4B4A8` |
| Tier version | `3` (`scale=1`, `economic=2`, `distribution=3`) |
| verifier evidence | `npm run verify:sepolia` passed; 54 critical transaction receipts verified |

manifest 状态为 `liveAcceptanceVerified=true`、`curveV2AcceptanceVerified=true`、`economicPolicyVerified=true`、`distributionPolicyVerified=true`、`graduationVerified=true` 和 `graduationTestedAgainstOfficialUniswapV4=true`。测试网稳定币为 6 位 Mock `USDGTest`，且启用测试网加速时间配置；生产不得直接复用测试稳定币地址或加速时长。

## 9. 已完成的部署与验收

本次 VERIFIED LIVE 发布已完成：

1. 使用仓库要求的 Node.js 版本（当前发布基线为 Node `20.20.2`）从干净依赖执行全量测试、编译与 release check。
2. 生成 canonical V2 513 点表，部署、finalize、Registry 登记，并由 manifest 记录最终 commitments 与 runtime codehash。
3. 部署新的 Rules、Project implementation、Platform、PlatformMultisig、Adapter/Hook；旧 clone 不可升级获得 V2 行为。
4. 配置 Tier、Tier economic policy 与 Tier distribution policy，最终 version 为 `3`；三次版本分别对应 scale `1`、economic `2`、distribution `3`。
5. SXSN 以 fee/tax `0/0` acknowledgement 创建，SXSG/SXSR 以 `2000/1000` 精确匹配创建；三个 Project 的 fee/tax 均固化为 `6000/2000/1000/1000`。非管理员调用 economic/distribution setter 均以 `Unauthorized` 拒绝；即使调用者同时是 issuer/platformAdmin，创建字段试图覆盖 Tier distribution 也以 `InvalidConfig` 拒绝。
6. 在真实 Project 上验证 `floorAllocationBps=3482`、`ratchetThresholdBps=200`、全供应量/债权不变式、完整解除质押、sell reconciliation 的 I2/I3 前置证明、`FloorPoolReconciled` 事件与提交态 `floorPool <= reserveCash`、无单笔交易百分比上限、30,000 节点等式与 `maxNodesPerAddress`；`FloorRatchet` success/skip 的强制边界由本 source bundle 的本地合约测试验证，测试 Harness 不部署到测试网，也不作为前后端 ABI。
7. 本 source bundle 的合约测试验证治理 `4-9`、node remainder、目标和派生 node 双重 20% 边界与执行时重校验；`1-3` 继续拒绝，`10-12` 行为不变。
8. SXSG 已毕业至官方 Uniswap V4：`projectState=4`，迁移 `93,656.041427 USDGTest`，毕业价 `0.001775`，质押供应/债务清零，协议 NFT 归 Adapter；双向 swap、第三方 LP add/remove、零临时 allowance 均通过。LP 收入精确分配 `2640` 最小单位为 node/creator/platform=`1320/660/660`，随后节点领取成功。
9. PlatformMultisig 一次聚合领取 SXSG/SXSR 两个 Project 平台手续费，请求 2 项、成功 2 项、失败 0 项，到账 `2,256,704,775` 个稳定币最小单位。
10. 用**本次 Curve V2 source bundle 内的** `npm run verify:sepolia` 对 manifest、source hash、runtime code、curve commitments、54 笔关键交易回执/事件和最终状态完成独立只读验证。

只有本次 protocol version、source bundle 与 verifier 结果可作为本轮验收证据。交付 ZIP 的 SHA-256 以最终 handoff 构建输出为准，不是 protocol manifest 字段。

## 10. 前后端接包验收

前后端收到最终 ZIP 后应共同确认：

- ZIP hash 与交接渠道公布值一致；manifest protocol/source hash 与 integration config 一致。
- ABI 中 `CreateProjectParams` 顺序、新 policy 接口、新 getter 和事件完整存在。
- 创建表单不允许用户配置 3%/5%/20% Tier 费率或四向分配；四个 legacy node/issuer 字段只作 acknowledgement。
- `0/0` 在 UI 明确显示“接受当前 Tier distribution”；非零值必须与 `tierDistributionPolicy` 完全一致。
- 管理后台可分别读取/设置 economic policy 与 distribution policy，并提示“仅影响新项目”及 Tier version 变化。
- 治理 UI 开放 4-12，禁用 1-3；4-9 正确显示 node remainder 和双重 20% 限制。
- 项目详情显示 `floorAllocationBps`、`ratchetThresholdBps`、`totalPledgeDebt`，并按全供应量口径展示偿付覆盖。
- 交易报价不再主动按现金或 Supply 百分比拆单；链上真实安全错误仍正确展示。
- 索引器从新起始区块同步 `TierEconomicPolicyUpdated`、`TierDistributionPolicyUpdated`、ratchet、governance、fee/tax 和 LP 事件。
