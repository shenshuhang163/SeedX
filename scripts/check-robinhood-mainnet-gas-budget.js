const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { computeSourceBundleHash } = require("./lib/source-bundle");
const { buildDeploymentPlan } = require("./deploy-robinhood-mainnet");

const {
  MAINNET_CONFIG,
  computeReleaseToolingHash,
  writePublicJson
} = require("./lib/robinhood-mainnet-deployment");
const { computeForkHarnessHash } = require("./lib/robinhood-mainnet-fork-e2e");
const { rpcEndpointFingerprint } = require("./verify-robinhood-mainnet");
const {
  actorDefinitions,
  buildGasBudgetReport,
  sanitizeGasBudgetError
} = require("./lib/robinhood-mainnet-gas-budget");

const { ethers } = hre;
const ROOT = path.join(__dirname, "..");
const DEFAULT_FORK_REPORT_PATH = path.join(
  ROOT,
  "deployments",
  "robinhood-mainnet-fork-e2e-report.json.log"
);
const DEFAULT_FORK_MANIFEST_PATH = path.join(
  ROOT,
  "deployments",
  "robinhood-mainnet-fork-e2e-deployment.json.log"
);
const DEFAULT_OUTPUT_PATH = path.join(
  ROOT,
  "deployments",
  "robinhood-mainnet-gas-budget.json.log"
);

function configuredSecrets() {
  return [
    process.env.ROBINHOOD_RPC,
    process.env.ROBINHOOD_BACKUP_RPC,
    process.env.ROBINHOOD_MAINNET_FORK_RPC
  ].filter(Boolean);
}

function readJson(filePath, label) {
  if (!fs.existsSync(filePath)) throw new Error(`${label} is missing`);
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

function endpointLabel() {
  const label = String(process.env.ROBINHOOD_RPC_LABEL || "primary").toLowerCase();
  return ["primary", "backup", "official", "configured"].includes(label)
    ? label
    : "configured";
}

async function main() {
  const forkReportPath = path.resolve(
    process.env.ROBINHOOD_FORK_REPORT_PATH || DEFAULT_FORK_REPORT_PATH
  );
  const forkManifestPath = path.resolve(
    process.env.ROBINHOOD_FORK_MANIFEST_PATH || DEFAULT_FORK_MANIFEST_PATH
  );
  const outputPath = path.resolve(
    process.env.ROBINHOOD_GAS_BUDGET_PATH || DEFAULT_OUTPUT_PATH
  );
  try {
    const network = await ethers.provider.getNetwork();
    if (network.chainId !== BigInt(MAINNET_CONFIG.chainId)) {
      throw new Error(`Unexpected chainId ${network.chainId}; expected ${MAINNET_CONFIG.chainId}`);
    }
    const clientVersion = await hre.network.provider.send("web3_clientVersion");
    if (hre.network.name !== "robinhood" || /hardhat/i.test(clientVersion)) {
      throw new Error("Gas budget must run live with --network robinhood, never Hardhat");
    }
    const forkReport = readJson(forkReportPath, "Fork E2E report");
    const forkManifest = readJson(forkManifestPath, "Fork deployment manifest");
    const [latestNonce, pendingNonce] = await Promise.all([
      ethers.provider.getTransactionCount(MAINNET_CONFIG.deployer, "latest"),
      ethers.provider.getTransactionCount(MAINNET_CONFIG.deployer, "pending")
    ]);
    const currentPlan = await buildDeploymentPlan(
      new ethers.VoidSigner(MAINNET_CONFIG.deployer, ethers.provider),
      pendingNonce
    );
    const [feeData, block] = await Promise.all([
      ethers.provider.getFeeData(),
      ethers.provider.getBlock("latest")
    ]);
    if (!block) throw new Error("Unable to read current Robinhood block");
    const balances = {};
    await Promise.all(
      actorDefinitions().map(async ({ address }) => {
        balances[ethers.getAddress(address)] = (
          await ethers.provider.getBalance(address, block.number)
        ).toString();
      })
    );
    const report = buildGasBudgetReport({
      ethers,
      forkReport,
      forkManifest,
      forkManifestSha256: `0x${crypto.createHash("sha256").update(
        fs.readFileSync(forkManifestPath)
      ).digest("hex")}`,
      feeData,
      block,
      balances,
      expectedTestHarnessHash: computeForkHarnessHash(ROOT),
      currentCommitments: {
        sourceBundleHash: computeSourceBundleHash(ROOT),
        releaseToolingHash: computeReleaseToolingHash(ROOT),
        configCommitment: currentPlan.configCommitment,
        latestNonce,
        pendingNonce,
        contracts: currentPlan.addresses
      },
      observation: {
        mode: "live-mainnet",
        networkName: hre.network.name,
        endpointLabel: endpointLabel(),
        rpcEndpointFingerprint: rpcEndpointFingerprint(hre.network.config.url),
        client: clientVersion
      }
    });
    writePublicJson(outputPath, report, configuredSecrets());
    console.log(JSON.stringify({
      status: report.status,
      blockNumber: report.network.blockNumber,
      selectedFeeCapWei: report.dynamicFees.selectedFeeCapWei,
      balanceChecks: report.balanceChecks.map(({ role, passed, shortfallWei }) => ({
        role,
        passed,
        shortfallWei
      })),
      report: outputPath,
      finalMainnetPerTransactionEstimateStillRequired: true
    }, null, 2));
    if (!report.gate.passed) process.exitCode = 1;
    return report;
  } catch (error) {
    const failed = {
      schemaVersion: 1,
      status: "failed",
      error: sanitizeGasBudgetError(error, configuredSecrets()),
      generatedAt: new Date().toISOString()
    };
    writePublicJson(outputPath, failed, configuredSecrets());
    throw error;
  }
}

module.exports = {
  DEFAULT_FORK_MANIFEST_PATH,
  DEFAULT_FORK_REPORT_PATH,
  DEFAULT_OUTPUT_PATH,
  main,
  endpointLabel,
  readJson
};

if (require.main === module) {
  main().catch((error) => {
    console.error(sanitizeGasBudgetError(error, configuredSecrets()));
    process.exitCode = 1;
  });
}
