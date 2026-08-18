# SeedX Ethereum Sepolia 测试网对接说明

本文描述 2026-08-18 合约源码的下一次 Sepolia 对接要求。

> 当前状态：**predeployment**。交易上限删除、节点募集规则、曲线反解优化和平台聚合领取尚未声明已部署到 Sepolia。仓库现有 `deployments/sepolia.json` 是 2026-08-15 旧协议的历史链上证据，不得把其中地址、protocol version、source hash 或起始区块用于本轮源码。新部署完成并通过链上验收后，部署工程师必须生成新的 manifest 和 integration config。

## 本轮合约边界

本轮继续使用 `seedx-absolute-endpoint-normalized-tanh-v1` 生产曲线：513 点 finalized `ChunkedCurveTable`，绝对 Supply 锚点为：

- `P(30,000,000) = 0.001 stable/Token`；
- `P(60,000,000) = 0.002 stable/Token`；
- `P(300,000,000) = 0.01 stable/Token`；
- main 段按最后一段斜率继续外推。

曲线不按项目的 `S_open` 归一化或横向缩放。稳定币精度必须从合约 `decimals()` 读取；6 位测试币对应的价格整数和 commitment 不得直接复用于其他精度的生产稳定币。完整公式、离散化和 commitment 规则见 `docs/SeedX_Sepolia_Contract_Changes_20260812.md`。

2026-08-18 新增/变更如下：

1. 普通买入、普通卖出和质押加仓不再有现金金额或交易前供应量比例上限。旧交易上限字段、错误和 getter 已从 ABI 删除；`minSingleBuy`、余额、授权、状态、滑点、储备与质押安全条件仍生效。
2. `tokensForCash()` 改为单次曲线分段遍历加最终区间局部二分，并保持逐 wei 报价等价。本地回归中 GMT2 同类状态的 1,000 stable 反解为 `617,436` Gas，跨完整 513 点并进入 tail 的最坏曲线覆盖用例为 `5,434,237`，`cashAmount=uint256.max` 的生产 tail 反解在 6/18 位稳定币表上分别为 `1,399,012` / `1,406,048`；完整 Project 的 100,000 stable 买入、大额质押加仓和全余额卖出分别为 `10,760,332`、`7,411,260`、`7,321,864` Gas，均低于 EIP-7825 的 `16,777,216` 单交易限制。部署后仍须在真实地址和状态上重测。
3. 创建项目严格要求 `nodeCount * nodePrice == 30,000 * stableUnit`。推荐的最小/默认/最大示例分别为 `100 * 300`、`150 * 200`、`200 * 150`。
4. `CreateProjectParams` 新增 `maxNodesPerAddress`，要求 `1 <= maxNodesPerAddress <= nodeCount`，并在 Project 创建时永久固化。节点认购按地址累计数量检查该值，不再使用总节点数百分比。
5. `PlatformMultisig.batchClaimPlatformRevenue()` 可在一个多签 self-call 提案中处理最多 32 个 Project 的平台 fees/taxes。单项调用失败只记录事件，不回滚同批其他成功项；资金直接进入 Multisig。
6. `triggerGraduation()` 仅允许创建时固化的 issuer 发起；notice 到期后的 `executeGraduation()` 仍允许任意地址执行。

这些改动是 ABI breaking。旧 Project clone 和旧 PlatformMultisig 不可原地获得新行为；需要重新部署 Rules、Project implementation、Platform、Multisig，以及发布架构中绑定新地址的 Adapter/Hook。

## 前后端必须同步的 ABI 与调用

本仓库本轮只修改合约侧源码、测试、根 `abi/` 与交接文档，不修改前后端业务代码。前后端接包后必须完成：

- 从同一 predeployment handoff 的根 `abi/` 覆盖各自 ABI 副本并重新生成类型绑定；不要手工沿用旧 tuple 顺序。
- `SeedXPlatform.ScaleTierConfig` / `setScaleTier(...)` 删除旧交易比例字段；更新所有 encode、decode、缓存模型和表单映射。
- `SeedXPlatform.CreateProjectParams` 删除旧最大买入额字段并新增 `maxNodesPerAddress`；创建预览和提交前严格校验 `nodeCount * nodePrice == 30,000 * stableUnit`。
- `SeedXProject` 使用 `vestingConfig()` 读取 cliff 与总 vesting 周期；删除旧交易上限 getter 和错误解码。
- 买入、卖出和质押报价不得再主动按百分比或最大现金额拆单；仍要展示链上余额/授权、`minSingleBuy`、滑点和偿付约束错误。
- 平台收益页读取各 Project 的 `claimableFees(platformMultisig)` / `claimableTaxes(platformMultisig)`，按最多 32 个 Project 组成 `PlatformRevenueClaim[]`，编码 Multisig 自身为 target、value 为 0 的 `batchClaimPlatformRevenue` 提案；签名人 EOA 不得直接调用该 only-self 入口。
- 索引 `PlatformRevenueClaimProcessed` 和 `PlatformRevenueBatchCompleted`，分别展示每项成功/失败与批次汇总；失败项可进入后续批次重试。
- 毕业发起按钮必须同时满足毕业条件与 `connectedWallet == issuer`；毕业执行不增加 issuer 限制。
- 后端创建预览不得派生 `10 * S_open` 价格锚点；2x/10x 展示仍使用生产曲线固定 `x2=60,000,000` 与 `S_ref=300,000,000`。

## 部署与验收顺序

使用 Node.js `20.20.2`：

```bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
node scripts/check-release.js
```

predeployment handoff 不需要私钥，也不包含新合约地址。获得部署授权后应按以下顺序完成：

1. 根据目标稳定币实际 `decimals()` 重新生成生产曲线点与 hash，部署并 finalize CurveTable。
2. 部署新版 Rules/Project implementation/Multisig/Platform 及匹配的 Adapter/Hook，配置 Tier；不得复用旧 clone 或旧 Multisig 地址。
3. 部署脚本创建三个明确配置的真实 Project：SXSN=`100 * 300` 且保持 NodeSale；SXSG=`150 * 200`，UserA 以 `100 + 50` 完成认购；SXSR=`200 * 150`，UserD 以 `100 + 100` 完成认购。脚本另以 `eth_call` 证明 `100 * 200` 被拒绝，不广播必然回滚的交易。
4. UserB 对 SXSG、UserC 对 SXSR 分别执行普通 `1,000 USDGTest` 买入。每笔买入先读取 `estimateGas`，再以 30% 加固定缓冲生成交易 Gas limit；manifest 记录 estimate、limit、receipt gas、Supply/Token/平台费增量。
5. 两个 Project 均产生平台 fee 后，Owner 向 PlatformMultisig 提交以 Multisig 自身为 target 的批量领取，UserA 第二签触发执行。脚本和 verifier 必须验证两个 `FeesClaimed`、两个成功处理事件、零失败、两项目该区块后的 fee/tax claimable 均为零，以及 Multisig 稳定币精确增加两项 fee 之和。单项失败隔离继续由合约集成测试覆盖。
6. 大于交易前 Supply 的 SXSG 质押买入先以明确的 `12,000,000` Gas limit 执行 `staticCall`，再以同一 limit 发送交易；manifest 同时记录 provider 原始 estimate、limit、receipt gas、`16,777,216` cap 和 fallback 原因。当 Hardhat EDR 给出超过 cap 的保守估算但显式 static call 与交易均成功时，以低于 limit/cap 的成功 receipt 为验收依据。随后验证 outsider 发起毕业被拒绝、issuer 发起成功、notice 后另一账户执行成功，并完成真实 AMM 双向 Swap、手续费收集与分配。
7. 生成新的 deployment manifest、integration config、source bundle hash、deployment start block 与上述全部地址、交易和历史区块状态证据，再运行只读链上 verifier。

只有第 7 步全部通过后，前后端才能切换到新地址。现有 `verify:sepolia` 对旧 manifest 的成功不构成本轮发布证明。

## 数据与密钥边界

- predeployment handoff 是 keyless 包，仅包含源码、ABI、测试、脚本、说明和校验结果，不包含私钥、助记词、keystore 或测试账户凭据。
- 新部署地址和交易哈希只能由部署产物生成，不在本文硬编码。
- 前后端运行时应以新部署后的公共配置接口/manifest 为单一地址真相源。
- 本仓库的跨链桥仍是前后端 Relay 集成，不属于本轮 Solidity 修改范围。
