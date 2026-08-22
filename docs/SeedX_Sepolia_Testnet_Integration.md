# SeedX Curve V2 Ethereum Sepolia 对接说明（PREDEPLOYMENT UPDATE）

> 当前状态：**PREDEPLOYMENT / 2026-08-22 REVENUE DISTRIBUTION UPDATE**。本版新地址、起始区块、source bundle hash 与验收 commitments 尚未生成；不得用占位值。下面的 `20260821` manifest 仅为上一版已验证基线，不能用于验收本次新行为。

权威业务与 ABI 说明：[`SeedX_Curve_V2_Contract_Handoff_20260821.md`](SeedX_Curve_V2_Contract_Handoff_20260821.md)。

## 1. 上一版已验证 manifest（仅基线）

| 配置 | 对接值 |
| --- | --- |
| chainId | `11155111` |
| protocolVersion | `seedx_sepolia_20260821_22d71686` |
| sourceBundleHash | `0x22d7168618d2674546aeae149eaec03055cb3fdfa13830ddafacd3a03f8c2a92` |
| deploymentStartBlock | `11535261` |
| USDGTest / decimals | `0xF3132573De630EB84F4f7C3939AC8Bd08Fd97a89` / `6` |
| CurveTableRegistry | `0x1Fb6159cce1fa86CE20e2e19B13c8f8239677817` |
| CurveTable | `0x09dD927bCc5D3100EcB3C5c7F8d5239F18C471fe` |
| SeedXProjectRules | `0xF7ac2f9F69c18568635186CD98a74d8Aa6B8ca8e` |
| SeedXProject implementation | `0x1E7E7124bf46b5e74f8E0A2E90254EA0769DbD82` |
| PlatformMultisig | `0x0fC7f12fC5aFCe2C0663dbBE6FE80FAFFA64D16B` |
| SeedXPlatform | `0x633a8B7668370dC2444162435C58C1534E488943` |
| Graduation adapter | `0x315F2BbabF85C4eaE0DD70275f95F35738d4F025` |
| Uniswap V4 hook | `0x71409d176a73CED181B4ef2668ea727ca615A200` |
| Official V4 PoolManager | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` |
| Official V4 PositionManager | `0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |
| UniversalRouter | `0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b` |
| StateView | `0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c` |
| Quoter | `0x61b3f2011a92d183c7dbadbda940a7555ccf9227` |
| curve paramsHash | `0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a` |
| curve pointsHash | `0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62` |
| SXSN node-sale Project | `0x4f52CBA7293f087a9adF378F2B9f9651aE26a467` |
| SXSG graduated Project | `0xC0f7aC63A151A52A8b27a91432Dc0287c8e9EDd5` |
| SXSR revenue Project | `0x848e477e28C5fb5165a3F6B74F70499aa8d4Dde3` |

这些地址不含本次 distribution policy 与治理修改。新版部署完成后，前后端必须同时切换到新 manifest、由它生成的 integration config 和同一交付包内 ABI；新索引起点以新 manifest 为准，不得继续把 `11535261` 当作本次起点。

## 2. Curve V2 显示与报价

- model：`seedx-derived-endpoint-normalized-tanh-v2`；
- `x1=30,000,000 Token`；
- `x2` 由 `rho=96/170` 派生，18 位 Token 下为 `45,470,513.165870116091000250`；
- 稳定币精度必须在 6–18 位之间；低于 6 位的稳定币不得用于 Curve V2 部署；
- `x3=S_ref=300,000,000 Token`，`P(x3)=5*F_open`；
- 513 点 finalized production table，x3 后按 main tail 继续外推；
- Project `floorAllocationBps()` 对 canonical V2 返回精确 `3482`，round-half-up，不是 3481。

前端图表和后端 quote 不得硬编码 `x2=60,000,000`，不得展示旧 2x/10x 锚点，不得从 `S_open` 派生 x2/x3。所有整数报价使用链上 CurveTable 或与最终 commitments 绑定的同一生成结果。

`3482` 表示 buy/pledgeBuy 曲线侧净资金的 floor allocation；fee/tax floor 是 Project 当前四向 policy 中的另一项，fallback 为 `6000` 但可由 Tier 管理员设置未来项目、并由 Project 治理调整。UI 必须用不同标签展示。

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

相对 `20260821`，该 16-field tuple 与 `createProject` selector 保持不变；但四个 split 字段语义已经变化。Platform 还新增 setter/getter/event，Project 治理允许列表也已变化，因此“只替换合约地址、不更新 ABI/治理配置”不能完成本次集成。

### 3.2 表单规则

- 读取 `tierEconomicPolicy(scaleTier)` 展示当前买/卖/盈利税率；fallback 3%/5%/20%，只读，不允许 issuer 编辑。
- 读取 `tierDistributionPolicy(scaleTier)` 展示当前 floor/node/issuer/platform；fallback `6000/2000/1000/1000`，只读，不允许 issuer 编辑。
- fee/tax 的 legacy node/issuer 字段仅作 acknowledgement：每组 `0/0` 接受当前 Tier policy；非零值必须与当前 Tier node/issuer 完全一致。
- 管理员 policy 更新会递增 `scaleTierVersion`；提交前重新读 version，避免 `ScaleTierChanged`。
- 严格校验 `nodeCount*nodePrice==30,000*stableUnit` 和 `1<=maxNodesPerAddress<=nodeCount`；Tier min/default/max 继续生效。

## 4. 管理后台

仅 `platformAdmin` 可调用：

```text
setTierEconomicPolicy(scaleTier,buyFeeRate,sellFeeRate,profitTaxRate)
setTierDistributionPolicy(scaleTier,floorBps,nodeBps,issuerBps,platformBps)
```

管理后台必须：

- 显示“仅影响之后创建的新 Project”；
- 提交前确认 Tier 已 enabled；
- 使用 1e6 rate denominator 和 0.01% 步长；
- distribution 使用 10000 bps 分母，四项精确合计 10000，并先在调用前预检毕业 LP 可派生；
- 索引 `TierEconomicPolicyUpdated`、`TierDistributionPolicyUpdated` 与 `ScaleTierVersionUpdated`；
- 更新成功后刷新 Tier cache 和未提交创建页；
- 不尝试批量改写存量 Project 的费率或分配。

兼容 getter `FIXED_FLOOR_BPS()` / `FIXED_PLATFORM_BPS()` 只表示 fallback 默认，不是当前 Tier 固定值；后台必须以 `tierDistributionPolicy(scaleTier)` 为准。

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
| 4/5/6 | fee floor/issuer/platform；显示派生 node=`10000-floor-issuer-platform` |
| 7/8/9 | tax floor/issuer/platform；显示派生 node=`10000-floor-issuer-platform` |
| 10 | Graduated 后 LP creator bps |
| 11 | Graduated 后 LP platform bps |
| 12 | ratchet threshold，100..2000 bps |
| 1-3 | 不展示、不提交 |

所有合法 id 仍执行单次调整最多 20% 规则；param 4-9 同时约束直接目标 share 与派生 node share。fee/tax 创建后独立治理。索引 `ProposalCreated`、`VoteCast`、`ProposalTallied`、`ProposalExecuted`；4-9 的最终四向值结合 `ProposalExecuted.paramId`、`FeePolicyUpdated` 与 getter 复核。

## 8. LP 默认比例

fallback 默认手续费分配为 floor/node/issuer/platform=`6000/2000/1000/1000`。毕业触发排除当时实际 fee floor 并归一化实际非地板值；在 fallback 下得到：

```text
LP node     5000 = 50%
LP creator  2500 = 25%
LP platform 2500 = 25%
```

若 Tier policy 或毕业前 param 4-6 已改变 fee 四向值，按触发时实际值派生。毕业后 param 10/11 继续修改 creator/platform，node 为剩余值。LP 私有比例没有新增独立 getter；索引器从毕业前 fee policy 和后续 `ProposalExecuted(10/11)` 维护状态。

## 9. 交易与 sell reconciliation

前后端不得按现金金额或 pre-trade Supply 百分比主动拆单 buy/sell/pledgeBuy；合约没有对应最大交易字段。余额、授权、状态、`minSingleBuy`、滑点、报价定义域、20% 自付、70% 质押率和偿付仍是有效限制。

sell 后可能因 CurveTable 分段方向舍入或 ratchet price tick 余数产生 `floorPool-reserveCash` excess。合约先独立证明 `reserveCash+totalPledgeDebt` 覆盖 post-sell 完整曲线负债，并证明以 `reserveCash` 替换 `floorPool` 后仍覆盖完整供应地板承诺；任一证明失败即回滚。两项均通过后才把 excess 从地板记账重分类至 Market_Pool、设置 `floorPool=reserveCash` 并发出 `FloorPoolReconciled(excess)`。前端无需让用户手工预留 dust，监控必须索引该事件并确认提交态严格 `floorPool<=reserveCash`；不得实现任何数值 dust tolerance。

## 10. 事件同步清单

除现有 lifecycle/trade/revenue 事件外，至少同步：

- Platform：`TierEconomicPolicyUpdated`、`TierDistributionPolicyUpdated`、`ScaleTierVersionUpdated`；
- Project：`FloorRatchet`、`FloorRatchetSkipped`、`RatchetThresholdUpdated`、`FloorPoolReconciled`、`FeePolicyUpdated`、`ProposalExecuted`、`LPFeeDistributed`；
- Curve/Registry：finalization/registration commitments，以最终 ABI 为准。

索引器从 manifest 的新 `deploymentStartBlock` 起同步，不合并上一版 Project 事件。

## 11. 本次待完成验收

以下条件必须在新部署标记 live 前完成；当前仍为 PREDEPLOYMENT：

1. Node `20.20.2` 基线下全量 test/build/release check 通过。
2. 新 513 点 CurveTable finalize/registered，manifest commitments 与生成器一致。
3. 新 Rules/Project/Platform/Multisig/Adapter/Hook 部署完成。
4. distribution fallback、自定义管理员 policy、Tier version、创建 `0/0`/精确匹配/不匹配、fee/tax 同值初始化和存量隔离通过。
5. 真实 Project 的 `3482`、2% ratchet 配置、debt/full-supply invariants、完整 unpledge、sell reconciliation 的偿付证明/事件/提交态、无交易百分比上限、30k 节点与 maxNodes 验证通过；ratchet success/skip 强制边界由同一 source bundle 的本地合约测试通过，测试 Harness 不部署、不交付 ABI。
6. param 4-12 成功路径、1-3/非法 id 拒绝路径，以及 4-9 目标/派生 node 双重 20% 边界通过。
7. 默认 LP 50/25/25、真实 AMM 双向 swap/LP/collect/claim 通过。
8. 使用本 source bundle 内的 `npm run verify:sepolia` 独立校验 manifest、source/runtime/curve hash、历史回执/事件和最终状态；manifest 列出的全部关键交易回执必须通过。
9. keyless handoff ZIP 由同一 source bundle 构建；接包方须以构建输出的 SHA-256 在干净解压目录复验。

新版 manifest 尚不得宣称 `liveAcceptanceVerified=true`。完成上述验证后才可记录新的验收标志；测试网加速配置仍不得解释为生产时间参数。
