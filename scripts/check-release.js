const fs = require("fs");
const path = require("path");
const { Interface } = require("ethers");

const root = path.join(__dirname, "..");
const projectArtifactPath = path.join(root, "artifacts/contracts/project/SeedXProject.sol/SeedXProject.json");
const projectDebugPath = path.join(root, "artifacts/contracts/project/SeedXProject.sol/SeedXProject.dbg.json");
const platformArtifactPath = path.join(root, "artifacts/contracts/platform/SeedXPlatform.sol/SeedXPlatform.json");
const multisigArtifactPath = path.join(root, "artifacts/contracts/platform/PlatformMultisig.sol/PlatformMultisig.json");
const multisigAbiPath = path.join(root, "abi/PlatformMultisig.json");
const backendMultisigAbiPath = path.join(root, "backend/chainabi/abi/multisig.json");
const frontendMultisigAbiPath = path.join(
  root,
  "frontend/packages/web3/src/abi/platformMultisig.json"
);
const registryArtifactPath = path.join(root, "artifacts/contracts/curve/CurveTableRegistry.sol/CurveTableRegistry.json");
const chunkedCurveArtifactPath = path.join(
  root,
  "artifacts/contracts/curve/ChunkedCurveTable.sol/ChunkedCurveTable.json"
);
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

function readExportedAbi(filePath) {
  const exported = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const abi = Array.isArray(exported) ? exported : exported.abi;
  if (!Array.isArray(abi)) fail(`${path.relative(root, filePath)} does not contain an ABI array`);
  return abi;
}

function assertAbiMatchesArtifact(filePath, exportedAbi, artifactAbi) {
  if (JSON.stringify(exportedAbi) !== JSON.stringify(artifactAbi)) {
    fail(`${path.relative(root, filePath)} does not match the compiled PlatformMultisig artifact`);
  }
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
  for (const exportedPath of [
    multisigAbiPath,
    backendMultisigAbiPath,
    frontendMultisigAbiPath
  ]) {
    assertAbiMatchesArtifact(exportedPath, readExportedAbi(exportedPath), multisig.abi);
  }
  const registry = JSON.parse(fs.readFileSync(registryArtifactPath, "utf8"));
  const chunkedCurve = JSON.parse(fs.readFileSync(chunkedCurveArtifactPath, "utf8"));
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
  const pledgePositionAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "pledgePosition"
  );
  const vestingConfigAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "vestingConfig"
  );
  const zeroCostBalanceAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "zeroCostBalance"
  );
  const claimableFeesAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "claimableFees"
  );
  const claimableTaxesAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "claimableTaxes"
  );
  const initializeAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "initialize"
  );
  const claimAltTokenAbi = project.abi.find((item) => item.type === "function" && item.name === "claimAltToken");
  const proposalSnapshotNodeEpochAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "proposalSnapshotNodeEpoch"
  );
  const floorAllocationBpsAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "floorAllocationBps"
  );
  const ratchetThresholdBpsAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "ratchetThresholdBps"
  );
  const taxPolicyAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "taxPolicy"
  );
  const tierAbi = platform.abi.find((item) => item.type === "function" && item.name === "setScaleTier");
  const tierGetterAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "scaleTiers"
  );
  const tierVersionAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "scaleTierVersion"
  );
  const tierEconomicPolicyAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "tierEconomicPolicy"
  );
  const setTierEconomicPolicyAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "setTierEconomicPolicy"
  );
  const tierEconomicPolicyUpdatedAbi = platform.abi.find(
    (item) => item.type === "event" && item.name === "TierEconomicPolicyUpdated"
  );
  const tierDistributionPolicyAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "tierDistributionPolicy"
  );
  const setTierDistributionPolicyAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "setTierDistributionPolicy"
  );
  const tierDistributionPolicyUpdatedAbi = platform.abi.find(
    (item) => item.type === "event" && item.name === "TierDistributionPolicyUpdated"
  );
  const floorRatchetAbi = project.abi.find(
    (item) => item.type === "event" && item.name === "FloorRatchet"
  );
  const floorRatchetSkippedAbi = project.abi.find(
    (item) => item.type === "event" && item.name === "FloorRatchetSkipped"
  );
  const floorPoolReconciledAbi = project.abi.find(
    (item) => item.type === "event" && item.name === "FloorPoolReconciled"
  );
  const ratchetThresholdUpdatedAbi = project.abi.find(
    (item) => item.type === "event" && item.name === "RatchetThresholdUpdated"
  );
  const graduationVenueAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "graduationVenue"
  );
  const nodeRaiseTargetAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "nodeRaiseTarget"
  );
  const createProjectAbi = platform.abi.find(
    (item) => item.type === "function" && item.name === "createProject"
  );
  const invariantErrorAbi = project.abi.find(
    (item) => item.type === "error" && item.name === "InvariantViolation"
  );
  const unauthorizedErrorAbi = project.abi.find(
    (item) => item.type === "error" && item.name === "Unauthorized"
  );
  const legacyContractCallerErrorAbi = platform.abi.find(
    (item) => item.type === "error" && item.name === "ContractCaller"
  );
  const triggerGraduationAbi = project.abi.find(
    (item) => item.type === "function" && item.name === "triggerGraduation"
  );
  const replaceSignerAbi = multisig.abi.find((item) => item.type === "function" && item.name === "replaceSigner");
  const batchClaimPlatformRevenueAbi = multisig.abi.find(
    (item) => item.type === "function" && item.name === "batchClaimPlatformRevenue"
  );
  const revenueRecipientAbi = multisig.abi.find(
    (item) => item.type === "function" && item.name === "revenueRecipient"
  );
  const updateRevenueRecipientAbi = multisig.abi.find(
    (item) => item.type === "function" && item.name === "updateRevenueRecipient"
  );
  const executePlatformRevenueClaimAbi = multisig.abi.find(
    (item) => item.type === "function" && item.name === "executePlatformRevenueClaim"
  );
  const getSignersAbi = multisig.abi.find(
    (item) => item.type === "function" && item.name === "getSigners"
  );
  const thresholdAbi = multisig.abi.find(
    (item) => item.type === "function" && item.name === "threshold"
  );
  const configVersionAbi = multisig.abi.find(
    (item) => item.type === "function" && item.name === "configVersion"
  );
  const revenueRecipientUpdatedAbi = multisig.abi.find(
    (item) => item.type === "event" && item.name === "RevenueRecipientUpdated"
  );
  const revenueForwardedAbi = multisig.abi.find(
    (item) => item.type === "event" && item.name === "PlatformRevenueForwarded"
  );
  const multisigConstructorAbi = multisig.abi.find((item) => item.type === "constructor");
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
  if (
    !pledgePositionAbi ||
    pledgePositionAbi.inputs.length !== 1 ||
    pledgePositionAbi.inputs[0].type !== "address" ||
    pledgePositionAbi.outputs.map((output) => output.name).join(",") !==
      "amount,debt,costBasis" ||
    pledgePositionAbi.outputs.some((output) => output.type !== "uint256")
  ) {
    fail("SeedXProject ABI is missing pledgePosition(address)");
  }
  if (
    !vestingConfigAbi ||
    vestingConfigAbi.inputs.length !== 0 ||
    vestingConfigAbi.outputs.map((output) => `${output.name}:${output.type}`).join(",") !==
      "nodeVestingCliffDuration:uint256,nodeVestingTotalDuration:uint256"
  ) {
    fail("SeedXProject ABI is missing vestingConfig()");
  }
  for (const [name, abi] of [
    ["floorAllocationBps", floorAllocationBpsAbi],
    ["ratchetThresholdBps", ratchetThresholdBpsAbi]
  ]) {
    if (
      !abi ||
      abi.inputs.length !== 0 ||
      abi.outputs.length !== 1 ||
      abi.outputs[0].type !== "uint16" ||
      abi.stateMutability !== "view"
    ) {
      fail(`SeedXProject ABI is missing ${name}()`);
    }
  }
  if (
    !taxPolicyAbi ||
    taxPolicyAbi.inputs.length !== 0 ||
    taxPolicyAbi.outputs.map((output) => `${output.name}:${output.type}`).join(",") !==
      "floorBps:uint16,nodeBps:uint16,issuerBps:uint16,platformBps:uint16"
  ) {
    fail("SeedXProject ABI is missing taxPolicy()");
  }
  for (const [name, abi] of [
    ["claimableFees", claimableFeesAbi],
    ["claimableTaxes", claimableTaxesAbi]
  ]) {
    if (
      !abi ||
      abi.inputs.length !== 1 ||
      abi.inputs[0].type !== "address" ||
      abi.outputs.length !== 1 ||
      abi.outputs[0].type !== "uint256" ||
      abi.stateMutability !== "view"
    ) {
      fail(`SeedXProject ABI is missing ${name}(address)`);
    }
  }
  const forbiddenProjectGetters = [
    "pledgedAmount",
    "pledgeDebt",
    "pledgeCostBasis",
    "accFeePerNode",
    "accTaxPerNode",
    "nodeFeeDebt",
    "nodeTaxDebt",
    "claimableNodeFees",
    "claimableNodeTaxes",
    "maxNodePurchaseBps",
    "maxSingleBuy",
    "tradeAndVestingConfig"
  ];
  for (const name of forbiddenProjectGetters) {
    if (project.abi.some((item) => item.type === "function" && item.name === name)) {
      fail(`SeedXProject compact ABI unexpectedly exposes ${name}`);
    }
  }
  if (
    project.abi.some((item) => item.type === "error" && item.name === "SingleTradeLimit") ||
    project.abi.some((item) => JSON.stringify(item).includes("maxSingleTradeBps")) ||
    platform.abi.some((item) => JSON.stringify(item).includes("maxSingleTradeBps")) ||
    platform.abi.some((item) => JSON.stringify(item).includes("maxSingleBuy"))
  ) {
    fail("Release ABI still exposes a removed transaction-limit field or error");
  }
  const expectedTierInputs = [
    ["scaleTier", "bytes32"],
    ["curveTable", "address"],
    ["graduationAdapter", "address"],
    ["fOpen", "uint256"],
    ["minNodeCount", "uint256"],
    ["defaultNodeCount", "uint256"],
    ["maxNodeCount", "uint256"],
    ["minNodePrice", "uint256"],
    ["defaultNodePrice", "uint256"],
    ["maxNodePrice", "uint256"],
    ["nodeSaleDuration", "uint256"],
    ["nodeVestingCliffDuration", "uint256"],
    ["nodeVestingTotalDuration", "uint256"],
    ["governanceVotingPeriod", "uint256"],
    ["governanceTimelock", "uint256"],
    ["graduationMinTradingDuration", "uint256"],
    ["graduationNotice", "uint256"],
    ["graduationVolumeWindow", "uint256"],
    ["graduationTurnoverThresholdBps", "uint256"],
    ["curveParamsHash", "bytes32"],
    ["curvePointsHash", "bytes32"],
    ["enabled", "bool"]
  ];
  if (
    !tierAbi ||
    tierAbi.inputs.length !== expectedTierInputs.length ||
    tierAbi.inputs.some(
      (input, index) =>
        input.name !== expectedTierInputs[index][0] ||
        input.type !== expectedTierInputs[index][1]
    )
  ) {
    fail("SeedXPlatform setScaleTier ABI does not match the release schema");
  }
  if (
    !tierGetterAbi ||
    tierGetterAbi.inputs.length !== 1 ||
    tierGetterAbi.inputs[0].type !== "bytes32" ||
    tierGetterAbi.outputs.length !== expectedTierInputs.length - 1 ||
    tierGetterAbi.outputs.some(
      (output, index) =>
        output.name !== expectedTierInputs[index + 1][0] ||
        output.type !== expectedTierInputs[index + 1][1]
    )
  ) {
    fail("SeedXPlatform scaleTiers ABI does not match the release schema");
  }
  const initializeComponents = initializeAbi?.inputs[0]?.components ?? [];
  for (const [name, type] of [
    ["maxNodesPerAddress", "uint256"],
    ["nodeVestingCliffDuration", "uint256"],
    ["nodeVestingTotalDuration", "uint256"]
  ]) {
    const field = initializeComponents.find((component) => component.name === name);
    if (!field || field.type !== type) {
      fail(`SeedXProject initialize ABI is missing ${name}`);
    }
  }
  const createComponents = createProjectAbi?.inputs[0]?.components ?? [];
  const expectedCreateComponents = [
    ["tokenName", "string"],
    ["tokenSymbol", "string"],
    ["scaleTier", "bytes32"],
    ["nodeCount", "uint256"],
    ["nodePrice", "uint256"],
    ["maxNodesPerAddress", "uint256"],
    ["altToken", "address"],
    ["altTokenPerNode", "uint256"],
    ["minSingleBuy", "uint256"],
    ["feeNodeBps", "uint16"],
    ["feeIssuerBps", "uint16"],
    ["taxNodeBps", "uint16"],
    ["taxIssuerBps", "uint16"],
    ["maxCreationFee", "uint256"],
    ["expectedTierVersion", "uint64"],
    ["deadline", "uint256"]
  ];
  if (
    createComponents.length !== expectedCreateComponents.length ||
    createComponents.some(
      (component, index) =>
        component.name !== expectedCreateComponents[index][0] ||
        component.type !== expectedCreateComponents[index][1]
    )
  ) {
    fail("SeedXPlatform createProject ABI does not match the V2 release schema");
  }
  for (const removed of [
    "maxSingleBuy",
    "maxSingleTradeBps",
    "maxNodePurchaseBps"
  ]) {
    if (
      initializeComponents.some((component) => component.name === removed) ||
      createComponents.some((component) => component.name === removed)
    ) {
      fail(`Release tuple still exposes removed field ${removed}`);
    }
  }
  for (const removed of [
    "buyFeeRate",
    "sellFeeRate",
    "profitTaxRate",
    "feeFloorBps",
    "feePlatformBps",
    "taxFloorBps",
    "taxPlatformBps"
  ]) {
    if (createComponents.some((component) => component.name === removed)) {
      fail(`SeedXPlatform createProject tuple still exposes admin-owned field ${removed}`);
    }
  }
  if (!tierVersionAbi || tierVersionAbi.outputs[0]?.type !== "uint64") {
    fail("SeedXPlatform ABI is missing scaleTierVersion(bytes32)");
  }
  if (
    !setTierEconomicPolicyAbi ||
    setTierEconomicPolicyAbi.inputs.map((input) => `${input.name}:${input.type}`).join(",") !==
      "scaleTier:bytes32,buyFeeRate:uint256,sellFeeRate:uint256,profitTaxRate:uint256" ||
    setTierEconomicPolicyAbi.stateMutability !== "nonpayable"
  ) {
    fail("SeedXPlatform ABI is missing setTierEconomicPolicy(bytes32,uint256,uint256,uint256)");
  }
  const tierPolicyOutputs = tierEconomicPolicyAbi?.outputs?.[0]?.components ?? [];
  if (
    !tierEconomicPolicyAbi ||
    tierEconomicPolicyAbi.inputs.length !== 1 ||
    tierEconomicPolicyAbi.inputs[0].type !== "bytes32" ||
    tierPolicyOutputs.map((output) => `${output.name}:${output.type}`).join(",") !==
      "buyFeeRate:uint256,sellFeeRate:uint256,profitTaxRate:uint256"
  ) {
    fail("SeedXPlatform ABI is missing tierEconomicPolicy(bytes32)");
  }
  if (
    tierEconomicPolicyUpdatedAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}`)
      .join(",") !==
      "scaleTier:bytes32,buyFeeRate:uint256,sellFeeRate:uint256,profitTaxRate:uint256,version:uint64"
  ) {
    fail("SeedXPlatform ABI is missing TierEconomicPolicyUpdated");
  }
  if (
    !setTierDistributionPolicyAbi ||
    setTierDistributionPolicyAbi.inputs
      .map((input) => `${input.name}:${input.type}`)
      .join(",") !==
      "scaleTier:bytes32,floorBps:uint16,nodeBps:uint16,issuerBps:uint16,platformBps:uint16" ||
    setTierDistributionPolicyAbi.stateMutability !== "nonpayable"
  ) {
    fail(
      "SeedXPlatform ABI is missing setTierDistributionPolicy(bytes32,uint16,uint16,uint16,uint16)"
    );
  }
  const tierDistributionOutputs =
    tierDistributionPolicyAbi?.outputs?.[0]?.components ?? [];
  if (
    !tierDistributionPolicyAbi ||
    tierDistributionPolicyAbi.inputs.length !== 1 ||
    tierDistributionPolicyAbi.inputs[0].type !== "bytes32" ||
    tierDistributionOutputs
      .map((output) => `${output.name}:${output.type}`)
      .join(",") !==
      "floorBps:uint16,nodeBps:uint16,issuerBps:uint16,platformBps:uint16"
  ) {
    fail("SeedXPlatform ABI is missing tierDistributionPolicy(bytes32)");
  }
  if (
    tierDistributionPolicyUpdatedAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}`)
      .join(",") !==
      "scaleTier:bytes32,floorBps:uint16,nodeBps:uint16,issuerBps:uint16,platformBps:uint16,version:uint64" ||
    tierDistributionPolicyUpdatedAbi?.inputs?.[0]?.indexed !== true ||
    tierDistributionPolicyUpdatedAbi?.inputs?.slice(1).some((input) => input.indexed)
  ) {
    fail("SeedXPlatform ABI is missing TierDistributionPolicyUpdated");
  }
  const platformInterface = new Interface(platform.abi);
  for (const [signature, expectedSelector] of [
    [
      "setTierDistributionPolicy(bytes32,uint16,uint16,uint16,uint16)",
      "0x3d5ad431"
    ],
    ["tierDistributionPolicy(bytes32)", "0x27239b13"],
    [
      "setTierEconomicPolicy(bytes32,uint256,uint256,uint256)",
      "0xa3c49e82"
    ],
    [
      "createProject((string,string,bytes32,uint256,uint256,uint256,address,uint256,uint256,uint16,uint16,uint16,uint16,uint256,uint64,uint256))",
      "0xb64640a7"
    ]
  ]) {
    if (platformInterface.getFunction(signature)?.selector !== expectedSelector) {
      fail(`${signature} selector changed from ${expectedSelector}`);
    }
  }
  const projectInterface = new Interface(project.abi);
  for (const [signature, expectedSelector] of [
    ["subscribeNode(uint256)", "0xc475568c"],
    ["buy(uint256,uint256)", "0xd6febde8"],
    ["sell(uint256,uint256)", "0xd79875eb"],
    ["pledgeBuy(uint256,uint256,uint256)", "0x45bd87e8"],
    ["lockNode(uint256)", "0x643e9943"]
  ]) {
    if (projectInterface.getFunction(signature)?.selector !== expectedSelector) {
      fail(`${signature} selector changed from ${expectedSelector}`);
    }
  }
  if (
    floorRatchetAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}`)
      .join(",") !==
      "oldFloorPrice:uint256,newFloorPrice:uint256,floorPool:uint256,totalSupplyAtRatchet:uint256" ||
    floorRatchetSkippedAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}`)
      .join(",") !==
      "floorPrice:uint256,candidateFloorPrice:uint256,floorPool:uint256,totalSupplyAtRatchet:uint256" ||
    floorPoolReconciledAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}`)
      .join(",") !== "excess:uint256" ||
    ratchetThresholdUpdatedAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}`)
      .join(",") !== "oldThresholdBps:uint16,newThresholdBps:uint16"
  ) {
    fail("SeedXProject ABI is missing V2 ratchet events");
  }
  if (!graduationVenueAbi || graduationVenueAbi.outputs[0]?.type !== "uint8") {
    fail("SeedXPlatform ABI is missing graduationVenue()");
  }
  if (!nodeRaiseTargetAbi || nodeRaiseTargetAbi.outputs[0]?.type !== "uint256") {
    fail("SeedXPlatform ABI is missing nodeRaiseTarget()");
  }
  if (!invariantErrorAbi || invariantErrorAbi.inputs[0]?.type !== "uint8") {
    fail("SeedXProject ABI is missing InvariantViolation(uint8)");
  }
  if (!unauthorizedErrorAbi || unauthorizedErrorAbi.inputs.length !== 0) {
    fail("SeedXProject ABI is missing Unauthorized()");
  }
  if (!legacyContractCallerErrorAbi || legacyContractCallerErrorAbi.inputs.length !== 0) {
    fail("SeedXPlatform ABI must retain the inert ContractCaller() compatibility error");
  }
  if (
    !triggerGraduationAbi ||
    triggerGraduationAbi.inputs.length !== 0 ||
    triggerGraduationAbi.stateMutability !== "nonpayable"
  ) {
    fail("SeedXProject ABI is missing triggerGraduation()");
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
  const revenueClaimComponents = batchClaimPlatformRevenueAbi?.inputs[0]?.components ?? [];
  if (
    !batchClaimPlatformRevenueAbi ||
    batchClaimPlatformRevenueAbi.inputs.length !== 1 ||
    batchClaimPlatformRevenueAbi.inputs[0].type !== "tuple[]" ||
    revenueClaimComponents.map((component) => `${component.name}:${component.type}`).join(",") !==
      "project:address,claimFees:bool,claimTaxes:bool" ||
    batchClaimPlatformRevenueAbi.outputs.map((output) => `${output.name}:${output.type}`).join(",") !==
      "successfulClaims:uint256,failedClaims:uint256"
  ) {
    fail("PlatformMultisig ABI is missing batchClaimPlatformRevenue((address,bool,bool)[])");
  }
  if (
    revenueRecipientAbi?.outputs[0]?.type !== "address" ||
    updateRevenueRecipientAbi?.inputs[0]?.type !== "address" ||
    executePlatformRevenueClaimAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}`)
      .join(",") !== "project:address,claimSelector:bytes4" ||
    executePlatformRevenueClaimAbi?.outputs
      ?.map((output) => `${output.name}:${output.type}`)
      .join(",") !== "success:bool,result:bytes" ||
    getSignersAbi?.outputs[0]?.type !== "address[]" ||
    thresholdAbi?.outputs[0]?.type !== "uint256" ||
    configVersionAbi?.outputs[0]?.type !== "uint256" ||
    revenueRecipientUpdatedAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}:${input.indexed}`)
      .join(",") !== "previousRecipient:address:true,newRecipient:address:true" ||
    revenueForwardedAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}:${input.indexed}`)
      .join(",") !==
      "project:address:true,token:address:true,recipient:address:true,revenueType:uint8:false,amount:uint256:false" ||
    multisigConstructorAbi?.inputs
      ?.map((input) => `${input.name}:${input.type}`)
      .join(",") !== "initialSigners:address[],initialThreshold:uint256,initialRevenueRecipient:address"
  ) {
    fail("PlatformMultisig ABI is missing mutable recipient routing");
  }
  const multisigInterface = new Interface(multisig.abi);
  for (const [signature, expectedSelector] of [
    ["submit(address,uint256,bytes)", "0x14de327f"],
    ["approve(uint256)", "0xb759f954"],
    ["execute(uint256)", "0xfe0d94c1"],
    ["executePlatformRevenueClaim(address,bytes4)", "0x8eca1017"],
    ["batchClaimPlatformRevenue((address,bool,bool)[])", "0x23cb1b1f"],
    ["revenueRecipient()", "0x3b26314d"],
    ["updateRevenueRecipient(address)", "0x5a52684f"]
  ]) {
    if (multisigInterface.getFunction(signature)?.selector !== expectedSelector) {
      fail(`PlatformMultisig ${signature} selector changed from ${expectedSelector}`);
    }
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
  for (const [name, outputType] of [
    ["finalized", "bool"],
    ["productionTable", "bool"],
    ["pointCount", "uint256"]
  ]) {
    const method = chunkedCurve.abi.find(
      (item) => item.type === "function" && item.name === name
    );
    if (
      !method ||
      method.inputs.length !== 0 ||
      method.outputs.length !== 1 ||
      method.outputs[0].type !== outputType
    ) {
      fail(`ChunkedCurveTable ABI is missing ${name}()`);
    }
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
