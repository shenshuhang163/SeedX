# SeedX Sepolia 合约变更说明（2026-08-12）

本文供前端、后端和部署工程师对接本次全量新合约。旧项目和旧地址不迁移；所有应用配置、ABI 和索引起始区块必须以新 handoff 中的 `deployments/sepolia.json` 为准。本次不修改曲线表或曲线经济参数。

## 1. 稳定币精度

- Platform 构造时直接调用稳定币合约的 `decimals()`，并固化 `stableDecimals` 与 `stableUnit = 10 ** stableDecimals`。
- Project 初始化时再次读取同一稳定币的 `decimals()`；不再假设稳定币固定为 18 位或 6 位。
- 当前实现接受 `decimals <= 18`、有代码、非 rebase、无转账税且收发精确到账的 ERC-20。每次稳定币转入和转出均校验发送方与接收方的实际余额差。
- 精度不是管理员参数，管理员不能手工填写或修改，避免配置值与 Token 合约事实不一致。
- Sepolia 的 `USDGTest` 仍为 6 位精度；应用应优先读取 `SeedXPlatform.stableDecimals()` / `stableUnit()` 或 handoff 配置，不要在业务代码中写死 6。

## 2. 单笔供应量上限

- `ScaleTierConfig` 新增 `uint16 maxSingleTradeBps`，合法范围为 1–10,000 bps。1–9,999 按交易前 `totalSupply` 计算正常比例上限：`maxTokenAmount = totalSupplyBefore * maxSingleTradeBps / 10_000`。
- `10,000` 是关闭该供应量比例上限的 sentinel（不是 100% 上限），普通买入、普通卖出和质押加仓均跳过这一项检查；该值仅允许用于 `productionTable == false` 的非生产/debug Tier，`productionTable == true` 的生产曲线 Tier 仍必须 ≤ 500 bps。
- 该值由 Platform 管理员配置 Tier；创建 Project 时固化到 Project，Issuer 不能输入，项目创建后不能修改。
- Sepolia 加速测试 Tier 使用 `10,000` sentinel，方便执行大额测试交易和观察 K 线；生产式测试 fixture 使用 `100`（1%）。Sepolia 值不代表生产参数审批。
- 关闭供应量比例上限不会关闭稳定币 `minSingleBuy` / `maxSingleBuy`、账户余额与授权、曲线报价、滑点、储备覆盖、质押 20% 自付比例、70% 总质押率及其他交易条件。
- Project 通过 `tradeAndVestingConfig()`返回创建时固化的 `maxSingleTradeBps`；Platform Tier getter 只代表当前默认值，不能用于推断旧 Project。

## 3. 节点释放周期

- `ScaleTierConfig` 新增 `nodeVestingCliffDuration` 与 `nodeVestingTotalDuration`，要求 `cliff > 0` 且 `total > cliff`。
- 节点在 `lockStart + cliff` 前不可领取；之后按秒线性释放，至 `lockStart + total` 全部释放：
  `vested = totalLocked * (elapsed - cliff) / (total - cliff)`。
- `claimUnlocked()` 每次领取 `vested - claimed`，因此可按任意频率调用；“释放频率”不需要额外链上参数。
- 两个时长由 Tier 配置并在 Project 创建时固化。Sepolia 加速测试值为 `120` 秒 cliff、`1200` 秒总周期；生产式配置为 30 天 cliff、365 天总周期。
- `tradeAndVestingConfig()`同时返回 Project 创建时固化的 cliff 与总周期；应用不应从后续可能更新的 Platform Tier 推断旧 Project。

## 4. 节点手续费与盈利税精度

- 节点奖励累计器内部精度提升为 `1e36`，分配与用户结算使用 `Math.mulDiv`。
- 全局分配尾差和用户结算尾差跨交易累计，不会因为稳定币是 6 位或小额高频交易而系统性丢失节点收益。
- `claimableFees(address)` 与 `claimableTaxes(address)` 已包含尚未写入用户余额的 lazy 节点收益，是应用唯一应使用的可领取查询。
- `claimFees()`、`claimTaxes()` 和相应事件保持不变。内部累计器、checkpoint 和 remainder 不属于公共 ABI。
- `LPFeeDistributed.nodePart` 表示本次实际保留给节点的整数稳定币金额；已确定的整单位尾差并入 platformPart，因此 `nodePart + creatorPart + platformPart == distributedUsdt`。

## 5. ABI 兼容性变化

- 用 `pledgePosition(address) returns (amount, debt, costBasis)` 替代三个独立 getter：`pledgedAmount`、`pledgeDebt`、`pledgeCostBasis`。
- 不再公开 `accFeePerNode`、`accTaxPerNode`、`nodeFeeDebt`、`nodeTaxDebt`、`claimableNodeFees`、`claimableNodeTaxes` 等内部节点会计字段。
- `SeedXPlatform.setScaleTier(...)` 和 `scaleTiers(bytes32)` 增加上述三个 Tier 参数；调用方必须使用本 handoff 的新 ABI 和字段顺序。
- 事件索引器应从新部署的 `deploymentStartBlock` 重新同步，不得把旧项目事件与新项目状态合并。

## 6. Sepolia 验收边界

- SXSG 的 100 个节点由 UserA 认购；Owner 仅作为 issuer，节点身份与发行人身份分离。
- 毕业验证会执行真实 Uniswap v4 双向 Swap、`collectAndDistribute()` 和 UserA 的 `claimFees()`。
- 验收分别断言：Owner 增量仅等于 `creatorPart`；UserA 节点可领取增量等于 `nodePart` 且实际到账；PlatformMultisig 增量仅等于 `platformPart`。
- `deployments/sepolia.json` 记录 `params.nodeSubscriber`、三方分配前后值和 UserA 领取交易回执，`verify:sepolia` 会再次只读核验链上最终状态。

## 7. Handoff 安全边界

- handoff ZIP 是 keyless 包，不包含 `deployments/sepolia-test-accounts.json`、私钥、助记词或 keystore。
- 编译、单元测试和只读 Sepolia 验证不需要私钥；部署和交易脚本需要通过独立的内部密钥渠道获得测试凭据。
- 前后端只需要 `abi/`、`deployments/sepolia.json` 与 `config/sepolia-integration.json`，不应接收部署私钥。
