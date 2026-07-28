const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const { HOOK_FLAGS, ALL_HOOK_MASK } = require("./lib/uniswap-v4-hook");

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
  const adapter = await ethers.getContractAt(
    "UniswapV4GraduationAdapter",
    deployment.contracts.uniswapV4GraduationAdapterTestOnly,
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

  const checks = {
    stableToken: await platform.stableToken(),
    stableDecimals: Number(await platform.stableDecimals()),
    stableUnit: (await platform.stableUnit()).toString(),
    graduationVenue: Number(await platform.graduationVenue()),
    trustedGraduationAdapter: await platform.trustedGraduationAdapter(),
    hook: await adapter.hook(),
    nodeSaleProjectState: Number(await nodeSale.projectState()),
    tradingProjectState: Number(await trading.projectState())
  };
  if (checks.stableToken !== deployment.contracts.usdGTest) throw new Error("Stable token mismatch");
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
