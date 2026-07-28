const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { computeSourceBundleHash } = require("./lib/source-bundle");

function verifyChecksums(root) {
  const checksumPath = path.join(root, "SHA256SUMS.txt");
  const lines = fs.readFileSync(checksumPath, "utf8").trim().split("\n");
  for (const line of lines) {
    const match = line.match(/^([a-f0-9]{64})  \.\/(.+)$/);
    if (!match) throw new Error(`Invalid checksum line: ${line}`);
    const file = path.join(root, match[2]);
    const actual = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    if (actual !== match[1]) throw new Error(`Checksum mismatch: ${match[2]}`);
  }
}

function run(command, args, cwd) {
  execFileSync(command, args, { cwd, stdio: "inherit", env: process.env });
}

function main() {
  const zipArg = process.argv.find((arg, index) => index > 1 && !arg.startsWith("--"));
  if (!zipArg) throw new Error("usage: node scripts/verify-handoff.js <handoff.zip> [--skip-chain]");
  const zipPath = path.resolve(zipArg);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "seedx-handoff-"));
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";

  try {
    run("python3", ["-m", "zipfile", "-e", zipPath, temporary], process.cwd());
    const roots = fs.readdirSync(temporary, { withFileTypes: true }).filter((entry) => entry.isDirectory());
    if (roots.length !== 1) throw new Error("Handoff ZIP must contain exactly one root directory");
    const extracted = path.join(temporary, roots[0].name);

    verifyChecksums(extracted);
    const deployment = JSON.parse(fs.readFileSync(path.join(extracted, "deployments", "bsc-testnet.json"), "utf8"));
    const sourceBundleHash = computeSourceBundleHash(extracted);
    if (deployment.build?.sourceBundleHash !== sourceBundleHash) {
      throw new Error("Extracted source does not match the deployment sourceBundleHash");
    }

    run(npm, ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], extracted);
    run(npm, ["test"], extracted);
    run(npm, ["run", "check:release"], extracted);
    if (!process.argv.includes("--skip-chain")) run(npm, ["run", "verify:deployment"], extracted);
    console.log(`Verified clean handoff extraction: ${zipPath}`);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

main();
