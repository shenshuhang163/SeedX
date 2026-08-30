const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { exportSepoliaAbis } = require("./export-sepolia-abis");
const {
  writeIntegrationConfig
} = require("./generate-sepolia-integration-config");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const {
  validateDeploymentRecord,
  withoutSecrets
} = require("./lib/sepolia-handoff");
const {
  verifyHandoffDirectory
} = require("./verify-sepolia-handoff");

const ROOT = path.join(__dirname, "..");
const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "sepolia.json");
const HANDOFF_ROOT = path.join(ROOT, "handoff");

const ROOT_FILES = Object.freeze([
  ".env.sepolia.example",
  ".npmrc",
  ".nvmrc",
  "hardhat.config.js",
  "package.json",
  "package-lock.json"
]);
const SCRIPT_FILES = Object.freeze([
  "scripts/build-sepolia-handoff.js",
  "scripts/build-contract-handoff.js",
  "scripts/check-release.js",
  "scripts/create-handoff-zip.py",
  "scripts/deploy-sepolia.js",
  "scripts/export-sepolia-abis.js",
  "scripts/generate-sepolia-integration-config.js",
  "scripts/test-sepolia-caller-compatibility.js",
  "scripts/test-sepolia-fork-e2e.js",
  "scripts/test-sepolia-graduation.js",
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
  "docs/SeedX_Sepolia_Contract_Changes_20260812.md",
  "requirement/requirements1.md",
  "requirement/requirements2.md"
]);

function run(command, args, cwd = ROOT) {
  execFileSync(command, args, {
    cwd,
    env: process.env,
    stdio: "inherit"
  });
}

function assertCleanGit() {
  const status = execFileSync("git", ["status", "--porcelain"], {
    cwd: ROOT,
    encoding: "utf8"
  }).trim();
  if (status) {
    throw new Error("Sepolia handoff requires a clean Git worktree");
  }
}

function runWithRetries(command, args, attempts, cwd = ROOT) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      run(command, args, cwd);
      return;
    } catch (error) {
      if (attempt === attempts) throw error;
      console.warn(`Read-only chain verification failed (attempt ${attempt}/${attempts}); retrying`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, attempt * 1_000);
    }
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

function writeChecksums(output) {
  const files = filesUnder(output)
    .filter((file) => path.basename(file) !== "SHA256SUMS.txt")
    .sort((left, right) =>
      path.relative(output, left).localeCompare(path.relative(output, right), "en")
    );
  const lines = files.map((file) => {
    const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    return `${hash}  ./${path.relative(output, file).replaceAll(path.sep, "/")}`;
  });
  fs.writeFileSync(path.join(output, "SHA256SUMS.txt"), `${lines.join("\n")}\n`);
}

function handoffName(deployment) {
  const timestamp = deployment.generatedAt || deployment.deployedAt;
  if (!timestamp || Number.isNaN(Date.parse(timestamp))) {
    throw new Error("Sepolia deployment record is missing a valid timestamp");
  }
  const date = new Date(timestamp)
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", "");
  const buildId = deployment.build.sourceBundleHash.slice(2, 10);
  const name =
    process.env.HANDOFF_NAME ||
    `SeedX_Sepolia_Testnet_Handoff_${date}_${buildId}`;
  if (!/^SeedX_Sepolia_Testnet_Handoff_[A-Za-z0-9_-]+$/.test(name)) {
    throw new Error(`Unsafe Sepolia handoff name: ${name}`);
  }
  return name;
}

function renderReadme(deployment) {
  const contracts = deployment.contracts;
  const uniswap = deployment.officialUniswapV4;
  const curve = deployment.params;
  return `# SeedX Ethereum Sepolia Testnet Handoff

This is a keyless, test-only Hardhat verification package for the SeedX contracts deployed on Ethereum Sepolia, including graduation migration to official Uniswap v4.

The dated documents in \`docs/\` are historical release evidence. This README, the packaged \`requirement/\` files, ABI files, deployment manifest and generated integration config define the current release.

## Verified deployment

- Chain ID: \`${deployment.network.chainId}\`
- Explorer: \`${deployment.network.explorer}\`
- Source bundle hash: \`${deployment.build.sourceBundleHash}\`
- Protocol version: \`${deployment.protocolVersion || "recorded in deployments/sepolia.json"}\`
- Graduation verified: \`${deployment.status.graduationVerified}\`
- Pool ID: \`${deployment.graduationVerification.poolId}\`
- Uniswap v4 LP NFT token ID: \`${deployment.graduationVerification.tokenId}\`

## SeedX addresses

- SeedXPlatform: \`${contracts.seedXPlatform}\`
- USDGTest (6 decimals): \`${contracts.usdGTest}\`
- Node-sale project SXSN: \`${contracts.demoNodeSaleProjectSXSN}\`
- Graduation project SXSG: \`${contracts.demoGraduationProjectSXSG}\`
- Trading/revenue acceptance project SXSR: \`${contracts.demoTradingRevenueProjectSXSR}\`
- Uniswap v4 graduation adapter: \`${contracts.uniswapV4GraduationAdapter}\`
- SeedX Uniswap v4 Hook: \`${contracts.seedXUniswapV4Hook}\`
- CurveTableRegistry: \`${contracts.curveTableRegistry}\`
- ChunkedCurveTable: \`${contracts.curveTable}\`
- SeedXProject implementation: \`${contracts.seedXProjectImplementation}\`
- SeedXProjectRules: \`${contracts.seedXProjectRules}\`
- PlatformMultisig: \`${contracts.platformMultisig}\`

## Canonical production curve

- Scale Tier: \`${curve.scaleTierName}\`
- Model: \`${curve.curveModel}\`
- Production table: \`${curve.curveProductionTable}\`
- Immutable points: \`${curve.curvePointCount}\`
- Params hash: \`${curve.curveParamsHash}\`
- Points hash: \`${curve.curvePointsHash}\`
- Stable precision: \`${curve.stableDecimals}\` decimals

This deployment has one canonical \`production-v2\` curve table with exactly 513 immutable points. Its params hash, points hash, derived anchors and exact \`floorAllocationBps=3482\` are independently verified. The protocol has no per-transaction cash cap or supply-percentage cap. Normal balance, allowance, state, slippage, reserve and pledge safety checks still apply.

Every Project must raise exactly 30,000 stable-token units in its node sale: \`nodeCount * nodePrice = 30,000\`. The per-wallet node cap is frozen as \`maxNodesPerAddress\` at creation.

Platform fee and tax revenue can be claimed across up to 32 Projects in one existing-multisig proposal by self-calling \`PlatformMultisig.batchClaimPlatformRevenue(...)\`. Each successful claim forwards only the newly received stable-token amount to the current \`revenueRecipient\`; an approved self-call can update that recipient without sweeping any pre-existing Multisig token balance.

The Platform admin owns both policies snapshotted by each new Project: buy fee \`3%\`, sell fee \`5%\`, profit tax \`20%\`, and the default fee/tax distribution \`floor 60% / node 20% / issuer 10% / platform 10%\`. The four Tier distribution values are admin-configurable for future Projects, with \`floor + platform = 70%\` and \`node + issuer = 30%\`. For each fee/tax pair, an issuer may submit \`0/0\` to use the Tier node/issuer defaults or an explicit node/issuer split totaling 30%; floor/platform always come from the Tier policy. An explicit fee pair must additionally keep normalized graduation-LP creator+platform at least 10%; tax only requires the 30% sum. If Tier platform is 0, for example, fee requires node at most 2700 bps and issuer at least 300 bps.

Project governance may later adjust fee floor/issuer/platform through param IDs \`4/5/6\` and tax floor/issuer/platform through \`7/8/9\`; node is always derived as the residual to 100%. Both the targeted value and derived node value must satisfy the existing 20% per-proposal adjustment bound, including execution-time revalidation after the timelock. Param IDs \`10/11/12\` retain their previous LP-fee and ratchet meanings.

## Integration impact

Relative to the immediately preceding Sepolia release, the packaged \`SeedXPlatform\` and \`SeedXProject\` ABI schemas are unchanged: \`createProject\` remains \`0xb64640a7\`, the distribution setter/getter/event schemas are identical, and ordinary Project selectors are unchanged. \`PlatformMultisig\` changes by adding its initial recipient constructor argument, \`revenueRecipient()\`, \`updateRevenueRecipient(address)\`, and forwarding events. The legacy \`ContractCaller()\` error remains in the Platform ABI for compatibility but no caller-type path throws it. Consumers must use the packaged Multisig ABI and fresh deployment addresses/config.

On chain, \`createProject\`, \`subscribeNode\`, \`buy\`, \`sell\`, \`pledgeBuy\` and \`lockNode\` do not filter callers by \`tx.origin\`, code length or account type. EOA, EIP-7702 delegated accounts and contract accounts use the same entry points, with identity and accounting keyed by the exact \`msg.sender\`. The contract release does not modify the SeedX frontend or backend; those layers must remove any independent caller-type preflight before the browser path can inherit this compatibility.

## Live acceptance evidence

- \`verification.callerCompatibility\` and \`transactions.callerCompatibility\` in \`deployments/sepolia.json\` record confirmed Sepolia receipts and receipt-block bytecode evidence for ordinary EOA, EIP-7702 delegated and deployed-contract callers.
- SXSN is an explicit \`100 x 300\` Project and remains in NodeSale.
- SXSG is an explicit \`150 x 200\` Project; UserA completed its node sale as \`100 + 50\`.
- SXSR is an explicit \`200 x 150\` Project; UserD completed its node sale as \`100 + 100\`.
- SXSG and SXSR each have a confirmed ordinary \`1,000 USDGTest\` buy sent with an estimate-derived gas limit. The receipt gas usage and token/fee deltas are recorded in \`deployments/sepolia.json\`.
- The greater-than-100% uncapped SXSG pledge-buy first passes \`staticCall\` with an explicit \`12,000,000\` gas limit. Its provider raw estimate, explicit limit, successful receipt usage, EIP-7825 cap and fallback reason are all recorded; the successful receipt below the cap is authoritative when Hardhat EDR reports a conservative over-cap estimate.
- Owner submitted one PlatformMultisig self-call and UserA supplied the threshold approval. The same execution claimed both Projects' platform fees, cleared both fee claimables at that block, forwarded the exact claimed sum to \`${deployment.roles.revenueRecipientAtAcceptance}\`, and left the Multisig USDGTest balance unchanged.
- A non-\`30,000\` node raise is recorded as a reproducible historical \`eth_call\` rejection; no reverting transaction was broadcast.
- A non-admin Tier economic-policy update is recorded as a reproducible historical \`eth_call\` rejection; no reverting transaction was broadcast.
- A non-admin Tier distribution-policy update and an issuer node/issuer pair whose sum is not 30% are each recorded as reproducible historical \`eth_call\` rejections; no reverting transaction was broadcast.
- SXSN was successfully created with issuer-selected fee \`15% / 15%\` and tax \`25% / 5%\` node/issuer splits, and its frozen four-way Project snapshot is recorded. SXSG proves the \`0/0\` Tier-default path; SXSR proves the explicit-default path.
- Distribution governance param IDs, residual-node derivation, 20% target/node bounds and execution-time revalidation are pinned to the packaged local contract test evidence.
- The real Projects expose the frozen 2% ratchet configuration and preserve I2/I3/I4 through live trades. Deterministic \`FloorRatchet\` success/skip boundary coverage is provided by the packaged local contract tests, not by live-chain receipts.
- SXSR records a buy where the derived theta allocation is strictly greater than the new-token floor commitment, proving the \`3482 bps\` curve allocation path is active.
- SXSR records pledge collateral/debt neutrality and a full unpledge that zeroes the user position, pledged supply and pledge debt without changing \`floorPool + totalPledgeDebt\`.
- Each Project acceptance trade records post-state I2/I3/I4. If sell rounding requires a non-zero floor-pool reclassification, the exact \`FloorPoolReconciled(excess)\` event is recorded without assuming a fixed excess cap.

## Graduation authority

Only the Project issuer returned by \`issuer()\` may call \`triggerGraduation()\`. For all three packaged demo projects the issuer is \`${deployment.accounts.owner.address}\`. Once the notice period has elapsed, \`executeGraduation()\` remains permissionless when its on-chain conditions are satisfied.

## Official Uniswap v4 Sepolia dependencies

- PoolManager: \`${uniswap.poolManager}\`
- PositionManager: \`${uniswap.positionManager}\`
- Permit2: \`${uniswap.permit2}\`
- Universal Router: \`${uniswap.universalRouter}\`
- StateView: \`${uniswap.stateView}\`
- Quoter: \`${uniswap.quoter}\`

## Clean verification

\`\`\`bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
node scripts/check-release.js
SEPOLIA_RPC=https://your-sepolia-rpc.example npm run verify:sepolia
\`\`\`

Run \`shasum -a 256 -c SHA256SUMS.txt\` before installing dependencies.

## Credentials

No private key, mnemonic, keystore or test-account credential file is included. Read-only chain verification needs only \`SEPOLIA_RPC\`. Deployment and transaction scripts require separately supplied internal test credentials; recipients must obtain them through an approved secret-management channel and must never reuse testnet accounts on mainnet.

## Scope

This package validates the on-chain SeedX lifecycle, graduation and post-graduation Uniswap v4 behavior. The Relay testnet bridge is an application-layer feature, not a SeedX bridge contract.
`;
}

function main() {
  if (process.versions.node.split(".")[0] !== "20") {
    throw new Error(`SeedX handoff build requires Node.js 20.x; current runtime is ${process.version}`);
  }
  assertCleanGit();
  if (!fs.existsSync(DEPLOYMENT_PATH)) {
    throw new Error(
      "Missing deployments/sepolia.json; complete the live Sepolia deployment and graduation verification first"
    );
  }
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const sourceBundleHash = computeSourceBundleHash(ROOT);
  validateDeploymentRecord(deployment, { sourceBundleHash });

  const name = handoffName(deployment);
  const output = path.join(HANDOFF_ROOT, "builds", name);
  const zipPath = path.join(HANDOFF_ROOT, "packages", `${name}.zip`);
  if (fs.existsSync(output) || fs.existsSync(zipPath)) {
    throw new Error(`Refusing to overwrite existing Sepolia handoff: ${name}`);
  }

  const hardhat = path.join(ROOT, "node_modules", ".bin", "hardhat");
  run(process.execPath, [hardhat, "compile"]);
  run(process.execPath, [hardhat, "test"]);
  run(process.execPath, [path.join(ROOT, "scripts", "check-release.js")]);
  runWithRetries(process.execPath, [
    hardhat,
    "run",
    "scripts/verify-sepolia.js",
    "--network",
    "sepolia"
  ], 3);

  fs.mkdirSync(output, { recursive: true });
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  try {
    copy(output, "contracts");
    copy(output, "test");
    for (const file of ROOT_FILES) copy(output, file);
    for (const file of SCRIPT_FILES) copy(output, file);
    for (const file of DOC_FILES) copy(output, file);

    const packagedDeployment = withoutSecrets(deployment);
    fs.mkdirSync(path.join(output, "deployments"), { recursive: true });
    fs.writeFileSync(
      path.join(output, "deployments", "sepolia.json"),
      `${JSON.stringify(packagedDeployment, null, 2)}\n`
    );
    exportSepoliaAbis(path.join(output, "abi"));
    writeIntegrationConfig(
      packagedDeployment,
      path.join(output, "config", "sepolia-integration.json")
    );
    fs.writeFileSync(path.join(output, "README.md"), renderReadme(packagedDeployment));
    writeChecksums(output);
    verifyHandoffDirectory(output);

    run("python3", [
      path.join(ROOT, "scripts", "create-handoff-zip.py"),
      output,
      zipPath
    ]);
    run(process.execPath, [
      path.join(ROOT, "scripts", "verify-sepolia-handoff.js"),
      zipPath,
      "--full",
      "--chain"
    ]);
  } catch (error) {
    fs.rmSync(output, { recursive: true, force: true });
    fs.rmSync(zipPath, { force: true });
    throw error;
  }

  const zipHash = crypto
    .createHash("sha256")
    .update(fs.readFileSync(zipPath))
    .digest("hex");
  console.log(`Handoff directory: ${output}`);
  console.log(`Handoff ZIP: ${zipPath}`);
  console.log(`Handoff ZIP SHA256: ${zipHash}`);
}

module.exports = { main, renderReadme };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
