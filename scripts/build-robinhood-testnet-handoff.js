const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { computeSourceBundleHash } = require("./lib/source-bundle");

const ROOT = path.join(__dirname, "..");
const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "robinhood-testnet.json");
const NAME = process.env.HANDOFF_NAME || "SeedX_Robinhood_Testnet_Handoff_20260725";
const OUTPUT = path.join(ROOT, "handoff", "builds", NAME);
const ZIP_PATH = path.join(ROOT, "handoff", "packages", `${NAME}.zip`);

function copy(source, destination = source) {
  const from = path.join(ROOT, source);
  const to = path.join(OUTPUT, destination);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

function writeAbi(contractPath, name) {
  const artifactPath = path.join(ROOT, "artifacts", "contracts", contractPath, `${name}.json`);
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  const target = path.join(OUTPUT, "abi", `${name}.json`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(artifact.abi, null, 2)}\n`);
}

function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

function main() {
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  if (deployment.network.chainId !== 46630) throw new Error("Not a Robinhood testnet deployment");
  if (!deployment.status.platformProjectTestnetReady) throw new Error("Deployment is not integration-ready");
  if (deployment.status.graduationTestedOnRobinhoodTestnet !== false) {
    throw new Error("Graduation test status must remain false on Robinhood testnet");
  }
  if (deployment.build.sourceBundleHash !== computeSourceBundleHash(ROOT)) {
    throw new Error("Current source does not match the deployed source bundle");
  }
  if (fs.existsSync(OUTPUT) || fs.existsSync(ZIP_PATH)) {
    throw new Error(`Handoff output already exists: ${NAME}`);
  }

  const node = process.execPath;
  const hardhat = path.join(ROOT, "node_modules", ".bin", "hardhat");
  execFileSync(hardhat, ["compile"], { cwd: ROOT, stdio: "inherit" });
  execFileSync(hardhat, [
    "run",
    "scripts/verify-robinhood-testnet.js",
    "--network",
    "robinhoodTestnet"
  ], { cwd: ROOT, stdio: "inherit" });

  copy("contracts");
  copy("deployments/robinhood-testnet.json");
  for (const file of [".npmrc", ".nvmrc", "hardhat.config.js", "package.json", "package-lock.json"]) {
    copy(file, path.join("tooling", file));
  }
  for (const file of [
    "scripts/deploy-robinhood-testnet.js",
    "scripts/verify-robinhood-testnet.js",
    "scripts/check-robinhood-mainnet.js",
    "scripts/lib/source-bundle.js",
    "scripts/lib/uniswap-v4-hook.js"
  ]) {
    copy(file, path.join("tooling", file));
  }
  for (const file of [
    "docs/SeedX_Robinhood_Chain_Contract_Handoff_20260725.md",
    "docs/SeedX_Robinhood_Chain_Bridge_Integration_Plan_20260725.md",
    "docs/delivery/SeedX_Robinhood测试网部署与前后端交接_20260725.md"
  ]) {
    copy(file, path.join("docs", path.basename(file)));
  }

  for (const [contractPath, name] of [
    ["platform/SeedXPlatform.sol", "SeedXPlatform"],
    ["project/SeedXProject.sol", "SeedXProject"],
    ["libraries/SeedXProjectRules.sol", "SeedXProjectRules"],
    ["platform/PlatformMultisig.sol", "PlatformMultisig"],
    ["curve/CurveTable.sol", "CurveTable"],
    ["curve/CurveTableRegistry.sol", "CurveTableRegistry"],
    ["adapters/UniswapV4GraduationAdapter.sol", "UniswapV4GraduationAdapter"],
    ["adapters/SeedXUniswapV4Hook.sol", "SeedXUniswapV4Hook"],
    ["mocks/MockSixDecimalToken.sol", "MockSixDecimalToken"],
    ["mocks/MockPermit2.sol", "MockPermit2"],
    ["mocks/MockUniswapV4PoolManager.sol", "MockUniswapV4PoolManager"],
    ["mocks/MockUniswapV4PositionManager.sol", "MockUniswapV4PositionManager"]
  ]) {
    writeAbi(contractPath, name);
  }

  const c = deployment.contracts;
  const readme = `# SeedX Robinhood Testnet Handoff

Deployment time: ${deployment.generatedAt}

This package contains the Solidity source and ABI generated from the exact source bundle deployed on Robinhood Chain testnet.

## Network

- Chain ID: \`${deployment.network.chainId}\`
- RPC: \`${deployment.network.rpc}\`
- Explorer: \`${deployment.network.explorer}\`
- Source bundle hash: \`${deployment.build.sourceBundleHash}\`

## Integration addresses

- SeedXPlatform: \`${c.seedXPlatform}\`
- USDGTest (6 decimals): \`${c.usdGTest}\`
- Demo NodeSale Project SXRN: \`${c.demoNodeSaleProjectSXRN}\`
- Demo Trading Project SXRT: \`${c.demoTradingProjectSXRT}\`
- CurveTableRegistry: \`${c.curveTableRegistry}\`
- CurveTable: \`${c.curveTable}\`
- SeedXProject implementation: \`${c.seedXProjectImplementation}\`
- SeedXProjectRules: \`${c.seedXProjectRules}\`
- PlatformMultisig: \`${c.platformMultisig}\`

## Graduation exclusion

Robinhood testnet has no official Uniswap v4 deployment. The Mock Uniswap contracts in this package exist only because Platform construction requires fixed dependency addresses. Do not test or expose graduation on chain ID 46630. Graduation remains covered by local contract tests and must be validated against official dependencies on mainnet/canary before production.

## Test keys

The requested test account addresses and private keys are in:

- \`deployments/robinhood-testnet.json\`
- \`docs/SeedX_Robinhood测试网部署与前后端交接_20260725.md\`

These keys are testnet-only and must never receive or control mainnet assets.

## Bridge

The bridge-and-swap plan is \`docs/SeedX_Robinhood_Chain_Bridge_Integration_Plan_20260725.md\`. It requires frontend/backend Relay integration and no additional SeedX bridge contract.

## Integrity

Run \`shasum -a 256 -c SHA256SUMS.txt\` from this directory.

Validation: 207 Solidity tests passed, release bytecode checks passed, and the Robinhood testnet deployment was independently re-read from RPC. The current npm audit reports upstream Hardhat development-tool dependencies; see the deployment handoff document for the exact risk boundary.
`;
  fs.writeFileSync(path.join(OUTPUT, "README.md"), readme);

  const checksumFiles = filesUnder(OUTPUT)
    .filter((file) => path.basename(file) !== "SHA256SUMS.txt")
    .sort();
  const checksums = checksumFiles.map((file) => {
    const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    return `${hash}  ./${path.relative(OUTPUT, file)}`;
  });
  fs.writeFileSync(path.join(OUTPUT, "SHA256SUMS.txt"), `${checksums.join("\n")}\n`);
  fs.mkdirSync(path.dirname(ZIP_PATH), { recursive: true });
  execFileSync("python3", [
    path.join(ROOT, "scripts", "create-handoff-zip.py"),
    OUTPUT,
    ZIP_PATH
  ], { cwd: ROOT, stdio: "inherit" });

  const temporary = fs.mkdtempSync(path.join("/tmp", "seedx-robinhood-handoff-"));
  try {
    execFileSync("python3", ["-m", "zipfile", "-e", ZIP_PATH, temporary], {
      cwd: ROOT,
      stdio: "inherit"
    });
    const extracted = path.join(temporary, NAME);
    execFileSync(node, ["-e", `
      const crypto = require("crypto");
      const fs = require("fs");
      const path = require("path");
      const root = process.argv[1];
      for (const line of fs.readFileSync(path.join(root, "SHA256SUMS.txt"), "utf8").trim().split("\\n")) {
        const match = line.match(/^([a-f0-9]{64})  \\.\\/(.+)$/);
        if (!match) throw new Error("Invalid checksum line");
        const actual = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, match[2]))).digest("hex");
        if (actual !== match[1]) throw new Error("Checksum mismatch: " + match[2]);
      }
    `, extracted], { cwd: ROOT, stdio: "inherit" });
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }

  const zipHash = crypto.createHash("sha256").update(fs.readFileSync(ZIP_PATH)).digest("hex");
  console.log(`Handoff directory: ${OUTPUT}`);
  console.log(`Handoff ZIP: ${ZIP_PATH}`);
  console.log(`Handoff ZIP SHA256: ${zipHash}`);
}

main();
