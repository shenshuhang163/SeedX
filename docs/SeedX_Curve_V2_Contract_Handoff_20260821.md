# SeedX Curve V2 合约交接说明（VERIFIED LIVE）

> 状态：**VERIFIED LIVE / ETHEREUM SEPOLIA**
> 日期：2026-08-21
> 适用范围：Curve V2 合约源码、同一 source bundle 导出的 ABI、已验证 Sepolia manifest，以及前后端对接。
> 权威 manifest：`deployments/sepolia.json`；protocol version：`seedx_sepolia_20260821_22d71686`；deployment start block：`11535261`。
> source bundle hash：`0x22d7168618d2674546aeae149eaec03055cb3fdfa13830ddafacd3a03f8c2a92`。

## 1. 最终业务口径

本交接以以下规则为唯一口径。其他文档、ABI、地址或 verifier 结果与本表冲突时，以本次 Curve V2 manifest、同一 source bundle 生成的 ABI 和本表为准。

| 项目 | Curve V2 规则 |
| --- | --- |
| 生产曲线 | `seedx-derived-endpoint-normalized-tanh-v2`，目标价差为 `P(x3) = 5 × F_open` |
| CurveTable | 必须是 finalized、Registry 已登记且**恰好 513 点**的生产表 |
| 曲线地板分配 `theta` | 从 CurveTable 面积链上派生，canonical V2 表按 round-half-up 得到**精确 `3482 bps`** |
| 地板棘轮 | 默认阈值 `200 bps = 2%`；治理 `paramId=12` 可调 |
| Tier 交易费率 | 默认买入 `3%`、卖出 `5%`、盈利税 `20%`；仅 `platformAdmin` 按 Tier 配置，只冻结到之后创建的新 Project |
| 手续费分配 | 地板 `6000`、平台 `1000` 固定；节点 + 发行人必须等于 `3000` |
| 盈利税分配 | 地板 `6000`、平台 `1000` 固定；节点 + 发行人必须等于 `3000` |
| 创建默认分配 | fee/tax 的 node/issuer 同时传 `0/0` 时解析为 `2000/1000`；否则必须显式合计 `3000` |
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

这里的 `3482 bps` 是**净曲线资金的几何分配比例**；手续费/盈利税的固定地板分配是另一套 `6000 bps` 规则，两者不能混写。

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

Project 创建时复制并永久固化当时的 Tier policy；管理员后续修改只影响之后创建的 Project，不追溯修改存量 Project。前后端必须读取 policy 和最新 `scaleTierVersion`，不能把默认值当作永不变化的全局常量。

### 5.2 fee/tax 四向分配

手续费和盈利税都使用相同硬边界：

```text
floorBps    = 6000（固定，不可由创建者或治理修改）
platformBps = 1000（固定，不可由创建者或治理修改）
nodeBps + issuerBps = 3000
```

创建者只提交 fee 与 tax 各自的 `nodeBps/issuerBps`。两项同时为 `0/0` 才表示使用默认 `2000/1000`；例如 `0/3000` 是合法的显式配置，不会触发默认值。任一非默认组合若合计不等于 `3000`，创建交易整体回滚。

### 5.3 治理参数白名单

| paramId | 含义 | Curve V2 行为 |
| ---: | --- | --- |
| 1-4 | 旧费率/地板/节点入口 | 禁用，`InvalidProposal` |
| 5 | 手续费发行人 bps | 允许；`feeNodeBps = 3000 - feeIssuerBps` |
| 6-7 | 旧平台/税地板入口 | 禁用，`InvalidProposal` |
| 8 | 盈利税发行人 bps | 允许；`taxNodeBps = 3000 - taxIssuerBps` |
| 9 | 旧税平台入口 | 禁用，`InvalidProposal` |
| 10 | 毕业后 LP 创作者 bps | 保持原行为，仅 Graduated 状态可改，节点为剩余值 |
| 11 | 毕业后 LP 平台 bps | 保持原行为，仅 Graduated 状态可改，节点为剩余值 |
| 12 | 棘轮阈值 bps | 保持治理入口；默认 200，绝对范围 100..2000 |

`paramId=5/8/10/11/12` 都保留既有单次调整不超过当前值 20% 的限制。前端不得继续展示 1-4、6、7、9 的可提交表单；后端不得为这些 id 构造治理交易。

### 5.4 默认 LP 三向比例

毕业触发时丢弃手续费的地板部分，将 `node/issuer/platform` 在非地板总额内归一化：

```text
nonFloor = 2000 + 1000 + 1000 = 4000
LP node     = 2000 / 4000 = 50%
LP creator  = 1000 / 4000 = 25%
LP platform = 1000 / 4000 = 25%
```

因此默认值为 `5000/2500/2500`。若毕业前 `paramId=5` 已改变手续费 node/issuer 分配，毕业触发时按当时实际值重新归一化；毕业后由 `paramId=10/11` 管理 LP 创作者/平台值，节点为剩余值。

## 6. 节点与交易边界保持不变

- `nodeRaiseTarget = 30,000 × stableUnit`。
- 创建时严格要求 `nodeCount × nodePrice == nodeRaiseTarget`，无近似容差。
- Tier 的 `minNodeCount/defaultNodeCount/maxNodeCount` 与价格 min/default/max 仍由 `setScaleTier` 管理；`nodeCount=0` 或 `nodePrice=0` 使用 Tier 默认值。
- `1 <= maxNodesPerAddress <= nodeCount`，创建后永久固化；`subscribeNode` 按 `nodeSoldBy[user] + amount` 检查。
- 单次 `subscribeNode(amount)` 的既有 `1..100` 限制保留。
- 普通 buy/sell/pledgeBuy 没有 `maxSingleBuy`、`maxSingleTradeBps` 或 Supply 百分比上限；不能把节点上限错误套用到交易额度。

## 7. 前后端必须同步的 ABI

### 7.1 `SeedXPlatform.CreateProjectParams`

必须按新 ABI 的真实 tuple 顺序编码：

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

已删除：`buyFeeRate`、`sellFeeRate`、`profitTaxRate`、`feeFloorBps`、`feePlatformBps`、`taxFloorBps`、`taxPlatformBps`。不得沿用旧 tuple、旧签名 DTO、旧 calldata 缓存或手工拼接的 selector。

### 7.2 新增/重要 Platform 接口

- `setTierEconomicPolicy(bytes32,uint256,uint256,uint256)`：仅 `platformAdmin`。
- `tierEconomicPolicy(bytes32) returns (buyFeeRate,sellFeeRate,profitTaxRate)`。
- 常量 getter：`DEFAULT_BUY_FEE_RATE`、`DEFAULT_SELL_FEE_RATE`、`DEFAULT_PROFIT_TAX_RATE`、`FIXED_FLOOR_BPS`、`FIXED_PLATFORM_BPS`、`FLEXIBLE_SPLIT_BPS`、`DEFAULT_NODE_BPS`、`DEFAULT_ISSUER_BPS`、`PRODUCTION_CURVE_POINT_COUNT`。
- 事件：`TierEconomicPolicyUpdated`；同时继续处理 `ScaleTierVersionUpdated`。

### 7.3 新增/重要 Project 读取与事件

- `floorAllocationBps()`：canonical V2 项目必须返回 `3482`。
- `ratchetThresholdBps()`：初始返回 `200`，治理后读取实际值。
- `totalPledgeDebt()`：全项目未偿还质押本金。
- fee：`feeFloorBps()` / `feeNodeBps()` / `feeIssuerBps()` / `feePlatformBps()`。
- tax：`taxPolicy() returns (floorBps,nodeBps,issuerBps,platformBps)`。
- 事件：`FloorRatchet`、`FloorRatchetSkipped`、`RatchetThresholdUpdated`、`FloorPoolReconciled`、`FeePolicyUpdated`、`ProposalExecuted`、`LPFeeDistributed`。

LP 三向比例没有新增独立 public getter。索引器应从毕业触发时的 fee policy 派生初始值，并按 `ProposalExecuted(paramId=10/11)` 更新；不得虚构 getter 或继续读取旧私有槽位。

### 7.4 Curve、地址与索引起点

- Curve 函数 selector 大体保持，但当前 CurveTable 地址、runtime code、`paramsHash`、`pointsHash` 和点表必须整体按本次 manifest 校验，不能与其他部署混用。
- 所有合约地址、Project 地址、`deploymentStartBlock=11535261` 与外部 AMM 地址必须从 Curve V2 manifest/integration config 读取。
- 索引器必须从 `11535261` 开始，不能与其他部署的 Project 状态混合。
- 根 `abi/` 已由本次同一 source bundle 导出；前后端必须覆盖旧 ABI 后重新生成类型绑定。

## 8. VERIFIED LIVE manifest

| 字段 | 已验证值 |
| --- | --- |
| network / chainId | `Ethereum Sepolia / 11155111` |
| protocol version | `seedx_sepolia_20260821_22d71686` |
| deployed at | `2026-08-21T10:12:33.139Z` |
| source bundle hash | `0x22d7168618d2674546aeae149eaec03055cb3fdfa13830ddafacd3a03f8c2a92` |
| deployment start block | `11535261` |
| Curve params hash | `0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a` |
| Curve points hash | `0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62` |
| USDGTest | `0xF3132573De630EB84F4f7C3939AC8Bd08Fd97a89` |
| CurveTableRegistry | `0x1Fb6159cce1fa86CE20e2e19B13c8f8239677817` |
| CurveTable | `0x09dD927bCc5D3100EcB3C5c7F8d5239F18C471fe` |
| SeedXProjectRules | `0xF7ac2f9F69c18568635186CD98a74d8Aa6B8ca8e` |
| SeedXProject implementation | `0x1E7E7124bf46b5e74f8E0A2E90254EA0769DbD82` |
| PlatformMultisig | `0x0fC7f12fC5aFCe2C0663dbBE6FE80FAFFA64D16B` |
| SeedXPlatform | `0x633a8B7668370dC2444162435C58C1534E488943` |
| Uniswap V4 graduation adapter | `0x315F2BbabF85C4eaE0DD70275f95F35738d4F025` |
| SeedX Uniswap V4 hook | `0x71409d176a73CED181B4ef2668ea727ca615A200` |
| Official V4 PoolManager | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` |
| Official V4 PositionManager | `0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4` |
| Permit2 / UniversalRouter | `0x000000000022D473030F116dDEE9F6B43aC78BA3` / `0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b` |
| Demo node-sale Project (SXSN) | `0x4f52CBA7293f087a9adF378F2B9f9651aE26a467` |
| Demo graduated Project (SXSG) | `0xC0f7aC63A151A52A8b27a91432Dc0287c8e9EDd5` |
| Demo revenue Project (SXSR) | `0x848e477e28C5fb5165a3F6B74F70499aa8d4Dde3` |
| verifier evidence | `npm run verify:sepolia` passed; 53 critical transaction receipts verified |

manifest 状态为 `liveAcceptanceVerified=true`、`curveV2AcceptanceVerified=true`、`economicPolicyVerified=true`、`graduationVerified=true`、`graduationTestedAgainstOfficialUniswapV4=true`。测试网稳定币为 6 位 Mock `USDGTest`（`officialUsdGOnTestnet=false`）；`testOnlyShortGraduationTiming=true`，不得把加速时间参数当作生产时间配置。交付 ZIP 的 SHA-256 以本次 handoff 构建输出为准，它不是协议 manifest 字段。

## 9. 已完成的部署与验收

本次 VERIFIED LIVE 发布已完成：

1. 使用仓库要求的 Node.js 版本（当前发布基线为 Node `20.20.2`）从干净依赖执行全量测试、编译与 release check。
2. 生成 canonical V2 513 点表，部署、finalize、Registry 登记，并由 manifest 记录最终 commitments 与 runtime codehash。
3. 部署新的 Rules、Project implementation、Platform、PlatformMultisig、Adapter/Hook；旧 clone 不可升级获得 V2 行为。
4. 配置 Tier 与 Tier economic policy，确认 policy 更新导致 Tier version 递增。
5. 创建默认 `0/0` 分配 Project 和至少一个自定义 `node+issuer=3000` Project，链上读取 fee/tax 固化值。
6. 在真实 Project 上验证 `floorAllocationBps=3482`、`ratchetThresholdBps=200`、全供应量/债权不变式、完整解除质押、sell reconciliation 的 I2/I3 前置证明、`FloorPoolReconciled` 事件与提交态 `floorPool <= reserveCash`、无单笔交易百分比上限、30,000 节点等式与 `maxNodesPerAddress`；`FloorRatchet` success/skip 的强制边界由本 source bundle 的本地合约测试验证，测试 Harness 不部署到测试网，也不作为前后端 ABI。
7. 实际验证治理白名单：5/8/10/11/12 的合法路径和 1-4/6/7/9 的拒绝路径。
8. 实际验证默认 LP `5000/2500/2500`、AMM 双向 swap、第三方 LP、collect/distribute 与领取会计。
9. 用**本次 Curve V2 source bundle 内的** `npm run verify:sepolia` 对 manifest、source hash、runtime code、curve commitments、53 笔关键交易回执/事件和最终状态完成独立只读验证。
10. 从最终产物构建 keyless handoff ZIP，并在干净解压目录复验 ABI、manifest、文档、源码与校验和。

只有本次 protocol version 与 source bundle 对应的 verifier 结果可作为 Curve V2 验收证据；不包含 V2 curve、`3482`、全供应量/债权不变式、2% ratchet 和新经济 policy 检查的结果不得替代本轮证据。

## 10. 前后端接包验收

前后端收到最终 ZIP 后应共同确认：

- ZIP hash 与交接渠道公布值一致；manifest protocol/source hash 与 integration config 一致。
- ABI 中 `CreateProjectParams` 顺序、新 policy 接口、新 getter 和事件完整存在。
- 创建表单不再允许用户填写 3%/5%/20% Tier 费率或固定 floor/platform 比例；只允许配置 fee/tax 的 node/issuer。
- `0/0` 在 UI 明确显示“使用节点 20% / 发行人 10% 默认”，自定义时对整数 bps 做 `node+issuer=3000` 校验。
- 管理后台可读取/设置 Tier policy，并提示“仅影响新项目”及 Tier version 变化。
- 治理 UI 只开放 5、8、10、11、12。
- 项目详情显示 `floorAllocationBps`、`ratchetThresholdBps`、`totalPledgeDebt`，并按全供应量口径展示偿付覆盖。
- 交易报价不再主动按现金或 Supply 百分比拆单；链上真实安全错误仍正确展示。
- 索引器从新起始区块同步 `TierEconomicPolicyUpdated`、ratchet、governance、fee/tax 和 LP 事件。
