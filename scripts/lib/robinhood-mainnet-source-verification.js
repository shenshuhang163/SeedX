const { MAINNET_CONFIG, TIER_KEY, assertMainnetManifest } = require("./robinhood-mainnet-deployment");

const SOURCE_VERIFICATION_FLAG = "I_UNDERSTAND_BLOCKSCOUT";
const RULES_FQN = "contracts/libraries/SeedXProjectRules.sol:SeedXProjectRules";

const CONTRACT_SPECS = Object.freeze([
  Object.freeze({
    key: "curveTableRegistry",
    fqn: "contracts/curve/CurveTableRegistry.sol:CurveTableRegistry",
    directStep: "deploy-curve-table-registry"
  }),
  Object.freeze({
    key: "seedXProjectRules",
    fqn: RULES_FQN,
    directStep: "deploy-seedx-project-rules"
  }),
  Object.freeze({
    key: "seedXProjectImplementation",
    fqn: "contracts/project/SeedXProject.sol:SeedXProject",
    directStep: "deploy-seedx-project-implementation"
  }),
  Object.freeze({
    key: "platformMultisig",
    fqn: "contracts/platform/PlatformMultisig.sol:PlatformMultisig",
    directStep: "deploy-platform-multisig"
  }),
  Object.freeze({
    key: "seedXPlatform",
    fqn: "contracts/platform/SeedXPlatform.sol:SeedXPlatform",
    directStep: "deploy-seedx-platform"
  }),
  Object.freeze({
    key: "uniswapV4GraduationAdapter",
    fqn:
      "contracts/adapters/UniswapV4GraduationAdapter.sol:UniswapV4GraduationAdapter",
    creator: "seedXPlatform",
    creatorNonce: 1
  }),
  Object.freeze({
    key: "seedXUniswapV4Hook",
    fqn: "contracts/adapters/SeedXUniswapV4Hook.sol:SeedXUniswapV4Hook",
    creator: "uniswapV4GraduationAdapter",
    create2: true
  }),
  Object.freeze({
    key: "curveTable",
    fqn: "contracts/curve/ChunkedCurveTable.sol:ChunkedCurveTable",
    creator: "curveTableRegistry",
    creatorNonce: 1
  })
]);

function sameHex(left, right) {
  return String(left || "").toLowerCase() === String(right || "").toLowerCase();
}

function sourceConstructorArguments(manifest, key) {
  const contracts = manifest.contracts;
  const dependencies = MAINNET_CONFIG.dependencies;
  switch (key) {
    case "curveTableRegistry":
    case "seedXProjectRules":
    case "seedXProjectImplementation":
      return [];
    case "platformMultisig":
      return [
        [...MAINNET_CONFIG.roles.signers],
        MAINNET_CONFIG.roles.threshold,
        MAINNET_CONFIG.roles.revenueRecipient
      ];
    case "seedXPlatform":
      return [
        dependencies.usdG.address,
        contracts.platformMultisig,
        contracts.platformMultisig,
        contracts.platformMultisig,
        contracts.seedXProjectImplementation,
        MAINNET_CONFIG.platform.creationFee.toString(),
        contracts.curveTableRegistry,
        dependencies.positionManager.address,
        dependencies.poolManager.address,
        dependencies.permit2.address,
        MAINNET_CONFIG.platform.poolFee,
        MAINNET_CONFIG.platform.tickSpacing,
        MAINNET_CONFIG.platform.graduationVenue,
        manifest.integrity.hookSalt
      ];
    case "uniswapV4GraduationAdapter":
      return [
        dependencies.positionManager.address,
        dependencies.poolManager.address,
        dependencies.permit2.address,
        MAINNET_CONFIG.platform.poolFee,
        MAINNET_CONFIG.platform.tickSpacing,
        manifest.integrity.hookSalt
      ];
    case "seedXUniswapV4Hook":
      return [
        dependencies.poolManager.address,
        dependencies.positionManager.address,
        contracts.uniswapV4GraduationAdapter
      ];
    case "curveTable":
      return [manifest.curve.paramsHash, MAINNET_CONFIG.deployer];
    default:
      throw new Error(`Unknown source-verification contract ${key}`);
  }
}

function sourceLibraries(manifest, key) {
  if (key !== "seedXProjectImplementation") return {};
  return { [RULES_FQN]: manifest.contracts.seedXProjectRules };
}

function buildSourceVerificationPlan(manifest) {
  assertMainnetManifest(manifest);
  const contracts = CONTRACT_SPECS.map((spec, index) => ({
    order: index + 1,
    key: spec.key,
    address: manifest.contracts[spec.key],
    contract: spec.fqn,
    constructorArguments: sourceConstructorArguments(manifest, spec.key),
    libraries: sourceLibraries(manifest, spec.key),
    creation: spec.directStep
      ? { type: "CREATE", transactionStep: spec.directStep }
      : spec.create2
        ? {
            type: "CREATE2",
            creator: manifest.contracts[spec.creator],
            salt: manifest.integrity.hookSalt
          }
        : {
            type: "CREATE",
            creator: manifest.contracts[spec.creator],
            creatorNonce: spec.creatorNonce
          }
  }));
  return {
    schemaVersion: 1,
    status: "plan_validated",
    network: {
      name: MAINNET_CONFIG.networkName,
      chainId: MAINNET_CONFIG.chainId,
      explorer: MAINNET_CONFIG.explorer,
      executionMode: manifest.network.executionMode
    },
    manifest: {
      sourceBundleHash: manifest.build.sourceBundleHash,
      releaseToolingHash: manifest.build.releaseToolingHash,
      configCommitment: manifest.build.configCommitment,
      gitCommit: manifest.build.gitCommit,
      forkOnly: manifest.verification.forkOnly
    },
    compiler: { ...MAINNET_CONFIG.compiler },
    tier: { name: MAINNET_CONFIG.tier.name, key: TIER_KEY },
    contracts
  };
}

function constructorInputTypes(artifact) {
  const constructor = artifact.abi.find((item) => item.type === "constructor");
  return constructor ? constructor.inputs.map((input) => input.type) : [];
}

function artifactLibraryFqns(artifact) {
  const result = [];
  for (const [source, libraries] of Object.entries(artifact.linkReferences || {})) {
    for (const name of Object.keys(libraries)) result.push(`${source}:${name}`);
  }
  return result.sort();
}

async function validateCompiler(hre, entry) {
  const buildInfo = await hre.artifacts.getBuildInfo(entry.contract);
  if (!buildInfo) throw new Error(`Missing build info for ${entry.contract}`);
  const settings = buildInfo.input.settings;
  if (
    buildInfo.solcVersion !== MAINNET_CONFIG.compiler.solc ||
    settings.viaIR !== MAINNET_CONFIG.compiler.viaIR ||
    settings.evmVersion !== MAINNET_CONFIG.compiler.evmVersion ||
    settings.optimizer?.enabled !== MAINNET_CONFIG.compiler.optimizer ||
    settings.optimizer?.runs !== MAINNET_CONFIG.compiler.optimizerRuns
  ) {
    throw new Error(`${entry.key} compiler settings do not match the mainnet manifest`);
  }
}

async function validateSourceVerificationPlan(hre, manifest, plan) {
  assertMainnetManifest(manifest);
  if (
    plan?.schemaVersion !== 1 ||
    plan.network?.chainId !== MAINNET_CONFIG.chainId ||
    plan.contracts?.length !== CONTRACT_SPECS.length
  ) {
    throw new Error("Robinhood source-verification plan shape mismatch");
  }

  const runner = new hre.ethers.VoidSigner(MAINNET_CONFIG.deployer, hre.ethers.provider);
  const validated = [];
  for (let index = 0; index < CONTRACT_SPECS.length; index += 1) {
    const spec = CONTRACT_SPECS[index];
    const entry = plan.contracts[index];
    if (
      entry.key !== spec.key ||
      entry.contract !== spec.fqn ||
      hre.ethers.getAddress(entry.address) !== hre.ethers.getAddress(manifest.contracts[spec.key])
    ) {
      throw new Error(`Source-verification identity mismatch for ${spec.key}`);
    }
    const artifact = await hre.artifacts.readArtifact(entry.contract);
    if (`${artifact.sourceName}:${artifact.contractName}` !== entry.contract) {
      throw new Error(`Artifact FQN mismatch for ${spec.key}`);
    }
    const inputTypes = constructorInputTypes(artifact);
    if (inputTypes.length !== entry.constructorArguments.length) {
      throw new Error(`Constructor argument count mismatch for ${spec.key}`);
    }
    const expectedLibraries = artifactLibraryFqns(artifact);
    const plannedLibraries = Object.keys(entry.libraries || {}).sort();
    if (JSON.stringify(plannedLibraries) !== JSON.stringify(expectedLibraries)) {
      throw new Error(`Library link plan mismatch for ${spec.key}`);
    }
    await validateCompiler(hre, entry);

    const factoryOptions = plannedLibraries.length
      ? { signer: runner, libraries: entry.libraries }
      : runner;
    const factory = await hre.ethers.getContractFactory(entry.contract, factoryOptions);
    const deployment = await factory.getDeployTransaction(...entry.constructorArguments);
    if (spec.directStep) {
      const recorded = manifest.transactions?.[spec.directStep]?.calldata;
      if (!sameHex(deployment.data, recorded)) {
        throw new Error(`Deployment calldata mismatch for ${spec.key}`);
      }
    } else if (spec.create2) {
      const expected = hre.ethers.getCreate2Address(
        manifest.contracts[spec.creator],
        manifest.integrity.hookSalt,
        hre.ethers.keccak256(deployment.data)
      );
      if (hre.ethers.getAddress(expected) !== hre.ethers.getAddress(entry.address)) {
        throw new Error(`CREATE2 address mismatch for ${spec.key}`);
      }
    } else {
      const expected = hre.ethers.getCreateAddress({
        from: manifest.contracts[spec.creator],
        nonce: spec.creatorNonce
      });
      if (hre.ethers.getAddress(expected) !== hre.ethers.getAddress(entry.address)) {
        throw new Error(`Internal CREATE address mismatch for ${spec.key}`);
      }
    }
    validated.push({
      key: entry.key,
      contract: entry.contract,
      address: hre.ethers.getAddress(entry.address),
      constructorTypes: inputTypes,
      libraries: { ...entry.libraries },
      deploymentDataHash: hre.ethers.keccak256(deployment.data)
    });
  }
  return validated;
}

function isAlreadyVerifiedError(error) {
  const text = `${error?.name || ""} ${error?.message || error || ""}`;
  return /already\s+verified|source code already verified|contractalreadyverified/i.test(text);
}

function sanitizeSourceVerificationError(error, secrets = []) {
  let text = String(error?.message || error || "Unknown source-verification error");
  for (const secret of secrets.filter(Boolean)) text = text.split(secret).join("[redacted]");
  return text
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted-url]")
    .replace(/wss?:\/\/[^\s"'<>]+/gi, "[redacted-url]")
    .slice(0, 4_000);
}

async function executeSourceVerification(hre, plan) {
  if (plan.network?.executionMode !== "mainnet" || plan.manifest?.forkOnly !== false) {
    throw new Error("Blockscout source submission requires a completed mainnet manifest");
  }
  const network = await hre.ethers.provider.getNetwork();
  if (network.chainId !== BigInt(MAINNET_CONFIG.chainId) || hre.network.name !== "robinhood") {
    throw new Error("Blockscout source submission requires --network robinhood on chain 4663");
  }
  const results = [];
  for (const entry of plan.contracts) {
    const request = {
      address: entry.address,
      constructorArguments: entry.constructorArguments,
      contract: entry.contract
    };
    if (Object.keys(entry.libraries || {}).length > 0) request.libraries = entry.libraries;
    try {
      await hre.run("verify:verify", request);
      results.push({ key: entry.key, address: entry.address, status: "verified" });
    } catch (error) {
      if (isAlreadyVerifiedError(error)) {
        results.push({ key: entry.key, address: entry.address, status: "already_verified" });
        continue;
      }
      error.sourceVerificationResults = results;
      error.sourceVerificationKey = entry.key;
      throw error;
    }
  }
  return results;
}

module.exports = {
  CONTRACT_SPECS,
  RULES_FQN,
  SOURCE_VERIFICATION_FLAG,
  artifactLibraryFqns,
  buildSourceVerificationPlan,
  constructorInputTypes,
  executeSourceVerification,
  isAlreadyVerifiedError,
  sanitizeSourceVerificationError,
  sourceConstructorArguments,
  sourceLibraries,
  validateSourceVerificationPlan
};
