const fs = require("fs");
const os = require("os");
const path = require("path");
const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  MAINNET_CONFIG,
  REQUIRED_TRANSACTION_STEPS,
  RELEASE_TOOLING_FILES,
  TIER_KEY,
  TIER_NAME,
  assertMainnetManifest,
  buildManifestTemplate,
  canonicalMainnetCurve,
  computeReleaseToolingHash,
  protocolVersionFor,
  rpcEndpointFingerprint,
  transactionRecord
} = require("../../scripts/lib/robinhood-mainnet-deployment");
const {
  DEFAULT_OUTPUT_PATH,
  DEFAULT_PLAN_OUTPUT_PATH,
  DEFAULT_PROGRESS_PATH,
  FORK_OUTPUT_PATH,
  FORK_PROGRESS_PATH,
  acquireReleaseLock,
  assertAdminOnlyCheckpoint,
  assertCheckpointPairing,
  buildDeploymentPlan,
  buildFeePlan,
  assertCompletedResumeIdentity,
  assertReleasePaths,
  assertRpcEndpointPolicy,
  assertRpcPreflightAgreement,
  multisigPhaseAction,
  OUTPUT_PATH,
  PLAN_OUTPUT_PATH,
  requestIdentity,
  releaseReleaseLock,
  safeErrorMessage,
  tierCalldata,
  transactionFeeRecord,
  validateRecoveredTransaction
} = require("../../scripts/deploy-robinhood-mainnet");

const hash = (number) => `0x${number.toString(16).padStart(64, "0")}`;

let completedFixturePromise;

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

async function buildCompletedManifestFixture() {
  const [runner] = await ethers.getSigners();
  const plan = await buildDeploymentPlan(runner, 3);
  const contracts = plan.addresses;
  const manifest = buildManifestTemplate({
    sourceBundleHash: hash(100),
    releaseToolingHash: hash(101),
    configCommitment: plan.configCommitment,
    gitCommit: "1bb2497f1b05e150a632b80aa40c5ab20a16bc20",
    startBlock: 1,
    startNonce: 3,
    contracts,
    deploymentPlan: plan.publicPlan,
    mode: "broadcast"
  });
  manifest.status = "completed";
  manifest.protocolVersion = protocolVersionFor(manifest.build.sourceBundleHash);
  manifest.tier.version = 3;
  manifest.tier.enabled = true;
  manifest.integrity.runtimeCodeHashes = Object.fromEntries(
    Object.keys(contracts).map((name, index) => [name, hash(200 + index)])
  );
  manifest.integrity.hookSalt = plan.hookSalt;
  manifest.integrity.hookAddress = plan.hookAddress;
  manifest.verification = { forkOnly: false, projectCreationPerformed: false };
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
  return manifest;
}

async function completedManifestFixture() {
  completedFixturePromise ||= buildCompletedManifestFixture();
  return structuredClone(await completedFixturePromise);
}

describe("Robinhood mainnet deployment tooling", function () {
  it("pins the final Tier identity, formal timing, economics, roles and dependencies", function () {
    expect(TIER_NAME).to.equal("robinhood-uniswap-v4-production");
    expect(TIER_KEY).to.equal(ethers.id(TIER_NAME));
    expect(TIER_KEY).to.equal(
      "0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922"
    );
    expect(MAINNET_CONFIG).to.deep.include({
      chainId: 4663,
      deployer: "0x896f82E06D10C6Ef8889883facF444124374D543"
    });
    expect(MAINNET_CONFIG.roles).to.deep.equal({
      signers: [
        "0x922803Ddab6d85F5baad111510ae9258d88E3cb6",
        "0x1e77e0186d619fFDc8F96494BC96BE012e7f6cB4",
        "0xfffA23A8717c7967c8dD936E944BB7EAdB3B6b4C"
      ],
      threshold: 2,
      revenueRecipient: "0x21B192463bE9Cdf29365bF89211Fd8b7DfAC51Ba"
    });
    expect(MAINNET_CONFIG.tier.timing).to.deep.equal({
      nodeSaleDuration: 7_776_000,
      nodeVestingCliffDuration: 2_592_000,
      nodeVestingTotalDuration: 31_536_000,
      governanceVotingPeriod: 604_800,
      governanceTimelock: 86_400,
      graduationMinTradingDuration: 15_552_000,
      graduationNotice: 604_800,
      graduationVolumeWindow: 2_592_000,
      graduationTurnoverThresholdBps: 1_000
    });
    expect(MAINNET_CONFIG.tier.economicPolicy).to.deep.equal({
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000
    });
    expect(MAINNET_CONFIG.tier.distributionPolicy).to.deep.equal({
      floorBps: 6_000,
      nodeBps: 2_000,
      issuerBps: 1_000,
      platformBps: 1_000
    });
    expect(MAINNET_CONFIG.dependencies.usdG.address).to.equal(
      "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168"
    );
  });

  it("pins the canonical 513-point curve commitments", function () {
    const curve = canonicalMainnetCurve();
    expect(curve.supplies).to.have.length(513);
    expect(curve.paramsHash).to.equal(
      "0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a"
    );
    expect(curve.pointsHash).to.equal(
      "0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62"
    );
  });

  it("builds the frozen nonce-3 deployment and Hook plan without sending", async function () {
    const [runner] = await ethers.getSigners();
    const plan = await buildDeploymentPlan(runner, 3);
    expect(plan.addresses).to.deep.equal({
      curveTableRegistry: "0x88653aF9cA5Eb099C56c3C2Aa9Bb3a5f509BB329",
      seedXProjectRules: "0xA6DA876fFDdaFe568F9368B024b6de4dFB3F76F1",
      seedXProjectImplementation: "0x68b72f27feD6B66c2EF251212553ACC145AAd83c",
      platformMultisig: "0x9a0f377e38Bb28c57470E54029417c876AfE137d",
      seedXPlatform: "0x91D07C564F2576cf2cAb6AfC24C2992224150FeA",
      uniswapV4GraduationAdapter: "0xaD14404b05844EF716477d52B8c1793c16C5a408",
      curveTable: "0xD24C48030Fd52a165D5791547425E08Ff677088E",
      seedXUniswapV4Hook: plan.hookAddress
    });
    expect(plan.hookSalt).to.equal(ethers.zeroPadValue("0x784c", 32));
    expect(BigInt(plan.hookAddress) & 0x3fffn).to.equal(0x2200n);
    expect(plan.publicPlan).to.have.length(17);
    expect(plan.publicPlan.map((item) => item.nonce)).to.deep.equal(
      Array.from({ length: 17 }, (_value, index) => index + 3)
    );
    expect(plan.ownerNonces["deploy-seedx-platform"]).to.equal(7);
    expect(plan.ownerNonces["register-production-curve"]).to.equal(19);
    expect(plan.multisigPlan.map((call) => call.transactionId)).to.deep.equal([0, 1, 2, 3]);
    expect(plan.configCommitment).to.match(/^0x[0-9a-f]{64}$/);
    expect(plan.requests["deploy-seedx-platform"].data).to.match(/^0x[0-9a-f]+$/i);
  });

  it("encodes exact formal Tier calls", async function () {
    const [runner] = await ethers.getSigners();
    const factory = await ethers.getContractFactory("SeedXPlatform", runner);
    const platform = factory.attach("0x0000000000000000000000000000000000000010");
    const curve = canonicalMainnetCurve();
    const curveAddress = "0x0000000000000000000000000000000000000011";
    const adapterAddress = "0x0000000000000000000000000000000000000012";
    const data = tierCalldata(platform, curveAddress, adapterAddress, curve);
    const decoded = platform.interface.decodeFunctionData("setScaleTier", data.scaleTier);
    expect(decoded.scaleTier).to.equal(TIER_KEY);
    expect(decoded.curveTable).to.equal(curveAddress);
    expect(decoded.graduationAdapter).to.equal(adapterAddress);
    expect(decoded.nodeSaleDuration).to.equal(7_776_000n);
    expect(decoded.governanceVotingPeriod).to.equal(604_800n);
    expect(decoded.governanceTimelock).to.equal(86_400n);
    expect(decoded.graduationMinTradingDuration).to.equal(15_552_000n);
    expect(decoded.graduationNotice).to.equal(604_800n);
    expect(decoded.graduationTurnoverThresholdBps).to.equal(1_000n);
    expect(decoded.enabled).to.equal(true);
  });

  it("creates a secret-free dry-run manifest and validates the completed schema", async function () {
    const manifest = await completedManifestFixture();
    expect(() => assertMainnetManifest(manifest)).not.to.throw();
    const serialized = JSON.stringify(manifest);
    expect(serialized).not.to.include("quiknode.pro");
    expect(serialized).not.to.include("privateKey");
    expect(manifest.network.rpcPolicy).to.deep.equal({
      broadcast: "primary-only",
      backup: "read-only-recovery",
      credentialsPersisted: false,
      endpointFingerprints: { ...MAINNET_CONFIG.rpcEndpointFingerprints }
    });
    expect(manifest.integrity.noProjectCreated).to.equal(true);
    expect(path.basename(PLAN_OUTPUT_PATH)).to.equal("robinhood-mainnet-plan.json");
    expect(path.resolve(PLAN_OUTPUT_PATH)).not.to.equal(path.resolve(OUTPUT_PATH));
  });

  it("confines release state to fixed untracked, non-symlink deployment paths", function () {
    const temporaryRoot = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "seedx-release-paths-"))
    );
    const deployments = path.join(temporaryRoot, "deployments");
    fs.mkdirSync(deployments);
    const production = {
      progressPath: path.join(deployments, path.basename(DEFAULT_PROGRESS_PATH)),
      outputPath: path.join(deployments, path.basename(DEFAULT_OUTPUT_PATH)),
      planOutputPath: path.join(deployments, path.basename(DEFAULT_PLAN_OUTPUT_PATH))
    };
    try {
      expect(assertReleasePaths({
        mode: "mainnet-broadcast",
        root: temporaryRoot,
        ...production,
        isTracked: () => false
      })).to.deep.equal({
        progress: production.progressPath,
        output: production.outputPath,
        plan: production.planOutputPath
      });
      expect(() => assertReleasePaths({
        mode: "mainnet-broadcast",
        root: temporaryRoot,
        ...production,
        isTracked: (filePath) => filePath === production.outputPath
      })).to.throw("must not overwrite a tracked file");
      expect(() => assertReleasePaths({
        mode: "mainnet-broadcast",
        root: temporaryRoot,
        ...production,
        outputPath: path.join(temporaryRoot, "outside.json"),
        isTracked: () => false
      })).to.throw("not an allowed deployments path");

      const symlinkTarget = path.join(deployments, "symlink-target");
      fs.writeFileSync(symlinkTarget, "{}\n");
      fs.symlinkSync(symlinkTarget, production.outputPath);
      expect(() => assertReleasePaths({
        mode: "mainnet-broadcast",
        root: temporaryRoot,
        ...production,
        isTracked: () => false
      })).to.throw("must not be a symlink");
      fs.unlinkSync(production.outputPath);

      expect(() => assertReleasePaths({
        mode: "mainnet-broadcast",
        root: temporaryRoot,
        progressPath: path.join(deployments, path.basename(FORK_PROGRESS_PATH)),
        outputPath: path.join(deployments, path.basename(FORK_OUTPUT_PATH)),
        planOutputPath: production.planOutputPath,
        isTracked: () => false
      })).to.throw("not an allowed deployments path");
      expect(() => assertReleasePaths({
        mode: "fork-broadcast",
        root: temporaryRoot,
        progressPath: path.join(deployments, path.basename(FORK_PROGRESS_PATH)),
        outputPath: path.join(deployments, path.basename(FORK_OUTPUT_PATH)),
        planOutputPath: production.planOutputPath,
        isTracked: () => false
      })).not.to.throw();
    } finally {
      fs.rmSync(temporaryRoot, { recursive: true, force: true });
    }
  });

  it("requires formal output and progress checkpoints to remain a bound pair", async function () {
    const directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "seedx-checkpoint-pair-"))
    );
    const progressPath = path.join(directory, "progress.json");
    const outputPath = path.join(directory, "output.json");
    const manifest = await completedManifestFixture();
    const checkpoint = {
      status: "completed",
      sourceBundleHash: manifest.build.sourceBundleHash,
      releaseToolingHash: manifest.build.releaseToolingHash,
      configCommitment: manifest.build.configCommitment,
      gitCommit: manifest.build.gitCommit,
      startBlock: manifest.deployer.startBlock,
      startNonce: manifest.deployer.startNonce,
      protocolVersion: manifest.protocolVersion
    };
    try {
      fs.writeFileSync(outputPath, JSON.stringify(manifest));
      expect(() => assertCheckpointPairing({ progressPath, outputPath })).to.throw(
        "output exists without its progress checkpoint"
      );
      fs.writeFileSync(progressPath, JSON.stringify(checkpoint));
      expect(assertCheckpointPairing({ progressPath, outputPath })).to.deep.equal({
        progress: checkpoint,
        output: manifest
      });
      fs.unlinkSync(outputPath);
      expect(() => assertCheckpointPairing({ progressPath, outputPath })).to.throw(
        "completed checkpoint is missing its formal output"
      );
      checkpoint.status = "in_progress";
      fs.writeFileSync(progressPath, JSON.stringify(checkpoint));
      expect(assertCheckpointPairing({ progressPath, outputPath }).output).to.equal(null);
      fs.writeFileSync(outputPath, JSON.stringify(manifest));
      checkpoint.sourceBundleHash = hash(999);
      fs.writeFileSync(progressPath, JSON.stringify(checkpoint));
      expect(() => assertCheckpointPairing({ progressPath, outputPath })).to.throw(
        "does not match its progress checkpoint"
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("holds a canonical exclusive release lock and never auto-breaks a stale lock", function () {
    const directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "seedx-release-lock-"))
    );
    const lockPath = path.join(directory, "release.lock");
    let first;
    let second;
    try {
      first = acquireReleaseLock(lockPath);
      expect(fs.existsSync(lockPath)).to.equal(true);
      expect(() => acquireReleaseLock(lockPath)).to.throw(
        "remove the stale lock manually"
      );
      releaseReleaseLock(first);
      first = null;
      expect(fs.existsSync(lockPath)).to.equal(false);
      second = acquireReleaseLock(lockPath);
      expect(fs.existsSync(lockPath)).to.equal(true);
    } finally {
      if (first && fs.existsSync(lockPath)) releaseReleaseLock(first);
      if (second && fs.existsSync(lockPath)) releaseReleaseLock(second);
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rejects incomplete or ambiguous production evidence and binds every required transaction", async function () {
    const planned = await completedManifestFixture();
    planned.status = "planned";
    expect(() => assertMainnetManifest(planned)).to.throw("is not completed");

    const missingModeMarker = await completedManifestFixture();
    delete missingModeMarker.verification.forkOnly;
    expect(() => assertMainnetManifest(missingModeMarker)).to.throw(
      "execution mode is invalid"
    );

    const wrongStep = await completedManifestFixture();
    wrongStep.transactions[REQUIRED_TRANSACTION_STEPS[0]].step = "forged-step";
    expect(() => assertMainnetManifest(wrongStep)).to.throw("is not confirmed");

    const wrongProtocol = await completedManifestFixture();
    wrongProtocol.protocolVersion = "seedx_robinhood_mainnet_20260831_deadbeef";
    expect(() => assertMainnetManifest(wrongProtocol)).to.throw(
      "protocolVersion does not match sourceBundleHash"
    );

    const wrongNonce = await completedManifestFixture();
    wrongNonce.transactions["deploy-seedx-platform"].nonce += 1;
    expect(() => assertMainnetManifest(wrongNonce)).to.throw("frozen owner plan");

    const wrongMultisigCalldata = await completedManifestFixture();
    const submit = wrongMultisigCalldata.transactions["configure-scale-tier-submit"];
    submit.calldata = `${submit.calldata.slice(0, -2)}${submit.calldata.endsWith("00") ? "01" : "00"}`;
    submit.calldataHash = ethers.keccak256(submit.calldata);
    expect(() => assertMainnetManifest(wrongMultisigCalldata)).to.throw(
      "Multisig transaction plan mismatch"
    );
  });

  it("binds a completed resume output to its checkpoint before revalidation", async function () {
    const manifest = await completedManifestFixture();
    const progress = {
      status: "completed",
      sourceBundleHash: manifest.build.sourceBundleHash,
      releaseToolingHash: manifest.build.releaseToolingHash,
      configCommitment: manifest.build.configCommitment,
      gitCommit: manifest.build.gitCommit,
      startBlock: manifest.deployer.startBlock,
      startNonce: manifest.deployer.startNonce,
      protocolVersion: manifest.protocolVersion,
      plan: manifest.deploymentPlan,
      steps: manifest.transactions
    };
    const plan = {
      addresses: manifest.contracts,
      hookSalt: manifest.integrity.hookSalt,
      hookAddress: manifest.integrity.hookAddress
    };
    expect(() => assertCompletedResumeIdentity(manifest, progress, plan)).not.to.throw();
    const swapped = structuredClone(manifest);
    swapped.build.sourceBundleHash = hash(999);
    expect(() => assertCompletedResumeIdentity(swapped, progress, plan)).to.throw(
      "frozen progress checkpoint"
    );
  });

  it("requires matching dual-RPC dependency and nonce snapshots", function () {
    const snapshot = {
      endpointLabel: "primary",
      endpointFingerprint: MAINNET_CONFIG.rpcEndpointFingerprints.primary,
      chainId: 4663,
      dependencies: {
        revenueRecipient: {
          address: MAINNET_CONFIG.roles.revenueRecipient,
          runtimeCodeHash: hash(1),
          runtimeCodeBytes: 171
        }
      },
      nonces: {
        [MAINNET_CONFIG.deployer]: { latest: 3, pending: 3 }
      }
    };
    const backup = structuredClone(snapshot);
    backup.endpointLabel = "backup";
    backup.endpointFingerprint = MAINNET_CONFIG.rpcEndpointFingerprints.backup;
    expect(assertRpcPreflightAgreement(snapshot, backup)).to.equal(snapshot);
    const staleBackup = structuredClone(snapshot);
    staleBackup.endpointLabel = "backup";
    staleBackup.endpointFingerprint = MAINNET_CONFIG.rpcEndpointFingerprints.backup;
    staleBackup.nonces[MAINNET_CONFIG.deployer].pending = 4;
    expect(() => assertRpcPreflightAgreement(snapshot, staleBackup)).to.throw("nonce mismatch");
    const wrongRecipientCode = structuredClone(snapshot);
    wrongRecipientCode.endpointLabel = "backup";
    wrongRecipientCode.endpointFingerprint = MAINNET_CONFIG.rpcEndpointFingerprints.backup;
    wrongRecipientCode.dependencies.revenueRecipient.runtimeCodeHash = hash(2);
    expect(() => assertRpcPreflightAgreement(snapshot, wrongRecipientCode)).to.throw(
      "dependency snapshots do not match"
    );

    const swappedLabels = structuredClone(backup);
    swappedLabels.endpointLabel = "primary";
    expect(() => assertRpcPreflightAgreement(swappedLabels, snapshot)).to.throw(
      "Primary RPC preflight label or endpoint fingerprint mismatch"
    );
  });

  it("canonicalizes and pins primary/backup RPC endpoint fingerprints by label", function () {
    const primary = "https://primary.example/rpc-token/?b=2&a=1#ignored";
    const backup = "https://backup.example/other-token/";
    const expected = {
      primary: rpcEndpointFingerprint("https://primary.example/rpc-token/?a=1&b=2"),
      backup: rpcEndpointFingerprint(backup)
    };
    expect(assertRpcEndpointPolicy(primary, backup, expected)).to.deep.equal(expected);
    expect(() => assertRpcEndpointPolicy(backup, primary, expected)).to.throw(
      "primary RPC endpoint fingerprint mismatch"
    );
    expect(() => assertRpcEndpointPolicy(primary, primary, expected)).to.throw(
      "distinct primary and backup"
    );
    expect(() => assertRpcEndpointPolicy(
      "https://primary.example/wrong/",
      backup,
      expected
    )).to.throw(
      "primary RPC endpoint fingerprint mismatch"
    );
    expect(MAINNET_CONFIG.rpcEndpointFingerprints).to.deep.equal({
      primary: "0xb0add711eb389545148e327648443dd087c0bec8868ca143213ad9671c532cdd",
      backup: "0xcb872dec21f831c37ef75477b283c1210e9da6a9a6df68f3ed23d67db3ae6372"
    });
    if (process.env.ROBINHOOD_RPC && process.env.ROBINHOOD_BACKUP_RPC) {
      expect(
        assertRpcEndpointPolicy(
          process.env.ROBINHOOD_RPC,
          process.env.ROBINHOOD_BACKUP_RPC
        )
      ).to.deep.equal(MAINNET_CONFIG.rpcEndpointFingerprints);
    }
  });

  it("uses the safer RPC/Nitro maximum and freezes explicit fee fields", async function () {
    expect(buildFeePlan({ maxFeePerGas: 7n, maxPriorityFeePerGas: 2n })).to.deep.equal({
      feeMode: "eip1559",
      feeCap: 7n,
      maxFeePerGas: 7n,
      maxPriorityFeePerGas: 2n,
      gasPrice: null
    });
    expect(buildFeePlan({ gasPrice: 5n })).to.deep.equal({
      feeMode: "legacy",
      feeCap: 5n,
      maxFeePerGas: null,
      maxPriorityFeePerGas: null,
      gasPrice: 5n
    });
    expect(transactionFeeRecord({
      type: 2,
      maxFeePerGas: 7n,
      maxPriorityFeePerGas: 2n
    })).to.deep.equal({
      mode: "eip1559",
      transactionType: 2,
      maxFeePerGas: "7",
      maxPriorityFeePerGas: "2",
      gasPrice: null
    });
    const manifest = await completedManifestFixture();
    const record = manifest.transactions["deploy-curve-table-registry"];
    record.gas.rpcEstimate = "130";
    record.gas.gasEstimate = "130";
    record.gas.limit = "163";
    record.gas.maximumCost = "326";
    expect(() => assertMainnetManifest(manifest)).not.to.throw();
    record.gas.gasEstimate = "90";
    record.gas.limit = "113";
    record.gas.maximumCost = "226";
    expect(() => assertMainnetManifest(manifest)).to.throw("Nitro gas commitment is invalid");
  });

  it("rejects wrong Tier, RPC credentials, missing receipt and Project creation", async function () {
    const wrongTier = await completedManifestFixture();
    wrongTier.tier.id = hash(999);
    expect(() => assertMainnetManifest(wrongTier)).to.throw("Tier identity mismatch");

    const secret = await completedManifestFixture();
    secret.network.primaryRpc = "https://example.quiknode.pro/not-a-real-token";
    expect(() => assertMainnetManifest(secret)).to.throw("Forbidden sensitive field");

    const missingReceipt = await completedManifestFixture();
    delete missingReceipt.transactions[REQUIRED_TRANSACTION_STEPS[0]].receipt;
    expect(() => assertMainnetManifest(missingReceipt)).to.throw("is not confirmed");

    const projectCreated = await completedManifestFixture();
    projectCreated.verification.projectCreationPerformed = true;
    expect(() => assertMainnetManifest(projectCreated)).to.throw("must not create a Project");
  });

  it("allows the explicit Hardhat fork gas fallback but rejects it as mainnet evidence", async function () {
    const forkManifest = await completedManifestFixture();
    forkManifest.network.executionMode = "hardhat-fork";
    forkManifest.verification.forkOnly = true;
    for (const record of Object.values(forkManifest.transactions)) {
      record.gas.estimationSource = "hardhat-rpc-fallback";
      record.gas.nodeInterfaceAvailable = false;
      record.gas.fallbackReason = "no-code-or-empty-return";
      record.gas.nitroGasEstimate = "0";
      record.gas.gasEstimateForL1 = "0";
      record.gas.baseFee = "0";
      record.gas.l1BaseFeeEstimate = "0";
    }
    expect(() => assertMainnetManifest(forkManifest)).not.to.throw();

    forkManifest.network.executionMode = "mainnet";
    forkManifest.verification.forkOnly = false;
    expect(() => assertMainnetManifest(forkManifest)).to.throw(
      "forbidden gas estimation fallback"
    );
  });

  it("records and validates exact transaction intent for recovery", function () {
    const request = requestIdentity({
      to: "0x0000000000000000000000000000000000000010",
      value: 7n,
      data: "0x1234"
    });
    expect(request).to.deep.equal({
      to: "0x0000000000000000000000000000000000000010",
      value: 7n,
      data: "0x1234"
    });
    const record = transactionRecord({
      step: "example",
      label: "example",
      status: "submitted",
      txHash: hash(1),
      from: MAINNET_CONFIG.deployer,
      to: request.to,
      nonce: 3,
      value: request.value,
      calldata: request.data,
      preparedAtBlock: 1,
      gas: {
        feeMode: "eip1559",
        maxFeePerGas: "2",
        maxPriorityFeePerGas: "1",
        gasPrice: null
      }
    });
    const transaction = {
      from: record.from,
      to: record.to,
      nonce: record.nonce,
      value: 7n,
      data: "0x1234",
      type: 2,
      maxFeePerGas: 2n,
      maxPriorityFeePerGas: 1n,
      gasPrice: null
    };
    expect(() => validateRecoveredTransaction(transaction, record)).not.to.throw();
    transaction.data = "0x1235";
    expect(() => validateRecoveredTransaction(transaction, record)).to.throw(
      "does not match its checkpoint"
    );
  });

  it("uses separate submit and approval phases without duplicate actions", function () {
    expect(multisigPhaseAction({
      submitted: false,
      executed: false,
      currentSignerApproved: false,
      alternateSignerAvailable: false
    })).to.equal("submit");
    expect(multisigPhaseAction({
      submitted: true,
      executed: false,
      currentSignerApproved: true,
      alternateSignerAvailable: false
    })).to.equal("awaiting-multisig");
    expect(multisigPhaseAction({
      submitted: true,
      executed: false,
      currentSignerApproved: false,
      alternateSignerAvailable: false
    })).to.equal("approve-current");
    expect(multisigPhaseAction({
      submitted: true,
      executed: false,
      currentSignerApproved: true,
      alternateSignerAvailable: true
    })).to.equal("approve-alternate");
  });

  it("allows ADMIN_ONLY only after every owner step and Multisig submit is confirmed", async function () {
    const manifest = await completedManifestFixture();
    const checkpoint = {
      status: "awaiting_multisig",
      plan: manifest.deploymentPlan,
      steps: {},
      multisigCalls: {},
      multisigNonceLanes: {
        submitter: { address: MAINNET_CONFIG.roles.signers[0], startNonce: 100 }
      }
    };
    for (const item of manifest.deploymentPlan) {
      checkpoint.steps[item.step] = manifest.transactions[item.step];
    }
    for (const [index, key] of [
      "multisig-read-smoke",
      "configure-scale-tier",
      "configure-economic-policy",
      "configure-distribution-policy"
    ].entries()) {
      checkpoint.multisigCalls[key] = { transactionId: String(index) };
      checkpoint.steps[`${key}-submit`] = manifest.transactions[`${key}-submit`];
    }
    expect(assertAdminOnlyCheckpoint(checkpoint)).to.equal(checkpoint);

    const noAwaitingState = structuredClone(checkpoint);
    noAwaitingState.status = "in_progress";
    expect(() => assertAdminOnlyCheckpoint(noAwaitingState)).to.throw(
      "requires an existing awaiting_multisig checkpoint"
    );
    const missingOwner = structuredClone(checkpoint);
    delete missingOwner.steps[manifest.deploymentPlan[16].step];
    expect(() => assertAdminOnlyCheckpoint(missingOwner)).to.throw(
      "owner checkpoint"
    );
    const missingSubmit = structuredClone(checkpoint);
    delete missingSubmit.steps["configure-scale-tier-submit"];
    expect(() => assertAdminOnlyCheckpoint(missingSubmit)).to.throw(
      "requires the existing configure-scale-tier submission"
    );
  });

  it("executes an awaiting Multisig checkpoint only from a distinct second signer", async function () {
    const [signerA, signerB, signerC, recipient] = await ethers.getSigners();
    const factory = await ethers.getContractFactory("PlatformMultisig", signerA);
    const multisig = await factory.deploy(
      [signerA.address, signerB.address, signerC.address],
      2,
      recipient.address
    );
    await multisig.waitForDeployment();
    const inner = multisig.interface.encodeFunctionData("getSigners");
    const submitted = await multisig.connect(signerA).submit(multisig.target, 0, inner);
    await submitted.wait();
    const directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "seedx-multisig-resume-"))
    );
    const checkpointPath = path.join(directory, "awaiting.json");
    try {
      fs.writeFileSync(checkpointPath, JSON.stringify({
        status: "awaiting_multisig",
        transactionId: "0",
        submitter: signerA.address,
        target: multisig.target,
        calldata: inner,
        transactionCount: (await multisig.transactionCount()).toString()
      }));
      expect(await multisig.approvedBy(0, signerA.address)).to.equal(true);
      expect((await multisig.transactions(0)).executed).to.equal(false);

      const persistedCheckpoint = JSON.parse(fs.readFileSync(checkpointPath, "utf8"));
      expect(persistedCheckpoint.status).to.equal("awaiting_multisig");
      expect(persistedCheckpoint.transactionCount).to.equal("1");
      const restored = await multisig.transactions(persistedCheckpoint.transactionId);
      expect(restored.target).to.equal(persistedCheckpoint.target);
      expect(restored.data).to.equal(persistedCheckpoint.calldata);
      await (await multisig.connect(signerB).approve(persistedCheckpoint.transactionId)).wait();
      expect((await multisig.transactions(0)).executed).to.equal(true);
      expect(await multisig.transactionCount()).to.equal(1n);
      expect(await multisig.approvedBy(0, signerB.address)).to.equal(true);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("recovers prepared and submitted intent from the actual sender nonce and fixed fees", async function () {
    const [sender, recipient] = await ethers.getSigners();
    const nonce = await ethers.provider.getTransactionCount(sender.address, "pending");
    const feePlan = buildFeePlan(await ethers.provider.getFeeData());
    const gas = {
      feeMode: feePlan.feeMode,
      limit: "30000",
      maxFeePerGas: feePlan.maxFeePerGas == null ? null : feePlan.maxFeePerGas.toString(),
      maxPriorityFeePerGas:
        feePlan.maxPriorityFeePerGas == null ? null : feePlan.maxPriorityFeePerGas.toString(),
      gasPrice: feePlan.gasPrice == null ? null : feePlan.gasPrice.toString()
    };
    const prepared = transactionRecord({
      step: "actual-recovery",
      label: "actual-recovery",
      status: "prepared",
      from: sender.address,
      to: recipient.address,
      nonce,
      calldata: "0x1234",
      preparedAtBlock: await ethers.provider.getBlockNumber(),
      gas
    });
    const feeOverrides = feePlan.feeMode === "eip1559"
      ? {
          type: 2,
          maxFeePerGas: feePlan.maxFeePerGas,
          maxPriorityFeePerGas: feePlan.maxPriorityFeePerGas
        }
      : { type: 0, gasPrice: feePlan.gasPrice };
    const sent = await sender.sendTransaction({
      to: recipient.address,
      data: prepared.calldata,
      nonce,
      gasLimit: 30_000,
      ...feeOverrides
    });
    expect(validateRecoveredTransaction(sent, prepared)).to.deep.equal(
      transactionFeeRecord(sent)
    );
    const submittedCheckpoint = structuredClone(prepared);
    submittedCheckpoint.status = "submitted";
    submittedCheckpoint.txHash = sent.hash;
    const receipt = await sent.wait();
    expect(receipt.status).to.equal(1);
    const recovered = await ethers.provider.getTransaction(submittedCheckpoint.txHash);
    expect(validateRecoveredTransaction(recovered, submittedCheckpoint)).to.deep.equal(
      transactionFeeRecord(recovered)
    );
    const tampered = { ...recovered, data: "0x1235" };
    expect(() => validateRecoveredTransaction(tampered, submittedCheckpoint)).to.throw(
      "does not match its checkpoint"
    );
  });

  it("binds resumes to the release tooling and sanitizes errors", function () {
    expect(RELEASE_TOOLING_FILES).to.include("scripts/deploy-robinhood-mainnet.js");
    expect(RELEASE_TOOLING_FILES).to.include(
      "scripts/lib/robinhood-mainnet-deployment.js"
    );
    const repositoryRoot = path.join(__dirname, "../..");
    expect(computeReleaseToolingHash(repositoryRoot)).to.match(/^0x[0-9a-f]{64}$/);
    expect(RELEASE_TOOLING_FILES).to.include.members([
      "hardhat.config.js",
      "package.json",
      "package-lock.json",
      "pnpm-lock.yaml",
      "scripts/verify-robinhood-mainnet.js",
      "scripts/verify-robinhood-mainnet-source.js",
      "scripts/check-robinhood-mainnet-gas-budget.js",
      "scripts/build-robinhood-mainnet-handoff.js",
      "scripts/create-handoff-zip.py",
      "scripts/generate-robinhood-mainnet-integration-config.js",
      "scripts/run-robinhood-mainnet-fork-e2e.js",
      "scripts/test-robinhood-mainnet-fork-e2e.js"
    ]);
    const temporaryRoot = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "seedx-tooling-hash-"))
    );
    try {
      for (const relative of RELEASE_TOOLING_FILES) {
        const destination = path.join(temporaryRoot, relative);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.copyFileSync(path.join(repositoryRoot, relative), destination);
      }
      const baseline = computeReleaseToolingHash(temporaryRoot);
      for (const relative of RELEASE_TOOLING_FILES) {
        const target = path.join(temporaryRoot, relative);
        const original = fs.readFileSync(target);
        fs.appendFileSync(target, "\nrelease-tooling-mutation");
        expect(computeReleaseToolingHash(temporaryRoot)).not.to.equal(
          baseline,
          `${relative} mutation must change releaseToolingHash`
        );
        fs.writeFileSync(target, original);
      }
      expect(computeReleaseToolingHash(temporaryRoot)).to.equal(baseline);
    } finally {
      fs.rmSync(temporaryRoot, { recursive: true, force: true });
    }
    expect(
      safeErrorMessage(
        new Error("RPC https://host.quiknode.pro/sensitive-token failed")
      )
    ).not.to.include("sensitive-token");
    expect(
      safeErrorMessage(
        new Error(`DEPLOYER_PRIVATE_KEY=0x${"11".repeat(32)} rawTransaction=0x${"22".repeat(120)}`)
      )
    ).not.to.match(/11{8}|22{8}|PRIVATE_KEY=/);
  });

  it("contains no automatic project creation path", function () {
    const source = fs.readFileSync(
      path.join(__dirname, "../../scripts/deploy-robinhood-mainnet.js"),
      "utf8"
    );
    expect(source).not.to.match(/\.createProject\s*\(/);
    expect(source).not.to.include("PLATFORM_SIGNER_1_PRIVATE_KEY");
    expect(source).not.to.include("PLATFORM_SIGNER_2_PRIVATE_KEY");
    expect(source).to.include("PLATFORM_SIGNER_PRIVATE_KEY");
    expect(source).to.include("gasEstimateForL1");
    expect(source).to.include("l1BaseFeeEstimate");
  });
});
