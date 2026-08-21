# SeedX Curve V2 Sepolia 合约变更（PREDEPLOYMENT）

> 文件名为兼容既有引用保留，内容已更新为 2026-08-21 Curve V2。
> 当前状态：**PREDEPLOYMENT / NOT LIVE**。任何地址、hash、起始区块、交易回执和验证结论均等待最终 `deployments/sepolia.json` 回填。2026-08-18 的部署数据仅属于上一版。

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

CurveTable 必须 finalized、Registry 登记、commitment/codehash 匹配且恰好 513 点。本版稳定币必须满足 `6 <= decimals <= 18`；更低精度无法保持 V2 shoulder 与 `floorAllocationBps=3482`。稳定币精度影响价格整数、`paramsHash` 和 `pointsHash`；两项 hash 在 PREDEPLOYMENT 文档中不预填，由最终 manifest 提供。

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

`3482` 是曲线净资金的几何分配比例；fee/tax 的地板分配固定为 `6000`。前后端不得把这两个百分比合并、覆盖或互相替代。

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

fallback 默认值为 `30000/50000/200000`（分母 1e6，即 3%/5%/20%）。policy 更新递增 Tier version；Project 创建时复制当时值，之后的管理员更新只影响新 Project。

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

已删除三项费率和 fee/tax 的 floor/platform 字段。创建者只能配置两组 node/issuer：

```text
floor = 6000 fixed
platform = 1000 fixed
node + issuer = 3000
0/0 => default 2000/1000
```

fee 与 tax 分别校验；显式 `0/3000` 合法，只有两项同时为零才触发默认。

## 7. 治理与 LP

| paramId | 行为 |
| ---: | --- |
| 1-4/6/7/9 | 禁用，`InvalidProposal` |
| 5 | fee issuer bps；node=`3000-issuer` |
| 8 | tax issuer bps；node=`3000-issuer` |
| 10 | Graduated 后 LP creator bps，保留既有行为 |
| 11 | Graduated 后 LP platform bps，保留既有行为 |
| 12 | ratchet threshold bps |

默认 fee 非地板值为 node/issuer/platform=`2000/1000/1000`，毕业触发归一化后 LP 为 `5000/2500/2500`，即 50%/25%/25%。

## 8. 交易与节点规则未放宽的边界

- buy/sell/pledgeBuy 不存在 `maxSingleBuy`、现金上限或 pre-trade Supply 百分比上限。
- 余额、授权、生命周期、`minSingleBuy`、滑点、曲线定义域、储备覆盖、20% 自付和 70% 质押率继续生效。
- `nodeCount*nodePrice==30,000*stableUnit` 仍为严格整数等式。
- Tier 的 min/default/max 节点数和价格保留。
- `1<=maxNodesPerAddress<=nodeCount` 保留，单笔认购 1..100 保留。

## 9. 前后端 ABI 同步

前后端必须从最终 handoff 根 `abi/` 覆盖各自副本并重新生成类型绑定，至少同步：

- 新 `CreateProjectParams` tuple；
- Platform policy setter/getter/constants/events；
- Project `floorAllocationBps()`、`ratchetThresholdBps()`、`totalPledgeDebt()`；
- `taxPolicy()` 与 fee 四个 getter；
- `FloorRatchetSkipped`、`RatchetThresholdUpdated`、`FloorPoolReconciled`、`FeePolicyUpdated`、`ProposalExecuted`、`LPFeeDistributed`。

治理 UI 只开放 5/8/10/11/12；管理后台显示 Tier policy “仅影响新项目”；项目详情按 full-supply + debt 口径展示覆盖。Curve ABI selector 即使未变，也必须切换到 manifest 中的新 CurveTable 地址和 commitments。

## 10. 部署回填与验证

以下字段当前全部为 manifest placeholder：protocol version、source bundle hash、deployment start block、curve commitments、所有合约/Project 地址、交易哈希、runtime codehash、验证计数和 handoff ZIP hash。

状态改为 VERIFIED LIVE 前必须使用本 Curve V2 source bundle 内的部署与只读 verifier，验证 `3482`、2% ratchet、full-supply/debt invariants、sell reconciliation 的偿付证明/事件/提交态、经济 policy、创建默认/自定义 split、治理白名单、默认 LP、真实 AMM 生命周期及 ABI/source/runtime/receipt 一致性。

2026-08-18 的 `verify:sepolia` 结果和 46 笔历史回执不包含上述 V2 断言，不能作为本轮发布证据。
