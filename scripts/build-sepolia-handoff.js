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
  validateTestAccounts,
  withoutSecrets
} = require("./lib/sepolia-handoff");
const {
  verifyHandoffDirectory
} = require("./verify-sepolia-handoff");

const ROOT = path.join(__dirname, "..");
const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "sepolia.json");
const ACCOUNT_PATH = path.join(
  ROOT,
  "deployments",
  "sepolia-test-accounts.json"
);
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
  "scripts/check-release.js",
  "scripts/create-handoff-zip.py",
  "scripts/deploy-sepolia.js",
  "scripts/export-sepolia-abis.js",
  "scripts/generate-sepolia-integration-config.js",
  "scripts/test-sepolia-fork-e2e.js",
  "scripts/test-sepolia-graduation.js",
  "scripts/verify-sepolia-handoff.js",
  "scripts/verify-sepolia.js",
  "scripts/lib/curve.js",
  "scripts/lib/sepolia-handoff.js",
  "scripts/lib/source-bundle.js",
  "scripts/lib/uniswap-v4-hook.js"
]);
const DOC_FILES = Object.freeze([
  "docs/SeedX_Sepolia_Testnet_Integration.md"
]);

function run(command, args, cwd = ROOT) {
  execFileSync(command, args, {
    cwd,
    env: process.env,
    stdio: "inherit"
  });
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
  return `# SeedX Ethereum Sepolia Testnet Handoff

This is an internal test-only, runnable Hardhat package for the SeedX contracts deployed on Ethereum Sepolia, including graduation migration to official Uniswap v4.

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
- Uniswap v4 graduation adapter: \`${contracts.uniswapV4GraduationAdapter}\`
- SeedX Uniswap v4 Hook: \`${contracts.seedXUniswapV4Hook}\`
- CurveTableRegistry: \`${contracts.curveTableRegistry}\`
- CurveTable: \`${contracts.curveTable}\`
- SeedXProject implementation: \`${contracts.seedXProjectImplementation}\`
- SeedXProjectRules: \`${contracts.seedXProjectRules}\`
- PlatformMultisig: \`${contracts.platformMultisig}\`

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

The requested internal Sepolia test keys exist only in \`deployments/sepolia-test-accounts.json\`. They are intentionally absent from \`deployments/sepolia.json\`, this README, configuration samples, ABI files and logs. Never commit or publish this handoff ZIP, and never send mainnet assets to these accounts.

## Scope

This package validates the on-chain SeedX lifecycle, graduation and post-graduation Uniswap v4 behavior. The Relay testnet bridge is an application-layer feature, not a SeedX bridge contract; the Sepolia application profile may enable the Sepolia native ETH <-> Base Sepolia native ETH test route. See \`docs/SeedX_Sepolia_Testnet_Integration.md\`.
`;
}

function main() {
  if (process.versions.node.split(".")[0] !== "20") {
    throw new Error(`SeedX handoff build requires Node.js 20.x; current runtime is ${process.version}`);
  }
  if (!fs.existsSync(DEPLOYMENT_PATH)) {
    throw new Error(
      "Missing deployments/sepolia.json; complete the live Sepolia deployment and graduation verification first"
    );
  }
  if (!fs.existsSync(ACCOUNT_PATH)) {
    throw new Error("Missing deployments/sepolia-test-accounts.json");
  }

  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const testAccounts = JSON.parse(fs.readFileSync(ACCOUNT_PATH, "utf8"));
  validateTestAccounts(testAccounts);
  const sourceBundleHash = computeSourceBundleHash(ROOT);
  validateDeploymentRecord(deployment, { sourceBundleHash, testAccounts });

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
  run(process.execPath, [
    hardhat,
    "run",
    "scripts/verify-sepolia.js",
    "--network",
    "sepolia"
  ]);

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
    copy(
      output,
      "deployments/sepolia-test-accounts.json",
      "deployments/sepolia-test-accounts.json"
    );
    fs.chmodSync(
      path.join(output, "deployments", "sepolia-test-accounts.json"),
      0o600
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
      "--full"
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
