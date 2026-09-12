const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { ethers } = hre;

const DOC_PATH = path.join(__dirname, "..", "BSC测试网部署.md");
const DEPLOYMENT_PATH = path.join(__dirname, "..", "deployments", "bsc-testnet.json");
const BSC_TESTNET_CHAIN_ID = 97n;

function normalizePrivateKey(privateKey) {
  return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
}

function readOwner() {
  const content = fs.readFileSync(DOC_PATH, "utf8");
  const section = content.match(/合约部署Owner[\s\S]*?地址：([^\s]+)[\s\S]*?私钥：([^\s]+)/);
  if (!section) throw new Error(`Missing owner account in ${DOC_PATH}`);
  return {
    address: ethers.getAddress(section[1].trim()),
    privateKey: normalizePrivateKey(section[2].trim())
  };
}

async function sendAndWait(label, txPromise) {
  const tx = await txPromise;
  console.log(`${label} submitted: ${tx.hash}`);
  const receipt = await tx.wait(1);
  console.log(`${label} confirmed: ${receipt.hash} block=${receipt.blockNumber} gas=${receipt.gasUsed}`);
  return receipt;
}

function writeDeployment(deployment) {
  fs.writeFileSync(DEPLOYMENT_PATH, `${JSON.stringify(deployment, null, 2)}\n`);
}

async function findLatestEvent(provider, project, eventName, latestBlock) {
  const event = project.interface.getEvent(eventName);
  const logs = await provider.getLogs({
    address: await project.getAddress(),
    topics: [event.topicHash],
    fromBlock: Math.max(0, latestBlock - 2_000),
    toBlock: latestBlock
  });
  return logs.length === 0 ? null : logs[logs.length - 1];
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const ownerConfig = readOwner();
  const rpc = process.env.BSC_TESTNET_RPC || deployment.network.rpc;
  const provider = new ethers.JsonRpcProvider(rpc);
  const network = await provider.getNetwork();
  if (network.chainId !== BSC_TESTNET_CHAIN_ID) {
    throw new Error(`Unexpected chain id ${network.chainId}; expected ${BSC_TESTNET_CHAIN_ID}`);
  }

  const owner = new ethers.Wallet(ownerConfig.privateKey, provider);
  if (owner.address !== ownerConfig.address) throw new Error("Owner private key does not match owner address");

  const feeData = await provider.getFeeData();
  const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
  const projectAddress = ethers.getAddress(process.env.PROJECT_ADDRESS || deployment.contracts.demoProjectSDXT);
  const project = await ethers.getContractAt("SeedXProject", projectAddress, owner);
  const stable = await ethers.getContractAt("IERC20", await project.stableToken(), provider);
  const projectStableBefore = await stable.balanceOf(projectAddress);

  const block = await provider.getBlock("latest");
  const graduationConfig = await project.graduationConfig();
  const [
    state,
    tradingStartedAt,
    minTradingDuration,
    graduationNotice,
    graduationAnnounceTime,
    adapter,
    reserveCash,
    currentPrice
  ] = await Promise.all([
    project.projectState(),
    project.tradingStartedAt(),
    graduationConfig.minTradingDuration,
    graduationConfig.notice,
    project.graduationAnnounceTime(),
    project.graduationAdapter(),
    project.reserveCash(),
    project.currentPrice()
  ]);

  console.log(`Project: ${projectAddress}`);
  console.log(`State: ${state}`);
  console.log(`Adapter: ${adapter}`);
  console.log(`Reserve cash: ${reserveCash}`);
  console.log(`Current price: ${currentPrice}`);

  if (state === 2n) {
    const readyAt = tradingStartedAt + minTradingDuration;
    if (BigInt(block.timestamp) < readyAt) {
      console.log(`Graduation trigger not ready. secondsRemaining=${readyAt - BigInt(block.timestamp)}`);
      return;
    }
    const receipt = await sendAndWait(
      "Trigger graduation",
      project.triggerGraduation({ gasPrice, gasLimit: 800_000n })
    );
    deployment.graduationVerification = {
      ...(deployment.graduationVerification || {}),
      trigger: { txHash: receipt.hash, blockNumber: receipt.blockNumber }
    };
    writeDeployment(deployment);
    return;
  }

  if (state === 3n) {
    const readyAt = graduationAnnounceTime + graduationNotice;
    if (BigInt(block.timestamp) < readyAt) {
      console.log(`Graduation execution not ready. secondsRemaining=${readyAt - BigInt(block.timestamp)}`);
      return;
    }
    const receipt = await sendAndWait(
      "Execute graduation",
      project.executeGraduation({
        gasPrice,
        gasLimit: 8_000_000n
      })
    );

    let graduationEvent = null;
    for (const log of receipt.logs) {
      try {
        const parsed = project.interface.parseLog(log);
        if (parsed?.name === "GraduationExecuted") {
          graduationEvent = parsed;
          console.log(`GraduationExecuted poolId=${parsed.args.poolId}`);
          console.log(`GraduationExecuted graduationPrice=${parsed.args.graduationPrice}`);
          console.log(`GraduationExecuted migratedCash=${parsed.args.migratedCash}`);
          console.log(`GraduationExecuted pledgedBurned=${parsed.args.pledgedBurned}`);
        }
      } catch (_) {
        // Ignore logs from other contracts.
      }
    }
    if (!graduationEvent) throw new Error("GraduationExecuted event missing");
    const adapterContract = await ethers.getContractAt(
      "PancakeInfinityCLGraduationAdapter",
      adapter,
      provider
    );
    const permit2Address = await adapterContract.permit2();
    const positionManagerAddress = await adapterContract.positionManager();
    const permit2 = new ethers.Contract(
      permit2Address,
      ["function allowance(address owner,address token,address spender) view returns (uint160 amount,uint48 expiration,uint48 nonce)"],
      provider
    );
    const projectStableAfter = await stable.balanceOf(projectAddress);
    const projectAdapterAllowance = await stable.allowance(projectAddress, adapter);
    const adapterPermit2Allowance = await stable.allowance(adapter, permit2Address);
    const permit2PositionAllowance = (await permit2.allowance(
      adapter,
      await stable.getAddress(),
      positionManagerAddress
    )).amount;
    if (projectStableBefore - projectStableAfter !== graduationEvent.args.migratedCash) {
      throw new Error("Project stable balance delta does not equal migratedCash");
    }
    if (projectAdapterAllowance !== 0n || adapterPermit2Allowance !== 0n || permit2PositionAllowance !== 0n) {
      throw new Error("Graduation left a non-zero temporary allowance");
    }
    deployment.graduationVerification = {
      ...(deployment.graduationVerification || {}),
      execute: {
        txHash: receipt.hash,
        blockNumber: receipt.blockNumber,
        poolId: graduationEvent?.args.poolId || null,
        graduationPrice: graduationEvent?.args.graduationPrice.toString() || null,
        migratedCash: graduationEvent?.args.migratedCash.toString() || null,
        pledgedBurned: graduationEvent?.args.pledgedBurned.toString() || null,
        projectStableBefore: projectStableBefore.toString(),
        projectStableAfter: projectStableAfter.toString(),
        projectAdapterAllowance: projectAdapterAllowance.toString(),
        adapterPermit2Allowance: adapterPermit2Allowance.toString(),
        permit2PositionAllowance: permit2PositionAllowance.toString()
      }
    };
    writeDeployment(deployment);
    try {
      const triggerLog = await findLatestEvent(provider, project, "GraduationAnnounced", receipt.blockNumber);
      if (!deployment.graduationVerification.trigger && triggerLog) {
        deployment.graduationVerification.trigger = {
          txHash: triggerLog.transactionHash,
          blockNumber: triggerLog.blockNumber
        };
        writeDeployment(deployment);
      }
    } catch (error) {
      console.warn(`Graduation event backfill skipped: ${error.shortMessage || error.message}`);
    }
    return;
  }

  console.log("No graduation action for current state.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
