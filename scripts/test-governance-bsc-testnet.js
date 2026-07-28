const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { ethers } = hre;

const ROOT = path.join(__dirname, "..");
const DOC_PATH = path.join(ROOT, "BSC测试网部署.md");
const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "bsc-testnet.json");
const DEPLOYMENTS_DIR = path.join(ROOT, "deployments");
const BSC_TESTNET_CHAIN_ID = 97n;
const TRADING_STATE = 2n;
const PARAM_ID = 1;
const RATE_STEP = 100n;

function normalizePrivateKey(value) {
  return value.startsWith("0x") ? value : `0x${value}`;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readOwner() {
  const content = fs.readFileSync(DOC_PATH, "utf8");
  const match = content.match(/合约部署Owner[\s\S]*?地址：([^\s]+)[\s\S]*?私钥：([^\s]+)/);
  if (!match) throw new Error(`Missing owner account in ${DOC_PATH}`);
  return {
    address: ethers.getAddress(match[1].trim()),
    privateKey: normalizePrivateKey(match[2].trim())
  };
}

function hasSecretKey(value) {
  if (Array.isArray(value)) return value.some(hasSecretKey);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, child]) => {
    const normalized = key.toLowerCase();
    return normalized.includes("privatekey") || normalized.includes("mnemonic") || hasSecretKey(child);
  });
}

function writeEvidence(filePath, evidence) {
  if (hasSecretKey(evidence)) throw new Error("Refusing to persist secret material in governance evidence");
  const temporaryPath = `${filePath}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(evidence, null, 2)}\n`);
  fs.renameSync(temporaryPath, filePath);
}

function matchingNodeSaleEvidence(projectAddress) {
  const exactName = `node-sale-fill-${projectAddress.toLowerCase()}.json`;
  return fs.readdirSync(DEPLOYMENTS_DIR)
    .filter((name) => name.startsWith("node-sale-fill-") && name.endsWith(".json"))
    .map((name) => {
      const filePath = path.join(DEPLOYMENTS_DIR, name);
      const evidence = readJson(filePath);
      let project;
      try {
        project = ethers.getAddress(evidence.project);
      } catch (_) {
        return null;
      }
      if (project !== projectAddress || evidence.network?.chainId !== Number(BSC_TESTNET_CHAIN_ID)) return null;
      return { name, filePath, evidence };
    })
    .filter(Boolean)
    .sort((left, right) => {
      if (left.name === exactName) return -1;
      if (right.name === exactName) return 1;
      return Date.parse(right.evidence.startedAt || 0) - Date.parse(left.evidence.startedAt || 0);
    });
}

async function firstFullNodeWallet(project, projectAddress, ownerAddress, provider) {
  const nodeTokenUnit = await project.nodeTokenUnit();
  const matches = matchingNodeSaleEvidence(projectAddress);
  for (const match of matches) {
    if (ethers.getAddress(match.evidence.owner) !== ownerAddress) continue;
    for (const account of match.evidence.accounts || []) {
      if (!account.privateKey || !account.address) continue;
      const address = ethers.getAddress(account.address);
      const wallet = new ethers.Wallet(normalizePrivateKey(account.privateKey), provider);
      if (wallet.address !== address) throw new Error(`Node-sale evidence key mismatch for ${address}`);
      const node = await project.nodes(address);
      const unreleased = node.totalLocked > node.claimed ? node.totalLocked - node.claimed : 0n;
      if (unreleased >= nodeTokenUnit) {
        return { wallet, address, unreleased, evidenceName: match.name };
      }
    }
  }
  throw new Error(`No full-node wallet found in node-sale evidence for ${projectAddress}`);
}

function receiptRecord(txHash, receipt, submittedAt) {
  return {
    txHash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    submittedAt: submittedAt || null,
    confirmedAt: new Date().toISOString()
  };
}

async function settleRecordedTransaction(provider, evidencePath, evidence, key) {
  const recorded = evidence.transactions[key];
  if (!recorded?.txHash || recorded.blockNumber !== undefined) return { pending: false, receipt: null };
  const receipt = await provider.getTransactionReceipt(recorded.txHash);
  if (!receipt) {
    console.log(`${key} transaction pending: ${recorded.txHash}`);
    return { pending: true, receipt: null };
  }
  if (receipt.status !== 1) throw new Error(`${key} transaction reverted: ${recorded.txHash}`);
  evidence.transactions[key] = receiptRecord(recorded.txHash, receipt, recorded.submittedAt);
  writeEvidence(evidencePath, evidence);
  return { pending: false, receipt };
}

async function sendAndRecord(label, key, txPromise, evidencePath, evidence) {
  const tx = await txPromise;
  evidence.transactions[key] = { txHash: tx.hash, submittedAt: new Date().toISOString() };
  writeEvidence(evidencePath, evidence);
  console.log(`${label} submitted: ${tx.hash}`);

  const receipt = await tx.wait(1);
  if (receipt.status !== 1) throw new Error(`${label} reverted: ${tx.hash}`);
  evidence.transactions[key] = receiptRecord(tx.hash, receipt, evidence.transactions[key].submittedAt);
  writeEvidence(evidencePath, evidence);
  console.log(`${label} confirmed: ${receipt.hash} block=${receipt.blockNumber} gas=${receipt.gasUsed}`);
  return receipt;
}

function parseEvent(project, receipt, eventName) {
  for (const log of receipt.logs) {
    try {
      const parsed = project.interface.parseLog(log);
      if (parsed?.name === eventName) return parsed;
    } catch (_) {
      // Ignore logs from other contracts.
    }
  }
  return null;
}

async function latestMatchingEvent(project, filter, fromBlock, predicate) {
  const latestBlock = await project.runner.provider.getBlockNumber();
  const events = await project.queryFilter(filter, fromBlock, latestBlock);
  return events.filter(predicate).at(-1) || null;
}

async function backfillTransaction(project, provider, evidencePath, evidence, key, filter, predicate) {
  if (evidence.transactions[key]?.blockNumber !== undefined) return;
  const event = await latestMatchingEvent(project, filter, evidence.startedAtBlock, predicate);
  if (!event) throw new Error(`Cannot recover ${key} transaction evidence from chain`);
  const receipt = await provider.getTransactionReceipt(event.transactionHash);
  if (!receipt || receipt.status !== 1) throw new Error(`Invalid ${key} receipt: ${event.transactionHash}`);
  evidence.transactions[key] = receiptRecord(event.transactionHash, receipt, null);
  writeEvidence(evidencePath, evidence);
}

async function chainTimestamp(provider) {
  const block = await provider.getBlock("latest");
  if (!block) throw new Error("Cannot read latest BSC testnet block");
  return BigInt(block.timestamp);
}

function assertProposal(proposal, evidence, voterAddress) {
  if (proposal.proposer === ethers.ZeroAddress) throw new Error(`Proposal ${evidence.proposalId} does not exist`);
  if (ethers.getAddress(proposal.proposer) !== voterAddress) throw new Error("Proposal proposer mismatch");
  if (proposal.paramId !== BigInt(PARAM_ID)) throw new Error("Proposal paramId mismatch");
  if (proposal.newValue !== BigInt(evidence.newValue)) throw new Error("Proposal newValue mismatch");
}

async function main() {
  const deployment = readJson(DEPLOYMENT_PATH);
  if (deployment.network?.chainId !== Number(BSC_TESTNET_CHAIN_ID)) {
    throw new Error(`Deployment chainId must be ${BSC_TESTNET_CHAIN_ID}`);
  }

  const ownerConfig = readOwner();
  const ownerWallet = new ethers.Wallet(ownerConfig.privateKey);
  if (ownerWallet.address !== ownerConfig.address) throw new Error("Owner private key does not match owner address");
  if (ethers.getAddress(deployment.deployer?.owner) !== ownerConfig.address) {
    throw new Error("Deployment owner does not match BSC testnet document owner");
  }

  const rpc = process.env.BSC_TESTNET_RPC || deployment.network.rpc;
  const provider = new ethers.JsonRpcProvider(rpc, undefined, { batchMaxCount: 1 });
  const network = await provider.getNetwork();
  if (network.chainId !== BSC_TESTNET_CHAIN_ID) {
    throw new Error(`Unexpected chainId ${network.chainId}; expected ${BSC_TESTNET_CHAIN_ID}`);
  }

  const projectAddress = ethers.getAddress(deployment.contracts?.demoProjectSDXT);
  const code = await provider.getCode(projectAddress);
  if (code === "0x") throw new Error(`No contract code at project ${projectAddress}`);

  const project = await ethers.getContractAt("SeedXProject", projectAddress, provider);
  const state = await project.projectState();
  if (state !== TRADING_STATE) throw new Error(`Project must be Trading (2); current state=${state}`);

  const fullNode = await firstFullNodeWallet(project, projectAddress, ownerConfig.address, provider);
  const voter = fullNode.wallet;
  const supplyNode = await project.supplyNode();
  if (fullNode.unreleased * 10_000n < supplyNode * 5_100n) {
    throw new Error("First full-node wallet lacks the 51% voting power required for this single-voter test");
  }

  const evidencePath = path.join(DEPLOYMENTS_DIR, `governance-test-${projectAddress.toLowerCase()}.json`);
  let evidence;
  if (fs.existsSync(evidencePath)) {
    evidence = readJson(evidencePath);
    if (evidence.network?.chainId !== Number(BSC_TESTNET_CHAIN_ID)) throw new Error("Governance evidence chainId mismatch");
    if (ethers.getAddress(evidence.project) !== projectAddress) throw new Error("Governance evidence project mismatch");
    if (ethers.getAddress(evidence.voter) !== fullNode.address) throw new Error("Governance evidence voter mismatch");
    if (evidence.paramId !== PARAM_ID) throw new Error("Governance evidence paramId mismatch");
  } else {
    const originalBuyFeeRate = await project.buyFeeRate();
    const newValue = originalBuyFeeRate + RATE_STEP;
    if (newValue > 50_000n || newValue % 100n !== 0n || RATE_STEP > originalBuyFeeRate * 20n / 100n) {
      throw new Error(`buyFeeRate + 100 is not a legal governance adjustment from ${originalBuyFeeRate}`);
    }
    const latestBlock = await provider.getBlockNumber();
    evidence = {
      network: { name: "BSC Testnet", chainId: Number(BSC_TESTNET_CHAIN_ID), rpc },
      deploymentGeneratedAt: deployment.generatedAt || null,
      project: projectAddress,
      owner: ownerConfig.address,
      voter: fullNode.address,
      nodeSaleEvidence: fullNode.evidenceName,
      startedAt: new Date().toISOString(),
      startedAtBlock: latestBlock,
      stage: "initialized",
      paramId: PARAM_ID,
      originalBuyFeeRate: originalBuyFeeRate.toString(),
      newValue: newValue.toString(),
      proposalId: null,
      voteEndTime: null,
      queuedTime: null,
      transactions: {
        createProposal: null,
        vote: null,
        tallyVotes: null,
        executeProposal: null
      },
      completedAt: null
    };
    writeEvidence(evidencePath, evidence);
  }

  console.log(`Project: ${projectAddress}`);
  console.log(`State: Trading`);
  console.log(`Voter: ${fullNode.address}`);
  console.log(`Evidence: ${evidencePath}`);

  if (evidence.proposalId === null) {
    const recorded = evidence.transactions.createProposal;
    if (recorded?.txHash) {
      const receipt = await provider.getTransactionReceipt(recorded.txHash);
      if (!receipt) {
        console.log(`createProposal transaction pending: ${recorded.txHash}`);
        return;
      }
      if (receipt.status !== 1) throw new Error(`createProposal transaction reverted: ${recorded.txHash}`);
      const event = parseEvent(project, receipt, "ProposalCreated");
      if (!event) throw new Error("createProposal receipt is missing ProposalCreated");
      evidence.proposalId = event.args.proposalId.toString();
      evidence.transactions.createProposal = receiptRecord(recorded.txHash, receipt, recorded.submittedAt);
    } else {
      const currentBuyFeeRate = await project.buyFeeRate();
      if (currentBuyFeeRate !== BigInt(evidence.originalBuyFeeRate)) {
        throw new Error("buyFeeRate changed before proposal creation");
      }
      evidence.expectedProposalId = ((await project.nextProposalId()) + 1n).toString();
      writeEvidence(evidencePath, evidence);
      await project.connect(voter).createProposal.staticCall(PARAM_ID, BigInt(evidence.newValue));
      const feeData = await provider.getFeeData();
      const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
      const receipt = await sendAndRecord(
        "Create proposal",
        "createProposal",
        project.connect(voter).createProposal(PARAM_ID, BigInt(evidence.newValue), { gasPrice, gasLimit: 800_000n }),
        evidencePath,
        evidence
      );
      const event = parseEvent(project, receipt, "ProposalCreated");
      if (!event) throw new Error("createProposal receipt is missing ProposalCreated");
      evidence.proposalId = event.args.proposalId.toString();
    }
    evidence.stage = "proposal-created";
    writeEvidence(evidencePath, evidence);
  }

  let proposal = await project.proposals(evidence.proposalId);
  assertProposal(proposal, evidence, fullNode.address);
  evidence.voteEndTime = proposal.voteEndTime.toString();
  writeEvidence(evidencePath, evidence);

  let voted = await project.proposalVoted(evidence.proposalId, fullNode.address);
  if (!voted) {
    const pending = await settleRecordedTransaction(provider, evidencePath, evidence, "vote");
    if (pending.pending) return;
    voted = await project.proposalVoted(evidence.proposalId, fullNode.address);
    if (!voted) {
      const feeData = await provider.getFeeData();
      const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
      await sendAndRecord(
        "Vote yes",
        "vote",
        project.connect(voter).vote(evidence.proposalId, true, { gasPrice, gasLimit: 500_000n }),
        evidencePath,
        evidence
      );
    }
  }
  const [support, voteWeight] = await Promise.all([
    project.proposalSupport(evidence.proposalId, fullNode.address),
    project.proposalVoteWeight(evidence.proposalId, fullNode.address)
  ]);
  if (!support || voteWeight === 0n) throw new Error("On-chain yes vote assertion failed");
  if (!evidence.transactions.vote?.blockNumber) {
    await backfillTransaction(
      project,
      provider,
      evidencePath,
      evidence,
      "vote",
      project.filters.VoteCast(evidence.proposalId, fullNode.address),
      () => true
    );
  }
  evidence.stage = "yes-voted";
  writeEvidence(evidencePath, evidence);

  let now = await chainTimestamp(provider);
  if (now < proposal.voteEndTime) {
    console.log(`Governance vote pending. secondsRemaining=${proposal.voteEndTime - now}`);
    return;
  }

  proposal = await project.proposals(evidence.proposalId);
  if (!proposal.tallied) {
    const pending = await settleRecordedTransaction(provider, evidencePath, evidence, "tallyVotes");
    if (pending.pending) return;
    proposal = await project.proposals(evidence.proposalId);
    if (!proposal.tallied) {
      const feeData = await provider.getFeeData();
      const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
      await sendAndRecord(
        "Tally votes",
        "tallyVotes",
        project.connect(voter).tallyVotes(evidence.proposalId, { gasPrice, gasLimit: 500_000n }),
        evidencePath,
        evidence
      );
    }
  }
  proposal = await project.proposals(evidence.proposalId);
  assertProposal(proposal, evidence, fullNode.address);
  if (!proposal.tallied || proposal.queuedTime === 0n) throw new Error("Proposal tally assertion failed: proposal did not pass");
  if (!evidence.transactions.tallyVotes?.blockNumber) {
    await backfillTransaction(
      project,
      provider,
      evidencePath,
      evidence,
      "tallyVotes",
      project.filters.ProposalTallied(evidence.proposalId),
      () => true
    );
  }
  evidence.queuedTime = proposal.queuedTime.toString();
  evidence.stage = "passed";
  writeEvidence(evidencePath, evidence);

  const timelock = await project.governanceTimelock();
  now = await chainTimestamp(provider);
  const executeAt = proposal.queuedTime + timelock;
  if (now < executeAt) {
    console.log(`Governance timelock pending. secondsRemaining=${executeAt - now}`);
    return;
  }

  if (!proposal.executed) {
    const pending = await settleRecordedTransaction(provider, evidencePath, evidence, "executeProposal");
    if (pending.pending) return;
    proposal = await project.proposals(evidence.proposalId);
    if (!proposal.executed) {
      const feeData = await provider.getFeeData();
      const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
      await sendAndRecord(
        "Execute proposal",
        "executeProposal",
        project.connect(voter).executeProposal(evidence.proposalId, { gasPrice, gasLimit: 700_000n }),
        evidencePath,
        evidence
      );
    }
  }
  proposal = await project.proposals(evidence.proposalId);
  const finalBuyFeeRate = await project.buyFeeRate();
  if (!proposal.executed || finalBuyFeeRate !== BigInt(evidence.newValue)) {
    throw new Error(`Execution assertion failed: executed=${proposal.executed} buyFeeRate=${finalBuyFeeRate}`);
  }
  if (!evidence.transactions.executeProposal?.blockNumber) {
    await backfillTransaction(
      project,
      provider,
      evidencePath,
      evidence,
      "executeProposal",
      project.filters.ProposalExecuted(evidence.proposalId),
      () => true
    );
  }
  evidence.stage = "completed";
  evidence.completedAt ||= new Date().toISOString();
  evidence.finalBuyFeeRate = finalBuyFeeRate.toString();
  writeEvidence(evidencePath, evidence);
  console.log(`Governance test complete. buyFeeRate=${finalBuyFeeRate}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
