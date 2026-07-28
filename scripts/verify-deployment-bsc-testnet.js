const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const { writeDeploymentEvidence } = require("./lib/deployment-evidence");

const { ethers } = hre;
const root = path.join(__dirname, "..");
const deploymentPath = path.join(root, "deployments", "bsc-testnet.json");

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

  await verifyTransaction(provider, t.registerStandardDebugCurve, "registerStandardDebugCurve", c.curveTableRegistry);
  checked++;
  await verifyTransaction(
    provider,
    t.createStandardProdSimCurve,
    "createStandardProdSimCurve",
    c.curveTableRegistry
  );
  checked++;
  for (const [index, hash] of t.appendStandardProdSimCurve.entries()) {
    await verifyTransaction(provider, hash, `appendStandardProdSimCurve[${index}]`, c.standardProdSimCurveTable);
    checked++;
  }
  await verifyTransaction(provider, t.finalizeStandardProdSimCurve, "finalizeStandardProdSimCurve", c.standardProdSimCurveTable);
  checked++;
  await verifyTransaction(
    provider,
    t.registerStandardProdSimCurve,
    "registerStandardProdSimCurve",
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
    ["standardDebugCurveTable", "CurveTable"],
    ["standardProdSimCurveTable", "ChunkedCurveTable"],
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

  const prod = await ethers.getContractAt("ChunkedCurveTable", c.standardProdSimCurveTable, provider);
  const debug = await ethers.getContractAt("CurveTable", c.standardDebugCurveTable, provider);
  const registry = await ethers.getContractAt("CurveTableRegistry", c.curveTableRegistry, provider);
  const expectedOpen = ethers.parseUnits("0.001", 18);
  const expectedReference = ethers.parseUnits("0.01", 18);
  assert(await prod.finalized(), "Production simulation curve is not finalized");
  assert(await prod.pointCount() === 513n, "Production simulation curve does not have 513 points");
  assert(await prod.pointsHash() === deployment.params.standardProdSimCurve.pointsHash, "Production pointsHash mismatch");
  assert(await debug.pointsHash() === deployment.params.standardDebugCurve.pointsHash, "Debug pointsHash mismatch");
  assert(await prod.rawPriceAtSupply(0) === expectedOpen, "Production curve opening price mismatch");
  assert(
    await prod.rawPriceAtSupply(ethers.parseUnits("100000000", 18)) === expectedReference,
    "Production curve 100M reference price mismatch"
  );
  assert(
    await prod.rawPriceAtSupply(ethers.parseUnits("300000000", 18)) === expectedReference,
    "Production curve 300M reference price mismatch"
  );
  const debugRegistration = await registry.registrations(c.standardDebugCurveTable);
  const prodRegistration = await registry.registrations(c.standardProdSimCurveTable);
  assert(await registry.factoryCreated(c.standardDebugCurveTable), "Debug curve was not Registry-created");
  assert(await registry.factoryCreated(c.standardProdSimCurveTable), "Production curve was not Registry-created");
  assert(
    await registry.isRegistered(
      c.standardDebugCurveTable,
      deployment.params.standardDebugCurve.paramsHash,
      deployment.params.standardDebugCurve.pointsHash
    ),
    "Debug curve Registry commitment mismatch"
  );
  assert(
    await registry.isRegistered(
      c.standardProdSimCurveTable,
      deployment.params.standardProdSimCurve.paramsHash,
      deployment.params.standardProdSimCurve.pointsHash
    ),
    "Production curve Registry commitment mismatch"
  );
  assert(debugRegistration.codeHash === runtimeChecks.standardDebugCurveTable.codeHash, "Debug curve codehash mismatch");
  assert(prodRegistration.codeHash === runtimeChecks.standardProdSimCurveTable.codeHash, "Production curve codehash mismatch");
  assert(!debugRegistration.productionTable, "Debug curve is incorrectly marked production");
  assert(prodRegistration.productionTable, "Production curve is not marked production");

  const multisig = await ethers.getContractAt("PlatformMultisig", c.platformMultisig, provider);
  const platform = await ethers.getContractAt("SeedXPlatform", c.seedXPlatform, provider);
  const adapter = await ethers.getContractAt(
    "PancakeInfinityCLGraduationAdapter",
    c.pancakeInfinityCLGraduationAdapter,
    provider
  );
  const project = await ethers.getContractAt("SeedXProject", c.demoProjectSDXT, provider);
  const signers = await multisig.getSigners();
  const expectedDemoCurve = deployment.params.scaleTierName === "standard-prod-sim"
    ? c.standardProdSimCurveTable
    : c.standardDebugCurveTable;
  assert(signers.length === 3 && await multisig.threshold() === 2n, "Multisig is not 2-of-3");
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
  for (const [tierName, curveAddress, curveCodeHash] of [
    ["standard-debug", c.standardDebugCurveTable, debugRegistration.codeHash],
    ["standard-prod-sim", c.standardProdSimCurveTable, prodRegistration.codeHash]
  ]) {
    const tier = ethers.id(tierName);
    const config = await platform.scaleTiers(tier);
    assert(config.enabled, `${tierName} is not enabled`);
    assert(ethers.getAddress(config.curveTable) === ethers.getAddress(curveAddress), `${tierName} curve mismatch`);
    assert(
      ethers.getAddress(config.graduationAdapter) === ethers.getAddress(c.pancakeInfinityCLGraduationAdapter),
      `${tierName} Adapter mismatch`
    );
    assert(await platform.curveCodeHashByTier(tier) === curveCodeHash, `${tierName} frozen curve codehash mismatch`);
  }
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
    deployment.dependencyIntegrity?.curves?.standardDebug?.codeHash === debugRegistration.codeHash
      && deployment.dependencyIntegrity?.curves?.standardProdSim?.codeHash === prodRegistration.codeHash,
    "Manifest curve codehash mismatch"
  );
  assert(
    ethers.getAddress(await project.curveTable()) === ethers.getAddress(expectedDemoCurve),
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
      debugPointsHash: await debug.pointsHash(),
      debugCodeHash: debugRegistration.codeHash,
      productionPointsHash: await prod.pointsHash(),
      productionCodeHash: prodRegistration.codeHash,
      productionPointCount: Number(await prod.pointCount()),
      productionOpenPrice: (await prod.rawPriceAtSupply(0)).toString(),
      productionPriceAt100M: (await prod.rawPriceAtSupply(ethers.parseUnits("100000000", 18))).toString(),
      productionPriceAt300M: (await prod.rawPriceAtSupply(ethers.parseUnits("300000000", 18))).toString()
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
