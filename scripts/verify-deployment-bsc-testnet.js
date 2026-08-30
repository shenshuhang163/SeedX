const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const { writeDeploymentEvidence } = require("./lib/deployment-evidence");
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
const root = path.join(__dirname, "..");
const deploymentPath = path.join(root, "deployments", "bsc-testnet.json");
const WAD = 10n ** 18n;
const STANDARD_SCALE_TIER_NAME = "standard-production-v2";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function linkedRuntime(artifact, libraries) {
  const bytes = artifact.deployedBytecode.slice(2).split("");
  for (const [source, names] of Object.entries(artifact.deployedLinkReferences)) {
    for (const [name, references] of Object.entries(names)) {
      const address = libraries[`${source}:${name}`] || libraries[name];
      assert(address, `Missing linked library ${source}:${name}`);
      const value = address.toLowerCase().replace(/^0x/, "");
      for (const reference of references) {
        bytes.splice(reference.start * 2, reference.length * 2, ...value);
      }
    }
  }
  return `0x${bytes.join("")}`;
}

function maskRuntime(runtime, ranges) {
  const bytes = runtime.slice(2).match(/.{2}/g);
  for (const { start, length } of ranges) {
    for (let index = start; index < start + length; index++) bytes[index] = "00";
  }
  return `0x${bytes.join("")}`;
}

async function immutableRanges(artifact) {
  const buildInfo = await hre.artifacts.getBuildInfo(`${artifact.sourceName}:${artifact.contractName}`);
  assert(buildInfo, `Missing build info for ${artifact.contractName}`);
  const references = buildInfo.output.contracts[artifact.sourceName][artifact.contractName]
    .evm.deployedBytecode.immutableReferences;
  return Object.values(references || {}).flat();
}

async function verifyRuntime(provider, label, address, artifactName, libraries = {}) {
  const artifact = await hre.artifacts.readArtifact(artifactName);
  const expected = linkedRuntime(artifact, libraries);
  const actual = await provider.getCode(address);
  const ranges = await immutableRanges(artifact);
  assert(actual !== "0x", `${label} has no deployed code`);
  assert(actual.length === expected.length, `${label} runtime length mismatch`);
  const expectedComparable = maskRuntime(expected, ranges);
  const actualComparable = maskRuntime(actual, ranges);
  assert(actualComparable.toLowerCase() === expectedComparable.toLowerCase(), `${label} runtime bytecode mismatch`);
  return {
    address,
    runtimeBytes: (actual.length - 2) / 2,
    immutableSlotsMasked: ranges.length,
    codeHash: ethers.keccak256(actual),
    comparableHash: ethers.keccak256(actualComparable)
  };
}

async function verifyCurvePoints(curve, expectedCurve) {
  const batchSize = 32;
  for (let start = 0; start < expectedCurve.supplies.length; start += batchSize) {
    const end = Math.min(start + batchSize, expectedCurve.supplies.length);
    const actualPoints = await Promise.all(
      Array.from({ length: end - start }, (_, offset) => curve.pointAt(start + offset))
    );
    for (let offset = 0; offset < actualPoints.length; offset++) {
      const index = start + offset;
      const [actualSupply, actualPrice] = actualPoints[offset];
      assert(actualSupply === expectedCurve.supplies[index], `Production curve supply mismatch at point ${index}`);
      assert(actualPrice === expectedCurve.prices[index], `Production curve price mismatch at point ${index}`);
    }
  }
}

async function verifyTransaction(provider, hash, label, expectedTo, expectedContractAddress) {
  assert(/^0x[0-9a-fA-F]{64}$/.test(hash || ""), `${label} has an invalid transaction hash`);
  const [transaction, receipt] = await Promise.all([
    provider.getTransaction(hash),
    provider.getTransactionReceipt(hash)
  ]);
  assert(transaction && receipt, `${label} transaction is missing`);
  assert(receipt.status === 1, `${label} transaction failed`);
  if (expectedTo === null) {
    assert(transaction.to === null, `${label} is not a contract deployment`);
  } else if (expectedTo) {
    assert(ethers.getAddress(transaction.to) === ethers.getAddress(expectedTo), `${label} target mismatch`);
  }
  if (expectedContractAddress) {
    assert(
      receipt.contractAddress && ethers.getAddress(receipt.contractAddress) === ethers.getAddress(expectedContractAddress),
      `${label} deployed address mismatch`
    );
  }
  return receipt.blockNumber;
}

async function verifyTransactionEvidence(provider, deployment) {
  const c = deployment.contracts;
  const t = deployment.transactions;
  let checked = 0;
  const deploymentTargets = {
    usdtTest: "usdtTest",
    curveTableRegistry: "curveTableRegistry",
    seedXProjectRules: "seedXProjectRules",
    seedXProjectImplementation: "seedXProjectImplementation",
    platformMultisig: "platformMultisig",
    seedXPlatform: "seedXPlatform"
  };
  for (const [transactionName, contractName] of Object.entries(deploymentTargets)) {
    await verifyTransaction(provider, t.deployments[transactionName], `deployments.${transactionName}`, null, c[contractName]);
    checked++;
  }

  await verifyTransaction(
    provider,
    t.createStandardProductionCurve,
    "createStandardProductionCurve",
    c.curveTableRegistry
  );
  checked++;
  for (const [index, hash] of t.appendStandardProductionCurve.entries()) {
    await verifyTransaction(
      provider,
      hash,
      `appendStandardProductionCurve[${index}]`,
      c.standardProductionCurveTable
    );
    checked++;
  }
  await verifyTransaction(
    provider,
    t.finalizeStandardProductionCurve,
    "finalizeStandardProductionCurve",
    c.standardProductionCurveTable
  );
  checked++;
  await verifyTransaction(
    provider,
    t.registerStandardProductionCurve,
    "registerStandardProductionCurve",
    c.curveTableRegistry
  );
  checked++;
  for (const item of t.scaleTierConfigs) {
    await verifyTransaction(provider, item.txHash, `scaleTierConfigs.${item.label}`, c.seedXPlatform);
    checked++;
  }
  for (const [index, hash] of t.usdtMints.entries()) {
    await verifyTransaction(provider, hash, `usdtMints[${index}]`, c.usdtTest);
    checked++;
  }
  await verifyTransaction(provider, t.approvePlatform, "approvePlatform", c.usdtTest);
  checked++;
  await verifyTransaction(provider, t.createDemoProject, "createDemoProject", c.seedXPlatform);
  checked++;
  for (const item of t.nativeTransfers.filter((transfer) => !transfer.skipped)) {
    await verifyTransaction(provider, item.txHash, `nativeTransfers.${item.label}`, item.address);
    checked++;
  }
  return checked;
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  assert(
    deployment.build?.sourceBundleHash === computeSourceBundleHash(root),
    "Local source does not match the deployment sourceBundleHash"
  );
  const provider = new ethers.JsonRpcProvider(process.env.BSC_TESTNET_RPC || deployment.network.rpc);
  const network = await provider.getNetwork();
  assert(network.chainId === 97n, "Unexpected chain ID");

  const c = deployment.contracts;
  const codeChecks = {};
  for (const [name, address] of Object.entries(c)) {
    if (!ethers.isAddress(address)) continue;
    const code = await provider.getCode(address);
    assert(code !== "0x", `${name} has no deployed code`);
    codeChecks[name] = (code.length - 2) / 2;
  }

  const runtimeChecks = {};
  for (const [contractKey, artifactName, libraries] of [
    ["usdtTest", "MockUSDT"],
    ["curveTableRegistry", "CurveTableRegistry"],
    ["standardProductionCurveTable", "ChunkedCurveTable"],
    ["pancakeInfinityCLGraduationAdapter", "PancakeInfinityCLGraduationAdapter"],
    ["seedXInfinityHook", "SeedXInfinityHook"],
    ["seedXProjectRules", "SeedXProjectRules"],
    ["seedXProjectImplementation", "SeedXProject", { SeedXProjectRules: c.seedXProjectRules }],
    ["platformMultisig", "PlatformMultisig"],
    ["seedXPlatform", "SeedXPlatform"]
  ]) {
    runtimeChecks[contractKey] = await verifyRuntime(
      provider,
      contractKey,
      c[contractKey],
      artifactName,
      libraries || {}
    );
  }

  const externalCodeHashes = {};
  for (const name of [
    "pancakeInfinityCLPositionManager",
    "pancakeInfinityCLPoolManager",
    "pancakeInfinityPermit2"
  ]) {
    const code = await provider.getCode(c[name]);
    const codeHash = ethers.keccak256(code);
    assert(deployment.externalCodeHashes?.[name] === codeHash, `${name} external codehash mismatch`);
    externalCodeHashes[name] = codeHash;
  }

  const cloneRuntime = (await provider.getCode(c.demoProjectSDXT)).toLowerCase();
  const expectedCloneRuntime = `0x363d3d373d3d3d363d73${c.seedXProjectImplementation.slice(2).toLowerCase()}5af43d82803e903d91602b57fd5bf3`;
  assert(cloneRuntime === expectedCloneRuntime, "Demo Project clone target mismatch");

  const production = await ethers.getContractAt(
    "ChunkedCurveTable",
    c.standardProductionCurveTable,
    provider
  );
  const registry = await ethers.getContractAt("CurveTableRegistry", c.curveTableRegistry, provider);
  const expectedCurve = standardProductionCurve(WAD, WAD);
  const expectedParamsHash = standardProductionParamsHash(ethers, expectedCurve.params);
  const expectedPointsHash = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
    ["uint256[]", "uint256[]"],
    [expectedCurve.supplies, expectedCurve.prices]
  ));
  const curveMetadata = deployment.params.standardProductionCurve;
  assert(curveMetadata?.model === STANDARD_CURVE_MODEL, "Production curve model mismatch");
  assert(curveMetadata?.pointCount === 513, "Production curve manifest point count mismatch");
  assert(
    curveMetadata?.shoulderIntervals === STANDARD_SHOULDER_INTERVALS,
    "Production curve shoulder interval count mismatch"
  );
  assert(curveMetadata?.tokenUnit === WAD.toString(), "Production curve token unit mismatch");
  assert(curveMetadata?.stableUnit === WAD.toString(), "Production curve stable unit mismatch");
  for (const [name, value] of Object.entries(expectedCurve.params)) {
    assert(curveMetadata?.params?.[name] === value.toString(), `Production curve ${name} metadata mismatch`);
  }
  for (const [name, value] of Object.entries({
    x1: expectedCurve.params.x1,
    priceAtX1: expectedCurve.params.fOpen,
    x2: expectedCurve.params.x2,
    priceAtX2: expectedCurve.prices[expectedCurve.prices.length - 2],
    sRef: expectedCurve.params.sRef,
    priceAtSRef: expectedCurve.params.pRef
  })) {
    assert(curveMetadata?.anchors?.[name] === value.toString(), `Production curve ${name} anchor metadata mismatch`);
  }
  assert(curveMetadata?.paramsHash === expectedParamsHash, "Production paramsHash is not reproducible");
  assert(curveMetadata?.pointsHash === expectedPointsHash, "Production pointsHash is not reproducible");
  assert(deployment.params.curveParamsHash === expectedParamsHash, "Configured curve paramsHash mismatch");
  assert(deployment.params.curvePointsHash === expectedPointsHash, "Configured curve pointsHash mismatch");
  assert(deployment.params.tierVersion === 2, "Configured tier version mismatch");
  for (const [name, value] of Object.entries(ECONOMIC_POLICY)) {
    assert(deployment.params.economicPolicy?.[name] === value, `Economic policy ${name} mismatch`);
  }
  assert(await production.finalized(), "Production curve is not finalized");
  assert(await production.productionTable(), "Production curve is not marked as production");
  assert(await production.pointCount() === 513n, "Production curve does not have 513 points");
  assert(await production.paramsHash() === expectedParamsHash, "On-chain production paramsHash mismatch");
  assert(await production.pointsHash() === expectedPointsHash, "On-chain production pointsHash mismatch");
  await verifyCurvePoints(production, expectedCurve);
  for (const [supply, expectedPrice, label] of [
    [0n, expectedCurve.params.fOpen, "0"],
    [expectedCurve.params.x1, expectedCurve.params.fOpen, "x1"],
    [expectedCurve.params.x2, expectedCurve.prices[expectedCurve.prices.length - 2], "x2"],
    [expectedCurve.params.sRef, expectedCurve.params.pRef, "S_ref"]
  ]) {
    assert(
      await production.rawPriceAtSupply(supply) === expectedPrice,
      `Production curve ${label} anchor mismatch`
    );
  }
  const productionRegistration = await registry.registrations(c.standardProductionCurveTable);
  assert(
    await registry.factoryCreated(c.standardProductionCurveTable),
    "Production curve was not Registry-created"
  );
  assert(
    await registry.isRegistered(
      c.standardProductionCurveTable,
      expectedParamsHash,
      expectedPointsHash
    ),
    "Production curve Registry commitment mismatch"
  );
  assert(
    productionRegistration.codeHash === runtimeChecks.standardProductionCurveTable.codeHash,
    "Production curve codehash mismatch"
  );
  assert(productionRegistration.productionTable, "Registry curve is not marked production");

  const multisig = await ethers.getContractAt("PlatformMultisig", c.platformMultisig, provider);
  const platform = await ethers.getContractAt("SeedXPlatform", c.seedXPlatform, provider);
  const adapter = await ethers.getContractAt(
    "PancakeInfinityCLGraduationAdapter",
    c.pancakeInfinityCLGraduationAdapter,
    provider
  );
  const project = await ethers.getContractAt("SeedXProject", c.demoProjectSDXT, provider);
  const signers = await multisig.getSigners();
  const multisigDeploymentReceipt = await provider.getTransactionReceipt(
    deployment.transactions.deployments.platformMultisig
  );
  assert(
    multisigDeploymentReceipt?.status === 1 &&
      ethers.getAddress(multisigDeploymentReceipt.contractAddress) === ethers.getAddress(c.platformMultisig),
    "Multisig deployment receipt mismatch"
  );
  const initialRecipientEvent = multisigDeploymentReceipt.logs
    .map((log) => {
      try {
        return multisig.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event) => event?.name === "RevenueRecipientUpdated");
  assert(deployment.params.scaleTierName === STANDARD_SCALE_TIER_NAME, "Unexpected scale tier name");
  assert(BigInt(deployment.params.nodeRaiseTarget) === 30_000n * WAD, "Node raise target mismatch");
  assert(signers.length === 3 && await multisig.threshold() === 2n, "Multisig is not 2-of-3");
  assert(
    initialRecipientEvent?.args.previousRecipient === ethers.ZeroAddress &&
      ethers.getAddress(initialRecipientEvent.args.newRecipient) ===
        ethers.getAddress(deployment.deployer.initialRevenueRecipient),
    "Multisig initial revenue recipient mismatch"
  );
  assert(
    ethers.getAddress(await platform.projectImplementation()) === ethers.getAddress(c.seedXProjectImplementation),
    "Platform implementation mismatch"
  );
  assert(
    ethers.getAddress(await platform.curveRegistry()) === ethers.getAddress(c.curveTableRegistry),
    "Platform Registry mismatch"
  );
  assert(
    ethers.getAddress(await platform.trustedGraduationAdapter())
      === ethers.getAddress(c.pancakeInfinityCLGraduationAdapter),
    "Platform trusted Adapter mismatch"
  );
  assert(
    await platform.trustedGraduationAdapterCodeHash() === runtimeChecks.pancakeInfinityCLGraduationAdapter.codeHash,
    "Platform trusted Adapter codehash mismatch"
  );
  const tier = ethers.id(STANDARD_SCALE_TIER_NAME);
  assert(deployment.params.scaleTier === tier, "Production scale tier id mismatch");
  const config = await platform.scaleTiers(tier);
  const tierPolicy = await platform.tierEconomicPolicy(tier);
  const projectTaxPolicy = await project.taxPolicy();
  assert(config.enabled, `${STANDARD_SCALE_TIER_NAME} is not enabled`);
  assert(
    ethers.getAddress(config.curveTable) === ethers.getAddress(c.standardProductionCurveTable),
    "Production tier curve mismatch"
  );
  assert(
    ethers.getAddress(config.graduationAdapter) === ethers.getAddress(c.pancakeInfinityCLGraduationAdapter),
    "Production tier Adapter mismatch"
  );
  assert(config.defaultNodeCount === 150n, "On-chain default node count mismatch");
  assert(config.defaultNodePrice === 200n * WAD, "On-chain default node price mismatch");
  assert(await platform.nodeRaiseTarget() === 30_000n * WAD, "On-chain node raise target mismatch");
  assert(await project.maxNodesPerAddress() === 150n, "Project maxNodesPerAddress mismatch");
  assert(config.curveParamsHash === expectedParamsHash, "Tier curve paramsHash mismatch");
  assert(config.curvePointsHash === expectedPointsHash, "Tier curve pointsHash mismatch");
  assert(await platform.scaleTierVersion(tier) === 2n, "Production tier version mismatch");
  assert(
    tierPolicy.buyFeeRate === BigInt(ECONOMIC_POLICY.buyFeeRate) &&
      tierPolicy.sellFeeRate === BigInt(ECONOMIC_POLICY.sellFeeRate) &&
      tierPolicy.profitTaxRate === BigInt(ECONOMIC_POLICY.profitTaxRate),
    "Production tier economic policy mismatch"
  );
  assert(await project.buyFeeRate() === BigInt(ECONOMIC_POLICY.buyFeeRate), "Project buy fee mismatch");
  assert(await project.sellFeeRate() === BigInt(ECONOMIC_POLICY.sellFeeRate), "Project sell fee mismatch");
  assert(await project.profitTaxRate() === BigInt(ECONOMIC_POLICY.profitTaxRate), "Project profit tax mismatch");
  assert(await project.floorAllocationBps() === BigInt(FLOOR_ALLOCATION_BPS), "Project floor allocation mismatch");
  assert(await project.ratchetThresholdBps() === BigInt(RATCHET_THRESHOLD_BPS), "Project ratchet threshold mismatch");
  assert(
    await project.feeFloorBps() === BigInt(ECONOMIC_POLICY.floorBps) &&
      await project.feePlatformBps() === BigInt(ECONOMIC_POLICY.platformBps) &&
      await project.feeNodeBps() + await project.feeIssuerBps() === BigInt(ECONOMIC_POLICY.flexibleBps),
    "Project fee split mismatch"
  );
  assert(
    projectTaxPolicy.floorBps === BigInt(ECONOMIC_POLICY.floorBps) &&
      projectTaxPolicy.platformBps === BigInt(ECONOMIC_POLICY.platformBps) &&
      projectTaxPolicy.nodeBps + projectTaxPolicy.issuerBps === BigInt(ECONOMIC_POLICY.flexibleBps),
    "Project tax split mismatch"
  );
  assert(
    await platform.curveCodeHashByTier(tier) === productionRegistration.codeHash,
    "Production tier frozen curve codehash mismatch"
  );
  assert(
    ethers.getAddress(await adapter.positionManager()) === ethers.getAddress(c.pancakeInfinityCLPositionManager),
    "Adapter PositionManager mismatch"
  );
  assert(
    ethers.getAddress(await adapter.poolManager()) === ethers.getAddress(c.pancakeInfinityCLPoolManager),
    "Adapter PoolManager mismatch"
  );
  assert(
    ethers.getAddress(await adapter.permit2()) === ethers.getAddress(c.pancakeInfinityPermit2),
    "Adapter Permit2 mismatch"
  );
  assert(ethers.getAddress(await adapter.hook()) === ethers.getAddress(c.seedXInfinityHook), "Adapter Hook mismatch");
  assert(await adapter.poolFee() === BigInt(deployment.params.infinityPoolFee), "Adapter pool fee mismatch");
  assert(await adapter.tickSpacing() === BigInt(deployment.params.infinityTickSpacing), "Adapter tick spacing mismatch");
  const adapterDependencyCodeHashes = await adapter.dependencyCodeHashes();
  assert(
    adapterDependencyCodeHashes.positionManagerCodeHash === externalCodeHashes.pancakeInfinityCLPositionManager,
    "Adapter PositionManager codehash mismatch"
  );
  assert(
    adapterDependencyCodeHashes.poolManagerCodeHash === externalCodeHashes.pancakeInfinityCLPoolManager,
    "Adapter PoolManager codehash mismatch"
  );
  assert(
    adapterDependencyCodeHashes.permit2CodeHash === externalCodeHashes.pancakeInfinityPermit2,
    "Adapter Permit2 codehash mismatch"
  );
  assert(
    deployment.dependencyIntegrity?.platform?.trustedGraduationAdapterCodeHash
      === runtimeChecks.pancakeInfinityCLGraduationAdapter.codeHash,
    "Manifest trusted Adapter codehash mismatch"
  );
  assert(
    deployment.dependencyIntegrity?.curves?.standardProduction?.codeHash === productionRegistration.codeHash,
    "Manifest curve codehash mismatch"
  );
  assert(
    ethers.getAddress(await project.curveTable()) === ethers.getAddress(c.standardProductionCurveTable),
    "Demo curve mismatch"
  );
  assert(
    ethers.getAddress(await project.graduationAdapter()) === ethers.getAddress(c.pancakeInfinityCLGraduationAdapter),
    "Demo adapter mismatch"
  );

  const transactionEvidenceCount = await verifyTransactionEvidence(provider, deployment);
  const block = await provider.getBlock("latest");
  deployment.deploymentVerification = {
    verifiedAt: new Date().toISOString(),
    blockNumber: block.number,
    sourceBundleHashMatch: true,
    implementationBytecodeMatch: true,
    demoCloneTargetMatch: true,
    transactionEvidenceCount,
    codeChecks,
    runtimeChecks,
    externalCodeHashes,
    dependencyIntegrity: {
      registry: c.curveTableRegistry,
      trustedAdapter: c.pancakeInfinityCLGraduationAdapter,
      trustedAdapterCodeHash: runtimeChecks.pancakeInfinityCLGraduationAdapter.codeHash,
      adapterDependencyCodeHashes: {
        positionManager: adapterDependencyCodeHashes.positionManagerCodeHash,
        poolManager: adapterDependencyCodeHashes.poolManagerCodeHash,
        permit2: adapterDependencyCodeHashes.permit2CodeHash
      }
    },
    curves: {
      model: STANDARD_CURVE_MODEL,
      paramsHash: await production.paramsHash(),
      pointsHash: await production.pointsHash(),
      codeHash: productionRegistration.codeHash,
      pointCount: Number(await production.pointCount()),
      allPointsMatched: true,
      priceAt0: (await production.rawPriceAtSupply(0)).toString(),
      priceAtX1: (await production.rawPriceAtSupply(expectedCurve.params.x1)).toString(),
      priceAtX2: (await production.rawPriceAtSupply(expectedCurve.params.x2)).toString(),
      priceAtSRef: (await production.rawPriceAtSupply(expectedCurve.params.sRef)).toString()
    },
    multisig: { signers, threshold: Number(await multisig.threshold()), configVersion: Number(await multisig.configVersion()) },
    demoProject: {
      state: Number(await project.projectState()),
      nodeSold: (await project.nodeSold()).toString(),
      totalSupply: (await project.totalSupply()).toString(),
      supplyUserTotal: (await project.supplyUserTotal()).toString(),
      supplyNode: (await project.supplyNode()).toString(),
      supplyPledged: (await project.supplyPledged()).toString()
    }
  };
  fs.writeFileSync(deploymentPath, `${JSON.stringify(deployment, null, 2)}\n`);
  writeDeploymentEvidence(root, deployment);
  console.log(JSON.stringify(deployment.deploymentVerification, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
