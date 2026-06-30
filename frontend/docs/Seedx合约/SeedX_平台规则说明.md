# SeedX 平台规则说明

本文档用于统一平台方、项目方、前端、后端对当前合约规则的理解。测试网地址和 ABI 路径以 `SeedX_BSC测试网合约对接说明.md` 为准；本文重点说明规则边界、权限边界和创建项目时的合约校验。

## 角色与权限

| 角色 | 合约字段/身份 | 权限与用途 |
| --- | --- | --- |
| SeedX 平台方 | `platformAdmin` | 配置和更新平台级参数，包括 `setScaleTier()` 和 `updateCreationFee()`。建议主网上线使用多签。 |
| SeedX 平台收款地址 | `platformPayout` | 接收创建项目手续费；交易手续费、利润税、毕业后 LP 手续费中的平台份额会记到该地址的可领取余额。建议主网上线使用多签或平台财务受控地址。 |
| 项目创建者 | `issuer` | 创建项目，接收项目方手续费份额，可参与项目后续业务运营。不能修改平台档位、曲线、开盘参数。 |
| 节点持有人 | 完整节点持有人 | 可发起和参与项目内治理。治理范围仅限项目合约支持的费率类参数。 |
| 前端/后端 | 链下系统 | 展示平台档位、做用户输入校验、提交交易、监听事件。链下校验只是体验层，最终以合约校验为准。 |

## 平台档位规则

平台通过 `SeedXPlatform.setScaleTier()` 配置项目规模档位。每个档位用一个 `bytes32 scaleTier` 标识，例如测试网当前使用 `keccak256("standard")`。

每个档位包含以下核心参数：

| 参数 | 说明 |
| --- | --- |
| `curveTable` | 档位绑定的曲线表地址。用户创建项目时不能自选。 |
| `graduationAdapter` | 项目毕业迁移适配器地址。用户创建项目时不能自选。 |
| `fOpen` | 开盘地板价参数。用户创建项目时不能自定义。 |
| `minNodeCount/defaultNodeCount/maxNodeCount` | 该档位允许的节点数量范围和默认值。 |
| `minNodePrice/defaultNodePrice/maxNodePrice` | 该档位允许的节点价格范围和默认值。 |
| `maxNodePurchaseBps` | 单地址最多可认购节点比例，分母为 `10000`。 |
| `governanceVotingPeriod` | 项目治理投票期。 |
| `governanceTimelock` | 项目治理通过后的执行等待期。 |
| `graduationMinTradingDuration` | 项目进入交易后，最早可发起毕业的等待时间。 |
| `graduationNotice` | 发起毕业公告后，最早可执行毕业的等待时间。 |
| `graduationVolumeWindow` | 毕业换手率使用的滚动成交量窗口。主网建议 30 天，测试网可设短窗口。 |
| `curveParamsHash` | 曲线参数摘要，用于链上事件和链下核验。 |
| `enabled` | 档位是否可用于新项目创建。 |

`setScaleTier()` 只能由 `platformAdmin` 调用。它可以新增档位，也可以更新已有档位；关闭档位时可将 `enabled` 设为 `false`。档位更新只影响之后创建的新项目，不会改变已经创建项目中冻结的参数。

`platformPayout` 不是平台管理权限地址。它不会因为是收款地址而获得 `setScaleTier()` 或 `updateCreationFee()` 权限；它只作为平台费用的接收和领取地址。项目创建者不能在创建项目时自定义 `platformPayout`。

## 创建项目规则

用户创建项目时调用 `SeedXPlatform.createProject(params)`。普通用户只能选择平台已经启用的 `scaleTier`，不能直接传入 `curveTable`、`graduationAdapter`、`fOpen` 或曲线核心参数。

`createProject()`、`subscribeNode()`、`buy()`、`sell()`、`pledgeBuy()` 只允许 EOA 调用，合约会检查 `msg.sender.code.length == 0`。这是为了符合当前 requirement 中“普通钱包地址参与”的规则；如果未来要支持 Safe 或 Account Abstraction，需要先重新确认需求并调整这条规则。

`nodeCount` 和 `nodePrice` 的规则如下：

| 用户传值 | 合约行为 |
| --- | --- |
| `nodeCount = 0` | 使用该档位的 `defaultNodeCount`。 |
| `nodePrice = 0` | 使用该档位的 `defaultNodePrice`。 |
| `nodeCount != 0` | 必须落在该档位的 `minNodeCount..maxNodeCount` 范围内。 |
| `nodePrice != 0` | 必须落在该档位的 `minNodePrice..maxNodePrice` 范围内。 |

创建项目时，合约会把档位中的曲线、价格、时间、认购限制等参数复制到新项目合约中。复制完成后，这些项目级参数对该项目固定；后续平台更新同名档位，不会追溯修改已有项目。

## 开盘可行性预检

为避免“曲线档位过小，但节点规模被放大”导致预售完成后无法满足开盘不变量，合约在两处做开盘可行性预检：

1. `setScaleTier()` 时，检查该档位的默认组合 `defaultNodeCount/defaultNodePrice` 和最大组合 `maxNodeCount/maxNodePrice`。
2. `createProject()` 时，检查用户实际创建项目使用的 `nodeCount/nodePrice` 组合。

如果组合无法覆盖曲线开盘所需负债，交易会回滚并报 `LaunchNotFeasible()`。因此前端和后端可以先做体验层提示，但不能跳过合约层校验。

## 节点认购上限

项目预售阶段，单地址可认购节点数由档位参数 `maxNodePurchaseBps` 决定：

```text
单地址最大认购节点数 = nodeCount * maxNodePurchaseBps / 10000
```

例如：

| `maxNodePurchaseBps` | 含义 |
| --- | --- |
| `200` | 单地址最多认购 2% 节点。100 个节点时最多 2 个。 |
| `10000` | 单地址最多认购 100% 节点。100 个节点时最多 100 个。 |

测试网为了方便联调和完整流程测试，当前设置为 `10000`。主网上线应由平台方根据发行规则和风控目标确定，一般不建议直接沿用测试网的 100% 上限。

## 治理与毕业时间

治理和毕业等待时间由平台档位配置，并在项目创建时复制到项目合约。

| 参数 | 测试网当前值 | 主网建议值 |
| --- | --- | --- |
| `governanceVotingPeriod` | 5 分钟 | 7 天，或平台治理确认值 |
| `governanceTimelock` | 1 分钟 | 1 天，或平台治理确认值 |
| `graduationMinTradingDuration` | 10 分钟 | 180 天，或平台治理确认值 |
| `graduationNotice` | 5 分钟 | 7 天，或平台治理确认值 |
| `graduationVolumeWindow` | 测试网脚本默认 30 分钟 | 30 天，或平台治理确认值 |

项目治理不能调用 `setScaleTier()`，也不能修改平台档位、曲线表、节点数量范围、节点价格范围、治理时间、毕业时间或平台收款地址。可治理参数见下方“分配比例与治理”。

## 前端与后端对接要求

前端和后端应从平台合约或后端配置镜像读取可用档位，只展示 `enabled = true` 的档位。创建项目页面应展示每个档位允许的 `nodeCount/nodePrice` 范围，并支持传 `0` 使用默认值，或传范围内的用户选择值。

链下系统不要开放用户自定义以下参数：

- `curveTable`
- `graduationAdapter`
- `fOpen`
- `curveParamsHash`
- 超出档位范围的 `nodeCount`
- 超出档位范围的 `nodePrice`

常见回滚错误含义：

| 错误 | 含义 |
| --- | --- |
| `Unauthorized()` | 调用者不是 `platformAdmin`，或没有对应权限。 |
| `ScaleTierNotEnabled()` | 选择的档位不存在或未启用。 |
| `InvalidConfig()` | 参数为零、范围错误、费率错误或其他配置不合法。 |
| `InvalidSymbol()` | 项目符号格式不符合规则。 |
| `SymbolAlreadyUsed()` | 项目符号已被占用。 |
| `LaunchNotFeasible()` | 节点规模/价格与曲线组合无法通过开盘可行性预检。 |
| `PerAddressNodeLimit()` | 单地址认购数量超过项目认购上限。 |

## 分配比例与治理

手续费分配和盈利税分配已经拆成两套比例：

| 类型 | 参数 |
| --- | --- |
| 手续费分配 | `feeFloorBps / feeNodeBps / feeIssuerBps / feePlatformBps` |
| 盈利税分配 | `taxFloorBps / taxNodeBps / taxIssuerBps / taxPlatformBps` |

两套比例均要求四项合计为 `10000`，且地板部分不低于 `5000`，发行人和平台合计不超过 `2500`。

项目治理参数编号：

| `paramId` | 参数 |
| --- | --- |
| `1` | `buyFeeRate` |
| `2` | `sellFeeRate` |
| `3` | `profitTaxRate` |
| `4` | 手续费地板比例 `feeFloorBps`，节点比例自动按剩余值调整 |
| `5` | 手续费发行人比例 `feeIssuerBps`，节点比例自动按剩余值调整 |
| `6` | 手续费平台比例 `feePlatformBps`，节点比例自动按剩余值调整 |
| `7` | 盈利税地板比例 `taxFloorBps`，节点比例自动按剩余值调整 |
| `8` | 盈利税发行人比例 `taxIssuerBps`，节点比例自动按剩余值调整 |
| `9` | 盈利税平台比例 `taxPlatformBps`，节点比例自动按剩余值调整 |
| `10` | 毕业后 LP 手续费创作者比例，节点比例自动按剩余值调整 |
| `11` | 毕业后 LP 手续费平台比例，节点比例自动按剩余值调整 |

毕业后 LP 手续费三向比例在毕业执行时自动从当时的手续费分配中派生：丢弃地板部分，将节点、发行人、平台三项归一化为 100%。毕业后可通过节点治理调整创作者和平台比例，节点比例自动取剩余值；创作者和平台合计必须不低于 10%。

## 当前 BSC 测试网部署配置

以下地址来自本轮 Pancake V3 测试网毕业演练部署，原始部署 JSON 以 `deployments/bsc-testnet.json` 为准。

| 项 | 值 |
| --- | --- |
| `SeedXPlatform` | `0x31d666d81Ce420cb8a30C00AF207bD17c7b08298` |
| `platformAdmin` | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` |
| `platformPayout` | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` |
| `PlatformMultisig` signers | Owner、UserA、UserB |
| `PlatformMultisig` threshold | `2/3` |
| `scaleTier` 明文 | `standard-prod-sim` |
| `scaleTier` bytes32 | `0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c` |
| `curveTable` | `0x44e66665D5ba73CB3DA2b814B39b02A415D7C4AB` |
| `min/default/max nodeCount` | `100 / 100 / 200` |
| `min/default/max nodePrice` | `100 / 100 / 150 USDTTest` |
| `maxNodePurchaseBps` | `10000` |
| `governanceVotingPeriod` | `300` 秒 |
| `governanceTimelock` | `60` 秒 |
| `graduationMinTradingDuration` | `600` 秒 |
| `graduationNotice` | `300` 秒 |
| `graduationVolumeWindow` | 测试网脚本默认 `1800` 秒 |
| `selectedGraduationAdapter` | `0x589a00979A686685FDF725aE99C1dbC0cf36b32b` |

已创建测试项目：

| 项目 | 地址 | 用途 |
| --- | --- | --- |
| `SDXT` | `0xdc72a19e5F866b51A86B8b0808Fd3d3Bc4dEC5E9` | 已完成 Pancake V3 毕业演练的 Demo 项目。 |

ABI 文件路径：

| 合约 | ABI 路径 |
| --- | --- |
| `SeedXPlatform` | `artifacts/contracts/platform/SeedXPlatform.sol/SeedXPlatform.json` |
| `SeedXProject` | `artifacts/contracts/project/SeedXProject.sol/SeedXProject.json` |
| `PancakeV3GraduationAdapter` | `artifacts/contracts/adapters/PancakeV3GraduationAdapter.sol/PancakeV3GraduationAdapter.json` |

## 测试网档位与毕业 adapter

测试网部署脚本支持两类标准档位：

| 档位 | 曲线 | 用途 |
| --- | --- | --- |
| `standard-debug` | 4 点调试曲线，`productionTable=false` | 快速联调和完整流程冒烟测试。 |
| `standard-prod-sim` | 513 点生产模拟曲线，`productionTable=true` | 验证生产曲线表、开盘可行性和边界行为。 |

部署脚本默认使用 Mock 毕业 adapter，便于快速跑完毕业状态机：

```bash
npm run deploy:bsc-testnet
```

如果要做 Pancake V3 测试网毕业演练，部署时传入 Pancake V3 PositionManager 地址，并切换 adapter：

```bash
GRADUATION_ADAPTER=pancake \
PANCAKE_V3_POSITION_MANAGER=0x... \
SCALE_TIER=standard-prod-sim \
npm run deploy:bsc-testnet
```

Pancake adapter 会真实调用 PositionManager 创建/初始化池子并 mint LP NFT，LP NFT 留在 adapter 合约中，adapter 不提供移除流动性的函数。Mock adapter 仍保留用于本地测试和快速联调。

执行毕业时调用 `executeGraduation(sqrtPriceX96, tickLower, tickUpper)`。Mock adapter 会忽略 tick 参数；Pancake V3 adapter 会用这两个 tick mint LP NFT，执行端必须根据 token0/token1 排序、开盘价和 fee tier tick spacing 选择能承载初始单边稳定币流动性的区间。

## 主网上线前确认清单

主网上线前，平台方需要确认以下内容：

- `platformAdmin` 是否为多签，签名人和阈值是否符合内部治理要求。
- `platformPayout` 是否为多签或财务受控地址，是否需要与 `platformAdmin` 分离。
- 每个 `scaleTier` 的名称、`bytes32` 标识、曲线表、`fOpen`、节点数量范围、节点价格范围。
- 每个档位的默认组合和最大组合是否都能通过开盘可行性预检。
- 主网治理投票期、治理 Timelock、毕业最短交易期、毕业公告期。
- 主网毕业成交量窗口，建议 30 天。
- 主网单地址节点认购上限 `maxNodePurchaseBps`。
- 主网 Pancake adapter 采用 V3 还是 Infinity，以及对应 PositionManager/PoolManager/Hook/LP 锁定方案。
- 前端和后端是否已按档位读取、展示、校验和错误处理完成联调。
