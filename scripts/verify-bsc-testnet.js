const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");

const root = path.join(__dirname, "..");
const deploymentPath = path.join(root, "deployments", "bsc-testnet.json");

async function verify(label, contract, address, constructorArguments = [], libraries = {}) {
  if (!address) throw new Error(`Missing ${label} address in ${deploymentPath}`);
  try {
    await hre.run("verify:verify", { address, constructorArguments, contract, libraries });
    console.log(`${label}: verified ${address}`);
  } catch (error) {
    const message = String(error.message || error);
    if (/already verified/i.test(message)) {
      console.log(`${label}: already verified ${address}`);
      return;
    }
    throw error;
  }
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  if (deployment.network.chainId !== 97) throw new Error("Deployment is not BSC Testnet");
  if (deployment.compiler.evmVersion !== "paris") throw new Error("Deployment compiler metadata is incomplete");
  if (deployment.build?.sourceBundleHash !== computeSourceBundleHash(root)) {
    throw new Error("Local source does not match the deployed sourceBundleHash");
  }

  const c = deployment.contracts;
  const p = deployment.params;
  if (!c.seedXProjectRules) {
    throw new Error("Deployment predates the audit fixes; redeploy before source verification");
  }

  await verify(
    "SeedXProjectRules",
    "contracts/libraries/SeedXProjectRules.sol:SeedXProjectRules",
    c.seedXProjectRules
  );
  await verify(
    "SeedXProject implementation",
    "contracts/project/SeedXProject.sol:SeedXProject",
    c.seedXProjectImplementation,
    [],
    { "contracts/libraries/SeedXProjectRules.sol:SeedXProjectRules": c.seedXProjectRules }
  );
  await verify("MockUSDT", "contracts/mocks/MockUSDT.sol:MockUSDT", c.usdtTest);
  await verify(
    "CurveTableRegistry",
    "contracts/curve/CurveTableRegistry.sol:CurveTableRegistry",
    c.curveTableRegistry
  );
  await verify(
    "Standard debug CurveTable",
    "contracts/curve/CurveTable.sol:CurveTable",
    c.standardDebugCurveTable,
    [p.standardDebugCurve.paramsHash, p.standardDebugCurve.supplies, p.standardDebugCurve.prices, false]
  );
  await verify(
    "Standard production simulation CurveTable",
    "contracts/curve/ChunkedCurveTable.sol:ChunkedCurveTable",
    c.standardProdSimCurveTable,
    [p.standardProdSimCurve.paramsHash, deployment.deployer.owner]
  );
  await verify(
    "Pancake Infinity adapter",
    "contracts/adapters/PancakeInfinityCLGraduationAdapter.sol:PancakeInfinityCLGraduationAdapter",
    c.pancakeInfinityCLGraduationAdapter,
    [
      c.pancakeInfinityCLPositionManager,
      c.pancakeInfinityCLPoolManager,
      c.pancakeInfinityPermit2,
      p.infinityPoolFee,
      p.infinityTickSpacing
    ]
  );
  await verify(
    "SeedX Infinity hook",
    "contracts/adapters/SeedXInfinityHook.sol:SeedXInfinityHook",
    c.seedXInfinityHook,
    [c.pancakeInfinityCLPoolManager, c.pancakeInfinityCLPositionManager, c.pancakeInfinityCLGraduationAdapter]
  );
  await verify(
    "PlatformMultisig",
    "contracts/platform/PlatformMultisig.sol:PlatformMultisig",
    c.platformMultisig,
    [[deployment.deployer.owner, deployment.testAccounts[0].address, deployment.testAccounts[1].address], 2]
  );
  await verify(
    "SeedXPlatform",
    "contracts/platform/SeedXPlatform.sol:SeedXPlatform",
    c.seedXPlatform,
    [
      c.usdtTest,
      c.platformMultisig,
      deployment.deployer.platformAdmin,
      c.platformMultisig,
      c.seedXProjectImplementation,
      p.creationFee,
      c.curveTableRegistry,
      c.pancakeInfinityCLPositionManager,
      c.pancakeInfinityCLPoolManager,
      c.pancakeInfinityPermit2,
      p.infinityPoolFee,
      p.infinityTickSpacing,
      0,
      ethers.ZeroHash
    ]
  );

  console.log("Demo Project is an EIP-1167 clone; verifying the implementation is sufficient for source matching.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
