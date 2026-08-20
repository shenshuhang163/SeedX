# SeedX 曲线机制第二次复审报告

> 本报告已被同日的第三次复审取代。最新结论见 `SECURITY_REAUDIT_FINAL_2026-08-21.zh-CN.md`。

## 1. 结论

| 项目 | 结果 |
| --- | --- |
| 审计目录 | `/Users/tonykwok/Desktop/SeedX` |
| 审计基线 | Git HEAD `fbefe70` 加当前未提交工作区改动 |
| 复审日期 | 2026-08-21 |
| 目标链 | Robinhood Chain |
| 上线结论 | **NO-GO：尚不满足生产上线标准** |

本次修改已经实质解决了上一轮最关键的曲线设计问题：确定性 5 倍生产曲线已经进入 BigInt 生成器；曲线哈希已锁定；`x3` 后行为和是否采用 R10 已在需求中明确；地板池、质押债权和偿付不变式也改成了统一的全供应口径。

但当前存在一个新的高风险一致性问题：Solidity 已采用“`floorPool + totalPledgeDebt` / `totalSupply`”模型，而 Go 报价仍按旧的“`floorPool` / `redeemableSupply`”模型计算。除此之外，Robinhood 部署脚本、前端生产曲线常量、后端 canonical 部署校验及治理参数 12 的后端处理仍停留在旧版本。也就是说，合约核心明显改善，但生产部署和产品链路尚未跟上。

本轮未发现新的、可以直接无权限盗取合约资产的代码路径；但仍有 2 个 Critical 和 2 个 High 级上线阻断项，不能以当前工作区直接部署。

## 2. 已完成修复

### 2.1 5 倍生产曲线已实现

`scripts/lib/curve.js` 已实现确定性 BigInt 生成器：

- 模型：`seedx-derived-endpoint-normalized-tanh-v2`；
- 513 个点；
- `S_ref = 300,000,000` 时价格为开盘价 5 倍；
- `x2` 由参数推导，不再错误固定为 6000 万；
- 6 decimals 参数哈希：`0x102335...504a`；
- 6 decimals 点表哈希：`0x74299c...89c62`；
- 6/18 decimals 均有固定哈希回归测试。

实测 6 decimals 关键价格：

| 供应量 | 价格 |
| --- | --- |
| 3000 万 | 0.001000 |
| 约 4547 万（x2） | 0.001389 |
| 6000 万 | 0.001595 |
| 3 亿（S_ref） | 0.005000 |
| 6 亿 | 0.009256 |

### 2.2 合约偿付模型已统一

当前 Solidity 的关键规则为：

- 候选地板：`(floorPool + totalPledgeDebt) / totalSupply`；
- 地板池覆盖：`floorPool + totalPledgeDebt >= floorPrice × totalSupply`；
- 总资产覆盖：`reserveCash + totalPledgeDebt >= effectiveArea(totalSupply, floorPrice)`；
- 解押时现金回流、债权减少，账面资产和地板池口径保持闭合；
- 毕业时销毁质押 Token，并在迁移前清零质押债权。

在当前“借款不还则抵押 Token 永久锁定”的假设下，这个模型是保守且可闭合的。本轮未发现该模型导致无担保赎回或直接资不抵债的路径。

### 2.3 上一轮产品待决项已明确

权威需求已明确：

- “5 倍”是 `S_ref` 处的价格锚点，不是供应量或价格硬上限；
- `S > S_ref` 后沿最后一段继续线性延伸；
- 不采用 R10 的 `maxAffordableFloor`，不可负担的完整候选地板继续采用 skip 规则。

因此上一报告中 SX-CURVE-03、SX-CURVE-04 已从“待决”转为已确认的协议行为。上线材料必须准确披露这一行为。

### 2.4 ABI 和治理前端已部分同步

- `SeedXProject` 的三份主 ABI 已与当前编译产物一致；
- 后端链读取已加入 `floorAllocationBps`、`ratchetThresholdBps`；
- 前端治理选项和校验已加入 paramId 12；
- Solidity 测试已覆盖 paramId 12 和新的偿付场景。

## 3. 仍阻断上线的问题

### SX2-01【Critical】Go 报价与 Solidity 使用不同的质押/棘轮模型

Solidity 当前在 `SeedXProject._ratchet()` 中使用：

```text
candidate = (floorPool + totalPledgeDebt) / totalSupply
affordable = reserveCash + totalPledgeDebt >= area(totalSupply, candidate)
```

但 `backend/services/quote_chain.go` 仍使用：

```text
candidate = floorPool / (totalSupply - supplyPledged)
affordable = reserveCash >= area(totalSupply, candidate) - candidate × supplyPledged
```

报价上下文也没有读取 `totalPledgeDebt`。旧公式把质押抵免按“候选新地板 × 质押数量”计算，而链上真实债权是质押发生时锁定的历史借款额；地板上涨后两者可能明显不同。

例如总供应 6000 万、质押 1000 万、质押债权 1 万、地板池 5.1 万、当前地板 0.001：

- 合约候选值：`(51000 + 10000) / 60000000 = 0.00101667`，未达到 2% 门槛；
- 后端候选值：`51000 / 50000000 = 0.00102`，会认为达到门槛。

**影响**：买卖报价的 `NewPrice`、价格影响和棘轮结果可能与链上实际成交不同；后端还可能因为高估质押抵免而把链上会 skip 的候选值显示为可接受。这是生产交易链路的硬阻断。

**必须修复**：

1. 报价快照读取并缓存 `totalPledgeDebt`；
2. 完全复制 Solidity 的候选值和 affordability 整数公式；
3. 买入、卖出、质押买入分别传入交易后的 debt、supply、reserve、floorPool；
4. 增加 Go 与 Hardhat 的逐 wei 差分测试，覆盖历史低地板质押后再抬升地板的场景。

### SX2-02【Critical】生产部署与 readiness 仍指向旧曲线或 debug 曲线

新生产生成器虽已完成，但并未贯通部署和运行时校验：

- `scripts/deploy-robinhood-testnet.js` 仍注册 5 点 `seedx-robinhood-testnet-usdg6-debug-v1`，并设置 `production=false`；
- `frontend/packages/web3/src/config.ts` 仍要求旧 v1 模型、旧参数/点表哈希和旧 `x2=6000 万`；
- `backend/services/config_service.go` 仍只接受旧 Sepolia 地址、旧 v1 模型和旧哈希；
- `scripts/deploy-sepolia.js` 虽调用新生成器，却仍断言 6000 万价格 0.002、3 亿价格 0.01、6 亿价格 0.02，必然拒绝新曲线。

**影响**：Robinhood 脚本部署出来的不是本次审计的生产曲线；即使人工部署新曲线，前端 readiness 和后端 canonical 校验仍会拒绝它；Sepolia 脚本则会在锚点检查处直接失败。

**必须修复**：建立一个生成曲线承诺的单一真相源，并让 Robinhood/Sepolia 部署脚本、部署清单、后端 canonical 校验和前端 readiness 全部消费同一组模型、参数和哈希。生产流程必须明确禁止 debug 曲线。

### SX2-03【High】paramId 12 仍无法通过后端治理服务

Solidity 和前端治理配置已经支持棘轮阈值 paramId 12，但 `backend/services/project_service.go` 的 `governanceParamCurrentAndCap()` 仍只处理 1–11，并返回：

```text
paramId must be between 1 and 11
```

前端 `parseActionToParamId()` 的 action 映射支持 12，但纯数字输入仍限定 `<= 11`。索引器也没有 `ratchet_threshold_bps` 投影列，paramId 12 的历史 previous value 固定为空。

**影响**：治理页面看似支持新参数，但创建/校验链路会被后端拒绝，历史治理记录也不完整。

**必须修复**：后端加入 paramId 12 当前值和 2000 bps hard cap；前端数字解析放宽到 12；数据库增加投影字段或从事件/链上状态可靠回填，并增加端到端治理测试。

### SX2-04【High】关键事件的字段语义已变化但 ABI 名称未更新

`FloorRatchet` 和 `FloorRatchetSkipped` 的最后一个字段仍命名为 `redeemableSupply`，但当前 `_ratchet()` 实际传入的是 `totalSupply`。同时事件只记录 `floorPool`，候选值的真实分子已经是 `floorPool + totalPledgeDebt`。

**影响**：存在质押时，索引器、监控和审计工具会把总供应误读为可赎回供应，也无法仅根据事件字段复算候选地板。当前测试只在无质押状态验证事件，因此未发现语义偏差。

**必须修复**：新部署前将字段重命名为 `totalSupply`；建议同时记录 `totalPledgeDebt` 或 `accountedFloorPool`，并同步 ABI、索引器和事件测试。

## 4. 中低风险与测试缺口

### SX2-05【Medium】`SeedXProjectRules` 独立 ABI 仍过期

`abi/SeedXProjectRules.json` 的 `checkCoreInvariant` 缺少新增的 `totalPledgeDebt` 参数，与当前编译产物不一致。虽然主项目 ABI 已同步，但任何直接编码或验证该库调用的工具都会得到错误签名。

### SX2-06【Medium】独立偿付测试仍在验证旧模型

`SeedXProject.productionCurve.integration.test.js` 和 `SeedXProject.accounting.test.js` 中的辅助断言仍使用 redeemable supply 和 `candidate × pledged` 抵免。合约自己的不变式会使测试通过，但这些“独立核算”没有真正验证新公式。

应改为分别断言：

```text
floorPool + totalPledgeDebt >= floorPrice × totalSupply
reserveCash + totalPledgeDebt >= effectiveArea(totalSupply, floorPrice)
```

### SX2-07【Medium】模拟器与生产生成器的肩部参数不一致

生产生成器使用归一化 `alpha = 3.830016...`；模拟器使用 `c0 = 2.22`，等价 `alpha = 4.44`。两者在肩部的最大逐点价格偏差约 1.01%。对称面积使 theta 未受影响，但模拟器并不能精确复现生产点表。

应选择唯一参数，并让模拟器直接读取生产生成器常量。需求中同时出现 `c0=2.22` 和 `alpha=3.830016` 也应统一。

### SX2-08【Low】测试和注释尚未同步

- `go test ./chain` 失败：读取计划实际为 immutable=21、dynamic=28，测试仍期待 22/26；
- `scripts/lib/curve.js` 的注释称肩部中心斜率为主段的 2 倍，但按当前参数实际不是 2 倍；
- paramId 12 的索引数据库迁移缺失；
- 后端 `services` 全量测试仍依赖本地缺失的 `conf/app.conf`，不具备开箱即跑的 CI 条件。

## 5. 本轮验证结果

| 检查 | 结果 |
| --- | --- |
| Hardhat 全量 | **255 passing / 0 failing** |
| 曲线模拟验证 | **全部通过**；span=5 零换手场景统计 29 次 ratchet、928 次 skip |
| 前端 SeedX production build | **通过** |
| Solidity release 检查 | **通过**；runtime 23,910 bytes，低于 EIP-170 上限 666 bytes |
| Go `./chain` | **失败**；测试期望的静态/动态方法数量已过期 |
| 主项目三份 ABI | **与编译产物一致** |
| `SeedXProjectRules` ABI | **不一致**；缺少 `totalPledgeDebt` 参数 |
| Go/Hardhat 报价差分 | **不存在，且人工审查已确认公式不一致** |

测试绿灯不能覆盖配置和跨语言公式错配。本轮的 Critical 问题主要是静态检查和公式对照发现的，现有测试没有覆盖它们。

## 6. 修复优先级与估算

这些属于同一轮曲线切换的收尾，不应重新估算成数周：

| 顺序 | 工作 | 估算 |
| --- | --- | --- |
| 1 | Go 报价切换到 debt/full-supply 模型并做差分测试 | 0.5–1.5 工程日 |
| 2 | Robinhood/Sepolia 脚本、前端和后端 canonical 哈希统一 | 0.5–1 工程日 |
| 3 | paramId 12 后端、前端解析、索引投影 | 0.5–1 工程日 |
| 4 | 事件字段、Rules ABI、测试和注释同步 | 0.5–1 工程日 |
| 5 | 全链路回归与重新复审 | 0.5–1 工程日 |

合计约 **2.5–5.5 工程日**，不包含外部审计排期和真实 Robinhood 网络部署等待时间。

## 7. 上线门槛

当前结论保持 **NO-GO**。至少满足以下条件后再做最终上线复审：

1. Go 报价与 Solidity 对新模型逐 wei 一致；
2. Robinhood 实际部署的曲线地址、模型、参数哈希和点表哈希与本报告审计对象完全一致；
3. 前端 readiness、后端 canonical 配置及所有部署脚本使用相同承诺；
4. paramId 12 从前端、后端、链上到索引历史全链路可用；
5. 事件语义、Rules ABI和独立偿付断言同步；
6. Hardhat、Go、前端构建、部署 dry-run 和 Go/Hardhat 差分测试全部通过；
7. 修复后的最终提交做一次独立复审，并固定可复现的 commit、source bundle hash 与部署清单。

任何审计都无法诚实承诺“100% 不会有漏洞”。可执行的高信心上线标准是：已知 Critical/High 清零、规格/合约/报价/部署配置唯一一致、关键经济公式有跨实现差分测试、上线字节码与审计提交完全相同，并完成独立第三方审计。
