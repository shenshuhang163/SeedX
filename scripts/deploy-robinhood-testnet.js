const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const { mineHookSalt, HOOK_FLAGS, ALL_HOOK_MASK } = require("./lib/uniswap-v4-hook");

const { ethers } = hre;

const ROOT = path.join(__dirname, "..");
const ACCOUNT_DOC_PATH = path.join(ROOT, "BSC测试网部署.md");
const OUTPUT_PATH = path.join(ROOT, "deployments", "robinhood-testnet.json");
const RPC = process.env.ROBINHOOD_TESTNET_RPC || "https://rpc.testnet.chain.robinhood.com";
const EXPLORER = "https://explorer.testnet.chain.robinhood.com";
const FAUCET = "https://faucet.testnet.chain.robinhood.com";
const CHAIN_ID = 46630n;
const { standardProductionCurve, standardProductionParamsHash } = require("./lib/curve");
const TOKEN_WAD = 10n ** 18n;
const GRADUATION_VENUE_UNISWAP_V4 = 1;
const POOL_FEE = 3000;
const TICK_SPACING = 60;
const SCALE_TIER_NAME = "robinhood-testnet-standard";
const USER_NATIVE_FUNDING = ethers.parseEther("0.00025");
const FAUCET_TX_HASH = process.env.ROBINHOOD_FAUCET_TX_HASH || null;

function tokenUnits(value) {
  return ethers.parseUnits(value, 18);
}

function usd6(value) {
  return ethers.parseUnits(value, 6);
}

function normalizePrivateKey(privateKey) {
  return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
}

function readAccount(content, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = content.match(
    new RegExp(`${escaped}[\\s\\S]*?地址：([^\\s]+)[\\s\\S]*?私钥：([^\\s]+)`)
  );
  if (!match) throw new Error(`Missing account ${label} in ${ACCOUNT_DOC_PATH}`);
  return {
    label,
    address: ethers.getAddress(match[1].trim()),
    privateKey: normalizePrivateKey(match[2].trim())
  };
}

function readAccounts() {
  const content = fs.readFileSync(ACCOUNT_DOC_PATH, "utf8");
  return {
    owner: readAccount(content, "合约部署Owner"),
    users: [
      readAccount(content, "UserA"),
      readAccount(content, "UserB"),
      readAccount(content, "UserC"),
      readAccount(content, "UserD")
    ]
  };
}

async function waitFor(label, transactionPromise) {
  const transaction = await transactionPromise;
  const receipt = await transaction.wait(1);
  if (receipt.status !== 1) throw new Error(`${label} failed: ${receipt.hash}`);
  console.log(`${label}: ${receipt.hash}`);
  return {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
}

async function deployContract(name, signer, args = []) {
  const Factory = await ethers.getContractFactory(name, signer);
  const contract = await Factory.deploy(...args);
  const receipt = await contract.deploymentTransaction().wait(1);
  if (receipt.status !== 1) throw new Error(`${name} deployment failed: ${receipt.hash}`);
  const address = await contract.getAddress();
  console.log(`${name}: ${address} (${receipt.hash})`);
  return {
    contract,
    address,
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
}

async function deployLinkedContract(name, signer, libraries, args = []) {
  const Factory = await ethers.getContractFactory(name, { signer, libraries });
  const contract = await Factory.deploy(...args);
  const receipt = await contract.deploymentTransaction().wait(1);
  if (receipt.status !== 1) throw new Error(`${name} deployment failed: ${receipt.hash}`);
  const address = await contract.getAddress();
  console.log(`${name}: ${address} (${receipt.hash})`);
  return {
    contract,
    address,
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
}

function deploymentRecord(deployment) {
  return {
    address: deployment.address,
    txHash: deployment.txHash,
    blockNumber: deployment.blockNumber,
    gasUsed: deployment.gasUsed
  };
}

async function ensureWallet(account, provider) {
  const wallet = new ethers.Wallet(account.privateKey, provider);
  if (ethers.getAddress(wallet.address) !== account.address) {
    throw new Error(`${account.label} private key does not match ${account.address}`);
  }
  return wallet;
}

async function fundUsers(owner, userAccounts) {
  const receipts = [];
  for (const account of userAccounts) {
    const balance = await owner.provider.getBalance(account.address);
    if (balance >= USER_NATIVE_FUNDING) {
      receipts.push({
        label: account.label,
        address: account.address,
        skipped: true,
        balance: balance.toString()
      });
      continue;
    }
    const amount = USER_NATIVE_FUNDING - balance;
    receipts.push({
      label: account.label,
      address: account.address,
      amount: amount.toString(),
      ...(await waitFor(
        `Fund ${account.label} with testnet ETH`,
        owner.sendTransaction({ to: account.address, value: amount })
      ))
    });
  }
  return receipts;
}

async function createProject(platform, owner, stable, symbol, name, scaleTier, creationFee) {
  const latest = await owner.provider.getBlock("latest");
  const params = {
    tokenName: name,
    tokenSymbol: symbol,
    scaleTier,
    nodeCount: 0,
    nodePrice: 0,
    maxNodesPerAddress: 150,
    altToken: ethers.ZeroAddress,
    altTokenPerNode: 0,
    buyFeeRate: 20_000,
    sellFeeRate: 20_000,
    profitTaxRate: 100_000,
    minSingleBuy: usd6("1"),
    feeFloorBps: 7_000,
    feeNodeBps: 1_500,
    feeIssuerBps: 750,
    feePlatformBps: 750,
    taxFloorBps: 7_000,
    taxNodeBps: 1_500,
    taxIssuerBps: 750,
    taxPlatformBps: 750,
    maxCreationFee: creationFee,
    expectedTierVersion: Number(await platform.scaleTierVersion(scaleTier)),
    deadline: latest.timestamp + 30 * 60
  };
  const approval = await waitFor(
    `Approve creation fee for ${symbol}`,
    stable.connect(owner).approve(await platform.getAddress(), creationFee)
  );
  const creation = await waitFor(
    `Create ${symbol}`,
    platform.connect(owner).createProject(params)
  );
  const symbolKey = ethers.keccak256(ethers.toUtf8Bytes(symbol));
  const address = await platform.projectBySymbol(symbolKey);
  if (address === ethers.ZeroAddress) throw new Error(`${symbol} project address missing`);
  return { address, params, approval, creation };
}

async function main() {
  if (process.versions.node.split(".")[0] !== "20") {
    throw new Error(`Use Node.js 20.x; current runtime is ${process.version}`);
  }

  const provider = new ethers.JsonRpcProvider(RPC);
  const network = await provider.getNetwork();
  if (network.chainId !== CHAIN_ID) {
    throw new Error(`Unexpected chain id ${network.chainId}; expected ${CHAIN_ID}`);
  }

  const accounts = readAccounts();
  const owner = await ensureWallet(accounts.owner, provider);
  const users = [];
  for (const account of accounts.users) users.push(await ensureWallet(account, provider));

  const ownerBalanceBefore = await provider.getBalance(owner.address);
  if (ownerBalanceBefore < ethers.parseEther("0.005")) {
    throw new Error(
      `Owner needs at least 0.005 testnet ETH; current balance is ${ethers.formatEther(ownerBalanceBefore)}`
    );
  }

  console.log(`Robinhood testnet chainId: ${network.chainId}`);
  console.log(`Owner: ${owner.address}`);
  console.log(`Owner balance: ${ethers.formatEther(ownerBalanceBefore)} ETH`);

  const nativeFunding = await fundUsers(owner, accounts.users);

  const stable = await deployContract("MockSixDecimalToken", owner);
  const permit2 = await deployContract("MockPermit2", owner);
  const poolManager = await deployContract("MockUniswapV4PoolManager", owner);
  const positionManager = await deployContract(
    "MockUniswapV4PositionManager",
    owner,
    [poolManager.address, permit2.address]
  );
  const registry = await deployContract("CurveTableRegistry", owner);
  const projectRules = await deployContract("SeedXProjectRules", owner);
  const projectImplementation = await deployLinkedContract(
    "SeedXProject",
    owner,
    { SeedXProjectRules: projectRules.address }
  );
  const multisig = await deployContract(
    "PlatformMultisig",
    owner,
    [[owner.address, users[0].address, users[1].address], 2]
  );

  const platformNonce = await provider.getTransactionCount(owner.address, "pending");
  const predictedPlatformAddress = ethers.getCreateAddress({
    from: owner.address,
    nonce: platformNonce
  });
  const predictedAdapterAddress = ethers.getCreateAddress({
    from: predictedPlatformAddress,
    nonce: 1
  });
  const Hook = await ethers.getContractFactory("SeedXUniswapV4Hook", owner);
  const hookDeployment = await Hook.getDeployTransaction(
    poolManager.address,
    positionManager.address,
    predictedAdapterAddress
  );
  const minedHook = mineHookSalt(predictedAdapterAddress, hookDeployment.data);

  const creationFee = usd6("100");
  const platform = await deployContract(
    "SeedXPlatform",
    owner,
    [
      stable.address,
      multisig.address,
      owner.address,
      multisig.address,
      projectImplementation.address,
      creationFee,
      registry.address,
      positionManager.address,
      poolManager.address,
      permit2.address,
      POOL_FEE,
      TICK_SPACING,
      GRADUATION_VENUE_UNISWAP_V4,
      minedHook.salt
    ]
  );
  if (platform.address !== predictedPlatformAddress) {
    throw new Error(`Platform prediction mismatch: ${predictedPlatformAddress} != ${platform.address}`);
  }

  const platformContract = await ethers.getContractAt("SeedXPlatform", platform.address, owner);
  const adapterAddress = await platformContract.trustedGraduationAdapter();
  const adapter = await ethers.getContractAt("UniswapV4GraduationAdapter", adapterAddress, owner);
  const hookAddress = await adapter.hook();
  if (adapterAddress !== predictedAdapterAddress || hookAddress !== minedHook.hookAddress) {
    throw new Error("Adapter or Hook CREATE/CREATE2 prediction mismatch");
  }
  if ((BigInt(hookAddress) & ALL_HOOK_MASK) !== HOOK_FLAGS) {
    throw new Error(`Invalid Hook flags for ${hookAddress}`);
  }

  // Deploy the same derived production curve the other networks use (span 5, theta 34.82%),
  // not a hand-written debug table: a debug shape would put a different curve on the target
  // chain from the one every measurement and audit is based on.
  const productionCurve = standardProductionCurve(TOKEN_WAD, 10n ** 6n);
  const curveParamsHash = standardProductionParamsHash(ethers, productionCurve.params);
  const createCurve = await waitFor(
    "Create Robinhood testnet production curve",
    registry.contract.createProductionCurve(curveParamsHash, owner.address)
  );
  // The registry only indexes the table on registerProductionCurve, so the address has to come
  // from the creation event; reading tableByParamsHash here would return the zero address.
  const createReceipt = await ethers.provider.getTransactionReceipt(createCurve.txHash);
  const createdEvent = createReceipt.logs
    .map((log) => { try { return registry.contract.interface.parseLog(log); } catch { return null; } })
    .find((parsed) => parsed?.name === "ProductionCurveCreated");
  if (!createdEvent) throw new Error("ProductionCurveCreated event not found");
  const curveAddress = createdEvent.args.table;
  const curve = await ethers.getContractAt("ChunkedCurveTable", curveAddress, owner);
  const appendCurve = [];
  for (let start = 0; start < productionCurve.supplies.length; start += 64) {
    const end = Math.min(start + 64, productionCurve.supplies.length);
    appendCurve.push(await waitFor(
      `Append Robinhood production curve points ${start}-${end - 1}`,
      curve.appendPoints(
        productionCurve.supplies.slice(start, end),
        productionCurve.prices.slice(start, end)
      )
    ));
  }
  const finalizeCurve = await waitFor("Finalize Robinhood production curve", curve.finalize());
  const registerCurve = await waitFor(
    "Register Robinhood production curve",
    registry.contract.registerProductionCurve(curveAddress)
  );
  const curvePointsHash = await curve.pointsHash();
  const scaleTier = ethers.id(SCALE_TIER_NAME);
  const timeConfig = {
    nodeSaleDuration: 7 * 24 * 60 * 60,
    nodeVestingCliffDuration: 30 * 24 * 60 * 60,
    nodeVestingTotalDuration: 365 * 24 * 60 * 60,
    governanceVotingPeriod: 5 * 60,
    governanceTimelock: 60,
    graduationMinTradingDuration: 10 * 365 * 24 * 60 * 60,
    graduationNotice: 7 * 24 * 60 * 60,
    graduationVolumeWindow: 30 * 24 * 60 * 60
  };
  const configureTier = await waitFor(
    "Configure Robinhood testnet scale tier",
    platformContract.setScaleTier(
      scaleTier,
      curveAddress,
      adapterAddress,
      usd6("0.001"),
      100,
      150,
      200,
      usd6("150"),
      usd6("200"),
      usd6("300"),
      timeConfig.nodeSaleDuration,
      timeConfig.nodeVestingCliffDuration,
      timeConfig.nodeVestingTotalDuration,
      timeConfig.governanceVotingPeriod,
      timeConfig.governanceTimelock,
      timeConfig.graduationMinTradingDuration,
      timeConfig.graduationNotice,
      timeConfig.graduationVolumeWindow,
      curveParamsHash,
      curvePointsHash,
      true
    )
  );

  const mintReceipts = [];
  for (const account of [accounts.owner, ...accounts.users]) {
    mintReceipts.push({
      label: account.label,
      address: account.address,
      ...(await waitFor(
        `Mint USDGTest to ${account.label}`,
        stable.contract.mint(account.address, usd6("1000000"))
      ))
    });
  }

  const nodeSaleProject = await createProject(
    platformContract,
    owner,
    stable.contract,
    "SXRN",
    "SeedX Robinhood Node",
    scaleTier,
    creationFee
  );
  const tradingProject = await createProject(
    platformContract,
    owner,
    stable.contract,
    "SXRT",
    "SeedX Robinhood Trade",
    scaleTier,
    creationFee
  );
  const trading = await ethers.getContractAt("SeedXProject", tradingProject.address, owner);
  const approveNodes = await waitFor(
    "Approve USDGTest node subscription",
    stable.contract.connect(owner).approve(tradingProject.address, usd6("30000"))
  );
  const subscribeNodesInitial = await waitFor(
    "Subscribe first 100 nodes",
    trading.connect(owner).subscribeNode(100)
  );
  const subscribeNodes = await waitFor(
    "Subscribe final 50 nodes and start trading",
    trading.connect(owner).subscribeNode(50)
  );

  const userB = users[1];
  const userC = users[2];
  const approveTrade = await waitFor(
    "UserB approve USDGTest trading",
    stable.contract.connect(userB).approve(tradingProject.address, ethers.MaxUint256)
  );
  const buy = await waitFor(
    "UserB buy SXRT",
    trading.connect(userB).buy(usd6("10"), 0)
  );
  const boughtBalance = await trading.balanceOf(userB.address);
  const transferredAmount = boughtBalance / 2n;
  const transfer = await waitFor(
    "UserB transfer SXRT to UserC",
    trading.connect(userB).transfer(userC.address, transferredAmount)
  );
  const userCZeroCostBeforeSell = await trading.zeroCostBalance(userC.address);
  const sell = await waitFor(
    "UserC sell zero-cost SXRT",
    trading.connect(userC).sell(transferredAmount, 0)
  );
  const sellReceipt = await provider.getTransactionReceipt(sell.txHash);
  const profitTaxEvent = sellReceipt.logs
    .map((log) => {
      try {
        return trading.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event) => event?.name === "ProfitTaxCharged");
  if (!profitTaxEvent) throw new Error("ProfitTaxCharged event missing");
  if (profitTaxEvent.args.costBasisPortion !== 0n || profitTaxEvent.args.tax === 0n) {
    throw new Error("On-chain zero-cost profit-tax verification failed");
  }

  const nodeSale = await ethers.getContractAt("SeedXProject", nodeSaleProject.address, owner);
  if (await nodeSale.projectState() !== 0n) throw new Error("SXRN is not in NodeSale");
  if (await trading.projectState() !== 2n) throw new Error("SXRT is not in Trading");
  if (await platformContract.stableDecimals() !== 6n) throw new Error("Platform stable decimals mismatch");
  if (await platformContract.graduationVenue() !== 1n) throw new Error("Platform graduation venue mismatch");

  const dependencyCodeHashes = await adapter.dependencyCodeHashes();
  const ownerBalanceAfter = await provider.getBalance(owner.address);
  const accountBalances = [];
  for (const account of [accounts.owner, ...accounts.users]) {
    accountBalances.push({
      label: account.label,
      address: account.address,
      nativeWei: (await provider.getBalance(account.address)).toString(),
      usdGTest: (await stable.contract.balanceOf(account.address)).toString()
    });
  }

  const output = {
    network: {
      name: "Robinhood Chain Testnet",
      chainId: Number(CHAIN_ID),
      rpc: RPC,
      explorer: EXPLORER,
      faucet: FAUCET,
      gasToken: "ETH"
    },
    compiler: {
      solc: "0.8.24",
      optimizer: true,
      optimizerRuns: 0,
      viaIR: true,
      evmVersion: "paris"
    },
    build: {
      sourceBundleHash: computeSourceBundleHash(ROOT),
      nodeVersion: process.version
    },
    status: {
      platformProjectTestnetReady: true,
      officialUsdGOnTestnet: false,
      stableTokenMode: "Mock USDG, symbol USDGTest, 6 decimals",
      officialUniswapV4OnTestnet: false,
      graduationTestedOnRobinhoodTestnet: false,
      graduationFrontendMustBeDisabledOnChainId46630: true,
      note: "Mock Uniswap dependencies only satisfy Platform constructor wiring. Do not treat them as an official Uniswap deployment and do not test graduation on this testnet."
    },
    accounts: {
      warning: "TESTNET KEYS ONLY. Never fund or reuse these accounts on mainnet.",
      owner: accounts.owner,
      users: accounts.users,
      balances: accountBalances
    },
    roles: {
      platformPayout: multisig.address,
      platformAdmin: owner.address,
      creationFeeAdmin: multisig.address,
      multisigSigners: [owner.address, users[0].address, users[1].address],
      multisigThreshold: 2
    },
    contracts: {
      usdGTest: stable.address,
      curveTableRegistry: registry.address,
      curveTable: curveAddress,
      seedXProjectRules: projectRules.address,
      seedXProjectImplementation: projectImplementation.address,
      platformMultisig: multisig.address,
      seedXPlatform: platform.address,
      uniswapV4GraduationAdapterTestOnly: adapterAddress,
      seedXUniswapV4HookTestOnly: hookAddress,
      mockPermit2TestOnly: permit2.address,
      mockUniswapV4PoolManagerTestOnly: poolManager.address,
      mockUniswapV4PositionManagerTestOnly: positionManager.address,
      demoNodeSaleProjectSXRN: nodeSaleProject.address,
      demoTradingProjectSXRT: tradingProject.address
    },
    params: {
      stableDecimals: 6,
      stableUnit: "1000000",
      nodeRaiseTarget: usd6("30000").toString(),
      creationFee: creationFee.toString(),
      scaleTierName: SCALE_TIER_NAME,
      scaleTier,
      curveParamsHash,
      curvePointsHash,
      fOpen: usd6("0.001").toString(),
      nodeCount: 150,
      nodePrice: usd6("200").toString(),
      maxNodesPerAddress: 150,
      timeConfig,
      graduationVenue: GRADUATION_VENUE_UNISWAP_V4,
      poolFee: POOL_FEE,
      tickSpacing: TICK_SPACING,
      hookSalt: minedHook.salt,
      hookFlags: `0x${HOOK_FLAGS.toString(16)}`
    },
    dependencyIntegrity: {
      trustedGraduationAdapterCodeHash: await platformContract.trustedGraduationAdapterCodeHash(),
      positionManagerCodeHash: dependencyCodeHashes.positionManagerCodeHash,
      poolManagerCodeHash: dependencyCodeHashes.poolManagerCodeHash,
      permit2CodeHash: dependencyCodeHashes.permit2CodeHash
    },
    verification: {
      nodeSaleProjectState: Number(await nodeSale.projectState()),
      tradingProjectState: Number(await trading.projectState()),
      profitTaxTransferSell: {
        buyCashIn: usd6("10").toString(),
        boughtToken: boughtBalance.toString(),
        transferredToken: transferredAmount.toString(),
        userCZeroCostBeforeSell: userCZeroCostBeforeSell.toString(),
        gross: profitTaxEvent.args.gross.toString(),
        costBasisPortion: profitTaxEvent.args.costBasisPortion.toString(),
        profit: profitTaxEvent.args.profit.toString(),
        tax: profitTaxEvent.args.tax.toString()
      }
    },
    transactions: {
      faucet: FAUCET_TX_HASH,
      nativeFunding,
      deployments: {
        usdGTest: deploymentRecord(stable),
        mockPermit2TestOnly: deploymentRecord(permit2),
        mockUniswapV4PoolManagerTestOnly: deploymentRecord(poolManager),
        mockUniswapV4PositionManagerTestOnly: deploymentRecord(positionManager),
        curveTableRegistry: deploymentRecord(registry),
        seedXProjectRules: deploymentRecord(projectRules),
        seedXProjectImplementation: deploymentRecord(projectImplementation),
        platformMultisig: deploymentRecord(multisig),
        seedXPlatform: deploymentRecord(platform)
      },
      createCurve,
      appendCurve,
      finalizeCurve,
      registerCurve,
      configureTier,
      mintUsdGTest: mintReceipts,
      createNodeSaleProject: nodeSaleProject,
      createTradingProject: tradingProject,
      approveNodes,
      subscribeNodesInitial,
      subscribeNodes,
      profitTaxPath: { approveTrade, buy, transfer, sell }
    },
    nativeBalance: {
      ownerBefore: ownerBalanceBefore.toString(),
      ownerAfter: ownerBalanceAfter.toString()
    },
    generatedAt: new Date().toISOString()
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(
    OUTPUT_PATH,
    `${JSON.stringify(output, (key, value) => typeof value === "bigint" ? value.toString() : value, 2)}\n`
  );
  console.log(`Deployment record: ${OUTPUT_PATH}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
