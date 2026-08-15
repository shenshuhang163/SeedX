# SeedX Ethereum Sepolia 测试网对接说明

本交接包对应 Ethereum Sepolia 的完整 SeedX 合约环境，并包含毕业后迁移到官方 Uniswap v4 的链上验证证据。跨链桥由前后端通过 Relay 测试网实现，不部署 SeedX Bridge 合约；不要把本包中的 Sepolia 测试账户用于任何主网资产。

> 发布状态：新版已于 2026-08-15 完成全量部署、毕业闭环和只读链上验证。`protocolVersion=seedx_sepolia_20260812_9a943e14`，`sourceBundleHash=0x9a943e1468b40865462601051e3f33517ee675735b7af95b9063403feec7b484`，`deploymentStartBlock=11493045`。前后端切换必须从本次 handoff 的 `deployments/sepolia.json` 读取地址和交易证据，不得复用旧部署记录。

## 数据源

- `deployments/sepolia.json`：真实 Sepolia 部署地址、参数、交易回执和毕业验证证据的唯一机器可读数据源。
- `deployments/sepolia.json`中的 `accounts`：测试账户的公开标签与地址，不含私钥。
- `abi/`：由同一源码和编译产物导出的前后端 ABI。
- `config/sepolia-integration.json`：构建脚本根据真实部署记录生成的应用侧配置样例。
- `.env.sepolia.example`：RPC 配置样例，不包含私钥。

不要从文档中复制合约地址。前后端必须在运行时读取 `deployments/sepolia.json`：

- 平台：`contracts.seedXPlatform`
- Curve Table Registry：`contracts.curveTableRegistry`
- finalized 513 点生产曲线：`contracts.curveTable`（使用 `abi/ChunkedCurveTable.json`）
- 6 位测试稳定币：`contracts.usdGTest`
- 节点销售项目：`contracts.demoNodeSaleProjectSXSN`
- 毕业项目：`contracts.demoGraduationProjectSXSG`
- Uniswap v4 适配器：`contracts.uniswapV4GraduationAdapter`
- SeedX Hook：`contracts.seedXUniswapV4Hook`
- 官方 Uniswap v4 依赖：`officialUniswapV4.*`

曲线和 Tier 参数同样以部署文件为机器可读真相源：

- 曲线模型：`params.curveModel`
- 曲线点数与生产标记：`params.curvePointCount`、`params.curveProductionTable`
- 曲线承诺：`params.curveParamsHash`、`params.curvePointsHash`
- 曲线完整参数：`params.curveParameters`
- 测试交易限制与时间参数：`params.maxSingleTradeBps`、`params.timeConfig`

## 环境

```bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
export SEPOLIA_RPC=https://your-sepolia-rpc.example
```

Node 版本固定在 `.nvmrc`。验证脚本为只读调用，不需要把私钥写入环境变量。

## 验证

```bash
npm test
npm run build
node scripts/check-release.js
npm run verify:sepolia
```

上述测试、构建、发布检查和 `verify:sepolia` 共同检查：

- 当前源码哈希与真实部署记录一致；
- 从确定性生成器重新生成生产曲线，校验 `paramsHash`、`pointsHash`、513 点、`finalized=true`、`productionTable=true`；
- 校验 `P(30M)=0.001`、`P(60M)=0.002`、`P(300M)=0.01` 和 main 外推 `P(600M)=0.02`（按 6 位 `USDGTest` 最小单位）；
- Platform Tier 与 Project 创建时固化的 `maxSingleTradeBps`、节点销售期和 vesting 参数一致；
- 官方 Uniswap v4 地址和链上 runtime code hash 一致；
- Platform、Adapter、Hook、Curve 和 Project 依赖关系一致；
- 已创建并锁定非零流动性的 LP NFT；
- 双向 Universal Router Swap 已成功；
- 毕业授权和 Swap 授权均已归零；
- LP 费用已分配、Token 费用已销毁；
- Owner/UserA/PlatformMultisig 的 LP 稳定币分配分别严格对应 creator/node/platform 部分，且 UserA 已真实调用 `claimFees()` 到账；
- 协议 LP 仓位移除操作被 Hook 拒绝；
- 非 issuer 发起毕业被 `Unauthorized` 拒绝、issuer 发起成功、notice 后非 issuer 完成毕业；
- 关键部署、毕业和 Swap 交易回执均成功。

## 生产曲线与 Sepolia commitment

Sepolia 使用与计划生产部署相同的 `seedx-absolute-endpoint-normalized-tanh-v1` 曲线模型，不是先前由 5 个手写控制点线性加密得到的 debug 曲线。链上表仍以分段线性方式逼近确定的数学函数：flat 至 `x1=30,000,000`；在 `x1` 至 `x2=60,000,000` 使用端点归一化 tanh shoulder；之后使用零截距线性 main，固定 `S_ref=300,000,000`、`P_ref=0.01`。完整公式和参数见 `docs/SeedX_Sepolia_Contract_Changes_20260812.md`。

对于 18 位项目 Token 和 Sepolia 6 位稳定币，canonical commitment 为：

```text
curveModel = seedx-absolute-endpoint-normalized-tanh-v1
pointCount = 513
paramsHash = 0xbd23b22ade5f31641d915eb93fc53a8aa8b6f0e8b8d129bcd2c126f27b7b0fa5
pointsHash = 0x93ac31994dc4f06bfb771adad1c31638b80e6148666b0e144b2ce754ffd1258b
```

稳定币精度变化时必须按实际 `stableUnit` 重新生成整数点和两个 hash；不得把 6 位 Sepolia commitment 直接用于不同精度的生产稳定币。

## 前后端对接边界

- 测试稳定币是 `USDGTest`，本次部署精度为 6；应用必须从 `SeedXPlatform.stableDecimals()`、`stableUnit()` 或部署配置读取精度，再调用 `parseUnits`，不得把 6 写死为协议常量。
- 项目代币精度为 18。
- Sepolia 使用 `productionTable=true` 的 finalized 513 点生产曲线，同时在独立环境 Tier 使用 `maxSingleTradeBps=10000` sentinel，关闭普通买入、普通卖出和质押加仓的交易前总供应量比例上限（不是 100% 上限）。曲线类型与交易限制相互独立，不存在生产曲线必须 ≤500 bps 的规则。稳定币 `minSingleBuy` / `maxSingleBuy`、余额与授权、曲线报价、滑点、储备覆盖、质押 20% 自付比例、70% 总质押率及其他交易条件仍生效。生产运营默认值为 `100`（1%）；Sepolia 的 `10000` 只用于加速测试。
- `nodeSaleDuration` 是 Platform 管理员维护的 Tier 参数，Sepolia 为 7 天；Issuer 创建项目时不能覆盖。Project 初始化时固化为 `nodeSaleDeadline`，后续 Tier 更新不追溯。创建页只读展示 Tier duration，详情页和后端状态判断读取 Project deadline。
- 节点释放为 120 秒 cliff、1200 秒总周期；这些是 Sepolia 加速参数，不是生产参数。
- 质押聚合状态通过 `pledgePosition(address)`读取；节点手续费与盈利税通过 `claimableFees(address)`、`claimableTaxes(address)`读取，不再依赖内部 accumulator/debt getter。
- 每个 Project 已固化的单笔上限和节点释放时长通过 `tradeAndVestingConfig()`读取；`SeedXPlatform.scaleTiers(scaleTier)`仅代表当前 Tier 默认值，Tier 后续更新不追溯旧 Project。
- `triggerGraduation()` 仅允许 Project 创建时固化的 issuer 调用。前端操作条件必须包含 `connectedWallet == issuer`；后端交易构造必须把认证钱包与链上 `issuer()` 比对。非 issuer 调用由合约以 `Unauthorized` 拒绝。
- `executeGraduation()` 在 notice 到期后保持 permissionless；前后端只检查状态和时间，不得增加 issuer 限制。Sepolia 验收由 issuer 发起、另一账户执行并保留两笔回执。
- 毕业前交易调用 `SeedXProject`；毕业后 Swap 通过官方 Universal Router。
- Permit2、Universal Router、StateView 和 Quoter 地址从 `officialUniswapV4`读取。
- `graduationVerification.poolId`和 `poolKey`是毕业池的权威标识。
- `graduationVerification.tokenId`对应由 Adapter 永久持有的 Uniswap v4 LP NFT。

## 当前前后端对接状态

新部署已通过验证，前后端必须切换到最终 `deployments/sepolia.json` 中记录的 `protocolVersion`，不得根据日期或旧 source hash 手工拼接：

- 后端从 `deployments/sepolia.json`读取协议版本、源码哈希、部署区块、合约地址和 Uniswap v4 依赖，并在启动诊断中校验链上状态。
- 前端校验同一协议版本和源码哈希，使用 Sepolia chain ID `11155111`、6 位 `USDGTest` 和 Uniswap v4 展示。
- 后端 `/api/config/public`继续作为前端运行时单一真相源；不要把生成配置中的地址重复手写到多个源码文件。

ABI 与调用逻辑必须同时完成以下同步：

- 从同一次编译产物同步 `abi/`、`backend/chainabi/abi/`、`frontend/packages/web3/src/abi/`。`SeedXPlatform.scaleTiers` / `setScaleTier` 必须使用包含 `maxSingleTradeBps`、`nodeSaleDuration` 和 vesting 字段的新字段顺序，不能继续按旧 19 字段返回值解码或打包。
- `SeedXProject` ABI 必须包含 `tradeAndVestingConfig()` 与 `Unauthorized` error；Curve 地址使用 `ChunkedCurveTable` ABI。
- 后端创建预览和创建参数校验必须删除 `tenXSupply = 10 * openingSupply` 以及“该点价格等于 `10 * F_open`”断言。2x/10x 分别是固定 `x2=60,000,000` 和 `S_ref=300,000,000` 处的价格锚点；预览应从实际 `S_open` 对 CurveTable 积分，展示到固定锚点所需资金。
- 前端不得只以 `ProjectState == Trading` 启用毕业发起按钮；后端也不得仅做状态预检。trigger 使用 issuer gating，execute 保持 permissionless。

运行 Sepolia 全功能环境时，后端配置至少需要满足：

- `chain_id=11155111`；
- `chain_deployment_file=sepolia.json`；
- `chain_graduation_enabled=true`；
- `chain_bridge_enabled=true`；
- `bridge_mode=testnet`。

完整部署地址和功能开关样例见 `config/sepolia-integration.json`。生产部署仍需通过密钥管理系统或部署平台提供 RPC、数据库和其他运行时配置。

## Bridge 范围

本仓库中的跨链桥是前后端 Relay 集成，不是 Solidity Bridge 合约。Sepolia 测试 Profile 使用方案 1：

- Sepolia native ETH → Base Sepolia native ETH；
- Base Sepolia native ETH → Sepolia native ETH；
- Relay API 使用 testnet mode；
- 报价、待签名交易、sender、recipient、chain ID、金额和状态 endpoint 必须由后端及签名端共同校验。

`USDGTest`仅用于 SeedX 合约业务与毕业池测试，不作为上述测试网 Bridge 路由资产。合约测试总数以本次 handoff 的实际测试输出为准，`verify:sepolia`验证 SeedX 链上逻辑；Bridge 流程由后端测试、前端签名校验和可选 Relay live test 单独验证。

## 私钥与发布约束

- handoff ZIP 必须为 keyless 包，不得包含 `deployments/sepolia-test-accounts.json`、私钥、助记词或 keystore。
- 需要执行部署或写交易的工程师通过独立的内部密钥渠道获取测试凭据；前后端对接不需要部署私钥。
- `deployments/sepolia.json`、README、ABI、配置样例和校验日志不得包含任何秘密字段。
- 任何真实地址或交易哈希都由构建脚本从 `deployments/sepolia.json`生成，不在本文档硬编码。

具体 ABI 和参数变更见 `docs/SeedX_Sepolia_Contract_Changes_20260812.md`。
