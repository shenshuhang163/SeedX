# SeedX Robinhood Chain 主网最终部署前确认书

> 文档版本：`v0.2-predeployment-evidence`
> 生成日期：`2026-08-31`（Asia/Shanghai）
> 目标网络：Robinhood Chain Mainnet（Chain ID `4663`）
> 目标代码：GitHub `main`，commit `1bb2497f1b05e150a632b80aa40c5ab20a16bc20`
> 当前发布判定：**Gate A 技术证据已通过、尚未授权广播；Gate B 保持 NO-GO**

## 1. 文档目的和边界

本文是 SeedX 合约在 Robinhood Chain 主网不可升级部署前的最终参数、权限、外部依赖、部署顺序和验收门槛确认书。

本文记录已完成的只读检查、本地测试和 Robinhood 主网 fork 证据，并定义真实部署的两道门。本文自身不执行以下操作：

- 不部署任何主网合约；
- 不发送任何链上交易；
- 不修改合约、前端或后端业务代码；发布工具、测试、ABI、配置和交接材料已在隔离工作树准备，合约源码相对冻结 commit 无差异；
- 不创建真实项目或支付 `100 USDG` 创建费；
- 不提交、合并或推送 Git；
- 本确认书不重复写 RPC 完整 URL；用户指定的前后端交接文档允许记录两个完整 RPC。私钥仍禁止写入任何文件、Git、日志或交接包。

Robinhood Chain 官方资料给出的主网 Chain ID 为 `4663`、Gas Token 为 ETH、浏览器为 `https://robinhoodchain.blockscout.com`。本次部署所用 Uniswap v4 地址以 Uniswap 官方 chain `4663` 部署清单为准。

## 2. 最终决策摘要

| 项目 | 当前结论 | 广播前要求 |
|---|---|---|
| 合约代码基线 | 合约源码冻结到 `main@1bb2497...`；当前 source bundle 为 `0x01982a11...bc27` | 发布工具合并后，从刚 fetch 的干净 `main` 重算 source/release/config/harness 四项承诺 |
| 合约测试 | 完整 Hardhat suite `354 passing`；release static/source/config/harness 门禁通过 | 广播前在干净 `main` 再跑一次相同门禁，结果和承诺必须一致 |
| 主/备用 RPC | 两个端点均只读通过 Chain ID 和依赖检查 | 用户确认无需额外访问令牌，并要求把完整 URL 写入前后端交接文档 |
| 稳定币 | Robinhood 主网官方 USDG，6 decimals | 广播前再次核对 proxy、implementation、codehash、`paused=false` |
| AMM | Uniswap v4，`fee=3000`、`tickSpacing=60`；UniversalRouter `v2.1.1` 六字段编码已在 fork 双向交易通过 | 广播前再次核对七个外部合约及其 codehash/getter |
| 平台权限 | 新部署 SeedX `PlatformMultisig`，3 人、2/3 | 三名 signer 全部须达到余额门槛，且至少两人在线完成独立签名 |
| 平台最终收款 | 领导提供的 Safe，当前为 Safe 1.4.1、3 owner、2/3 | 地址已由用户最终确认，不再要求额外控制权证明 |
| 正式 Tier | 单一综合 Tier `robinhood-uniswap-v4-production`，key 已确认 | 曲线、节点范围、时间和三项 policy 必须匹配本文冻结值 |
| 生产时间 | 节点销售 90 天、Vesting 30/365 天、治理 7 天/24 小时、毕业 180/7/30 天 | 签字确认；这些值创建项目后会快照到项目，不能追溯修改 |
| 主网部署工具 | deploy/checkpoint/resume/manifest、双 verifier、Blockscout source plan、integration config、handoff builder 已实现并由测试/fork 演练 | 先合并到干净 `main`；真实广播后才能生成最终产物 |
| 主网 verifier | verifier 工具和 fork 验证已通过 | 正式部署后在主、备用 RPC 各执行一次并要求结论一致 |
| Blockscout 验证 | Robinhood custom chain 和 8 合约验证计划已通过本地/fork 演练 | 正式部署后提交并核验全部源码、库链接、构造参数；当前不得声称已验证 |
| 前后端 Multisig ABI | 三份 ABI 均已同步到当前 51 项 artifact | release check 已增加全量一致性和关键 selector 门禁 |
| 真实主网项目 | 本轮不创建 | 如需主网 canary，必须另行授权；会收费且永久占用 symbol |

## 3. 双 Gate 与 P0 状态

### Gate A：初始部署广播

Gate A 只允许部署/配置 SeedX 合约，不允许前后端开放生产写入口。进入 Gate A 前必须：发布工具已经精确提交、推送并合并到 `main`；从刚 fetch 的干净 `main` 重跑 `354 passing`、release/source/config/harness、双 dry-run、fork 和 live Gas 门禁；动态重锁 pending nonce/地址；逐笔重新估算 Gas；三名 signer 全部达到余额门槛且至少两人在线；用户另行明确授权广播。

### Gate B：前后端生产激活

Gate B 只能在真实主网部署完成后关闭：正式 primary/backup verifier 结论一致、Robinhood Blockscout 8 个部署合约源码验证通过、最终 deployment manifest/integration config/ABI/handoff ZIP 生成并校验。当前没有发生主网部署，因此这些项目均为 **POST-DEPLOY PENDING**，前后端生产激活保持 **NO-GO**。

### P0-01～P0-13

- [x] `P0-01` 正式 Tier 名称确认为 `robinhood-uniswap-v4-production`；key 为 `0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922`。
- [x] `P0-02` 用户已确认本确认书对旧需求文字的完整覆盖：Robinhood Mainnet、ERC-20、官方 USDG、Uniswap v4、单一综合 Tier、创建费直接进入当前 `revenueRecipient`。
- [x] `P0-03` 用户确认两个 RPC 不需要额外访问令牌，并明确要求把完整 URL 写入前后端交接文档。
- [x] `P0-04` 用户确认领导收款 Safe 地址正确，并明确免除额外控制权证明。
- [x] `P0-05` 三名 SeedX PlatformMultisig signer 和 `2/3` threshold 已最终确认；主、备用 live Gas 快照中三名 signer 全部达标，广播窗口仍须三人全部复核余额且至少两人在线。
- [x] `P0-06` deploy/checkpoint/resume/nonce/receipt 恢复、主网与 fork 隔离及相关测试通过；**Gate A 前仍须合并到干净 `main` 并重跑**。
- [x] `P0-07 Gate A` verifier 工具和 fork 验证通过；[ ] `P0-07 Gate B` 正式部署后的 primary/backup verifier 报告待生成。
- [x] `P0-08 Gate A` Robinhood Blockscout 配置、8 合约 FQN/constructor/library link/CREATE/CREATE2 计划与测试通过；[ ] `P0-08 Gate B` 正式部署后的 Blockscout Exact Match 待执行。
- [x] `P0-09` 按本文第 15 节分层判定：A 层 Robinhood fork 12 项核心动态链路和 B 层 `354 passing`/Sepolia 18 笔 caller-neutral live 证据通过；C 层明确为合约 N/A；未虚报第三方钱包真实 LP add/remove。
- [x] `P0-10 当前快照` 主、备用 live Gas/余额门禁均通过，三名 signer 全部达标；**Gate A 广播时仍须逐笔动态估算并重新检查**。
- [x] `P0-11` 发布门禁已拆分：生产依赖 audit 阻断发布；开发工具链 audit 独立报告且不执行 `npm audit fix --force`。
- [x] `P0-12 当前快照` 主、备用 dry-run 均为 nonce `3/3`，完整规范化 JSON 哈希一致，部署顺序、预测地址和 hook salt 已冻结；**Gate A 广播前必须动态重锁**。
- [x] `P0-13` 根目录、前端、后端 PlatformMultisig ABI 已同步为当前 51 项 artifact，并由 `check-release.js` 全量比较及固定关键 selector。

### 3.1 P0-02 需求覆盖决议的精确定义

[`requirement/requirements1.md`](../requirement/requirements1.md) 和 [`requirement/requirements2.md`](../requirement/requirements2.md) 已同步 Robinhood 主网上线覆盖条款；如旧章节仍保留历史网络或三档示例，必须以本节最终覆盖关系为准：

| 旧文字/冲突 | Robinhood 主网最终口径 |
|---|---|
| BSC / BNB Smart Chain | Robinhood Chain Mainnet，Chain ID `4663` |
| BEP-20 | Robinhood EVM 上的 ERC-20 语义 |
| USDC/USDT/BUSD 示例 | 本次 immutable 绑定官方 USDG，6 decimals；需求中的 USDC 仅为稳定币通用代称 |
| Pancake Infinity 毕业 | Uniswap v4，`graduationVenue=1` |
| 初始 `standard/growth/large` 三档 | 只启用本文第 9 节的单一综合 Tier |
| “创建费转入 PlatformMultisig” | 创建费由 Platform 直接转给 PlatformMultisig 当前 `revenueRecipient`；Multisig 不先托管该笔创建费 |

本确认书采用当前 commit `1bb2497...` 的合约实现路径和已同步的生产覆盖条款；创建费按当前 `revenueRecipient` 直接到账，不经过 Multisig 托管。

## 4. 代码和构建基线

### 4.1 冻结值

| 项目 | 值 |
|---|---|
| Git 分支 | `main` |
| Git commit | `1bb2497f1b05e150a632b80aa40c5ab20a16bc20` |
| Solidity | `0.8.24` |
| `viaIR` | `true` |
| Optimizer | enabled，`runs=0` |
| EVM target | `paris` |
| Node.js | `20.20.2` |
| 源码包哈希 | `0x01982a11831599cf680b715e4ca2ddd8e0df9a1ccf581265107c0931c4d1bc27` |
| 发布工具哈希 | `0xf5133fd2c2ad728b8078cf3e669b742b36b754f354db512a78faa7e907305f2b` |
| 配置承诺 | `0x686ca11178ab7d92568cb73bed9f9040fe1f7b60a0ada4f60d2e8136ed3b7f13` |
| Fork harness 哈希 | `0xfa0c4c723c3a91480672fa58b6d63949e89a8e7d4a3aff53ffa0a92e18b9e3cd` |

四项承诺由当前 release 工具生成。本确认文档不属于合约源码包，但发布工具合并后的 Git commit 会变化；Gate A 必须从干净 `main` 重新生成四项值并与当次 plan/checkpoint/manifest 一致，不能把本文快照当作永久值。

### 4.2 已有验证证据

| 检查 | 当前证据 |
|---|---|
| Hardhat 完整合约测试 | `354 passing` |
| Robinhood release scoped suite | `49 passing`，已包含在上述 354 项内 |
| Robinhood fork | 12 项动态覆盖全部通过；部署/配置 25 笔、生命周期 46 笔，共 71 笔 |
| 双 RPC dry-run | 规范化 JSON SHA-256 均为 `5c141554e61e85d7f596aa08469432e50635766675353729fbc2e84eac7db6a3` |
| 主/备用 live Gas 门禁 | 均通过；三名 signer 全部达到当前快照门槛；广播时必须动态复核 |
| 静态 release 检查 | 通过 |
| `SeedXProject` runtime | `23,878 bytes`，距 EIP-170 上限余 `698 bytes` |
| `SeedXPlatform` initcode | `41,953 bytes` |
| `ProjectRules` library link references | `17` |
| 生产依赖审计 | `npm audit --omit=dev --audit-level=high`：0 vulnerabilities |
| 根目录、前端、后端 PlatformMultisig ABI | 三份均为 51 项，与当前 artifacts 逐项匹配 |

发布门禁现已调整为：`npm run audit:production` 使用 `--omit=dev` 并阻断发布，当前为 0 vulnerabilities；`npm run audit:development:report` 独立输出开发工具链 `20 low / 6 moderate / 16 high / 0 critical / 42 total`，不把其误报为部署 bytecode 漏洞。`npm run check:release` 只调用生产依赖 audit。不得为追求绿色结果而执行 `npm audit fix --force`。

## 5. 网络与 RPC

### 5.1 固定网络参数

| 参数 | 值 |
|---|---|
| Network | Robinhood Chain Mainnet |
| Chain ID | `4663`（hex `0x1237`） |
| Native Gas Token | ETH |
| Block Explorer | `https://robinhoodchain.blockscout.com` |
| 官方公共 RPC | `https://rpc.mainnet.chain.robinhood.com`，仅作为额外交叉核验源 |

### 5.2 私有 RPC 使用规则

用户提供的两个私有 RPC 已在本次只读预检中分别通过。实际环境变量接口为：

- `ROBINHOOD_RPC`：主端点；Chain ID、依赖、dry-run 和 live Gas 门禁通过；只允许作为实际广播入口。
- `ROBINHOOD_BACKUP_RPC`：备用端点；Chain ID、依赖、dry-run 和 live Gas 门禁通过；默认只读，不得在主端点结果不确定时盲目重发交易。
- `ROBINHOOD_RPC_LABEL=primary|backup`：仅用于 verifier/Gas 报告标签，不承载 RPC URL。

主网专用工具已经按上述接口显式区分主/备端点；不得使用不存在的 `ROBINHOOD_RPC_PRIMARY` 或 `ROBINHOOD_RPC_BACKUP` 名称。

安全要求：

1. 两个完整 RPC 仅写入用户指定的前后端交接文档；部署 manifest、checkpoint 和命令输出仍不得复制 RPC URL。
2. 用户确认无需额外访问令牌；工具不得额外要求 token/header，也不得把 URL 打进日志。
3. 主端点超时或返回不确定状态时，先用两端查询同一 tx hash、sender pending nonce 和 receipt；确认链上不存在后才能决定后续动作。
4. 不得对“不确定 nonce”的交易重新签名或用同 nonce 猜测性替换。

### 5.3 只读链上快照

观测参考：约 block `50,306,348`，链上时间 `2026-08-30T20:49:38Z`（北京时间 `2026-08-31 04:49:38`）。这是确认文档生成时的快照，不是广播时状态。

| 项目 | 快照值 |
|---|---|
| `eth_gasPrice` | 约 `202,988,000 wei`（约 `0.203 gwei`） |
| Deployer balance | `0.037989064166 ETH` |
| Deployer latest/pending nonce | `3 / 3` |
| Deployer code length | `0`，当前为普通 EOA |

广播前必须重新读取，不得直接使用上述快照。

## 6. 账户、角色与资金路径

### 6.1 部署者

`0x896f82E06D10C6Ef8889883facF444124374D543`

- 仅用于按冻结顺序部署合约和写入曲线数据；
- 部署完成后不会自动成为 SeedX Platform 的 Owner；
- 不得把 deployer EOA 配成平台长期权限角色；
- 私钥只在本机隐藏输入，必须先由私钥派生地址并与上述地址完全匹配。

### 6.2 SeedX PlatformMultisig 初始 signer

| 序号 | 地址 | 快照状态 |
|---|---|---|
| 1 | `0x922803Ddab6d85F5baad111510ae9258d88E3cb6` | EOA，约 `0.001 ETH` |
| 2 | `0x1e77e0186d619fFDc8F96494BC96BE012e7f6cB4` | EOA，约 `0.001 ETH` |
| 3 | `0xfffA23A8717c7967c8dD936E944BB7EAdB3B6b4C` | EOA，约 `0.001 ETH` |

初始 threshold：`2 / 3`。

`PlatformMultisig` 是 SeedX 自研多签，不是领导收款 Safe。两者是两个独立的 2/3 安全域，不能混为一个钱包。

### 6.3 领导最终收款地址

`0x21B192463bE9Cdf29365bF89211Fd8b7DfAC51Ba`

只读核验结果：

| 项目 | 结果 |
|---|---|
| 地址类型 | Gnosis Safe proxy，不是 EOA |
| Safe version | `1.4.1` |
| masterCopy | `0x29fcB43b46531BcA003ddC8FCB67FFE91900C762` |
| owner 数量 | 3 |
| threshold | 2 |
| 当前 USDG 余额 | `0.003858 USDG`（3,858 base units） |
| 接收兼容性 | USDG 零额 transfer 静态调用返回成功 |

Safe owners：

1. `0xf8DB5bBC7830C3a4dA96fA30aF922e417d532aAf`
2. `0x01eEA45aC546a2cc8AeE949d6a60A0f3fa44ad26`
3. `0xe7Fd9cbAD58b51eD9094A6843d20D9F05da08370`

上述链上信息只用于识别收款地址。用户已最终确认该 Safe 地址正确，并明确不要求额外 owner 控制权或 USDG 转出证明；部署流程只重新核对地址和 code，不再把控制权证明作为 GO 门禁。

### 6.4 三个 Platform 角色的最终绑定

在 `SeedXPlatform` constructor 中，以下三个地址必须全部填写为**新部署的 SeedX `PlatformMultisig` 地址**：

| 角色 | 最终值 | 职责 |
|---|---|---|
| `platformPayout` | `PlatformMultisig` | Project 平台分润的记账/领取主体；领取本次新增稳定币后自动转发给当前 `revenueRecipient` |
| `platformAdmin` | `PlatformMultisig` | 配置/更新未来 Project 使用的 Tier、经济策略和分配策略 |
| `creationFeeAdmin` | `PlatformMultisig` | 调整后续项目创建费 |

领导 Safe **只**作为 `PlatformMultisig.initialRevenueRecipient`，不得直接替代上述三个角色。

### 6.5 平台收入路径

1. 创建费：用户 `createProject()` 时，Platform 从 payer 精确转 `100 USDG` 到 Multisig 当前 `revenueRecipient`，即领导 Safe。
2. 交易手续费、盈利税和毕业 LP 稳定币收入：先在各 Project 记账给 `platformPayout = PlatformMultisig`。
3. Multisig 通过单项目或批量领取入口领取；合约只把“本次新增的项目 stableToken”转给当前 `revenueRecipient`。
4. 外部人员直接误转进 Multisig 的 USDG 或其他 ERC-20，不会被上述增量转发逻辑自动带走；可由 PlatformMultisig 2/3 提交任意 ERC-20 `transfer` 调用手动转出。
5. `revenueRecipient` 可以由 PlatformMultisig 2/3 自调用更新，不是硬编码地址。

当前领导 Safe 不应作为项目 issuer/创建费 payer：当创建费大于 0 且 payer 与 `revenueRecipient` 是同一地址时，自转账不会形成合约要求的付款方减少/收款方增加，`createProject()` 会因精确余额变化校验失败。本次 Safe 业务调用本来就不在上线范围内。

边界：SeedX 合约业务调用支持普通 EOA 和 EIP-7702；本次不承诺 Safe 作为 issuer/节点/交易用户的完整前后端业务兼容。领导 Safe 仅作为被动收款地址，不受该边界影响。

## 7. Robinhood 主网外部依赖冻结

### 7.1 Constructor 依赖

| 依赖 | 地址 | 只读核验 |
|---|---|---|
| USDG | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | `Global Dollar / USDG / 6 decimals / paused=false` |
| Uniswap v4 PoolManager | `0x8366a39CC670B4001A1121B8F6A443A643e40951` | code exists |
| Uniswap v4 PositionManager | `0x58daec3116aae6D93017bAAea7749052E8a04fA7` | code exists；`poolManager()` 匹配 |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | code exists；PositionManager getter 匹配 |

### 7.2 外部代码指纹

| 合约 | runtime bytes | codehash |
|---|---:|---|
| USDG proxy | 170 | `0x864cc9ad53b338b82da1f7cab85ab0b3d5c8861acb422b6fec63cf36234f36a6` |
| USDG implementation | — | `0x3a551ac5c744af57e68a1d1431ac403c0f516ffd7d224a75746aee11fc4f3baf` |
| PoolManager | 24,009 | `0xbd3881180b547f5fe817545743cfb4343e96b1bc6640dcd70c106b0066e95626` |
| PositionManager | 23,877 | `0xc873e135dc9aaec88489cfbad146b4cb49d6a32e0d80326377784b7ba17670b2` |
| Permit2 | 9,152 | `0x5208783f52488f7d3493e5e38311ab707c1d75457fe472a19b0b4d57d66a7fca` |

USDG EIP-1967 implementation：`0x68184C449E1a8f34fA18d289737129FD27B66f8F`。

需求文档中的 `USDC` 是稳定币通用代称；Robinhood 主网本次实际 immutable 绑定为上述官方 `USDG`，所有金额按其 6 decimals 编码。

### 7.3 应用读取/交易路由依赖

这些地址不是 SeedXPlatform constructor 参数，但前后端主网配置必须同步：

| 依赖 | 地址 | codehash |
|---|---|---|
| Uniswap v4 StateView | `0xF3334192D15450CdD385c8B70e03f9A6bD9E673b` | `0x7d9c591e0956fd89d98feb4ffcfe8bf1f7a62bd485edd979fa21d104b49878a6` |
| Uniswap v4 Quoter | `0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94` | `0xd707b1da8cb165e5ea35a3b4450d971eb562ec171e23492aa117036b78a868f6` |
| UniversalRouter | `0x8876789976dEcBfCbBbe364623C63652db8C0904` | `0x2ce6aaaf9f4151f5e1cbf774668772f17f532ae11b15e9284fd0a072a8b0fbde` |
| WETH | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` | `0x5706be52f64875fee65a2cec0d80e47a23d8793cbe85d214b48445e2d05f5353` |

Robinhood 官方 UniversalRouter 是 `v2.1.1`。V4 单跳参数必须按以下六字段 tuple 编码：

```text
tuple(tuple(address,address,uint24,int24,address),bool,uint128,uint128,uint256,bytes)
```

其中新增字段 `minHopPriceX36=0`；总交易滑点仍由 Quoter 和 `amountOutMinimum` 保护。Sepolia 旧五字段 helper 不能直接用于 Robinhood，已在真实 Robinhood fork 的 Token→USDG 和 USDG→Token 两个方向排除“Quote 成功但 Router 回滚”。

USDG 是可升级、可暂停的外部依赖；Uniswap v4 也是外部协议依赖。用户已接受这两类风险。SeedX 自身没有升级、暂停或紧急救援入口，因此一旦外部地址写错或未来发生不兼容变化，只能新部署 SeedX 合约体系。

## 8. Constructor 最终参数

### 8.1 PlatformMultisig

```text
PlatformMultisig(
  initialSigners = [
    0x922803Ddab6d85F5baad111510ae9258d88E3cb6,
    0x1e77e0186d619fFDc8F96494BC96BE012e7f6cB4,
    0xfffA23A8717c7967c8dD936E944BB7EAdB3B6b4C
  ],
  initialThreshold = 2,
  initialRevenueRecipient = 0x21B192463bE9Cdf29365bF89211Fd8b7DfAC51Ba
)
```

### 8.2 SeedXPlatform

14 个参数必须严格按源码顺序编码：

```text
SeedXPlatform(
  stableToken_          = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168,
  platformPayout_       = <NEW_PLATFORM_MULTISIG>,
  platformAdmin_        = <NEW_PLATFORM_MULTISIG>,
  creationFeeAdmin_     = <NEW_PLATFORM_MULTISIG>,
  projectImplementation_= <NEW_LINKED_SEEDX_PROJECT_IMPLEMENTATION>,
  creationFee_          = 100000000,
  curveRegistry_        = <NEW_CURVE_TABLE_REGISTRY>,
  positionManager_      = 0x58daec3116aae6D93017bAAea7749052E8a04fA7,
  poolManager_          = 0x8366a39CC670B4001A1121B8F6A443A643e40951,
  permit2_              = 0x000000000022D473030F116dDEE9F6B43aC78BA3,
  poolFee_              = 3000,
  tickSpacing_          = 60,
  graduationVenue_      = 1,
  uniswapHookSalt_      = <RECOMPUTED_SALT>
)
```

`creationFee_=100000000` 对应 USDG 6 decimals 下的 `100 USDG`。`graduationVenue_=1` 表示 Uniswap v4。

## 9. 正式单一综合 Tier

### 9.1 名称和 key（已最终确认）

正式名称：`robinhood-uniswap-v4-production`

```text
scaleTier = keccak256("robinhood-uniswap-v4-production")
          = 0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922
```

不沿用含 `sepolia` 的测试网名称。需求文档已增加 Robinhood 主网上线覆盖条款：本次只部署一个综合 Tier，并使用 Uniswap v4；旧 `standard/growth/large` 和 Pancake Infinity 文字只作历史背景，不是生产配置源。

### 9.2 曲线冻结值

曲线不是重新设计，而是把 Sepolia 已验证曲线按 Robinhood 官方 USDG 的同样 6 decimals 重新生成并核对相同 hashes。

| 参数 | 值 |
|---|---|
| model | `seedx-derived-endpoint-normalized-tanh-v2` |
| production table | `true` |
| point count | `513` |
| `fOpen` raw | `1000` |
| 开盘价 | `0.001 USDG / token` |
| `x1` | `30,000,000 token` |
| `P(x1)` | `0.001 USDG` |
| `x2` | `45,470,513.165870116091000250 token` |
| `P(x2)` | `0.001389 USDG` |
| `sRef` | `300,000,000 token` |
| `P(sRef)` | `0.005 USDG` |
| `floorAllocationBps` | `3482`（曲线派生值） |
| 默认 ratchet threshold | `200 bps`（2%） |
| `paramsHash` | `0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a` |
| `pointsHash` | `0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62` |

曲线写入顺序严格为 `createProductionCurve()` → `appendPoints()`（`8 × 64 + 1` 共 9 批）→ `finalize()` → `registerProductionCurve()`；每批保存 calldata、tx hash 和 receipt，读取全部点并核对 hash 后才 finalize，finalize 后永久不可修改。

### 9.3 节点参数

| 参数 | 最小 | 默认 | 最大 |
|---|---:|---:|---:|
| Node count | 100 | 150 | 200 |
| Node price | 150 USDG | 200 USDG | 300 USDG |

固定约束：

- `nodeRaiseTarget = 30,000 USDG`，raw `30000000000`；
- 项目创建时必须满足 `nodeCount × nodePrice = 30,000 USDG`；
- `1 ≤ maxNodesPerAddress ≤ nodeCount`；
- `minSingleBuy ≥ 1 USDG`；
- Alt-token 锁仓参数仍由每个项目创建参数决定，不是平台 Tier 的主网全局常量。

### 9.4 正式时间参数

| 参数 | 正式值 | seconds |
|---|---:|---:|
| 节点销售期 | 90 天 | `7,776,000` |
| Node vesting cliff | 30 天 | `2,592,000` |
| Node vesting total | 365 天 | `31,536,000` |
| 治理投票期 | 7 天 | `604,800` |
| 治理 timelock | 24 小时 | `86,400` |
| 毕业前最短交易期 | 180 天 | `15,552,000` |
| 毕业公告期 | 7 天 | `604,800` |
| 毕业成交量窗口 | 30 天 | `2,592,000` |

以上参数通过 `setScaleTier()` 配置，并在创建每个 Project 时快照。PlatformAdmin 后续修改 Tier 只影响新项目，不会直接改变已创建项目的毕业配置。

项目创建后，毕业公告期、成交量统计窗口和换手率阈值保持固化。毕业前最短交易期可以由项目节点治理通过 `paramId 13` 单向缩短：新值必须大于 0 且严格小于当前值，不能延长，也不受其他治理参数的单次 20% 调整幅度限制。换手率阈值没有对应的治理参数，`paramId 14` 不存在。

毕业要求从曲线交易开始时间起已经达到项目当前的最短交易期，并且最近配置窗口内的换手率严格低于项目创建时固化的 `graduationTurnoverThresholdBps`；等于阈值仍不能毕业。治理缩短最短交易期时，项目已经运行的时间继续累计，不会重新计时。满足条件后，仍只有永久固化的 issuer 可以发起毕业公告；公告期满后，任何地址都可以执行毕业。

### 9.5 经济与分配参数

| 项目 | 人类值 | 合约值 |
|---|---:|---:|
| 创建费 | 100 USDG | `100000000` |
| 买入费 | 3% | `30000 / 1e6` |
| 卖出费 | 5% | `50000 / 1e6` |
| 盈利税 | 20% | `200000 / 1e6` |
| floor | 60% | `6000 bps` |
| node | 20% | `2000 bps` |
| issuer | 10% | `1000 bps` |
| platform | 10% | `1000 bps` |
| Uniswap v4 pool fee | 0.3% | `3000` |
| Tick spacing | — | `60` |

`60/20/10/10` 是 Tier 默认初始分配，不是每个 Project 都被硬编码为该值。项目创建者仍可分别为 fee 和 tax 提交各自的 node/issuer 组合；每组须合计 `3000 bps`，传 `0/0` 才使用 Tier 默认 `2000/1000`。`floor/platform` 在项目创建时从 Tier policy 快照，之后 Project 节点治理可在合约边界内通过 `paramId 4..9` 调整；创建参数中的 node/issuer 组合仍各自必须合计 `3000 bps`。毕业 LP 默认 `50/25/25` 由项目毕业时实际 fee node/issuer/platform split 归一化派生，而不是无条件固定。

部署后必须由 PlatformMultisig 2/3 按顺序执行：

1. `setScaleTier(...)`；
2. `setTierEconomicPolicy(scaleTier, 30000, 50000, 200000)`；
3. `setTierDistributionPolicy(scaleTier, 6000, 2000, 1000, 1000)`。

最终 `scaleTierVersion` 应为 `3`。虽然未显式配置时存在默认 fallback，主网上线不得依赖 fallback；三次写入和事件必须完整留痕。

默认毕业 LP 稳定币手续费由 `2000/1000/1000` 归一化为 node/issuer/platform=`50%/25%/25%`；项目治理可在合约约束内调整。

## 10. 临时地址预测（仅用于部署前检查）

以下预测仅在同时满足这些条件时成立：deployer pending nonce 仍为 `3`、部署顺序完全不变、期间没有任何 deployer 交易、没有失败或额外广播。

| nonce | 预测部署 | 预测地址 |
|---:|---|---|
| 3 | CurveTableRegistry | `0x88653aF9cA5Eb099C56c3C2Aa9Bb3a5f509BB329` |
| 4 | SeedXProjectRules | `0xA6DA876fFDdaFe568F9368B024b6de4dFB3F76F1` |
| 5 | linked SeedXProject implementation | `0x68b72f27feD6B66c2EF251212553ACC145AAd83c` |
| 6 | PlatformMultisig | `0x9a0f377e38Bb28c57470E54029417c876AfE137d` |
| 7 | SeedXPlatform | `0x91D07C564F2576cf2cAb6AfC24C2992224150FeA` |
| Platform internal nonce 1 | UniswapV4GraduationAdapter | `0xaD14404b05844EF716477d52B8c1793c16C5a408` |

在上述临时预测下，当前可用 hook 预计算结果为：

```text
salt = 0x000000000000000000000000000000000000000000000000000000000000784c
hook = 0xDcebD292B5C2F86Dd4050bb764f1F9E429126200
required lower 14-bit flags = 0x2200
```

这些地址当前只读检查均无 code。**不得把本节当作部署参数来源**；广播前脚本必须根据当时 pending nonce 重新计算，并验证 predicted Platform → Adapter → Hook 地址与 salt/flags。

## 11. Gas 与余额门禁

主、备用 endpoint 的 live Gas/余额门禁均已通过，但只是当前快照：

| 项目 | Primary | Backup |
|---|---:|---:|
| 观测 block | `50,419,884` | `50,420,014` |
| Fee cap | `0.460136 gwei` | `0.444728 gwei` |
| Gate | PASS | PASS |

Primary 较高 fee cap 下，deployer 余额 `0.037989064166 ETH` 高于 `0.03 ETH` 门槛；三名 signer 均为 `0.001 ETH`，全部高于每名约 `0.000928589441864 ETH` 的任意 2/3 备用预算门槛。signer 余量较小，Gas 上升时结果可能翻转，故该快照不能替代广播时门禁。

广播前必须：

1. 对每笔交易在目标状态逐笔 `estimateGas`；
2. 使用动态 fee，不把当前快照 gasPrice 写死；
3. 计入 L1 data fee 和至少 25% 总余量；
4. 核对 deployer 扣除全部部署费后仍有恢复交易余量；
5. 核对三名 PlatformMultisig signer 全部有足够 ETH，且至少两人在线完成 submit/approve/config；
6. 输出“预计总成本、余额、剩余余量”并二次签字。

## 12. 冻结部署顺序

主网脚本和 checkpoint 已冻结为以下顺序；不得在广播窗口人工插入、重排或跳过交易：

1. 干净 checkout 固定 `main@1bb2497...`，安装冻结依赖，重新 compile/test/static check/source hash。
2. 主、备用 RPC 分别检查 chain ID、最新区块、外部依赖、USDG paused/implementation、deployer balance/nonce。
3. 对当时主网状态做 fork 全链路彩排；保存报告。
4. 主网部署进程先确认 `latest == pending nonce`，锁定 start nonce 并执行 `buildDeploymentPlan`，一次性冻结五个 deployer CREATE 地址、Platform 内部 Adapter CREATE 地址和 Hook CREATE2 salt/address。
5. 依次部署 `CurveTableRegistry`、`SeedXProjectRules` library、准确链接 library 的 `SeedXProject` implementation、`PlatformMultisig(signers, 2, leaderSafe)`、`SeedXPlatform`。
6. 立即核对 Platform 14 项 immutable/config，以及内部 `UniswapV4GraduationAdapter`、`SeedXUniswapV4Hook` 的地址、getter、flags 和 codehash。
7. 执行 `createProductionCurve()`，分 9 批执行 `appendPoints()`，逐点/hash 核对后执行 `finalize()` 和 `registerProductionCurve()`。
8. 执行 Multisig `multisig-read-smoke`，证明 signer/threshold/revenueRecipient 读取正确。
9. 由 PlatformMultisig 2/3 依次执行 `setScaleTier`、`setTierEconomicPolicy`、`setTierDistributionPolicy`；每项按 checkpoint/resume 流程由独立 signer 完成。
10. 主、备用 RPC 分别运行完整 post-deploy verifier，结果必须一致。
11. 在 Robinhood Blockscout 验证 Registry、Library、Project implementation、Multisig、Platform、Adapter、Hook、CurveTable。
12. 生成只读 deployment manifest、前后端 integration config、ABI 和 handoff ZIP；计算 SHA-256。
13. Gate B 签字后才允许前后端切换生产地址。

Platform 必须在曲线 append 批次之前部署；五个 deployer CREATE 地址和 Platform 内部 Adapter/Hook 的预测全部由同一个 plan 产生，不得用手工表格重新计算替代脚本。

## 13. 部署脚本的强制安全要求

主网部署脚本不得照搬 Sepolia 或 Robinhood testnet 脚本中的 mock 地址、测试角色和加速时间。新脚本至少必须具备：

- 明确要求 `chainId == 4663`；
- 从私钥派生并强制匹配固定 deployer；
- 不打印私钥、RPC URL/token 或签名原文；
- 生产参数全部集中显示并要求外部确认文件 hash 匹配；
- 每一步先读链状态，再判断“未开始 / pending / 已完成 / 不一致”；
- checkpoint 原子保存 tx hash、sender、nonce、calldata hash、receipt、block、gas、部署地址和 codehash；
- resume 时优先通过 receipt/code/getter 恢复，不重复签名；
- 地址预测和 hook salt 使用当时 pending nonce；
- library link reference 和 runtime bytecode hash 校验；
- 主 RPC 只广播一次，备用 RPC 只用于查询；
- 任一步 getter/codehash 不一致立即停止；
- 不自动创建真实项目；
- 输出不含 secret 的 deployment manifest。

当前隔离工作树已具备主网 deploy/checkpoint/resume、完整 verifier、Blockscout source verifier、deployment manifest、integration config、handoff builder、fork E2E 和 Gas 门禁；source/release/config/harness 四项承诺、`354 passing` 及 fork 演练均通过。它们尚未构成可广播的干净 `origin/main` 基线，真实 deployment manifest、双 verifier 报告、Blockscout 结果、production integration config 和最终 handoff ZIP 也只有部署后才能生成。

## 14. 完整 post-deploy verifier 验收矩阵

本节是 **Gate B 的部署后清单**。当前复选框保持未选中，不代表工具缺失，也不得改写为“主网已验证”。

### 14.1 网络和外部依赖

- [ ] chain ID = `4663`；主/备用最新区块差在可接受范围。
- [ ] USDG code/proxy implementation/codehash/decimals/name/symbol/paused 全部匹配冻结值。
- [ ] PoolManager、PositionManager、Permit2、StateView、Quoter、UniversalRouter、WETH 七个 Uniswap 依赖 codehash 全部匹配冻结值。
- [ ] PositionManager `poolManager()` 和 `permit2()` getter 匹配。
- [ ] UniversalRouter 版本/编码为 `v2.1.1` 六字段 tuple，`minHopPriceX36=0`；集成配置不得回退到 Sepolia 五字段 helper。

### 14.2 SeedX 部署和链接

- [ ] Registry/Rules/Project implementation/Multisig/Platform/Adapter/Hook/Curve 均有 code。
- [ ] Project implementation 的 Rules library 链接地址和 runtime hash 匹配构建产物。
- [ ] Platform `stableToken/platformPayout/platformAdmin/creationFeeAdmin/projectImplementation/curveRegistry` 全部精确匹配。
- [ ] Platform `creationFee=100000000`、`stableDecimals=6`、`stableUnit=1000000`、`nodeRaiseTarget=30000000000`。
- [ ] Platform `graduationVenue=1`；Adapter `poolFee=3000`、`tickSpacing=60`。
- [ ] `trustedGraduationAdapter` 与预测地址一致，codehash 固定。
- [ ] Adapter 的 PositionManager/PoolManager/Permit2/fee/spacing/Hook getters 全部匹配。
- [ ] Hook lower flags = `0x2200`，Hook 的 manager/adapter getters 匹配。

### 14.3 Multisig 与收入路由

- [ ] 三名 signer 列表精确匹配，无重复、无额外 signer。
- [ ] threshold = 2；`configVersion` 为预期值。
- [ ] `revenueRecipient` = 领导 Safe。
- [ ] 领导 Safe version/owners/threshold 再核对。
- [ ] 两名 signer 已完成一次 smoke 执行。
- [ ] Platform 的三个角色均为 PlatformMultisig，不是 deployer、单 signer 或领导 Safe。
- [ ] 引用已签字的 fork 彩排报告，证明创建费 payout 为领导 Safe；主网 verifier 本身不为此创建真实 Project。
- [ ] 引用已签字的 fork 彩排报告，证明 Project 平台收益只转发本次新增 stableToken，原有误转余额不被混入。
- [ ] 若主网上没有已授权的真实 Project，上述两项 live-project 检查明确标记为 `N/A（由 fork 证据覆盖）`，不得伪报为主网调用通过；如需 live canary，必须另行授权。

### 14.4 曲线和 Tier

- [ ] Curve `productionTable=true`、`pointCount=513`、owner/finalized 状态正确。
- [ ] 全 513 个点可读，单调性和锚点正确。
- [ ] `paramsHash` / `pointsHash` 精确匹配冻结值。
- [ ] Registry 注册记录匹配 curve address 和两个 hash。
- [ ] 正式 `scaleTier` key 精确匹配签字值，enabled=true。
- [ ] Scale Tier 的节点范围、价格范围和八个时间值全部匹配。
- [ ] Economic policy = `30000/50000/200000`。
- [ ] Distribution policy = `6000/2000/1000/1000`。
- [ ] `scaleTierVersion=3`。
- [ ] `setScaleTier` 中的 graduationAdapter 等于 Platform trusted adapter。

### 14.5 Blockscout 和交接产物

- [ ] 所有部署合约在 Blockscout 显示 verified source。
- [ ] compiler/viaIR/optimizer/EVM target、constructor args、library links 可复现。
- [ ] deployment manifest 含 chain ID、block、tx、address、runtime hash、参数和角色，不含 secrets。
- [ ] 前端 integration config 使用主网 USDG、SeedX、Uniswap v4 read/router 地址。
- [ ] 后端 indexer 使用正确起始 block、事件 ABI 和 6 decimals。
- [ ] ABI 全部由本次 artifacts 导出并 hash 校验。
- [ ] 前端/后端已明确处理 `payer == revenueRecipient && creationFee > 0` 的不可创建边界，且不把领导 Safe 作为项目创建者。
- [ ] handoff ZIP 和 SHA-256 已生成，解压后 verifier 可只读运行。

## 15. 全功能验证分层（A/B/C）

### A. 必须由 Robinhood 主网 fork 动态复测的合约链路

已在 Robinhood 主网 fork block `50,411,345` 上使用真实 USDG 和官方 Uniswap v4 code/state 通过 12 项动态覆盖：

1. `creation`：部署正式合约/曲线、普通 EOA 创建项目、`100 USDG` 创建费直接到领导收款地址；
2. `nodeSale`：150 节点分两笔满售并进入 Trading；
3. `tradingAndTax`：买入、卖出、成本基准、3%/5% fee、20% 盈利税和 60/20/10/10 初始分配；
4. `pledge`：`pledgeBuy`、部分解除质押、毕业时剩余质押销毁；
5. `lockNode`：主动锁节点、30 天 cliff、365 天完全领取；
6. `platformRevenue`：本次新增 USDG 自动转发，Multisig 预存 `7 USDG` 不被混入；
7. `accidentalTokenRecovery`：预存 `7 USDG` 由 2/3 手工转出；
8. `governance`：7 天投票、24 小时 timelock、执行；
9. `vesting`：cliff、线性释放、完全领取；
10. `graduation`：180 天最短交易、30 天成交窗口、7 天公告、正式 Uniswap v4 position 和不可逆毕业；
11. `uniswapV4Swaps`：UniversalRouter `v2.1.1` 六字段编码下 Token→USDG、USDG→Token 双向交易，静态预检通过且交易后 ERC-20/Permit2 allowance 归零；
12. `lpFeeDistribution`：LP fee collect、项目 Token fee burn、USDG 50/25/25 派生分配和平台份额转发。

证据文件为 `deployments/robinhood-mainnet-fork-e2e-report.json.log` 和 `deployments/robinhood-mainnet-fork-e2e-deployment.json.log`：部署/配置 `25` 笔、生命周期 `46` 笔，共 `71` 笔；总 Gas used `81,868,111`。fork report SHA-256 为 `f7704cabe2bf453b245fc576c1f69e3194250d484081488705f294352533c5f5`，companion manifest SHA-256 为 `0457a8abe03de603cb3c99d5067745aab5a9dd63025361f22c81bcb296398da1`。最终 `projectState() = Graduated (4)`；`reserveCash`、`floorPool`、`totalPledgeDebt`、`supplyPledged`、Multisig USDG 和平台待领取均为 `0`；`totalSupply == classifiedSupply`。

fork 只声明实际执行的以上场景，不把本地 impersonation 冒充 EIP-7702 钱包证明，也不把协议永久锁定 position 冒充第三方钱包真实 LP add/remove。fork 通过不等于主网交易已通过；主网上不自动创建 canary Project，除非用户另行授权真实费用和永久 symbol 占用。

### B. 可由当前 Solidity unit/integration tests 与既有 Sepolia live 证据分层满足

完整 Hardhat suite 当前为 `354 passing`，下列负向/边界不要求在 Robinhood fork 重复伪造：

| 场景 | 当前证据 |
|---|---|
| 节点停售、失败标记、稳定币/Alt Token 退款与故障隔离 | `test/project/SeedXProject.nodeSale.test.js:216-317` |
| 合约调用者连续认购、失败回滚、重入防超售 | `test/project/SeedXProject.nodeSale.test.js:95-200` |
| 治理越权、非法参数和单次 20% 幅度 | `test/project/SeedXProject.governance.test.js:142-174` |
| 治理 lifecycle、timelock、一次执行及执行时重校验 | `test/project/SeedXProject.governance.boundaries.test.js:227-260` |
| cliff 前零领取、线性释放 | `test/project/SeedXProject.nodeRelease.test.js:132-150` |
| 收益重复/零领取、无活跃节点停止分配 | `test/project/SeedXProject.accounting.test.js:270-293`、`:412-449` |
| 批量部分失败、恶意返回、非精确转账、空/超长/actionless batch | `test/platform/PlatformMultisig.test.js:143-310` |
| 真实 Project 批量部分失败、增量转发、转发失败回滚并可重试 | `test/platform/PlatformRevenue.integration.test.js:120-175`、`:217-289` |
| Multisig 缺失/重复/已执行、目标失败原子回滚、授权目标重入 | `test/platform/PlatformMultisig.adversarial.test.js:106-167`、`:409-443` |
| 第三方非协议 position 的 Hook 放行语义 | `test/project/UniswapV4GraduationAdapter.test.js:120-126`；只证明非锁定 salt 不受协议锁限制 |
| ContractCaller 覆盖创建、认购、买卖、质押和 lockNode | `test/platform/SeedXPlatform.test.js:763-776`、`SeedXProject.nodeSale.test.js:95-200`、`SeedXProject.trade.test.js:287-310`、`SeedXProject.pledge.test.js:109-129`、`SeedXProject.nodeRelease.test.js:421-435` |

EIP-7702 caller-neutral 的链上行为证据来自 [`SeedX_Caller_Neutral_Contract_Release_20260830.md`](./SeedX_Caller_Neutral_Contract_Release_20260830.md#live-caller-compatibility-evidence)：普通 EOA、EIP-7702 delegated account、ContractCaller 三类 actor，各自完成 `createProject/subscribeNode/buy/sell/pledgeBuy/lockNode`，合计 18 笔已复核 receipt。该 Sepolia 发布的 source bundle 为 `0xba689b51...754b7`，与当前 Robinhood source bundle 不同；因此它只作为 caller 类型的分层 live 行为证据，必须与当前源码的 caller-restriction scan 和上述 unit tests 一起使用，不能冒充当前 Robinhood 部署证明。

第三方用户在 Robinhood 官方 Uniswap 前端实际 add/remove LP 尚未执行、也未声明通过。当前只证明协议 position 永久锁定、非协议 salt 的 Hook 放行语义和官方池双向 swap；第三方 LP 钱包操作属于 DEX/前端集成验收，不是 Gate A 的合约发布阻断项。

### C. 合约层 N/A，必须由应用/外部协议独立验收

- 积分、推荐人、Referral 流水、三级团队、Team/Contributions；
- Bridge 路由、跨链到账和失败提示；
- 前端/后端钱包连接、EIP-7702 识别、Safe/ERC-1271 登录和 UI 入口；
- Dashboard 展示、价格刷新、接口字段和索引一致性。

SeedX Solidity 合约没有这些状态或入口。本节的 `N/A` 只表示“不属于合约测试”，绝不表示对应产品功能已通过。

## 16. 可调整与不可调整边界

### 16.1 PlatformMultisig 2/3 可调整

- signer 增删/替换；
- threshold（仍须满足合约最少 signer 和至少 2/3 约束）；
- `revenueRecipient`；
- 通过任意 call 管理 Multisig 自身意外收到的 native/ERC-20；
- 作为 PlatformAdmin 调整未来项目的 Tier/economic/distribution；
- 作为 CreationFeeAdmin 调整未来创建费。

修改 signer、threshold 或 revenueRecipient 会增加 `configVersion`，使旧配置版本下尚未执行的多签提案失效。Multisig 没有额外 timelock、cancel 或 expiry；达到 2 个签名即可立即执行。

### 16.2 只影响未来新项目

- `setScaleTier()` 的曲线、节点范围、时间；
- `setTierEconomicPolicy()` 的 3%/5%/20%；
- `setTierDistributionPolicy()` 的 60/20/10/10；
- 创建费。

已创建 Project 会快照自己的参数，后续平台更新不追溯。

### 16.3 部署后不可修改

- SeedXPlatform 的三个角色地址；
- USDG、Project implementation、Curve Registry；
- Uniswap PositionManager、PoolManager、Permit2、fee、tick spacing、venue、hook/adapter；
- 单个 Project 的 issuer、stable、curve、adapter、token identity、节点数量/价格/上限、全部时间、`buyFeeRate/sellFeeRate/profitTaxRate` 和 hashes；
- finalized 曲线内容；
- 已注册/占用的项目 symbol；
- 协议毕业 LP 的永久锁定属性。

Project 治理只可在既定范围修改 `paramId 4..12`，不能修改 issuer、曲线、买卖费率、盈利税率或毕业基础时间。

## 17. 不可逆风险确认

- [ ] 三个 Platform 角色若配错，只能重新部署整套 Platform。
- [ ] 外部 USDG/Uniswap 地址若配错，只能重新部署。
- [ ] issuer 创建后永久固定；issuer 私钥/账户不可用会阻断 `triggerGraduation()`。
- [ ] 进入 `Graduating` 后不可取消；公告期结束可由任何地址执行毕业。
- [ ] Adapter/Uniswap 临时故障只能等待后重试，不能恢复 Trading。
- [ ] Curve finalize 后永久不可改。
- [ ] Symbol 一经成功创建永久占用；开放创建可能被抢注。
- [ ] Multisig 达到 2 个签名立即执行，无延迟保护；签名前必须核对 target/value/calldata。
- [ ] 丢失两个 signer 会永久失去平台管理能力；不得设置 3/3。
- [ ] revenueRecipient 配错后，已成功转出的收入不能由 SeedX 追回。
- [ ] 当创建费大于 0 时，当前 `revenueRecipient` 不能同时作为项目创建 payer；同地址自转账会触发 `StableTransferMismatch`。
- [ ] 领导 Safe 和 SeedX PlatformMultisig 是两个独立 quorum，二者都必须有恢复流程和离线备份。
- [ ] USDG 可暂停/升级、Uniswap 属于外部依赖；SeedX 无暂停/升级兜底，用户已接受。
- [ ] 无任何团队可承诺“100% 无风险”；最终 GO 只能表示约定范围的代码、参数、权限和操作证据全部通过。

## 18. 跨链桥边界

SeedX `contracts/` 中没有跨链桥合约，Robinhood Relay/其他 bridge 不在本次核心合约部署 constructor、权限或资金分配中。桥只负责把用户资产带到 Robinhood Chain，是前端/后端/第三方协议集成边界。

因此：

- 本次不部署 SeedX Bridge 合约；
- Bridge 路由失败不会改变 SeedX 主网合约参数；
- 但正式前端上线仍须独立验证真实主网 bridge 路由、目标 token、金额、Gas、失败提示和到账索引；
- 不得把“测试网 bridge 可用”当成主网 bridge 已验收。

## 19. 广播时停机规则

出现以下任意情况立即停止，不继续下一笔：

- Chain ID、USDG proxy/implementation/paused、Uniswap codehash 或 getter 不匹配；
- deployer 地址、balance、pending nonce 与签字快照不符；
- 预测 Platform/Adapter/Hook 地址或 hook flags 不匹配；
- 主、备用 RPC 对 nonce、receipt、code 给出持续冲突结果；
- 任何交易状态不确定；
- constructor getter、runtime hash、library link 与 manifest 预期不符；
- Curve 任一点或 hash 不匹配；
- Multisig signer、threshold、revenueRecipient 不匹配；
- 任一 signer 报告签名设备、地址或 calldata 不确定；
- 实际 gas 预算超过签字上限；
- 工作区、commit、编译器或 lockfile 发生变化。

停止后先保存现状和所有 receipt；不得清空 checkpoint、重置 nonce、盲目 replacement 或重新部署“试试看”。

## 20. 最终签字页

### 20.1 参数确认

- [ ] 我确认只部署一个综合 Tier。
- [ ] 我确认 Tier 名称/key 使用本文第 9.1 节值。
- [ ] 我确认 100 USDG、3000/60、3%/5%/20%，并确认 60/20/10/10 是 Tier 默认初始分配。
- [ ] 我确认节点 100/150/200 与 150/200/300 USDG，募集目标 30,000 USDG。
- [ ] 我确认节点销售 90 天、Vesting 30/365 天、治理 7 天/24 小时、毕业 180/7/30 天。
- [ ] 我确认三个 Platform 角色全部为 SeedX PlatformMultisig。
- [ ] 我确认领导 Safe 只作为可修改的 `revenueRecipient`。
- [ ] 我接受 USDG 可升级/暂停、Uniswap 外部依赖、SeedX 无暂停/升级入口。
- [ ] 我确认不在部署流程中自动创建真实主网项目。

### 20.2 P0 关闭记录

| P0 | 证据路径/tx hash/report hash | 审核人 | 日期 | 结果 |
|---|---|---|---|---|
| 01-02 参数与需求覆盖 | 用户于 2026-08-31 确认 | 用户 | 2026-08-31 | PASS |
| 03 RPC 交接口径 | 用户确认无需额外 token，完整 URL 写入交接文档 | 用户 | 2026-08-31 | PASS |
| 04 领导 Safe 地址 | 用户确认地址正确并免除控制证明 | 用户 | 2026-08-31 | PASS |
| 05 signer/threshold | 用户确认三地址及 2/3；主备 Gas 报告证明三人当前均达标；至少两人须在线 | 用户/Codex | 2026-08-31 | PASS；动态复核 |
| 06 deploy/resume 审查 | `scripts/deploy-robinhood-mainnet.js` 及 `test/scripts/RobinhoodMainnetDeploy.test.js`；checkpoint/resume/nonce/receipt 和隔离测试通过 | Codex | 2026-08-31 | Gate A PASS；待合并 main |
| 07 verifier 双 RPC | verifier 工具及 fork 最终状态验证通过 | Codex | 2026-08-31 | Gate A PASS；Gate B 正式双报告 PENDING |
| 08 Blockscout 验证 | 8 合约 source plan、constructor/library/CREATE/CREATE2 测试通过 | Codex | 2026-08-31 | Gate A PASS；Gate B 实际提交 PENDING |
| 09 分层全链路 | fork report `f7704c...3c5f5`；manifest `0457a8...8da1`；`354 passing`；Sepolia 18 笔 caller evidence | Codex | 2026-08-31 | A/B PASS；C=合约 N/A |
| 10 gas/balance | primary report SHA-256 `8a36a124c8dc1015b8155796087efdca8125db58b8b7b9a73e1d24cc19c39329`；backup `ee774c78a91a2d806efb09f2be133d09c522c2953380a8afe2db4185b17b6a40` | Codex | 2026-08-31 | 当前 PASS；逐笔重估 |
| 11 audit gate 决议 | 生产 audit=0；开发 audit 独立报告 42/16 high/0 critical | Codex | 2026-08-31 | PASS |
| 12 nonce/address/salt 冻结 | primary/backup dry-run nonce `3/3`；剔除 timestamp/startBlock 后完整 JSON SHA-256 均为 `5c141554...db6a3` | Codex | 2026-08-31 | 当前 PASS；动态重锁 |
| 13 前后端 Multisig ABI 同步 | 三份 51 项 ABI 与 artifact 全量一致；selector 门禁通过 | Codex | 2026-08-31 | PASS |

### 20.3 Gate A：初始部署广播签字

| 角色 | 姓名/地址 | 签字 | 时间 | 结论 |
|---|---|---|---|---|
| 合约工程师 |  |  |  | GO / NO-GO |
| 平台负责人 |  |  |  | GO / NO-GO |
| 部署者 | `0x896f...D543` |  |  | GO / NO-GO |
| PlatformMultisig signer 1 | `0x9228...cb6` |  |  | GO / NO-GO |
| PlatformMultisig signer 2 | `0x1e77...6cB4` |  |  | GO / NO-GO |
| PlatformMultisig signer 3 | `0xfffA...6b4C` |  |  | GO / NO-GO |

Gate A 广播条件：P0-01～06、P0-07/08 的 Gate A 部分、P0-09～13 均有可复核证据；发布工具已合并到干净 `main`；三名 signer 的余额全部达标；合约工程师、平台负责人、部署者以及至少两名 PlatformMultisig signer 明确 GO。实际广播仍须按逐笔交易确认流程执行。

### 20.4 Gate B：前后端生产激活签字

| 角色 | 姓名/地址 | 签字 | 时间 | 结论 |
|---|---|---|---|---|
| 合约工程师 |  |  |  | GO / NO-GO |
| 平台负责人 |  |  |  | GO / NO-GO |
| 前端负责人 |  |  |  | GO / NO-GO |
| 后端负责人 |  |  |  | GO / NO-GO |

Gate B 激活条件：正式主网部署已完成；primary/backup post-deploy verifier 结论一致；Blockscout 8 个部署合约源码验证通过；production deployment manifest、integration config、ABI 和最终 handoff ZIP/SHA-256 已生成并独立校验。当前上述主网部署后事实均为 **PENDING**，不得填写为 PASS。

## 21. 参考来源

- Robinhood Chain 连接参数：<https://docs.robinhood.com/chain/connecting/>
- Robinhood Chain 合约部署与 Blockscout：<https://docs.robinhood.com/chain/deploy-smart-contracts/>
- Robinhood Chain 官方合约/USDG：<https://docs.robinhood.com/chain/contracts/>
- Uniswap 官方 chain 4663 deployments：<https://github.com/Uniswap/contracts/blob/main/deployments/4663.md>
- Uniswap SDK 地址源：<https://github.com/Uniswap/sdks/blob/main/sdks/sdk-core/src/addresses.ts>
- 本仓库 Platform constructor：[`contracts/platform/SeedXPlatform.sol`](../contracts/platform/SeedXPlatform.sol)
- 本仓库 PlatformMultisig：[`contracts/platform/PlatformMultisig.sol`](../contracts/platform/PlatformMultisig.sol)
- 本仓库 Robinhood 依赖预检：[`scripts/check-robinhood-mainnet.js`](../scripts/check-robinhood-mainnet.js)
- 本仓库需求：[`requirement/requirements1.md`](../requirement/requirements1.md)、[`requirement/requirements2.md`](../requirement/requirements2.md)
