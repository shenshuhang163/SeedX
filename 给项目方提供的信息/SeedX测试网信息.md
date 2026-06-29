## 网络

| 项       | 值                                                           |
| -------- | ------------------------------------------------------------ |
| Network  | BSC Testnet                                                  |
| chainId  | `97`                                                         |
| RPC      | `https://data-seed-prebsc-1-s1.binance.org:8545`             |
| Explorer | `https://testnet.bscscan.com/`                               |
| 编译器   | Solidity `0.8.24`, optimizer `true`, runs `0`, viaIR `true` |

## 合约地址

| 名称                        | 地址                                         | 说明                                    |
| --------------------------- | -------------------------------------------- | --------------------------------------- |
| usdtTest                    | `0xB6Bce3E48E8f0818680EfC80CBdBFBc15e620110` | 测试 USDT，18 decimals，开放 `mint`     |
| CurveTableRegistry          | `0xF2F3E945292488c901d3F9Ad21E6394EC8C40Dcc` | 曲线表注册表                            |
| Standard Debug CurveTable   | `0xF6A141f77390e36F697D955840CC937FF51f524B` | `standard-debug`，4 点调试曲线          |
| Standard Prod-Sim CurveTable | `0x44e66665D5ba73CB3DA2b814B39b02A415D7C4AB` | `standard-prod-sim`，513 点生产模拟曲线 |
| MockGraduationAdapter       | `0x5203c5e814985a1342fc6641797a2fa8fB4ebce4` | 测试网毕业迁移 mock adapter             |
| PancakeV3GraduationAdapter  | `0x589a00979A686685FDF725aE99C1dbC0cf36b32b` | 本次选用的真实 Pancake V3 adapter       |
| SeedXProject Implementation | `0x4d49Cd50c9aCc3f8D2E47F15B104dA0bBa35B919` | 项目 clone 实现合约，不直接作为项目使用 |
| PlatformMultisig            | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` | 平台收款与平台参数多签                  |
| SeedXPlatform               | `0x31d666d81Ce420cb8a30C00AF207bD17c7b08298` | 创建项目入口                            |
| Demo Project SDXT           | `0xdc72a19e5F866b51A86B8b0808Fd3d3Bc4dEC5E9` | 已完成 Pancake V3 毕业演练的测试项目    |

## 平台权限地址

| 参数 | 地址 | 说明 |
| ---- | ---- | ---- |
| `platformPayout` | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` | 平台收款和项目平台分润地址 |
| `platformAdmin` | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` | 平台档位和创建费管理地址 |

`platformAdmin` 和 `platformPayout` 当前都是 `PlatformMultisig` 合约地址，不是 EOA 钱包地址，没有私钥。测试网多签配置：

| 项 | 值 |
| ---- | ---- |
| signers | Owner、UserA、UserB |
| threshold | `2/3` |
| Owner | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |
| UserA | `0xb9020fFBb5AeA97483005Db9016A14DB5B255b8a` |
| UserB | `0x64321Ee59D40DC177d16481637a987539ed9B39D` |

测试平台参数修改时，需要用 signer 钱包调用 `PlatformMultisig.submit(target, value, data)` 提交交易，再由另一个 signer 调用 `PlatformMultisig.approve(txId)`；达到阈值后由多签合约执行目标调用。

## 测试网节点认购配置

| 参数 | 值 | 含义 |
| ---- | ---- | ---- |
| `maxNodePurchaseBps` | `10000` | 单地址最多可认购 100% 节点 |
| Demo 项目单地址上限 | `100` 个节点 | 默认 `nodeCount = 100` |
| 节点数量范围 | `100 / 100 / 200` | min / default / max |
| 节点价格范围 | `100 / 100 / 150 USDTTest` | min / default / max |

## 测试网时间配置

| 参数 | 秒数 | 含义 |
| ---- | ---- | ---- |
| `governanceVotingPeriod` | `300` | 提案投票期 5 分钟 |
| `governanceTimelock` | `60` | 提案通过后执行等待 1 分钟 |
| `graduationMinTradingDuration` | `600` | trading 后 10 分钟可触发毕业 |
| `graduationNotice` | `300` | 毕业公告期 5 分钟 |

## 测试用户地址

UserA

地址：0xb9020fFBb5AeA97483005Db9016A14DB5B255b8a

私钥：fe41a09901cbabbf6709dfd3018d3b8c3baa94170fee9972a91442e090a00478

UserB

地址：0x64321Ee59D40DC177d16481637a987539ed9B39D

私钥：c35151d35fe8978a9640e418ec93a93f061ca0fe9f85b02196838a662ae840ed

UserC

地址：0x2CF4E1a34c560E29158c654bEFb1F8D28E71529F

私钥：4c1579445157c8ee4bd495f56a42301528ed215c0136ae43dc6ae5e45184e05b

UserD

地址：0x010d050AFacc1C175Be3B28dA436BaD2AEF317c2

私钥：cbd7095dce80f7cc083ce964e4962d04c85156eb4532b383ccac56ab26cf3450
