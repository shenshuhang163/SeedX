# 交接说明：曲线 v2 与地板机制重构

| 项 | 值 |
| --- | --- |
| 分支 | `feat/floor-ratchet-curve-allocation` |
| 基线 | `fbefe70`（2026-08-18 Sepolia 发布） |
| 改动规模 | 45 个文件，+1830 / −596 行 |
| 合约测试 | **255 passing / 0 failing** |
| Go 测试 | 11 个包通过；`services` 有 3 项部署断言故意失败（见 §6） |
| 前端 | `tsc` 13 个报错，与基线持平（零新增） |
| 合约体积 | `SeedXProject` 23,910（余 666）｜`SeedXProjectRules` 10,244（余 14,332） |

本次改动**同时修改了曲线形状与地板记账模型**，链上语义有破坏性变更，必须整套部署，不能与旧版本混用。

---

## 1. 为什么改

原实现有三个互相独立的缺陷：

1. **买入在数学上无法抬升地板。** 旧规则 `Floor_Pool += F × token_out` 使 `Floor_Pool / S_redeemable` 恒等于 F，与买入量无关。
2. **生产曲线不是设计的曲线。** 生成器硬编码 `x2 = 2 × x1` 与 `b2 = 0`（主段过原点），导致价格跨度 10 倍而非设计的 5 倍、Treasury Invariant 偏差 +1.000%、θ 只有 19.80%。
3. **质押会凭空推高地板，并锁死抵押品。** 棘轮分母扣除质押供应，使盈余摊到更少的币上；解押时这部分补不回来，实测**永久锁死 25.91% 的抵押品**。

---

## 2. 合约改动

### 2.1 曲线生成器（`scripts/lib/curve.js`）

改为按推导链导出全部参数，不再逐个写死：

```
自由输入：span = 5、ρ = m2/m1 = 96/170、c0_shape = α/2
推导：λ = √(1/(1−ρ)) → x2 = λ·x1 → m1 → m2 = ρ·m1 → b1 → b2 = b1 + m1(1−ρ)x2
```

| 参数 | 旧值 | 新值 |
| --- | --- | --- |
| 模型标识 | `seedx-absolute-endpoint-normalized-tanh-v1` | `seedx-derived-endpoint-normalized-tanh-v2` |
| `x2` | 60,000,000（写死 2×x1） | **45,470,513**（λ=1.5157 推导） |
| `c0` | 45,000,000 | 37,735,257 |
| `K` | 0.001 | 0.000388695 |
| `P_ref` | 0.01（10×F_open） | **0.005（5×F_open）** |
| `b2` | **0** | **0.000743552** |
| θ | 19.80% | **34.82%**（合约存 3482 bps） |
| paramsHash(6 位) | `0xbd23b22a…` | `0x102335be…` |
| pointsHash(6 位) | `0x93ac3199…` | `0x74299c59…` |

`F_open`、`x1`、`S_ref`、`α`、`β` 不变。Treasury Invariant 在 18 位精度下偏差为 0。

### 2.2 地板分配（R1）

```solidity
// buy() 与 pledgeBuy() 统一
floorPool += max(θ × net, F × tokenOut)
```

θ 由 `initialize()` 从 Curve_Table 推导并固化为 `floorAllocationBps`，不接受外部传入。保护项保证不变式 2，θ 项在市价超过曲线均价后推动地板上涨。

### 2.3 质押的应收记账（本次最核心的语义变更）

债务是地板池的**应收资产**：

```
质押：floorPool −= F₀×C，totalPledgeDebt += F₀×C   → 记账总额不变
解押：floorPool += unlockCost，debt −= unlockCost   → 记账总额不变
```

配合分母改为 `totalSupply()`，锁仓在数学上**不改变地板**。两种结局都被覆盖：借款人还款则全部币可赎回、现金足额；违约则抵押品永久锁定、现金仍足额覆盖剩余可赎回币。

### 2.4 不变式

| | 旧 | 新 |
| --- | --- | --- |
| 2 | `Floor_Pool ≥ F × S_redeemable`，且有一个量纲错误的上界 | `Floor_Pool + Pledge_Debt ≥ F × S_total`，**上界删除** |
| 3 | `R_cash ≥ A(S) − F × S_pledged` | `R_cash + Pledge_Debt ≥ A(S, F)`，取消按 F 抵免 |
| 4 | 仅文档存在，**从未实现** | **首次实现**：`Floor_Pool ≤ R_cash`，尘埃容差每整枚代币 1 wei |

### 2.5 棘轮（R2 + R9）

- 阈值 `ratchetThresholdBps` 默认 200（2%），治理可调 100~2000（paramId 12）
- 抬升前校验偿付能力，不足则跳过并发 `FloorRatchetSkipped`，**不 revert**（旧实现会让项目永久卡死）
- 候选值 `(floorPool + totalPledgeDebt) × WAD / totalSupply()`

### 2.6 事件签名变更

```solidity
// 字段名变更，ABI 使用方必须同步
event FloorRatchet(..., uint256 totalSupplyAtRatchet);        // 原 redeemableSupply
event FloorRatchetSkipped(..., uint256 totalSupplyAtRatchet); // 原 redeemableSupply
event RatchetThresholdUpdated(uint16 oldThresholdBps, uint16 newThresholdBps);  // 新增
```

---

## 3. 后端改动

### 3.1 报价对齐合约（`services/quote_chain.go`）

| | 旧 | 新 |
| --- | --- | --- |
| 地板分配 | `F × tokenOut` | `max(θ × net, F × tokenOut)` |
| 棘轮分母 | `supply − pledged` | `totalSupply` |
| 棘轮分子 | `floorPool` | `floorPool + totalPledgeDebt` |
| 棘轮阈值 | 硬编码 `× 120/100` | 链上读 `ratchetThresholdBps` |
| 偿付校验 | 无 | 新增 `floorAffordable()` |
| 卖出成本 | `costBasis × tokenIn / balance` | 零成本优先消耗 + 按付费余额摊销 |
| 节点分润精度 | 1e18 | **1e36**（与合约一致） |

> 卖出成本那条是**用户可见的偏差**：旧算法低估盈利税、高估到账金额。

### 3.2 已删除的合约方法（会导致链上读取失败）

| 方法 | 处理 |
| --- | --- |
| `maxSingleBuy` | 合约已无此 getter，从报价与读取路径移除；单笔买入上限已取消 |
| `tradeAndVestingConfig` | 改名为 `vestingConfig`，输出从 3 项减为 2 项（`maxSingleTradeBps` 删除），索引前移 |
| `maxNodePurchaseBps` | 改名为 `maxNodesPerAddress`（按个数而非比例） |

### 3.3 两处按位置对接的错位（功能性硬伤）

**建项 calldata**：Go 结构体带着已删的 `maxSingleBuy`、缺了新增的 `maxNodesPerAddress`，**数量凑巧都是 23**，`abi.Pack` 按顺序编码不校验名字，导致**从第 5 位起全部错位**——`altToken` 地址会被填进节点数量槽位。已按合约 tuple 重排。

**档位解码**：`scaleTiers` 从 22 项减到 20 项（删了 `maxNodePurchaseBps`、`maxSingleTradeBps`），Go 仍按旧下标读取，**所有档位参数下移两位**——销售期、vesting、治理周期、曲线哈希全部读错。已重排。

### 3.4 治理 paramId 12 全链路

后端 8 处 + 前端 4 处已打通：动作标签、参数元信息、数值显示（按 bps）、原值读取（从 `project_onchain_snapshots` 换算）、执行事件、允许列表、上限表、下界校验。

`RatchetThresholdUpdated` 与 `FloorRatchetSkipped` 加入索引器订阅。

### 3.5 单笔上限机制已删除

`maxSingleTradeBps` / `singleTradeLimit()` 在合约中**完全不存在**（`contracts/` 全目录零命中）。后端相关逻辑已删除；`SINGLE_TRADE_LIMIT` 约束码保留但恒为 `unlimited / satisfied`，以免破坏前端契约。

---

## 4. 前端改动

| 文件 | 改动 |
| --- | --- |
| `packages/web3/src/config.ts` | 模型标识 → v2；两个曲线哈希；`STANDARD_CURVE_X2` 60M → 45,470,513 |
| `packages/web3/src/abi/seedXProject.json` | ABI 同步至 163 条（保留 hardhat artifact 结构，仅替换 `abi` 字段） |
| `utils/governance.ts` | paramId 12 条目、硬上限 2000、取值校验 [100,2000]、当前值读取；裸数字上界改为从 `GOVERNANCE_PARAMS` 派生 |
| `utils/projectMapper.ts` | **`resolveMaxTokenBySingleTradeBps` 字段缺失时改为返回 `null`（无上限）** |
| `types/api.ts` | `OnChainProjectState` 补 `ratchetThresholdBps`、`floorAllocationBps` |

> `projectMapper.ts` 那条必须与后端同步上线：旧实现在字段缺失时**回落到 100 bps**，会凭空给用户造出一个总供应量 1% 的单笔限制，而链上并无此约束。

---

## 5. 合并与部署步骤

### 5.1 合并前

```bash
nvm use                 # .nvmrc 固定 Node 20.20.2
npm ci
npx hardhat test        # 期望 255 passing / 0 failing
cd backend && go build ./... && go vet ./... && go test ./...
cd ../tools/curve-sim && node verify.js   # 6 组自检，含模拟器↔生产曲线逐点比对
```

后端测试需要配置文件：`cp backend/conf/app.conf.example backend/conf/app.conf`（该文件在 `.gitignore` 中）。

### 5.2 部署

1. **必须整套重新部署**，不能与旧曲线混用。旧 `deployments/sepolia.json` 与 `config/sepolia-integration.json` 是部署产物，重新部署时自动重生成，**不要手改**。
2. `deploy-sepolia.js` 与 `deploy-robinhood-testnet.js` 都已改为调用 `standardProductionCurve()` + `ChunkedCurveTable` 分块注册 + `finalize` + `registerProductionCurve`。
3. Robinhood 脚本原先部署的是手写 5 点 debug 曲线（10 倍跨度），已改为生产曲线；档位名 `robinhood-testnet-debug` → `robinhood-testnet-standard`。
4. 部署后**回填 canonical 常量**：`backend/services/config_service.go` 的协议版本、source bundle hash、曲线哈希需要**整块从新 manifest 重新生成**，不要逐项打补丁（代码内有注释说明）。

### 5.3 部署后必须重导 ABI

```bash
npx hardhat compile
node -e "require('./scripts/export-sepolia-abis.js').exportSepoliaAbis()"
```

然后同步三份副本：`abi/`、`backend/chainabi/abi/`、`frontend/packages/web3/src/abi/`（前端是 hardhat artifact 结构，只替换 `abi` 字段）。

---

## 6. 已知失败与待办

### 3 项故意失败的测试

`TestCanonicalDeploymentMatchesSepolia20260815FinalHandoff` 等三项校验的是**已部署的 manifest**，而现网部署的仍是 v1 曲线。canonical 常量已钉到 v2，**在重新部署前失败是正确信号**。部署后按 §5.2 第 4 点整块回填即可通过。

### 未关闭项

| | 级别 | 说明 |
| --- | --- | --- |
| 前端生产依赖 19 个 High 公告 | High | `pnpm audit --prod`，需逐项评估升级或出具不可利用性说明 |
| `projects` 表无 `ratchet_threshold_bps` 列 | Low | paramId 12 提案的「原值」改从 `project_onchain_snapshots` 读取并换算；若要在 `projects` 上投影需一次迁移 |
| `SINGLE_TRADE_LIMIT` 约束码 | Low | 后端逻辑已删，约束行仍返回（恒 unlimited），可在前端契约允许时一并移除 |

### 静态检查覆盖不到的部分（**请在冒烟时重点验证**）

1. **数据库层无静态校验** —— 23 个迁移文件，没有测试比对迁移列与代码 SELECT/Scan 的列。
2. **前端运行时行为未验证** —— 只跑了 `tsc`，未跑前端单测、未起页面。
3. **索引器端到端未验证** —— 新增的两个事件 case 只保证编译通过。

---

## 7. 冒烟测试清单

按顺序走完一遍，可一次性覆盖上面三块未验证区域：

| # | 步骤 | 验证点 |
| --- | --- | --- |
| 1 | 部署合约 | 曲线 513 点、`finalize` 成功、`pointsHash` 与生成器一致 |
| 2 | 读取项目 | `floorAllocationBps == 3482`、`ratchetThresholdBps == 200` |
| 3 | 建项 | **calldata 不 revert**（验证 §3.3 的 tuple 对齐）、档位参数读出正确（销售期/vesting/治理周期） |
| 4 | 节点认购 | 募集额全额进地板池、开盘市场池为 0、开盘地板 = 募集额 ÷ 节点供应 |
| 5 | 买入 | 报价的 `newPrice` 与实际成交一致；平坦段地板分配取保护项，抬价后取 θ=34.82% |
| 6 | 质押买入 | 报价与成交一致；`totalPledgeDebt` 增加；**锁仓后地板不变** |
| 7 | 大额买入拉高地板 | 棘轮触发、`FloorRatchet` 事件字段为 `totalSupplyAtRatchet`、索引器落库 |
| 8 | **全额解押** | 实付 = 债务原值（借多少还多少）、**不 revert**（这是修复前会永久锁死的场景） |
| 9 | 卖出（零成本币） | 盈利税按全额计（旧算法会低估）、报价与成交一致 |
| 10 | 治理 paramId 12 | 提案可创建（后端不再拒绝）、原值与新值都按百分比显示、执行后索引器落库 |
| 11 | 前端交易页 | **买入/卖出无 1% 上限**（验证 §4 那条） |

---

## 8. 相关文档

- `需求修订建议_曲线与地板机制.md` —— 推导链、实测数据、被否决的方案（R10、注入率、90% 入地板）、决策记录
- `requirement/requirements1.md` —— 已同步更新：曲线参数、交易流程 6 处、不变式 4 处、治理参数、并新增 Treasury Invariant / 价格跨度 / 无封顶 / 偿付保护 / θ 推导 5 条
- `requirement/requirements2.md` —— 前端指标口径（`F × S_total` + 含应收）
- `SECURITY_REAUDIT_FINAL_2026-08-21.zh-CN.md` —— 最新审计结论
- `tools/curve-sim/` —— 经济测算模拟器，`verify.js` 含与生产曲线的逐点一致性自检

## 9. 防复发测试

本次新增的测试针对的都是**测试全绿也发现不了**的问题类型：

| 测试 | 防的是什么 |
| --- | --- |
| `TestCreateProjectABIParamsMatchContractTuple` | calldata 结构体与合约 tuple 字段错位 |
| `TestScaleTierOutputOrderMatchesDecoder` | 按下标解码与 ABI 输出顺序脱节 |
| `TestQuoteFloorAllocationMatchesContract` 等 3 项 | Go 报价公式与 Solidity 逐 wei 差分（夹具由 `scripts/gen-quote-differential-fixture.js` 从真实合约产出） |
| `TestNodeDistributionUsesContractPrecision` | 节点分润精度偏离 1e36 |
| `chain/reader_test.go` 的 ABI 存在性断言 | 读取已改名或删除的 getter |
| `tools/curve-sim/verify.js` 第 6 组 | 模拟器与生产曲线分叉 |

**曲线经济参数变更后，务必重新生成差分夹具：**

```bash
npx hardhat run scripts/gen-quote-differential-fixture.js
```
