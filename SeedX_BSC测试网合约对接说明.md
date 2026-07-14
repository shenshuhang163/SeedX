# SeedX BSC 测试网合约对接说明

本文档面向后端和前端联调用。下列地址对应 2026-07-14 审计修复版，source bundle hash 为 `0x9db55ede060394925c36c5b302ba91cdfe5721cc642dbde79cf665f7178fbac7`。机器可读详情以 `deployments/bsc-testnet.json` 和自动生成的 `docs/SeedX_BSC测试网部署证据.generated.md` 为准，ABI 必须使用同一源码编译生成的 artifacts。

## 网络

| 项 | 值 |
| --- | --- |
| Network | BSC Testnet |
| chainId | `97` |
| RPC | `https://data-seed-prebsc-1-s1.binance.org:8545` |
| Explorer | `https://testnet.bscscan.com/` |
| 编译器 | Solidity `0.8.24`, optimizer `true`, runs `0`, viaIR `true`, EVM `paris` |

## 合约地址

| 名称 | 地址 | 说明 |
| --- | --- | --- |
| usdtTest | `0x711591A99Df1C261f6EDDEC150cD2d1623f37E3D` | 测试 USDT，18 decimals，开放 `mint` |
| CurveTableRegistry | `0xc286Aa833ADb0F2cc71f8797FE34bE899c7f202A` | 曲线表注册表 |
| Standard Debug CurveTable | `0x3775575e7Ab31fF938B09fe4738b37bacEC34871` | `standard-debug`，5 点调试曲线 |
| Standard Prod-Sim CurveTable | `0x601E2720aD143f051C56f4555c0763F022B2c774` | `standard-prod-sim`，513 点生产模拟曲线 |
| PancakeInfinityCLGraduationAdapter | `0x9a194340F3C1A4D1F6295D24DF10E34b1197bae4` | 唯一毕业迁移 adapter |
| SeedXInfinityHook | `0x8DC8B61f60817810943439f6041168A48E213526` | 限制初始化/加仓并永久拒绝减少流动性 |
| Pancake Infinity CLPositionManager | `0x77DedB52EC6260daC4011313DBEE09616d30d122` | Pancake 官方测试网合约 |
| Pancake Infinity CLPoolManager | `0x36A12c70c9Cf64f24E89ee132BF93Df2DCD199d4` | Pancake 官方测试网合约 |
| Pancake Infinity Permit2 | `0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768` | Pancake 官方测试网授权合约 |
| SeedXProjectRules | `0xefc2B23ae18C3051536EdeA83E21c4364eCfa5a7` | Project 外部链接规则与不变式库 |
| SeedXProject Implementation | `0x9AFe730763a26eA4eD90274147892C8ef0EcE020` | 项目 clone 实现合约，不直接作为项目使用 |
| PlatformMultisig | `0xa3E3b3aA8E4D3a22F2BfCa94B2d501B36Bc04ae1` | 创建费管理与平台收款多签 |
| SeedXPlatform | `0x32004ee686de901aD85359A1d2c12181fb8FdFB6` | 创建项目入口 |
| Demo Project SDXT | `0xE0243B656639804428167f09109E0606dec21Be6` | 已完成完整 Infinity 闭环的测试项目 |

## 通用单位

- 项目 Token 和稳定币均为 18 decimals；附带锁仓资产使用其自身 decimals。
- 稳定币必须是无转账税、非 rebase、精确到账的标准 BEP-20；实际收付不精确时合约回滚 `StableTransferMismatch()`。
- `buyFeeRate`、`sellFeeRate`、`profitTaxRate` 的分母是 `1_000_000`，例如 `20000 = 2%`。
- `feeFloorBps`、`feeNodeBps`、`feeIssuerBps`、`feePlatformBps` 的分母是 `10_000`。
- `ProjectState`: `0 NodeSale`, `1 LaunchFailed`, `2 Trading`, `3 Graduating`, `4 Graduated`。

## 平台参数

| 参数 | 值 |
| --- | --- |
| `creationFee` | `100000000000000000000`，即 `100 USDTTest` |
| `platformPayout` | `0xa3E3b3aA8E4D3a22F2BfCa94B2d501B36Bc04ae1` |
| `platformAdmin` | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |
| `creationFeeAdmin` | `0xa3E3b3aA8E4D3a22F2BfCa94B2d501B36Bc04ae1` |
| Demo `scaleTier` | `0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4` |
| Demo `scaleTier` 明文 | `standard-debug` |
| Demo `curveParamsHash` | `0xad52a1baa3ae174936c46811fe41252ae12f6b0a20ec374e6df735d9c4e86c5b` |
| Demo `curvePointsHash` | `0x930506fc8107dce459fb8e6ac0a83c41602d7e8b6020496b53f4a4cfbba7acf3` |
| `fOpen` | `0.001 USDTTest` |
| `minNodeCount / defaultNodeCount / maxNodeCount` | `100 / 100 / 200` |
| `minNodePrice / defaultNodePrice / maxNodePrice` | `100 / 100 / 150 USDTTest` |
| `maxNodePurchaseBps` | `10000`，即单地址最多可认购 100% 节点 |
| `nodeSaleDuration` | `604800` 秒，7 天 |
| `governanceVotingPeriod` | `300` 秒，5 分钟 |
| `governanceTimelock` | `60` 秒，1 分钟 |
| `graduationMinTradingDuration` | `600` 秒，10 分钟 |
| `graduationNotice` | `300` 秒，5 分钟 |

`platformAdmin` 是 Owner EOA，直接管理 Scale Tier 等非资金配置。`creationFeeAdmin` 与 `platformPayout` 是 PlatformMultisig。多签配置如下：

| 项 | 值 |
| --- | --- |
| signers | Owner、UserA、UserB |
| threshold | `2/3` |
| Owner | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |
| UserA | `0xb9020fFBb5AeA97483005Db9016A14DB5B255b8a` |
| UserB | `0x64321Ee59D40DC177d16481637a987539ed9B39D` |

修改 Scale Tier 时由 `platformAdmin` 直接调用 `setScaleTier()`。修改创建费时，由 signer 钱包调用 `PlatformMultisig.submit(SeedXPlatform, 0, updateCreationFee calldata)`，再由另一 signer `approve(txId)`。

## 创建项目

入口合约：`SeedXPlatform`。

前端流程：

1. 前端读取 `creationFee()` 和所选档位的 `scaleTierVersion(scaleTier)`。
2. 用户调用 `usdtTest.approve(SeedXPlatform, creationFee)`。
3. 前端把读取值写入 `maxCreationFee`、`expectedTierVersion`，并设置合理的 `deadline`。
4. 用户调用 `SeedXPlatform.createProject(params)`。
5. 从 `ProjectCreated` 事件拿到新项目地址，或用 `projectBySymbol(keccak256(symbol))` 查询。

`CreateProjectParams`:

```solidity
struct CreateProjectParams {
    string tokenName;
    string tokenSymbol;
    bytes32 scaleTier;
    uint256 nodeCount;
    uint256 nodePrice;
    address altToken;
    uint256 altTokenPerNode;
    uint256 buyFeeRate;
    uint256 sellFeeRate;
    uint256 profitTaxRate;
    uint256 minSingleBuy;
    uint256 maxSingleBuy;
    uint16 feeFloorBps;
    uint16 feeNodeBps;
    uint16 feeIssuerBps;
    uint16 feePlatformBps;
    uint16 taxFloorBps;
    uint16 taxNodeBps;
    uint16 taxIssuerBps;
    uint16 taxPlatformBps;
    uint256 maxCreationFee;
    uint64 expectedTierVersion;
    uint256 deadline;
}
```

注意：

- `tokenSymbol` 只允许大写字母和数字，长度 `1..10`，首字符必须是大写字母。
- `nodeCount` 和 `nodePrice` 由 `scaleTier` 范围约束；传 `0` 使用 tier 默认值。传非 0 值时，必须落在 tier 的 min/max 范围内，并通过合约的开盘可行性预检。
- `nodeSaleDuration` 不再由 Issuer 提交，由所选 Scale Tier 固化。
- `buyFeeRate/sellFeeRate/profitTaxRate/minSingleBuy/maxSingleBuy` 及两套分配参数由 Issuer 自定义，但必须满足合约约束。
- 买卖手续费范围为 0.01%–5.00%、步长 0.01%；盈利税范围为 0%–30.00%、步长 0.01%；`minSingleBuy` 不低于 1 个稳定币。
- `fee*Bps` 用于手续费分配，`tax*Bps` 用于盈利税分配。两套比例都必须各自合计为 `10000`。
- `createProject()` 只允许 EOA 调用；合约地址调用会被拒绝。
- `maxCreationFee` 防止签名后平台创建费上调；`expectedTierVersion` 防止档位配置被替换；`deadline` 防止旧交易长期有效。任一条件不匹配都会回滚，前端应重新读取后再让用户确认。
- 本次测试网部署的 `altToken` 可以传 `address(0)`，对应 `altTokenPerNode = 0`。

## Demo Project

地址：`0xE0243B656639804428167f09109E0606dec21Be6`

| 字段 | 值 |
| --- | --- |
| name | `SeedX Demo Test` |
| symbol | `SDXT` |
| issuer | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |
| state | `Graduated`，已完成真实 Infinity 双向 Swap、LP 手续费收取和收费后节点锁定验证 |
| nodeCount | `100` |
| nodePrice | `100 USDTTest` |
| 每地址认购上限 | `100` 个节点 |
| nodeSaleDuration | `604800` 秒 |

节点认购流程：

1. 用户调用 `usdtTest.approve(project, amount * nodePrice)`。
2. 用户调用 `project.subscribeNode(amount)`。
3. 节点售罄后项目自动进入 `Trading`。
4. 如果到期未售罄，任何人可调用 `markLaunchFailed()`；用户调用 `claimRefund()` 单独领取稳定币退款，调用 `claimAltToken()` 单独领取附带资产。

## 交易接口

项目进入 `Trading` 后使用。

| 操作 | 前置授权 | 调用 |
| --- | --- | --- |
| 买入 | `usdtTest.approve(project, cashIn)` | `project.buy(cashIn, minTokenOut)` |
| 卖出 | 无需 USDT 授权，用户持有项目 token | `project.sell(tokenIn, minCashOut)` |
| 质押买入 | `usdtTest.approve(project, maxUserPay)` 且持有项目 token | `project.pledgeBuy(pledgeToken, buyToken, maxUserPay)` |
| 赎回质押 | `usdtTest.approve(project, unlockCost)` | `project.unpledge(tokenAmount)` |
| 锁成节点 | 持有至少一个 `nodeTokenUnit` | `project.lockNode(amount)` |
| 领取解锁 | 到达 cliff/线性释放时间 | `project.claimUnlocked()` |
| 领取附带资产 | `claimableAltToken(user) > 0` | `project.claimAltToken()` |
| 领取手续费 | 有可领取余额 | `project.claimFees()` |
| 领取利润税 | 有可领取余额 | `project.claimTaxes()` |

常用只读：

- `project.projectState()`
- `project.floorPrice()`
- `project.currentPrice()`
- `project.totalSupply()`
- `project.balanceOf(user)`
- `project.costBasis(user)`
- `project.nodeCostBasisTotal(user)`
- `project.pledgeCostBasis(user)`
- `project.nodeSold()`
- `project.nodeSoldBy(user)`
- `project.claimableUnlocked(user)`
- `project.claimableAltToken(user)`
- `project.claimableFees(user)`
- `project.claimableTaxes(user)`
- `project.pledgedAmount(user)`
- `project.pledgeDebt(user)`

## 曲线报价

可以直接读取 `Standard CurveTable` 做链上/前端报价。

| 方向 | 调用 |
| --- | --- |
| 估算买入 token 数 | `tokensForCash(currentSupply, netCash, floorPrice)` |
| 精确 token 买入成本 | `buyCost(currentSupply, tokenAmount, floorPrice)` |
| 卖出毛收益 | `sellReturn(currentSupply, tokenAmount, floorPrice)` |
| 当前有效价格 | `effectivePriceAtSupply(supply, floorPrice)` |

买入时 `netCash = cashIn - ceil(cashIn * buyFeeRate / 1_000_000)`。

## 治理接口

只有完整节点持有人可发起参数治理。

提案创建时快照节点资格世代；提案创建后新增或重新锁定的节点仓位不能参与该提案，只能参与后续提案。`NoVotingPower()` 也可能表示仓位晚于该提案快照。

| 操作 | 调用 |
| --- | --- |
| 创建提案 | `createProposal(paramId, newValue)` |
| 投票 | `vote(proposalId, support)` |
| 计票 | `tallyVotes(proposalId)` |
| 执行 | `executeProposal(proposalId)` |

`paramId`:

- `1`: `buyFeeRate`
- `2`: `sellFeeRate`
- `3`: `profitTaxRate`
- `4`: `feeFloorBps`
- `5`: `feeIssuerBps`
- `6`: `feePlatformBps`
- `7`: `taxFloorBps`
- `8`: `taxIssuerBps`
- `9`: `taxPlatformBps`
- `10`: 毕业后 LP 手续费创作者比例
- `11`: 毕业后 LP 手续费平台比例

## 毕业接口

测试网部署只使用 PancakeSwap Infinity CLAMM，不提供 V3 或 Mock 部署切换。Mock 仅保留在本地单元测试中。

| 操作 | 调用 |
| --- | --- |
| 触发毕业公告 | `triggerGraduation()` |
| 公告期后执行毕业 | `executeGraduation()` |
| 收取并分配外部池手续费 | `collectAndDistribute()` |

毕业调用者不传价格或 tick。Project 固化毕业时 `currentPrice`，Infinity adapter 使用 Pancake 官方 TickMath/LiquidityAmounts 等价公式，根据币种排序和真实初始化 tick 自动生成单边稳定币区间并部署最大可表示流动性。LP NFT 永久归 adapter 持有；Hook 对负 `liquidityDelta` 一律回滚。不可避免的稳定币舍入 dust 在首次收取手续费时返还 Project。

本次闭环生成 poolId `0x50db43129f286a570237ee474e2bfd00774efc15f8a828114e4abe28a7bd1063`、position tokenId `1910`，LP NFT 归 adapter 持有。使用 Pancake 官方 BSC Testnet Universal Router `0x87FD5305E6a40F378da124864B2D479c2028BD86` 完成 Token→USDTTest 和 USDTTest→Token 双向 Swap。收费后销毁 `2.496999999999999999` 个项目 Token，供应分类不变式保持相等；随后 `lockNode()` 链上执行成功。完整证据见 `deployments/bsc-testnet.json.graduationVerification`。

## 主要事件

后端索引建议至少监听：

- `SeedXPlatform.ProjectCreated`
- `SeedXProject.NodeSubscribed`
- `SeedXProject.TradingStarted`
- `SeedXProject.LaunchFailed`
- `SeedXProject.RefundClaimed`
- `SeedXProject.Buy`
- `SeedXProject.Sell`
- `SeedXProject.PledgeCreated`
- `SeedXProject.Unpledged`
- `SeedXProject.NodeLocked`
- `SeedXProject.UnlockedClaimed`
- `SeedXProject.ProposalCreated`
- `SeedXProject.VoteCast`
- `SeedXProject.ProposalTallied`
- `SeedXProject.ProposalExecuted`
- `SeedXProject.GraduationAnnounced`
- `SeedXProject.GraduationExecuted`
- `SeedXProject.LPFeeDistributed`
