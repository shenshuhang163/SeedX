const { spawnSync } = require("child_process");

function parseAudit(stdout) {
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new Error("npm audit did not return valid JSON");
  }
  const vulnerabilities = report.metadata?.vulnerabilities;
  if (!vulnerabilities) throw new Error("npm audit JSON is missing vulnerability totals");
  return {
    low: Number(vulnerabilities.low || 0),
    moderate: Number(vulnerabilities.moderate || 0),
    high: Number(vulnerabilities.high || 0),
    critical: Number(vulnerabilities.critical || 0),
    total: Number(vulnerabilities.total || 0)
  };
}

function main() {
  const result = spawnSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["audit", "--include=dev", "--json"],
    { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 }
  );
  if (result.error) throw result.error;

  const summary = parseAudit(result.stdout);
  console.log(JSON.stringify({ scope: "development-toolchain", blocking: false, ...summary }, null, 2));
  if (summary.critical > 0) {
    console.warn("Development audit contains critical findings; review before changing the toolchain.");
  }
  console.warn("This report is non-blocking for deployed bytecode. Do not run npm audit fix --force in the release checkout.");
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
}

module.exports = { parseAudit };
