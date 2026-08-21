# SeedX Curve V2 Ethereum Sepolia 对接说明（PREDEPLOYMENT）

> 当前状态：**PREDEPLOYMENT / NOT LIVE**。本文定义部署后的前后端切换动作，不提供临时地址。Protocol version、source/curve hash、起始区块、合约地址、交易证据和 ZIP hash 均由最终 manifest 回填。不得把 2026-08-18 的地址或 verifier 结论用于 Curve V2。

权威业务与 ABI 说明：[`SeedX_Curve_V2_Contract_Handoff_20260821.md`](SeedX_Curve_V2_Contract_Handoff_20260821.md)。

## 1. manifest 占位

| 配置 | 对接值 |
| --- | --- |
| chainId | `11155111` |
| protocolVersion | `<deployments/sepolia.json: protocolVersion>` |
| sourceBundleHash | `<deployments/sepolia.json: build.sourceBundleHash>` |
| deploymentStartBlock | `<deployments/sepolia.json: deploymentStartBlock>` |
| stable/Registry/Curve/Rules/Project/Platform/Multisig/Adapter/Hook | `<deployments/sepolia.json: contracts.*>` |
| curve paramsHash/pointsHash/runtime codehash | `<deployments/sepolia.json: curve/build verification>` |
| demo Projects | `<deployments/sepolia.json: contracts.demoProjects.*>` |

只有最终 manifest、由它生成的 integration config 和同一 ZIP 内 ABI 三者一致时才允许切换环境。PREDEPLOYMENT 期间不要把仓库当前 `deployments/sepolia.json` 当成 V2 地址源。

## 2. Curve V2 显示与报价

- model：`seedx-derived-endpoint-normalized-tanh-v2`；
- `x1=30,000,000 Token`；
- `x2` 由 `rho=96/170` 派生，18 位 Token 下为 `45,470,513.165870116091000250`；
- 稳定币精度必须在 6–18 位之间；低于 6 位的稳定币不得用于 Curve V2 部署；
- `x3=S_ref=300,000,000 Token`，`P(x3)=5*F_open`；
- 513 点 finalized production table，x3 后按 main tail 继续外推；
- Project `floorAllocationBps()` 对 canonical V2 返回精确 `3482`，round-half-up，不是 3481。

前端图表和后端 quote 不得硬编码 `x2=60,000,000`，不得展示旧 2x/10x 锚点，不得从 `S_open` 派生 x2/x3。所有整数报价使用链上 CurveTable 或与最终 commitments 绑定的同一生成结果。

`3482` 表示 buy/pledgeBuy 曲线侧净资金的 floor allocation；fee/tax 的 floor split 是固定 `6000`。UI 必须用不同标签展示，避免用户把 34.82% 理解为手续费地板 60% 被修改。

## 3. 项目创建

### 3.1 新 tuple

所有 encoder、DTO、缓存、签名预览和类型绑定按以下顺序更新：

```text
CreateProjectParams(
  tokenName,
  tokenSymbol,
  scaleTier,
  nodeCount,
  nodePrice,
  maxNodesPerAddress,
  altToken,
  altTokenPerNode,
  minSingleBuy,
  feeNodeBps,
  feeIssuerBps,
  taxNodeBps,
  taxIssuerBps,
  maxCreationFee,
  expectedTierVersion,
  deadline
)
```

删除旧字段：`buyFeeRate`、`sellFeeRate`、`profitTaxRate`、`feeFloorBps`、`feePlatformBps`、`taxFloorBps`、`taxPlatformBps`。

### 3.2 表单规则

- 读取 `tierEconomicPolicy(scaleTier)` 展示当前买/卖/盈利税率；默认 3%/5%/20%，只读，不允许 issuer 编辑。
- fee 和 tax 分别固定展示 floor 60%、platform 10%。
- issuer 只配置 node/issuer；两者必须合计 3000 bps。
- 两项同为 `0/0` 表示使用默认 node 2000/issuer 1000；其他组合按原值提交。
- 管理员 policy 更新会递增 `scaleTierVersion`；提交前重新读 version，避免 `ScaleTierChanged`。
- 严格校验 `nodeCount*nodePrice==30,000*stableUnit` 和 `1<=maxNodesPerAddress<=nodeCount`；Tier min/default/max 继续生效。

## 4. 管理后台

仅 `platformAdmin` 可调用：

```text
setTierEconomicPolicy(scaleTier,buyFeeRate,sellFeeRate,profitTaxRate)
```

管理后台必须：

- 显示“仅影响之后创建的新 Project”；
- 提交前确认 Tier 已 enabled；
- 使用 1e6 rate denominator 和 0.01% 步长；
- 索引 `TierEconomicPolicyUpdated` 与 `ScaleTierVersionUpdated`；
- 更新成功后刷新 Tier cache 和未提交创建页；
- 不尝试批量改写存量 Project 的费率。

## 5. Project 详情与偿付显示

必须读取：

- `totalSupply()`、`supplyUserTotal()`、`supplyNode()`、`supplyPledged()`；
- `floorPool()`、`reserveCash()`、`totalPledgeDebt()`；
- `floorPrice()`、`currentPrice()`；
- `floorAllocationBps()`、`ratchetThresholdBps()`；
- fee 四个 getter 与 `taxPolicy()`。

展示/监控口径：

```text
S_total = S_user_total + S_node + S_pledged
floor assets = floorPool + totalPledgeDebt
floor commitment = floorPrice * totalSupply / 1e18
solvency assets = reserveCash + totalPledgeDebt
solvency liability = effectiveAreaBetween(0,totalSupply,floorPrice)
```

不要再以 `F*S_redeemable` 或 `A(S_total)-F*S_pledged` 作为 V2 核心覆盖口径。unpledge 页面通过 `pledgePosition(user)` 计算本金比例还款，不再提示“等待 Market_Pool buffer”。

## 6. ratchet 事件

- 默认 `ratchetThresholdBps=200`（2%）。
- `FloorRatchet`：候选值达到阈值且偿付可负担，地板成功上调。
- `FloorRatchetSkipped`：候选值达到阈值但不可负担；交易仍成功，地板保持。
- `RatchetThresholdUpdated`：治理 param 12 执行成功。

索引器不得把 `FloorRatchetSkipped` 标记为交易失败。UI 应显示当前阈值，而不是硬编码旧 20%。

## 7. 治理 UI

| paramId | UI |
| ---: | --- |
| 5 | fee issuer bps；显示派生 node=`3000-issuer` |
| 8 | tax issuer bps；显示派生 node=`3000-issuer` |
| 10 | Graduated 后 LP creator bps |
| 11 | Graduated 后 LP platform bps |
| 12 | ratchet threshold，100..2000 bps |
| 1-4/6/7/9 | 不展示、不提交 |

所有合法 id 仍执行单次调整最多 20% 规则。索引 `ProposalCreated`、`VoteCast`、`ProposalTallied`、`ProposalExecuted`；param 5/8 的最终四向值可结合 `FeePolicyUpdated` 与 getter 复核。

## 8. LP 默认比例

默认手续费分配为 floor/node/issuer/platform=`6000/2000/1000/1000`。毕业触发排除 floor 并归一化非地板 4000，得到：

```text
LP node     5000 = 50%
LP creator  2500 = 25%
LP platform 2500 = 25%
```

若毕业前 param 5 已改变 fee node/issuer，按触发时实际值派生。毕业后 param 10/11 继续修改 creator/platform，node 为剩余值。LP 私有比例没有新增独立 getter；索引器从毕业前 fee policy 和后续 `ProposalExecuted(10/11)` 维护状态。

## 9. 交易与 sell reconciliation

前后端不得按现金金额或 pre-trade Supply 百分比主动拆单 buy/sell/pledgeBuy；合约没有对应最大交易字段。余额、授权、状态、`minSingleBuy`、滑点、报价定义域、20% 自付、70% 质押率和偿付仍是有效限制。

sell 后可能因 CurveTable 分段方向舍入或 ratchet price tick 余数产生 `floorPool-reserveCash` excess。合约先独立证明 `reserveCash+totalPledgeDebt` 覆盖 post-sell 完整曲线负债，并证明以 `reserveCash` 替换 `floorPool` 后仍覆盖完整供应地板承诺；任一证明失败即回滚。两项均通过后才把 excess 从地板记账重分类至 Market_Pool、设置 `floorPool=reserveCash` 并发出 `FloorPoolReconciled(excess)`。前端无需让用户手工预留 dust，监控必须索引该事件并确认提交态严格 `floorPool<=reserveCash`；不得实现任何数值 dust tolerance。

## 10. 事件同步清单

除现有 lifecycle/trade/revenue 事件外，至少同步：

- Platform：`TierEconomicPolicyUpdated`、`ScaleTierVersionUpdated`；
- Project：`FloorRatchet`、`FloorRatchetSkipped`、`RatchetThresholdUpdated`、`FloorPoolReconciled`、`FeePolicyUpdated`、`ProposalExecuted`、`LPFeeDistributed`；
- Curve/Registry：finalization/registration commitments，以最终 ABI 为准。

索引器从 manifest 的新 `deploymentStartBlock` 起同步，不合并上一版 Project 事件。

## 11. 部署后切换门槛

以下条件全部满足后，本文件才能改为 `VERIFIED LIVE` 并回填第 1 节：

1. Node `20.20.2` 基线下全量 test/build/release check 通过。
2. 新 513 点 CurveTable finalize/registered，manifest commitments 与生成器一致。
3. 新 Rules/Project/Platform/Multisig/Adapter/Hook 部署完成。
4. 默认与自定义 fee/tax split Project 的链上 getter 通过。
5. 真实 Project 的 `3482`、2% ratchet 配置、debt/full-supply invariants、完整 unpledge、sell reconciliation 的偿付证明/事件/提交态、无交易百分比上限、30k 节点与 maxNodes 验证通过；ratchet success/skip 强制边界由同一 source bundle 的本地合约测试通过，测试 Harness 不部署、不交付 ABI。
6. param 5/8/10/11/12 成功路径及禁用 id 拒绝路径通过。
7. 默认 LP 50/25/25、真实 AMM 双向 swap/LP/collect/claim 通过。
8. 使用本 source bundle 内的 `npm run verify:sepolia` 独立校验 manifest、source/runtime/curve hash、历史回执/事件和最终状态。
9. keyless handoff ZIP 在干净解压目录验证通过，最终 checksum 已回填。

旧 verifier 和上一版 46 笔回执不能替代以上 V2 验收。
