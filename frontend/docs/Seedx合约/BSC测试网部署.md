## 合约部署参数

solc = 0.8.24
optimizer = true
runs = 0
viaIR = true

部署命令：

```bash
npm run deploy:bsc-testnet
```

部署输出文件：

```text
deployments/bsc-testnet.json
```

## 测试网测试

浏览器测试网：https://testnet.bscscan.com/

水龙头领取测试tBNB：https://www.bnbchain.org/en/testnet-faucet

测试网RPC：https://data-seed-prebsc-1-s1.binance.org:8545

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

## 特殊地址

合约部署Owner

地址：0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92

私钥：64495746c8e1bd144f7e4c3a0f09a3e98efc9aa13f1abcc1578dea96fc2ce474

## 测试网合约地址

| 合约/实例 | 地址 |
| --- | --- |
| usdtTest | `0xB6Bce3E48E8f0818680EfC80CBdBFBc15e620110` |
| CurveTableRegistry | `0xF2F3E945292488c901d3F9Ad21E6394EC8C40Dcc` |
| Standard Debug CurveTable | `0xF6A141f77390e36F697D955840CC937FF51f524B` |
| Standard Prod-Sim CurveTable | `0x44e66665D5ba73CB3DA2b814B39b02A415D7C4AB` |
| MockGraduationAdapter | `0x5203c5e814985a1342fc6641797a2fa8fB4ebce4` |
| PancakeV3GraduationAdapter | `0x589a00979A686685FDF725aE99C1dbC0cf36b32b` |
| SeedXProject Implementation | `0x4d49Cd50c9aCc3f8D2E47F15B104dA0bBa35B919` |
| PlatformMultisig | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` |
| SeedXPlatform | `0x31d666d81Ce420cb8a30C00AF207bD17c7b08298` |
| Demo Project SDXT | `0xdc72a19e5F866b51A86B8b0808Fd3d3Bc4dEC5E9` |

## 已配置平台参数

| 参数 | 值 |
| --- | --- |
| chainId | `97` |
| platformPayout | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` |
| platformAdmin | `0x8E37e50E95D2D2d7D1bb5337311E7b1F439B3651` |
| creationFee | `100 USDTTest` |
| scaleTier name | `standard-prod-sim` |
| scaleTier bytes32 | `0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c` |
| curveParamsHash | `0x35e72e143005101464557a5af37b52ce9902392d2a2ea4abf8ac65e4f97871ca` |
| fOpen | `0.001 USDTTest` |
| minNodeCount / defaultNodeCount / maxNodeCount | `100 / 100 / 200` |
| minNodePrice / defaultNodePrice / maxNodePrice | `100 / 100 / 150 USDTTest` |
| maxNodePurchaseBps | `10000`，即单地址最多可认购 100% 节点 |
| governanceVotingPeriod | `300` 秒，5 分钟 |
| governanceTimelock | `60` 秒，1 分钟 |
| graduationMinTradingDuration | `600` 秒，10 分钟 |
| graduationNotice | `300` 秒，5 分钟 |
| multisig signers | Owner, UserA, UserB |
| multisig threshold | `2/3` |

## 已创建 Demo Project

| 参数 | 值 |
| --- | --- |
| tokenName | `SeedX Demo Test` |
| tokenSymbol | `SDXT` |
| project | `0xdc72a19e5F866b51A86B8b0808Fd3d3Bc4dEC5E9` |
| issuer | `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |
| state | `Graduated` |
| nodeSaleDuration | `604800` 秒 |
| maxNodePurchaseBps | `10000`，当前默认 100 个节点时单地址最多可认购 `100` 个 |
| graduatedPoolId | `0x2cc81d089a87635f55e5133584ca22f4f3769ef9752995748463801534bf9818` |
| Pancake V3 LP NFT tokenId | `36188` |
| buyFeeRate | `20000`，即 2% |
| sellFeeRate | `20000`，即 2% |
| profitTaxRate | `100000`，即 10% |
| fee split | floor 70%, node 15%, issuer 7.5%, platform 7.5% |

## 已创建 Range Test Project

| 参数 | 值 |
| --- | --- |
| tokenName | `SeedX Range Test` |
| tokenSymbol | `R82538656` |
| project | `0x2b0d5E344D8Eace665D73303829D5E740113b116` |
| nodeCount | `150` |
| nodePrice | `125 USDTTest` |
| createProject tx | `0xa4d0e351033898c5ba7d59c617f4c00f341666b2772f22b63cb5e10ed5837944` |

## 关键交易哈希

| 操作 | 交易哈希 |
| --- | --- |
| 部署 usdtTest | `0x163e55b6cc6b0ba350f86cc12c6e9c07e6724ade28091608c823c874dab338ec` |
| 部署 CurveTableRegistry | `0x0cd190344e99885b27348cb2aabf28e2cfaaa4bd81472a152e5ec61742f5239a` |
| 部署 MockGraduationAdapter | `0x96803bdc192d8627d80598e8bcb444eaab7c55eaa3b4614d0d507691dc4e179c` |
| 部署 SeedXProject Implementation | `0x2a03705b8ed0c79ef1cec77cea5d4f15beeed992f7371a2f8bb4bf9c04cf28c3` |
| 部署 PlatformMultisig | `0x264b14b49ac05f7046991402e1ac391e2257a2b8da627f007c990315377d1e56` |
| 部署 SeedXPlatform | `0x1928872ff4c8bd39765a3ecb50a3e27b959a8046fa610e7de8724fbae24a640b` |
| 注册标准曲线 | `0x2fe105daee499da12f328cc0d7b67eb6987776ea329074e637775abe9a792928` |
| 多签提交 Scale Tier 配置 | `0x2abf75d7e29535b502d8db9a708d10dacb2bdfa0fdc22090b7f1a32ae90b585d` |
| 多签批准并执行 Scale Tier 配置 | `0x9bf4c66070741702922e9e4f56deada064871a3493402ec06298717efa4d89ad` |
| 创建 Demo Project SDXT | `0xe32bc301757f29cd7af4712518e01a97fad95f73029c0354409fa2e05a3b0314` |

## 测试币初始化

- Owner、UserA、UserB、UserC、UserD 均已 mint `1,000,000 USDTTest`。
- UserA、UserB、UserC、UserD 原生余额充足，脚本未重复转账。
