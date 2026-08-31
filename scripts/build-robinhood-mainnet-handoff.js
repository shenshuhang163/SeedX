const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { ethers } = require("ethers");
const {
  MAINNET_CONFIG,
  REQUIRED_TRANSACTION_STEPS
} = require("./lib/robinhood-mainnet-deployment");
const { computeForkHarnessHash } = require("./lib/robinhood-mainnet-fork-e2e");
const {
  assertProductionMainnetManifest,
  buildIntegrationConfig
} = require("./generate-robinhood-mainnet-integration-config");

const ROOT = path.join(__dirname, "..");
const MANIFEST_PATH = path.resolve(
  process.env.ROBINHOOD_MAINNET_DEPLOYMENT || path.join(ROOT, "deployments", "robinhood-mainnet.json")
);
const PACKAGE_ROOT = path.join(ROOT, "handoff", "packages");
const ABI_ARTIFACTS = Object.freeze({
  "abi/ChunkedCurveTable.json":
    "artifacts/contracts/curve/ChunkedCurveTable.sol/ChunkedCurveTable.json",
  "abi/CurveTableRegistry.json":
    "artifacts/contracts/curve/CurveTableRegistry.sol/CurveTableRegistry.json",
  "abi/PlatformMultisig.json":
    "artifacts/contracts/platform/PlatformMultisig.sol/PlatformMultisig.json",
  "abi/SeedXPlatform.json":
    "artifacts/contracts/platform/SeedXPlatform.sol/SeedXPlatform.json",
  "abi/SeedXProject.json":
    "artifacts/contracts/project/SeedXProject.sol/SeedXProject.json",
  "abi/SeedXUniswapV4Hook.json":
    "artifacts/contracts/adapters/SeedXUniswapV4Hook.sol/SeedXUniswapV4Hook.json",
  "abi/UniswapV4GraduationAdapter.json":
    "artifacts/contracts/adapters/UniswapV4GraduationAdapter.sol/UniswapV4GraduationAdapter.json"
});
const ABI_FILES = Object.freeze(Object.keys(ABI_ARTIFACTS));
const FINAL_HANDOFF_DOCUMENT =
  "docs/SeedX_Robinhood_Mainnet_Frontend_Backend_Handoff_20260831.md";
const VERIFIER_FIXED_FILES = Object.freeze([
  ".npmrc",
  ".nvmrc",
  "hardhat.config.js",
  "package.json",
  "package-lock.json",
  "scripts/verify-robinhood-mainnet.js",
  "scripts/deploy-robinhood-mainnet.js",
  "scripts/lib/curve.js",
  "scripts/lib/robinhood-mainnet-deployment.js",
  "scripts/lib/robinhood-mainnet-verify.js",
  "scripts/lib/source-bundle.js",
  "scripts/lib/uniswap-v4-hook.js"
]);
const REQUIRED_FORK_COVERAGE = Object.freeze([
  "creation",
  "nodeSale",
  "tradingAndTax",
  "pledge",
  "lockNode",
  "platformRevenue",
  "accidentalTokenRecovery",
  "governance",
  "vesting",
  "graduation",
  "uniswapV4Swaps",
  "lpFeeDistribution"
]);

function evidencePaths() {
  return {
    primaryVerifier: path.resolve(
      process.env.ROBINHOOD_PRIMARY_VERIFIER_REPORT ||
        path.join(ROOT, "deployments", "robinhood-mainnet-verifier-primary.json")
    ),
    backupVerifier: path.resolve(
      process.env.ROBINHOOD_BACKUP_VERIFIER_REPORT ||
        path.join(ROOT, "deployments", "robinhood-mainnet-verifier-backup.json")
    ),
    forkE2E: path.resolve(
      process.env.ROBINHOOD_FORK_REPORT_PATH ||
        path.join(ROOT, "deployments", "robinhood-mainnet-fork-e2e-report.json.log")
    ),
    gasBudget: path.resolve(
      process.env.ROBINHOOD_GAS_BUDGET_PATH ||
        path.join(ROOT, "deployments", "robinhood-mainnet-gas-budget.json.log")
    ),
    sourceVerification: path.resolve(
      process.env.ROBINHOOD_SOURCE_VERIFY_REPORT_PATH ||
        path.join(ROOT, "deployments", "robinhood-mainnet-source-verification-report.json")
    )
  };
}

function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function sha256Content(content) {
  return `0x${crypto.createHash("sha256").update(content).digest("hex")}`;
}

function assertContainedPath(root, candidate, label) {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  const relative = path.relative(resolvedRoot, resolvedCandidate);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label} escapes its allowed directory`);
  }
  return resolvedCandidate;
}

function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

function verifierDependencyFiles(root = ROOT) {
  const contractsRoot = path.join(root, "contracts");
  const contractFiles = filesUnder(contractsRoot).map((file) =>
    path.relative(root, file).replaceAll(path.sep, "/")
  );
  return [...VERIFIER_FIXED_FILES, ...contractFiles].sort((left, right) =>
    left.localeCompare(right, "en")
  );
}

function assertAbiArtifacts(root = ROOT, mappings = ABI_ARTIFACTS) {
  return Object.entries(mappings).map(([abiFile, artifactFile]) => {
    const abiPath = path.join(root, abiFile);
    const artifactPath = path.join(root, artifactFile);
    if (!fs.existsSync(abiPath) || !fs.existsSync(artifactPath)) {
      throw new Error(`Missing ABI/artifact pair: ${abiFile}`);
    }
    const abi = JSON.parse(fs.readFileSync(abiPath, "utf8"));
    const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
    if (!Array.isArray(abi) || !Array.isArray(artifact.abi) ||
      JSON.stringify(abi) !== JSON.stringify(artifact.abi)) {
      throw new Error(`Stale root ABI does not match current artifact: ${abiFile}`);
    }
    return {
      abiFile,
      artifactFile,
      sha256: crypto.createHash("sha256").update(JSON.stringify(abi)).digest("hex")
    };
  });
}

function deploymentBlock(manifest, step) {
  const value = manifest.transactions?.[step]?.receipt?.blockNumber;
  if (!Number.isInteger(value)) throw new Error(`Missing deployment block for ${step}`);
  return value;
}

function assertFinalHandoffDocument(content) {
  if (/TBD|v0\.1-predeploy|预部署|部署前配置已冻结|待部署|尚未部署/i.test(content)) {
    throw new Error("Final Robinhood handoff document contains predeployment placeholders");
  }
  return content;
}

function renderFinalHandoffDocument(manifest, config, template) {
  const contracts = manifest.contracts;
  const platformBlock = deploymentBlock(manifest, "deploy-seedx-platform");
  const rows = [
    ["CurveTableRegistry", "curveTableRegistry", "deploy-curve-table-registry"],
    ["SeedXProjectRules", "seedXProjectRules", "deploy-seedx-project-rules"],
    ["SeedXProject implementation", "seedXProjectImplementation", "deploy-seedx-project-implementation"],
    ["PlatformMultisig", "platformMultisig", "deploy-platform-multisig"],
    ["SeedXPlatform", "seedXPlatform", "deploy-seedx-platform"],
    ["UniswapV4GraduationAdapter", "uniswapV4GraduationAdapter", null],
    ["SeedXUniswapV4Hook", "seedXUniswapV4Hook", null],
    ["Production ChunkedCurveTable", "curveTable", "create-production-curve"]
  ].map(([label, key, step]) =>
    `| ${label} | \`${contracts[key]}\` | \`${manifest.integrity.runtimeCodeHashes[key]}\` | ${step ? deploymentBlock(manifest, step) : platformBlock} |`
  ).join("\n");
  const addressSection = `## 4. SeedX 主网地址\n\n` +
    `以下地址、runtime code hash 和部署区块来自已通过双 RPC verifier 的正式 manifest。\n\n` +
    `| 合约 | 地址 | Runtime code hash | 部署 block |\n` +
    `|---|---|---|---:|\n${rows}\n\n` +
    `Indexer start block：\`${manifest.deployer.startBlock}\`。\n`;
  const evidenceSection = `## 14. 正式交接证据\n\n` +
    `本交接包仅在下列证据全部通过后生成：双 RPC 主网 verifier、完整 Hardhat fork E2E、` +
    `实时主网 Gas/balance gate、Blockscout 八合约源码验证，以及 root ABI 与当前 artifacts 精确一致。\n\n` +
    `证据文件位于 \`evidence/\`，机器集成配置位于 ` +
    `\`config/robinhood-mainnet-integration.json\`。部署完成区块为 ` +
    `\`${manifest.deploymentCompletedBlock}\`，协议版本为 \`${config.protocolVersion}\`。\n`;
  const rendered = template
    .replace(/> 版本：.*(?:\r?\n)/, `> 版本：\`${config.protocolVersion}\`  \n`)
    .replace(/> 合约代码基线：.*(?:\r?\n)/, `> 合约代码基线：\`${manifest.build.gitCommit}\`  \n`)
    .replace(/> 状态：.*(?:\r?\n)/, "> 状态：正式主网部署与发布证据已验证  \n")
    .replace(/commit `[^`]+` 的当前 artifacts/, `commit \`${manifest.build.gitCommit}\` 的当前 artifacts`)
    .replace(/## 4\.[\s\S]*?(?=\n## 5\.)/, addressSection.trimEnd())
    .replace(/## 14\.[\s\S]*$/, evidenceSection.trimEnd());
  return assertFinalHandoffDocument(rendered);
}

function readEvidence(filePath, label) {
  if (!fs.existsSync(filePath)) throw new Error(`Missing Robinhood release evidence: ${label}`);
  const content = fs.readFileSync(filePath, "utf8");
  try {
    return { content, value: JSON.parse(content) };
  } catch {
    throw new Error(`Robinhood release evidence is not valid JSON: ${label}`);
  }
}

function equalHash(left, right) {
  return String(left || "").toLowerCase() === String(right || "").toLowerCase();
}

function sameAddress(left, right) {
  try {
    return ethers.getAddress(left) === ethers.getAddress(right);
  } catch {
    return false;
  }
}

function assertBuildEvidence(build, manifest, label) {
  for (const field of ["sourceBundleHash", "releaseToolingHash", "configCommitment"]) {
    if (!equalHash(build?.[field], manifest.build[field])) {
      throw new Error(`${label} ${field} does not match the production manifest`);
    }
  }
}

function assertVerifierEvidence(report, label, manifest, expectedManifestSha256) {
  if (
    report?.schemaVersion !== 1 ||
    report.verified !== true ||
    report.executionMode !== "mainnet" ||
    report.forkOnly !== false ||
    report.rpcLabel !== label ||
    !/^0x[0-9a-fA-F]{64}$/.test(report.rpcEndpointFingerprint || "") ||
    !equalHash(
      report.rpcEndpointFingerprint,
      MAINNET_CONFIG.rpcEndpointFingerprints?.[label]
    ) ||
    report.network?.chainId !== MAINNET_CONFIG.chainId ||
    /hardhat/i.test(String(report.network?.providerClient || "")) ||
    !String(report.network?.providerClient || "").trim() ||
    report.manifest?.status !== "completed" ||
    report.manifest?.executionMode !== "mainnet" ||
    report.manifest?.forkOnly !== false ||
    !equalHash(report.manifest?.sha256, expectedManifestSha256) ||
    report.manifest?.deploymentCompletedBlock !== manifest.deploymentCompletedBlock ||
    !/^0x[0-9a-fA-F]{64}$/.test(report.manifest?.deploymentCompletedBlockHash || "") ||
    report.network?.deploymentCompletedBlock !== manifest.deploymentCompletedBlock ||
    !equalHash(
      report.network?.deploymentCompletedBlockHash,
      report.manifest?.deploymentCompletedBlockHash
    ) ||
    report.transactions?.count !== REQUIRED_TRANSACTION_STEPS.length ||
    report.transactions?.gas?.hardhatRpcFallbackCount !== 0 ||
    report.transactions?.gas?.nitroNodeInterfaceCount !== REQUIRED_TRANSACTION_STEPS.length ||
    report.platform?.projectCount !== 0 ||
    report.multisig?.transactionCount !== "4" ||
    report.multisig?.plannedTransactions?.length !== 4 ||
    report.deploymentPlan?.ownerTransactionCount !== 17 ||
    report.deploymentPlan?.multisigTransactionCount !== 4
  ) {
    throw new Error(`${label} verifier evidence is incomplete or not mainnet-only`);
  }
  assertBuildEvidence(report.build, manifest, `${label} verifier`);
  for (const [field, expected] of Object.entries(manifest.verification)) {
    if (report.manifest.verification?.[field] !== expected) {
      throw new Error(`${label} verifier verification.${field} mismatch`);
    }
  }
  if (
    !sameAddress(report.platform.address, manifest.contracts.seedXPlatform) ||
    !sameAddress(report.multisig.address, manifest.contracts.platformMultisig) ||
    !MAINNET_CONFIG.roles.signers.some((address) =>
      sameAddress(address, report.deploymentPlan.submitter)
    ) ||
    !MAINNET_CONFIG.roles.signers.some((address) =>
      sameAddress(address, report.deploymentPlan.approver)
    ) ||
    sameAddress(report.deploymentPlan.submitter, report.deploymentPlan.approver)
  ) {
    throw new Error(`${label} verifier contract or Multisig plan binding mismatch`);
  }
  return report;
}

function assertForkEvidence(report, manifest, expectedHarnessHash) {
  if (
    report?.schemaVersion !== 1 ||
    report.status !== "passed" ||
    report.safety?.forkOnly !== true ||
    report.safety?.hardhatNetworkRequired !== true ||
    report.safety?.realBroadcastPerformed !== false ||
    !equalHash(report.safety?.testHarnessHash, expectedHarnessHash) ||
    report.network?.chainId !== MAINNET_CONFIG.chainId ||
    report.deployment?.verifier?.verified !== true ||
    report.deployment?.verifier?.projectCountBeforeE2E !== 0
  ) {
    throw new Error("Fork E2E evidence is missing, stale, or not passed");
  }
  if (!equalHash(report.deployment.sourceBundleHash, manifest.build.sourceBundleHash)) {
    throw new Error("Fork E2E source bundle does not match the production manifest");
  }
  for (const field of ["releaseToolingHash", "configCommitment"]) {
    if (report.deployment[field] && !equalHash(report.deployment[field], manifest.build[field])) {
      throw new Error(`Fork E2E ${field} does not match the production manifest`);
    }
  }
  for (const [key, address] of Object.entries(manifest.contracts)) {
    if (!sameAddress(report.deployment?.contracts?.[key], address)) {
      throw new Error(`Fork E2E contract ${key} does not match the production manifest`);
    }
  }
  for (const key of REQUIRED_FORK_COVERAGE) {
    if (report.coverage?.[key]?.passed !== true) {
      throw new Error(`Fork E2E coverage ${key} did not pass`);
    }
  }
  if (
    report.coverage.vesting?.fullUnlock?.claimableAfter !== "0" ||
    report.invariants?.finalProjectState !== "Graduated" ||
    report.coverage.pointsAndThreeLevelTeam?.status !== "not-applicable-to-contract-layer"
  ) {
    throw new Error("Fork E2E final invariants or application-layer boundary is incomplete");
  }
  return report;
}

function assertGasEvidence(report, manifest, expectedHarnessHash, expectedManifestSha256) {
  const requiredChecks = (report?.balanceChecks || []).filter(
    ({ requiredForFixedDeploymentFlow }) => requiredForFixedDeploymentFlow === true
  );
  const requiredRoles = requiredChecks.map(({ role }) => role).sort();
  if (
    report?.schemaVersion !== 1 ||
    report.status !== "passed" ||
    report.observation?.mode !== "live-mainnet" ||
    report.observation?.networkName !== "robinhood" ||
    !String(report.observation?.client || "").trim() ||
    /hardhat/i.test(String(report.observation?.client || "")) ||
    !["primary", "backup"].includes(
      report.observation?.endpointLabel
    ) ||
    !equalHash(
      report.observation?.rpcEndpointFingerprint,
      MAINNET_CONFIG.rpcEndpointFingerprints?.[report.observation?.endpointLabel]
    ) ||
    report.network?.chainId !== MAINNET_CONFIG.chainId ||
    report.gate?.passed !== true ||
    report.gate?.signerReadinessPolicy !== "all-three-funded-for-any-two-of-three" ||
    report.gate?.blockingShortfalls?.length !== 0 ||
    report.policy?.perTransactionBufferBps !== 2500 ||
    report.policy?.finalMainnetPerTransactionEstimateByDeployScriptRequired !== true ||
    report.policy?.mainnetNitroFallbackAllowed !== false ||
    JSON.stringify(requiredRoles) !== JSON.stringify([
      "deployer",
      "platformSigner1",
      "platformSigner2",
      "platformSigner3"
    ]) ||
    requiredChecks.some((check) => check.passed !== true) ||
    !equalHash(report.forkEvidence?.testHarnessHash, expectedHarnessHash) ||
    !/^0x[0-9a-fA-F]{64}$/.test(report.forkEvidence?.manifestSha256 || "")
  ) {
    throw new Error("Live mainnet gas-budget evidence is missing, stale, or failed");
  }
  assertBuildEvidence(report.currentRelease, manifest, "Gas budget current release");
  assertBuildEvidence(report.forkEvidence, manifest, "Gas budget fork evidence");
  if (
    report.productionManifestSha256 != null &&
    !equalHash(report.productionManifestSha256, expectedManifestSha256)
  ) {
    throw new Error("Gas budget production manifest hash does not match");
  }
  return report;
}

function assertSourceVerificationEvidence(report, manifest, expectedManifestSha256) {
  const expectedKeys = Object.keys(manifest.contracts).sort();
  const planKeys = (report?.contracts || []).map(({ key }) => key).sort();
  const validatedKeys = (report?.validatedContracts || []).map(({ key }) => key).sort();
  const resultKeys = (report?.results || []).map(({ key }) => key).sort();
  if (
    report?.schemaVersion !== 1 ||
    report.status !== "verified" ||
    report.sourceSubmissionPerformed !== true ||
    report.network?.chainId !== MAINNET_CONFIG.chainId ||
    report.network?.executionMode !== "mainnet" ||
    !["primary", "backup"].includes(report.network?.rpcLabel) ||
    !equalHash(
      report.network?.rpcEndpointFingerprint,
      MAINNET_CONFIG.rpcEndpointFingerprints?.[report.network?.rpcLabel]
    ) ||
    report.manifest?.forkOnly !== false ||
    !equalHash(report.manifest?.sha256, expectedManifestSha256) ||
    report.deploymentCompletion?.blockNumber !== manifest.deploymentCompletedBlock ||
    !/^0x[0-9a-fA-F]{64}$/.test(report.deploymentCompletion?.blockHash || "") ||
    JSON.stringify(planKeys) !== JSON.stringify(expectedKeys) ||
    JSON.stringify(validatedKeys) !== JSON.stringify(expectedKeys) ||
    JSON.stringify(resultKeys) !== JSON.stringify(expectedKeys) ||
    report.results.some(({ status }) => !["verified", "already_verified"].includes(status))
  ) {
    throw new Error("Blockscout source-verification evidence is incomplete or not mainnet-only");
  }
  assertBuildEvidence(report.manifest, manifest, "Blockscout source verification");
  for (const entry of report.contracts) {
    if (!sameAddress(entry.address, manifest.contracts[entry.key])) {
      throw new Error(`Blockscout source-verification address mismatch for ${entry.key}`);
    }
  }
  for (const entry of report.results) {
    if (!sameAddress(entry.address, manifest.contracts[entry.key])) {
      throw new Error(`Blockscout verification result address mismatch for ${entry.key}`);
    }
  }
  return report;
}

function assertReleaseEvidence(
  manifest,
  evidence,
  expectedHarnessHash,
  expectedManifestSha256
) {
  assertProductionMainnetManifest(manifest);
  if (!/^0x[0-9a-fA-F]{64}$/.test(expectedManifestSha256 || "")) {
    throw new Error("Current production manifest SHA-256 is missing");
  }
  const primary = assertVerifierEvidence(
    evidence.primaryVerifier,
    "primary",
    manifest,
    expectedManifestSha256
  );
  const backup = assertVerifierEvidence(
    evidence.backupVerifier,
    "backup",
    manifest,
    expectedManifestSha256
  );
  if (
    !equalHash(primary.build.configCommitment, backup.build.configCommitment) ||
    equalHash(primary.rpcEndpointFingerprint, backup.rpcEndpointFingerprint) ||
    !equalHash(
      primary.manifest.deploymentCompletedBlockHash,
      backup.manifest.deploymentCompletedBlockHash
    ) ||
    !sameAddress(primary.platform.address, backup.platform.address) ||
    !sameAddress(primary.multisig.address, backup.multisig.address)
  ) {
    throw new Error("Primary and backup verifier evidence is not independent or does not match");
  }
  assertForkEvidence(evidence.forkE2E, manifest, expectedHarnessHash);
  assertGasEvidence(
    evidence.gasBudget,
    manifest,
    expectedHarnessHash,
    expectedManifestSha256
  );
  const source = assertSourceVerificationEvidence(
    evidence.sourceVerification,
    manifest,
    expectedManifestSha256
  );
  if (!equalHash(
    source.deploymentCompletion.blockHash,
    primary.manifest.deploymentCompletedBlockHash
  )) {
    throw new Error("Source verification completion block does not match dual verifier evidence");
  }
  return evidence;
}

function copy(output, source, destination = source) {
  const from = path.join(ROOT, source);
  if (!fs.existsSync(from)) throw new Error(`Missing Robinhood handoff source: ${source}`);
  const to = path.join(output, destination);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function assertNoPrivateMaterial(output) {
  const privateAssignment =
    /\b(?:private[_-]?key|privateKey|mnemonic|seed[_-]?phrase|seedPhrase)\s*[:=]\s*["']?(?:0x)?[0-9a-f]{64}["']?/i;
  const uppercasePrivateAssignment =
    /\b[A-Z][A-Z0-9_]*PRIVATE_KEY\s*[:=]\s*["']?(?:0x)?[0-9a-f]{64}["']?/;
  const mnemonicAssignment =
    /\b(?:mnemonic|seed[_-]?phrase|seedPhrase)\s*[:=]\s*["'][^"'\r\n]{16,}["']/i;
  const keystoreJson = /"crypto"\s*:\s*\{[\s\S]{0,4096}"ciphertext"\s*:/i;
  const pem = /-----BEGIN (?:EC |RSA )?PRIVATE KEY-----/;
  for (const file of filesUnder(output)) {
    const relative = path.relative(output, file).replaceAll(path.sep, "/");
    if (/(^|\/)(node_modules|artifacts|cache)(\/|$)|\.env($|\.)|test-accounts|progress\.json/i.test(relative)) {
      throw new Error(`Forbidden Robinhood handoff path: ${relative}`);
    }
    if (/(^|\/)[^/]*(?:mnemonic|seed[-_]?phrase|private[-_]?key|keystore)[^/]*$/i.test(relative)) {
      throw new Error(`Private material filename found in Robinhood handoff: ${relative}`);
    }
    const content = fs.readFileSync(file);
    if (content.includes(0)) continue;
    const text = content.toString("utf8");
    if (
      privateAssignment.test(text) ||
      uppercasePrivateAssignment.test(text) ||
      mnemonicAssignment.test(text) ||
      keystoreJson.test(text) ||
      pem.test(text)
    ) {
      throw new Error(`Private material found in Robinhood handoff: ${relative}`);
    }
  }
}

function writeChecksums(output) {
  const files = filesUnder(output)
    .filter((file) => path.basename(file) !== "SHA256SUMS.txt")
    .sort((a, b) => path.relative(output, a).localeCompare(path.relative(output, b), "en"));
  fs.writeFileSync(
    path.join(output, "SHA256SUMS.txt"),
    `${files.map((file) => `${sha256File(file)}  ./${path.relative(output, file).replaceAll(path.sep, "/")}`).join("\n")}\n`
  );
}

function renderReadme(manifest, config, evidenceIndex = null) {
  return `# SeedX Robinhood Mainnet Frontend/Backend Handoff\n\n` +
    `- Status: \`${config.status}\`\n` +
    `- Protocol: \`${config.protocolVersion}\`\n` +
    `- Chain ID: \`${config.network.chainId}\`\n` +
    `- Source bundle: \`${config.release.sourceBundleHash}\`\n` +
    `- Manifest SHA-256: \`${config.release.manifestSha256}\`\n` +
    `- SeedXPlatform: \`${manifest.contracts.seedXPlatform}\`\n` +
    `- PlatformMultisig: \`${manifest.contracts.platformMultisig}\`\n` +
    `- Tier: \`${config.tier.name}\` / \`${config.tier.key}\`\n\n` +
    `The complete RPC, role, USDG, Uniswap v4, ABI, indexing and failure-handling instructions are in ` +
    `\`docs/SeedX_Robinhood_Mainnet_Frontend_Backend_Handoff_20260831.md\`.\n\n` +
    `Release evidence: ${evidenceIndex ? "included and validated" : "not attached to this README render"}.\n\n` +
    `This is an evidence and integration archive, not a deployment authorization or an offline executable bundle. ` +
    `It contains no node_modules, compiled artifacts, private key, wallet seed, signer access, or permission to broadcast. ` +
    `The included contracts and verifier dependency files allow an independent verifier reproduction only after ` +
    `Node.js 20.20.2, npm dependencies, compilation, a read-only Robinhood RPC, and the packaged manifest are supplied. ` +
    `Validate \`SHA256SUMS.txt\` before using any file.\n`;
}

function main() {
  if (process.version !== "v20.20.2") {
    throw new Error(`Robinhood handoff requires Node.js 20.20.2; current ${process.version}`);
  }
  const manifestContent = fs.readFileSync(MANIFEST_PATH, "utf8");
  const manifestSha256 = sha256Content(manifestContent);
  const manifest = JSON.parse(manifestContent);
  assertProductionMainnetManifest(manifest);
  const paths = evidencePaths();
  const loadedEvidence = Object.fromEntries(
    Object.entries(paths).map(([key, file]) => [key, readEvidence(file, key)])
  );
  const evidence = Object.fromEntries(
    Object.entries(loadedEvidence).map(([key, item]) => [key, item.value])
  );
  const testHarnessHash = computeForkHarnessHash(ROOT);
  assertReleaseEvidence(manifest, evidence, testHarnessHash, manifestSha256);
  const config = buildIntegrationConfig(manifest, manifestContent, {
    releaseEvidenceVerified: true
  });
  const abiEvidence = assertAbiArtifacts(ROOT);
  const name = `${config.protocolVersion}_handoff`;
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "seedx-robinhood-handoff-"));
  const output = assertContainedPath(tempRoot, path.join(tempRoot, name), "Handoff staging path");
  const zipPath = assertContainedPath(
    PACKAGE_ROOT,
    path.join(PACKAGE_ROOT, `${name}.zip`),
    "Handoff ZIP path"
  );
  if (fs.existsSync(zipPath)) throw new Error(`Refusing to overwrite Robinhood handoff: ${zipPath}`);
  fs.mkdirSync(output, { recursive: true });
  fs.mkdirSync(PACKAGE_ROOT, { recursive: true });
  try {
    for (const file of [
      ...ABI_FILES,
      ...verifierDependencyFiles(ROOT)
    ]) copy(output, file);
    const handoffTemplate = fs.readFileSync(path.join(ROOT, FINAL_HANDOFF_DOCUMENT), "utf8");
    const finalHandoff = renderFinalHandoffDocument(manifest, config, handoffTemplate);
    fs.mkdirSync(path.join(output, "docs"), { recursive: true });
    fs.writeFileSync(path.join(output, FINAL_HANDOFF_DOCUMENT), finalHandoff);
    fs.mkdirSync(path.join(output, "deployments"), { recursive: true });
    fs.writeFileSync(path.join(output, "deployments", "robinhood-mainnet.json"), manifestContent);
    fs.mkdirSync(path.join(output, "config"), { recursive: true });
    fs.writeFileSync(
      path.join(output, "config", "robinhood-mainnet-integration.json"),
      `${JSON.stringify(config, null, 2)}\n`
    );
    fs.mkdirSync(path.join(output, "evidence"), { recursive: true });
    const evidenceDestinations = {
      primaryVerifier: "primary-verifier.json",
      backupVerifier: "backup-verifier.json",
      forkE2E: "fork-e2e.json",
      gasBudget: "gas-budget.json",
      sourceVerification: "blockscout-source-verification.json"
    };
    const evidenceIndex = {
      schemaVersion: 1,
      status: "passed",
      testHarnessHash,
      sourceBundleHash: manifest.build.sourceBundleHash,
      releaseToolingHash: manifest.build.releaseToolingHash,
      configCommitment: manifest.build.configCommitment,
      manifestSha256,
      abiArtifacts: abiEvidence,
      files: {}
    };
    for (const [key, destination] of Object.entries(evidenceDestinations)) {
      const target = path.join(output, "evidence", destination);
      fs.writeFileSync(target, loadedEvidence[key].content);
      evidenceIndex.files[key] = {
        file: `evidence/${destination}`,
        sha256: sha256File(target)
      };
    }
    fs.writeFileSync(
      path.join(output, "evidence", "release-evidence-index.json"),
      `${JSON.stringify(evidenceIndex, null, 2)}\n`
    );
    fs.writeFileSync(
      path.join(output, "HANDOFF_README.md"),
      renderReadme(manifest, config, evidenceIndex)
    );
    assertNoPrivateMaterial(output);
    writeChecksums(output);
    execFileSync("python3", [path.join(ROOT, "scripts", "create-handoff-zip.py"), output, zipPath], {
      cwd: ROOT,
      stdio: "inherit"
    });
    execFileSync("python3", ["-m", "zipfile", "-t", zipPath], { cwd: ROOT, stdio: "inherit" });
    console.log(`Robinhood mainnet handoff ZIP: ${zipPath}`);
    console.log(`Robinhood mainnet handoff SHA256: ${sha256File(zipPath)}`);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

module.exports = {
  ABI_ARTIFACTS,
  REQUIRED_FORK_COVERAGE,
  VERIFIER_FIXED_FILES,
  assertAbiArtifacts,
  assertContainedPath,
  assertFinalHandoffDocument,
  assertForkEvidence,
  assertGasEvidence,
  assertNoPrivateMaterial,
  assertReleaseEvidence,
  assertSourceVerificationEvidence,
  assertVerifierEvidence,
  evidencePaths,
  main,
  readEvidence,
  renderFinalHandoffDocument,
  sha256Content,
  renderReadme,
  verifierDependencyFiles
};

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
}
