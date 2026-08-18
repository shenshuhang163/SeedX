const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { ethers } = hre;

const DOC_PATH = path.join(__dirname, "..", "BSC测试网部署.md");
const DEPLOYMENT_PATH = path.join(__dirname, "..", "deployments", "bsc-testnet.json");
const OUTPUT_DIR = path.join(__dirname, "..", "deployments");
const BSC_TESTNET_CHAIN_ID = 97n;

const PROJECT_STATES = ["NodeSale", "LaunchFailed", "Trading", "Graduating", "Graduated"];

function units(value) {
  return ethers.parseUnits(value, 18);
}

function normalizePrivateKey(privateKey) {
  return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
}

function mustMatch(content, regex, label) {
  const match = content.match(regex);
  if (!match) {
    throw new Error(`Missing ${label} in ${DOC_PATH}`);
  }
  return match[1].trim();
}

function readAccount(content, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const section = content.match(new RegExp(`${escaped}[\\s\\S]*?地址：([^\\s]+)[\\s\\S]*?私钥：([^\\s]+)`));
  if (!section) {
    throw new Error(`Missing account ${label} in ${DOC_PATH}`);
  }
  return {
    label,
    address: ethers.getAddress(section[1].trim()),
    privateKey: normalizePrivateKey(section[2].trim())
  };
}

function readDocConfig() {
  const content = fs.readFileSync(DOC_PATH, "utf8");
  return {
    rpc: mustMatch(content, /测试网RPC：([^\s]+)/, "BSC testnet RPC"),
    owner: readAccount(content, "合约部署Owner")
  };
}

function readDeploymentConfig() {
  if (!fs.existsSync(DEPLOYMENT_PATH)) {
    return {};
  }
  return JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
}

async function sendAndWait(label, txPromise) {
  const tx = await txPromise;
  console.log(`${label} submitted: ${tx.hash}`);
  const receipt = await tx.wait(1);
  console.log(`${label} confirmed: ${receipt.hash} block=${receipt.blockNumber}`);
  return {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber
  };
}

async function submitTx(label, txPromise) {
  const tx = await txPromise;
  console.log(`${label} submitted: ${tx.hash}`);
  return { label, tx };
}

async function waitForSubmitted(submitted) {
  const receipt = await submitted.tx.wait(1);
  console.log(`${submitted.label} confirmed: ${receipt.hash} block=${receipt.blockNumber}`);
  return {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber
  };
}

async function waitForAll(submitted) {
  return Promise.all(submitted.map(waitForSubmitted));
}

async function mintIfSupported(token, to, amount, owner, overrides, label) {
  try {
    return await sendAndWait(label, token.connect(owner).mint(to, amount, overrides));
  } catch (error) {
    const reason = error.shortMessage || error.reason || error.message;
    throw new Error(`${label} failed. The token may not expose test mint(address,uint256): ${reason}`);
  }
}

async function main() {
  const projectAddress = ethers.getAddress(process.env.PROJECT_ADDRESS || process.argv[2] || "");
  const doc = readDocConfig();
  const deployment = readDeploymentConfig();
  const rpc = process.env.BSC_TESTNET_RPC || deployment.network?.rpc || doc.rpc;
  const provider = new ethers.JsonRpcProvider(rpc);
  const network = await provider.getNetwork();

  if (network.chainId !== BSC_TESTNET_CHAIN_ID) {
    throw new Error(`Unexpected chain id ${network.chainId}; expected ${BSC_TESTNET_CHAIN_ID}`);
  }

  const owner = new ethers.Wallet(doc.owner.privateKey, provider);
  if (ethers.getAddress(owner.address) !== doc.owner.address) {
    throw new Error("Owner private key does not match owner address");
  }

  const feeData = await provider.getFeeData();
  const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
  const overrides = { gasPrice };

  const project = await ethers.getContractAt("SeedXProject", projectAddress, owner);
  const [
    stateValue,
    nodeCount,
    nodeSold,
    nodePrice,
    nodeSaleDeadline,
    stableTokenAddress,
    altTokenAddress,
    altTokenPerNode,
    nodeTokenUnit,
    nodeTarget,
    curveTableAddress,
    maxNodesPerAddress
  ] = await Promise.all([
    project.projectState(),
    project.nodeCount(),
    project.nodeSold(),
    project.nodePrice(),
    project.nodeSaleDeadline(),
    project.stableToken(),
    project.altToken(),
    project.altTokenPerNode(),
    project.nodeTokenUnit(),
    project.nodeTarget(),
    project.curveTable(),
    project.maxNodesPerAddress()
  ]);

  const state = PROJECT_STATES[Number(stateValue)] || `Unknown(${stateValue})`;
  const remaining = nodeCount - nodeSold;
  const perWalletCap = maxNodesPerAddress;

  console.log(`RPC: ${rpc}`);
  console.log(`Owner: ${owner.address}`);
  console.log(`Project: ${projectAddress}`);
  console.log(`State: ${state}`);
  console.log(`Node sold: ${nodeSold}/${nodeCount}`);
  console.log(`Node price: ${ethers.formatEther(nodePrice)} stable`);
  console.log(`Per-wallet cap: ${perWalletCap} nodes`);
  console.log(`Gas price: ${ethers.formatUnits(gasPrice, "gwei")} gwei`);

  if (stateValue !== 0n) {
    console.log("Project is not in NodeSale; nothing to fill.");
    return;
  }
  if (remaining === 0n) {
    console.log("Node sale is already sold out.");
    return;
  }
  if (perWalletCap === 0n) {
    throw new Error("Per-wallet node cap is 0; cannot subscribe from generated wallets.");
  }

  if (process.env.SKIP_FINALIZE_PREFLIGHT !== "1" && nodeSold + remaining === nodeCount) {
    const nodeSupply = nodeCount * nodeTokenUnit;
    const projectedFloorPrice = nodeTarget * units("1") / nodeSupply;
    const curveTable = await ethers.getContractAt("CurveTable", curveTableAddress, owner);
    const projectedLiability = await curveTable.effectiveAreaBetween(0, nodeSupply, projectedFloorPrice);
    if (nodeTarget < projectedLiability) {
      throw new Error(
        `Final subscription would revert InvariantViolation: nodeTarget=${nodeTarget} ` +
          `projectedLiability=${projectedLiability} shortfall=${projectedLiability - nodeTarget}`
      );
    }
  }

  const now = BigInt(Math.floor(Date.now() / 1000));
  if (now > nodeSaleDeadline) {
    throw new Error(`Node sale deadline has passed: ${nodeSaleDeadline}`);
  }

  const stableToken = await ethers.getContractAt("MockUSDT", stableTokenAddress, owner);
  const usesAltToken = altTokenAddress !== ethers.ZeroAddress;
  const altToken = usesAltToken ? await ethers.getContractAt("MockUSDT", altTokenAddress, owner) : null;

  const planned = [];
  let left = remaining;
  while (left > 0n) {
    const walletAmount = left > perWalletCap ? perWalletCap : left;
    const amount = walletAmount > 100n ? 100n : walletAmount;
    planned.push(amount);
    left -= amount;
  }

  console.log(`Generated wallets needed: ${planned.length}`);

  const accounts = [];
  const transactions = [];
  const nativeTopUp = ethers.parseEther(process.env.NATIVE_TOP_UP || "0.01");
  const stableBuffer = units(process.env.STABLE_BUFFER || "10");
  const batchSize = Number(process.env.BATCH_SIZE || "10");
  const outputSuffix = process.env.OUTPUT_SUFFIX ? `-${process.env.OUTPUT_SUFFIX}` : "";
  const outputPath = path.join(OUTPUT_DIR, `node-sale-fill-${projectAddress.toLowerCase()}${outputSuffix}.json`);
  let ownerNextNonce = await provider.getTransactionCount(owner.address, "pending");
  function takeOwnerNonce() {
    const nonce = ownerNextNonce;
    ownerNextNonce += 1;
    return nonce;
  }
  const output = {
    network: {
      name: "BSC Testnet",
      chainId: Number(BSC_TESTNET_CHAIN_ID),
      rpc
    },
    project: projectAddress,
    stableToken: stableTokenAddress,
    altToken: altTokenAddress,
    startedAt: new Date().toISOString(),
    owner: owner.address,
    before: {
      state,
      nodeSold: nodeSold.toString(),
      nodeCount: nodeCount.toString(),
      remaining: remaining.toString(),
      maxNodesPerAddress: maxNodesPerAddress.toString(),
      perWalletCap: perWalletCap.toString(),
      nodePrice: nodePrice.toString()
    },
    after: null,
    accounts,
    transactions
  };

  function writeProgress() {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`);
  }

  for (let start = 0; start < planned.length; start += batchSize) {
    const chunk = planned.slice(start, start + batchSize).map((amount, offset) => {
      const index = start + offset;
      const wallet = ethers.Wallet.createRandom().connect(provider);
      const stableAmount = amount * nodePrice + stableBuffer;
      const altAmount = amount * altTokenPerNode;
      return { index, amount, wallet, stableAmount, altAmount };
    });

    console.log(`\nBatch ${Math.floor(start / batchSize) + 1}: accounts ${start + 1}-${start + chunk.length}/${planned.length}`);

    for (const item of chunk) {
      accounts.push({
        index: item.index,
        address: item.wallet.address,
        privateKey: item.wallet.privateKey,
        mnemonic: item.wallet.mnemonic?.phrase || null,
        nodeAmount: item.amount.toString()
      });
      transactions.push({
        index: item.index,
        address: item.wallet.address,
        nodeAmount: item.amount.toString()
      });
    }
    writeProgress();

    const fundSubmitted = [];
    for (const item of chunk) {
      const txRecord = transactions.find((tx) => tx.index === item.index);
      fundSubmitted.push({
        item,
        kind: "fundNative",
        submitted: submitTx(
          `Fund native ${item.wallet.address}`,
          owner.sendTransaction({
            to: item.wallet.address,
            value: nativeTopUp,
            gasPrice,
            gasLimit: 21_000n,
            nonce: takeOwnerNonce()
          })
        )
      });
      fundSubmitted.push({
        item,
        kind: "mintStable",
        submitted: submitTx(
          `Mint stable ${item.wallet.address}`,
          stableToken.connect(owner).mint(item.wallet.address, item.stableAmount, {
            ...overrides,
            gasLimit: 100_000n,
            nonce: takeOwnerNonce()
          })
        )
      });
      if (usesAltToken && item.altAmount > 0n) {
        fundSubmitted.push({
          item,
          kind: "mintAlt",
          submitted: submitTx(
            `Mint alt ${item.wallet.address}`,
            altToken.connect(owner).mint(item.wallet.address, item.altAmount, {
              ...overrides,
              gasLimit: 100_000n,
              nonce: takeOwnerNonce()
            })
          )
        });
      }
      txRecord.nativeTopUp = nativeTopUp.toString();
      txRecord.stableAmount = item.stableAmount.toString();
      txRecord.altAmount = item.altAmount.toString();
    }
    const resolvedFundSubmitted = await Promise.all(
      fundSubmitted.map(async (entry) => ({ ...entry, submitted: await entry.submitted }))
    );
    const fundReceipts = await waitForAll(resolvedFundSubmitted.map((entry) => entry.submitted));
    resolvedFundSubmitted.forEach((entry, offset) => {
      const txRecord = transactions.find((tx) => tx.index === entry.item.index);
      txRecord[entry.kind] = fundReceipts[offset];
    });
    writeProgress();

    const approveSubmitted = [];
    for (const item of chunk) {
      let walletNonce = 0;
      approveSubmitted.push({
        item,
        kind: "approveStable",
        submitted: submitTx(
          `Approve stable ${item.wallet.address}`,
          stableToken.connect(item.wallet).approve(projectAddress, item.stableAmount, {
            ...overrides,
            gasLimit: 80_000n,
            nonce: walletNonce++
          })
        )
      });
      if (usesAltToken && item.altAmount > 0n) {
        approveSubmitted.push({
          item,
          kind: "approveAlt",
          submitted: submitTx(
            `Approve alt ${item.wallet.address}`,
            altToken.connect(item.wallet).approve(projectAddress, item.altAmount, {
              ...overrides,
              gasLimit: 80_000n,
              nonce: walletNonce++
            })
          )
        });
      }
    }
    const resolvedApproveSubmitted = await Promise.all(
      approveSubmitted.map(async (entry) => ({ ...entry, submitted: await entry.submitted }))
    );
    const approveReceipts = await waitForAll(resolvedApproveSubmitted.map((entry) => entry.submitted));
    resolvedApproveSubmitted.forEach((entry, offset) => {
      const txRecord = transactions.find((tx) => tx.index === entry.item.index);
      txRecord[entry.kind] = approveReceipts[offset];
    });
    writeProgress();

    const subscribeSubmitted = [];
    for (const item of chunk) {
      const subscribeNonce = usesAltToken && item.altAmount > 0n ? 2 : 1;
      subscribeSubmitted.push({
        item,
        submitted: submitTx(
          `Subscribe ${item.wallet.address}`,
          project.connect(item.wallet).subscribeNode(item.amount, {
            ...overrides,
            gasLimit: 1_500_000n,
            nonce: subscribeNonce
          })
        )
      });
    }
    const resolvedSubscribeSubmitted = await Promise.all(
      subscribeSubmitted.map(async (entry) => ({ ...entry, submitted: await entry.submitted }))
    );
    const subscribeReceipts = await waitForAll(resolvedSubscribeSubmitted.map((entry) => entry.submitted));
    resolvedSubscribeSubmitted.forEach((entry, offset) => {
      const txRecord = transactions.find((tx) => tx.index === entry.item.index);
      txRecord.subscribe = subscribeReceipts[offset];
    });
    writeProgress();
  }

  const finalState = await project.projectState();
  const finalNodeSold = await project.nodeSold();
  output.after = {
    state: PROJECT_STATES[Number(finalState)] || `Unknown(${finalState})`,
    nodeSold: finalNodeSold.toString()
  };
  writeProgress();

  console.log(`\nFinal state: ${output.after.state}`);
  console.log(`Final node sold: ${output.after.nodeSold}/${nodeCount}`);
  console.log(`Wrote ${outputPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
