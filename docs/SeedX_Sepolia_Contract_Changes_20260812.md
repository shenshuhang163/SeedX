# SeedX Curve V2 Sepolia 合约变更（2026-08-22 历史证据）

> **历史版本警告**：文件名为兼容既有引用保留，正文记录 2026-08-22 revenue-distribution revision；其中旧地址、起始区块 `11542947`、source bundle `0xb833ddc6cfc296fd432d2e4998a13720fdc31f579a6cf07e115fd5633b07fb44` 和 54 笔回执统计仅用于历史审计。
>
> 当前权威入口为 [`SeedX_Caller_Neutral_Contract_Release_20260830.md`](SeedX_Caller_Neutral_Contract_Release_20260830.md) 与 [`deployments/sepolia.json`](../deployments/sepolia.json)：protocol `seedx_sepolia_20260830_ba689b51`，起始区块 `11596234`，source bundle `0xba689b51bb3ba62733b01c8a1c84012f810da325d42b822709e5b681b35754b7`。

下文 Curve V2 业务说明仍可作为历史设计背景；当前地址、caller policy 与前后端边界以新 caller-neutral handoff 为准。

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

economic fallback 为 `30000/50000/200000`（分母 1e6，即 3%/5%/20%）；distribution fallback 为 `6000/2000/1000/1000`（分母 10000）。管理员设置 distribution 时必须满足 floor+platform=`7000`、node+issuer=`3000`，并通过 fee 派生 LP 安全校验。任一 policy 更新都会递增 Tier version，之后的管理员更新只影响新 Project。当前 Sepolia Tier version 为 `3`（scale `1`、economic `2`、distribution `3`）。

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

已删除三项费率和 fee/tax 的 floor/platform 字段。本次相对紧邻上一版保持 tuple、selector 和完整 ABI schema 不变；两组 node/issuer 是创建者可选参数：

```text
0/0 => use current Tier node/issuer defaults
otherwise => node + issuer must equal 3000 bps
```

fee 与 tax 分别校验，创建者可以选择不同的 node/issuer 组合；floor/platform 始终来自 Tier policy。fee 还必须保持归一化 LP 的 creator+platform 至少 10%，tax 只校验 3000 合计。`FIXED_FLOOR_BPS()` / `FIXED_PLATFORM_BPS()` 为保留 ABI 的 legacy getter，只表示 fallback 默认值；实际 floor/platform 必须读取 `tierDistributionPolicy(scaleTier)`。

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

前后端必须以最终 handoff 根 `abi/` 核对各自副本；相对紧邻上一版 schema 不变，已有一致类型绑定无需重新生成。应确认至少包含：

- 新 `CreateProjectParams` tuple；
- Platform economic/distribution policy setter/getter/constants/events；
- Project `floorAllocationBps()`、`ratchetThresholdBps()`、`totalPledgeDebt()`；
- `taxPolicy()` 与 fee 四个 getter；
- `FloorRatchetSkipped`、`RatchetThresholdUpdated`、`FloorPoolReconciled`、`FeePolicyUpdated`、`ProposalExecuted`、`LPFeeDistributed`。

治理 UI 开放 4-12、禁用 1-3；管理后台分别显示两类 Tier policy “仅影响新项目”；项目详情按 full-supply + debt 口径展示覆盖。相对紧邻上一版 ABI schema/selectors 不变，已接入上一版 ABI 的系统无需重新生成类型；但必须替换本次地址/config，并更新创建页 node/issuer 自选及校验语义。交付包 ABI 仍为权威副本。

## 10. Sepolia 部署与验证结果

| 合约 | 地址 |
| --- | --- |
| USDGTest | `0x657C6BDb1490A8dC539b2fE84654D3909349C5fb` |
| CurveTableRegistry | `0xFC77777992194FCDD6451b5FA86768F996F7F32E` |
| CurveTable | `0x620770Db8337a4c1C28207a34B2D7b1B5B9ABfF7` |
| SeedXProjectRules | `0xBbB006Fd612123462C5FcA23332Fa4aA86E859DE` |
| SeedXProject implementation | `0xEd433736C100885B17190ee8f05D688881e676cD` |
| PlatformMultisig | `0x2D3CB06C1F2eaEE4DA392c5556B24a14aC369EfD` |
| SeedXPlatform | `0x97582fA475D443D5aB3235CEE362506c131c46dd` |
| Uniswap V4 graduation adapter | `0xc2576A8f90EF9beD3F5D799Af352dCB6682d493E` |
| SeedX Uniswap V4 hook | `0x0329be267e9Cda55E98Bf693A2A6689ab6eb6200` |
| SXSN / SXSG / SXSR | `0x42E367BD0Ec6ace060d7C3ACC89CD7eb8794b03E` / `0x124F5154c8428428777498A97404cC2DCC3B814c` / `0x61d7FecBED6E34fbFB95BF0fB6E03D7Fe65657Bd` |

curve commitments 为 `paramsHash=0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a`、`pointsHash=0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62`。manifest 已记录 `liveAcceptanceVerified=true`、`curveV2AcceptanceVerified=true`、`economicPolicyVerified=true`、`distributionPolicyVerified=true`、`graduationVerified=true` 和官方 Uniswap V4 毕业验收；独立 verifier 已验证 54 笔关键交易回执。

链上负面证明确认非管理员不能修改 economic/distribution policy，创建者提交任一 node/issuer 合计不为 3000 的组合会回滚；SXSN 的 fee `1500/1500` 与 tax `2500/500` 已链上验收。SXSG 已完成毕业、协议 LP 锁、双向 swap、第三方 LP add/remove、精确 `50/25/25` LP 收益分配与节点领取；PlatformMultisig 已在单次多签执行中从 SXSG/SXSR 聚合领取 2 项平台手续费，2 项成功、0 项失败。

测试网使用 6 位 Mock `USDGTest`，并启用 manifest 标记的加速毕业时间参数；生产部署不得直接复用测试网稳定币地址、curve commitments 或加速时间配置。
