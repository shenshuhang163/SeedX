# SeedX Caller-Neutral Curve V2 Ethereum Sepolia 对接说明（VERIFIED LIVE）

> 当前状态：**VERIFIED LIVE / ETHEREUM SEPOLIA**。权威数据源为 `deployments/sepolia.json` 和由它生成的 `config/sepolia-integration.json`；protocol version `seedx_sepolia_20260830_ba689b51`。

权威合约与集成说明：[`SeedX_Caller_Neutral_Contract_Release_20260830.md`](SeedX_Caller_Neutral_Contract_Release_20260830.md)。

## 1. 已验证 manifest

| 配置 | 对接值 |
| --- | --- |
| chainId | `11155111` |
| protocolVersion | `seedx_sepolia_20260830_ba689b51` |
| sourceBundleHash | `0xba689b51bb3ba62733b01c8a1c84012f810da325d42b822709e5b681b35754b7` |
| deploymentStartBlock | `11596234` |
| USDGTest / decimals | `0xCC1BfB530bAD08Efd64EA7ccC12C44580D2090A9` / `6` |
| CurveTableRegistry | `0x0AaCE833Af34453F2cF791e765b6DD2FB5d1A3fA` |
| CurveTable | `0xe99f3BB3918b85220e340A798AF1fe2Bc0B79F95` |
| SeedXProjectRules | `0x308CAf5a29c9064C7838F18D4Ffbf40Dd44653De` |
| SeedXProject implementation | `0x4E09C1141D2fC7C217778Ea68bBc025c1Bc62907` |
| PlatformMultisig | `0xEaF4aa2f3471A09D0d2Dc0C68f408D5e8df1c236` |
| SeedXPlatform | `0x508e3706295f8460bfe2C32c90F20EaF5ebbDB6E` |
| Graduation adapter | `0xe566A403dA1baeaeE1e478627c1F99334136F17e` |
| Uniswap V4 hook | `0xAa161c3a3Dba4637Be9f5B416F5B28B792B1e200` |
| Official V4 PoolManager | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` |
| Official V4 PositionManager | `0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |
| UniversalRouter | `0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b` |
| StateView | `0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c` |
| Quoter | `0x61b3f2011a92d183c7dbadbda940a7555ccf9227` |
| curve paramsHash | `0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a` |
| curve pointsHash | `0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62` |
| SXSN node-sale Project | `0x9555226Cd06BA3E86211D1bDD4bB51249135f704` |
| SXSG graduated Project | `0xB26a85565d490A3ec07f07836b7160a25F30FdFc` |
| SXSR revenue Project | `0x5b2aa00eC015590359E000766085F8fF67964433` |
| SXSG poolId / protocol NFT tokenId | `0x93d8c72b7df3e76f4b4e86327359e8e7caeed8e4105b69ab70a63cab82f91186` / `38607` |
| Tier version | `3` (`scale=1`, `economic=2`, `distribution=3`) |

前后端必须同时使用此 manifest、由它生成的 integration config 和同一交付包内 ABI，不得混用其他部署的地址或类型绑定。索引器从区块 `11596234` 启动。

### 1.1 Caller-neutral 边界

链上已用普通 EOA `0x2916b0d1be1f9256120B06CBF47f0E81eA310C51`、EIP-7702 UserC `0x2CF4E1a34c560E29158c654bEFb1F8D28E71529F` 和部署合约 `0x1faE09B847E18B7B032Bb5ED63EDD980b12F9492`，分别完成 `createProject`、`subscribeNode`、`buy`、`sell`、`pledgeBuy`、`lockNode`，共 18 笔已确认业务交易。协议身份、资产、节点与记账均以精确 `msg.sender` 为准。

本次前端和后端代码未修改，以上证据不宣称 SeedX 应用已支持 Safe。现有应用中的 EOA-only、`eth_getCode` 或 `contract_wallet_not_allowed` 预检必须按 caller-neutral handoff 调整，才能让 MetaMask EIP-7702 路径使用新合约；Safe/普通合约的连接、提案执行和 ERC-1271 链下签名仍是独立应用层适配。旧 Platform/Project 地址继续保持旧行为，不得与本 manifest 混用。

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

相对紧邻上一版，该 16-field tuple、`createProject` selector 和完整 ABI schema 均不变；已接入上一版 ABI 的系统无需重新生成类型。仍必须替换全部合约地址与生成 config，并更新四个 split 字段的创建表单/后端校验语义；交付包 ABI 是一致性核对的权威副本。

### 3.2 表单规则

- 读取 `tierEconomicPolicy(scaleTier)` 展示当前买/卖/盈利税率；fallback 3%/5%/20%，只读，不允许 issuer 编辑。
- 读取 `tierDistributionPolicy(scaleTier)` 展示当前 floor/node/issuer/platform 默认值；floor/platform 只读，不允许 issuer 编辑。
- fee/tax 的 node/issuer 可分别编辑：每组 `0/0` 使用当前 Tier 默认值；否则 node+issuer 必须等于 `3000`。fee 还需预检归一化 LP creator+platform 至少 10%；tax 只校验合计。
- 管理员 policy 更新会递增 `scaleTierVersion`；提交前重新读 version，避免 `ScaleTierChanged`。
- 严格校验 `nodeCount*nodePrice==30,000*stableUnit` 和 `1<=maxNodesPerAddress<=nodeCount`；Tier min/default/max 继续生效。

## 4. 管理后台

仅 `platformAdmin` 可调用：

```text
setTierEconomicPolicy(scaleTier,buyFeeRate,sellFeeRate,profitTaxRate)
setTierDistributionPolicy(scaleTier,floorBps,nodeBps,issuerBps,platformBps)
```

当前 `platformAdmin=0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92`。链上历史块 `eth_call` 负面证明显示 UserA 调用任一 setter 都返回 `Unauthorized (0x82b42900)`；创建调用提交 fee `1600/1500=3100` 返回 `InvalidConfig (0x35be3ac8)`。当前 version 依次为 scale `1`、economic `2`、distribution `3`。

管理后台必须：

- 显示“仅影响之后创建的新 Project”；
- 提交前确认 Tier 已 enabled；
- 使用 1e6 rate denominator 和 0.01% 步长；
- distribution 使用 10000 bps 分母，要求 floor+platform=`7000`、node+issuer=`3000`，并先在调用前预检毕业 LP 可派生；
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

索引器从 manifest 的 `deploymentStartBlock=11596234` 起同步，不合并上一版 Project 事件。

## 11. VERIFIED LIVE 验收结果

以下条件已完成：

1. Node `20.20.2` 基线下全量 test/build/release check 通过。
2. 新 513 点 CurveTable finalize/registered，manifest commitments 与生成器一致。
3. 新 Rules/Project/Platform/Multisig/Adapter/Hook 部署完成。
4. Tier v3 economic/distribution policy、SXSN 自选 fee `1500/1500` 与 tax `2500/500`、SXSG `0/0` 默认、SXSR 显式默认、3100 非法合计回滚均通过；非管理员 setter 负面证明通过。
5. 真实 Project 的 `3482`、2% ratchet 配置、debt/full-supply invariants、完整 unpledge、sell reconciliation 的偿付证明/事件/提交态、无交易百分比上限、30k 节点与 maxNodes 验证通过；ratchet success/skip 强制边界由同一 source bundle 的本地合约测试通过，测试 Harness 不部署、不交付 ABI。
6. 本 source bundle 的合约测试验证 param 4-9、1-3 拒绝、目标/派生 node 双重 20% 边界；10-12 原行为保持。
7. SXSG 默认 LP 50/25/25、真实 AMM 双向 swap、第三方 LP add/remove、collect/distribute 和节点领取通过；协议 NFT 锁定、迁移后债务/临时 allowance 清零。
8. PlatformMultisig 对 SXSG/SXSR 一次聚合领取 2 项平台手续费，成功 2、失败 0，实际到账 `2,256,704,775` 个稳定币最小单位。
9. 使用本 source bundle 内的 `npm run verify:sepolia` 独立校验 manifest、source/runtime/curve hash、回执/事件和最终状态；caller-compatibility 记录另对三类 actor、六个入口的 18 笔业务回执逐笔复核通过。

manifest 已记录 `liveAcceptanceVerified=true`、`curveV2AcceptanceVerified=true`、`economicPolicyVerified=true`、`distributionPolicyVerified=true`、`graduationVerified=true`、`graduationTestedAgainstOfficialUniswapV4=true`。`testOnlyShortGraduationTiming=true` 仅代表测试网加速配置，前后端不得解释为生产时间参数。
