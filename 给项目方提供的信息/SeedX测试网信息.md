# SeedX 测试网信息（历史归档）

> **历史资料，禁止用于 2026-08-18 合约发布。** 本文仅记录旧 BSC 测试网部署。当前合约版本尚处于 predeployment，已经删除普通交易数量上限，并新增 30,000 stable 固定节点募集、`maxNodesPerAddress`、优化 CurveTable 和平台收益聚合领取。新版本请以 [`../docs/SeedX_Contract_Handoff_20260818.md`](../docs/SeedX_Contract_Handoff_20260818.md) 与根 `abi/` 为准；在重新部署并生成新 manifest 前，不得复用本文地址、曲线或旧 ABI。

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

本轮 source bundle hash：`0x263609570a3c74040cae2a18184c3851de4104c5077ae9e9724af76750cf355f`。前后端必须整套切换下列地址和 handoff 中的 ABI，不能与 2026-07-14 旧部署混用。

| 名称                        | 地址                                         | 说明                                    |
| --------------------------- | -------------------------------------------- | --------------------------------------- |
| usdtTest                    | `0x4d4d433Ca851f147A95350aF1c9bC05d3253fBff` | 测试 USDT，18 decimals，开放 `mint`     |
| CurveTableRegistry          | `0x44491cbCb4B8C886906dA02f652B8b3e098e1f98` | 可信曲线工厂与注册表                    |
| Standard Debug CurveTable   | `0x7B4d8BFc3c16A7c0C144b650A839bC66181D0094` | `standard-debug`，5 点调试曲线          |
| Standard Prod-Sim CurveTable | `0x465352E31032e54fe4203FBe59ab83B2ca34d299` | `standard-prod-sim`，513 点生产模拟曲线 |
| PancakeInfinityCLGraduationAdapter | `0x91B788BB29d2FA4Aaa008352B08eDfb6165A578D` | Platform 构造时创建并永久固定的唯一 adapter |
| SeedXInfinityHook           | `0x410cfE9fBe1f29280EdFD46320106e477D6630a3` | 永久拒绝减少流动性 |
| Pancake Infinity CLPositionManager | `0x77DedB52EC6260daC4011313DBEE09616d30d122` | Pancake 官方测试网合约 |
| Pancake Infinity CLPoolManager | `0x36A12c70c9Cf64f24E89ee132BF93Df2DCD199d4` | Pancake 官方测试网合约 |
| Pancake Infinity Permit2 | `0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768` | Pancake 官方测试网授权合约 |
| SeedXProjectRules           | `0xD5D1ECc29D94697ac9CbbfcbE7120CebC066f10d` | Project 链接规则、不变式与毕业精确转账库 |
| SeedXProject Implementation | `0x31D3B0366A03BC0D96F20eDA9a31933bD710B3A8` | 项目 clone 实现合约，不直接作为项目使用 |
| PlatformMultisig            | `0xDb11Ba2E85dbfcD00d57c6790eb38540E4E6F5f2` | 创建费管理与平台收款多签                |
| SeedXPlatform               | `0x4810c17427eE96ef030824Cb913677159FA3d840` | 创建项目入口                            |
| Demo Project SDXT           | `0x7191C6bA87985AA63C0f215613C6E8995649236f` | SX-007 修复版完整闭环项目               |

## 平台权限地址

| 参数 | 地址 | 说明 |
| ---- | ---- | ---- |
| `platformPayout` | `0xDb11Ba2E85dbfcD00d57c6790eb38540E4E6F5f2` | 平台收款和项目平台分润地址 |
| `platformAdmin` | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` | 非资金档位配置管理员 |
| `creationFeeAdmin` | `0xDb11Ba2E85dbfcD00d57c6790eb38540E4E6F5f2` | 项目创建费管理员 |

`platformAdmin` 是 Owner EOA，直接调用 `setScaleTier()`。`creationFeeAdmin` 和 `platformPayout` 是 PlatformMultisig。测试网多签配置：

| 项 | 值 |
| ---- | ---- |
| signers | Owner、UserA、UserB |
| threshold | `2/3` |
| Owner | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |
| UserA | `0xb9020fFBb5AeA97483005Db9016A14DB5B255b8a` |
| UserB | `0x64321Ee59D40DC177d16481637a987539ed9B39D` |

Scale Tier 等非资金参数由 `platformAdmin` 直接修改；只有创建费修改走 PlatformMultisig 的 `submit/approve`。

Curve 只能使用 `CurveTableRegistry` 工厂创建并登记的具体实现；毕业 Adapter 由 Platform 构造时创建并永久固定。Project 创建时固化两者的 runtime codehash，关键调用前复核。Platform 管理配置不增加 Timelock，此残余风险已由平台方接受；Project 自身治理 Timelock 保持不变。

## SX-007 真实毕业验收

| 项 | 值 |
| ---- | ---- |
| Demo 状态 | `Graduated` |
| Infinity poolId | `0x5ab608c7254a0afe420aa5c3c39f9864dd96067a91a0df3dfb19ad4ab736d118` |
| Position tokenId | `1924` |
| LP NFT owner | `0x91B788BB29d2FA4Aaa008352B08eDfb6165A578D`（固定 Adapter） |
| 双向 Swap | Token→USDTTest、USDTTest→Token 均已上链成功 |
| LP 手续费归集 | 已完成并保持供应分类不变式 |
| 临时授权 | Project→Adapter、Adapter→Permit2、Permit2→PositionManager 均为 `0` |

完整链上证据以 `deployments/bsc-testnet.json.graduationVerification` 为准。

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
