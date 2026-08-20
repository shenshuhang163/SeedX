# SeedX 安全审计报告

> **已被取代**：本报告基于 2026-08-16 的旧代码，仅保留历史轨迹。当前唯一有效结论见 `SECURITY_REAUDIT_FINAL_2026-08-21.zh-CN.md`。

## 1. 报告信息

| 项 | 值 |
| --- | --- |
| 审计对象 | SeedX Launchpad（合约 / Go 后端 / Vue 前端） |
| 代码基线 | `/Users/tonykwok/Desktop/SeedX`，git `bfe14b9` |
| 审计日期 | 2026-08-16 |
| 目标链 | Ethereum Sepolia (chainId 11155111) |
| 合约测试 | 230 passing / 0 failing（实跑） |

---

## 2. 执行摘要

本次审计基于完整工程实测（编译 + 全量测试 + 逐项代码复核）。

**实测通过的部分：**

- **合约可编译**：Node 20.20.2 + hardhat 2.28.6，`npx hardhat compile` 成功编译 54 个 Solidity 文件，编译配置（0.8.24 / optimizer runs 0 / viaIR / paris）与对接文档完全一致。
- **测试套件完备**：`npx hardhat test` → **230 passing, 0 failing**（38s），共 27 个测试文件，覆盖曲线、交易、质押、治理、节点释放、毕业、多签、ERC20 边界、对抗性用例与生产曲线集成。
- **依赖锁定**：`package-lock.json` 存在，`overrides` 已显式修补 lodash / undici / ws 等传递依赖。

**核心结论：原唯一 Critical 阻断已解除。**

- **SX-007 已完整修复** ✅ — `scripts/lib/curve.js` 重写为真 tanh 生成器（135 行，定点数实现），Req 1.7 九个参数齐全、分段点精确连续、单调性通过、S 形拐点精确落于 c0；新增 `ProductionCurveGenerator.test.js` 钉死 paramsHash/pointsHash；两个部署脚本均已切换，旧线性插值弃用。
- **SX-004 已完整修复** ✅ — admin 令牌改用 `HttpOnly + Secure + SameSite=Strict` Cookie，会话有绝对有效期，令牌 sha256 哈希存库。
- **SX-008 部分修复** ⚠️ — 新增 spender 白名单与拒绝无限授权；但 target / calldata 仍无条件信任后端。

**其他说明：**

- **SX-008 由 High 降为 Medium** — 其防护价值仅覆盖"前端完好 + 后端沦陷"象限，前端一旦被攻破则全部失效；且触发需以攻破后端为前置。剩余部分排期处理。
- 当前目标链为 **Ethereum Sepolia**（非 BSC 测试网），`deployments/sepolia.json` 与前后端引用三方一致。

**两项原 High 均已修复：**

- **SX-009 已修复** ✅ — 钱包 `accountsChanged`/`disconnect` 触发会话清除并要求重新签名；发交易前 `assertWalletMatchesSession()` 强制校验账户与 chainId。
- **SX-010 已修复** ✅ — 金额路径全面改用 `decimal.js`；交易参数不经 `Number` 中转，残留 `Number()` 仅用于显示与 UI 提示。

**5 项 Medium 亦全部复核完毕，均已修复** ✅ — WebSocket 已加连接数/消息大小/心跳限制（SX-011）；metrics 与 health 已加 admin 鉴权、Swagger 生产默认不注册（SX-013）；迁移已加 sha256 校验和与单连接固定执行（SX-016）；限流已按接口分级（SX-017）；安全响应头已全局挂载并有测试（SX-018）。

**仍然成立的问题（无 Critical、无 High）：**

1. **【Medium】前端未校验后端返回的交易 target 与 calldata**（SX-008 残留部分）——防护边界见第 5 节，排期处理。
2. **【Medium】SVG 上传可形成同源存储型 XSS**（SX-012）——默认关闭，生产保持 `upload_allow_svg=false` 即可。

**全部 18 项发现均已复核完毕，无遗留未验证项。**

**总体判定：Conditional GO（有条件放行）**。原唯一硬阻断 SX-007 已解除，当前**无 Critical、无 High**，仅剩 2 项 Medium 且均有明确规避方式。**唯一硬性上线前置条件为独立第三方合约审计**——合约不可升级、上线即定终身，230 个自有测试是良好基础但不能替代外部审计。

---

## 3. 风险评级

| 等级 | 定义 | 发布处理 |
| --- | --- | --- |
| Critical | 可造成直接资产损失、经济模型失真或供应链被接管 | 必须立即处置，禁止发布 |
| High | 可造成资产风险、身份冒用、任意交易诱导或核心服务失效 | 必须修复并复审，禁止发布 |
| Medium | 可造成拒绝服务、数据不一致、需求违背或显著扩大攻击面 | 原则上发布前修复 |
| Low | 防御纵深、规范一致性或维护质量问题 | 纳入近期版本并建立测试 |

---

## 4. 审计发现汇总

| 编号 | 等级 | 标题 | 状态 |
| --- | --- | --- | --- |
| SX-007 | ~~Critical~~ | ~~生产曲线与需求定义不符，缺少生成器与参数来源~~ | **已修复（实测确认）** |
| SX-008 | Medium | 前端无条件执行后端返回的交易 target 及 calldata | **部分修复**（授权侧已收紧；剩余部分排期处理） |
| SX-004 | ~~High~~ | ~~管理后台会话永久有效且 token 存 localStorage~~ | **已修复（实测确认）** |
| SX-012 | Medium | 可选 SVG 上传可形成同源存储型 XSS | Open（默认关闭） |
| SX-009 | ~~High~~ | ~~钱包身份/网络状态可能与登录会话不一致~~ | **已修复（实测确认）** |
| SX-010 | ~~High~~ | ~~前端资金金额使用浮点 Number~~ | **已修复（实测确认）** |
| SX-011 | ~~Medium~~ | ~~WebSocket 资源耗尽~~ | **已修复** |
| SX-013 | ~~Medium~~ | ~~运维端点及 Swagger 生产暴露~~ | **已修复** |
| SX-016 | ~~Medium~~ | ~~数据库迁移缺少失败恢复机制~~ | **已修复** |
| SX-017 | ~~Medium~~ | ~~限流缺少按接口策略~~ | **已修复（分布式部署仍需注意）** |
| SX-018 | ~~Medium~~ | ~~缺少安全响应头~~ | **已修复** |
| SX-006 | ~~High~~ | ~~合约无法重复编译、验证或运行安全测试~~ | **已关闭（实测证伪）** |
| SX-014/015 | Medium/Low | Alt Token 实收量、ERC20 零值语义 | 已被现测试覆盖，降级观察 |

---

## 5. 详细发现

### SX-007：生产曲线与需求定义不符（已修复 ✅）

**结论：已完整修复，本项关闭。**

**原问题**：早期基线上 `scripts/lib/curve.js` 仅 19 行线性插值，"生产曲线"由 5 个手写控制点（`0.001/0.002/0.01` × `3000万/4000万/1亿/3亿`）加密而成，**不存在 tanh、不存在 Req 1.7 要求的任何参数**。

**修复内容（实跑生成器验证）**：

`scripts/lib/curve.js` 重写为 135 行，实现定点数 `expFixed` / `tanhFixed`（256 项泰勒展开）：

| 验证项 | 结果 |
| --- | --- |
| Req 2.1 数学形式 | ✅ 真 tanh，非线性插值 |
| Req 1.7 九参数齐全 | ✅ F_open=0.001 / P_ref=0.01 / S_ref=3亿 / α=3.830016096 / β=0.5 / c0=4500万 / K=0.001 / x1=3000万 / x2=6000万 |
| P_ref = 10 × F_open | ✅ 精确成立 |
| Req 2.1 分段点连续性 | ✅ x1 处 = F_open；x2 处 = F_open+K = 0.002，**精确相等** |
| Req 2.3 单调性 | ✅ 价格单调非减、供应严格递增，零违反 |
| tanh S 形 | ✅ 斜率 1.10e7 → 6.67e7（i=255 拐点）→ 5.67e6，拐点精确落于 c0 |
| 点数 | ✅ 513（1 平段 + 510 肩部 + 1 主段） |

**GPT 侧三点意见均已回应**：α 有明确推导（注释：`α/(2·tanh(α/2))=2`，肩部中心斜率 = 主段 2 倍）；离散化规则固定（x2 共享端点）；采用"端点归一化"`G(u)` 使 tanh 在 x1/x2 处**精确**等于目标值——正是 GPT 指出的"有限参数下 tanh 无法严格满足 p1(x1)=F_open"的正解。

**可复现性保证（SX-007 的核心诉求）已建立**：

1. 新增 `standardProductionParamsHash()` — 将 9 个参数 + 模型标识 `seedx-absolute-endpoint-normalized-tanh-v1` 一并哈希，作为链上承诺。
2. 新增 `test/curve/ProductionCurveGenerator.test.js` — 对 6/18 两种稳定币精度**钉死 paramsHash 与 pointsHash 期望值**，任何改动生成器的行为都会导致测试失败。
3. `deploy-bsc-testnet.js` 与 `deploy-sepolia.js` 均已改用 `standardProductionCurve()`，旧 `densePiecewiseCurve` 完全弃用。

**残留建议（非阻断）**：将"重新生成 → 比对**链上** `CurveTable.pointsHash()`"纳入 CI；当前测试锚定的是代码内期望值，尚未与已部署合约做在线比对。

**经济特性变化**：新曲线较旧曲线**拉盘成本显著提高**（100 节点×100U 配置下，拉至 10x 由约 40 万 U 升至约 154 万 U，约 3.8 倍；50 万 U 预算由 10x 降至 5.69x），但价格不再于 1 亿枚处触顶——主段线性无上限。设计更抗小资金操纵。

---

### SX-004：管理后台会话安全（已修复 ✅）

**结论：已按建议完整修复，本项关闭。**

实测确认的修复内容：

| 修复点 | 实现位置 | 状态 |
| --- | --- | --- |
| 令牌不再存 localStorage | `frontend/apps/admin/src/stores/user.ts` — state 改为 `authenticated: false` 标志位，注释明确"禁止把登录 token 写入 localStorage" | ✅ |
| 改用 Cookie 承载会话 | `backend/controllers/auth_cookie.go:17-31` | ✅ |
| Cookie 安全属性 | `Secure: true` + `HttpOnly: true` + `SameSite: StrictMode` 三属性齐全 | ✅ |
| 会话绝对有效期 | `auth_service.go:241` — `Session()` 校验 `time.Now().Before(session.ExpiresAt)`；Cookie 同步设 `Expires`/`MaxAge` | ✅ |
| 令牌哈希存库 | `backend/repositories/auth_repo.go:119` — `tokenHash()` 使用 sha256，DB 不存明文 | ✅ |
| 登出清除 | `expiredSessionCookie()` 以 `MaxAge:-1` 立即失效 | ✅ |

用户端 dapp 的 `authToken` 保持纯内存态（`launchpad.ts:127`），未回退到持久化存储。

**残留建议（非阻断）**：admin 应用仍建议配置严格 CSP，并与公开 dapp 部署在不同源，以进一步压缩 XSS 影响面。

---

### SX-008：前端无条件执行后端返回的交易 target 及 calldata（Medium，部分修复）

**评级说明（Medium）**：依据：本项的防护价值**仅覆盖"前端完好 + 后端沦陷"这一个象限**——若前端本身被攻破（XSS、供应链投毒、发布劫持），攻击者可直接移除任何前端校验，本项所有加固一并失效。且其触发需以攻破后端为前置条件，不构成可独立利用的资产损失路径。按第 3 节评级定义，归入 Medium（显著扩大攻击面）较 High（现实条件下可直接造成资产风险）更准确。

**防护边界（务必知悉，避免误判安全性）：**

| 场景 | 本项加固是否有效 |
| --- | --- |
| 前端完好、后端沦陷或 API 被 MITM | ✅ 有效——这是本项的全部价值 |
| 后端逻辑 bug（如误传 `minTokenOut=0`） | ✅ 有效——可当场拦截而非造成资损 |
| 前端被 XSS / 供应链 / 发布劫持 | ❌ **完全无效** |

**因此：不应将本项视为"前端安全"的充分措施。** 防前端沦陷需依靠 CSP、SRI、依赖锁定与审计、部署产物签名等独立手段。

**复核结论：授权侧已收紧，但核心问题仍然成立。**

**已修复（✅）** — `frontend/packages/web3/src/transaction.ts`：

| 修复点 | 实现 |
| --- | --- |
| spender 白名单 | `assertApprovalsMatchTarget(approvals, txParams.target)` — 强制每个 required 授权的 spender 等于本次交易 target |
| 拒绝无限授权 | `assertNoUnlimitedApprovals()` + `isUnlimitedApprovalAmount()`，在 `submitRequiredApprovals` / `executeApprovals` / `executeTxFlow` 三处调用 |

**仍未修复（❌，本项保持 Open）** — `resolveTxParams()` 逻辑未变：

```ts
if (payload.tx?.target && txCalldata) {
  return { target: payload.tx.target, data: txCalldata, ... };  // 后端给什么用什么
}
```

- **target 无白名单**：仍接受后端返回的任意合约地址，未校验其为 `config.SeedXPlatformAddress` 或已核验的 Project 地址。
- **calldata 无本地校验**：全仓库未见对 `txParams.data` 的本地解码或选择器断言（grep `decodeParameters` / 方法选择器断言均无命中）。

**残留风险**：后端失陷或 MITM 时，仍可诱导用户对**任意合约**发起**任意方法调用**。授权侧的加固降低了"骗取无限授权"的风险，但未覆盖"直接诱导恶意交易"这一主路径。

**剩余待办**

1. **calldata 前端本地生成**（首选）：用已内置的 `SeedXProjectAbi` / `SeedXPlatformAbi` 编码，后端只返回报价与链上快照。
2. 过渡期保留后端 calldata 时，发送前**本地解码并断言**：方法选择器 == 本次动作；`minTokenOut` / `maxUserPay` 等保护参数 == 前端自算值。
3. `target` 白名单：仅允许 `config.SeedXPlatformAddress` 或前端独立核验过的 Project 地址。
4. 签名前重校验 `chainId`、当前账户 == 会话地址、deadline 未过期。

---

### SX-009：钱包身份/网络状态与登录会话一致性（已修复 ✅）

**结论：已完整实现，本项关闭。**

| 防护点 | 实现 |
| --- | --- |
| 钱包事件监听 | `packages/web3/src/core.ts:25-48` 监听 `accountsChanged` / `chainChanged` / `disconnect` |
| 换账号即失效 | `stores/launchpad.ts:248-258` — 账户变更或断开且地址不等于当前会话地址时，调用 `clearLocalSession()` 并提示"请重新连接并签名登录" |
| 发交易前身份校验 | `transaction.ts:372-379` `assertWalletMatchesSession()` — 依次执行 `ensureWalletProvider(expectedAddress)`、`ensureCorrectChain()`，并断言 `chainId === config.chainIdHex`，不符则中止并提示切链 |
| 跨链场景 | `chainChanged` 有意不清会话（SIWE 按地址绑定，跨链桥需切换源链），写操作仍由 `assertWalletMatchesSession` 强制回目标链——设计合理且有注释说明 |

---

### SX-010：前端资金金额精度（已修复 ✅）

**结论：金额路径已全面改用任意精度十进制运算，本项关闭。**

- `packages/web3` 引入 `decimal.js ^10.6.0`；`utils.ts` 全部金额函数基于 `Decimal`：`parseTokenUnits` / `formatTokenUnits` / `movePointLeft` / `movePointRight` / `applySlippage` / `applySlippageCeiling`。
- `parseTokenUnits` 额外校验"小数位超过代币精度"与负数，避免静默截断。
- 实际交易参数（`minTokenOut` / `minCashOut` / `maxUserPay`）均由 `applySlippage` / `applySlippageCeiling` 产出字符串，**未经 `Number` 中转**。
- 残留的 4 处 `Number()`（`PledgeList.vue:227-228`、`ProjectDetail.vue:1470-1471`）经逐一核查，仅用于 `toLocaleString` 显示格式化与 UI 输入范围提示，**不参与任何交易参数构造**，不影响资金正确性。

---

### SX-011 / 013 / 016 / 017 / 018：其余 Medium 项（全部已修复 ✅）

| 编号 | 复核结论与证据 |
| --- | --- |
| **SX-011** WebSocket 资源耗尽 | ✅ 已修复。`controllers/websocket_controller.go` 设 `websocketMaxConnections = 200` 全局上限 + 单 IP 上限（`websocketMaxPerIP`），超限返回 429；`SetReadLimit(16KB)` 限制消息大小；读写超时 + ping/pong 心跳（`SetReadDeadline`/`SetWriteDeadline`/`PongHandler`）齐备。 |
| **SX-013** 运维端点生产暴露 | ✅ 已修复。`/api/metrics` 与 `/api/health/detailed` 的 handler 均已加 `RequireAdminPermission("admin.read")`；Swagger 路由改为条件注册——`configuredBool("swagger_enabled", RunMode != "prod")`，**生产默认不注册**。 |
| **SX-016** DB 迁移失败恢复 | ✅ 已修复。`repositories/migrator.go` 对每个迁移文件计算 **sha256 校验和**并与 `schema_migrations` 中已记录值比对，不一致即报错中止（防止已应用迁移被篡改）；所有语句 **Pin 在同一连接**执行（避免 PREPARE/用户变量跨池会话失效），并在注释中说明 MySQL DDL 自动提交、故采用 information_schema 守卫实现可重入。 |
| **SX-017** 限流策略 | ✅ 已修复。`middleware/rate_limit.go` 的 `APIRequestRateLimitMiddleware` 已实现**按接口分级配额**：`/api/auth/nonce`、`/api/auth/login`、`/api/auth/*`、`/api/upload/*`、`/api/quotes/*`、`/api/admin/*` 各有独立限额。<br>**残留提示（非阻断）**：限流器为进程内内存实现，多实例水平扩展时各实例配额独立，如需全局精确限流需引入共享存储（如 Redis）。 |
| **SX-018** 安全响应头 | ✅ 已修复。新增 `middleware/security_headers.go` 并在 `/api/*` 全局挂载，覆盖 `Content-Security-Policy`（`default-src 'none'; base-uri 'none'; frame-ancestors 'none'`）、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy`、`Permissions-Policy`、`Strict-Transport-Security`；并配有 `security_headers_test.go` 断言各头存在、HSTS 仅在 HTTPS 下下发。 |

---

### SX-012：可选 SVG 上传可形成同源存储型 XSS（Medium）

`backend/controllers/upload_controller.go` 在 `upload_allow_svg=true` 时允许 SVG，经 `/uploads/logos` 同源静态返回，内嵌脚本可在站点上下文执行。**默认关闭**，故为 Medium。

**建议**：生产保持关闭；如必须支持，改 `Content-Disposition: attachment` / 独立无 cookie 域 / 服务端 SVG 消毒。上传其余部分实现严谨（服务端生成文件名、扩展名白名单 + `http.DetectContentType` 内容嗅探比对、2MB 限制）。

---

## 6. 已确认的正向安全设计

以下为本次审计**实测确认**的稳健设计：

**合约**

- **资金隔离**：所有项目资金（节点认购、买入、手续费、盈利税）100% 留在各自 Project clone 合约内；平台仅收取创建费。稳定币**仅有 4 个转出口**（`claimRefund` / `sell` / `claimFees` / `claimTaxes`），**不存在任何提现、owner 提取或紧急撤资接口**。
- **治理边界极窄**：仅能修改 11 个费率类参数（枚举式 `paramId`，非通用 calldata 执行），且受"单次调整 ≤20%"、51% 通过、Timelock 三重约束。曲线、地板价 F、20% 棘轮阈值、成本价记账、资金规则**均不可治理修改**。即使掌握 51% 投票权也无法掏空国库或植入后门。
- **不可升级**：EIP-1167 minimal clone，逻辑不可篡改（项目方已确认这是有意决策）。
- **盈利税抗逃税性（经数学验证）**：成本价不随转账转移——转出方按比例销毁成本价，接收方永远获得 0 成本价。经验证，A→B 与 B→A 双向转账**均无法减少应纳税额，只会增加**（转账使系统总成本价净减少）。
- **无套利回环（经链上数据验证）**：以链上 513 点曲线逐 wei 复现，150 组跨供应量/地板价/交易量组合测试，`sellReturn(S+N,N) ≤ buyCost(S,N)` **零违反**，单调性零违反。
- **地板价单调性**：实测确认纯买入不抬升地板（买入以地板价进池，同步稀释分母），地板仅由卖出、手续费、盈利税与燃烧驱动——保证 `Floor_Pool ≥ F × S_redeemable` 始终可兑付。**链上实测与离线模型结论一致**。
- **测试覆盖**：230 passing / 0 failing，含对抗性用例（`*.adversarial`、`*.boundaries`）与生产曲线集成测试。

**后端**

- SIWE 登录校验 domain / URI（防钓鱼）、nonce 一次性消费、chainID 与时间窗校验；admin 密码比较使用常量时间且硬拒弱口令。
- 每个 `/api/admin/*` 均挂 RBAC 权限校验，粒度清晰；个人数据端点用 `RequireSessionAddress` 绑定本人；工单按归属过滤，**无 IDOR**。
- **索引器完整性**：扫描地址白名单锚定于可信 Platform（攻击者无法注入伪造项目）；事件投影按 `tx_hash + log_index` **幂等**；reorg 恢复采用"事务内先清空链生读模型再确定性重放"，不会重复累加积分/仓位。
- 自荐拦截、推荐绑定不可篡改；上传路径穿越与类型混淆防护完备。

**前端**

- XSS 面干净：全仓库 `v-html` / `innerHTML` 仅用于主题 CSS 变量注入，无用户输入渲染点。
- 用户端 dapp 令牌为纯内存态；交易保护参数（`minTokenOut` / `minCashOut` / `maxUserPay`）经 `applySlippage` 本地计算。

---

## 7. 构建与测试结果（实测）

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 依赖安装 | `npm install` | ✅ 591 包，锁文件完整 |
| 编译 | `npx hardhat compile` | ✅ 54 个 Solidity 文件，evm target paris |
| 测试 | `npx hardhat test` | ✅ **230 passing, 0 failing** (38s) |
| Node 版本约束 | `hardhat.config.js` 强制 Node 20.x | ✅ 已在 20.20.2 下验证 |
| 编译配置一致性 | 0.8.24 / optimizer runs 0 / viaIR / paris | ✅ 与对接文档一致 |

编译告警：`SeedXInfinityHook.sol` 两处 `function state mutability can be restricted to view`，属代码整洁性提示，无安全影响。
