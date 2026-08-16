# SeedX Sepolia 合约变更说明（2026-08-12）

本文供前端、后端和部署工程师对接本次全量新合约。旧项目和旧地址不迁移；所有应用配置、ABI、曲线承诺和索引起始区块必须以新 handoff 中的 `deployments/sepolia.json` 为准。

> 发布状态：新版合约已于 2026-08-15 部署并完成链上验收。发布标识为 `seedx_sepolia_20260812_9a943e14`，`sourceBundleHash=0x9a943e1468b40865462601051e3f33517ee675735b7af95b9063403feec7b484`，`deploymentStartBlock=11493045`。地址、完整交易回执和后续可变状态仍以本次 handoff 中的 `deployments/sepolia.json` 为唯一机器可读数据源，不得沿用旧部署值。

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
| `100 * 100` | `10,000` | `10,000,000` | `65,000` | `1,505,000` |
| `150 * 125` | `18,750` | `18,750,000` | `56,250` | `1,496,250` |
| `200 * 150` | `30,000` | `30,000,000` | `45,000` | `1,485,000` |

## 2. 稳定币精度

- Platform 构造时直接调用稳定币合约的 `decimals()`，并固化 `stableDecimals` 与 `stableUnit = 10 ** stableDecimals`。
- Project 初始化时再次读取同一稳定币的 `decimals()`；不假设稳定币固定为 18 位或 6 位。
- 通用稳定币接口接受 `decimals <= 18`、有代码、非 rebase、无转账税且收发精确到账的 ERC-20。每次稳定币转入和转出均校验发送方与接收方的实际余额差。Standard V1 还要求 `decimals >= 3`，因为 `F_open = stableUnit / 1000` 必须能精确表示；更低精度不得用于该生产曲线。
- 精度不是管理员参数，管理员不能手工填写或修改，避免配置值与 Token 合约事实不一致。
- Sepolia 的 `USDGTest` 为 6 位精度；应用应优先读取 `SeedXPlatform.stableDecimals()` / `stableUnit()` 或 handoff 配置，不要在业务代码中写死 6。

## 3. 单笔供应量上限

- `ScaleTierConfig.maxSingleTradeBps` 的协议合法范围为 1–10,000 bps。1–9,999 按交易前 `totalSupply` 计算：`maxTokenAmount = totalSupplyBefore * maxSingleTradeBps / 10_000`。
- `10,000` 是关闭该供应量比例上限的 sentinel（不是 100% 上限）；普通买入、普通卖出和质押加仓均跳过这一项检查。
- `maxSingleTradeBps` 与 `productionTable` 是独立参数。Sepolia 使用与生产一致的 finalized 513 点生产曲线，同时将独立环境 Tier 配置为 `10,000`，便于执行大额生命周期测试；不得把曲线标记成 debug/nonproduction，也不得从曲线类型推导 500 bps 上限。
- 正式生产运营默认值仍为 `100`（1%），必须在生产 Tier 审批和部署记录中确认；Sepolia 的 `10,000` 不代表生产参数审批。
- 关闭供应量比例上限不会关闭稳定币 `minSingleBuy` / `maxSingleBuy`、账户余额与授权、曲线报价、滑点、储备覆盖、质押 20% 自付比例、70% 总质押率及其他交易条件。
- 该值由 Platform 管理员配置 Tier，创建 Project 时固化；Issuer 不能输入，项目创建后不能修改。Project 通过 `tradeAndVestingConfig()` 返回固化值，Platform Tier getter 只代表当前默认值。

## 4. 节点认购窗口

- `nodeSaleDuration` 已是 `ScaleTierConfig` 的 Platform 管理员配置参数，必须大于 0；不是 `CreateProjectParams` 中可由 Issuer 编辑的参数。
- Project 初始化时使用创建时冻结的 Tier 值计算 `nodeSaleDeadline = block.timestamp + nodeSaleDuration`。之后更新同名 Tier 不会追溯改变存量 Project 的 deadline。
- Sepolia Tier 使用 `nodeSaleDuration = 7 days`。前端创建页应把该值作为只读 Tier 规则展示；项目详情和后端状态判断应读取 Project 的 `nodeSaleDeadline`。

## 5. 节点释放周期

- `ScaleTierConfig` 包含 `nodeVestingCliffDuration` 与 `nodeVestingTotalDuration`，要求 `cliff > 0` 且 `total > cliff`。
- 节点在 `lockStart + cliff` 前不可领取；之后按秒线性释放，至 `lockStart + total` 全部释放：`vested = totalLocked * (elapsed - cliff) / (total - cliff)`。
- `claimUnlocked()` 每次领取 `vested - claimed`，因此可按任意频率调用；“释放频率”不需要额外链上参数。
- 两个时长由 Tier 配置并在 Project 创建时固化。Sepolia 加速测试值为 `120` 秒 cliff、`1200` 秒总周期；生产式配置为 30 天 cliff、365 天总周期。
- `tradeAndVestingConfig()` 同时返回 Project 创建时固化的 cliff 与总周期；应用不应从后续可能更新的 Platform Tier 推断旧 Project。

## 6. 毕业发起与执行权限

- `triggerGraduation()` 仅允许创建时永久固化的 `issuer` 调用。即使换手率、最短交易时长和其他毕业条件均满足，非 issuer 调用仍以 `Unauthorized` 回滚。
- 成功发起后进入不可逆的 `graduating` 状态；`GraduationAnnounced.caller` 必须等于 issuer。
- `executeGraduation()` 在 notice 到期后保持 permissionless，任何地址都可执行。这保证 issuer 在已经发出不可逆公告后离线也不会阻断 AMM 迁移。
- 前端 `canTriggerGraduation` 必须同时检查状态/毕业条件和 `connectedWallet == issuer`，不得只检查 `Trading` 状态；`canExecuteGraduation` 不应增加 issuer 限制。
- 后端构造 `triggerGraduation` 交易前必须把认证钱包与链上 Project `issuer()` 比对；构造 `executeGraduation` 只校验状态和 notice。前端禁用按钮不是安全边界，最终权限由合约执行。
- Sepolia 生命周期验收应由 issuer（当前部署脚本中的 Owner）发起，再由另一个测试账户执行；回执必须断言 `GraduationAnnounced.caller == issuer`。

## 7. 节点手续费与盈利税精度

- 节点奖励累计器内部精度提升为 `1e36`，分配与用户结算使用 `Math.mulDiv`。
- 全局分配尾差和用户结算尾差跨交易累计，不会因为稳定币是 6 位或小额高频交易而系统性丢失节点收益。
- `claimableFees(address)` 与 `claimableTaxes(address)` 已包含尚未写入用户余额的 lazy 节点收益，是应用唯一应使用的可领取查询。
- `claimFees()`、`claimTaxes()` 和相应事件保持不变。内部累计器、checkpoint 和 remainder 不属于公共 ABI。
- `LPFeeDistributed.nodePart` 表示本次实际保留给节点的整数稳定币金额；已确定的整单位尾差并入 `platformPart`，因此 `nodePart + creatorPart + platformPart == distributedUsdt`。

## 8. ABI 与前后端兼容性变化

- Curve 地址现在对应 `ChunkedCurveTable`；调用方使用本 handoff 导出的 `abi/ChunkedCurveTable.json`。
- `SeedXPlatform.setScaleTier(...)` 与 `scaleTiers(bytes32)` 包含 `maxSingleTradeBps`、`nodeSaleDuration`、`nodeVestingCliffDuration`、`nodeVestingTotalDuration` 等新增/固化字段。后端参数打包与 ScaleTier 解码必须使用新 ABI 和准确字段顺序，不能继续按旧 19 字段返回值解码。
- `SeedXProject` ABI 必须包含 `tradeAndVestingConfig()` 与 `Unauthorized` error。`triggerGraduation()` / `executeGraduation()` 函数 selector 没有变化，但调用权限语义已变化。
- 用 `pledgePosition(address) returns (amount, debt, costBasis)` 替代三个独立 getter：`pledgedAmount`、`pledgeDebt`、`pledgeCostBasis`。
- 不再公开 `accFeePerNode`、`accTaxPerNode`、`nodeFeeDebt`、`nodeTaxDebt`、`claimableNodeFees`、`claimableNodeTaxes` 等内部节点会计字段。
- ABI 必须从同一次编译产物同步到 `abi/`、`backend/chainabi/abi/` 与 `frontend/packages/web3/src/abi/`；不得只更新仓库根 ABI。
- 后端创建预览和交易参数校验必须删除 `tenXSupply = 10 * openingSupply` 及“该点价格必须等于 `10 * F_open`”断言，改用 CurveTable 固定 `x2`、`S_ref` 与实际积分输出。
- 事件索引器应从新部署的 `deploymentStartBlock` 重新同步，不得把旧项目事件与新项目状态合并。

## 9. Sepolia 验收边界

- 曲线：从脚本重新生成 513 点，逐项校验 `paramsHash` / `pointsHash`、`finalized=true`、`productionTable=true` 和 `x1` / `x2` / `S_ref` / main 外推锚点。
- Tier：校验 `maxSingleTradeBps=10000`、`nodeSaleDuration=7 days`、vesting 加速时长以及创建后 Project 的固化值；创建真实 Project，避免只验证 `setScaleTier()`。
- 节点窗口：校验 `nodeSaleDeadline` 与 Project 初始化区块时间及冻结时长一致，并验证后续 Tier 更新不追溯。
- 毕业：校验 outsider `triggerGraduation()` 返回 `Unauthorized`、issuer 发起成功、notice 后非 issuer `executeGraduation()` 成功。
- SXSG 的 100 个节点由 UserA 认购；Owner 仅作为 issuer，节点身份与发行人身份分离。
- 毕业验证执行真实 Uniswap v4 双向 Swap、`collectAndDistribute()` 和 UserA 的 `claimFees()`；分别断言 Owner/UserA/PlatformMultisig 的增量对应 creator/node/platform 分配。
- 新部署完成后，`deployments/sepolia.json` 必须记录上述参数、commitment、调用者和交易回执；`verify:sepolia` 再次只读核验链上最终状态。

## 10. Handoff 安全边界

- handoff ZIP 是 keyless 包，不包含 `deployments/sepolia-test-accounts.json`、私钥、助记词或 keystore。
- 编译、单元测试和只读 Sepolia 验证不需要私钥；部署和交易脚本需要通过独立的内部密钥渠道获得测试凭据。
- 前后端只需要 `abi/`、`deployments/sepolia.json` 与 `config/sepolia-integration.json`，不应接收部署私钥。
