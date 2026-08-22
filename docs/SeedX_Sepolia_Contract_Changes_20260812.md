# SeedX Curve V2 Sepolia 合约变更（VERIFIED LIVE）

> 文件名为兼容既有引用保留，内容已更新为 2026-08-22 revenue-distribution revision。
> 当前状态：**VERIFIED LIVE / ETHEREUM SEPOLIA**。权威 manifest 为 `deployments/sepolia.json`；protocol version `seedx_sepolia_20260822_d2e90b84`，起始区块 `11541453`，source bundle hash `0xd2e90b847b9edeee7322eef2e9a84958ae14ff39e11b63acf00757328e5c067f`。

完整交接口径见 [`SeedX_Curve_V2_Contract_Handoff_20260821.md`](SeedX_Curve_V2_Contract_Handoff_20260821.md)。

## 1. 曲线模型

模型标识改为：

```text
seedx-derived-endpoint-normalized-tanh-v2
```

产品输入与派生链：

```text
F_open = 0.001 stable / Token
x1 = 30,000,000 Token
x3 = S_ref = 300,000,000 Token
P(x3) / F_open = 5
rho = m2 / m1 = 96 / 170
lambda = sqrt(1 / (1 - rho))
x2 = lambda * x1
```

18 位项目 Token 下，`x2=45,470,513.165870116091000250 Token`。x2 是派生 shoulder 终点，不是 `2*x1`、不是 2 倍价格点，也不随 `S_open` 缩放。x3 是 5 倍价格锚点；main 段在 x3 后继续线性外推，无业务硬上限。

CurveTable 必须 finalized、Registry 登记、commitment/codehash 匹配且恰好 513 点。本版稳定币必须满足 `6 <= decimals <= 18`；更低精度无法保持 V2 shoulder 与 `floorAllocationBps=3482`。当前 6 位 `USDGTest` 表的 `paramsHash=0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a`、`pointsHash=0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62`。稳定币精度变化时必须重新生成 commitments。

## 2. `floorAllocationBps=3482`

Project 初始化从实际 CurveTable 面积派生：

```text
thetaBps = roundHalfUp(
  F_open * x3 * 10,000 / effectiveAreaBetween(0, x3, F_open)
)
```

canonical Curve V2 表的链上结果必须精确为 `3482`。half-up 在余数达到 `ceil(totalArea/2)` 时进一；向下取整得到 `3481` 是错误口径。

普通 buy 使用 `net`，pledgeBuy 使用 `curveCost`，曲线侧地板贡献均为：

```text
max(curveSideCash * floorAllocationBps / 10,000,
    floorCommitmentAfter - floorCommitmentBefore)
```

`3482` 是曲线净资金的几何分配比例；fee/tax 的地板分配来自 Project 当前 policy（fallback 为 `6000`）。前后端不得把这两个百分比合并、覆盖或互相替代。

## 3. 全供应量与质押债权

新增/公开 `totalPledgeDebt`，并把未偿本金作为协议资产。核心不变式为：

```text
totalSupply == supplyUserTotal + supplyNode + supplyPledged
floorPool + totalPledgeDebt >= floorPrice * totalSupply / 1e18
floorPool <= reserveCash
reserveCash + totalPledgeDebt
  >= effectiveAreaBetween(0, totalSupply, floorPrice)
supplyPledged <= 70% * totalSupply
```

pledgeBuy 从 Floor_Pool 释放 `borrowed` 并同额增加用户 debt 与 `totalPledgeDebt`。unpledge 按用户聚合本金比例收款，使 `floorPool/reserveCash` 同额增加、用户和全局 debt 同额减少。还款只把应收债权变回现金，不保留旧版“Market_Pool buffer 不足则无法解锁”的逻辑。

## 4. 显式 reconciliation，不是旧 dust allowance

旧的 supply-proportional dust allowance 已删除；不再允许容差随 Supply 或交易次数增长。

CurveTable 分段方向舍入与 ratchet price tick 余数在 sell 后仍可能产生 `floorPool-reserveCash` excess。唯一允许的 reconciliation 是：

```text
excess = floorPool - reserveCash
prove reserveCash + totalPledgeDebt covers the full post-sell curve liability
replacementFloorPool = reserveCash
prove replacementFloorPool + totalPledgeDebt covers the full-supply floor commitment
floorPool = reserveCash
emit FloorPoolReconciled(excess)
```

任一证明失败必须按 I2/I3 回滚；两项证明均通过后才可把 excess 从地板记账重分类至 Market_Pool，夹紧后的提交态严格满足 `floorPool<=reserveCash`。该路径不使用 point-count、交易次数或任何固定数值 dust tolerance。节点 1e36 累计器余数、LP 尾差和 CL 可回收取整余量是其他精度机制，不得与被删除的旧 allowance 混写。

## 5. 2% ratchet

候选值改为：

```text
candidate = (floorPool + totalPledgeDebt) * 1e18 / totalSupply
```

Project 默认 `ratchetThresholdBps=200`。达到阈值后还要以 `reserveCash+totalPledgeDebt` 对候选 F 下完整曲线面积做可负担性检查：

- 可负担：更新 floor/current price，发出 `FloorRatchet`；
- 不可负担：保留原 F，发出 `FloorRatchetSkipped`，正常交易不因不可负担候选值回滚。

治理 `paramId=12` 可在 `100..2000 bps` 范围调整阈值，仍受单次相对当前值最多 20% 限制；成功执行发出 `RatchetThresholdUpdated`。任何角色都不能直接设置 F。

## 6. Tier 费率与创建参数

`SeedXPlatform` 新增：

- `TierEconomicPolicy { buyFeeRate, sellFeeRate, profitTaxRate }`；
- `setTierEconomicPolicy(...)`，仅 `platformAdmin`；
- `tierEconomicPolicy(scaleTier)`；
- `TierEconomicPolicyUpdated`。
- `TierDistributionPolicy { floorBps, nodeBps, issuerBps, platformBps }`；
- `setTierDistributionPolicy(...)`，仅 `platformAdmin`；
- `tierDistributionPolicy(scaleTier)`；
- `TierDistributionPolicyUpdated`。

economic fallback 为 `30000/50000/200000`（分母 1e6，即 3%/5%/20%）；distribution fallback 为 `6000/2000/1000/1000`（分母 10000）。任一 policy 更新都会递增 Tier version；Project 创建时复制当时值，distribution 同时初始化 fee/tax，之后的管理员更新只影响新 Project。当前 Sepolia Tier version 为 `3`（scale `1`、economic `2`、distribution `3`）。

`CreateProjectParams` 的实际顺序为：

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

已删除三项费率和 fee/tax 的 floor/platform 字段。本次相对上一版保持 tuple 与 selector 不变；两组 node/issuer 仅为 policy acknowledgement：

```text
0/0 => accept current TierDistributionPolicy
non-zero => must exactly match current Tier node/issuer
```

fee 与 tax 分别校验；实际四向值均来自 Tier policy，创建者不能修改。`FIXED_FLOOR_BPS()` / `FIXED_PLATFORM_BPS()` 为保留 ABI 的 legacy getter，只表示 fallback 默认值；实际值必须读取 `tierDistributionPolicy(scaleTier)`。

## 7. 治理与 LP

| paramId | 行为 |
| ---: | --- |
| 1-3 | 禁用，`InvalidProposal` |
| 4/5/6 | fee floor/issuer/platform；node 为 10000 的剩余值 |
| 7/8/9 | tax floor/issuer/platform；node 为 10000 的剩余值 |
| 10 | Graduated 后 LP creator bps，保留既有行为 |
| 11 | Graduated 后 LP platform bps，保留既有行为 |
| 12 | ratchet threshold bps |

param 4-9 调整后四项必须合计 10000；直接目标和派生 node 都受单次 20% 限制。fee 与 tax 创建后独立治理。fallback fee 非地板值为 node/issuer/platform=`2000/1000/1000`，毕业触发归一化后 LP 为 `5000/2500/2500`，即 50%/25%/25%。

## 8. 交易与节点规则未放宽的边界

- buy/sell/pledgeBuy 不存在 `maxSingleBuy`、现金上限或 pre-trade Supply 百分比上限。
- 余额、授权、生命周期、`minSingleBuy`、滑点、曲线定义域、储备覆盖、20% 自付和 70% 质押率继续生效。
- `nodeCount*nodePrice==30,000*stableUnit` 仍为严格整数等式。
- Tier 的 min/default/max 节点数和价格保留。
- `1<=maxNodesPerAddress<=nodeCount` 保留，单笔认购 1..100 保留。

## 9. 前后端 ABI 同步

前后端必须从最终 handoff 根 `abi/` 覆盖各自副本并重新生成类型绑定，至少同步：

- 新 `CreateProjectParams` tuple；
- Platform economic/distribution policy setter/getter/constants/events；
- Project `floorAllocationBps()`、`ratchetThresholdBps()`、`totalPledgeDebt()`；
- `taxPolicy()` 与 fee 四个 getter；
- `FloorRatchetSkipped`、`RatchetThresholdUpdated`、`FloorPoolReconciled`、`FeePolicyUpdated`、`ProposalExecuted`、`LPFeeDistributed`。

治理 UI 开放 4-12、禁用 1-3；管理后台分别显示两类 Tier policy “仅影响新项目”；项目详情按 full-supply + debt 口径展示覆盖。CreateProject/Project selector 虽保持，但 Platform 新增接口与事件，因此前后端不能只换地址，必须覆盖最终 ABI 与治理配置。

## 10. Sepolia 部署与验证结果

| 合约 | 地址 |
| --- | --- |
| USDGTest | `0x8f2E997840c5B9D2a81441497551a15514EC7223` |
| CurveTableRegistry | `0x314D97828C0d17859412160DE226F3060D44C82f` |
| CurveTable | `0xf56e9E67730E46b4C61A464e63f47F24e8d1889F` |
| SeedXProjectRules | `0x7afF83Cc4C796944C1bFA70510069e1eC9d5083D` |
| SeedXProject implementation | `0x7151d7b6B61930D98E64593DE1FBdb14ED307448` |
| PlatformMultisig | `0x0e3Ea5C6002c4f12B76542031c3dc96B4e28877c` |
| SeedXPlatform | `0x996693F9EFD6AD6852A21E9D32fA5fc53cacB71c` |
| Uniswap V4 graduation adapter | `0x0092dD2Ee00ba9CbFd46d69c8748C87176f59b0B` |
| SeedX Uniswap V4 hook | `0x2234e364480d8a45324531f940F89064C07cE200` |
| SXSN / SXSG / SXSR | `0x3Bc809887c1a208F7E7D507dfAc119519d3E0821` / `0x411561Fe78C567AF8F8C6f812bc94C66dD9e86dB` / `0x24d21599235BFD1b823ae908409294771dc4B4A8` |

curve commitments 为 `paramsHash=0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a`、`pointsHash=0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62`。manifest 已记录 `liveAcceptanceVerified=true`、`curveV2AcceptanceVerified=true`、`economicPolicyVerified=true`、`distributionPolicyVerified=true`、`graduationVerified=true` 和官方 Uniswap V4 毕业验收；独立 verifier 已验证 54 笔关键交易回执。

链上负面证明确认非管理员不能修改 economic/distribution policy，创建者也不能通过 acknowledgement 字段覆盖 Tier distribution。SXSG 已完成毕业、协议 LP 锁、双向 swap、第三方 LP add/remove、精确 `50/25/25` LP 收益分配与节点领取；PlatformMultisig 已在单次多签执行中从 SXSG/SXSR 聚合领取 2 项平台手续费，2 项成功、0 项失败。

测试网使用 6 位 Mock `USDGTest`，并启用 manifest 标记的加速毕业时间参数；生产部署不得直接复用测试网稳定币地址、curve commitments 或加速时间配置。
