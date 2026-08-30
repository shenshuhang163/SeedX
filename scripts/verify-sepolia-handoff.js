const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const {
  buildIntegrationConfig
} = require("./generate-sepolia-integration-config");
const { computeSourceBundleHash } = require("./lib/source-bundle");
const {
  containsSecretField,
  validateDeploymentRecord
} = require("./lib/sepolia-handoff");

const REQUIRED_FILES = Object.freeze([
  ".env.sepolia.example",
  ".npmrc",
  ".nvmrc",
  "README.md",
  "SHA256SUMS.txt",
  "hardhat.config.js",
  "package-lock.json",
  "package.json",
  "config/sepolia-integration.json",
  "deployments/sepolia.json",
  "docs/SeedX_Curve_V2_Contract_Handoff_20260821.md",
  "docs/SeedX_Sepolia_Contract_Changes_20260812.md",
  "requirement/requirements1.md",
  "requirement/requirements2.md",
  "scripts/build-sepolia-handoff.js",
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
  "scripts/lib/uniswap-v4-hook.js",
  "abi/ChunkedCurveTable.json",
  "abi/CurveTableRegistry.json",
  "abi/MockSixDecimalToken.json",
  "abi/PlatformMultisig.json",
  "abi/SeedXPlatform.json",
  "abi/SeedXProject.json",
  "abi/SeedXProjectRules.json",
  "abi/SeedXUniswapV4Hook.json",
  "abi/UniswapV4GraduationAdapter.json"
]);
const FORBIDDEN_PATHS = Object.freeze([
  ".git",
  "artifacts",
  "cache",
  "coverage",
  "node_modules",
  "deployments/sepolia-fork.json",
  "deployments/sepolia-fork-progress.json",
  "deployments/sepolia-progress.json",
  "deployments/sepolia-v2-fork-progress.json",
  "deployments/sepolia-v2-progress.json",
  "deployments/sepolia-test-accounts.json",
  "docs/SeedX_Contract_Handoff_20260818.md",
  "docs/SeedX_Caller_Neutral_Contract_Release_20260830.md",
  "docs/SeedX_Sepolia_Testnet_Integration.md",
  "handoff/builds",
  "handoff/packages"
]);

function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Handoff must not contain symlinks: ${full}`);
    }
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

function hashFile(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function verifyChecksums(root) {
  const checksumPath = path.join(root, "SHA256SUMS.txt");
  const lines = fs.readFileSync(checksumPath, "utf8").trim().split("\n");
  const listed = new Set();
  for (const line of lines) {
    const match = line.match(/^([a-f0-9]{64})  \.\/(.+)$/);
    if (!match) throw new Error(`Invalid checksum line: ${line}`);
    const relative = match[2];
    if (
      relative === "SHA256SUMS.txt" ||
      path.isAbsolute(relative) ||
      relative.split(/[\\/]/).includes("..") ||
      listed.has(relative)
    ) {
      throw new Error(`Unsafe or duplicate checksum path: ${relative}`);
    }
    const file = path.join(root, relative);
    if (!fs.statSync(file).isFile()) throw new Error(`Missing checksum file: ${relative}`);
    if (hashFile(file) !== match[1]) {
      throw new Error(`Checksum mismatch: ${relative}`);
    }
    listed.add(relative);
  }
  const actual = filesUnder(root)
    .map((file) => path.relative(root, file).replaceAll(path.sep, "/"))
    .filter((relative) => relative !== "SHA256SUMS.txt");
  for (const relative of actual) {
    if (!listed.has(relative)) throw new Error(`File is missing from checksums: ${relative}`);
  }
  if (listed.size !== actual.length) {
    throw new Error("SHA256SUMS.txt contains unexpected entries");
  }
}

function validateStructure(root) {
  for (const relative of REQUIRED_FILES) {
    if (!fs.existsSync(path.join(root, relative))) {
      throw new Error(`Required handoff file is missing: ${relative}`);
    }
  }
  for (const relative of FORBIDDEN_PATHS) {
    if (fs.existsSync(path.join(root, relative))) {
      throw new Error(`Forbidden handoff path is present: ${relative}`);
    }
  }
  const forbiddenNames = filesUnder(root)
    .map((file) => path.basename(file))
    .filter(
      (name) =>
        name === ".DS_Store" ||
        name.endsWith(".log") ||
        (/^\.env/.test(name) && name !== ".env.sepolia.example") ||
        /(?:keystore|mnemonic)/i.test(name)
    );
  if (forbiddenNames.length > 0) {
    throw new Error(`Forbidden handoff files: ${forbiddenNames.join(", ")}`);
  }
}

function validateCredentialIsolation(root, deployment) {
  validateDeploymentRecord(deployment, {
    sourceBundleHash: computeSourceBundleHash(root)
  });
  for (const file of filesUnder(root)) {
    const buffer = fs.readFileSync(file);
    if (buffer.includes(0)) continue;
    const content = buffer.toString("utf8");
    if (
      /(?:privateKey|mnemonic|seedPhrase|secret)\s*[:=]\s*["'](?:0x)?[0-9a-fA-F]{64}["']/i.test(
        content
      )
    ) {
      throw new Error(
        `Embedded credential detected in handoff: ${path.relative(root, file)}`
      );
    }
    if (path.extname(file) === ".json") {
      const parsed = JSON.parse(buffer.toString("utf8"));
      if (containsSecretField(parsed)) {
        throw new Error(
          `Unexpected secret field outside the credential file: ${path.relative(root, file)}`
        );
      }
    }
  }
}

function verifyHandoffDirectory(root) {
  validateStructure(root);
  verifyChecksums(root);
  const deployment = JSON.parse(
    fs.readFileSync(path.join(root, "deployments", "sepolia.json"), "utf8")
  );
  validateCredentialIsolation(root, deployment);
  const integrationConfig = JSON.parse(
    fs.readFileSync(path.join(root, "config", "sepolia-integration.json"), "utf8")
  );
  if (
    JSON.stringify(integrationConfig) !==
    JSON.stringify(buildIntegrationConfig(deployment))
  ) {
    throw new Error(
      "config/sepolia-integration.json was not generated from deployments/sepolia.json"
    );
  }
  return deployment;
}

function verifyPackagedAbis(root) {
  const contracts = [
    [
      "SeedXPlatform",
      "artifacts/contracts/platform/SeedXPlatform.sol/SeedXPlatform.json"
    ],
    [
      "SeedXProject",
      "artifacts/contracts/project/SeedXProject.sol/SeedXProject.json"
    ],
    [
      "PlatformMultisig",
      "artifacts/contracts/platform/PlatformMultisig.sol/PlatformMultisig.json"
    ]
  ];
  for (const [contractName, artifactRelative] of contracts) {
    const packaged = JSON.parse(
      fs.readFileSync(path.join(root, "abi", `${contractName}.json`), "utf8")
    );
    const artifact = JSON.parse(
      fs.readFileSync(path.join(root, artifactRelative), "utf8")
    );
    if (JSON.stringify(packaged) !== JSON.stringify(artifact.abi)) {
      throw new Error(
        `Packaged ${contractName} ABI does not match the freshly compiled artifact`
      );
    }
  }
}

function run(command, args, cwd, envOverrides = {}) {
  execFileSync(command, args, {
    cwd,
    env: { ...process.env, ...envOverrides },
    stdio: "inherit"
  });
}

function npmCliPath() {
  if (process.env.npm_execpath && fs.existsSync(process.env.npm_execpath)) {
    return process.env.npm_execpath;
  }
  const candidate = path.resolve(
    path.dirname(process.execPath),
    "..",
    "lib",
    "node_modules",
    "npm",
    "bin",
    "npm-cli.js"
  );
  if (!fs.existsSync(candidate)) {
    throw new Error(`Unable to locate npm for ${process.execPath}`);
  }
  return candidate;
}

function runFullValidation(root, includeChain) {
  run(
    process.execPath,
    [npmCliPath(), "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
    root
  );
  run(process.execPath, [npmCliPath(), "test"], root);
  run(process.execPath, [npmCliPath(), "run", "build"], root);
  run(process.execPath, ["scripts/check-release.js"], root);
  verifyPackagedAbis(root);
  if (includeChain) {
    run(process.execPath, [npmCliPath(), "run", "verify:sepolia"], root);
    run(
      process.execPath,
      ["scripts/test-sepolia-caller-compatibility.js", "--verify-only"],
      root,
      {
        HARDHAT_NETWORK: "sepolia",
        CALLER_COMPATIBILITY_VERIFY_ONLY: "1"
      }
    );
  }
}

function resolveInput(input) {
  const resolved = path.resolve(input);
  if (!fs.existsSync(resolved)) throw new Error(`Handoff path does not exist: ${resolved}`);
  if (fs.statSync(resolved).isDirectory()) {
    return { root: resolved, cleanup: null };
  }
  if (path.extname(resolved).toLowerCase() !== ".zip") {
    throw new Error("Handoff input must be a directory or ZIP");
  }
  run("python3", ["-m", "zipfile", "-t", resolved], process.cwd());
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "seedx-sepolia-handoff-"));
  run("python3", ["-m", "zipfile", "-e", resolved, temporary], process.cwd());
  const roots = fs
    .readdirSync(temporary, { withFileTypes: true })
    .filter((entry) => entry.isDirectory());
  if (roots.length !== 1) {
    fs.rmSync(temporary, { recursive: true, force: true });
    throw new Error("Handoff ZIP must contain exactly one root directory");
  }
  return {
    root: path.join(temporary, roots[0].name),
    cleanup: () => fs.rmSync(temporary, { recursive: true, force: true })
  };
}

function main() {
  const input = process.argv.find(
    (argument, index) => index > 1 && !argument.startsWith("--")
  );
  if (!input) {
    throw new Error(
      "usage: node scripts/verify-sepolia-handoff.js <directory-or-zip> [--full] [--chain]"
    );
  }
  if (process.argv.includes("--chain") && !process.argv.includes("--full")) {
    throw new Error("--chain requires --full");
  }
  const target = resolveInput(input);
  try {
    const deployment = verifyHandoffDirectory(target.root);
    if (process.argv.includes("--full")) {
      runFullValidation(target.root, process.argv.includes("--chain"));
    }
    console.log(
      JSON.stringify(
        {
          verified: true,
          root: target.root,
          chainId: deployment.network.chainId,
          sourceBundleHash: deployment.build.sourceBundleHash,
          fullValidation: process.argv.includes("--full"),
          chainValidation: process.argv.includes("--chain")
        },
        null,
        2
      )
    );
  } finally {
    target.cleanup?.();
  }
}

module.exports = {
  validateCredentialIsolation,
  validateStructure,
  verifyChecksums,
  verifyHandoffDirectory
};

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
