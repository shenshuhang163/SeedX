# SeedX Sepolia 合约变更说明（2026-08-12，2026-08-18 协议更新）

本文供前端、后端和部署工程师对接 2026-08-18 已验证的 Sepolia 全量新合约。旧项目和旧地址不迁移；所有应用配置、ABI、曲线承诺和索引起始区块必须以本次部署生成的新 handoff 为准。

> 发布状态：**VERIFIED LIVE**。Protocol version 为 `seedx_sepolia_20260818_8182b971`，source bundle hash 为 `0x8182b97160361636824803846fc3cd133b42c11819d556e2c1c561da2b2ca276`，deployment start block 为 `11514481`。`liveAcceptanceVerified` 和 `graduationVerified` 均为 `true`，只读 `verify:sepolia` 已重验 46 笔关键交易回执与事件。

## 1. Standard Production Curve V1

### 1.1 数学模型

- 模型标识：`seedx-absolute-endpoint-normalized-tanh-v1`。
- 曲线使用**绝对 Token Supply 坐标**，不按项目开盘供应 `S_open` 归一化，也不因节点数或节点价格变化而横向缩放。
- flat 段：`p0(S) = F_open`，`0 <= S <= x1`。
- shoulder 段：令 `u = (S - x1) / (x2 - x1)`，则：

  ```text
  G(u) = [tanh(alpha * (u - beta)) - tanh(-alpha * beta)]
         / [tanh(alpha * (1 - beta)) - tanh(-alpha * beta)]

  p1(S) = F_open + K * G(u)
  ```

  端点归一化保证 `G(0)=0`、`G(1)=1`，因此 shoulder 与 flat/main 在 `x1`、`x2` 连续。
- main 段：`p2(S) = m2 * S + b2`，其中 Standard V1 为 `m2 = F_open / x1`、`b2 = 0`；main 段无设计硬上限，CurveTable 使用最后一段斜率向 `S_ref` 以上继续外推。

Standard V1 固定参数如下：

| 参数 | 人类可读值 | 链上/生成器含义 |
| --- | ---: | --- |
| `F_open` | `0.001` stable / Token | 由 `stableUnit / 1000` 生成 |
| `x1` | `30,000,000` Token | flat 结束 |
| `x2` | `60,000,000` Token | shoulder 结束 |
| `K` | `0.001` stable / Token | shoulder 价格增量 |
| `alpha` | `3.830016096309075` | `alphaWad = 3830016096309075000` |
| `beta` | `0.5` | `betaWad = 500000000000000000` |
| `c0` | `45,000,000` Token | `x1 + beta * (x2 - x1)` |
| `S_ref` | `300,000,000` Token | 固定 10x 价格锚点 Supply |
| `P_ref` | `0.01` stable / Token | `10 * F_open` |

`alpha` 解 `alpha / (2 * tanh(alpha / 2)) = 2`，使 shoulder 中点斜率为 main 段斜率的 2 倍；`beta=0.5` 使 shoulder 关于 `c0` 对称。

固定价格锚点为：

- `P(30,000,000) = 0.001`；
- `P(45,000,000) = 0.0015`；
- `P(60,000,000) = 0.002 = 2 * F_open`；
- `P(300,000,000) = 0.01 = 10 * F_open`；
- main 继续外推时，`P(600,000,000) = 0.02`。

“2x / 10x”指上述固定绝对 Supply 锚点，不表示 `P(2 * S_open)` 或 `P(10 * S_open)`。前后端不得继续推导 `referenceSupply = 10 * S_open`，Platform 也不再用该派生点作为项目创建校验。

### 1.2 513 点、离散化与承诺

- `scripts/lib/curve.js` 的确定性生成器输出 513 个点，即 512 个线性区间：1 个 flat 区间、510 个 shoulder 区间、1 个 main 锚定区间。
- shoulder 第 `i` 个供应点（`i=1..510`）为 `x1 + floor((x2-x1)*i/510)`；价格计算使用 1e36 内部定点精度，非负比值统一用 `(numerator + denominator/2) / denominator` round-to-nearest。生成器以最多 256 项 Taylor 累加实现定点 `exp`，再由 `(exp(2v)-1)/(exp(2v)+1)` 得到定点 `tanh`；链上不实时计算 `tanh`。
- 点表分批写入 `ChunkedCurveTable`，完成后调用 `finalize()`；生产表在 finalization 后不可追加或替换点。
- `paramsHash` 承诺模型标识和完整参数元组；`pointsHash = keccak256(abi.encode(supplies, prices))` 承诺逐点整数结果。CI、部署脚本和只读验证必须重新生成并逐 hash 比对。

对于 18 位项目 Token 与 Sepolia 6 位 `USDGTest`，canonical commitment 为：

```text
paramsHash = 0xbd23b22ade5f31641d915eb93fc53a8aa8b6f0e8b8d129bcd2c126f27b7b0fa5
pointsHash = 0x93ac31994dc4f06bfb771adad1c31638b80e6148666b0e144b2ce754ffd1258b
pointCount = 513
productionTable = true
```

稳定币精度变化会改变原始价格整数、`paramsHash` 和 `pointsHash`。生产稳定币地址与 `decimals()` 确定后必须按实际 `stableUnit` 重新生成生产 commitment；不得复用上面的 6 位 hash，但人类可读价格和 Supply 锚点保持不变。

### 1.3 节点配置对开盘位置和资金深度的影响

`Node_Token_Unit = floor(nodePrice * 10^18 / F_open)`，`S_open = nodeCount * Node_Token_Unit`（Token 最小单位）。节点配置只决定项目从绝对曲线的哪个 Supply 开盘，以及从该位置推进到固定锚点所需的资金，不改变曲线形状。忽略手续费和最小单位取整尾差：

| 节点配置 | 募集额 | `S_open` | 到 `x2`/2x 新增资金 | 到 `S_ref`/10x 新增资金 |
| --- | ---: | ---: | ---: | ---: |
| `100 * 300` | `30,000` | `30,000,000` | `45,000` | `1,485,000` |
| `150 * 200` | `30,000` | `30,000,000` | `45,000` | `1,485,000` |
| `200 * 150` | `30,000` | `30,000,000` | `45,000` | `1,485,000` |

`SeedXPlatform.nodeRaiseTarget()` 固定返回 `30,000 * stableUnit`。创建项目时 `nodeCount * nodePrice` 必须严格等于该值；不接受近似值或取整容差。推荐 Tier 使用节点数 `100/150/200` 与对应单价 `300/200/150` 作为最小/默认/最大示例。由于总募集额固定，这三组配置的 `S_open` 与后续曲线资金深度完全一致；节点配置只改变参与价格与治理粒度。

## 2. 稳定币精度

- Platform 构造时直接调用稳定币合约的 `decimals()`，并固化 `stableDecimals` 与 `stableUnit = 10 ** stableDecimals`。
- Project 初始化时再次读取同一稳定币的 `decimals()`；不假设稳定币固定为 18 位或 6 位。
- 通用稳定币接口接受 `decimals <= 18`、有代码、非 rebase、无转账税且收发精确到账的 ERC-20。每次稳定币转入和转出均校验发送方与接收方的实际余额差。Standard V1 还要求 `decimals >= 3`，因为 `F_open = stableUnit / 1000` 必须能精确表示；更低精度不得用于该生产曲线。
- 精度不是管理员参数，管理员不能手工填写或修改，避免配置值与 Token 合约事实不一致。
- Sepolia 的 `USDGTest` 为 6 位精度；应用应优先读取 `SeedXPlatform.stableDecimals()` / `stableUnit()` 或 handoff 配置，不要在业务代码中写死 6。

## 3. 删除交易上限与曲线反解 Gas 优化

- 协议 ABI 和执行路径已完全删除 `maxSingleTradeBps`、`maxSingleBuy`、`SingleTradeLimit` 以及普通买入、普通卖出、质押加仓的现金/供应量比例上限。测试网和生产代码使用同一语义，不存在环境 sentinel 或生产 1% 默认值。
- 仍保留余额、授权、生命周期状态、`minSingleBuy`、曲线定价、滑点、现金储备不变量、质押 20% 自付比例、70% 总质押率及整数定义域/溢出检查。这些是安全或偿付约束，不是人为单笔购买数量限制。
- `CurveTable.tokensForCash()` 与 `ChunkedCurveTable.tokensForCash()` 改为一次顺序遍历定位现金落入的曲线区间，只在最终分段或 tail 内局部二分；不再为二分的每个候选供应量反复从起点积分 513 点。优化保持与原算法逐 wei 等价。
- 本地回归中，GMT2 同类状态下 1,000 stable 的反解执行 Gas 为 `617,436`，跨完整 513 点并进入 tail 的最坏曲线覆盖用例为 `5,434,237`，`cashAmount=uint256.max` 的生产 tail 反解在 6/18 位稳定币表上分别为 `1,399,012` / `1,406,048`；完整 Project 路径的 `buy(100,000 stable)`、`pledgeBuy(250,000,000 Token)` 与全余额 `sell` 分别为 `10,760,332`、`7,411,260`、`7,321,864` Gas，均低于 [EIP-7825](https://eips.ethereum.org/EIPS/eip-7825) 的 `16,777,216` 单交易 Gas 上限。Sepolia 真实状态另已完成两笔 1,000 USDGTest 普通买入，回执 Gas 分别为 `1,019,412` 与 `1,016,612`；150% 交易前 Supply 的质押买入使用 `12,000,000` 显式 limit，receipt Gas 为 `7,245,464`。

## 4. 节点创建与认购规则

- `CreateProjectParams` 新增 `maxNodesPerAddress`，要求 `1 <= maxNodesPerAddress <= nodeCount`，Project 初始化后永久固化。`subscribeNode(amount)` 按地址累计检查 `nodeSoldBy[user] + amount <= maxNodesPerAddress`，不再从 `nodeCount` 的百分比派生上限。
- 节点数量和单节点价格必须在 Tier 范围内，并严格满足 `nodeCount * nodePrice == 30,000 * stableUnit`。前后端创建预览和提交前必须执行同一整数校验。

- `nodeSaleDuration` 已是 `ScaleTierConfig` 的 Platform 管理员配置参数，必须大于 0；不是 `CreateProjectParams` 中可由 Issuer 编辑的参数。
- Project 初始化时使用创建时冻结的 Tier 值计算 `nodeSaleDeadline = block.timestamp + nodeSaleDuration`。之后更新同名 Tier 不会追溯改变存量 Project 的 deadline。
- Sepolia Tier 使用 `nodeSaleDuration = 7 days`。前端创建页应把该值作为只读 Tier 规则展示；项目详情和后端状态判断应读取 Project 的 `nodeSaleDeadline`。

## 5. 节点释放周期

- `ScaleTierConfig` 包含 `nodeVestingCliffDuration` 与 `nodeVestingTotalDuration`，要求 `cliff > 0` 且 `total > cliff`。
- 节点在 `lockStart + cliff` 前不可领取；之后按秒线性释放，至 `lockStart + total` 全部释放：`vested = totalLocked * (elapsed - cliff) / (total - cliff)`。
- `claimUnlocked()` 每次领取 `vested - claimed`，因此可按任意频率调用；“释放频率”不需要额外链上参数。
- 两个时长由 Tier 配置并在 Project 创建时固化。Sepolia 加速测试值为 `120` 秒 cliff、`1200` 秒总周期；生产式配置为 30 天 cliff、365 天总周期。
- `vestingConfig()` 返回 Project 创建时固化的 cliff 与总周期；应用不应从后续可能更新的 Platform Tier 推断旧 Project。

## 6. 毕业发起与执行权限

- `triggerGraduation()` 仅允许创建时永久固化的 `issuer` 调用。即使换手率、最短交易时长和其他毕业条件均满足，非 issuer 调用仍以 `Unauthorized` 回滚。
- 成功发起后进入不可逆的 `graduating` 状态；`GraduationAnnounced.caller` 必须等于 issuer。
- `executeGraduation()` 在 notice 到期后保持 permissionless，任何地址都可执行。这保证 issuer 在已经发出不可逆公告后离线也不会阻断 AMM 迁移。
- 前端 `canTriggerGraduation` 必须同时检查状态/毕业条件和 `connectedWallet == issuer`，不得只检查 `Trading` 状态；`canExecuteGraduation` 不应增加 issuer 限制。
- 后端构造 `triggerGraduation` 交易前必须把认证钱包与链上 Project `issuer()` 比对；构造 `executeGraduation` 只校验状态和 notice。前端禁用按钮不是安全边界，最终权限由合约执行。
- Sepolia 生命周期验收应由 issuer（当前部署脚本中的 Owner）发起，再由另一个测试账户执行；回执必须断言 `GraduationAnnounced.caller == issuer`。

## 7. 收益记账、领取与精度

- 节点奖励累计器内部精度提升为 `1e36`，分配与用户结算使用 `Math.mulDiv`。
- 全局分配尾差和用户结算尾差跨交易累计，不会因为稳定币是 6 位或小额高频交易而系统性丢失节点收益。
- `claimableFees(address)` 与 `claimableTaxes(address)` 已包含尚未写入用户余额的 lazy 节点收益，是应用唯一应使用的可领取查询。
- `claimFees()`、`claimTaxes()` 和相应事件保持不变。内部累计器、checkpoint 和 remainder 不属于公共 ABI。
- `LPFeeDistributed.nodePart` 表示本次实际保留给节点的整数稳定币金额；已确定的整单位尾差并入 `platformPart`，因此 `nodePart + creatorPart + platformPart == distributedUsdt`。
- 每个 Project 仍按 `msg.sender` 领取，因此平台收款身份必须是创建时固化的 `PlatformMultisig`。新版 Multisig 提供 `batchClaimPlatformRevenue(PlatformRevenueClaim[])`：签名人提交以 Multisig 自身为 target 的现有多签交易，达到阈值后一次处理最多 32 个 Project，可分别选择 fees、taxes 或两者。
- 批次先校验每个 Project 地址有代码且至少选择一种收入。实际领取逐项隔离：某个 Project 的 `claimFees()` 或 `claimTaxes()` 失败只记录 `PlatformRevenueClaimProcessed` 失败事件，不回滚同批其他成功领取；最终发出 `PlatformRevenueBatchCompleted`。成功资金直接进入 Multisig，不进入签名人 EOA。

## 8. ABI 与前后端兼容性变化

- Curve 地址现在对应 `ChunkedCurveTable`；调用方使用本 handoff 导出的 `abi/ChunkedCurveTable.json`。
- `SeedXPlatform.ScaleTierConfig` / `setScaleTier(...)` 删除交易比例字段，保留 `nodeSaleDuration`、`nodeVestingCliffDuration`、`nodeVestingTotalDuration` 等 Tier 字段；返回 tuple 和参数顺序均已变化。
- `SeedXPlatform.CreateProjectParams` 删除 `maxSingleBuy`，新增 `maxNodesPerAddress`；后端参数打包、签名结构与创建表单必须同步。
- `SeedXProject` ABI 删除旧交易上限字段/error/getter，使用 `vestingConfig()` 获取节点 cliff 与总周期，并保留 `Unauthorized` error。`triggerGraduation()` / `executeGraduation()` 函数 selector 没有变化，但调用权限语义已变化。
- `PlatformMultisig` ABI 新增 `PlatformRevenueClaim` tuple、`MAX_PLATFORM_REVENUE_CLAIMS()`、`batchClaimPlatformRevenue(...)` 与两个聚合领取事件。领取页面应构造 Multisig self-call 提案，不能由签名人 EOA 直接调用批量入口。
- 用 `pledgePosition(address) returns (amount, debt, costBasis)` 替代三个独立 getter：`pledgedAmount`、`pledgeDebt`、`pledgeCostBasis`。
- 不再公开 `accFeePerNode`、`accTaxPerNode`、`nodeFeeDebt`、`nodeTaxDebt`、`claimableNodeFees`、`claimableNodeTaxes` 等内部节点会计字段。
- 本轮只交付合约侧根目录 `abi/`；前后端接包后必须从同一 handoff ABI 覆盖各自 ABI 副本并重新生成绑定。不得沿用旧 tuple 顺序或旧错误解码。
- 后端创建预览和交易参数校验必须删除 `tenXSupply = 10 * openingSupply` 及“该点价格必须等于 `10 * F_open`”断言，改用 CurveTable 固定 `x2`、`S_ref` 与实际积分输出。
- 事件索引器应从新部署的 `deploymentStartBlock` 重新同步，不得把旧项目事件与新项目状态合并。

## 9. 2026-08-18 Sepolia 部署与验收结果

- 核心地址：Platform `0xaFC9Ac19E6591016e0dC774D0d3e0094de7337fE`，Multisig `0x379BCE69A135cd63f9C6E58ff74f8c1FE52b20e2`，CurveTable `0xF06aF5C8686E77F5c4A3A9409116daf017E3A891`，Adapter `0xAFAbA632ae0cf52387Cd5A87De69376A384BE1Aa`，Hook `0x0E9A4E4AAef3063cbD5F306B632eDa1eC0186200`。
- 曲线：513 点表已 finalized/registered，`paramsHash=0xbd23b22ade5f31641d915eb93fc53a8aa8b6f0e8b8d129bcd2c126f27b7b0fa5`，`pointsHash=0x93ac31994dc4f06bfb771adad1c31638b80e6148666b0e144b2ce754ffd1258b`。
- 创建：SXSN=`100 * 300` 保持 NodeSale（`0x688702dEEf3f98Bd4D0C37AA2b1EAc8cBafA85e7`）；SXSG=`150 * 200` 由 UserA 按 `100 + 50` 完成（`0x477b2A400213677A19C692D6d34ebE74dDC3fAbA`）；SXSR=`200 * 150` 由 UserD 按 `100 + 100` 完成（`0x7A467958DBE810E6Cf4d7310Ba0fA864153e4d52`）。区块 `11514520` 的历史 `eth_call` 证明 `100 * 200` 被拒绝，没有广播必然回滚的交易。
- 交易：SXSG 与 SXSR 各完成单笔 `1,000 USDGTest` 普通买入，receipt Gas 分别为 `1,019,412` 和 `1,016,612`。SXSG 还完成相对交易前 Supply `150%` 的质押买入，`12,000,000` Gas static call 成功，provider estimate `7,514,707`，receipt Gas `7,245,464`，区块 `11514556`。
- 平台收益：Owner submit、UserA 第二签执行同一 Multisig self-call，两个 Project 各领取 `1.5 USDGTest` fee；2 项成功、0 项失败，claimable 清零，Multisig 精确增加 `3 USDGTest`。
- 毕业：issuer/Owner 在区块 `11514564` 发起，notice 后非 issuer 的 UserC 在区块 `11514566` 执行；随后完成真实 Uniswap v4 双向 Swap、第三方 LP 增减、`collectAndDistribute()` 和 UserA `claimFees()`。
- 校验：新 manifest 已记录参数、commitment、地址、调用者和回执；只读 verifier 对 46 笔关键交易及最终状态通过。旧 curve table、clone 与 Multisig 仍不可原地升级获得本轮逻辑。

## 10. Handoff 安全边界

- handoff ZIP 是 keyless 包，不包含 `deployments/sepolia-test-accounts.json`、私钥、助记词或 keystore。
- 编译、单元测试和只读 Sepolia 验证不需要私钥；部署和交易脚本需要通过独立的内部密钥渠道获得测试凭据。
- 已验证 live handoff 包含本次公开 manifest、integration config、源码、ABI、测试和变更说明；不包含测试账户文件、progress/fork 文件或任何部署私钥。
