# SeedX 合约调用参数分析

## 总体结论

SeedX 前端大多数业务交易不直接编码 ABI 参数，而是采用后端生成交易参数的模式：

```text
Vue 页面/组件
  -> useLaunchpadStore
  -> 后端 tx-params API
  -> executeTxFlow
  -> 可选 approve
  -> eth_call 模拟
  -> eth_sendTransaction
```

前端主要负责收集业务参数、做基础校验、请求后端返回 `target`、`calldata`、`requiredApprovals` 和 `balanceChecks`。最终合约方法和 calldata 由后端决定。

核心文件：

- `apps/seedx/src/stores/launchpad.ts`
- `apps/seedx/src/api/projects.ts`
- `packages/web3/src/transaction.ts`
- `packages/web3/src/contract.ts`
- `packages/web3/src/config.ts`
- `packages/web3/src/abi/seedXProject.json`
- `packages/web3/src/abi/seedXPlatform.json`

## 通用交易流程

`executeTxFlow(payload)` 会处理三件事：

1. 从后端 payload 中解析 `target`、`data/calldata`、`value`、`gas`。
2. 根据 `requiredApprovals` 自动检查并执行 ERC20 `approve(spender, amount)`。
3. 使用 `eth_call` 先模拟交易，再通过钱包发送 `eth_sendTransaction`。

如果是节点认购 `subscribe_node`，且后端返回的授权金额为 0，前端会链上读取 `project.nodePrice()`，用 `nodePrice * nodeAmount` 补齐授权和余额校验金额。

## 创建项目

入口：

- UI：`apps/seedx/src/views/create/CreateProject.vue`
- Store：`store.createProject(payload)`
- API：`POST /api/projects/create-tx-params`
- 推断合约：`SeedXPlatform.createProject(params)`

参数：

| 参数 | 默认值 | 来源 | 用户是否可改 |
| --- | --- | --- | --- |
| `tokenName` | 空字符串 | 用户填写 `form.name` | 是 |
| `tokenSymbol` | 空字符串 | 用户填写后转大写 | 是 |
| `scaleTier` | 第一个 enabled tier | 后端 `fetchPublicConfig()` | 否 |
| `nodeCount` | 档位最小节点数 | 后端公共配置，用户表单承接 | 是，受档位范围限制 |
| `nodePrice` | 档位最小节点价格 | 后端公共配置，用户表单承接 | 是，受档位范围限制 |
| `nodeSaleDuration` | `604800` | 前端固定值 | 否 |
| `buyFeeRatePpm` | `20000` | 前端固定值 | 否 |
| `sellFeeRatePpm` | `20000` | 前端固定值 | 否 |
| `profitTaxRatePpm` | `100000` | 前端固定值 | 否 |
| `minSingleBuy` | `'1'` | 前端固定值 | 否 |
| `maxSingleBuy` | `'100000'` | 前端固定值 | 否 |
| `altTokenAddress` | 零地址 | 前端固定值 | 否 |
| `altTokenPerNode` | `'0'` | 前端固定值 | 否 |
| `feeFloorBps` | `7000` | 前端固定值 | 否 |
| `feeNodeBps` | `1500` | 前端固定值 | 否 |
| `feeIssuerBps` | `750` | 前端固定值 | 否 |
| `feePlatformBps` | `750` | 前端固定值 | 否 |
| `taxFloorBps` | `7000` | 前端固定值 | 否 |
| `taxNodeBps` | `1500` | 前端固定值 | 否 |
| `taxIssuerBps` | `750` | 前端固定值 | 否 |
| `taxPlatformBps` | `750` | 前端固定值 | 否 |
| `logoUrl` | 无 | 用户上传后后端返回 URL | 是，可选 |
| `description` | 空字符串 | 用户填写 pitch/details 后拼接 | 是 |

注意：创建页中的 `targetAmount`、`maxSupply`、`pledgeApy` 当前只用于前端展示和估算，没有进入 `createProject` payload。

## 买入 Token

入口：

- UI：`ProjectDetail.vue -> handleSwap()` 的 buy 分支
- Store：`executeProjectAction(projectId, 'buy', params)`
- API：`POST /api/projects/{projectAddress}/action-tx-params`
- 推断合约：`SeedXProject.buy(cashIn, minTokenOut)`

参数：

| 参数 | 默认值 | 来源 | 用户是否可改 |
| --- | --- | --- | --- |
| `projectAddress` | 当前路由项目 | 后端项目列表/详情 | 否 |
| `cashIn` | `swapAmount * currentPrice`，最小 `0.001` | 前端计算，`currentPrice` 来自后端详情 | 间接可改 |
| `minTokenOut` | 后端报价扣 1% 滑点 | `preview-buy` 返回 `tokenOut` 后前端 `applySlippage(..., 100)` | 否 |
| 授权金额 | 后端返回 | `requiredApprovals` | 否 |

`swapAmount` 默认是 `100`，用户输入的是 token 数量，买入时前端会用当前价格估算要支付的稳定币。

## 卖出 Token

入口：

- UI：`ProjectDetail.vue -> handleSwap()` 的 sell 分支
- Store：`executeProjectAction(projectId, 'sell', params)`
- 推断合约：`SeedXProject.sell(tokenIn, minCashOut)`

参数：

| 参数 | 默认值 | 来源 | 用户是否可改 |
| --- | --- | --- | --- |
| `projectAddress` | 当前路由项目 | 后端项目列表/详情 | 否 |
| `tokenIn` | `100` | 用户输入 `swapAmount` | 是 |
| `minCashOut` | 后端报价扣 1% 滑点 | `preview-sell` 返回 `cashOut` 后前端计算 | 否 |
| `userAddress` | 当前钱包地址 | 报价接口使用 | 否 |

## 节点认购

入口：

- UI：`ProjectDetail.vue -> handleNodePurchase()`
- Store：`executeProjectAction(projectId, 'subscribe_node', { nodeAmount })`
- 推断合约：`SeedXProject.subscribeNode(amount)`

参数：

| 参数 | 默认值 | 来源 | 用户是否可改 |
| --- | --- | --- | --- |
| `projectAddress` | 当前路由项目 | 后端项目列表/详情 | 否 |
| `nodeAmount` | `1` | 用户输入 `nodeInput` | 是 |
| `nodePrice` | 项目详情中的价格 | 后端项目详情或链上 `nodePrice()` | 否 |
| 授权金额 | `nodeAmount * nodePrice` | 后端返回，必要时前端链上补读 | 否 |

前端会校验剩余节点数和当前 USDT 余额。

## 质押买入

入口：

- UI：`ProjectDetail.vue -> handlePledgeLock()`
- Store：`executeProjectAction(projectId, 'pledge_buy', params)`
- 推断合约：`SeedXProject.pledgeBuy(pledgeToken, buyToken)`

参数：

| 参数 | 默认值 | 来源 | 用户是否可改 |
| --- | --- | --- | --- |
| `projectAddress` | 当前路由项目 | 后端项目列表/详情 | 否 |
| `pledgeToken` | `500` | 用户输入 `pledgeInput` | 是 |
| `buyToken` | `ceil(max(pledgeToken, pledgeToken / 0.79))` | 前端派生 | 否 |
| 自付比例 | 至少 20% | 后端 `preview-pledge` 返回 `selfPayPct` | 否 |
| 授权金额 | 后端返回 | `requiredApprovals` | 否 |

用户只能输入质押数量，买入数量由前端自动推导。

## 解质押

入口：

- UI：`components/launchpad/PledgeList.vue -> handleUnpledge()`
- Store：`executeProjectAction(projectAddress, 'unpledge', { tokenAmount })`
- 推断合约：`SeedXProject.unpledge(tokenAmount)`

参数：

| 参数 | 默认值 | 来源 | 用户是否可改 |
| --- | --- | --- | --- |
| `projectAddress` | 当前仓位项目 | 后端 portfolio positions | 否 |
| `tokenAmount` | 展开表单时填入当前 `pledgedAmount` | 用户输入或点击 MAX | 是 |
| 解锁成本 | 后端报价 | `preview-unpledge` 返回 | 否 |
| 授权金额 | 后端返回 | `requiredApprovals` | 否 |

前端限制 `tokenAmount > 0` 且不能超过已质押数量。

## 收益领取

入口：

- UI：`Portfolio.vue -> handleClaim()`
- Store：`executeProjectAction(position.projectAddress, action)`
- 推断合约：`claimFees()` / `claimTaxes()`

参数：

| action | 参数 | 来源 | 用户是否可改 |
| --- | --- | --- | --- |
| `claim_fees` | 无额外参数 | 当前 portfolio position | 否 |
| `claim_taxes` | 无额外参数 | 当前 portfolio position | 否 |

前端会遍历 `portfolio.positions`，只对 `claimableFeeStable > 0` 或 `claimableTaxStable > 0` 的项目发交易。

## 治理

入口：

- UI：`components/launchpad/GovernancePanel.vue`
- Store：`voteProposal()`、`tallyProposal()`、`executeProposal()`、`createOnChainProposal()`

### 创建提案

推断合约：`SeedXProject.createProposal(paramId, newValue)`

| 参数 | 默认值 | 来源 | 用户是否可改 |
| --- | --- | --- | --- |
| `projectId` | 当前项目或第一个可治理项目 | 路由/后端项目列表 | 是，治理大厅可选 |
| `paramId` | `1` | 用户选择 | 是 |
| `newValue` | 空字符串 | 用户填写 | 是 |

前端会在发交易前校验：

- 项目必须处于 `trading`。
- 当前用户必须有发起提案资格。
- 同一个参数不能已有未完成提案。
- 新值不能超过硬上限。
- 单次调整不能超过当前值的 20%。

治理参数 ID：

| paramId | 参数 |
| --- | --- |
| `1` | 买入手续费率 |
| `2` | 卖出手续费率 |
| `3` | 利润税率 |
| `4` | 手续费地板分配 bps |
| `5` | 手续费创作者分配 bps |
| `6` | 手续费平台分配 bps |
| `7` | 盈利税地板分配 bps |
| `8` | 盈利税创作者分配 bps |
| `9` | 盈利税平台分配 bps |
| `10` | 毕业后 LP 创作者分配 bps |
| `11` | 毕业后 LP 平台分配 bps |

### 投票、计票、执行

| action | 推断合约 | 参数 | 来源 |
| --- | --- | --- | --- |
| `vote` | `vote(proposalId, support)` | `proposalId`, `support` | 提案列表 + 用户点击 |
| `tally_votes` | `tallyVotes(proposalId)` | `proposalId` | 提案列表 |
| `execute_proposal` | `executeProposal(proposalId)` | `proposalId` | 提案列表 |

## 毕业流程

入口：

- UI：`ProjectDetail.vue -> handleGraduationAction()`
- Store：`executeProjectAction(projectId, action, params)`

| action | 推断合约 | 参数 | 默认值/来源 | 用户是否可改 |
| --- | --- | --- | --- | --- |
| `trigger_graduation` | `triggerGraduation()` | 无 | 当前项目地址 | 否 |
| `execute_graduation` | `executeGraduation(sqrtPriceX96)` | `sqrtPriceX96` | 根据 `currentPrice` 估算，fallback 为 `2^96` | 是 |
| `collect_and_distribute` | `collectAndDistribute()` | 无 | 当前项目地址 | 否 |

`sqrtPriceX96` 默认估算逻辑：

```text
sqrtPriceX96 = sqrt(currentPrice) * 2^96
```

如果没有有效价格，则使用：

```text
79228162514264337593543950336
```

## 测试网领水

入口：

- UI：`Portfolio.vue -> handleRefill()`
- Store：`refillFaucet()`
- 直接合约：`USDT.mint(walletAddress, amountWei)`

| 参数 | 默认值 | 来源 | 用户是否可改 |
| --- | --- | --- | --- |
| `to` | 当前钱包地址 | 钱包连接状态 | 否 |
| `amount` | `10000` | 前端固定值 | 否 |
| `amountWei` | `10000 * 10^18` | 前端 `movePointRight` | 否 |

## 自动授权 approve

所有需要稳定币授权的交易，前端都不会让用户手动填写 `approve` 参数。

| 参数 | 来源 | 默认/规则 |
| --- | --- | --- |
| `token` | 后端 `requiredApprovals.tokenAddress` | 无 |
| `spender` | 后端 `requiredApprovals.spender` | 无 |
| `amount` | 后端 `amountWei` 或 `amount` | `amountWei` 优先；否则按 18 decimals 转换 |
| `required` | 后端返回 | `false` 时跳过 |

前端会先读 `allowance(owner, spender)`，如果已有授权大于等于本次需要金额，就不会重复 approve。

## 只读链上调用

| 场景 | 合约方法 | 参数来源 |
| --- | --- | --- |
| USDT 余额 | `balanceOf(owner)` | 钱包地址 |
| 项目 Token 余额 | `balanceOf(owner)` | 项目地址 + 钱包地址 |
| 授权检查 | `allowance(owner, spender)` | 后端 approval + 钱包地址 |
| 节点价格补齐 | `nodePrice()` | 项目合约地址 |
| 交易预模拟 | `eth_call` | 后端返回的 calldata |

## 类型已定义但 UI 未接入的 action

以下 action 在 `apps/seedx/src/types/api.ts` 中定义，但当前前端没有 UI 调用入口：

| action | 推断合约 | 说明 |
| --- | --- | --- |
| `mark_launch_failed` | `markLaunchFailed()` | 节点期失败标记 |
| `claim_refund` | `claimRefund()` | 失败退款 |
| `lock_node` | `lockNode(amount)` | 锁定节点 |
| `claim_unlocked` | `claimUnlocked()` | 领取解锁 token |

## 需要后端确认的点

由于最终 calldata 由后端返回，以下内容需要结合后端实现或接口响应确认：

- 每个 action 到合约方法的精确映射。
- 人类可读金额到 wei 的转换是否全部在后端完成。
- `requiredApprovals` 的具体 token、spender、amount。
- `createProject` 是否还在后端补充了前端未传的参数。
- `execute_graduation` 是否只使用 `sqrtPriceX96`，还是后端兼容过旧的 tick 参数。
- `SeedXPlatformAddress` 是否以 `packages/web3/src/config.ts` 为准，还是以后端 public config 为准。
