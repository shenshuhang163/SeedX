# SeedX 测试网信息

## DAPP

http://47.236.43.234/

管理后台

http://47.236.43.234/admin/#/auth/login

## 网络

| 项       | 值                                                           |
| -------- | ------------------------------------------------------------ |
| Network  | BSC Testnet                                                  |
| chainId  | `97`                                                         |
| RPC      | `https://data-seed-prebsc-1-s1.binance.org:8545`             |
| Explorer | `https://testnet.bscscan.com/`                               |
| 编译器   | Solidity `0.8.24`, optimizer `true`, runs `0`, viaIR `true`, EVM `paris` |

## 合约地址

| 名称                        | 地址                                         | 说明                                    |
| --------------------------- | -------------------------------------------- | --------------------------------------- |
| usdtTest                    | `0x6c76a01c3a8933ac76582f7687449F37a5905a89` | 测试 USDT，18 decimals，开放 `mint`     |
| CurveTableRegistry          | `0x398A9324B2a3CB66359B59B73cCec04F44bE0CF6` | 曲线表注册表                            |
| Standard Debug CurveTable   | `0x48250317aD80A550cf44389A05C9F30AABa42DeD` | `standard-debug`，5 点调试曲线          |
| Standard Prod-Sim CurveTable | `0xB23AD928BDEAb476930E7f7c5693eC6A1D244807` | `standard-prod-sim`，513 点生产模拟曲线 |
| PancakeInfinityCLGraduationAdapter | `0xaf726008f6ec704DA2613b25efc9a75426E660BE` | 唯一毕业迁移 adapter |
| SeedXInfinityHook           | `0x150FF0AC20866C0CCeDE4c9F7D01a3Aa3D86192d` | 永久拒绝减少流动性 |
| Pancake Infinity CLPositionManager | `0x77DedB52EC6260daC4011313DBEE09616d30d122` | Pancake 官方测试网合约 |
| Pancake Infinity CLPoolManager | `0x36A12c70c9Cf64f24E89ee132BF93Df2DCD199d4` | Pancake 官方测试网合约 |
| Pancake Infinity Permit2 | `0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768` | Pancake 官方测试网授权合约 |
| SeedXProjectRules           | `0xe85A5f7E30c364F3f3c5C3229f3B12b767C2Ed4D` | Project 链接规则与不变式库              |
| SeedXProject Implementation | `0x47bb01FB0dCEDC0F2deadFc8dA948993e0Ee2478` | 项目 clone 实现合约，不直接作为项目使用 |
| PlatformMultisig            | `0x9Bac14DBB46ac9406d49e1d1DaaE86F891EdB255` | 创建费管理与平台收款多签                |
| SeedXPlatform               | `0x737366ABEc8C6440426cfAa9e9aF61aD7c400D89` | 创建项目入口                            |
| Demo Project SDXT           | `0x8b215AB0E58A6c1E396da1E63332d230c18c651f` | 审计修复版完整流程项目                  |

## 平台权限地址

| 参数 | 地址 | 说明 |
| ---- | ---- | ---- |
| `platformPayout` | `0x9Bac14DBB46ac9406d49e1d1DaaE86F891EdB255` | 平台收款和项目平台分润地址 |
| `platformAdmin` | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` | 非资金档位配置管理员 |
| `creationFeeAdmin` | `0x9Bac14DBB46ac9406d49e1d1DaaE86F891EdB255` | 项目创建费管理员 |

`platformAdmin` 是 Owner EOA，直接调用 `setScaleTier()`。`creationFeeAdmin` 和 `platformPayout` 是 PlatformMultisig。测试网多签配置：

| 项 | 值 |
| ---- | ---- |
| signers | Owner、UserA、UserB |
| threshold | `2/3` |
| Owner | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |
| UserA | `0xb9020fFBb5AeA97483005Db9016A14DB5B255b8a` |
| UserB | `0x64321Ee59D40DC177d16481637a987539ed9B39D` |

Scale Tier 等非资金参数由 `platformAdmin` 直接修改；只有创建费修改走 PlatformMultisig 的 `submit/approve`。

## 测试网节点认购配置

| 参数 | 值 | 含义 |
| ---- | ---- | ---- |
| `maxNodePurchaseBps` | `10000` | 单地址最多可认购 100% 节点 |
| `nodeSaleDuration` | `604800` | 节点预售 7 天 |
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

UserA（拥有管理后台权限）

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
