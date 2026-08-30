const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { exportSepoliaAbis } = require("./export-sepolia-abis");
const { computeSourceBundleHash } = require("./lib/source-bundle");

const ROOT = path.join(__dirname, "..");
const HANDOFF_ROOT = path.join(ROOT, "handoff");
const DATE = "20260831";

const ROOT_FILES = Object.freeze([
  ".npmrc",
  ".nvmrc",
  "hardhat.config.js",
  "package.json",
  "package-lock.json",
  "README.md"
]);
const SCRIPT_FILES = Object.freeze([
  "scripts/build-contract-handoff.js",
  "scripts/build-sepolia-handoff.js",
  "scripts/check-release.js",
  "scripts/create-handoff-zip.py",
  "scripts/deploy-bsc-testnet.js",
  "scripts/deploy-sepolia.js",
  "scripts/export-sepolia-abis.js",
  "scripts/generate-sepolia-integration-config.js",
  "scripts/test-sepolia-caller-compatibility.js",
  "scripts/test-sepolia-fork-e2e.js",
  "scripts/test-sepolia-graduation.js",
  "scripts/verify-deployment-bsc-testnet.js",
  "scripts/verify-sepolia-handoff.js",
  "scripts/verify-sepolia.js",
  "scripts/lib/curve.js",
  "scripts/lib/sepolia-handoff.js",
  "scripts/lib/sepolia-v2.js",
  "scripts/lib/source-bundle.js",
  "scripts/lib/uniswap-v4-hook.js"
]);
const DOC_FILES = Object.freeze([
  "docs/SeedX_Curve_V2_Contract_Handoff_20260821.md",
  "docs/SeedX_Sepolia_Contract_Changes_20260812.md"
]);

function run(command, args, cwd = ROOT) {
  execFileSync(command, args, { cwd, env: process.env, stdio: "inherit" });
}

function assertCleanGit() {
  const status = execFileSync("git", ["status", "--porcelain"], {
    cwd: ROOT,
    encoding: "utf8"
  }).trim();
  if (status) {
    throw new Error("Contract handoff requires a clean Git worktree");
  }
}

function copy(output, source, destination = source) {
  const from = path.join(ROOT, source);
  if (!fs.existsSync(from)) throw new Error(`Missing handoff source: ${source}`);
  const to = path.join(output, destination);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function writeChecksums(output) {
  const files = filesUnder(output)
    .filter((file) => path.basename(file) !== "SHA256SUMS.txt")
    .sort((left, right) => path.relative(output, left).localeCompare(path.relative(output, right), "en"));
  fs.writeFileSync(
    path.join(output, "SHA256SUMS.txt"),
    `${files
      .map((file) => `${sha256(file)}  ./${path.relative(output, file).replaceAll(path.sep, "/")}`)
      .join("\n")}\n`
  );
}

function assertNoSecrets(output) {
  const forbiddenPath = /(^|\/)(deployments|node_modules|artifacts|cache)(\/|$)|\.env($|\.)|test-accounts|progress\.json/i;
  const secretAssignment = /\b(privateKey|mnemonic|seedPhrase)\s*[:=]\s*["'](?:0x)?[0-9a-f]{64}["']/i;
  const privateKeyPem = /-----BEGIN (?:EC |RSA )?PRIVATE KEY-----/;
  for (const file of filesUnder(output)) {
    const relative = path.relative(output, file).replaceAll(path.sep, "/");
    if (forbiddenPath.test(relative)) throw new Error(`Forbidden handoff path: ${relative}`);
    const content = fs.readFileSync(file);
    if (content.includes(0)) continue;
    const text = content.toString("utf8");
    if (secretAssignment.test(text) || privateKeyPem.test(text)) {
      throw new Error(`Potential credential in handoff file: ${relative}`);
    }
  }
}

function renderReadme(manifest) {
  return `# SeedX Production Contract Handoff ${DATE}

This is a source and ABI handoff for the next SeedX deployment. It is **not** a live-chain deployment package and contains no contract addresses, transaction hashes, private keys or deployment credentials.

The dated documents in \`docs/\` are historical release evidence. This README, the packaged \`requirement/\` files, ABI files and manifest define the current release.

## Release identity

- Status: \`${manifest.status}\`
- Source bundle hash: \`${manifest.sourceBundleHash}\`
- Source commit: \`${manifest.sourceCommit}\`
- Required Node.js: \`20.20.2\`

## Protocol changes

1. The protocol has no \`maxSingleTradeBps\` or \`maxSingleBuy\`; buy, sell and pledge-buy no longer apply an artificial transaction-size cap.
2. \`tokensForCash\` traverses the 513-point table once and only binary-searches the final segment, keeping full-range transactions below the EIP-7825 per-transaction gas ceiling in the included tests.
3. Every Project node sale must satisfy \`nodeCount * nodePrice = 30,000\` stable-token units.
4. \`maxNodesPerAddress\` is supplied at Project creation, must be in \`[1, nodeCount]\`, and is frozen in the Project.
5. Platform revenue can be collected from up to 32 Projects in one existing-multisig proposal by self-calling \`batchClaimPlatformRevenue(...)\`. Each successful claim forwards only the newly received stable-token amount to the current \`revenueRecipient\`; a quorum-approved self-call can change that recipient without sweeping pre-existing Multisig balances.
6. The canonical V2 curve is the exact 513-point derived-endpoint model; Projects derive \`floorAllocationBps=3482\` and default \`ratchetThresholdBps=200\` from the frozen release rules.
7. The Platform admin owns each Tier's \`3% / 5% / 20%\` buy-fee, sell-fee and profit-tax policy and its four-way fee/tax distribution. The default distribution is floor \`60%\`, node \`20%\`, issuer \`10%\`, platform \`10%\`; admin updates must keep \`floor + platform = 70%\` and \`node + issuer = 30%\`. For each fee/tax pair, creator node/issuer tuple fields may be \`0/0\` to use Tier defaults or an explicit pair totaling 30%; floor/platform always come from the Tier policy. An explicit fee pair must also keep normalized graduation-LP creator+platform at least 10%; tax has no LP-derived constraint. For example, when Tier platform is 0, fee requires node at most 2700 bps and issuer at least 300 bps.
8. The floor ratchet skips an unaffordable candidate without reverting the trade. Pledge debt is included in the accounted floor pool and full unpledge converts debt back to cash neutrally.
9. Every acceptance trade proves post-state I2/I3/I4. A non-zero sell-side floor-pool reclassification is observable through \`FloorPoolReconciled(excess)\`; no fixed numerical excess cap is assumed.
10. Project governance adjusts fee floor/issuer/platform with param IDs \`4/5/6\` and tax floor/issuer/platform with \`7/8/9\`; node is derived as the residual. The existing 20% adjustment rule applies to both the target and derived node at proposal creation and execution. Param IDs \`10/11/12\` are unchanged.
11. Contract entry points no longer reject callers by \`tx.origin\`, code length or account type. EOA, EIP-7702 delegated accounts and contract accounts use the same on-chain path, and protocol identity remains the exact \`msg.sender\`.
12. \`subscribeNode\` has a function-local reentrancy mutex so an Alt Token callback cannot create a nested subscription before the first one completes. The mutex is caller-neutral, rolls back on failure and permits completed sequential calls.

Relative to the immediately preceding Sepolia release, \`SeedXPlatform\` and \`SeedXProject\` ABI schemas are unchanged: \`createProject\` remains \`0xb64640a7\`, the distribution setter/getter/event schemas are identical, and Project selectors are unchanged. \`PlatformMultisig\` changes by adding its initial recipient constructor argument, \`revenueRecipient()\`, \`updateRevenueRecipient(address)\`, and forwarding events. The legacy \`ContractCaller()\` error remains in the Platform ABI for compatibility but is no longer used as a caller-type rejection. Consumers must use the packaged Multisig ABI and fresh deployment addresses/config.

The contracts do not promise application-level support for every smart-wallet signing flow. Frontend and backend integrations must not recreate the removed code-length or \`tx.origin\` restriction, and contract-account message signatures require their own ERC-1271-aware application integration where applicable.

## Deployment boundary

This behavior/source release requires a fresh PlatformMultisig and SeedXPlatform deployment. The Platform constructor also creates the matching Adapter/Hook. Existing Projects remain bound to their old implementation, curve and payout multisig; the Project implementation and rules are unchanged by this revenue-routing change.

Do not reuse the historical \`deployments/sepolia.json\` as evidence for this source bundle. After deployment, regenerate the deployment manifest, integration config and live-chain handoff, then run the chain verifier.

## Verification

\`SHA256SUMS.txt\` covers every packaged file. From a clean extraction:

\`\`\`bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
node scripts/check-release.js
\`\`\`
`;
}

function main() {
  if (process.versions.node !== "20.20.2") {
    throw new Error(`Contract handoff requires Node.js 20.20.2; current runtime is ${process.version}`);
  }
  assertCleanGit();

  const hardhat = path.join(ROOT, "node_modules", ".bin", "hardhat");
  run(process.execPath, [hardhat, "compile"]);
  run(process.execPath, [hardhat, "test"]);
  run(process.execPath, [path.join(ROOT, "scripts", "check-release.js")]);
  exportSepoliaAbis(path.join(ROOT, "abi"));

  const sourceBundleHash = computeSourceBundleHash(ROOT);
  const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: ROOT,
    encoding: "utf8"
  }).trim();
  const name = `SeedX_Production_Contract_Handoff_${DATE}_${sourceBundleHash.slice(2, 10)}`;
  const output = path.join(HANDOFF_ROOT, "builds", name);
  const zipPath = path.join(HANDOFF_ROOT, "packages", `${name}.zip`);
  if (fs.existsSync(output) || fs.existsSync(zipPath)) {
    throw new Error(`Refusing to overwrite existing handoff: ${name}`);
  }

  const manifest = {
    status: "PREDEPLOYMENT_SOURCE_ONLY",
    generatedAt: new Date().toISOString(),
    sourceBundleHash,
    sourceCommit,
    liveDeploymentIncluded: false,
    stableDecimals: "deployment-specific in [6,18]; regenerate curve pointsHash for the production stable token",
    nodeRaiseTargetStableUnits: 30_000,
    maxProjectsPerRevenueBatch: 32,
    platformRevenueRouting: {
      initialRecipientConstructorArgument: "initialRevenueRecipient",
      recipientGetter: "revenueRecipient()",
      recipientUpdate: "updateRevenueRecipient(address) through an approved self-call",
      automaticSources: ["SeedXPlatform creation fee", "SeedXProject claimFees", "SeedXProject claimTaxes"],
      claimedTokenDiscovery: "SeedXProject.stableToken()",
      preExistingMultisigBalancesSwept: false
    },
    curveModel: "seedx-derived-endpoint-normalized-tanh-v2",
    curvePointCount: 513,
    floorAllocationBps: 3_482,
    ratchetThresholdBps: 200,
    callerPolicy: {
      chainCallerTypeRestriction: false,
      acceptedCallers: ["EOA", "EIP-7702 delegated account", "contract account"],
      protocolIdentity: "msg.sender",
      subscribeNodeReentrancyScope: "function-local",
      legacyContractCallerErrorRetainedInAbi: true,
      frontendBackendChangesIncluded: false
    },
    tierEconomicPolicy: {
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000
    },
    tierDistributionPolicy: {
      floorBps: 6_000,
      nodeBps: 2_000,
      issuerBps: 1_000,
      platformBps: 1_000,
      floorPlusPlatformBps: 7_000,
      nodePlusIssuerBps: 3_000,
      creatorSplitRules: {
        fee: {
          zeroPairUsesTierDefaults: true,
          explicitNodeIssuerTotalBps: 3_000,
          graduationLpSafetyRequired: true,
          normalizedCreatorPlusPlatformMinBps: 1_000,
          exactSafetyCheck:
            "10000 - floor(nodeBps * 10000 / (nodeBps + issuerBps + tierPlatformBps)) >= 1000",
          zeroPlatformMaxNodeBps: 2_700,
          zeroPlatformMinIssuerBps: 300
        },
        tax: {
          zeroPairUsesTierDefaults: true,
          explicitNodeIssuerTotalBps: 3_000,
          graduationLpSafetyRequired: false
        }
      },
      setter: "setTierDistributionPolicy(bytes32,uint16,uint16,uint16,uint16)",
      getter: "tierDistributionPolicy(bytes32)",
      setterSelector: "0x3d5ad431",
      getterSelector: "0x27239b13"
    },
    createProjectSelector: "0xb64640a7",
    governanceDistributionParamIds: {
      feeFloorBps: 4,
      feeIssuerBps: 5,
      feePlatformBps: 6,
      taxFloorBps: 7,
      taxIssuerBps: 8,
      taxPlatformBps: 9,
      nodeBps: "derived residual"
    },
    removedLimits: ["maxSingleTradeBps", "maxSingleBuy"],
    requiredFreshDeployments: [
      "PlatformMultisig",
      "SeedXPlatform",
      "graduation Adapter/Hook created by SeedXPlatform"
    ]
  };

  fs.mkdirSync(output, { recursive: true });
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  try {
    copy(output, "contracts");
    copy(output, "test");
    copy(output, "requirement");
    for (const file of DOC_FILES) copy(output, file);
    for (const file of ROOT_FILES) copy(output, file);
    for (const file of SCRIPT_FILES) copy(output, file);
    exportSepoliaAbis(path.join(output, "abi"));
    fs.mkdirSync(path.join(output, "manifest"), { recursive: true });
    fs.writeFileSync(
      path.join(output, "manifest", "predeployment.json"),
      `${JSON.stringify(manifest, null, 2)}\n`
    );
    fs.writeFileSync(path.join(output, "HANDOFF_README.md"), renderReadme(manifest));
    assertNoSecrets(output);
    writeChecksums(output);
    run("python3", [path.join(ROOT, "scripts", "create-handoff-zip.py"), output, zipPath]);
    run("python3", ["-m", "zipfile", "-t", zipPath]);
  } catch (error) {
    fs.rmSync(output, { recursive: true, force: true });
    fs.rmSync(zipPath, { force: true });
    throw error;
  }

  console.log(`Handoff directory: ${output}`);
  console.log(`Handoff ZIP: ${zipPath}`);
  console.log(`Handoff ZIP SHA256: ${sha256(zipPath)}`);
}

module.exports = { main };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
