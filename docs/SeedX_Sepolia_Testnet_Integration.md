# SeedX Ethereum Sepolia 测试网对接说明

本交接包对应当前部署在 Ethereum Sepolia 的完整 SeedX 合约环境，并包含毕业后迁移到官方 Uniswap v4 的链上验证证据。跨链桥由前后端通过 Relay 测试网实现，不部署 SeedX Bridge 合约；不要把本包中的 Sepolia 测试账户用于任何主网资产。

## 数据源

- `deployments/sepolia.json`：真实 Sepolia 部署地址、参数、交易回执和毕业验证证据的唯一机器可读数据源。
- `deployments/sepolia.json`中的 `accounts`：测试账户的公开标签与地址，不含私钥。
- `abi/`：由同一源码和编译产物导出的前后端 ABI。
- `config/sepolia-integration.json`：构建脚本根据真实部署记录生成的应用侧配置样例。
- `.env.sepolia.example`：RPC 配置样例，不包含私钥。

不要从文档中复制合约地址。前后端必须在运行时读取 `deployments/sepolia.json`：

- 平台：`contracts.seedXPlatform`
- 6 位测试稳定币：`contracts.usdGTest`
- 节点销售项目：`contracts.demoNodeSaleProjectSXSN`
- 毕业项目：`contracts.demoGraduationProjectSXSG`
- Uniswap v4 适配器：`contracts.uniswapV4GraduationAdapter`
- SeedX Hook：`contracts.seedXUniswapV4Hook`
- 官方 Uniswap v4 依赖：`officialUniswapV4.*`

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

`verify:sepolia`同时检查：

- 当前源码哈希与真实部署记录一致；
- 官方 Uniswap v4 地址和链上 runtime code hash 一致；
- Platform、Adapter、Hook、Curve 和 Project 依赖关系一致；
- 已创建并锁定非零流动性的 LP NFT；
- 双向 Universal Router Swap 已成功；
- 毕业授权和 Swap 授权均已归零；
- LP 费用已分配、Token 费用已销毁；
- Owner/UserA/PlatformMultisig 的 LP 稳定币分配分别严格对应 creator/node/platform 部分，且 UserA 已真实调用 `claimFees()` 到账；
- 协议 LP 仓位移除操作被 Hook 拒绝；
- 关键部署、毕业和 Swap 交易回执均成功。

## 前后端对接边界

- 测试稳定币是 `USDGTest`，本次部署精度为 6；应用必须从 `SeedXPlatform.stableDecimals()`、`stableUnit()` 或部署配置读取精度，再调用 `parseUnits`，不得把 6 写死为协议常量。
- 项目代币精度为 18。
- Sepolia 非生产/debug Tier 使用 `maxSingleTradeBps=10000` sentinel，关闭普通买入、普通卖出和质押加仓的交易前总供应量比例上限（不是 100% 上限）；稳定币 `minSingleBuy` / `maxSingleBuy`、余额与授权、曲线报价、滑点、储备覆盖、质押 20% 自付比例、70% 总质押率及其他交易条件仍生效。`productionTable=true` 的生产曲线 Tier 仍必须 ≤ 500 bps。节点释放为 120 秒 cliff、1200 秒总周期；这些是加速测试参数，不是生产参数。
- 质押聚合状态通过 `pledgePosition(address)`读取；节点手续费与盈利税通过 `claimableFees(address)`、`claimableTaxes(address)`读取，不再依赖内部 accumulator/debt getter。
- 每个 Project 已固化的单笔上限和节点释放时长通过 `tradeAndVestingConfig()`读取；`SeedXPlatform.scaleTiers(scaleTier)`仅代表当前 Tier 默认值，Tier 后续更新不追溯旧 Project。
- 毕业前交易调用 `SeedXProject`；毕业后 Swap 通过官方 Universal Router。
- Permit2、Universal Router、StateView 和 Quoter 地址从 `officialUniswapV4`读取。
- `graduationVerification.poolId`和 `poolKey`是毕业池的权威标识。
- `graduationVerification.tokenId`对应由 Adapter 永久持有的 Uniswap v4 LP NFT。

## 当前前后端对接状态

当前前后端必须切换到 `deployments/sepolia.json`中记录的 `seedx_sepolia_20260812_<source-hash-prefix>`：

- 后端从 `deployments/sepolia.json`读取协议版本、源码哈希、部署区块、合约地址和 Uniswap v4 依赖，并在启动诊断中校验链上状态。
- 前端校验同一协议版本和源码哈希，使用 Sepolia chain ID `11155111`、6 位 `USDGTest` 和 Uniswap v4 展示。
- 后端 `/api/config/public`继续作为前端运行时单一真相源；不要把生成配置中的地址重复手写到多个源码文件。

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
