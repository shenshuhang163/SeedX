# SeedX 合约 Predeployment Handoff（2026-08-18）

## 状态与范围

本交接说明对应 2026-08-18 合约源码候选版本，仅覆盖 Solidity 合约、合约测试、部署/校验脚本、根 ABI 与交接文档。

- 状态：`PREDEPLOYMENT`，没有为本轮变更声明任何新链上地址或交易回执。
- 仓库现有 `deployments/sepolia.json`：2026-08-15 旧协议的历史证据，不能证明本轮源码已部署。
- 前端和后端业务代码未在本轮修改；下面列出其接包后必须完成的 ABI 与调用配合。
- 生产曲线形状不变：继续使用 absolute `seedx-absolute-endpoint-normalized-tanh-v1`、513 点 finalized 表和既有参数承诺规则。
- 旧 Project clone、旧 Platform 和旧 PlatformMultisig 不升级、不迁移、不改变行为。

## 协议变更

### 1. 删除普通交易数量上限

以下内容已从 Platform、Project、Rules、ABI、部署参数和测试语义删除：

- 最大买入稳定币金额；
- 按交易前总供应量百分比限制买入、卖出或质押加仓；
- 与上述限制对应的 Tier 配置、Project 固化字段、getter、sentinel 和 `SingleTradeLimit` 错误。

测试网和生产使用同一逻辑。合法交易不再因金额或供应量占比被要求拆单。以下条件仍然执行：

- EOA、生命周期状态、余额与授权；
- `minSingleBuy`；
- 曲线整数定义域、报价与用户滑点；
- `R_cash >= L_cash` 和地板池不变量；
- 质押 `C <= N`、20% 最低自付、70% 总质押率以及用户质押余额。

### 2. 大额买入曲线反解

`CurveTable.tokensForCash()` 和 `ChunkedCurveTable.tokensForCash()` 改为：

1. 从当前供应位置开始，顺序遍历一次曲线分段并扣减可消费现金；
2. 定位现金最终落入的 segment 或 tail；
3. 只在该最终区间执行局部二分；
4. 返回满足 `buyCost(S, amount) <= cash < buyCost(S, amount + 1)` 的最大整数 amount。

二分候选的数学成本若超过 `uint256.max`，实现会将该候选标记为不可支付，而不是让 `Math.mulDiv` panic 或错误地饱和为 `uint256.max`。因此 `cashAmount = uint256.max` 也能返回逐 wei 最大解；直接 `buyCost` / `sellReturn` 的数学结果本身若无法由 ABI 的 `uint256` 表示，仍属于 EVM 数值定义域之外。

报价与旧算法逐 wei 等价，改变的是 Gas 复杂度，不改变价格、积分、取整或曲线 commitment。当前本地回归证据：

| 场景 | 执行 Gas |
| --- | ---: |
| GMT2 同类状态，1,000 stable 反解 | `617,436` |
| 跨全部 513 点并进入 tail 的最坏覆盖用例 | `5,434,237` |
| `cashAmount = uint256.max` 的生产 tail 反解 | `1,399,012`（6 位）/ `1,406,048`（18 位） |
| 完整 Project `buy(100,000 stable)`，跨 shoulder 到 main | `10,760,332` |
| 完整 Project `pledgeBuy(250,000,000 Token)`，跨 main 到 tail | `7,411,260` |
| 完整 Project 全余额 `sell`，跨 tail/main/shoulder | `7,321,864` |
| EIP-7825 单交易上限 | `16,777,216` |

以上为本地 predeployment 证据。目标链验收仍必须在真实部署状态上执行 estimate 和成功交易，不能仅依赖单测数值。

### 3. 固定节点募集额与地址上限

`SeedXPlatform.nodeRaiseTarget()` 固定为 `30,000 * stableUnit`。创建时同时要求：

```text
nodeCount 在 Tier 范围内
nodePrice 在 Tier 范围内
nodeCount * nodePrice == nodeRaiseTarget
1 <= maxNodesPerAddress <= nodeCount
```

等式使用稳定币最小单位整数，不允许近似、百分比误差或前端浮点容差。推荐 Tier 示例：

| 配置位置 | `nodeCount` | `nodePrice` | 募集额 |
| --- | ---: | ---: | ---: |
| min 示例 | `100` | `300 stable` | `30,000 stable` |
| default 示例 | `150` | `200 stable` | `30,000 stable` |
| max 示例 | `200` | `150 stable` | `30,000 stable` |

`CreateProjectParams.maxNodesPerAddress` 由 Issuer 创建时提交，在 Project 中永久固化。`subscribeNode()` 使用地址累计值 `nodeSoldBy[user] + amount` 校验该上限，不再根据 `nodeCount` 的百分比计算。

由于三组示例募集额相同且 `F_open` 相同，其 `S_open` 均为 30,000,000 Token；节点选择改变的是单地址参与门槛与治理粒度，不改变生产曲线形状或起始资金深度。

### 4. 平台收益聚合领取

每个 Project 继续把平台 fees/taxes 记到创建时固化的 PlatformMultisig 地址。`claimFees()` / `claimTaxes()` 仍按 `msg.sender` 领取，单 Project 会计与资金隔离不变。

新版 PlatformMultisig 增加：

```solidity
struct PlatformRevenueClaim {
    address project;
    bool claimFees;
    bool claimTaxes;
}

batchClaimPlatformRevenue(PlatformRevenueClaim[] claims)
```

操作路径：

1. 收益页面/运营脚本构造最多 32 个 Project 的 claims；
2. 编码 `batchClaimPlatformRevenue(claims)`；
3. 签名人调用 Multisig `submit(multisigAddress, 0, encodedData)`，target 必须是 Multisig 自身；
4. 达到多签阈值后，Multisig self-call 执行批次；
5. Multisig 再以自身身份调用每个 Project 的 `claimFees()` / `claimTaxes()`，稳定币直接进入 Multisig。

直接由签名人 EOA 调用聚合入口会因 `OnlySelf` 回滚。空批次、超过 32 个 Project、无代码地址或同时未选择 fees/taxes 会在任何领取外调前拒绝整个批次。合法批次执行阶段按 action 隔离失败：一个 Project 的零余额或其他调用失败不会回滚其他成功项。

应用需索引：

- `PlatformRevenueClaimProcessed(claimIndex, project, revenueType, success, result)`；`revenueType=0` 表示 fees，`1` 表示 taxes；
- `PlatformRevenueBatchCompleted(requestedClaims, successfulClaims, failedClaims)`。

### 5. 毕业权限

- `triggerGraduation()`：只允许 Project 创建时永久固化的 issuer。
- `executeGraduation()`：公告期到期后保持 permissionless。

前端按钮权限不是安全边界；后端构造 trigger 前仍应核对认证钱包和链上 `issuer()`，execute 不应增加 issuer 限制。

## ABI Breaking Changes

| 合约 | 删除/变化 | 新增/替代 |
| --- | --- | --- |
| `SeedXPlatform` | `ScaleTierConfig` / `setScaleTier` 删除交易比例字段；`CreateProjectParams` 删除最大买入额 | `nodeRaiseTarget()`；`CreateProjectParams.maxNodesPerAddress` |
| `SeedXProject` | 删除交易上限状态、错误和旧组合 getter | `maxNodesPerAddress()`；`vestingConfig()` |
| `SeedXProjectRules` | `ProjectConfig` tuple 字段变化；删除交易上限辅助逻辑 | 30,000 stable 等式和地址节点上限校验 |
| `PlatformMultisig` | 无旧 selector 保证可获得新能力 | 批量领取 tuple、函数、常量和事件 |
| `ChunkedCurveTable` / `CurveTable` | selector 不变但 runtime bytecode 改变 | 优化后的 wei-equivalent `tokensForCash` |

前后端不得按旧 ABI 继续编码/解码：tuple 顺序变化会导致调用回滚或字段错位。根 `abi/` 是本轮合约交付源；各应用仓库接包后覆盖其 ABI 副本并重新生成类型绑定。

## 前端配合清单

- 创建页新增 `maxNodesPerAddress`，显示范围 `[1, nodeCount]`。
- 节点数量/价格任一变化时，以稳定币最小单位校验乘积严格等于 30,000 stable；不要使用 JavaScript 浮点数比较。
- 删除最大买入额和供应量百分比提示、拆单逻辑与旧错误文案。
- 平台收益页按最多 32 个 Project 构造 Multisig self-call 提案，显示逐项和汇总事件；不要让签名人钱包直接调用聚合入口。
- 使用 `vestingConfig()`；毕业 trigger 只对 issuer 开放，execute 保持 permissionless。

## 后端配合清单

- 更新 Platform/Project/Rules/Multisig/Curve ABI 和 tuple 映射，移除旧上限配置及错误解码。
- 创建 API/预览新增 `maxNodesPerAddress`，以 BigInt/最小单位执行 30,000 stable 严格等式。
- 报价服务不再按金额或供应量占比截断合法 buy/sell/pledge 请求；仍保留链上安全条件预检和滑点参数。
- 平台收益聚合任务先读取 `claimableFees(multisig)` / `claimableTaxes(multisig)`，按 32 个 Project 分批，构造而非绕过标准多签审批。
- 索引聚合领取事件并允许仅重试失败 action。
- 曲线预览继续使用固定绝对锚点；不得使用 `2 * S_open` / `10 * S_open` 代替 `x2` / `S_ref`。

## 重新部署与验收门禁

为获得本轮行为，至少需要部署/配置：

- 优化后的 finalized `ChunkedCurveTable` 并在 Registry 登记；参数与点 hash 应按目标稳定币精度重新生成，曲线数学形状不变；
- `SeedXProjectRules`、`SeedXProject` implementation、`SeedXPlatform`、`PlatformMultisig`；
- 发布架构中绑定新 Platform/Project/Multisig 地址的 Adapter/Hook；
- 新 Project 实例和 Tier。

验收至少覆盖：

1. 编译、全量单测、ABI 导出和 source/hash 一致性检查；
2. Sepolia 部署固定提供 SXSN=`100 * 300`（保持 NodeSale）、SXSG=`150 * 200`（UserA `100 + 50` 完成）和 SXSR=`200 * 150`（UserD `100 + 100` 完成）；非 30,000 stable 组合保存 `eth_call` 拒绝证据；
3. SXSG、SXSR 各完成普通 1,000 stable 动态 Gas 买入并保存 estimate、limit、receipt 与状态增量；大于交易前 Supply 的 SXSG 质押买入用 `12,000,000` Gas 先 static call、再发送，保存原始保守 estimate、显式 limit、低于 EIP-7825 cap 的成功 receipt 和 fallback 原因；本地继续覆盖更大 buy/sell/pledge 和逐 wei 曲线等价；
4. SXSG、SXSR 的平台 fee 由 Owner submit、UserA approve 的一次多签 self-call 聚合领取，验证事件、执行区块清零和 Multisig 精确稳定币增量；本地覆盖单项失败隔离；
5. issuer-only trigger 和 permissionless execute；
6. 曲线 `paramsHash` / `pointsHash` / point count / finalized / production flag 与生成器一致；
7. 新 manifest 记录新地址、protocol version、source bundle hash、deployment start block 与关键回执，再执行只读链上 verifier。

在第 7 项完成前，本包只能标记为 predeployment，不能作为“当前测试网已经部署”的证明。
