# SeedX 当前安全复审报告（严格复核版）

> **本文件是唯一有效的当前结论。** 其他 `SECURITY_*AUDIT*.md` 仅保留历史审计轨迹，不用于判断当前状态。

## 1. 审计口径与最终结论

| 项 | 当前结果 |
| --- | --- |
| 审计目录 | `/Users/tonykwok/Desktop/SeedX` |
| 审计基线 | Git HEAD `fbefe70` 加 2026-08-21 当前未提交工作区改动 |
| 审计范围 | Solidity 合约、曲线生成器/模拟器、Go 后端、Vue 前端、ABI 和测试 |
| 暂不纳入 | 真实网络地址、Robinhood 最终部署清单与已部署字节码 |
| 未关闭 Critical | **0** |
| 未关闭业务/集成 High | **1** |
| 未关闭供应链 High | **1** |
| 未关闭 Medium | **2** |
| 未关闭 Low/工程门禁 | **2** |

结论不是 GO。曲线合约的买入、卖出、质押加仓路径和偿付不变式已经达到较强测试覆盖，未发现无权限绕过曲线、任意增发、直接盗取储备或破坏地板单调性的路径；但 `SeedXPlatform` 运行时 ABI 已与当前合约脱节，会阻断档位读取、档位管理和正常项目创建流程，必须在上线前修复。

## 2. 曲线与业务逻辑复核

### 2.1 曲线强制执行结论

当前所有交易态铸造/销毁路径均使用同一个固化的 `curveTable`：

- 普通买入：`tokensForCash(totalSupply, netCash, F_tx)`；
- 普通卖出：`sellReturn(totalSupply, tokenIn, F_tx)`；
- 质押加仓：`buyCost(totalSupply, buyToken, F_tx)`；
- 节点预售是进入 Trading 前的固定价启动流程；毕业后切换外部 AMM，二者是设计明确的生命周期边界，不属于交易态曲线绕过。

Project 初始化时固化 Curve runtime codehash，三条交易路径在调用前再次检查 codehash。曲线表通过 `paramsHash + pointsHash + codehash` 登记；生产 Chunked 表 finalize 后不能追加或修改点。

本轮没有发现第二条交易 mint/burn 通道，也没有发现能让 issuer、platform admin、治理或普通用户替换已创建项目曲线的接口。

### 2.2 当前实现符合的关键设计

- 生产曲线为 5 倍跨度、513 点、endpoint-normalized tanh v2；生成器和模拟器逐点结果一致。
- 买入与质押加仓地板贡献均为 `max(theta × 曲线侧现金, F_tx × 新增 Token)`。
- 棘轮候选值为 `(Floor_Pool + Pledge_Debt_Total) / S_total`，默认 2%，paramId 12 可在 1%–20% 范围治理。
- 棘轮前执行 `R_cash + Pledge_Debt_Total >= A(S_total, F_candidate)`；不满足时跳过，不阻断交易。
- 解押按聚合借款本金比例还款，应收转回现金，不按当前 F 重复补记。
- 核心偿付口径为现金加质押应收覆盖整条有效曲线面积；质押不再从负债侧抵扣。
- 零成本 Token 在卖出时优先消耗并按完整盈利计税；Go 报价已读取 `zeroCostBalance`。
- 节点分润合约和 Go 报价均使用 `1e36` 精度；此前 `1e18` 报价误差已修复。
- 已删除普通买入、卖出、质押加仓的供应量比例单笔上限；后端报价以 `10_000` 作为内部“不限额”值，不再把 0 误判为零额度。

## 3. 当前开放问题

### OPEN-H-01【High】SeedXPlatform ABI 与当前合约不一致，档位和创建项目主链路不可用

当前编译产物中的 `SeedXPlatform.setScaleTier` 有 **21 个参数**，selector 为 `0xeca949df`；后端和前端 ABI 仍是旧版 **23 个参数**，包含已经从合约移除的 `maxNodePurchaseBps`、`maxSingleTradeBps`，selector 为 `0xcee2a941`。

直接影响：

1. `backend/services/platform_admin.go` 仍按 23 参数打包，platformAdmin 发送后会调用不存在的函数并回滚；
2. 当前 `scaleTiers` getter 返回 20 项，`backend/services/scale_tier_runtime.go` 强制要求 22 项并按旧索引解码，因此链上 Tier 会被判为不可用；
3. 公共配置和项目创建预检查依赖 `loadScaleTierConfig`，正常发行流程会被阻断；
4. 前端 `seedXPlatform.json` 及相关类型/提示仍保留已废止的两个限制字段；
5. `backend/chainabi/abi_test.go` 反而把旧的 22 项 ABI 当成正确结果，所以测试通过但掩盖了漂移。

修复建议：

- 从当前 Hardhat artifact 重新生成后端、前端 Platform ABI；
- 删除后端模型、admin calldata、Tier 解码、前端类型和 UI 中两个废止字段；
- `scaleTiers` 按当前 20 项重新映射；
- 增加 artifact → root ABI → backend ABI → frontend ABI 的规范化哈希一致性测试，并对 `setScaleTier` selector、输入数和 `scaleTiers` 输出数做门禁；
- 修复后必须实际跑一次：读取 Tier、生成并模拟 `setScaleTier`、获取公共配置、生成 `createProject` calldata。

### OPEN-H-02【High，供应链】前端生产依赖审计未通过

2026-08-21 联网实跑 `pnpm audit --prod --audit-level high`：**45 个公告，其中 19 High**。当前结果包括 Axios、lodash/lodash-es、PostCSS、nanoid 等路径。并非每个公告都可由浏览器产品直接利用，但 Axios 和 lodash 也位于 production dependency graph；在升级到修复版本或形成逐项不可利用性论证前不能放行。

### OPEN-M-01【Medium】后端卖出报价没有完整复刻合约储备检查

合约卖出要求：

```text
reserveCash >= cashOut + nodeDistributed + issuerPart + platformPart
                        + taxNodeDistributed + taxIssuerPart + taxPlatformPart
```

后端 `previewSellWithContext` 只预检查 `cashOut <= reserveCash`，随后计算交易后 reserve；若结果为负数，还会把它静默钳制为 0 并继续返回成功报价。

在存在质押债权、现金 reserve 低于曲线总负债但 `reserve + pledgeDebt` 仍满足偿付不变式的状态下，可能出现 `cashOut <= reserve` 但 `cashOut + nonReserveParts > reserve`。此时后端返回可卖，链上必然 `InsufficientReserve`，用户白付 Gas；反向按现金求 Token 的卖出报价也继承同一问题。

修复建议：在返回报价前使用与合约完全相同的 `cashOut + nonReserveParts` 检查；禁止把负 reserve 钳制为 0；向 Solidity/Go 差分 fixture 增加“高质押债权 + reserve 边界 ±1 wei”用例。

### OPEN-M-02【Medium】Platform 没有强制 Tier 使用 production Curve_Table

需求明确规定启用的 Scale Tier 必须加载 Registry 登记、finalize 的生产 Curve_Table。当前 `setScaleTier` 的判断是：只有 `productionTable == true` 时才检查 `pointCount >= 513`，但没有要求 `productionTable` 必须为 true。

Registry 允许任何人创建并登记 `productionTable=false` 的 3 点测试曲线；platformAdmin 随后可以把它设为 enabled Tier。现有 Platform 测试的默认 fixture 正是在登记 5 点非生产曲线后成功启用，因此缺口已由测试行为证实。

这不是普通用户可直接利用的无权限攻击，但它使误配置或平台管理密钥错误操作能够让正式项目使用任意简化曲线，违反“生产项目必须遵守 canonical 生产曲线”的业务约束。

修复建议：enabled 时直接要求 `ICurveTable(curveTable).productionTable() == true` 且 `pointCount >= 513`；同时校验 Registry registration 的 production 标记。若确需测试曲线，应使用独立测试 Platform 或显式 `developmentMode` 部署，不能让生产合约接受测试表。

### OPEN-L-01【Low】前端金额使用 JavaScript Number，丢失 18 位 Token 精度

项目详情和解除质押表单把余额、输入和区间转换为 `Number`，并使用 `v-model.number`。大余额或超过约 15 位有效数字的小数会被舍入，可能造成“最大卖出/最大解押”比实际余额多或少若干最小单位，表现为错误拦截或链上/后端拒绝。

不会绕过合约检查，也未发现资产损失路径，但上线前应改为字符串输入 + Decimal/BigInt 比较；展示格式化与交易原始值必须分离。

### OPEN-L-02【Low，工程门禁】前端 ESLint 当前失败

`pnpm lint` 报 8 个 error、1 个 warning，主要是 import order/sort。它们本身不是曲线漏洞，但“上线门禁全绿”尚未成立，应修复后纳入 CI。

## 4. 需求文档一致性问题

当前运行时代码按新模型执行，但需求文档和模拟器注释仍混有已废止模型，必须统一，否则下一次维护很容易把旧 bug 写回来：

- `requirements1.md` 开头仍将 `L_cash` 写成 `A(S_total) - F × S_pledged`，并称解押可能因 buffer 不足而阻断；同一文件 Requirement 13 又明确要求 `R_cash + debt >= A(S_total,F)`，并声明解押永不被此不变式阻断；
- 质押章节 6/7 的多处说明仍使用 `S_redeemable` 分母和旧负债抵扣；
- `tools/curve-sim/README.md` 与 `simulate.js` 注释仍写 `Floor_Pool >= F × S_redeemable`、`R_cash >= A - F × S_pledged`，而合约实际使用 `S_total` 与 `reserve + debt >= A`；
- Ratchet 术语一处称“无任何治理接口”，紧接着又规定 paramId 12 可治理；
- Requirement 2 的编号从 1、2、3、4、5、6 又回到 4，影响可追踪性。

本轮判断以 Requirement 13 的最终不变式、最新曲线修订和实际测试为权威口径。建议删除旧段落，而不是在旁边继续追加“新说明”。

## 5. 已复核关闭、不得重复报告的旧项

| 历史问题 | 当前状态 | 复核结果 |
| --- | --- | --- |
| 5 倍 v2 曲线未进入生产生成器 | Closed | 6/18 decimals 513 点固定哈希测试通过 |
| 模拟器与生产肩部形状不一致 | Closed | 最大相对价差 `8.88e-14%`，theta 均为 `34.8217%` |
| Go 棘轮仍使用 redeemable supply | Closed | 已使用 `floorPool + debt`、`totalSupply`、交易后 reserve 和 affordability |
| paramId 12 治理链路未闭环 | Closed | Solidity/后端/前端索引均已支持 |
| 零成本 Token 卖出报价与利润税不一致 | Closed | 已读取 `zeroCostBalance` 并通过 Solidity/Go 差分用例 |
| 节点分润报价使用 1e18 精度 | Closed | Go 已同步为 1e36 |
| 限额移除后后端把 0 当零额度 | Closed | 当前明确使用 10,000 内部 sentinel |
| Go chain/chainabi 两个旧断言 | Closed | 当前相关包测试通过 |
| Go/Solidity 正式差分测试缺失 | Closed | 已加入 `quote_differential_test.go`、fixture 和生成脚本 |

## 6. 验证结果

| 检查 | 结果 |
| --- | --- |
| Hardhat 全量 | **255 passing / 0 failing** |
| 生产曲线/模拟器 verify | **全部通过** |
| 模拟器与生产生成器 | 最大相对价差 `8.88e-14%`；theta `34.8217%` |
| Go quote/ratchet/pledge/scale-tier 定向测试 | **通过** |
| Go chainabi/repositories/models | **通过** |
| `go vet ./...` | **通过** |
| Go services 全量 | 仅 3 个旧 Sepolia canonical deployment 测试失败，按约定 Deferred |
| 前端 SeedX 强制无缓存 build | **通过** |
| 前端 ESLint | **失败：8 error / 1 warning** |
| 前端 production dependency audit | **失败：19 High** |
| Platform ABI 一致性 | **失败：合约 21/20，应用 23/22** |
| `git diff --check` | **通过** |

## 7. 上线修复顺序与放行标准

1. **P0：同步 SeedXPlatform ABI 和所有旧字段消费者**，恢复 Tier/创建项目主链路；
2. **P0：修复前端 19 个 High 依赖公告或完成逐项不可利用性审查**；
3. **P1：修复卖出 reserve 全额校验并增加 ±1 wei 差分测试**；
4. **P1：合约强制 enabled Tier 只能使用 production/finalized/≥513 点曲线**；
5. **P2：移除前端 Number 金额路径、修复 lint、统一需求文档**；
6. 固定最终 commit 后重跑全部门禁，再进入实际 Robinhood 部署审计。

放行至少要求：Critical=0、High=0、Medium=0；Hardhat、Go、前端 build/lint、ABI 哈希、依赖审计全部通过；真实部署字节码、ABI、曲线承诺和审计 commit 可相互证明一致。

任何审计都不能提供数学意义的“100% 无漏洞”保证。当前结果可以明确说明曲线核心实现已大幅收敛，但在上述 High/Medium 关闭前，不建议上线。
