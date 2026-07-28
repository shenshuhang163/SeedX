const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { ethers } = hre;
const root = path.join(__dirname, "..");
const deploymentPath = path.join(root, "deployments", "bsc-testnet.json");

async function main() {
  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  const projectAddress = ethers.getAddress(deployment.contracts.demoProjectSDXT);
  const pledgeEvidence = JSON.parse(fs.readFileSync(
    path.join(root, "deployments", `pledge-test-${projectAddress.toLowerCase()}.json`),
    "utf8"
  ));
  const provider = new ethers.JsonRpcProvider(process.env.BSC_TESTNET_RPC || deployment.network.rpc);
  const trader = new ethers.Wallet(pledgeEvidence.tester.privateKey, provider);
  const project = await ethers.getContractAt("SeedXProject", projectAddress, trader);
  if (await project.projectState() !== 4n) throw new Error("Project is not Graduated");

  const nodeUnit = await project.nodeTokenUnit();
  const balanceBefore = await project.balanceOf(trader.address);
  const costBasisBefore = await project.costBasis(trader.address);
  if (balanceBefore < nodeUnit) throw new Error("Tester does not hold one node unit");
  const expectedMovedCost = costBasisBefore * nodeUnit / balanceBefore;
  const gas = await project.lockNode.estimateGas(nodeUnit);
  const feeData = await provider.getFeeData();
  const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
  const tx = await project.lockNode(nodeUnit, { gasPrice, gasLimit: gas * 13n / 10n });
  console.log(`Post-fee node lock submitted: ${tx.hash}`);
  const receipt = await tx.wait(1);

  const totalSupply = await project.totalSupply();
  const classifiedSupply = await project.supplyUserTotal() + await project.supplyNode() + await project.supplyPledged();
  const nodeCostBasis = await project.nodeCostBasisTotal(trader.address);
  if (totalSupply !== classifiedSupply) throw new Error("Supply classification invariant failed after lockNode");
  if (nodeCostBasis !== expectedMovedCost) throw new Error("Node cost basis migration mismatch");

  const result = {
    verifiedAt: new Date().toISOString(),
    trader: trader.address,
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    nodeUnit: nodeUnit.toString(),
    balanceBefore: balanceBefore.toString(),
    balanceAfter: (await project.balanceOf(trader.address)).toString(),
    freeCostBasisBefore: costBasisBefore.toString(),
    freeCostBasisAfter: (await project.costBasis(trader.address)).toString(),
    nodeCostBasis: nodeCostBasis.toString(),
    totalSupply: totalSupply.toString(),
    classifiedSupply: classifiedSupply.toString()
  };
  deployment.graduationVerification = {
    ...(deployment.graduationVerification || {}),
    postFeeNodeLock: result
  };
  fs.writeFileSync(deploymentPath, `${JSON.stringify(deployment, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
