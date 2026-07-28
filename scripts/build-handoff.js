const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { computeSourceBundleHash } = require("./lib/source-bundle");

const root = path.join(__dirname, "..");
const deployment = JSON.parse(fs.readFileSync(path.join(root, "deployments/bsc-testnet.json"), "utf8"));
const skipVerification = process.argv.includes("--skip-verification");
const date = process.env.HANDOFF_DATE || new Date(deployment.generatedAt).toISOString().slice(0, 10).replaceAll("-", "");
const buildId = deployment.build?.sourceBundleHash?.slice(2, 10);
const defaultName = `SeedX_BSC_Testnet_Handoff_${date}${buildId ? `_${buildId}` : ""}`;
const name = process.env.HANDOFF_NAME || `${defaultName}${skipVerification ? "_UNVERIFIED" : ""}`;
const handoffRoot = path.join(root, "handoff");
const output = path.join(handoffRoot, "builds", name);
const zipPath = path.join(handoffRoot, "packages", `${name}.zip`);

function copy(source, destination) {
  const from = path.join(root, source);
  const to = path.join(output, destination);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

function writeAbi(contractPath, name) {
  const artifact = JSON.parse(fs.readFileSync(path.join(root, `artifacts/contracts/${contractPath}/${name}.json`), "utf8"));
  const contents = `${JSON.stringify(artifact.abi, null, 2)}\n`;
  const target = path.join(output, "abi", `${name}.json`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
  const workspaceTarget = path.join(root, "abi", `${name}.json`);
  fs.mkdirSync(path.dirname(workspaceTarget), { recursive: true });
  fs.writeFileSync(workspaceTarget, contents);
}

function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

function main() {
  if (deployment.network.chainId !== 97 || deployment.compiler.evmVersion !== "paris") {
    throw new Error("Refusing to package an incomplete or non-BSC-testnet deployment record");
  }
  if (!deployment.contracts.seedXProjectRules) {
    throw new Error("Refusing to package the pre-audit deployment; redeploy first");
  }
  const sourceBundleHash = computeSourceBundleHash(root);
  if (deployment.build?.sourceBundleHash !== sourceBundleHash) {
    throw new Error("Refusing to package source that does not match the deployed sourceBundleHash; redeploy first");
  }
  if (!skipVerification) {
    const verification = deployment.deploymentVerification;
    const graduation = deployment.graduationVerification;
    if (!verification?.sourceBundleHashMatch || !verification?.demoCloneTargetMatch) {
      throw new Error("Refusing to package before deployment verification passes");
    }
    if (
      !graduation?.infinityPosition || !graduation?.infinitySwapsAndFees || !graduation?.postFeeNodeLock
        || graduation.infinityPosition.projectAdapterAllowance !== "0"
        || graduation.infinityPosition.adapterPermit2Allowance !== "0"
        || graduation.infinityPosition.permit2PositionAllowance !== "0"
    ) {
      throw new Error("Refusing to package before the verified Infinity closure and zero-allowance checks pass");
    }
  }
  if (fs.existsSync(output) || fs.existsSync(zipPath)) {
    throw new Error(`Handoff output already exists: ${name}`);
  }
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });

  execFileSync(path.join(root, "node_modules", ".bin", "hardhat"), ["compile"], {
    cwd: root,
    stdio: "inherit"
  });

  for (const directory of ["contracts", "test", "scripts"]) copy(directory, directory);
  for (const file of [".npmrc", ".nvmrc", "package.json", "package-lock.json", "hardhat.config.js"]) copy(file, file);
  copy("deployments/bsc-testnet.json", "deployments/bsc-testnet.json");
  const projectKey = deployment.contracts.demoProjectSDXT.toLowerCase();
  for (const prefix of ["node-sale-fill", "pledge-test"]) {
    const evidence = `deployments/${prefix}-${projectKey}.json`;
    if (fs.existsSync(path.join(root, evidence))) copy(evidence, evidence);
  }
  copy("docs", "docs");
  for (const file of [
    "SeedX_BSC合约需求分析.md",
    "SeedX_BSC测试网合约对接说明.md",
    "SeedX_前端合约交互修改说明_20260712.md",
    "seedx-contract-params-analysis.md",
    "requirements1.md",
    "requirements2.md",
    "BSC测试网部署.md",
    "给项目方提供的信息/SeedX测试网信息.md"
  ]) copy(file, file);

  for (const [contractPath, name] of [
    ["project/SeedXProject.sol", "SeedXProject"],
    ["libraries/SeedXProjectRules.sol", "SeedXProjectRules"],
    ["platform/SeedXPlatform.sol", "SeedXPlatform"],
    ["platform/PlatformMultisig.sol", "PlatformMultisig"],
    ["curve/CurveTable.sol", "CurveTable"],
    ["curve/ChunkedCurveTable.sol", "ChunkedCurveTable"],
    ["curve/CurveTableRegistry.sol", "CurveTableRegistry"],
    ["adapters/PancakeInfinityCLGraduationAdapter.sol", "PancakeInfinityCLGraduationAdapter"],
    ["adapters/SeedXInfinityHook.sol", "SeedXInfinityHook"],
    ["mocks/MockUSDT.sol", "MockUSDT"]
  ]) writeAbi(contractPath, name);

  const c = deployment.contracts;
  const verificationStatus = skipVerification
    ? "Verification was explicitly skipped for this fast handoff. Run the reproduction commands below before treating it as validated."
    : "This handoff was generated from the verified workspace state.";
  const readme = `# SeedX BSC Testnet Handoff\n\n${verificationStatus}\n\nSource bundle: \`${deployment.build.sourceBundleHash}\`\n\n## Core addresses\n\n- SeedXPlatform: \`${c.seedXPlatform}\`\n- Demo Project: \`${c.demoProjectSDXT}\`\n- USDTTest: \`${c.usdtTest}\`\n- CurveTableRegistry: \`${c.curveTableRegistry}\`\n- Standard debug Curve: \`${c.standardDebugCurveTable}\`\n- Standard prod-sim Curve: \`${c.standardProdSimCurveTable}\`\n- SeedXProject implementation: \`${c.seedXProjectImplementation}\`\n- SeedXProjectRules: \`${c.seedXProjectRules}\`\n- PlatformMultisig: \`${c.platformMultisig}\`\n- Pancake Infinity adapter: \`${c.pancakeInfinityCLGraduationAdapter}\`\n- SeedX Infinity hook: \`${c.seedXInfinityHook}\`\n\n## SX-007 integration impact\n\n- Ordinary user function selectors and CreateProjectParams are unchanged.\n- Use the ABI files in \`abi/\`; Platform, Registry and Adapter have new read-only dependency-integrity getters.\n- Curve addresses must come from the fixed Registry. The Adapter is permanently fixed by Platform and is not an editable admin choice.\n- Project and Adapter graduation allowances must be zero after a successful migration.\n\n## Reproduction\n\n- \`nvm use\` (Node version is pinned in \`.nvmrc\`)\n- \`npm ci\`\n- \`npm test\`\n- \`npm run check:release\`\n- \`npm run verify:deployment\`\n- \`npm run test:infinity-swaps\`\n- \`npm run test:post-fee-node-lock\`\n- \`npm run verify:bsc-testnet\` with an explorer API key\n\nThe package includes source, tests, deployment and verification scripts, ABI-only files, deployment metadata, and SHA256 checksums. Testnet private keys are included by explicit request and must never be reused for mainnet.\n`;
  fs.writeFileSync(path.join(output, "README.md"), readme);

  const checksumFiles = filesUnder(output)
    .filter((file) => path.basename(file) !== "SHA256SUMS.txt")
    .sort();
  const checksums = checksumFiles.map((file) => {
    const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    return `${hash}  ./${path.relative(output, file)}`;
  });
  fs.writeFileSync(path.join(output, "SHA256SUMS.txt"), `${checksums.join("\n")}\n`);
  execFileSync("python3", [path.join(root, "scripts", "create-handoff-zip.py"), output, zipPath], {
    cwd: root,
    stdio: "inherit"
  });
  if (!skipVerification) {
    execFileSync(process.execPath, [path.join(root, "scripts", "verify-handoff.js"), zipPath], {
      cwd: root,
      stdio: "inherit"
    });
  } else {
    console.log("Handoff verification skipped by explicit request");
  }
  console.log(`Handoff directory: ${output}`);
  console.log(`Handoff ZIP: ${zipPath}`);
}

main();
