const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const EXPECTED_HARDHAT_VERSION = "2.28.6";
const EXPECTED_EDR_VERSION = "0.12.0-next.23";
const OLD_FIELD = "hardforks: Array.from(";
const NEW_FIELD = "hardforkActivationOverrides: Array.from(";

function sanitizeChildOutput(value, secrets = []) {
  let output = String(value || "");
  for (const secret of secrets.filter(Boolean)) {
    output = output.split(secret).join("[redacted]");
  }
  return output
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted-url]")
    .replace(/wss?:\/\/[^\s"'<>]+/gi, "[redacted-url]")
    .replace(/\b0x[0-9a-fA-F]{512,}\b/g, "[redacted-transaction-data]");
}

function findPackageRoot(resolvedFile, expectedName) {
  let directory = path.dirname(resolvedFile);
  while (true) {
    const candidate = path.join(directory, "package.json");
    if (fs.existsSync(candidate)) {
      const parsed = JSON.parse(fs.readFileSync(candidate, "utf8"));
      if (parsed.name === expectedName) return { directory, packageJson: parsed };
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  throw new Error(`Unable to locate ${expectedName} package root`);
}

function replaceExactlyOnce(source, oldValue, newValue, label) {
  const first = source.indexOf(oldValue);
  const last = source.lastIndexOf(oldValue);
  if (first === -1 || first !== last) {
    throw new Error(`${label} expected exactly one compatibility target`);
  }
  if (source.includes(newValue)) {
    throw new Error(`${label} is already patched or has an unknown layout`);
  }
  return `${source.slice(0, first)}${newValue}${source.slice(first + oldValue.length)}`;
}

function prepareOverlay() {
  const hardhatPackage = findPackageRoot(require.resolve("hardhat"), "hardhat");
  const edrPackage = findPackageRoot(
    require.resolve("@nomicfoundation/edr"),
    "@nomicfoundation/edr"
  );
  if (hardhatPackage.packageJson.version !== EXPECTED_HARDHAT_VERSION) {
    throw new Error(
      `Unsupported Hardhat version ${hardhatPackage.packageJson.version}; expected ${EXPECTED_HARDHAT_VERSION}`
    );
  }
  if (edrPackage.packageJson.version !== EXPECTED_EDR_VERSION) {
    throw new Error(
      `Unsupported EDR version ${edrPackage.packageJson.version}; expected ${EXPECTED_EDR_VERSION}`
    );
  }

  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "seedx-hardhat-edr-compat-"));
  const overlayNodeModules = path.join(temporaryRoot, "node_modules");
  const overlayHardhat = path.join(overlayNodeModules, "hardhat");
  fs.mkdirSync(overlayNodeModules, { recursive: true });
  fs.cpSync(hardhatPackage.directory, overlayHardhat, { recursive: true });

  const providerPath = path.join(
    overlayHardhat,
    "internal",
    "hardhat-network",
    "provider",
    "provider.js"
  );
  const providerSource = fs.readFileSync(providerPath, "utf8");
  const patchedSource = replaceExactlyOnce(
    providerSource,
    OLD_FIELD,
    NEW_FIELD,
    "Hardhat EDR ChainOverride field"
  );
  fs.writeFileSync(providerPath, patchedSource);
  const reloaded = fs.readFileSync(providerPath, "utf8");
  if (!reloaded.includes(NEW_FIELD) || reloaded.includes(OLD_FIELD)) {
    throw new Error("Hardhat overlay compatibility patch verification failed");
  }

  const preloaderPath = path.join(temporaryRoot, "force-hardhat-overlay.js");
  fs.writeFileSync(
    preloaderPath,
    [
      'const path = require("path");',
      'const Module = require("module");',
      `const overlayRoot = ${JSON.stringify(overlayHardhat)};`,
      "const originalResolveFilename = Module._resolveFilename;",
      "Module._resolveFilename = function(request, parent, isMain, options) {",
      '  if (request === "hardhat") {',
      '    return path.join(overlayRoot, "internal", "lib", "hardhat-lib.js");',
      "  }",
      '  if (request.startsWith("hardhat/")) {',
      '    const absoluteRequest = path.join(overlayRoot, request.slice("hardhat/".length));',
      "    return originalResolveFilename.call(this, absoluteRequest, parent, isMain, options);",
      "  }",
      "  return originalResolveFilename.call(this, request, parent, isMain, options);",
      "};",
      ""
    ].join("\n")
  );

  return {
    temporaryRoot,
    overlayNodeModules,
    overlayHardhat,
    preloaderPath,
    hardhatVersion: hardhatPackage.packageJson.version,
    edrVersion: edrPackage.packageJson.version,
    originalNodeModules: path.dirname(hardhatPackage.directory)
  };
}

function main() {
  if (Number(process.versions.node.split(".")[0]) !== 20) {
    throw new Error(`Use Node.js 20.x; current runtime is ${process.version}`);
  }
  const selfTest = process.argv.includes("--self-test");
  if (!selfTest && !process.env.ROBINHOOD_MAINNET_FORK_RPC) {
    throw new Error("ROBINHOOD_MAINNET_FORK_RPC is required");
  }

  let overlay;
  try {
    overlay = prepareOverlay();
    if (selfTest) {
      console.log(
        JSON.stringify({
          compatible: true,
          hardhatVersion: overlay.hardhatVersion,
          edrVersion: overlay.edrVersion,
          patchTargetCount: 1,
          repositoryNodeModulesModified: false
        })
      );
      return;
    }

    const bootstrap = path.join(
      overlay.overlayHardhat,
      "internal",
      "cli",
      "bootstrap.js"
    );
    const options = [
      process.env.NODE_OPTIONS,
      `--require=${overlay.preloaderPath}`
    ].filter(Boolean).join(" ");
    const nodePath = [
      overlay.overlayNodeModules,
      overlay.originalNodeModules,
      process.env.NODE_PATH
    ].filter(Boolean).join(path.delimiter);
    const child = spawnSync(
      process.execPath,
      [
        bootstrap,
        "run",
        "scripts/test-robinhood-mainnet-fork-e2e.js",
        "--network",
        "hardhat"
      ],
      {
        cwd: path.join(__dirname, ".."),
        env: {
          ...process.env,
          NODE_OPTIONS: options,
          NODE_PATH: nodePath,
          SEEDX_ROBINHOOD_FORK: "1"
        },
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"]
      }
    );
    const secrets = [
      process.env.ROBINHOOD_MAINNET_FORK_RPC,
      process.env.ROBINHOOD_RPC,
      process.env.ROBINHOOD_BACKUP_RPC,
      process.env.DEPLOYER_PRIVATE_KEY,
      process.env.PLATFORM_SIGNER_PRIVATE_KEY
    ];
    const stdout = sanitizeChildOutput(child.stdout, secrets);
    const stderr = sanitizeChildOutput(child.stderr, secrets);
    if (stdout) process.stdout.write(stdout);
    if (stderr) process.stderr.write(stderr);
    if (child.error) throw child.error;
    if (child.signal) throw new Error(`Fork E2E terminated by ${child.signal}`);
    if (child.status !== 0) process.exitCode = child.status ?? 1;
  } finally {
    if (overlay?.temporaryRoot) {
      fs.rmSync(overlay.temporaryRoot, { recursive: true, force: true });
    }
  }
}

module.exports = {
  EXPECTED_EDR_VERSION,
  EXPECTED_HARDHAT_VERSION,
  findPackageRoot,
  prepareOverlay,
  replaceExactlyOnce,
  sanitizeChildOutput
};

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(sanitizeChildOutput(error.message, [
      process.env.ROBINHOOD_MAINNET_FORK_RPC,
      process.env.ROBINHOOD_RPC,
      process.env.ROBINHOOD_BACKUP_RPC,
      process.env.DEPLOYER_PRIVATE_KEY,
      process.env.PLATFORM_SIGNER_PRIVATE_KEY
    ]));
    process.exitCode = 1;
  }
}
