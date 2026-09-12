const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const {
  standardProductionCurve,
  standardProductionParamsHash,
  STANDARD_CURVE_MODEL,
  STANDARD_SHOULDER_INTERVALS
} = require("./lib/curve");
const { ECONOMIC_POLICY } = require("./lib/sepolia-v2");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const { writeDeploymentEvidence } = require("./lib/deployment-evidence");

const { ethers } = hre;

const DOC_PATH = path.join(__dirname, "..", "BSC测试网部署.md");
const OUTPUT_PATH = path.join(__dirname, "..", "deployments", "bsc-testnet.json");
const BSC_TESTNET_CHAIN_ID = 97n;
const WAD = 10n ** 18n;
const PANCAKE_INFINITY_CL_POSITION_MANAGER = "0x77DedB52EC6260daC4011313DBEE09616d30d122";
const PANCAKE_INFINITY_CL_POOL_MANAGER = "0x36A12c70c9Cf64f24E89ee132BF93Df2DCD199d4";
const PANCAKE_INFINITY_PERMIT2 = "0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768";
const PANCAKE_INFINITY_POOL_FEE = 2500;
const PANCAKE_INFINITY_TICK_SPACING = 50;
const STANDARD_SCALE_TIER_NAME = "standard-production-v2";

function units(value) {
  return ethers.parseUnits(value, 18);
}

function readDeploymentDoc() {
  const content = fs.readFileSync(DOC_PATH, "utf8");
  const rpc = mustMatch(content, /测试网RPC：([^\s]+)/, "BSC testnet RPC");
  const browser = mustMatch(content, /浏览器测试网：([^\s]+)/, "BSC testnet browser");
  return {
    rpc,
    browser,
    owner: readAccount(content, "合约部署Owner"),
    users: {
      userA: readAccount(content, "UserA"),
      userB: readAccount(content, "UserB"),
      userC: readAccount(content, "UserC"),
      userD: readAccount(content, "UserD")
    }
  };
}

function mustMatch(content, regex, label) {
  const match = content.match(regex);
  if (!match) {
    throw new Error(`Missing ${label} in ${DOC_PATH}`);
  }
  return match[1].trim();
}

function readAccount(content, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const section = content.match(new RegExp(`${escaped}[\\s\\S]*?地址：([^\\s]+)[\\s\\S]*?私钥：([^\\s]+)`));
  if (!section) {
    throw new Error(`Missing account ${label} in ${DOC_PATH}`);
  }
  return {
    label,
    address: ethers.getAddress(section[1].trim()),
    privateKey: normalizePrivateKey(section[2].trim())
  };
}

function normalizePrivateKey(privateKey) {
  return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
}

async function deployContract(name, signer, args = [], overrides = {}) {
  const Factory = await ethers.getContractFactory(name, signer);
  const contract = await Factory.deploy(...args, overrides);
  const receipt = await contract.deploymentTransaction().wait(1);
  console.log(`${name} deployed: ${await contract.getAddress()} (${receipt.hash})`);
  return {
    contract,
    address: await contract.getAddress(),
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber
  };
}

async function deployLinkedContract(name, signer, libraries, args = [], overrides = {}) {
  const Factory = await ethers.getContractFactory(name, { signer, libraries });
  const contract = await Factory.deploy(...args, overrides);
  const receipt = await contract.deploymentTransaction().wait(1);
  console.log(`${name} deployed: ${await contract.getAddress()} (${receipt.hash})`);
  return {
    contract,
    address: await contract.getAddress(),
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber
  };
}

async function sendAndWait(label, txPromise) {
  const tx = await txPromise;
  const receipt = await tx.wait(1);
  console.log(`${label}: ${receipt.hash}`);
  return {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber
  };
}

async function topUpNative(owner, recipients, amount, gasPrice) {
  const transfers = [];
  for (const recipient of recipients) {
    const balance = await owner.provider.getBalance(recipient.address);
    if (balance >= amount / 2n) {
      transfers.push({ label: recipient.label, address: recipient.address, skipped: true });
      continue;
    }
    const receipt = await sendAndWait(
      `Fund ${recipient.label}`,
      owner.sendTransaction({ to: recipient.address, value: amount, gasPrice })
    );
    transfers.push({ label: recipient.label, address: recipient.address, amount: amount.toString(), ...receipt });
  }
  return transfers;
}

async function deployChunkedProductionCurve(owner, registry, paramsHash, curve, overrides) {
  const createTx = await registry.createProductionCurve(paramsHash, owner.address, overrides);
  const createReceipt = await createTx.wait(1);
  const createEvent = createReceipt.logs
    .map((log) => {
      try {
        return registry.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((parsed) => parsed?.name === "ProductionCurveCreated");
  if (!createEvent) throw new Error("ProductionCurveCreated event missing");
  const address = createEvent.args.table;
  console.log(`ChunkedCurveTable created by Registry: ${address} (${createReceipt.hash})`);
  const table = await ethers.getContractAt("ChunkedCurveTable", address, owner);
  const chunks = [];
  const chunkSize = 64;
  for (let start = 0; start < curve.supplies.length; start += chunkSize) {
    const supplies = curve.supplies.slice(start, start + chunkSize);
    const prices = curve.prices.slice(start, start + chunkSize);
    chunks.push(await sendAndWait(
      `Append production curve points ${start}-${start + supplies.length - 1}`,
      table.appendPoints(supplies, prices, { ...overrides, gasLimit: 4_500_000 })
    ));
  }
  const finalized = await sendAndWait("Finalize production curve", table.finalize(overrides));
  const registered = await sendAndWait(
    "Register production curve commitment",
    registry.registerProductionCurve(address, overrides)
  );
  return {
    contract: table,
    address,
    created: { txHash: createReceipt.hash, blockNumber: createReceipt.blockNumber },
    chunks,
    finalized,
    registered
  };
}

async function main() {
  const doc = readDeploymentDoc();
  const provider = new ethers.JsonRpcProvider(doc.rpc);
  const network = await provider.getNetwork();
  if (network.chainId !== BSC_TESTNET_CHAIN_ID) {
    throw new Error(`Unexpected chain id ${network.chainId}; expected ${BSC_TESTNET_CHAIN_ID}`);
  }

  const owner = new ethers.Wallet(doc.owner.privateKey, provider);
  if (ethers.getAddress(owner.address) !== doc.owner.address) {
    throw new Error("Owner private key does not match owner address");
  }

  const userA = new ethers.Wallet(doc.users.userA.privateKey, provider);
  const userB = new ethers.Wallet(doc.users.userB.privateKey, provider);
  const userC = new ethers.Wallet(doc.users.userC.privateKey, provider);
  const userD = new ethers.Wallet(doc.users.userD.privateKey, provider);
  const users = [userA, userB, userC, userD];
  const userMeta = [doc.users.userA, doc.users.userB, doc.users.userC, doc.users.userD];
  users.forEach((wallet, index) => {
    if (ethers.getAddress(wallet.address) !== userMeta[index].address) {
      throw new Error(`${userMeta[index].label} private key does not match address`);
    }
  });

  const feeData = await provider.getFeeData();
  const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
  const overrides = { gasPrice };

  console.log(`BSC testnet RPC: ${doc.rpc}`);
  console.log(`Owner: ${owner.address}`);
  console.log(`Gas price: ${ethers.formatUnits(gasPrice, "gwei")} gwei`);

  const nativeTransfers = await topUpNative(
    owner,
    userMeta,
    ethers.parseEther("0.03"),
    gasPrice
  );

  const usdt = await deployContract("MockUSDT", owner, [], overrides);
  const registry = await deployContract("CurveTableRegistry", owner, [], overrides);
  const projectRules = await deployContract("SeedXProjectRules", owner, [], overrides);
  const projectImplementation = await deployLinkedContract(
    "SeedXProject",
    owner,
    { SeedXProjectRules: projectRules.address },
    [],
    overrides
  );

  const multisigSigners = [owner.address, userA.address, userB.address];
  const multisigThreshold = 2;
  const revenueRecipient = userD.address;
  const multisig = await deployContract(
    "PlatformMultisig",
    owner,
    [multisigSigners, multisigThreshold, revenueRecipient],
    overrides
  );

  const creationFee = units("100");
  const platform = await deployContract(
    "SeedXPlatform",
    owner,
    [
      usdt.address,
      multisig.address,
      owner.address,
      multisig.address,
      projectImplementation.address,
      creationFee,
      registry.address,
      PANCAKE_INFINITY_CL_POSITION_MANAGER,
      PANCAKE_INFINITY_CL_POOL_MANAGER,
      PANCAKE_INFINITY_PERMIT2,
      PANCAKE_INFINITY_POOL_FEE,
      PANCAKE_INFINITY_TICK_SPACING,
      0,
      ethers.ZeroHash
    ],
    overrides
  );
  const platformContract = await ethers.getContractAt("SeedXPlatform", platform.address, owner);
  const graduationAdapterAddress = await platformContract.trustedGraduationAdapter();
  const infinityAdapterContract = await ethers.getContractAt(
    "PancakeInfinityCLGraduationAdapter",
    graduationAdapterAddress,
    owner
  );
  const infinityHook = await infinityAdapterContract.hook();
  console.log(`Platform-created PancakeInfinityCLGraduationAdapter: ${graduationAdapterAddress}`);
  console.log(`SeedXInfinityHook: ${infinityHook}`);

  const productionCurve = standardProductionCurve(WAD, WAD);
  const productionParamsHash = standardProductionParamsHash(ethers, productionCurve.params);
  const scaleTier = ethers.id(STANDARD_SCALE_TIER_NAME);
  const nodeSizing = {
    minNodeCount: 100,
    defaultNodeCount: 150,
    maxNodeCount: 200,
    minNodePrice: units("150"),
    defaultNodePrice: units("200"),
    maxNodePrice: units("300")
  };
  const timeConfig = {
    nodeSaleDuration: 7 * 24 * 60 * 60,
    nodeVestingCliffDuration: 30 * 24 * 60 * 60,
    nodeVestingTotalDuration: 365 * 24 * 60 * 60,
    governanceVotingPeriod: 5 * 60,
    governanceTimelock: 60,
    graduationMinTradingDuration: 10 * 60,
    graduationNotice: 5 * 60,
    graduationVolumeWindow: 30 * 60,
    graduationTurnoverThresholdBps: 1_000
  };
  const productionCurveDeployment = await deployChunkedProductionCurve(
    owner,
    registry.contract,
    productionParamsHash,
    productionCurve,
    overrides
  );
  const productionCurveAddress = productionCurveDeployment.address;
  const productionPointsHash = await productionCurveDeployment.contract.pointsHash();
  const expectedProductionPointsHash = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
    ["uint256[]", "uint256[]"],
    [productionCurve.supplies, productionCurve.prices]
  ));
  if (productionPointsHash !== expectedProductionPointsHash) {
    throw new Error("Production curve pointsHash mismatch after finalization");
  }

  const scaleTierReceipts = [];
  async function configureScaleTier(label, tier, curveAddress, paramsHash, pointsHash) {
    const receipt = await sendAndWait(
      `Configure ${label} scale tier`,
      platformContract.setScaleTier(
        tier,
        curveAddress,
        graduationAdapterAddress,
        units("0.001"),
        nodeSizing.minNodeCount,
        nodeSizing.defaultNodeCount,
        nodeSizing.maxNodeCount,
        nodeSizing.minNodePrice,
        nodeSizing.defaultNodePrice,
        nodeSizing.maxNodePrice,
        timeConfig.nodeSaleDuration,
        timeConfig.nodeVestingCliffDuration,
        timeConfig.nodeVestingTotalDuration,
        timeConfig.governanceVotingPeriod,
        timeConfig.governanceTimelock,
        timeConfig.graduationMinTradingDuration,
        timeConfig.graduationNotice,
        timeConfig.graduationVolumeWindow,
        timeConfig.graduationTurnoverThresholdBps,
        paramsHash,
        pointsHash,
        true,
        overrides
      )
    );
    scaleTierReceipts.push({ label, txHash: receipt.txHash });
  }
  await configureScaleTier(
    STANDARD_SCALE_TIER_NAME,
    scaleTier,
    productionCurveAddress,
    productionParamsHash,
    productionPointsHash
  );
  const economicPolicyReceipt = await sendAndWait(
    `Configure ${STANDARD_SCALE_TIER_NAME} economic policy`,
    platformContract.setTierEconomicPolicy(
      scaleTier,
      ECONOMIC_POLICY.buyFeeRate,
      ECONOMIC_POLICY.sellFeeRate,
      ECONOMIC_POLICY.profitTaxRate,
      overrides
    )
  );
  scaleTierReceipts.push({
    label: `${STANDARD_SCALE_TIER_NAME}-economic-policy`,
    txHash: economicPolicyReceipt.txHash
  });

  const usdtContract = await ethers.getContractAt("MockUSDT", usdt.address, owner);
  const usdtMints = [];
  for (const account of [doc.owner, ...userMeta]) {
    usdtMints.push(await sendAndWait(
      `Mint usdtTest to ${account.label}`,
      usdtContract.mint(account.address, units("1000000"), overrides)
    ));
  }

  const ownerUsdt = await ethers.getContractAt("MockUSDT", usdt.address, owner);
  const approvePlatform = await sendAndWait(
    "Approve platform creation fee",
    ownerUsdt.approve(platform.address, creationFee, overrides)
  );
  const creationBlock = await provider.getBlock("latest");

  const demoParams = {
    tokenName: "SeedX Demo Test",
    tokenSymbol: "SDXT",
    scaleTier,
    nodeCount: 0,
    nodePrice: 0,
    maxNodesPerAddress: 150,
    altToken: ethers.ZeroAddress,
    altTokenPerNode: 0,
    minSingleBuy: units("1"),
    feeNodeBps: ECONOMIC_POLICY.defaultNodeBps,
    feeIssuerBps: ECONOMIC_POLICY.defaultIssuerBps,
    taxNodeBps: ECONOMIC_POLICY.defaultNodeBps,
    taxIssuerBps: ECONOMIC_POLICY.defaultIssuerBps,
    maxCreationFee: creationFee,
    expectedTierVersion: Number(await platformContract.scaleTierVersion(scaleTier)),
    deadline: creationBlock.timestamp + 30 * 60
  };
  const createProjectReceipt = await sendAndWait(
    "Create demo project SDXT",
    platformContract.createProject(demoParams, overrides)
  );
  const demoProjectAddress = await platformContract.projectBySymbol(ethers.keccak256(ethers.toUtf8Bytes("SDXT")));
  const demoProject = await ethers.getContractAt("SeedXProject", demoProjectAddress, owner);
  const [tierPolicy, demoTaxPolicy] = await Promise.all([
    platformContract.tierEconomicPolicy(scaleTier),
    demoProject.taxPolicy()
  ]);
  if (
    tierPolicy.buyFeeRate !== BigInt(ECONOMIC_POLICY.buyFeeRate) ||
    tierPolicy.sellFeeRate !== BigInt(ECONOMIC_POLICY.sellFeeRate) ||
    tierPolicy.profitTaxRate !== BigInt(ECONOMIC_POLICY.profitTaxRate) ||
    await demoProject.buyFeeRate() !== BigInt(ECONOMIC_POLICY.buyFeeRate) ||
    await demoProject.sellFeeRate() !== BigInt(ECONOMIC_POLICY.sellFeeRate) ||
    await demoProject.profitTaxRate() !== BigInt(ECONOMIC_POLICY.profitTaxRate) ||
    await demoProject.feeFloorBps() !== BigInt(ECONOMIC_POLICY.floorBps) ||
    await demoProject.feePlatformBps() !== BigInt(ECONOMIC_POLICY.platformBps) ||
    await demoProject.feeNodeBps() + await demoProject.feeIssuerBps() !==
      BigInt(ECONOMIC_POLICY.flexibleBps) ||
    demoTaxPolicy.floorBps !== BigInt(ECONOMIC_POLICY.floorBps) ||
    demoTaxPolicy.platformBps !== BigInt(ECONOMIC_POLICY.platformBps) ||
    demoTaxPolicy.nodeBps + demoTaxPolicy.issuerBps !== BigInt(ECONOMIC_POLICY.flexibleBps)
  ) {
    throw new Error("BSC V2 economic policy mismatch");
  }

  const externalCodeHashes = {};
  for (const [name, address] of Object.entries({
    pancakeInfinityCLPositionManager: PANCAKE_INFINITY_CL_POSITION_MANAGER,
    pancakeInfinityCLPoolManager: PANCAKE_INFINITY_CL_POOL_MANAGER,
    pancakeInfinityPermit2: PANCAKE_INFINITY_PERMIT2
  })) {
    const code = await provider.getCode(address);
    if (code === "0x") throw new Error(`${name} has no code on BSC Testnet`);
    externalCodeHashes[name] = ethers.keccak256(code);
  }

  const trustedAdapterCodeHash = await platformContract.trustedGraduationAdapterCodeHash();
  const actualAdapterCodeHash = ethers.keccak256(await provider.getCode(graduationAdapterAddress));
  if (trustedAdapterCodeHash !== actualAdapterCodeHash) throw new Error("Trusted Adapter codehash mismatch");
  const adapterDependencyCodeHashes = await infinityAdapterContract.dependencyCodeHashes();
  if (
    adapterDependencyCodeHashes.positionManagerCodeHash !== externalCodeHashes.pancakeInfinityCLPositionManager
      || adapterDependencyCodeHashes.poolManagerCodeHash !== externalCodeHashes.pancakeInfinityCLPoolManager
      || adapterDependencyCodeHashes.permit2CodeHash !== externalCodeHashes.pancakeInfinityPermit2
  ) throw new Error("Adapter dependency codehash mismatch");
  const productionRegistration = await registry.contract.registrations(productionCurveAddress);

  const output = {
    network: {
      name: "BSC Testnet",
      chainId: Number(BSC_TESTNET_CHAIN_ID),
      rpc: doc.rpc,
      explorer: doc.browser
    },
    compiler: {
      solc: "0.8.24",
      optimizer: true,
      optimizerRuns: 0,
      viaIR: true,
      evmVersion: "paris"
    },
    build: {
      sourceBundleHash: computeSourceBundleHash(path.join(__dirname, "..")),
      nodeVersion: process.version
    },
    externalCodeHashes,
    dependencyIntegrity: {
      platform: {
        curveRegistry: registry.address,
        trustedGraduationAdapter: graduationAdapterAddress,
        trustedGraduationAdapterCodeHash: trustedAdapterCodeHash
      },
      adapter: {
        positionManagerCodeHash: adapterDependencyCodeHashes.positionManagerCodeHash,
        poolManagerCodeHash: adapterDependencyCodeHashes.poolManagerCodeHash,
        permit2CodeHash: adapterDependencyCodeHashes.permit2CodeHash
      },
      curves: {
        standardProduction: {
          factoryCreated: await registry.contract.factoryCreated(productionCurveAddress),
          paramsHash: productionRegistration.paramsHash,
          pointsHash: productionRegistration.pointsHash,
          codeHash: productionRegistration.codeHash,
          productionTable: productionRegistration.productionTable
        }
      }
    },
    deployer: {
      owner: owner.address,
      platformPayout: multisig.address,
      initialRevenueRecipient: revenueRecipient,
      platformAdmin: owner.address,
      creationFeeAdmin: multisig.address
    },
    testAccounts: userMeta.map((account) => ({
      label: account.label,
      address: account.address
    })),
    contracts: {
      usdtTest: usdt.address,
      curveTableRegistry: registry.address,
      standardProductionCurveTable: productionCurveAddress,
      pancakeInfinityCLGraduationAdapter: graduationAdapterAddress,
      seedXInfinityHook: infinityHook,
      seedXProjectRules: projectRules.address,
      pancakeInfinityCLPositionManager: PANCAKE_INFINITY_CL_POSITION_MANAGER,
      pancakeInfinityCLPoolManager: PANCAKE_INFINITY_CL_POOL_MANAGER,
      pancakeInfinityPermit2: PANCAKE_INFINITY_PERMIT2,
      seedXProjectImplementation: projectImplementation.address,
      platformMultisig: multisig.address,
      seedXPlatform: platform.address,
      demoProjectSDXT: demoProjectAddress
    },
    params: {
      creationFee: creationFee.toString(),
      nodeRaiseTarget: units("30000").toString(),
      scaleTier,
      scaleTierName: STANDARD_SCALE_TIER_NAME,
      nodeSizing: {
        minNodeCount: nodeSizing.minNodeCount,
        defaultNodeCount: nodeSizing.defaultNodeCount,
        maxNodeCount: nodeSizing.maxNodeCount,
        minNodePrice: nodeSizing.minNodePrice.toString(),
        defaultNodePrice: nodeSizing.defaultNodePrice.toString(),
        maxNodePrice: nodeSizing.maxNodePrice.toString()
      },
      timeConfig,
      infinityPoolFee: PANCAKE_INFINITY_POOL_FEE,
      infinityTickSpacing: PANCAKE_INFINITY_TICK_SPACING,
      graduationVenue: 0,
      curveParamsHash: productionParamsHash,
      curvePointsHash: productionPointsHash,
      standardProductionCurve: {
        model: STANDARD_CURVE_MODEL,
        productionTable: true,
        paramsHash: productionParamsHash,
        pointsHash: productionPointsHash,
        pointCount: productionCurve.supplies.length,
        shoulderIntervals: STANDARD_SHOULDER_INTERVALS,
        tokenUnit: WAD.toString(),
        stableUnit: WAD.toString(),
        params: Object.fromEntries(
          Object.entries(productionCurve.params).map(([key, value]) => [key, value.toString()])
        ),
        anchors: {
          x1: productionCurve.params.x1.toString(),
          priceAtX1: productionCurve.params.fOpen.toString(),
          x2: productionCurve.params.x2.toString(),
          priceAtX2: productionCurve.prices[productionCurve.prices.length - 2].toString(),
          sRef: productionCurve.params.sRef.toString(),
          priceAtSRef: productionCurve.params.pRef.toString()
        }
      },
      tierVersion: Number(await platformContract.scaleTierVersion(scaleTier)),
      economicPolicy: { ...ECONOMIC_POLICY },
      demoProject: {
        ...demoParams,
        scaleTier,
        scaleTierName: STANDARD_SCALE_TIER_NAME,
        altToken: demoParams.altToken,
        nodeSaleDuration: timeConfig.nodeSaleDuration,
        buyFeeRate: ECONOMIC_POLICY.buyFeeRate,
        sellFeeRate: ECONOMIC_POLICY.sellFeeRate,
        profitTaxRate: ECONOMIC_POLICY.profitTaxRate,
        minSingleBuy: demoParams.minSingleBuy.toString(),
        maxNodesPerAddress: demoParams.maxNodesPerAddress,
        nodePrice: demoParams.nodePrice.toString(),
        altTokenPerNode: demoParams.altTokenPerNode.toString(),
        maxCreationFee: demoParams.maxCreationFee.toString(),
        feeFloorBps: ECONOMIC_POLICY.floorBps,
        feePlatformBps: ECONOMIC_POLICY.platformBps,
        taxFloorBps: ECONOMIC_POLICY.floorBps,
        taxPlatformBps: ECONOMIC_POLICY.platformBps
      }
    },
    transactions: {
      nativeTransfers,
      deployments: {
        usdtTest: usdt.txHash,
        curveTableRegistry: registry.txHash,
        seedXProjectRules: projectRules.txHash,
        seedXProjectImplementation: projectImplementation.txHash,
        platformMultisig: multisig.txHash,
        seedXPlatform: platform.txHash
      },
      createStandardProductionCurve: productionCurveDeployment.created.txHash,
      appendStandardProductionCurve: productionCurveDeployment.chunks.map((item) => item.txHash),
      finalizeStandardProductionCurve: productionCurveDeployment.finalized.txHash,
      registerStandardProductionCurve: productionCurveDeployment.registered.txHash,
      scaleTierConfigs: scaleTierReceipts,
      usdtMints: usdtMints.map((item) => item.txHash),
      approvePlatform: approvePlatform.txHash,
      createDemoProject: createProjectReceipt.txHash
    },
    generatedAt: new Date().toISOString()
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`);
  writeDeploymentEvidence(path.join(__dirname, ".."), output);
  console.log(`Deployment output written to ${OUTPUT_PATH}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
