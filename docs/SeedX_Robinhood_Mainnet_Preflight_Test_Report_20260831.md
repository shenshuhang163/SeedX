# SeedX Robinhood Chain 主网上线前验证报告

> 日期：`2026-08-31`（Asia/Shanghai）
> 合约源码基线：`main@1bb2497f1b05e150a632b80aa40c5ab20a16bc20`
> 目标网络：Robinhood Chain Mainnet，Chain ID `4663`
> 本轮性质：主网部署前只读检查、主网 fork 演练和本地测试；**未签名、未广播任何 Robinhood 主网交易**

## 1. 结论

合约、部署工具和 Robinhood 主网 fork 核心动态链路均已通过本轮门禁。当前不能把结果表述为“主网已部署”或“生产已激活”：发布工具尚未提交、推送并合并到干净的 `origin/main`，正式部署后的双 RPC verifier、Blockscout 八合约源码验证、最终 integration config 和 handoff ZIP 也尚无对象可执行。

发布采用两道门：

1. **初始部署广播 Gate A**：当前技术证据通过；仍须先合并发布工具到 `main`，再在广播前动态复核 commit、工作树、nonce、地址、依赖、余额和逐笔 Gas，并由用户另行授权签名广播。
2. **前后端生产激活 Gate B**：保持 `NO-GO`；只有正式部署完成且双 RPC verifier、Blockscout、integration config、最终 handoff ZIP 全部通过后才能开放写入口。

## 2. 冻结承诺

| 项目 | 值 |
|---|---|
| Tier name | `robinhood-uniswap-v4-production` |
| Tier key | `0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922` |
| Tier key derivation | `keccak256(UTF8("robinhood-uniswap-v4-production"))` |
| Source bundle | `0x01982a11831599cf680b715e4ca2ddd8e0df9a1ccf581265107c0931c4d1bc27` |
| Release tooling | `0xf5133fd2c2ad728b8078cf3e669b742b36b754f354db512a78faa7e907305f2b` |
| Config commitment | `0x686ca11178ab7d92568cb73bed9f9040fe1f7b60a0ada4f60d2e8136ed3b7f13` |
| Fork harness | `0xfa0c4c723c3a91480672fa58b6d63949e89a8e7d4a3aff53ffa0a92e18b9e3cd` |
| Curve paramsHash | `0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a` |
| Curve pointsHash | `0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62` |
| Curve points | `513` |

这里的 Tier key 是链上 `mapping(bytes32 => ...)` 和 `createProject()` 使用的稳定标识，不是私钥，也不具备签名或控制账户的能力。

## 3. 自动化回归和发布检查

| 检查 | 结果 |
|---|---|
| 完整 Hardhat suite | `354 passing` |
| Robinhood release scoped suite | `49 passing`；已包含在上述 354 项内 |
| 编译 | `solc 0.8.24`、`viaIR=true`、optimizer `runs=0`、`evmVersion=paris` |
| Production dependency audit | `0 vulnerabilities` |
| Development toolchain audit | `20 low / 6 moderate / 16 high / 0 critical / 42 total`，非部署 bytecode 阻断项 |
| Release static check | PASS |
| SeedXProject artifact runtime | `23,878 bytes`，距 EIP-170 上限 `698 bytes` |
| PlatformMultisig ABI | root/frontend/backend 均与当前 51 项 artifact 完全一致 |
| Solidity diff | `contracts/` 相对 `HEAD` 无改动 |
| Caller restriction scan | 业务入口没有 `tx.origin` 或 caller `code.length` 限制；现有 `code.length` 均用于依赖/目标合约有效性检查 |

开发依赖的 audit 结果已单独记录，没有执行会扩大差异或改变编译结果的 `npm audit fix --force`。

## 4. Robinhood 主网 fork 全生命周期

### 4.1 证据绑定

| 项目 | 值 |
|---|---|
| Fork block | `50,411,345` |
| 部署/配置交易 | `25` |
| 生命周期交易 | `46` |
| 合计交易 | `71` |
| 部署 Gas used | `49,020,743` |
| 生命周期 Gas used | `32,847,368` |
| 总 Gas used | `81,868,111` |
| Fork report SHA-256 | `f7704cabe2bf453b245fc576c1f69e3194250d484081488705f294352533c5f5` |
| Companion manifest SHA-256 | `0457a8abe03de603cb3c99d5067745aab5a9dd63025361f22c81bcb296398da1` |

报告内部记录的 companion manifest SHA-256 与实际文件原始字节完全一致，source/release/config/harness 四项承诺也与当前工作树一致。

### 4.2 动态覆盖

- 部署 8 个正式合约、创建和写入 513 点曲线、PlatformMultisig 2/3 smoke、三项 Tier policy；
- 使用 Robinhood 官方 USDG 创建项目，`100 USDG` 创建费自动进入领导收款地址；
- 150 节点分两笔满售，进入 Trading；
- buy、sell、3%/5% fee、20% 盈利税及 60/20/10/10 初始分配；
- pledgeBuy、部分 unpledge、毕业时剩余质押销毁；
- post-sale `lockNode`、30 天 cliff、365 天完全领取；
- issuer、节点和平台 fee/tax 领取；
- PlatformMultisig 自动转发本次新增 USDG，预先误转的 `7 USDG` 不混入，并由 2/3 手工转出；
- 7 天治理投票、24 小时 timelock 和执行；
- 180 天交易期、30 天成交窗口、7 天公告和不可逆毕业；
- 官方 Uniswap v4 position、Token→USDG、USDG→Token 双向交易；
- LP fee 收集、项目 Token fee burn、USDG 50/25/25 派生分配及平台份额转发。

关键 fork 交易：

| 场景 | 交易哈希 |
|---|---|
| Graduation | `0x27279b94c9c9cf45b40f492ca5a6ed0c1de269f07cd58c8970805b210a1fe6dc` |
| Token→USDG | `0x64960ed7d8a0817ea4d143f81c0cc6cef02dc5bfd2159d1782f274b3b093ad8e` |
| USDG→Token | `0x467b8896bb649439a2f4d3216a5a0445c0f11ec10ffde9c17e2260f61a3024ec` |
| LP collect/distribute | `0x5e0a9bbe8383bf3ca0a7660be2e56033ed88459f9cd89b8f15b3ecec44e84f14` |

最终不变量：Project=`Graduated`；`reserveCash`、`floorPool`、`totalPledgeDebt`、`supplyPledged`、PlatformMultisig USDG、平台待领取 fee/tax 均为 `0`；`totalSupply == classifiedSupply`；完全 vest 后 `claimed == totalLocked`；两次 Router 交易后 ERC-20/Permit2 allowance 均归零。

### 4.3 UniversalRouter 兼容修正

Robinhood 官方 `0x8876...0904` 是 UniversalRouter `v2.1.1`。其 V4 单跳输入必须使用：

```text
tuple(tuple(address,address,uint24,int24,address),bool,uint128,uint128,uint256,bytes)
```

比 Sepolia 旧 helper 多 `uint256 minHopPriceX36`。本发布传 `0` 关闭额外逐跳价格下限，但继续用 Quoter 和 `amountOutMinimum` 做总交易滑点保护。5 字段编码会出现“报价成功、Router 交易回滚”，现已通过真实 Robinhood fork 双向交易排除。

## 5. 负向和调用者证据分层

Robinhood fork 报告只声明其实际执行的动态场景。以下边界由同一源码的完整 unit/integration suite 或已有 live 证据验证，不冒充 fork 交易：

| 场景 | 证据层 |
|---|---|
| 节点停售、失败标记、稳定币/Alt Token 退款 | Hardhat unit/integration |
| 节点认购重入、回滚、重复调用 | Hardhat adversarial tests |
| 治理越权、无效参数、20% 幅度、timelock、一次性执行 | Hardhat governance boundary tests |
| 零领取、重复领取、批量部分失败、转发失败回滚重试 | Hardhat accounting/Multisig integration tests |
| Multisig 未达阈值、重复执行、目标失败、重入 | Hardhat adversarial tests |
| 第三方非协议 position 的 Hook 放行语义 | UniswapV4 adapter unit test；未伪报为 Robinhood fork 真实第三方钱包 add/remove |
| 普通 EOA、EIP-7702、ContractCaller 六个业务入口 | Sepolia live 三类 actor、18 笔交易证据 |

积分、推荐、三级团队、Bridge、Safe/ERC-1271 登录不在 SeedX Solidity 状态和入口中，属于前后端/外部协议验收。本报告中的 `N/A` 只表示“不属于合约测试”，不表示对应产品功能已通过。

## 6. 双 RPC dry-run 与确定性地址

主、备用 RPC 分别独立只读生成计划；仅剔除必然不同的 `generatedAt` 和 `deployer.startBlock` 后，两份完整 JSON 的 SHA-256 均为：

```text
5c141554e61e85d7f596aa08469432e50635766675353729fbc2e84eac7db6a3
```

两端均读取 deployer `latest/pending nonce = 3/3`，得到相同 config commitment、Tier、依赖、部署 calldata、Hook salt 和预测地址：

| 合约 | nonce-3 计划地址 |
|---|---|
| CurveTableRegistry | `0x88653aF9cA5Eb099C56c3C2Aa9Bb3a5f509BB329` |
| SeedXProjectRules | `0xA6DA876fFDdaFe568F9368B024b6de4dFB3F76F1` |
| SeedXProject implementation | `0x68b72f27feD6B66c2EF251212553ACC145AAd83c` |
| PlatformMultisig | `0x9a0f377e38Bb28c57470E54029417c876AfE137d` |
| SeedXPlatform | `0x91D07C564F2576cf2cAb6AfC24C2992224150FeA` |
| UniswapV4GraduationAdapter | `0xaD14404b05844EF716477d52B8c1793c16C5a408` |
| Production ChunkedCurveTable | `0xD24C48030Fd52a165D5791547425E08Ff677088E` |
| SeedXUniswapV4Hook | `0xDcebD292B5C2F86Dd4050bb764f1F9E429126200` |

上述地址仅在 deployer nonce 保持 `3` 且发布文件承诺不变时成立。广播前任何 nonce 或文件变化都会使计划失效，必须重新生成，不能继续使用旧地址。

## 7. Live Gas/余额门禁

两个已冻结 endpoint fingerprint 都在 live Robinhood 主网上独立通过：

| 项目 | Primary | Backup |
|---|---:|---:|
| 观测 block | `50,419,884` | `50,420,014` |
| Fee cap | `0.460136 gwei` | `0.444728 gwei` |
| Gate | PASS | PASS |

Primary 的较高 fee cap 下：

- deployer 当前 `0.037989064166 ETH`，门槛 `0.03 ETH`；
- 三名 signer 当前均为 `0.001 ETH`；每名任意 2/3 备用预算门槛约 `0.000928589441864 ETH`；
- 三名 signer 全部达标，保证任意两名可执行，但余额余量只有约 `0.000071410558136 ETH`，主网 Gas 上升时可能翻转为失败。

因此本快照不能替代广播时门禁。正式脚本仍必须逐笔使用 live RPC/Nitro 估算，取 RPC 与 Nitro 的较大值、增加 25% buffer，并在每笔签名前检查余额和固定 fee fields；不允许使用 Hardhat fallback 作为主网证据。

## 8. P0-06～P0-13 状态

| P0 | 当前状态 | 说明 |
|---|---|---|
| P0-06 | PASS（工具/演练） | checkpoint、resume、nonce、receipt 恢复、主网/分叉隔离和 22 项测试通过；正式执行仍需干净 main |
| P0-07 | PASS（工具/fork）；POST-DEPLOY PENDING | fork verifier 已核对 25 笔交易、runtime、角色、曲线和配置；正式主/备报告只能部署后生成 |
| P0-08 | PASS（计划/演练）；POST-DEPLOY PENDING | 8 合约 FQN、constructor、library link、CREATE/CREATE2 计划测试通过；Blockscout Exact Match 只能部署后提交 |
| P0-09 | PASS（A/B/C 分层） | Robinhood fork 动态核心链路通过；负向边界由完整 354 项 suite；EIP-7702 由 Sepolia 18 笔 live 证据；应用层 N/A 单列 |
| P0-10 | PASS（当前快照）；RECHECK REQUIRED | 主备 live Gas/余额均通过；广播时必须逐笔重估 |
| P0-11 | PASS | production audit 阻断、development audit 独立非阻断 |
| P0-12 | PASS（当前快照）；RECHECK REQUIRED | nonce `3/3`、双端计划一致、预测地址和 Hook salt 冻结；广播前动态重锁 |
| P0-13 | PASS | root/frontend/backend PlatformMultisig ABI 与 51 项 artifact 一致 |

## 9. 尚未执行和下一道门

- 未使用部署者或 signer 私钥；
- 未签名、未发送 Robinhood 主网交易；
- 未创建主网真实 Project；
- 未生成正式 `deployments/robinhood-mainnet.json`；
- 未生成正式 primary/backup verifier 报告；
- 未向 Blockscout 提交部署后源码验证；
- 未生成 `PRODUCTION_DEPLOYMENT_VERIFIED` integration config；
- 未生成最终 handoff ZIP。

下一步必须先把本轮发布工具和文档精确提交、推送并合并到 `main`，从刚 fetch 的干净 `main` 重新确认四项承诺、双端 nonce、依赖和余额。用户另行明确授权后才进入真实部署；部署完成后再关闭 Gate B。

## 10. 官方依据

- Robinhood Chain 网络、Chain ID `4663` 和 ETH Gas：[Connecting to Robinhood Chain](https://docs.robinhood.com/chain/connecting/)
- Robinhood 官方 USDG/WETH：[Robinhood Chain Token Contracts](https://docs.robinhood.com/chain/contracts/)
- Uniswap chain `4663` 官方部署地址：[Uniswap v4 Deployments](https://developers.uniswap.org/docs/protocols/v4/deployments)
- Robinhood UniversalRouter 部署 commit：[Uniswap deployments/4663.md](https://github.com/Uniswap/contracts/blob/main/deployments/4663.md)
- V4 六字段 `ExactInputSingleParams`：[IV4Router.sol](https://github.com/Uniswap/v4-periphery/blob/main/src/interfaces/IV4Router.sol)
