const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const {
  MAINNET_CONFIG,
  assertMainnetManifest,
  writePublicJson
} = require("./lib/robinhood-mainnet-deployment");
const {
  SOURCE_VERIFICATION_FLAG,
  buildSourceVerificationPlan,
  executeSourceVerification,
  sanitizeSourceVerificationError,
  validateSourceVerificationPlan
} = require("./lib/robinhood-mainnet-source-verification");
const {
  assertRpcEndpointIdentity,
  configuredRpcEndpointFingerprint
} = require("./verify-robinhood-mainnet");

const ROOT = path.join(__dirname, "..");
const DEFAULT_MANIFEST_PATH = path.join(ROOT, "deployments", "robinhood-mainnet.json");
const DEFAULT_PLAN_PATH = path.join(
  ROOT,
  "deployments",
  "robinhood-mainnet-source-verification-plan.json"
);
const DEFAULT_REPORT_PATH = path.join(
  ROOT,
  "deployments",
  "robinhood-mainnet-source-verification-report.json"
);

function configuredSecrets() {
  return [
    process.env.ROBINHOOD_RPC,
    process.env.ROBINHOOD_BACKUP_RPC,
    process.env.ROBINHOOD_MAINNET_FORK_RPC
  ].filter(Boolean);
}

function sha256Content(content) {
  return `0x${crypto.createHash("sha256").update(content).digest("hex")}`;
}

async function deploymentCompletionEvidence(manifest) {
  const network = await hre.ethers.provider.getNetwork();
  if (network.chainId !== BigInt(MAINNET_CONFIG.chainId) || hre.network.name !== "robinhood") {
    throw new Error("Source verification evidence requires --network robinhood on chain 4663");
  }
  const block = await hre.ethers.provider.getBlock(manifest.deploymentCompletedBlock);
  if (!block) throw new Error("Deployment completion block is unavailable");
  for (const [step, record] of Object.entries(manifest.transactions || {})) {
    if (record.receipt.blockNumber > manifest.deploymentCompletedBlock) {
      throw new Error(`${step} is later than deploymentCompletedBlock`);
    }
  }
  return {
    blockNumber: manifest.deploymentCompletedBlock,
    blockHash: block.hash
  };
}

function readCompletedManifest(filePath) {
  if (!fs.existsSync(filePath)) throw new Error("Completed Robinhood mainnet manifest is missing");
  const manifest = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return assertMainnetManifest(manifest);
}

async function main() {
  const manifestPath = path.resolve(
    process.env.ROBINHOOD_MAINNET_MANIFEST || DEFAULT_MANIFEST_PATH
  );
  const planPath = path.resolve(
    process.env.ROBINHOOD_SOURCE_VERIFY_PLAN_PATH || DEFAULT_PLAN_PATH
  );
  const reportPath = path.resolve(
    process.env.ROBINHOOD_SOURCE_VERIFY_REPORT_PATH || DEFAULT_REPORT_PATH
  );
  const execute =
    process.env.SEEDX_ROBINHOOD_SOURCE_VERIFY === SOURCE_VERIFICATION_FLAG;
  let report;
  try {
    const manifestContent = fs.readFileSync(manifestPath);
    const manifest = readCompletedManifest(manifestPath);
    const plan = buildSourceVerificationPlan(manifest);
    const sourceRpcLabel = String(process.env.ROBINHOOD_RPC_LABEL || "primary").toLowerCase();
    plan.network.rpcLabel = sourceRpcLabel;
    plan.network.rpcEndpointFingerprint = assertRpcEndpointIdentity(
      sourceRpcLabel,
      configuredRpcEndpointFingerprint(),
      "mainnet"
    );
    plan.manifest.sha256 = sha256Content(manifestContent);
    plan.deploymentCompletion = await deploymentCompletionEvidence(manifest);
    const validatedContracts = await validateSourceVerificationPlan(hre, manifest, plan);
    writePublicJson(planPath, plan, configuredSecrets());

    if (!execute) {
      report = {
        ...plan,
        status: "plan_validated",
        sourceSubmissionPerformed: false,
        validatedContracts,
        nextAction:
          `Set SEEDX_ROBINHOOD_SOURCE_VERIFY=${SOURCE_VERIFICATION_FLAG} to submit this exact plan.`
      };
    } else {
      const results = await executeSourceVerification(hre, plan);
      report = {
        ...plan,
        status: "verified",
        sourceSubmissionPerformed: true,
        validatedContracts,
        results,
        completedAt: new Date().toISOString()
      };
    }
    writePublicJson(reportPath, report, configuredSecrets());
    console.log(JSON.stringify({
      status: report.status,
      sourceSubmissionPerformed: report.sourceSubmissionPerformed,
      contractCount: plan.contracts.length,
      plan: planPath,
      report: reportPath
    }, null, 2));
    return report;
  } catch (error) {
    report = {
      schemaVersion: 1,
      status: "failed",
      sourceSubmissionPerformed: execute,
      failedContract: error.sourceVerificationKey || null,
      completedResults: error.sourceVerificationResults || [],
      error: sanitizeSourceVerificationError(error, configuredSecrets()),
      completedAt: new Date().toISOString()
    };
    writePublicJson(reportPath, report, configuredSecrets());
    throw error;
  }
}

module.exports = {
  DEFAULT_MANIFEST_PATH,
  DEFAULT_PLAN_PATH,
  DEFAULT_REPORT_PATH,
  deploymentCompletionEvidence,
  main,
  readCompletedManifest,
  sha256Content
};

if (require.main === module) {
  main().catch((error) => {
    console.error(sanitizeSourceVerificationError(error, configuredSecrets()));
    process.exitCode = 1;
  });
}
