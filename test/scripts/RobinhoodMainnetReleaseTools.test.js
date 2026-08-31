const { expect } = require("chai");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ethers } = require("hardhat");
const {
  buildManifestTemplate,
  MAINNET_CONFIG,
  REQUIRED_TRANSACTION_STEPS,
  transactionRecord
} = require("../../scripts/lib/robinhood-mainnet-deployment");
const { buildDeploymentPlan } = require("../../scripts/deploy-robinhood-mainnet");
const {
  assertProtocolVersion,
  buildIntegrationConfig
} = require("../../scripts/generate-robinhood-mainnet-integration-config");
const {
  assertContainedPath,
  assertAbiArtifacts,
  assertNoPrivateMaterial,
  assertReleaseEvidence,
  readEvidence,
  renderFinalHandoffDocument,
  sha256Content,
  renderReadme,
  verifierDependencyFiles
} = require("../../scripts/build-robinhood-mainnet-handoff");
const { parseAudit } = require("../../scripts/report-development-audit");

const CONTRACT_NAMES = [
  "curveTableRegistry",
  "curveTable",
  "seedXProjectRules",
  "seedXProjectImplementation",
  "platformMultisig",
  "seedXPlatform",
  "uniswapV4GraduationAdapter",
  "seedXUniswapV4Hook"
];

const hash = (number) => `0x${number.toString(16).padStart(64, "0")}`;

function completedTransactionRecord({
  step,
  from,
  to,
  nonce,
  calldata,
  createdAddress,
  runtimeCodeHash = null,
  runtimeCodeBytes = null,
  targetCodeHash = null,
  index
}) {
  return transactionRecord({
    step,
    label: step,
    status: "confirmed",
    txHash: hash(400 + index),
    from,
    to,
    nonce,
    calldata,
    preparedAtBlock: 1,
    submittedAt: "2026-08-31T00:00:00.000Z",
    createdAddress,
    runtimeCodeHash,
    runtimeCodeBytes,
    targetCodeHash,
    gas: {
      estimationSource: "nitro-node-interface",
      nodeInterfaceAvailable: true,
      fallbackReason: null,
      rpcEstimate: "100",
      nitroGasEstimate: "90",
      gasEstimate: "100",
      gasEstimateForL1: "10",
      baseFee: "1",
      l1BaseFeeEstimate: "1",
      nodeInterface: "0x00000000000000000000000000000000000000C8",
      contractCreation: Boolean(createdAddress),
      limitBasis: "max-rpc-nitro",
      limit: "125",
      feeMode: "eip1559",
      feeCap: "2",
      maxFeePerGas: "2",
      maxPriorityFeePerGas: "1",
      gasPrice: null,
      maximumCost: "250",
      balanceBefore: "1000",
      reserve: "1"
    },
    fee: {
      mode: "eip1559",
      transactionType: 2,
      maxFeePerGas: "2",
      maxPriorityFeePerGas: "1",
      gasPrice: null
    },
    receipt: {
      status: 1,
      blockNumber: index + 2,
      blockHash: hash(500 + index),
      transactionIndex: 0,
      gasUsed: "1",
      effectiveGasPrice: "1",
      cumulativeGasUsed: "1"
    }
  });
}

let completedManifestPromise;

async function buildCompletedManifest() {
  const [runner] = await ethers.getSigners();
  const plan = await buildDeploymentPlan(runner, 3);
  const contracts = plan.addresses;
  const manifest = buildManifestTemplate({
    sourceBundleHash: hash(12),
    releaseToolingHash: hash(34),
    configCommitment: plan.configCommitment,
    gitCommit: "1bb2497f1b05e150a632b80aa40c5ab20a16bc20",
    startBlock: 123,
    startNonce: 3,
    contracts,
    deploymentPlan: plan.publicPlan,
    mode: "broadcast"
  });
  manifest.status = "completed";
  manifest.deploymentCompletedBlock = 234;
  manifest.tier.version = 3;
  manifest.tier.enabled = true;
  manifest.integrity.runtimeCodeHashes = Object.fromEntries(
    CONTRACT_NAMES.map((name, index) => [name, `0x${(index + 17).toString(16).padStart(64, "0")}`])
  );
  manifest.integrity.hookSalt = plan.hookSalt;
  manifest.integrity.hookAddress = plan.hookAddress;
  const deploymentAddresses = {
    "deploy-curve-table-registry": contracts.curveTableRegistry,
    "deploy-seedx-project-rules": contracts.seedXProjectRules,
    "deploy-seedx-project-implementation": contracts.seedXProjectImplementation,
    "deploy-platform-multisig": contracts.platformMultisig,
    "deploy-seedx-platform": contracts.seedXPlatform
  };
  const transactions = {};
  let index = 0;
  for (const item of plan.publicPlan) {
    const createdAddress = deploymentAddresses[item.step] || null;
    const createdKey = createdAddress
      ? Object.keys(contracts).find((key) => contracts[key] === createdAddress)
      : null;
    const targetKey = item.to
      ? Object.keys(contracts).find((key) => contracts[key] === item.to)
      : null;
    transactions[item.step] = completedTransactionRecord({
      step: item.step,
      from: MAINNET_CONFIG.deployer,
      to: plan.requests[item.step].to || null,
      nonce: item.nonce,
      calldata: plan.requests[item.step].data,
      createdAddress,
      runtimeCodeHash: createdKey ? manifest.integrity.runtimeCodeHashes[createdKey] : null,
      runtimeCodeBytes: createdKey ? 100 : null,
      targetCodeHash: targetKey ? manifest.integrity.runtimeCodeHashes[targetKey] : null,
      index: index++
    });
  }
  for (const call of plan.multisigPlan) {
    transactions[`${call.key}-submit`] = completedTransactionRecord({
      step: `${call.key}-submit`,
      from: MAINNET_CONFIG.roles.signers[0],
      to: contracts.platformMultisig,
      nonce: 100 + call.transactionId,
      calldata: call.submitCalldata,
      createdAddress: null,
      targetCodeHash: manifest.integrity.runtimeCodeHashes.platformMultisig,
      index: index++
    });
    transactions[`${call.key}-approve`] = completedTransactionRecord({
      step: `${call.key}-approve`,
      from: MAINNET_CONFIG.roles.signers[1],
      to: contracts.platformMultisig,
      nonce: 200 + call.transactionId,
      calldata: call.approveCalldata,
      createdAddress: null,
      targetCodeHash: manifest.integrity.runtimeCodeHashes.platformMultisig,
      index: index++
    });
  }
  manifest.transactions = transactions;
  manifest.verification = {
    forkOnly: false,
    finalBlock: manifest.deploymentCompletedBlock,
    curveRegistered: true,
    tierVersion: 3,
    rolesVerified: true,
    dependenciesVerified: true,
    multisigReadSmokeExecuted: true,
    projectCreationPerformed: false
  };
  return manifest;
}

async function completedManifest() {
  completedManifestPromise ||= buildCompletedManifest();
  return structuredClone(await completedManifestPromise);
}

function verifierEvidence(manifest, label, manifestSha256) {
  const completionHash = `0x${"66".repeat(32)}`;
  return {
    schemaVersion: 1,
    verified: true,
    executionMode: "mainnet",
    forkOnly: false,
    rpcLabel: label,
    rpcEndpointFingerprint: MAINNET_CONFIG.rpcEndpointFingerprints[label],
    network: {
      chainId: 4663,
      snapshotBlockNumber: 300,
      snapshotBlockHash: `0x${"77".repeat(32)}`,
      providerClient: "nitro-fixture/1.0",
      deploymentCompletedBlock: manifest.deploymentCompletedBlock,
      deploymentCompletedBlockHash: completionHash
    },
    build: { ...manifest.build },
    deploymentPlan: {
      ownerTransactionCount: 17,
      multisigTransactionCount: 4,
      submitter: MAINNET_CONFIG.roles.signers[0],
      approver: MAINNET_CONFIG.roles.signers[1]
    },
    manifest: {
      status: "completed",
      executionMode: "mainnet",
      forkOnly: false,
      sha256: manifestSha256,
      deploymentCompletedBlock: manifest.deploymentCompletedBlock,
      deploymentCompletedBlockHash: completionHash,
      verification: { ...manifest.verification }
    },
    platform: { address: manifest.contracts.seedXPlatform, projectCount: 0 },
    multisig: {
      address: manifest.contracts.platformMultisig,
      transactionCount: "4",
      plannedTransactions: Array.from({ length: 4 }, (_, transactionId) => ({ transactionId }))
    },
    transactions: {
      count: REQUIRED_TRANSACTION_STEPS.length,
      gas: {
        hardhatRpcFallbackCount: 0,
        nitroNodeInterfaceCount: REQUIRED_TRANSACTION_STEPS.length
      }
    }
  };
}

function releaseEvidence(manifest, manifestSha256) {
  const testHarnessHash = `0x${"88".repeat(32)}`;
  const coverage = Object.fromEntries([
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
  ].map((key) => [key, { passed: true }]));
  coverage.vesting.fullUnlock = { claimableAfter: "0" };
  coverage.pointsAndThreeLevelTeam = { status: "not-applicable-to-contract-layer" };
  const forkE2E = {
    schemaVersion: 1,
    status: "passed",
    safety: {
      forkOnly: true,
      hardhatNetworkRequired: true,
      realBroadcastPerformed: false,
      testHarnessHash
    },
    network: { chainId: 4663 },
    deployment: {
      sourceBundleHash: manifest.build.sourceBundleHash,
      contracts: { ...manifest.contracts },
      verifier: { verified: true, projectCountBeforeE2E: 0 }
    },
    coverage,
    invariants: { finalProjectState: "Graduated" }
  };
  const balanceChecks = [
    { role: "deployer", requiredForFixedDeploymentFlow: true, passed: true },
    ...MAINNET_CONFIG.roles.signers.map((_address, index) => ({
      role: `platformSigner${index + 1}`,
      requiredForFixedDeploymentFlow: true,
      passed: true
    }))
  ];
  const gasBudget = {
    schemaVersion: 1,
    status: "passed",
    observation: {
      mode: "live-mainnet",
      networkName: "robinhood",
      endpointLabel: "primary",
      rpcEndpointFingerprint: MAINNET_CONFIG.rpcEndpointFingerprints.primary,
      client: "nitro-fixture/1.0"
    },
    network: { chainId: 4663 },
    gate: {
      passed: true,
      signerReadinessPolicy: "all-three-funded-for-any-two-of-three",
      blockingShortfalls: []
    },
    policy: {
      perTransactionBufferBps: 2500,
      finalMainnetPerTransactionEstimateByDeployScriptRequired: true,
      mainnetNitroFallbackAllowed: false
    },
    balanceChecks,
    currentRelease: { ...manifest.build },
    forkEvidence: {
      ...manifest.build,
      testHarnessHash,
      manifestSha256: `0x${"44".repeat(32)}`
    },
    productionManifestSha256: manifestSha256
  };
  const sourceVerification = {
    schemaVersion: 1,
    status: "verified",
    sourceSubmissionPerformed: true,
    network: {
      chainId: 4663,
      executionMode: "mainnet",
      rpcLabel: "primary",
      rpcEndpointFingerprint: MAINNET_CONFIG.rpcEndpointFingerprints.primary
    },
    manifest: { ...manifest.build, forkOnly: false, sha256: manifestSha256 },
    deploymentCompletion: {
      blockNumber: manifest.deploymentCompletedBlock,
      blockHash: `0x${"66".repeat(32)}`
    },
    contracts: Object.entries(manifest.contracts).map(([key, address]) => ({ key, address })),
    validatedContracts: Object.keys(manifest.contracts).map((key) => ({ key })),
    results: Object.entries(manifest.contracts).map(([key, address]) => ({
      key,
      address,
      status: "verified"
    }))
  };
  return {
    testHarnessHash,
    evidence: {
      primaryVerifier: verifierEvidence(manifest, "primary", manifestSha256),
      backupVerifier: verifierEvidence(manifest, "backup", manifestSha256),
      forkE2E,
      gasBudget,
      sourceVerification
    }
  };
}

describe("Robinhood mainnet release tools", function () {
  it("builds a frontend/backend config from a completed secret-free manifest", async function () {
    const manifest = await completedManifest();
    const manifestContent = JSON.stringify(manifest);
    const config = buildIntegrationConfig(manifest, manifestContent);

    expect(config.network.chainId).to.equal(4663);
    expect(config.tier.name).to.equal("robinhood-uniswap-v4-production");
    expect(config.tier.key).to.equal(
      "0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922"
    );
    expect(config.contracts.platformMultisig).to.equal(manifest.contracts.platformMultisig);
    expect(config.roles.revenueRecipient).to.equal(MAINNET_CONFIG.roles.revenueRecipient);
    expect(config.uniswapV4.universalRouterVersion).to.equal("2.1.1");
    expect(config.uniswapV4.exactInputSingleEncoding).to.equal(
      "tuple(tuple(address,address,uint24,int24,address),bool,uint128,uint128,uint256,bytes)"
    );
    expect(config.uniswapV4.minHopPriceX36).to.equal("0");
    expect(config.release.deploymentEndBlock).to.equal(234);
    expect(config.release.executionMode).to.equal("mainnet");
    expect(config.release.forkOnly).to.equal(false);
    expect(config.status).to.equal("DEPLOYMENT_MANIFEST_DECLARED");
    expect(buildIntegrationConfig(manifest, manifestContent, {
      releaseEvidenceVerified: true
    }).status).to.equal("PRODUCTION_DEPLOYMENT_VERIFIED");
    expect(JSON.stringify(config)).not.to.include("quiknode.pro");
  });

  it("rejects planned, fork-only, and incompletely verified integration manifests", async function () {
    const planned = await completedManifest();
    planned.status = "planned";
    expect(() => buildIntegrationConfig(planned)).to.throw(
      "fully verified completed mainnet manifest"
    );

    const fork = await completedManifest();
    fork.network.executionMode = "hardhat-fork";
    fork.verification.forkOnly = true;
    expect(() => buildIntegrationConfig(fork)).to.throw(
      "fully verified completed mainnet manifest"
    );

    const incomplete = await completedManifest();
    incomplete.verification.dependenciesVerified = false;
    expect(() => buildIntegrationConfig(incomplete)).to.throw(
      "fully verified completed mainnet manifest"
    );
  });

  it("keeps the handoff RPC documentation but rejects private key material", function () {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "seedx-robinhood-release-tools-"));
    try {
      fs.writeFileSync(
        path.join(temp, "RPC.md"),
        "https://example.robinhood-mainnet.quiknode.pro/documented-endpoint/\n"
      );
      expect(() => assertNoPrivateMaterial(temp)).not.to.throw();
      fs.writeFileSync(
        path.join(temp, "private.txt"),
        `privateKey = "0x${"11".repeat(32)}"\n`
      );
      expect(() => assertNoPrivateMaterial(temp)).to.throw("Private material found");
      fs.writeFileSync(
        path.join(temp, "private.txt"),
        `PLATFORM_SIGNER_PRIVATE_KEY=0x${"22".repeat(32)}\n`
      );
      expect(() => assertNoPrivateMaterial(temp)).to.throw("Private material found");
      fs.writeFileSync(
        path.join(temp, "private.txt"),
        `private_key: 0x${"33".repeat(32)}\n`
      );
      expect(() => assertNoPrivateMaterial(temp)).to.throw("Private material found");
      fs.writeFileSync(
        path.join(temp, "private.txt"),
        '{"crypto":{"ciphertext":"deadbeef","cipher":"aes-128-ctr"}}\n'
      );
      expect(() => assertNoPrivateMaterial(temp)).to.throw("Private material found");
      fs.writeFileSync(
        path.join(temp, "private.txt"),
        'mnemonic = "one two three four five six seven eight nine ten eleven twelve"\n'
      );
      expect(() => assertNoPrivateMaterial(temp)).to.throw("Private material found");
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("rejects unsafe protocol versions and handoff path traversal", function () {
    expect(() => assertProtocolVersion("../../escape")).to.throw(
      "unsafe path characters"
    );
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "seedx-handoff-containment-"));
    try {
      expect(() => assertContainedPath(
        root,
        path.resolve(root, "..", "escape.zip"),
        "Handoff ZIP path"
      )).to.throw("escapes its allowed directory");
      expect(assertContainedPath(root, path.join(root, "safe.zip"), "Handoff ZIP path"))
        .to.equal(path.join(root, "safe.zip"));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects stale root ABI and renders a placeholder-free final handoff", async function () {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "seedx-abi-artifact-gate-"));
    const mappings = { "abi/Test.json": "artifacts/Test.json" };
    try {
      fs.mkdirSync(path.join(temp, "abi"), { recursive: true });
      fs.mkdirSync(path.join(temp, "artifacts"), { recursive: true });
      fs.writeFileSync(path.join(temp, "abi", "Test.json"), "[]\n");
      fs.writeFileSync(path.join(temp, "artifacts", "Test.json"), '{"abi":[]}\n');
      expect(() => assertAbiArtifacts(temp, mappings)).not.to.throw();
      fs.writeFileSync(path.join(temp, "abi", "Test.json"), '[{"type":"error"}]\n');
      expect(() => assertAbiArtifacts(temp, mappings)).to.throw("Stale root ABI");
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }

    expect(() => assertAbiArtifacts(path.join(__dirname, "../.."))).not.to.throw();
    const manifest = await completedManifest();
    const config = buildIntegrationConfig(manifest, JSON.stringify(manifest));
    const template = fs.readFileSync(
      path.join(__dirname, "../../docs/SeedX_Robinhood_Mainnet_Frontend_Backend_Handoff_20260831.md"),
      "utf8"
    );
    const rendered = renderFinalHandoffDocument(manifest, config, template);
    expect(rendered).to.include(manifest.contracts.seedXPlatform);
    expect(rendered).to.include(manifest.integrity.runtimeCodeHashes.seedXPlatform);
    expect(rendered).not.to.match(/TBD|predeploy|预部署/);
  });

  it("requires both verifiers, fork E2E, live gas, and Blockscout evidence", async function () {
    const manifest = await completedManifest();
    const manifestSha256 = sha256Content(JSON.stringify(manifest));
    const { evidence, testHarnessHash } = releaseEvidence(manifest, manifestSha256);
    expect(() => assertReleaseEvidence(
      manifest,
      evidence,
      testHarnessHash,
      manifestSha256
    )).not.to.throw();

    expect(() => readEvidence(
      path.join(os.tmpdir(), `missing-robinhood-release-evidence-${process.pid}.json`),
      "backupVerifier"
    )).to.throw("Missing Robinhood release evidence: backupVerifier");

    evidence.backupVerifier.verified = false;
    expect(() => assertReleaseEvidence(manifest, evidence, testHarnessHash, manifestSha256)).to.throw(
      "backup verifier evidence"
    );
    evidence.backupVerifier.verified = true;
    evidence.backupVerifier.rpcEndpointFingerprint =
      evidence.primaryVerifier.rpcEndpointFingerprint;
    expect(() => assertReleaseEvidence(manifest, evidence, testHarnessHash, manifestSha256)).to.throw(
      "backup verifier evidence"
    );
    evidence.backupVerifier.rpcEndpointFingerprint =
      MAINNET_CONFIG.rpcEndpointFingerprints.backup;
    evidence.primaryVerifier.rpcEndpointFingerprint =
      MAINNET_CONFIG.rpcEndpointFingerprints.backup;
    expect(() => assertReleaseEvidence(manifest, evidence, testHarnessHash, manifestSha256)).to.throw(
      "primary verifier evidence"
    );
    evidence.primaryVerifier.rpcEndpointFingerprint =
      MAINNET_CONFIG.rpcEndpointFingerprints.primary;
    evidence.primaryVerifier.manifest.sha256 = `0x${"55".repeat(32)}`;
    expect(() => assertReleaseEvidence(manifest, evidence, testHarnessHash, manifestSha256)).to.throw(
      "primary verifier evidence"
    );
    evidence.primaryVerifier.manifest.sha256 = manifestSha256;
    evidence.backupVerifier.manifest.deploymentCompletedBlockHash = `0x${"54".repeat(32)}`;
    evidence.backupVerifier.network.deploymentCompletedBlockHash = `0x${"54".repeat(32)}`;
    expect(() => assertReleaseEvidence(manifest, evidence, testHarnessHash, manifestSha256)).to.throw(
      "does not match"
    );
    evidence.backupVerifier.manifest.deploymentCompletedBlockHash = `0x${"66".repeat(32)}`;
    evidence.backupVerifier.network.deploymentCompletedBlockHash = `0x${"66".repeat(32)}`;
    evidence.forkE2E.safety.testHarnessHash = `0x${"99".repeat(32)}`;
    expect(() => assertReleaseEvidence(manifest, evidence, testHarnessHash, manifestSha256)).to.throw(
      "Fork E2E evidence"
    );
    evidence.forkE2E.safety.testHarnessHash = testHarnessHash;
    evidence.gasBudget.status = "failed";
    expect(() => assertReleaseEvidence(manifest, evidence, testHarnessHash, manifestSha256)).to.throw(
      "gas-budget evidence"
    );
    evidence.gasBudget.status = "passed";
    evidence.sourceVerification.sourceSubmissionPerformed = false;
    expect(() => assertReleaseEvidence(manifest, evidence, testHarnessHash, manifestSha256)).to.throw(
      "source-verification evidence"
    );
  });

  it("packages the complete verifier source dependency closure without claiming deployment readiness", async function () {
    const files = verifierDependencyFiles(path.join(__dirname, "../.."));
    expect(files).to.include.members([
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
      "scripts/lib/uniswap-v4-hook.js",
      "contracts/platform/SeedXPlatform.sol"
    ]);
    expect(files.some((file) => file.startsWith("contracts/") && file.endsWith(".sol"))).to.equal(true);
    const manifest = await completedManifest();
    const readme = renderReadme(
      manifest,
      buildIntegrationConfig(manifest, JSON.stringify(manifest)),
      { status: "passed" }
    );
    expect(readme).to.include("not a deployment authorization");
    expect(readme).to.include("no node_modules, compiled artifacts");
  });

  it("renders a handoff README with the frozen Tier identity", async function () {
    const manifest = await completedManifest();
    const config = buildIntegrationConfig(manifest, JSON.stringify(manifest));
    const readme = renderReadme(manifest, config);
    expect(readme).to.include(config.tier.name);
    expect(readme).to.include(config.tier.key);
    expect(readme).to.include(manifest.contracts.seedXPlatform);
  });

  it("parses development audit totals without treating them as release status", function () {
    expect(
      parseAudit(JSON.stringify({ metadata: { vulnerabilities: { low: 20, moderate: 6, high: 16, critical: 0, total: 42 } } }))
    ).to.deep.equal({ low: 20, moderate: 6, high: 16, critical: 0, total: 42 });
    expect(() => parseAudit("not-json")).to.throw("valid JSON");
  });
});
