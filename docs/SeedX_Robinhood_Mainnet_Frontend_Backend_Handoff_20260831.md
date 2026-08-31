# SeedX Robinhood Chain 主网前后端交接文档

> 版本：`v0.1-predeploy`
> 日期：`2026-08-31`
> 合约代码基线：`main@1bb2497f1b05e150a632b80aa40c5ab20a16bc20`
> 状态：主网部署前配置已冻结；SeedX 部署地址、start block 和交易哈希须在正式部署后由 manifest 自动填充

## 1. 网络配置

| 字段 | 值 |
|---|---|
| Chain name | Robinhood Chain Mainnet |
| Chain ID | `4663` |
| Chain ID hex | `0x1237` |
| Native currency | ETH，18 decimals |
| Explorer | `https://robinhoodchain.blockscout.com` |

用户确认以下两个 RPC 可直接写入前后端交接配置，不需要额外 token/header：

```text
PRIMARY_RPC=https://bold-few-brook.robinhood-mainnet.quiknode.pro/5d9cddf65fe3876c5efd492aad1a7f6dc427e9b0/
BACKUP_RPC=https://soft-fabled-reel.robinhood-mainnet.quiknode.pro/944ba2db0071114bb5a52217e8697660f6a7d9ed/
```

“不需要额外 token”仅表示 endpoint path 已包含访问凭据，不代表它们可以公开。本文件只进入受控的前后端交接包，不得提交到公开 Git 仓库、Issue、浏览器日志或监控事件。

RPC 使用规则：

1. 前端钱包 chain 配置按 `[PRIMARY_RPC, BACKUP_RPC]` 顺序提供。
2. 前端普通只读请求允许自动切换；用户签名交易由钱包当前 provider 广播，不得由应用重复广播。
3. 后端读取优先主 RPC，超时后可切备用 RPC。
4. 后端部署/运营写交易只能向主 RPC 广播一次。
5. 写请求超时或返回不确定结果时，先用两个 RPC 查询同一 tx hash、sender pending nonce 和 receipt；不得直接重签或换 nonce 重发。
6. 日志、错误上报和监控必须对 RPC URL 做脱敏，不能把完整 endpoint 打印到公开日志。

## 2. 官方稳定币

| 字段 | 值 |
|---|---|
| Contract | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` |
| Name | Global Dollar |
| Symbol | USDG |
| Decimals | `6` |
| Amount unit | `1 USDG = 1,000,000` base units |

前后端不得沿用测试网 `USDGTest`、Sepolia mock stable 或 BSC 的 USDT/USDC 地址。需求文档中的 `USDC` 是稳定币通用代称，Robinhood 主网实际使用 USDG。

USDG 是可升级、可暂停的外部依赖。前端交易前应读取 `paused()`；后端监控 proxy implementation 和 paused 状态变化。

## 3. Uniswap v4 主网依赖

### 3.1 合约部署依赖

| 合约 | 地址 |
|---|---|
| PoolManager | `0x8366a39CC670B4001A1121B8F6A443A643e40951` |
| PositionManager | `0x58daec3116aae6D93017bAAea7749052E8a04fA7` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |
| Pool fee | `3000` |
| Tick spacing | `60` |
| Graduation venue | `1`（Uniswap v4） |

### 3.2 前端读价和交易依赖

| 合约 | 地址 |
|---|---|
| StateView | `0xF3334192D15450CdD385c8B70e03f9A6bD9E673b` |
| Quoter | `0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94` |
| UniversalRouter | `0x8876789976dEcBfCbBbe364623C63652db8C0904` |
| WETH | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` |

Robinhood 当前官方 UniversalRouter 是 `v2.1.1`。其 V4 单跳 `ExactInputSingleParams`
必须按以下 6 字段顺序编码：

```text
(PoolKey poolKey,
 bool zeroForOne,
 uint128 amountIn,
 uint128 amountOutMinimum,
 uint256 minHopPriceX36,
 bytes hookData)
```

本发布使用的精确 ABI tuple 为：

```text
tuple(tuple(address,address,uint24,int24,address),bool,uint128,uint128,uint256,bytes)
```

`minHopPriceX36` 固定传 `0`，表示不启用 Router 的额外逐跳价格下限；总交易仍必须使用
Quoter 报价和 `amountOutMinimum` 控制滑点。禁止复用 Sepolia 旧 5 字段编码；该旧编码可能报价成功，
但在 Robinhood UniversalRouter 回调解码时回滚。前后端生成的 integration config 也会输出
`universalRouterVersion`、`exactInputSingleEncoding` 和 `minHopPriceX36`，接入方必须逐项校验。

毕业前买卖、报价和质押全部调用 SeedX Project；只有 Project 进入 `Graduated` 后，二级交易才切换到 Uniswap v4。前端必须读取 Project `projectState()`，不能仅根据后端状态或页面缓存选择路由。

## 4. SeedX 主网地址

本节必须由正式 `deployments/robinhood-mainnet.json` 自动填充，任何人不得手写猜测地址。

| 合约 | 地址 | 部署 block |
|---|---|---:|
| CurveTableRegistry | `<TBD_AFTER_DEPLOYMENT>` | `<TBD>` |
| SeedXProjectRules | `<TBD_AFTER_DEPLOYMENT>` | `<TBD>` |
| SeedXProject implementation | `<TBD_AFTER_DEPLOYMENT>` | `<TBD>` |
| PlatformMultisig | `<TBD_AFTER_DEPLOYMENT>` | `<TBD>` |
| SeedXPlatform | `<TBD_AFTER_DEPLOYMENT>` | `<TBD>` |
| UniswapV4GraduationAdapter | `<TBD_AFTER_DEPLOYMENT>` | `<TBD>` |
| SeedXUniswapV4Hook | `<TBD_AFTER_DEPLOYMENT>` | `<TBD>` |
| Production ChunkedCurveTable | `<TBD_AFTER_DEPLOYMENT>` | `<TBD>` |

Indexer start block：`<TBD_AFTER_DEPLOYMENT>`。

在 SeedXPlatform 地址未填充且完整 verifier 未通过前，前后端不得打开 Robinhood 主网写入口。

## 5. 正式 Tier

Tier 名称：

```text
robinhood-uniswap-v4-production
```

链上 key：

```text
0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922
```

key 的计算方式：

```text
keccak256(UTF8("robinhood-uniswap-v4-production"))
```

`scaleTier` 是 Solidity mapping 的 `bytes32` 键，也是 `createProject()` 必须提交的参数。前后端不得在运行时自行改名后重新 hash；必须使用 manifest 中冻结的 key。

创建项目前还必须读取 `scaleTierVersion(scaleTier)` 并作为 `expectedTierVersion` 提交，避免用户确认参数后平台配置发生并发变化。前端还必须根据用户确认页填写 `maxCreationFee`，并使用 Unix seconds 填写未过期的 `deadline`；四项值必须作为同一次钱包确认的一部分展示。

## 6. Tier 生产参数

### 6.1 节点与募集

| 参数 | 值 |
|---|---:|
| Min/default/max node count | `100 / 150 / 200` |
| Min/default/max node price | `150 / 200 / 300 USDG` |
| Node raise target | `30,000 USDG` |
| 创建约束 | `nodeCount × nodePrice = 30,000 USDG` |
| `maxNodesPerAddress` | `1..nodeCount` |
| `minSingleBuy` | 至少 `1 USDG` |

### 6.2 时间

| 参数 | 值 | seconds |
|---|---:|---:|
| Node sale | 90 天 | `7,776,000` |
| Vesting cliff | 30 天 | `2,592,000` |
| Vesting total | 365 天 | `31,536,000` |
| Governance voting | 7 天 | `604,800` |
| Governance timelock | 24 小时 | `86,400` |
| Graduation minimum trading | 180 天 | `15,552,000` |
| Graduation notice | 7 天 | `604,800` |
| Graduation volume window | 30 天 | `2,592,000` |

### 6.3 费率和默认分配

| 参数 | 值 | 合约整数 |
|---|---:|---:|
| Creation fee | 100 USDG | `100000000` |
| Buy fee | 3% | `30000`，denominator `1e6` |
| Sell fee | 5% | `50000`，denominator `1e6` |
| Profit tax | 20% | `200000`，denominator `1e6` |
| Floor default | 60% | `6000 bps` |
| Node default | 20% | `2000 bps` |
| Issuer default | 10% | `1000 bps` |
| Platform default | 10% | `1000 bps` |

`60/20/10/10` 是项目创建时使用的 Tier 默认值，不是项目终身不可变常量。创建者可以分别为 fee 和 tax 设置 node/issuer，两组各自必须合计 `3000 bps`；传 `0/0` 才使用默认 `2000/1000`。floor/platform 初值来自 Tier 快照，项目进入允许的治理生命周期后，fee/tax 的 floor、node、issuer、platform 份额仍可在合约硬边界内按 `paramId 4..9` 调整。

前端创建确认页必须展示从链上读取的实际 Tier config、economic policy、distribution policy 和 version，不能把本文常量当成链上读取的替代品。

## 7. 曲线冻结值

| 字段 | 值 |
|---|---|
| Model | `seedx-derived-endpoint-normalized-tanh-v2` |
| Point count | `513` |
| Opening price | `0.001 USDG / token` |
| `paramsHash` | `0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a` |
| `pointsHash` | `0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62` |
| `floorAllocationBps` | `3482` |
| Default ratchet | `200 bps` |

前后端只展示曲线承诺和链上报价，不在客户端重新实现一套不同的定价算法。毕业前应读取 Project 的状态、供给和资金 getter，并调用其冻结 `curveTable()` 的 `buyCost`、`sellReturn`、`tokensForCash` 做报价；写交易 target 仍是 Project，并必须提交用户滑点保护。毕业后才改用官方 Uniswap v4 Quoter/UniversalRouter。

## 8. 平台角色与收入

### 8.1 固定角色

SeedXPlatform 的三个角色在部署后都必须等于新部署的 PlatformMultisig：

```text
platformPayout   = PlatformMultisig
platformAdmin    = PlatformMultisig
creationFeeAdmin = PlatformMultisig
```

PlatformMultisig 初始 signer：

```text
0x922803Ddab6d85F5baad111510ae9258d88E3cb6
0x1e77e0186d619fFDc8F96494BC96BE012e7f6cB4
0xfffA23A8717c7967c8dD936E944BB7EAdB3B6b4C
threshold = 2/3
```

当前最终收款地址：

```text
revenueRecipient = 0x21B192463bE9Cdf29365bF89211Fd8b7DfAC51Ba
```

该地址是收款 Safe，不是 SeedX PlatformMultisig。

### 8.2 收入索引

1. 创建费由 Platform 直接转给 Multisig 当前 `revenueRecipient`，后端索引 `PlatformIncomeRecorded`。
2. 交易手续费、盈利税、毕业 LP 平台份额先在 Project 记账给 PlatformMultisig。
3. Multisig 领取后，仅把本次新增 stableToken 自动转给当前 `revenueRecipient`；后端索引 Project claim/settlement 事件及 `PlatformRevenueForwarded`。
4. 直接误转到 Multisig 的 ERC-20 不会触发自动来源识别；不能伪造平台收入记录。
5. 批量领取允许部分成功；后端必须逐条读取 `PlatformRevenueClaimProcessed`，不能只看外层交易 status。

已知边界：当 `creationFee > 0` 且项目创建 payer 正好等于当前 `revenueRecipient` 时，稳定币自转账不会产生精确余额差，合约会回滚。领导收款 Safe 不作为项目创建者；前端应提前提示，后端不得把失败误报为 RPC 问题。

## 9. 钱包与调用者兼容

合约层不再使用 `tx.origin` 或 caller `code.length` 限制业务入口，支持普通 EOA 和 EIP-7702 委托账户。

本次上线不承诺 Safe 作为 issuer、节点、交易用户的完整应用层支持。前后端签名登录/公告等链下流程仍按 EOA/EIP-7702 ECDSA 范围实现；不要把合约 caller-neutral 误写成 ERC-1271/Safe 全功能已支持。

## 10. ABI 交接

正式交接必须从 commit `1bb2497...` 的当前 artifacts 导出，不得使用旧部署 ABI：

| 使用方 | 文件 |
|---|---|
| Root handoff | `abi/*.json` |
| Frontend | `frontend/packages/web3/src/abi/*.json` |
| Backend | `backend/chainabi/abi/*.json` |

PlatformMultisig ABI 必须包含：

- constructor `(address[] initialSigners,uint256 initialThreshold,address initialRevenueRecipient)`；
- `revenueRecipient()`；
- `updateRevenueRecipient(address)`；
- `executePlatformRevenueClaim(address project,bytes4 selector)`；
- `batchClaimPlatformRevenue((address project,bool claimFees,bool claimTaxes)[] claims)`；
- `PlatformRevenueForwarded`、`PlatformRevenueClaimProcessed`、`PlatformRevenueBatchCompleted`。

上述三个写入口均为 `onlySelf`：signer 不能直接调用。前后端必须先编码目标为 PlatformMultisig 自身的 calldata，经 `submit(target=PlatformMultisig,value=0,data)` 提交，再由第二名 signer `approve(transactionId)` 达到 2/3 并执行。

所有 ABI 在交付前逐文件与 artifacts 比较并记录 SHA-256。

## 11. 前端主网切换清单

- [ ] chain ID、RPC、explorer、native ETH 配置完成。
- [ ] USDG 地址/6 decimals 完成，移除 mock/test stable fallback。
- [ ] SeedX 地址仅从正式 integration config 加载，无硬编码临时预测地址。
- [ ] Tier name/key/version 和三组 policy 全部链上读取。
- [ ] 创建、认购、交易、质押、解锁、claim、治理、毕业入口使用最新 ABI。
- [ ] EOA/EIP-7702 不再被错误的 “EOA only” 前端预检拦截。
- [ ] payer 等于 revenueRecipient 的创建边界有明确提示。
- [ ] 毕业后按 Project `projectState()` 切换 Uniswap v4 地址、Quoter/Router 和 Permit2。
- [ ] UniversalRouter 固定识别为 `v2.1.1`，V4 单跳使用 6 字段编码并传 `minHopPriceX36=0`。
- [ ] 每笔写操作展示 target、关键参数、USDG 金额、Gas，并由钱包确认。
- [ ] pending/confirmed/failed 基于 receipt；RPC 超时不等于交易失败。
- [ ] Bridge 作为独立应用层功能，不与 SeedX 合约地址混配。

## 12. 后端主网切换清单

- [ ] 主/备 RPC failover 和不确定交易恢复策略完成。
- [ ] Indexer start block 从正式 manifest 加载。
- [ ] Platform/Multisig/Project/Adapter/Hook 最新事件 ABI 完成。
- [ ] 所有地址采用 EVM checksum 或不区分大小写比较。
- [ ] USDG 金额统一按 6 decimals，不使用浮点数。
- [ ] Project 创建、Tier version、收入、claim、治理、毕业和 LP 分配事件索引完成。
- [ ] 批量平台领取逐项 success/failure 入库。
- [ ] 积分/推荐仍是应用层数据，不混入 Solidity 部署验证。
- [ ] 合约 issuer 的链下公告签名不宣称 Safe/ERC-1271 已支持。
- [ ] 两个 RPC 返回冲突时告警并暂停写，不自动补发。

## 13. Bridge 边界

SeedX 合约仓库没有跨链桥合约。Bridge 只负责把用户资产带到 Robinhood Chain，不属于 SeedX constructor、权限或收益路径。

前后端及外部桥服务必须支持以下三条双向路径，两个方向均为正式范围：

| 路径 | 端点 A | 端点 B | 上线前必须锁定的字段 |
|---|---|---|---|
| 1 | Ethereum Mainnet（chain ID `1`）native ETH，18 decimals，无 ERC-20 地址 | Robinhood Chain Mainnet（chain ID `4663`）native ETH，18 decimals，无 ERC-20 地址 | 外部桥对 native token 的标识/sentinel |
| 2 | BSC Mainnet（chain ID `56`）USDT | Robinhood Chain Mainnet（chain ID `4663`）USDG，6 decimals，`0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | BSC USDT 主网合约地址和 decimals |
| 3 | Ethereum Mainnet（chain ID `1`）USDT | Robinhood Chain Mainnet（chain ID `4663`）USDG，6 decimals，`0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | Ethereum USDT 主网合约地址和 decimals |

本表只冻结产品路由，不指定或承诺某个桥协议。外部桥供应商确定后，必须在前后端正式 integration config 中锁定协议/接口版本、chain ID 映射、token 地址、decimals 和 native token 标识；不得把测试网 token、mock token 或其他稳定币作为 fallback。

前端只展示上述三组资产对及其双向切换；后端按 `(sourceChainId, sourceToken, destinationChainId, destinationToken)` 精确 allowlist，并校验报价返回的方向、资产、recipient、calldata 和 value。USDT 与 USDG 的跨资产转换能力必须以生产环境逐方向实时报价和到账测试为准，不能仅凭 UI 可选或 SeedX 合约部署成功判定支持。

主网 Bridge 必须另外验证：source/destination chain、token、quote、recipient、calldata/value、到账和失败提示。SeedX 合约部署通过不代表 Bridge 路由已经通过。

## 14. 部署后必须回填的交接产物

正式部署完成后由生成器产出并替换本预部署版本：

1. `deployments/robinhood-mainnet.json`；
2. `config/robinhood-mainnet-integration.json`；
3. 完整 ABI 集及逐文件 SHA-256；
4. 双 RPC verifier 报告；
5. Blockscout source verification 链接；
6. fork 全生命周期报告和 gas 估算报告；
7. 主网部署 tx/receipt/codehash 清单；
8. 不含私钥的前后端 handoff ZIP 和 SHA-256。

在以上内容未生成且 verifier 未通过前，本文件只能用于开发配置准备，不能作为“主网 SeedX 已部署”的证明。
