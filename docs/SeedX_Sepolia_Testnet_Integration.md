# SeedX Ethereum Sepolia 测试网对接说明

本文描述 2026-08-18 已验证 Sepolia 合约发布的对接要求。

> 当前状态：**VERIFIED LIVE**。Protocol version 为 `seedx_sepolia_20260818_8182b971`，source bundle hash 为 `0x8182b97160361636824803846fc3cd133b42c11819d556e2c1c561da2b2ca276`，deployment start block 为 `11514481`。`liveAcceptanceVerified=true`、`graduationVerified=true`，只读 `verify:sepolia` 已复核 46 笔关键交易回执/事件。

## 当前 Sepolia 地址

| 合约/项目 | 地址 |
| --- | --- |
| USDGTest | `0xc21Ce8039312D91dCbe1632D0fB8bed5C1d078A4` |
| CurveTableRegistry | `0x5638237af213032D7bAfBD9F5632f4eFc5748Ffc` |
| ChunkedCurveTable | `0xF06aF5C8686E77F5c4A3A9409116daf017E3A891` |
| SeedXProjectRules | `0xb94Fb0b7110453EA88cb4a203A90266A5852C461` |
| SeedXProject implementation | `0xB8cfa8050B66D23C97cd3eC82b4b5d3BAFf4D710` |
| PlatformMultisig | `0x379BCE69A135cd63f9C6E58ff74f8c1FE52b20e2` |
| SeedXPlatform | `0xaFC9Ac19E6591016e0dC774D0d3e0094de7337fE` |
| UniswapV4GraduationAdapter | `0xAFAbA632ae0cf52387Cd5A87De69376A384BE1Aa` |
| SeedXUniswapV4Hook | `0x0E9A4E4AAef3063cbD5F306B632eDa1eC0186200` |
| SXSN `100 * 300` | `0x688702dEEf3f98Bd4D0C37AA2b1EAc8cBafA85e7` |
| SXSG `150 * 200` | `0x477b2A400213677A19C692D6d34ebE74dDC3fAbA` |
| SXSR `200 * 150` | `0x7A467958DBE810E6Cf4d7310Ba0fA864153e4d52` |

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

- 从同一 verified live handoff 的根 `abi/` 覆盖各自 ABI 副本并重新生成类型绑定；不要手工沿用旧 tuple 顺序。
- `SeedXPlatform.ScaleTierConfig` / `setScaleTier(...)` 删除旧交易比例字段；更新所有 encode、decode、缓存模型和表单映射。
- `SeedXPlatform.CreateProjectParams` 删除旧最大买入额字段并新增 `maxNodesPerAddress`；创建预览和提交前严格校验 `nodeCount * nodePrice == 30,000 * stableUnit`。
- `SeedXProject` 使用 `vestingConfig()` 读取 cliff 与总 vesting 周期；删除旧交易上限 getter 和错误解码。
- 买入、卖出和质押报价不得再主动按百分比或最大现金额拆单；仍要展示链上余额/授权、`minSingleBuy`、滑点和偿付约束错误。
- 平台收益页读取各 Project 的 `claimableFees(platformMultisig)` / `claimableTaxes(platformMultisig)`，按最多 32 个 Project 组成 `PlatformRevenueClaim[]`，编码 Multisig 自身为 target、value 为 0 的 `batchClaimPlatformRevenue` 提案；签名人 EOA 不得直接调用该 only-self 入口。
- 索引 `PlatformRevenueClaimProcessed` 和 `PlatformRevenueBatchCompleted`，分别展示每项成功/失败与批次汇总；失败项可进入后续批次重试。
- 毕业发起按钮必须同时满足毕业条件与 `connectedWallet == issuer`；毕业执行不增加 issuer 限制。
- 后端创建预览不得派生 `10 * S_open` 价格锚点；2x/10x 展示仍使用生产曲线固定 `x2=60,000,000` 与 `S_ref=300,000,000`。

## 已完成的部署与验收

使用 Node.js `20.20.2`：

```bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
node scripts/check-release.js
```

本轮已按以下顺序完成：

1. 按 6 位 `USDGTest` 生成、部署并 finalize 513 点 CurveTable；`paramsHash` 和 `pointsHash` 与生成器一致。
2. 部署新 Rules/Project implementation/Multisig/Platform 及匹配 Adapter/Hook，配置 Tier，未复用旧 clone 或旧 Multisig。
3. 创建 SXSN=`100 * 300` 并保持 NodeSale；SXSG=`150 * 200` 由 UserA 以 `100 + 50` 完成认购；SXSR=`200 * 150` 由 UserD 以 `100 + 100` 完成认购。区块 `11514520` 的 `eth_call` 证明 `100 * 200` 被拒绝，未广播必然回滚的交易。
4. UserB 对 SXSG 单笔买入 `1,000 USDGTest`：estimate/limit/receipt Gas 为 `1,042,805 / 1,405,646 / 1,019,412`，区块 `11514546`。UserC 对 SXSR 单笔买入 `1,000 USDGTest`：`1,039,961 / 1,401,949 / 1,016,612`，区块 `11514549`。
5. 两个 Project 各产生 `1.5 USDGTest` 平台 fee。Owner 在区块 `11514550` submit，UserA 在区块 `11514551` 第二签执行 Multisig self-call；2 项成功、0 项失败，两项目 claimable 清零，Multisig 精确增加 `3 USDGTest`。
6. SXSG 完成交易前 Supply `150%` 的质押买入：`12,000,000` Gas static call 成功，provider estimate `7,514,707`，receipt Gas `7,245,464`，区块 `11514556`。Issuer/Owner 在区块 `11514564` 发起毕业，notice 到期后非 issuer UserC 在区块 `11514566` 执行；随后完成真实 AMM 双向 Swap、第三方 LP 增减、手续费收集与分配。
7. 新 manifest、integration config、source hash、起始区块、地址与历史回执证据已生成；只读 verifier 对 46 笔关键交易全部通过。

上述 7 步已全部通过。前后端可按本文与新 integration config 切换到新地址；不得混用旧 protocol version、ABI 或起始区块。

## 数据与密钥边界

- verified live handoff 是 keyless 包，包含公开 manifest、integration config、源码、ABI、测试、脚本、说明和校验结果，不包含私钥、助记词、keystore、progress/fork 文件或测试账户凭据。
- 本文中的地址来自本次已验证部署产物；完整交易哈希、事件和历史状态证据以 `deployments/sepolia.json` 为准。
- 前后端运行时应以新部署后的公共配置接口/manifest 为单一地址真相源。
- 本仓库的跨链桥仍是前后端 Relay 集成，不属于本轮 Solidity 修改范围。
