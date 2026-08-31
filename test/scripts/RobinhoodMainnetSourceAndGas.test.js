const { expect } = require("chai");
const hre = require("hardhat");

const { ethers } = hre;
const {
  MAINNET_CONFIG,
  REQUIRED_TRANSACTION_STEPS,
  assertMainnetManifest,
  buildManifestTemplate,
  transactionRecord
} = require("../../scripts/lib/robinhood-mainnet-deployment");
const {
  buildDeploymentPlan
} = require("../../scripts/deploy-robinhood-mainnet");
const {
  verifyDeploymentPlanCommitments
} = require("../../scripts/verify-robinhood-mainnet");
const {
  CONTRACT_SPECS,
  RULES_FQN,
  SOURCE_VERIFICATION_FLAG,
  buildSourceVerificationPlan,
  executeSourceVerification,
  isAlreadyVerifiedError,
  validateSourceVerificationPlan
} = require("../../scripts/lib/robinhood-mainnet-source-verification");
const {
  BUFFER_BPS,
  NITRO_NODE_INTERFACE,
  buildGasBudgetReport
} = require("../../scripts/lib/robinhood-mainnet-gas-budget");

const hash = (number) => `0x${number.toString(16).padStart(64, "0")}`;

async function completedManifestFixture() {
  const [runner] = await ethers.getSigners();
  const plan = await buildDeploymentPlan(runner, 3);
  const manifest = buildManifestTemplate({
    sourceBundleHash: hash(100),
    releaseToolingHash: hash(101),
    configCommitment: plan.configCommitment,
    gitCommit: "1bb2497f1b05e150a632b80aa40c5ab20a16bc20",
    startBlock: 1,
    startNonce: 3,
    contracts: plan.addresses,
    deploymentPlan: plan.publicPlan,
    mode: "broadcast"
  });
  manifest.status = "completed";
  manifest.tier.version = 3;
  manifest.tier.enabled = true;
  manifest.integrity.runtimeCodeHashes = Object.fromEntries(
    Object.keys(plan.addresses).map((name, index) => [name, hash(200 + index)])
  );
  manifest.integrity.hookSalt = plan.hookSalt;
  manifest.integrity.hookAddress = plan.hookAddress;
  manifest.deploymentCompletedBlock = 2_000;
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

  const deploymentAddresses = {
    "deploy-curve-table-registry": plan.addresses.curveTableRegistry,
    "deploy-seedx-project-rules": plan.addresses.seedXProjectRules,
    "deploy-seedx-project-implementation": plan.addresses.seedXProjectImplementation,
    "deploy-platform-multisig": plan.addresses.platformMultisig,
    "deploy-seedx-platform": plan.addresses.seedXPlatform
  };
  const multisigRequests = Object.fromEntries(
    plan.multisigPlan.flatMap((call) => [
      [
        `${call.key}-submit`,
        { data: call.submitCalldata, signer: 0, nonce: 100 + call.transactionId }
      ],
      [
        `${call.key}-approve`,
        { data: call.approveCalldata, signer: 1, nonce: 200 + call.transactionId }
      ]
    ])
  );
  manifest.transactions = Object.fromEntries(
    REQUIRED_TRANSACTION_STEPS.map((step, index) => {
      const ownerRequest = plan.requests[step];
      const multisigRequest = multisigRequests[step];
      const createdAddress = deploymentAddresses[step] || null;
      const createdKey = createdAddress
        ? Object.keys(plan.addresses).find((key) => plan.addresses[key] === createdAddress)
        : null;
      const request = ownerRequest || {
        to: plan.addresses.platformMultisig,
        value: 0n,
        data: multisigRequest.data
      };
      const targetKey = request.to
        ? Object.keys(plan.addresses).find((key) => plan.addresses[key] === request.to)
        : null;
      const from = ownerRequest
        ? MAINNET_CONFIG.deployer
        : MAINNET_CONFIG.roles.signers[multisigRequest.signer];
      const gasEstimate = BigInt(100_000 + index);
      const gasLimit = (gasEstimate * 125n + 99n) / 100n;
      const maxFeePerGas = 300_000_000n;
      return [
        step,
        transactionRecord({
          step,
          label: step,
          status: "confirmed",
          txHash: hash(400 + index),
          from,
          to: request.to || null,
          nonce: ownerRequest ? plan.ownerNonces[step] : multisigRequest.nonce,
          value: request.value || 0n,
          calldata: request.data,
          preparedAtBlock: 1,
          submittedAt: "2026-08-31T00:00:00.000Z",
          createdAddress,
          runtimeCodeHash: createdKey
            ? manifest.integrity.runtimeCodeHashes[createdKey]
            : null,
          runtimeCodeBytes: createdKey ? 100 : null,
          targetCodeHash: targetKey
            ? manifest.integrity.runtimeCodeHashes[targetKey]
            : null,
          gas: {
            estimationSource: "nitro-node-interface",
            nodeInterfaceAvailable: true,
            fallbackReason: null,
            rpcEstimate: gasEstimate.toString(),
            nitroGasEstimate: (gasEstimate - 1n).toString(),
            gasEstimate: gasEstimate.toString(),
            gasEstimateForL1: String(index),
            baseFee: "200000000",
            l1BaseFeeEstimate: "1000000000",
            nodeInterface: "0x00000000000000000000000000000000000000C8",
            contractCreation: Boolean(createdAddress),
            limitBasis: "max-rpc-nitro",
            limit: gasLimit.toString(),
            feeMode: "eip1559",
            feeCap: maxFeePerGas.toString(),
            maxFeePerGas: maxFeePerGas.toString(),
            maxPriorityFeePerGas: "1000000",
            gasPrice: null,
            maximumCost: (gasLimit * maxFeePerGas + BigInt(request.value || 0)).toString(),
            balanceBefore: ethers.parseEther("1").toString(),
            reserve: "1"
          },
          fee: {
            mode: "eip1559",
            transactionType: 2,
            maxFeePerGas: maxFeePerGas.toString(),
            maxPriorityFeePerGas: "1000000",
            gasPrice: null
          },
          receipt: {
            status: 1,
            blockNumber: index + 2,
            blockHash: hash(500 + index),
            transactionIndex: 0,
            gasUsed: gasEstimate.toString(),
            effectiveGasPrice: "200000000",
            cumulativeGasUsed: gasEstimate.toString()
          }
        })
      ];
    })
  );
  assertMainnetManifest(manifest);
  return { manifest, plan };
}

async function forkEvidenceFixture() {
  const { manifest } = await completedManifestFixture();
  manifest.network.executionMode = "hardhat-fork";
  manifest.verification.forkOnly = true;
  for (const record of Object.values(manifest.transactions)) {
    record.gas.estimationSource = "hardhat-rpc-fallback";
    record.gas.nodeInterfaceAvailable = false;
    record.gas.fallbackReason = "no-code-or-empty-return";
    record.gas.gasEstimate = record.gas.rpcEstimate;
    record.gas.nitroGasEstimate = "0";
    record.gas.gasEstimateForL1 = "0";
    record.gas.baseFee = "0";
    record.gas.l1BaseFeeEstimate = "0";
  }
  assertMainnetManifest(manifest);
  const deploymentGasUsed = Object.values(manifest.transactions).reduce(
    (total, record) => total + BigInt(record.receipt.gasUsed),
    0n
  );
  const lifecycleTransactions = [
    {
      label: "create project",
      from: "0x0000000000000000000000000000000000009001",
      gasUsed: "900000"
    },
    {
      label: "buy",
      from: "0x0000000000000000000000000000000000009002",
      gasUsed: "300000"
    }
  ];
  const lifecycleGasUsed = lifecycleTransactions.reduce(
    (total, record) => total + BigInt(record.gasUsed),
    0n
  );
  const report = {
    schemaVersion: 1,
    status: "passed",
    safety: {
      forkOnly: true,
      hardhatNetworkRequired: true,
      realBroadcastPerformed: false,
      endpointCredentialsPersisted: false,
      testHarnessHash: hash(999)
    },
    network: {
      chainId: 4663,
      forkBlockNumber: 123,
      forkBlockHash: hash(900)
    },
    actors: {
      issuer: lifecycleTransactions[0].from,
      traderA: lifecycleTransactions[1].from
    },
    deployment: {
      sourceBundleHash: manifest.build.sourceBundleHash,
      contracts: { ...manifest.contracts },
      gas: {
        transactionCount: REQUIRED_TRANSACTION_STEPS.length,
        totalGasUsed: deploymentGasUsed.toString()
      }
    },
    transactions: lifecycleTransactions,
    totalLifecycleGasUsed: lifecycleGasUsed.toString(),
    totalGasUsed: (deploymentGasUsed + lifecycleGasUsed).toString()
  };
  return { manifest, report };
}

function gasGateMetadata(manifest, report) {
  return {
    forkManifestSha256: hash(997),
    expectedTestHarnessHash: report.safety.testHarnessHash,
    currentCommitments: {
      sourceBundleHash: manifest.build.sourceBundleHash,
      releaseToolingHash: manifest.build.releaseToolingHash,
      configCommitment: manifest.build.configCommitment,
      latestNonce: manifest.deployer.startNonce,
      pendingNonce: manifest.deployer.startNonce,
      contracts: { ...manifest.contracts }
    },
    observation: {
      mode: "live-mainnet",
      networkName: "robinhood",
      endpointLabel: "primary",
      rpcEndpointFingerprint: MAINNET_CONFIG.rpcEndpointFingerprints.primary,
      client: "fixture"
    }
  };
}

describe("Robinhood mainnet source verification and gas gate", function () {
  it("builds the exact eight-contract Blockscout plan", async function () {
    const { manifest, plan } = await completedManifestFixture();
    expect(verifyDeploymentPlanCommitments(manifest, plan)).to.deep.equal({
      ownerTransactionCount: 17,
      multisigTransactionCount: 4,
      submitter: ethers.getAddress(MAINNET_CONFIG.roles.signers[0]),
      approver: ethers.getAddress(MAINNET_CONFIG.roles.signers[1])
    });
    const sourcePlan = buildSourceVerificationPlan(manifest);
    expect(SOURCE_VERIFICATION_FLAG).to.equal("I_UNDERSTAND_BLOCKSCOUT");
    expect(sourcePlan.contracts.map(({ contract }) => contract)).to.deep.equal(
      CONTRACT_SPECS.map(({ fqn }) => fqn)
    );
    expect(sourcePlan.contracts).to.have.length(8);
    const project = sourcePlan.contracts.find(
      ({ key }) => key === "seedXProjectImplementation"
    );
    expect(project.constructorArguments).to.deep.equal([]);
    expect(project.libraries).to.deep.equal({
      [RULES_FQN]: manifest.contracts.seedXProjectRules
    });
    const platform = sourcePlan.contracts.find(({ key }) => key === "seedXPlatform");
    expect(platform.constructorArguments).to.have.length(14);
    expect(platform.constructorArguments[13]).to.equal(manifest.integrity.hookSalt);

    manifest.transactions["configure-scale-tier-submit"].calldata = "0x";
    expect(() => verifyDeploymentPlanCommitments(manifest, plan)).to.throw(
      "configure-scale-tier-submit.calldata"
    );
  });

  it("validates constructor calldata, library links, and internal CREATE/CREATE2 addresses", async function () {
    const { manifest } = await completedManifestFixture();
    const sourcePlan = buildSourceVerificationPlan(manifest);
    const validated = await validateSourceVerificationPlan(hre, manifest, sourcePlan);
    expect(validated).to.have.length(8);
    expect(validated.find(({ key }) => key === "seedXProjectImplementation").libraries)
      .to.deep.equal({ [RULES_FQN]: manifest.contracts.seedXProjectRules });

    const broken = structuredClone(sourcePlan);
    broken.contracts.find(({ key }) => key === "seedXPlatform").constructorArguments[5] = "1";
    await expect(validateSourceVerificationPlan(hre, manifest, broken)).to.be.rejectedWith(
      "Deployment calldata mismatch for seedXPlatform"
    );
  });

  it("submits only through the explicit runner and accepts already-verified contracts", async function () {
    const calls = [];
    const fakeHre = {
      network: { name: "robinhood" },
      ethers: {
        provider: { getNetwork: async () => ({ chainId: 4663n }) }
      },
      run: async (task, request) => {
        calls.push({ task, request });
        if (calls.length === 2) throw new Error("Contract source code already verified");
      }
    };
    const plan = {
      network: { executionMode: "mainnet" },
      manifest: { forkOnly: false },
      contracts: [
        {
          key: "one",
          address: "0x0000000000000000000000000000000000000001",
          contract: CONTRACT_SPECS[0].fqn,
          constructorArguments: [],
          libraries: {}
        },
        {
          key: "two",
          address: "0x0000000000000000000000000000000000000002",
          contract: CONTRACT_SPECS[1].fqn,
          constructorArguments: [],
          libraries: {}
        }
      ]
    };
    const results = await executeSourceVerification(fakeHre, plan);
    expect(calls.map(({ task }) => task)).to.deep.equal(["verify:verify", "verify:verify"]);
    expect(results.map(({ status }) => status)).to.deep.equal([
      "verified",
      "already_verified"
    ]);
    expect(isAlreadyVerifiedError(new Error("Already Verified"))).to.equal(true);
  });

  it("builds a 25%-buffered deployer/signer budget from passed fork evidence", async function () {
    const { manifest, report } = await forkEvidenceFixture();
    const balances = Object.fromEntries([
      MAINNET_CONFIG.deployer,
      ...MAINNET_CONFIG.roles.signers
    ].map((address) => [ethers.getAddress(address), ethers.parseEther("1").toString()]));
    const budget = buildGasBudgetReport({
      ethers,
      forkReport: report,
      forkManifest: manifest,
      feeData: {
        gasPrice: 200_000_000n,
        maxFeePerGas: 300_000_000n,
        maxPriorityFeePerGas: 1_000_000n
      },
      block: {
        number: 456,
        hash: hash(901),
        timestamp: 1_788_000_000,
        gasLimit: 30_000_000n,
        baseFeePerGas: 200_000_000n
      },
      balances,
      ...gasGateMetadata(manifest, report),
      observedAt: "2026-08-31T00:00:00.000Z"
    });
    expect(budget.status).to.equal("passed");
    expect(budget.policy.perTransactionBufferBps).to.equal(BUFFER_BPS);
    expect(budget.policy.finalMainnetPerTransactionEstimateByDeployScriptRequired).to.equal(true);
    expect(budget.nitro.nodeInterface).to.equal(NITRO_NODE_INTERFACE);
    expect(budget.nitro.sourceCounts).to.deep.equal({
      nitroNodeInterface: 0,
      hardhatRpcFallback: REQUIRED_TRANSACTION_STEPS.length
    });
    expect(budget.nitro.records.every((record) =>
      record.gasEstimateForL1 === "0" &&
      record.baseFee === "0" &&
      record.l1BaseFeeEstimate === "0"
    )).to.equal(true);
    expect(budget.balanceChecks.map(({ role, transactionCount }) => ({
      role,
      transactionCount
    }))).to.deep.equal([
      { role: "deployer", transactionCount: 17 },
      { role: "platformSigner1", transactionCount: 4 },
      { role: "platformSigner2", transactionCount: 4 },
      { role: "platformSigner3", transactionCount: 0 }
    ]);
    expect(budget.forkEvidence.lifecycleTransactionCount).to.equal(2);
  });

  it("blocks insufficient required signer balance and rejects non-fork evidence", async function () {
    const { manifest, report } = await forkEvidenceFixture();
    const balances = Object.fromEntries([
      MAINNET_CONFIG.deployer,
      ...MAINNET_CONFIG.roles.signers
    ].map((address) => [ethers.getAddress(address), ethers.parseEther("1").toString()]));
    balances[ethers.getAddress(MAINNET_CONFIG.roles.signers[1])] = "0";
    const input = {
      ethers,
      forkReport: report,
      forkManifest: manifest,
      feeData: { gasPrice: 200_000_000n, maxFeePerGas: null, maxPriorityFeePerGas: null },
      block: {
        number: 456,
        hash: hash(902),
        timestamp: 1_788_000_000,
        gasLimit: 30_000_000n,
        baseFeePerGas: 200_000_000n
      },
      balances,
      ...gasGateMetadata(manifest, report)
    };
    const budget = buildGasBudgetReport(input);
    expect(budget.status).to.equal("failed");
    expect(budget.gate.blockingShortfalls.map(({ role }) => role)).to.deep.equal([
      "platformSigner2"
    ]);

    input.observation.client = "HardhatNetwork/2.28.6";
    expect(() => buildGasBudgetReport(input)).to.throw(
      "explicit live-mainnet observation label"
    );
    input.observation.client = "fixture";
    input.observation.rpcEndpointFingerprint = MAINNET_CONFIG.rpcEndpointFingerprints.backup;
    expect(() => buildGasBudgetReport(input)).to.throw(
      "explicit live-mainnet observation label"
    );
    input.observation.rpcEndpointFingerprint = MAINNET_CONFIG.rpcEndpointFingerprints.primary;

    manifest.network.executionMode = "mainnet";
    manifest.verification.forkOnly = false;
    expect(() => buildGasBudgetReport(input)).to.throw(
      "uses a forbidden gas estimation fallback"
    );
  });
});

module.exports = { completedManifestFixture, forkEvidenceFixture };
