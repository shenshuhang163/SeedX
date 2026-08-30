const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const { HOOK_FLAGS, ALL_HOOK_MASK } = require("./lib/uniswap-v4-hook");
const {
  standardProductionCurve,
  standardProductionParamsHash,
  STANDARD_CURVE_MODEL,
  STANDARD_SHOULDER_INTERVALS
} = require("./lib/curve");
const {
  ECONOMIC_POLICY,
  FLOOR_ALLOCATION_BPS,
  RATCHET_THRESHOLD_BPS
} = require("./lib/sepolia-v2");

const { ethers } = hre;
const ROOT = path.join(__dirname, "..");
const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "robinhood-testnet.json");

async function requireCode(provider, label, address) {
  if (await provider.getCode(address) === "0x") throw new Error(`${label} has no runtime code: ${address}`);
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const provider = new ethers.JsonRpcProvider(deployment.network.rpc);
  const network = await provider.getNetwork();
  if (network.chainId !== 46630n) throw new Error(`Unexpected chainId ${network.chainId}`);
  if (deployment.build.sourceBundleHash !== computeSourceBundleHash(ROOT)) {
    throw new Error("Current source bundle does not match the deployed source bundle");
  }

  for (const [label, address] of Object.entries(deployment.contracts)) {
    await requireCode(provider, label, address);
  }

  const platform = await ethers.getContractAt(
    "SeedXPlatform",
    deployment.contracts.seedXPlatform,
    provider
  );
  const multisig = await ethers.getContractAt(
    "PlatformMultisig",
    deployment.contracts.platformMultisig,
    provider
  );
  const adapter = await ethers.getContractAt(
    "UniswapV4GraduationAdapter",
    deployment.contracts.uniswapV4GraduationAdapterTestOnly,
    provider
  );
  const registry = await ethers.getContractAt(
    "CurveTableRegistry",
    deployment.contracts.curveTableRegistry,
    provider
  );
  const curve = await ethers.getContractAt(
    "ChunkedCurveTable",
    deployment.contracts.curveTable,
    provider
  );
  const nodeSale = await ethers.getContractAt(
    "SeedXProject",
    deployment.contracts.demoNodeSaleProjectSXRN,
    provider
  );
  const trading = await ethers.getContractAt(
    "SeedXProject",
    deployment.contracts.demoTradingProjectSXRT,
    provider
  );
  const expectedCurve = standardProductionCurve(10n ** 18n, 10n ** 6n);
  const expectedParamsHash = standardProductionParamsHash(ethers, expectedCurve.params);
  const expectedPointsHash = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256[]", "uint256[]"],
      [expectedCurve.supplies, expectedCurve.prices]
    )
  );
  const tier = await platform.scaleTiers(deployment.params.scaleTier);
  const tierPolicy = await platform.tierEconomicPolicy(deployment.params.scaleTier);
  const taxPolicy = await trading.taxPolicy();
  const multisigDeployment = deployment.transactions.deployments.platformMultisig;
  const multisigDeploymentReceipt = await provider.getTransactionReceipt(multisigDeployment.txHash);
  if (
    multisigDeploymentReceipt?.status !== 1 ||
    ethers.getAddress(multisigDeploymentReceipt.contractAddress) !==
      ethers.getAddress(deployment.contracts.platformMultisig)
  ) {
    throw new Error("Multisig deployment receipt mismatch");
  }
  const initialRecipientEvent = multisigDeploymentReceipt.logs
    .map((log) => {
      try {
        return multisig.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event) => event?.name === "RevenueRecipientUpdated");

  const checks = {
    stableToken: await platform.stableToken(),
    stableDecimals: Number(await platform.stableDecimals()),
    stableUnit: (await platform.stableUnit()).toString(),
    graduationVenue: Number(await platform.graduationVenue()),
    trustedGraduationAdapter: await platform.trustedGraduationAdapter(),
    hook: await adapter.hook(),
    nodeSaleProjectState: Number(await nodeSale.projectState()),
    tradingProjectState: Number(await trading.projectState()),
    curveFinalized: await curve.finalized(),
    curveProductionTable: await curve.productionTable(),
    curvePointCount: Number(await curve.pointCount()),
    curveParamsHash: await curve.paramsHash(),
    curvePointsHash: await curve.pointsHash(),
    tierVersion: Number(await platform.scaleTierVersion(deployment.params.scaleTier)),
    floorAllocationBps: Number(await trading.floorAllocationBps()),
    ratchetThresholdBps: Number(await trading.ratchetThresholdBps())
  };
  if (checks.stableToken !== deployment.contracts.usdGTest) throw new Error("Stable token mismatch");
  if (
    initialRecipientEvent?.args.previousRecipient !== ethers.ZeroAddress ||
    ethers.getAddress(initialRecipientEvent.args.newRecipient) !==
      ethers.getAddress(deployment.roles.initialRevenueRecipient)
  ) {
    throw new Error("Initial revenue recipient mismatch");
  }
  if (checks.stableDecimals !== 6 || checks.stableUnit !== "1000000") throw new Error("Stable decimals mismatch");
  if (checks.graduationVenue !== 1) throw new Error("Graduation venue mismatch");
  if (checks.trustedGraduationAdapter !== deployment.contracts.uniswapV4GraduationAdapterTestOnly) {
    throw new Error("Trusted adapter mismatch");
  }
  if (checks.hook !== deployment.contracts.seedXUniswapV4HookTestOnly) throw new Error("Hook mismatch");
  if ((BigInt(checks.hook) & ALL_HOOK_MASK) !== HOOK_FLAGS) throw new Error("Hook flags mismatch");
  if (checks.nodeSaleProjectState !== 0 || checks.tradingProjectState !== 2) {
    throw new Error("Demo project state mismatch");
  }
  if (
    deployment.params.curveModel !== STANDARD_CURVE_MODEL ||
    deployment.params.curveProductionTable !== true ||
    Number(deployment.params.curvePointCount) !== 513 ||
    Number(deployment.params.curveShoulderIntervals) !== STANDARD_SHOULDER_INTERVALS ||
    deployment.params.curveParamsHash !== expectedParamsHash ||
    deployment.params.curvePointsHash !== expectedPointsHash ||
    checks.curveFinalized !== true ||
    checks.curveProductionTable !== true ||
    checks.curvePointCount !== 513 ||
    checks.curveParamsHash !== expectedParamsHash ||
    checks.curvePointsHash !== expectedPointsHash ||
    !(await registry.isRegistered(deployment.contracts.curveTable, expectedParamsHash, expectedPointsHash)) ||
    !tier.enabled ||
    tier.curveParamsHash !== expectedParamsHash ||
    tier.curvePointsHash !== expectedPointsHash
  ) {
    throw new Error("Robinhood V2 production curve mismatch");
  }
  for (const [name, expected] of Object.entries(expectedCurve.params)) {
    if (BigInt(deployment.params.curveParameters?.[name]) !== expected) {
      throw new Error(`Robinhood V2 curve parameter ${name} mismatch`);
    }
  }
  for (const [name, expected] of Object.entries({
    x1: expectedCurve.params.x1,
    priceAtX1: expectedCurve.params.fOpen,
    x2: expectedCurve.params.x2,
    priceAtX2: expectedCurve.prices[expectedCurve.prices.length - 2],
    sRef: expectedCurve.params.sRef,
    priceAtSRef: expectedCurve.params.pRef
  })) {
    if (BigInt(deployment.params.curveAnchors?.[name]) !== expected) {
      throw new Error(`Robinhood V2 curve anchor ${name} mismatch`);
    }
  }
  for (const [name, expected] of Object.entries(ECONOMIC_POLICY)) {
    if (Number(deployment.params.economicPolicy?.[name]) !== expected) {
      throw new Error(`Robinhood V2 economic policy ${name} mismatch`);
    }
  }
  if (
    checks.tierVersion !== 2 ||
    tierPolicy.buyFeeRate !== BigInt(ECONOMIC_POLICY.buyFeeRate) ||
    tierPolicy.sellFeeRate !== BigInt(ECONOMIC_POLICY.sellFeeRate) ||
    tierPolicy.profitTaxRate !== BigInt(ECONOMIC_POLICY.profitTaxRate) ||
    await trading.buyFeeRate() !== BigInt(ECONOMIC_POLICY.buyFeeRate) ||
    await trading.sellFeeRate() !== BigInt(ECONOMIC_POLICY.sellFeeRate) ||
    await trading.profitTaxRate() !== BigInt(ECONOMIC_POLICY.profitTaxRate) ||
    await trading.feeFloorBps() !== BigInt(ECONOMIC_POLICY.floorBps) ||
    await trading.feePlatformBps() !== BigInt(ECONOMIC_POLICY.platformBps) ||
    await trading.feeNodeBps() + await trading.feeIssuerBps() !== BigInt(ECONOMIC_POLICY.flexibleBps) ||
    taxPolicy.floorBps !== BigInt(ECONOMIC_POLICY.floorBps) ||
    taxPolicy.platformBps !== BigInt(ECONOMIC_POLICY.platformBps) ||
    taxPolicy.nodeBps + taxPolicy.issuerBps !== BigInt(ECONOMIC_POLICY.flexibleBps) ||
    checks.floorAllocationBps !== FLOOR_ALLOCATION_BPS ||
    checks.ratchetThresholdBps !== RATCHET_THRESHOLD_BPS
  ) {
    throw new Error("Robinhood V2 economic policy mismatch");
  }
  if (deployment.status.graduationTestedOnRobinhoodTestnet !== false) {
    throw new Error("Robinhood testnet graduation must remain explicitly untested");
  }

  console.log(JSON.stringify({
    verified: true,
    chainId: Number(network.chainId),
    sourceBundleHash: deployment.build.sourceBundleHash,
    contracts: deployment.contracts,
    checks,
    graduationTestedOnRobinhoodTestnet: false
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
