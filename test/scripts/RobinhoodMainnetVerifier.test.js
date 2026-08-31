const { expect } = require("chai");
const hre = require("hardhat");

const { ethers } = hre;
const {
  ALL_HOOK_MASK,
  CURVE_POINT_COUNT,
  EXPECTED_CHAIN_ID,
  EXTERNAL_CODE_HASHES,
  HOOK_FLAGS,
  TIER_NAME,
  canonicalMainnetCurve,
  implementationAddressFromStorage,
  sanitizeVerifierError,
  transactionRecords,
  verifyBuildCommitments,
  verifyRecordedFeeCommitment,
  verifyRecordedGasCommitment,
  verifyRuntimeArtifact
} = require("../../scripts/lib/robinhood-mainnet-verify");
const {
  MAINNET_CONFIG,
  buildManifestTemplate
} = require("../../scripts/lib/robinhood-mainnet-deployment");
const {
  assertRpcEndpointIdentity,
  assertVerifierProviderClient,
  assertVerifierExecutionMode,
  rpcEndpointFingerprint,
  verifyManifestCommitments
} = require("../../scripts/verify-robinhood-mainnet");

describe("Robinhood mainnet verifier", function () {
  it("freezes the production tier, curve commitments, hook flags, and external fingerprints", async function () {
    const curve = canonicalMainnetCurve(ethers);
    expect(EXPECTED_CHAIN_ID).to.equal(4663n);
    expect(TIER_NAME).to.equal("robinhood-uniswap-v4-production");
    expect(ethers.id(TIER_NAME)).to.equal(
      "0x7ec92d929833b8d5b3316b735e70e56c67dd370de46f87bff2c0aa20f6b2c922"
    );
    expect(curve.supplies).to.have.length(CURVE_POINT_COUNT);
    expect(curve.prices).to.have.length(CURVE_POINT_COUNT);
    expect(curve.paramsHash).to.equal(
      "0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a"
    );
    expect(curve.pointsHash).to.equal(
      "0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62"
    );
    expect(HOOK_FLAGS).to.equal(0x2200n);
    expect(HOOK_FLAGS & ALL_HOOK_MASK).to.equal(HOOK_FLAGS);
    expect(Object.keys(EXTERNAL_CODE_HASHES)).to.have.members([
      "usdG",
      "usdGImplementation",
      "poolManager",
      "positionManager",
      "permit2",
      "stateView",
      "quoter",
      "universalRouter",
      "weth"
    ]);
  });

  it("matches local runtime artifacts, the library self address, and Project library links", async function () {
    const Registry = await ethers.getContractFactory("CurveTableRegistry");
    const registry = await Registry.deploy();
    await registry.waitForDeployment();

    const Rules = await ethers.getContractFactory("SeedXProjectRules");
    const rules = await Rules.deploy();
    await rules.waitForDeployment();

    const Project = await ethers.getContractFactory("SeedXProject", {
      libraries: { SeedXProjectRules: rules.target }
    });
    const project = await Project.deploy();
    await project.waitForDeployment();

    const registryEvidence = await verifyRuntimeArtifact({
      hre,
      provider: ethers.provider,
      ethers,
      label: "CurveTableRegistry",
      address: registry.target,
      artifactName: "CurveTableRegistry"
    });
    const rulesEvidence = await verifyRuntimeArtifact({
      hre,
      provider: ethers.provider,
      ethers,
      label: "SeedXProjectRules",
      address: rules.target,
      artifactName: "SeedXProjectRules",
      requireLibrarySelfAddress: true
    });
    const projectEvidence = await verifyRuntimeArtifact({
      hre,
      provider: ethers.provider,
      ethers,
      label: "SeedXProject implementation",
      address: project.target,
      artifactName: "SeedXProject",
      libraries: { SeedXProjectRules: rules.target }
    });

    expect(registryEvidence.immutableSlotsMasked).to.equal(0);
    expect(rulesEvidence.immutableSlotsMasked).to.equal(1);
    expect(projectEvidence.immutableSlotsMasked).to.equal(0);
    expect(projectEvidence.runtimeBytes).to.be.greaterThan(23_000);

    await expect(
      verifyRuntimeArtifact({
        hre,
        provider: ethers.provider,
        ethers,
        label: "SeedXProject implementation",
        address: project.target,
        artifactName: "SeedXProject",
        libraries: { SeedXProjectRules: registry.target }
      })
    ).to.be.rejectedWith("runtime bytecode mismatch");
  });

  it("decodes EIP-1967 implementation storage and rejects zero", function () {
    const implementation = "0x68184C449E1a8f34fA18d289737129FD27B66f8F";
    const storageValue = ethers.zeroPadValue(implementation, 32);
    expect(implementationAddressFromStorage(ethers, storageValue)).to.equal(implementation);
    expect(() => implementationAddressFromStorage(ethers, ethers.ZeroHash)).to.throw(
      "implementation is zero"
    );
  });

  it("collects nested transaction records exactly once by path", function () {
    const first = `0x${"11".repeat(32)}`;
    const second = `0x${"22".repeat(32)}`;
    const records = transactionRecords({
      deployments: [{ txHash: first }],
      configuration: { tier: { txHash: second } },
      ignored: { status: "planned" }
    });
    expect(records.map(({ path }) => path)).to.deep.equal([
      "transactions.deployments[0]",
      "transactions.configuration.tier"
    ]);
  });

  it("validates the manifest compiler, curve, dependency, and Hook commitments", function () {
    const address = (value) => `0x${value.toString(16).padStart(40, "0")}`;
    const contracts = {
      curveTableRegistry: address(1),
      seedXProjectRules: address(2),
      seedXProjectImplementation: address(3),
      platformMultisig: address(4),
      seedXPlatform: address(5),
      uniswapV4GraduationAdapter: address(6),
      seedXUniswapV4Hook: address(7),
      curveTable: address(8)
    };
    const manifest = buildManifestTemplate({
      sourceBundleHash: `0x${"11".repeat(32)}`,
      gitCommit: "fixture",
      startBlock: 1,
      startNonce: 1,
      contracts,
      mode: "dry-run"
    });
    manifest.integrity.hookAddress = contracts.seedXUniswapV4Hook;
    manifest.integrity.hookSalt = `0x${"22".repeat(32)}`;
    manifest.verification = { projectCreationPerformed: false };
    const curve = canonicalMainnetCurve(ethers);

    expect(() => verifyManifestCommitments(manifest, curve)).not.to.throw();
    manifest.curve.parameters.x1 = "1";
    expect(() => verifyManifestCommitments(manifest, curve)).to.throw(
      "Manifest curve.parameters.x1 mismatch"
    );
  });

  it("rejects drift in release tooling and deployment configuration commitments", function () {
    const expected = {
      sourceBundleHash: `0x${"11".repeat(32)}`,
      releaseToolingHash: `0x${"22".repeat(32)}`,
      configCommitment: `0x${"33".repeat(32)}`
    };
    const manifest = {
      build: {
        ...expected,
        gitCommit: "1bb2497f1b05e150a632b80aa40c5ab20a16bc20"
      }
    };
    expect(verifyBuildCommitments(manifest, expected)).to.deep.equal({
      ...expected,
      gitCommit: manifest.build.gitCommit
    });
    manifest.build.releaseToolingHash = `0x${"44".repeat(32)}`;
    expect(() => verifyBuildCommitments(manifest, expected)).to.throw(
      "build.releaseToolingHash hash mismatch"
    );
  });

  it("redacts configured and incidental RPC URLs from machine-readable failures", function () {
    const rpc = "https://example.invalid/private-token";
    const message = sanitizeVerifierError(
      new Error(`request to ${rpc} failed; fallback wss://secret.invalid/socket`),
      [rpc]
    );
    expect(message).to.equal(
      "request to [redacted-rpc] failed; fallback [redacted-url]"
    );
    expect(message).not.to.include("private-token");
    expect(message).not.to.include("secret.invalid");
  });

  it("binds Nitro gas evidence to the mined transaction and forbids mainnet fallback", function () {
    const gasEstimate = 100_000n;
    const record = {
      createdAddress: "0x0000000000000000000000000000000000000010",
      gas: {
        estimationSource: "nitro-node-interface",
        nodeInterfaceAvailable: true,
        fallbackReason: null,
        rpcEstimate: gasEstimate.toString(),
        nitroGasEstimate: (gasEstimate - 1n).toString(),
        gasEstimate: gasEstimate.toString(),
        gasEstimateForL1: "1000",
        baseFee: "200000000",
        l1BaseFeeEstimate: "1000000000",
        nodeInterface: "0x00000000000000000000000000000000000000C8",
        contractCreation: true,
        limitBasis: "max-rpc-nitro",
        limit: "125000"
      }
    };
    const transaction = { to: null, gasLimit: 125_000n };
    const receipt = { gasUsed: 99_000n };
    expect(
      verifyRecordedGasCommitment(
        ethers,
        record,
        transaction,
        receipt,
        "transactions.deploy",
        "mainnet"
      ).gasEstimateForL1
    ).to.equal(1_000n);

    record.gas.estimationSource = "hardhat-rpc-fallback";
    record.gas.nodeInterfaceAvailable = false;
    record.gas.fallbackReason = "no-code-or-empty-return";
    record.gas.nitroGasEstimate = "0";
    record.gas.gasEstimateForL1 = "0";
    record.gas.baseFee = "0";
    record.gas.l1BaseFeeEstimate = "0";
    expect(() => verifyRecordedGasCommitment(
      ethers,
      record,
      transaction,
      receipt,
      "transactions.deploy",
      "mainnet"
    )).to.throw("forbidden estimation fallback");
    expect(() => verifyRecordedGasCommitment(
      ethers,
      record,
      transaction,
      receipt,
      "transactions.deploy",
      "hardhat-fork"
    )).not.to.throw();
  });

  it("binds the manifest fee plan to mined EIP-1559 and receipt fields", function () {
    const record = {
      gas: { feeMode: "eip1559" },
      fee: {
        mode: "eip1559",
        transactionType: 2,
        maxFeePerGas: "300",
        maxPriorityFeePerGas: "2",
        gasPrice: null
      },
      receipt: {
        effectiveGasPrice: "200",
        cumulativeGasUsed: "1234",
        transactionIndex: 3
      }
    };
    const transaction = {
      type: 2,
      maxFeePerGas: 300n,
      maxPriorityFeePerGas: 2n,
      gasPrice: 200n
    };
    const receipt = { gasPrice: 200n, cumulativeGasUsed: 1234n, index: 3 };
    expect(
      verifyRecordedFeeCommitment(record, transaction, receipt, "transactions.deploy")
    ).to.deep.equal({ mode: "eip1559", transactionType: 2, effectiveGasPrice: 200n });

    transaction.maxFeePerGas = 301n;
    expect(() =>
      verifyRecordedFeeCommitment(record, transaction, receipt, "transactions.deploy")
    ).to.throw("EIP-1559 fields do not match");
  });

  it("keeps mainnet and fork verification evidence strictly separated", function () {
    const mainnet = {
      network: { executionMode: "mainnet" },
      verification: { forkOnly: false }
    };
    const fork = {
      network: { executionMode: "hardhat-fork" },
      verification: { forkOnly: true }
    };
    expect(() => assertVerifierExecutionMode(mainnet, "mainnet", "robinhood")).not.to.throw();
    expect(() => assertVerifierExecutionMode(fork, "hardhat-fork", "hardhat")).not.to.throw();
    expect(() => assertVerifierExecutionMode(fork, "mainnet", "robinhood")).to.throw(
      "Mainnet verifier requires a mainnet manifest"
    );
    expect(() => assertVerifierExecutionMode(mainnet, "hardhat-fork", "hardhat")).to.throw(
      "Fork verifier requires a fork-only manifest"
    );
    expect(() => assertVerifierProviderClient("mainnet", "HardhatNetwork/2.28.6")).to.throw(
      "cannot use a Hardhat provider"
    );
    expect(() => assertVerifierProviderClient("hardhat-fork", "nitro/3.0")).to.throw(
      "requires a Hardhat provider"
    );
    expect(rpcEndpointFingerprint("https://example.invalid")).to.equal(
      rpcEndpointFingerprint("https://example.invalid/")
    );
    expect(rpcEndpointFingerprint("https://example.invalid/primary")).not.to.equal(
      rpcEndpointFingerprint("https://example.invalid/backup")
    );
    const primary = MAINNET_CONFIG.rpcEndpointFingerprints.primary;
    const backup = MAINNET_CONFIG.rpcEndpointFingerprints.backup;
    expect(primary).to.equal(
      "0xb0add711eb389545148e327648443dd087c0bec8868ca143213ad9671c532cdd"
    );
    expect(backup).to.equal(
      "0xcb872dec21f831c37ef75477b283c1210e9da6a9a6df68f3ed23d67db3ae6372"
    );
    expect(() => assertRpcEndpointIdentity("primary", primary, "mainnet")).not.to.throw();
    expect(() => assertRpcEndpointIdentity("primary", backup, "mainnet")).to.throw(
      "frozen primary endpoint"
    );
  });

  it("configures Robinhood Blockscout without removing built-in explorers", function () {
    const custom = hre.config.etherscan.customChains.find(
      ({ network }) => network === "robinhood"
    );
    expect(custom).to.deep.equal({
      network: "robinhood",
      chainId: 4663,
      urls: {
        apiURL: "https://robinhoodchain.blockscout.com/api",
        browserURL: "https://robinhoodchain.blockscout.com"
      }
    });
    expect(hre.config.etherscan.apiKey).to.have.keys("bscTestnet", "sepolia", "robinhood");
  });
});
