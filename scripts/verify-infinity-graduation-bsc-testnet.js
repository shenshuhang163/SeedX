const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { ethers } = hre;
const DEPLOYMENT_PATH = path.join(__dirname, "..", "deployments", "bsc-testnet.json");

async function main() {
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const provider = new ethers.JsonRpcProvider(process.env.BSC_TESTNET_RPC || deployment.network.rpc);
  const projectAddress = ethers.getAddress(process.env.PROJECT_ADDRESS || deployment.contracts.demoProjectSDXT);
  const project = await ethers.getContractAt("SeedXProject", projectAddress, provider);
  const adapterAddress = await project.graduationAdapter();
  const adapter = await ethers.getContractAt("PancakeInfinityCLGraduationAdapter", adapterAddress, provider);
  const poolId = await project.graduatedPoolId();
  const position = await adapter.positions(poolId);
  const positionManager = new ethers.Contract(
    await adapter.positionManager(),
    ["function ownerOf(uint256) view returns (address)", "function getPositionLiquidity(uint256) view returns (uint128)"],
    provider
  );
  const poolManager = new ethers.Contract(
    await adapter.poolManager(),
    ["function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)"],
    provider
  );
  const stable = await ethers.getContractAt("IERC20", await project.stableToken(), provider);
  const permit2Address = await adapter.permit2();
  const positionManagerAddress = await adapter.positionManager();
  const permit2 = new ethers.Contract(
    permit2Address,
    ["function allowance(address owner,address token,address spender) view returns (uint160 amount,uint48 expiration,uint48 nonce)"],
    provider
  );
  const [
    state,
    reserveCash,
    floorPool,
    nftOwner,
    liquidity,
    slot0,
    projectStable,
    adapterStable,
    projectAdapterAllowance,
    adapterPermit2Allowance,
    permit2Allowance
  ] = await Promise.all([
    project.projectState(),
    project.reserveCash(),
    project.floorPool(),
    positionManager.ownerOf(position.tokenId),
    positionManager.getPositionLiquidity(position.tokenId),
    poolManager.getSlot0(poolId),
    stable.balanceOf(projectAddress),
    stable.balanceOf(adapterAddress),
    stable.allowance(projectAddress, adapterAddress),
    stable.allowance(adapterAddress, permit2Address),
    permit2.allowance(adapterAddress, await stable.getAddress(), positionManagerAddress)
  ]);
  if (state !== 4n || reserveCash !== 0n || floorPool !== 0n) throw new Error("Project graduation state mismatch");
  if (nftOwner.toLowerCase() !== adapterAddress.toLowerCase() || liquidity === 0n) {
    throw new Error("Infinity position ownership or liquidity mismatch");
  }
  if (projectAdapterAllowance !== 0n || adapterPermit2Allowance !== 0n || permit2Allowance.amount !== 0n) {
    throw new Error("Graduation left a non-zero temporary allowance");
  }

  const result = {
    project: projectAddress,
    state: state.toString(),
    poolId,
    adapter: adapterAddress,
    hook: await adapter.hook(),
    tokenId: position.tokenId.toString(),
    nftOwner,
    liquidity: liquidity.toString(),
    tickLower: position.tickLower.toString(),
    tickUpper: position.tickUpper.toString(),
    sqrtPriceX96: slot0[0].toString(),
    currentTick: slot0[1].toString(),
    reserveCash: reserveCash.toString(),
    floorPool: floorPool.toString(),
    projectStable: projectStable.toString(),
    adapterStable: adapterStable.toString(),
    projectAdapterAllowance: projectAdapterAllowance.toString(),
    adapterPermit2Allowance: adapterPermit2Allowance.toString(),
    permit2PositionAllowance: permit2Allowance.amount.toString()
  };
  async function eventFromReceipt(txHash, eventName) {
    if (!txHash) return null;
    const receipt = await provider.getTransactionReceipt(txHash);
    if (!receipt) throw new Error(`Missing receipt ${txHash}`);
    for (const log of receipt.logs) {
      try {
        const parsed = project.interface.parseLog(log);
        if (parsed?.name === eventName) return { receipt, parsed };
      } catch (_) {
        // Ignore logs from other contracts.
      }
    }
    throw new Error(`${eventName} not found in ${txHash}`);
  }
  const triggerEvidence = await eventFromReceipt(
    process.env.GRADUATION_TRIGGER_TX || deployment.graduationVerification?.trigger?.txHash,
    "GraduationAnnounced"
  );
  const executeEvidence = await eventFromReceipt(
    process.env.GRADUATION_EXECUTE_TX || deployment.graduationVerification?.execute?.txHash,
    "GraduationExecuted"
  );
  deployment.graduationVerification = {
    ...(deployment.graduationVerification || {}),
    trigger: triggerEvidence ? {
      txHash: triggerEvidence.receipt.hash,
      blockNumber: triggerEvidence.receipt.blockNumber
    } : deployment.graduationVerification?.trigger,
    execute: executeEvidence ? {
      txHash: executeEvidence.receipt.hash,
      blockNumber: executeEvidence.receipt.blockNumber,
      poolId: executeEvidence.parsed.args.poolId,
      graduationPrice: executeEvidence.parsed.args.graduationPrice.toString(),
      migratedCash: executeEvidence.parsed.args.migratedCash.toString(),
      pledgedBurned: executeEvidence.parsed.args.pledgedBurned.toString()
    } : deployment.graduationVerification?.execute,
    infinityPosition: {
      ...result,
      verifiedAt: new Date().toISOString()
    }
  };
  fs.writeFileSync(DEPLOYMENT_PATH, `${JSON.stringify(deployment, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
