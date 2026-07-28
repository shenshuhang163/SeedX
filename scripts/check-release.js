const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const projectArtifactPath = path.join(root, "artifacts/contracts/project/SeedXProject.sol/SeedXProject.json");
const projectDebugPath = path.join(root, "artifacts/contracts/project/SeedXProject.sol/SeedXProject.dbg.json");
const platformArtifactPath = path.join(root, "artifacts/contracts/platform/SeedXPlatform.sol/SeedXPlatform.json");
const multisigArtifactPath = path.join(root, "artifacts/contracts/platform/PlatformMultisig.sol/PlatformMultisig.json");
const registryArtifactPath = path.join(root, "artifacts/contracts/curve/CurveTableRegistry.sol/CurveTableRegistry.json");
const adapterArtifactPath = path.join(
  root,
  "artifacts/contracts/adapters/PancakeInfinityCLGraduationAdapter.sol/PancakeInfinityCLGraduationAdapter.json"
);
const uniswapAdapterArtifactPath = path.join(
  root,
  "artifacts/contracts/adapters/UniswapV4GraduationAdapter.sol/UniswapV4GraduationAdapter.json"
);
const uniswapHookArtifactPath = path.join(
  root,
  "artifacts/contracts/adapters/SeedXUniswapV4Hook.sol/SeedXUniswapV4Hook.json"
);

function fail(message) {
  throw new Error(message);
}

function main() {
  const debug = JSON.parse(fs.readFileSync(projectDebugPath, "utf8"));
  const buildInfo = JSON.parse(fs.readFileSync(path.resolve(path.dirname(projectDebugPath), debug.buildInfo), "utf8"));
  const settings = buildInfo.input.settings;
  if (settings.evmVersion !== "paris" || settings.viaIR !== true) fail("Compiler must use evmVersion=paris and viaIR=true");
  if (!settings.optimizer.enabled || settings.optimizer.runs !== 0) fail("Optimizer must be enabled with runs=0");

  const project = JSON.parse(fs.readFileSync(projectArtifactPath, "utf8"));
  const platform = JSON.parse(fs.readFileSync(platformArtifactPath, "utf8"));
  const multisig = JSON.parse(fs.readFileSync(multisigArtifactPath, "utf8"));
  const registry = JSON.parse(fs.readFileSync(registryArtifactPath, "utf8"));
  const adapter = JSON.parse(fs.readFileSync(adapterArtifactPath, "utf8"));
  const uniswapAdapter = JSON.parse(fs.readFileSync(uniswapAdapterArtifactPath, "utf8"));
  const uniswapHook = JSON.parse(fs.readFileSync(uniswapHookArtifactPath, "utf8"));
  const runtimeBytes = (project.deployedBytecode.length - 2) / 2;
  const remainingBytes = 24_576 - runtimeBytes;
  if (runtimeBytes > 24_000) fail(`SeedXProject runtime is too close to EIP-170: ${runtimeBytes} bytes`);
  const platformInitcodeBytes = (platform.bytecode.length - 2) / 2;
  if (platformInitcodeBytes > 49_152) fail(`SeedXPlatform initcode exceeds EIP-3860: ${platformInitcodeBytes} bytes`);
  for (const [label, artifact] of [
    ["UniswapV4GraduationAdapter", uniswapAdapter],
    ["SeedXUniswapV4Hook", uniswapHook]
  ]) {
    const bytes = (artifact.deployedBytecode.length - 2) / 2;
    if (bytes > 24_576) fail(`${label} runtime exceeds EIP-170: ${bytes} bytes`);
  }

  const projectAbi = project.abi.find((item) => item.type === "function" && item.name === "pledgeBuy");
  const zeroCostBalanceAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "zeroCostBalance"
  );
  const claimAltTokenAbi = project.abi.find((item) => item.type === "function" && item.name === "claimAltToken");
  const proposalSnapshotNodeEpochAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "proposalSnapshotNodeEpoch"
  );
  const tierAbi = platform.abi.find((item) => item.type === "function" && item.name === "setScaleTier");
  const tierVersionAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "scaleTierVersion"
  );
  const graduationVenueAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "graduationVenue"
  );
  const createProjectAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "createProject"
  );
  const invariantErrorAbi = project.abi.find(
    (item) => item.type === "error" && item.name === "InvariantViolation"
  );
  const replaceSignerAbi = multisig.abi.find((item) => item.type === "function" && item.name === "replaceSigner");
  const registryCheckAbi = registry.abi.find((item) => item.type === "function" && item.name === "isRegistered");
  const productionFactoryAbi = registry.abi.find(
    (item) => item.type === "function" && item.name === "createProductionCurve"
  );
  const trustedAdapterAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "trustedGraduationAdapterCodeHash"
  );
  const tierCurveHashAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "curveCodeHashByTier"
  );
  const dependencyHashesAbi = adapter.abi.find(
    (item) => item.type === "function" && item.name === "dependencyCodeHashes"
  );
  if (!projectAbi || projectAbi.inputs.length !== 3 || projectAbi.inputs[2].name !== "maxUserPay") {
    fail("SeedXProject ABI is missing pledgeBuy maxUserPay");
  }
  if (!zeroCostBalanceAbi || zeroCostBalanceAbi.inputs.length !== 1) {
    fail("SeedXProject ABI is missing zeroCostBalance(address)");
  }
  if (!tierAbi || !tierAbi.inputs.some((input) => input.name === "curvePointsHash")) {
    fail("SeedXPlatform ABI is missing curvePointsHash");
  }
  const createComponents = createProjectAbi?.inputs[0]?.components ?? [];
  for (const field of ["maxCreationFee", "expectedTierVersion", "deadline"]) {
    if (!createComponents.some((component) => component.name === field)) {
      fail(`SeedXPlatform createProject ABI is missing ${field}`);
    }
  }
  if (!tierVersionAbi || tierVersionAbi.outputs[0]?.type !== "uint64") {
    fail("SeedXPlatform ABI is missing scaleTierVersion(bytes32)");
  }
  if (!graduationVenueAbi || graduationVenueAbi.outputs[0]?.type !== "uint8") {
    fail("SeedXPlatform ABI is missing graduationVenue()");
  }
  if (!invariantErrorAbi || invariantErrorAbi.inputs[0]?.type !== "uint8") {
    fail("SeedXProject ABI is missing InvariantViolation(uint8)");
  }
  if (!claimAltTokenAbi || claimAltTokenAbi.inputs.length !== 0) {
    fail("SeedXProject ABI is missing claimAltToken()");
  }
  if (!proposalSnapshotNodeEpochAbi || proposalSnapshotNodeEpochAbi.inputs.length !== 1) {
    fail("SeedXProject ABI is missing proposalSnapshotNodeEpoch(uint256)");
  }
  if (!replaceSignerAbi || replaceSignerAbi.inputs.length !== 2) {
    fail("PlatformMultisig ABI is missing replaceSigner(address,address)");
  }
  if (!registryCheckAbi || registryCheckAbi.inputs.length !== 3 || !productionFactoryAbi) {
    fail("CurveTableRegistry ABI is missing trusted factory checks");
  }
  if (!trustedAdapterAbi || !tierCurveHashAbi) {
    fail("SeedXPlatform ABI is missing dependency codehash getters");
  }
  if (!dependencyHashesAbi || dependencyHashesAbi.outputs.length !== 3) {
    fail("Pancake Adapter ABI is missing dependencyCodeHashes()");
  }

  const links = project.deployedLinkReferences["contracts/libraries/SeedXProjectRules.sol"]?.SeedXProjectRules;
  if (!links || links.length === 0) fail("SeedXProject is not linked to SeedXProjectRules");

  console.log(`Compiler: solc 0.8.24, viaIR, optimizer runs=0, evmVersion=${settings.evmVersion}`);
  console.log(`SeedXProject runtime: ${runtimeBytes} bytes (${remainingBytes} bytes below EIP-170)`);
  console.log(`SeedXPlatform initcode: ${platformInitcodeBytes} bytes`);
  console.log(`SeedXProjectRules link references: ${links.length}`);
  console.log("Release checks passed");
}

main();
