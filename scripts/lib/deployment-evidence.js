const fs = require("fs");
const path = require("path");

function transactionRows(deployment) {
  const rows = [];
  const t = deployment.transactions;
  for (const [name, hash] of Object.entries(t.deployments)) rows.push([`deployments.${name}`, hash]);
  rows.push(["registerStandardDebugCurve", t.registerStandardDebugCurve]);
  rows.push(["createStandardProdSimCurve", t.createStandardProdSimCurve]);
  t.appendStandardProdSimCurve.forEach((hash, index) => rows.push([`appendStandardProdSimCurve[${index}]`, hash]));
  rows.push(["finalizeStandardProdSimCurve", t.finalizeStandardProdSimCurve]);
  rows.push(["registerStandardProdSimCurve", t.registerStandardProdSimCurve]);
  t.scaleTierConfigs.forEach((item) => rows.push([`scaleTierConfigs.${item.label}`, item.txHash]));
  rows.push(["approvePlatform", t.approvePlatform]);
  rows.push(["createDemoProject", t.createDemoProject]);
  return rows;
}

function writeDeploymentEvidence(root, deployment) {
  const contractRows = Object.entries(deployment.contracts)
    .map(([name, address]) => `| ${name} | \`${address}\` |`)
    .join("\n");
  const transactionTable = transactionRows(deployment)
    .map(([name, hash]) => `| ${name} | \`${hash}\` |`)
    .join("\n");
  const verification = deployment.deploymentVerification
    ? `已在区块 \`${deployment.deploymentVerification.blockNumber}\` 复核；交易证据 ${deployment.deploymentVerification.transactionEvidenceCount} 笔。`
    : "部署后尚未运行 `npm run verify:deployment`。";
  const markdown = `# SeedX BSC Testnet Deployment Evidence

> 本文件由部署 JSON 自动生成，请勿手工维护地址或交易哈希。

- generatedAt: \`${deployment.generatedAt}\`
- chainId: \`${deployment.network.chainId}\`
- sourceBundleHash: \`${deployment.build.sourceBundleHash}\`
- nodeVersion: \`${deployment.build.nodeVersion}\`
- verification: ${verification}

## Contracts

| Name | Address |
| --- | --- |
${contractRows}

## Transactions

| Operation | Transaction |
| --- | --- |
${transactionTable}
`;
  const target = path.join(root, "docs", "SeedX_BSC测试网部署证据.generated.md");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, markdown);
}

module.exports = { writeDeploymentEvidence };
