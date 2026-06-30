# SeedX BSC 测试网合约对接说明

本文档面向后端和前端联调用。部署详情原始 JSON 见 `deployments/bsc-testnet.json`，ABI 见 `artifacts/contracts/**/**/*.json`。

## 网络

| 项 | 值 |
| --- | --- |
| Network | BSC Testnet |
| chainId | `97` |
| RPC | `https://data-seed-prebsc-1-s1.binance.org:8545` |
| Explorer | `https://testnet.bscscan.com/` |
| 编译器 | Solidity `0.8.24`, optimizer `true`, runs `0`, viaIR `true` |

## 合约地址

| 名称 | 地址 | 说明 |
| --- | --- | --- |
| usdtTest | `0xB6Bce3E48E8f0818680EfC80CBdBFBc15e620110` | 测试 USDT，18 decimals，开放 `mint` |
| CurveTableRegistry | `0xF2F3E945292488c901d3F9Ad21E6394EC8C40Dcc` | 曲线表注册表 |
| Standard Debug CurveTable | `0xF6A141f77390e36F697D955840CC937FF51f524B` | `standard-debug`，4 点调试曲线 |
| Standard Prod-Sim CurveTable | `0x44e66665D5ba73CB3DA2b814B39b02A415D7C4AB` | `standard-prod-sim`，513 点生产模拟曲线 |
| MockGraduationAdapter | `0x5203c5e814985a1342fc6641797a2fa8fB4ebce4` | 测试网毕业迁移 mock adapter |
| PancakeV3GraduationAdapter | `0x589a00979A686685FDF725aE99C1dbC0cf36b32b` | 本次选用的真实 Pancake V3 adapter |
| SeedXProject Implementation | `0x4d49Cd50c9aCc3f8D2E47F15B104dA0bBa35B919` | 项目 clone 实现合约，不直接作为项目使用 |
| PlatformMultisig | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` | 平台收款与平台参数多签 |
| SeedXPlatform | `0x31d666d81Ce420cb8a30C00AF207bD17c7b08298` | 创建项目入口 |
| Demo Project SDXT | `0xdc72a19e5F866b51A86B8b0808Fd3d3Bc4dEC5E9` | 已完成 Pancake V3 毕业演练的测试项目 |

## 通用单位

- 所有 token 数量均为 18 decimals。
- `buyFeeRate`、`sellFeeRate`、`profitTaxRate` 的分母是 `1_000_000`，例如 `20000 = 2%`。
- `feeFloorBps`、`feeNodeBps`、`feeIssuerBps`、`feePlatformBps` 的分母是 `10_000`。
- `ProjectState`: `0 NodeSale`, `1 LaunchFailed`, `2 Trading`, `3 Graduating`, `4 Graduated`。

## 平台参数

| 参数 | 值 |
| --- | --- |
| `creationFee` | `100000000000000000000`，即 `100 USDTTest` |
| `platformPayout` | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` |
| `platformAdmin` | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` |
| `scaleTier` | `0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c` |
| `scaleTier` 明文 | `standard-prod-sim` |
| `curveParamsHash` | `0x35e72e143005101464557a5af37b52ce9902392d2a2ea4abf8ac65e4f97871ca` |
| `fOpen` | `0.001 USDTTest` |
| `minNodeCount / defaultNodeCount / maxNodeCount` | `100 / 100 / 200` |
| `minNodePrice / defaultNodePrice / maxNodePrice` | `100 / 100 / 150 USDTTest` |
| `maxNodePurchaseBps` | `10000`，即单地址最多可认购 100% 节点 |
| `governanceVotingPeriod` | `300` 秒，5 分钟 |
| `governanceTimelock` | `60` 秒，1 分钟 |
| `graduationMinTradingDuration` | `600` 秒，10 分钟 |
| `graduationNotice` | `300` 秒，5 分钟 |

`platformAdmin` 和 `platformPayout` 当前都是 `PlatformMultisig` 合约地址，不是 EOA 钱包地址，没有私钥。测试网多签配置如下：

| 项 | 值 |
| --- | --- |
| signers | Owner、UserA、UserB |
| threshold | `2/3` |
| Owner | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |
| UserA | `0xb9020fFBb5AeA97483005Db9016A14DB5B255b8a` |
| UserB | `0x64321Ee59D40DC177d16481637a987539ed9B39D` |

前后端测试平台参数修改时，需要用 signer 钱包调用 `PlatformMultisig.submit(target, value, data)` 提交交易，再由另一个 signer 调用 `PlatformMultisig.approve(txId)`；达到阈值后由多签合约执行目标调用。

## 创建项目

入口合约：`SeedXPlatform`。

前端流程：

1. 用户调用 `usdtTest.approve(SeedXPlatform, creationFee)`。
2. 用户调用 `SeedXPlatform.createProject(params)`。
3. 从 `ProjectCreated` 事件拿到新项目地址，或用 `projectBySymbol(keccak256(symbol))` 查询。

`CreateProjectParams`:

```solidity
struct CreateProjectParams {
    string tokenName;
    string tokenSymbol;
    bytes32 scaleTier;
    uint256 nodeCount;
    uint256 nodePrice;
    uint256 nodeSaleDuration;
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
}
```

注意：

- `tokenSymbol` 只允许大写字母和数字，长度 `1..10`，首字符必须是大写字母。
- `nodeCount` 和 `nodePrice` 由 `scaleTier` 范围约束；传 `0` 使用 tier 默认值。传非 0 值时，必须落在 tier 的 min/max 范围内，并通过合约的开盘可行性预检。
- `fee*Bps` 用于手续费分配，`tax*Bps` 用于盈利税分配。两套比例都必须各自合计为 `10000`。
- `createProject()` 只允许 EOA 调用；合约地址调用会被拒绝。
- 本次测试网部署的 `altToken` 可以传 `address(0)`，对应 `altTokenPerNode = 0`。

## Demo Project

地址：`0xdc72a19e5F866b51A86B8b0808Fd3d3Bc4dEC5E9`

| 字段 | 值 |
| --- | --- |
| name | `SeedX Demo Test` |
| symbol | `SDXT` |
| issuer | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |
| state | `Graduated` |
| nodeCount | `100` |
| nodePrice | `100 USDTTest` |
| 每地址认购上限 | `100` 个节点 |
| nodeSaleDuration | `604800` 秒 |
| graduatedPoolId | `0x2cc81d089a87635f55e5133584ca22f4f3769ef9752995748463801534bf9818` |
| Pancake V3 LP NFT tokenId | `36188` |

节点认购流程：

1. 用户调用 `usdtTest.approve(project, amount * nodePrice)`。
2. 用户调用 `project.subscribeNode(amount)`。
3. 节点售罄后项目自动进入 `Trading`。
4. 如果到期未售罄，任何人可调用 `markLaunchFailed()`，用户调用 `claimRefund()` 拉取退款。

## 交易接口

项目进入 `Trading` 后使用。

| 操作 | 前置授权 | 调用 |
| --- | --- | --- |
| 买入 | `usdtTest.approve(project, cashIn)` | `project.buy(cashIn, minTokenOut)` |
| 卖出 | 无需 USDT 授权，用户持有项目 token | `project.sell(tokenIn, minCashOut)` |
| 质押买入 | `usdtTest.approve(project, userPay)` 且持有项目 token | `project.pledgeBuy(pledgeToken, buyToken)` |
| 赎回质押 | `usdtTest.approve(project, unlockCost)` | `project.unpledge(tokenAmount)` |
| 锁成节点 | 持有至少一个 `nodeTokenUnit` | `project.lockNode(amount)` |
| 领取解锁 | 到达 cliff/线性释放时间 | `project.claimUnlocked()` |
| 领取手续费 | 有可领取余额 | `project.claimFees()` |
| 领取利润税 | 有可领取余额 | `project.claimTaxes()` |

常用只读：

- `project.projectState()`
- `project.floorPrice()`
- `project.currentPrice()`
- `project.totalSupply()`
- `project.balanceOf(user)`
- `project.costBasis(user)`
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

测试网部署脚本默认使用 `MockGraduationAdapter`，用于快速联调毕业流程。需要真实 Pancake V3 测试网毕业演练时，可设置 `GRADUATION_ADAPTER=pancake` 和 `PANCAKE_V3_POSITION_MANAGER` 重新部署，保留 Mock 和 Pancake 两种模式可切换。

| 操作 | 调用 |
| --- | --- |
| 触发毕业公告 | `triggerGraduation()` |
| 公告期后执行毕业 | `executeGraduation(sqrtPriceX96, tickLower, tickUpper)` |

Pancake V3 adapter 真实演练时，`tickLower/tickUpper` 需要由执行端根据项目 Token 与稳定币地址排序、开盘价和 fee tier 的 tick spacing 选择；Mock adapter 会接受但忽略这两个参数。
| 收取并分配外部池手续费 | `collectAndDistribute()` |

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
