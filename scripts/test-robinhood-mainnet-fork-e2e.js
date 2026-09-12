const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const {
  MAINNET_CONFIG
} = require("./lib/robinhood-mainnet-deployment");
const {
  ERC20_ABI,
  PERMIT2_ABI,
  POSITION_MANAGER_ABI,
  QUOTER_ABI,
  STATE_VIEW_ABI,
  UNIVERSAL_ROUTER_ABI,
  computeForkHarnessHash,
  deploymentGasSummary,
  exactInputSwap,
  impersonate,
  parseEvent,
  poolIdFor,
  poolKey,
  sanitizeError,
  sendAndRecord,
  setNextTimestamp,
  writeForkReport
} = require("./lib/robinhood-mainnet-fork-e2e");

const { ethers } = hre;
const ROOT = path.join(__dirname, "..");
// JSON is intentionally written with a .log suffix so the existing *.log ignore rule
// keeps fork-only state and evidence out of source control.
const DEPLOYMENT_PATH = path.join(
  ROOT,
  "deployments",
  "robinhood-mainnet-fork-e2e-deployment.json.log"
);
const PROGRESS_PATH = path.join(
  ROOT,
  "deployments",
  "robinhood-mainnet-fork-e2e-progress.json.log"
);
const REPORT_PATH = path.join(
  ROOT,
  "deployments",
  "robinhood-mainnet-fork-e2e-report.json.log"
);
const USDG_WHALE = "0xf70da97812cb96acdf810712aa562db8dfa3dbef";
const USDG_UNIT = 10n ** 6n;
const TOKEN_UNIT = 10n ** 18n;
const DAY = 24 * 60 * 60;
const HOOK_FLAGS = 0x2200n;
const HOOK_MASK = 0x3fffn;

function usdG(value) {
  return ethers.parseUnits(String(value), 6);
}

function token(value) {
  return ethers.parseUnits(String(value), 18);
}

function requireEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${expected}, got ${actual}`);
  }
}

function requireTrue(value, label) {
  if (!value) throw new Error(label);
}

async function multisigCall({ evidence, multisig, submitter, approver, target, data, label }) {
  const submitted = await sendAndRecord(
    evidence,
    `${label}: submit`,
    multisig.connect(submitter).submit(target, 0, data)
  );
  const submittedEvent = parseEvent(submitted.receipt, multisig, "TransactionSubmitted");
  const transactionId = submittedEvent.args.transactionId;
  const approved = await sendAndRecord(
    evidence,
    `${label}: approve and execute`,
    multisig.connect(approver).approve(transactionId)
  );
  const stored = await multisig.transactions(transactionId);
  requireTrue(stored.executed, `${label} was not executed by the 2/3 Multisig`);
  return {
    transactionId: transactionId.toString(),
    submitTxHash: submitted.receipt.hash,
    executionTxHash: approved.receipt.hash
  };
}

async function jumpTo(evidence, label, timestamp) {
  const before = await ethers.provider.getBlock("latest");
  const applied = await setNextTimestamp(hre, timestamp);
  evidence.timeJumps.push({
    label,
    from: before.timestamp,
    to: applied,
    delta: applied - before.timestamp
  });
  return applied;
}

async function transferUsdG(evidence, stable, whale, recipient, amount, label) {
  const before = await stable.balanceOf(recipient);
  const transfer = await sendAndRecord(
    evidence,
    label,
    stable.connect(whale).transfer(recipient, amount)
  );
  requireEqual(
    (await stable.balanceOf(recipient)) - before,
    amount,
    `${label} balance delta`
  );
  return transfer;
}

async function claimIfPositive(evidence, project, signer, method, label) {
  const getter = method === "claimFees" ? "claimableFees" : "claimableTaxes";
  const amount = await project[getter](signer.address);
  if (amount === 0n) return { claimed: "0", skipped: true };
  const before = await project.stableToken().then((address) =>
    new ethers.Contract(address, ERC20_ABI, ethers.provider).balanceOf(signer.address)
  );
  const claim = await sendAndRecord(
    evidence,
    label,
    project.connect(signer)[method]()
  );
  const claimed = parseEvent(
    claim.receipt,
    project,
    method === "claimFees" ? "FeesClaimed" : "TaxesClaimed"
  );
  const stable = new ethers.Contract(await project.stableToken(), ERC20_ABI, ethers.provider);
  const after = await stable.balanceOf(signer.address);
  requireEqual(claimed.args.amount, amount, `${label} event amount`);
  requireEqual(after - before, amount, `${label} recipient delta`);
  requireEqual(await project[getter](signer.address), 0n, `${label} claimable after`);
  return { claimed: amount.toString(), txHash: claim.receipt.hash };
}

async function main() {
  const evidence = {
    schemaVersion: 1,
    status: "in_progress",
    safety: {
      forkOnly: true,
      hardhatNetworkRequired: true,
      realBroadcastPerformed: false,
      endpointCredentialsPersisted: false,
      hardhatForkCompatibility: {
        localHistoricalExecution: "shanghai",
        syntheticActivationBlock: 1,
        note:
          "Hardhat/EDR requires a positive local history entry for this unknown Nitro chain. This local replay mapping is independent from Robinhood Chain's native EIP-7702 support."
      },
      toolchainOverlay: {
        hardhat: "2.28.6",
        edr: "0.12.0-next.23",
        repositoryNodeModulesModified: false
      },
      testHarnessHash: computeForkHarnessHash(ROOT)
    },
    network: {},
    actors: {},
    deployment: {},
    coverage: {},
    invariants: {},
    timeJumps: [],
    transactions: [],
    totalLifecycleGasUsed: "0",
    generatedAt: new Date().toISOString()
  };

  try {
    if (
      process.env.SEEDX_ROBINHOOD_FORK !== "1" ||
      !process.env.ROBINHOOD_MAINNET_FORK_RPC ||
      hre.network.name !== "hardhat"
    ) {
      throw new Error(
        "Refusing to run without SEEDX_ROBINHOOD_FORK=1, ROBINHOOD_MAINNET_FORK_RPC, and --network hardhat"
      );
    }
    const clientVersion = await hre.network.provider.send("web3_clientVersion");
    if (!/hardhat/i.test(clientVersion)) {
      throw new Error("Refusing to run lifecycle transactions outside Hardhat Network");
    }
    const network = await ethers.provider.getNetwork();
    requireEqual(network.chainId, BigInt(MAINNET_CONFIG.chainId), "fork chainId");
    const forkStart = await ethers.provider.getBlock("latest");
    evidence.network = {
      chainId: Number(network.chainId),
      forkBlockNumber: forkStart.number,
      forkBlockHash: forkStart.hash,
      forkBlockTimestamp: forkStart.timestamp,
      client: "Hardhat Network"
    };

    for (const generatedPath of [DEPLOYMENT_PATH, PROGRESS_PATH, REPORT_PATH]) {
      if (fs.existsSync(generatedPath)) fs.rmSync(generatedPath);
    }

    const deployer = await impersonate(hre, MAINNET_CONFIG.deployer);
    const signerA = await impersonate(hre, MAINNET_CONFIG.roles.signers[0]);
    const signerB = await impersonate(hre, MAINNET_CONFIG.roles.signers[1]);
    const whale = await impersonate(hre, USDG_WHALE);
    const localSigners = await ethers.getSigners();
    const [issuer, nodeBuyer, traderA, traderB, permissionlessCaller] = localSigners.slice(1, 6);
    for (const signer of [issuer, nodeBuyer, traderA, traderB, permissionlessCaller]) {
      await hre.network.provider.send("hardhat_setBalance", [
        signer.address,
        ethers.toQuantity(ethers.parseEther("100"))
      ]);
    }
    evidence.actors = {
      deployer: deployer.address,
      multisigSignersUsed: [signerA.address, signerB.address],
      usdGWhale: whale.address,
      issuer: issuer.address,
      nodeBuyer: nodeBuyer.address,
      traderA: traderA.address,
      traderB: traderB.address,
      permissionlessCaller: permissionlessCaller.address
    };

    const stable = new ethers.Contract(
      MAINNET_CONFIG.dependencies.usdG.address,
      ERC20_ABI,
      ethers.provider
    );
    const whaleBalance = await stable.balanceOf(whale.address);
    const whaleCode = await ethers.provider.getCode(whale.address);
    const requiredWhaleBalance = usdG(140_000);
    requireTrue(
      whaleBalance >= requiredWhaleBalance,
      `USDG whale balance ${whaleBalance} is below ${requiredWhaleBalance}`
    );
    requireEqual(whaleCode, "0x", "USDG whale must be an EOA on the fork");
    evidence.actors.usdGWhaleBalanceBefore = whaleBalance.toString();
    evidence.actors.usdGWhaleRuntimeCode = whaleCode;

    process.env.SEEDX_ROBINHOOD_BROADCAST = "I_UNDERSTAND_FORK";
    process.env.SEEDX_ROBINHOOD_OUTPUT_PATH = DEPLOYMENT_PATH;
    process.env.SEEDX_ROBINHOOD_PROGRESS_PATH = PROGRESS_PATH;
    const { main: deployMainnetSuite } = require("./deploy-robinhood-mainnet");
    const manifest = await deployMainnetSuite();
    requireEqual(manifest.status, "completed", "fork deployment status");
    const deploymentGas = deploymentGasSummary(manifest);
    evidence.deployment = {
      sourceBundleHash: manifest.build.sourceBundleHash,
      releaseToolingHash: manifest.build.releaseToolingHash,
      configCommitment: manifest.build.configCommitment,
      protocolVersion: manifest.protocolVersion,
      manifestFile: path.basename(DEPLOYMENT_PATH),
      manifestSha256: `0x${crypto
        .createHash("sha256")
        .update(fs.readFileSync(DEPLOYMENT_PATH))
        .digest("hex")}`,
      progressFile: path.basename(PROGRESS_PATH),
      contracts: manifest.contracts,
      tier: manifest.tier,
      gas: deploymentGas
    };
    process.env.ROBINHOOD_RPC_LABEL = "fork";
    const { verifyRobinhoodMainnet } = require("./verify-robinhood-mainnet");
    const deploymentVerification = await verifyRobinhoodMainnet({
      manifestPath: DEPLOYMENT_PATH
    });
    requireTrue(deploymentVerification.verified, "post-deployment verifier did not pass");
    evidence.deployment.verifier = {
      verified: true,
      snapshotBlockNumber: deploymentVerification.network.snapshotBlockNumber,
      snapshotBlockHash: deploymentVerification.network.snapshotBlockHash,
      transactionCount: deploymentVerification.transactions.count,
      projectCountBeforeE2E: Number(deploymentVerification.platform.projectCount)
    };
    requireEqual(
      BigInt(evidence.deployment.verifier.projectCountBeforeE2E),
      0n,
      "verifier pre-E2E project count"
    );

    const platform = await ethers.getContractAt(
      "SeedXPlatform",
      manifest.contracts.seedXPlatform,
      issuer
    );
    const multisig = await ethers.getContractAt(
      "PlatformMultisig",
      manifest.contracts.platformMultisig,
      signerA
    );
    const adapter = await ethers.getContractAt(
      "UniswapV4GraduationAdapter",
      manifest.contracts.uniswapV4GraduationAdapter,
      permissionlessCaller
    );
    const curve = await ethers.getContractAt(
      "ChunkedCurveTable",
      manifest.contracts.curveTable,
      issuer
    );

    await transferUsdG(evidence, stable, whale, issuer.address, usdG(50_000), "Fund issuer with fork USDG");
    await transferUsdG(evidence, stable, whale, nodeBuyer.address, usdG(50_000), "Fund node buyer with fork USDG");
    await transferUsdG(evidence, stable, whale, traderA.address, usdG(20_000), "Fund TraderA with fork USDG");
    await transferUsdG(evidence, stable, whale, traderB.address, usdG(20_000), "Fund TraderB with fork USDG");

    const creationFee = await platform.creationFee();
    requireEqual(creationFee, usdG(100), "creation fee");
    const revenueRecipient = await multisig.revenueRecipient();
    requireEqual(
      ethers.getAddress(revenueRecipient),
      ethers.getAddress(MAINNET_CONFIG.roles.revenueRecipient),
      "revenue recipient"
    );
    const payoutBeforeCreation = await stable.balanceOf(revenueRecipient);
    const multisigBeforeCreation = await stable.balanceOf(multisig.target);
    await sendAndRecord(
      evidence,
      "Approve SeedX project creation fee",
      stable.connect(issuer).approve(platform.target, creationFee)
    );
    const latestBeforeCreate = await ethers.provider.getBlock("latest");
    const createParams = {
      tokenName: "SeedX Robinhood Fork E2E",
      tokenSymbol: "SXRHFE2E",
      scaleTier: MAINNET_CONFIG.tier.key,
      nodeCount: 150,
      nodePrice: usdG(200),
      maxNodesPerAddress: 150,
      altToken: ethers.ZeroAddress,
      altTokenPerNode: 0,
      minSingleBuy: usdG(1),
      feeNodeBps: MAINNET_CONFIG.tier.distributionPolicy.nodeBps,
      feeIssuerBps: MAINNET_CONFIG.tier.distributionPolicy.issuerBps,
      taxNodeBps: MAINNET_CONFIG.tier.distributionPolicy.nodeBps,
      taxIssuerBps: MAINNET_CONFIG.tier.distributionPolicy.issuerBps,
      maxCreationFee: creationFee,
      expectedTierVersion: await platform.scaleTierVersion(MAINNET_CONFIG.tier.key),
      deadline: latestBeforeCreate.timestamp + 60 * 60
    };
    const creation = await sendAndRecord(
      evidence,
      "Create production-configured project",
      platform.connect(issuer).createProject(createParams)
    );
    const created = parseEvent(creation.receipt, platform, "ProjectCreated");
    const project = await ethers.getContractAt("SeedXProject", created.args.project, issuer);
    requireEqual(
      (await stable.balanceOf(revenueRecipient)) - payoutBeforeCreation,
      creationFee,
      "automatic creation-fee forwarding"
    );
    requireEqual(
      await stable.balanceOf(multisig.target),
      multisigBeforeCreation,
      "creation fee must not remain in PlatformMultisig"
    );
    evidence.coverage.creation = {
      passed: true,
      project: project.target,
      fee: creationFee.toString(),
      recipient: revenueRecipient,
      txHash: creation.receipt.hash
    };

    await sendAndRecord(
      evidence,
      "Approve full 150-node sale",
      stable.connect(nodeBuyer).approve(project.target, usdG(30_000))
    );
    const firstNodes = await sendAndRecord(
      evidence,
      "Subscribe first 100 nodes",
      project.connect(nodeBuyer).subscribeNode(100)
    );
    const finalNodes = await sendAndRecord(
      evidence,
      "Subscribe final 50 nodes",
      project.connect(nodeBuyer).subscribeNode(50)
    );
    requireEqual(await project.nodeSold(), 150n, "sold node count");
    requireEqual(await project.projectState(), 2n, "Trading state after sellout");
    requireEqual(await project.totalSupply(), token(30_000_000), "node-sale supply");
    evidence.coverage.nodeSale = {
      passed: true,
      firstTxHash: firstNodes.receipt.hash,
      selloutTxHash: finalNodes.receipt.hash,
      sold: "150",
      totalSupply: (await project.totalSupply()).toString()
    };

    for (const trader of [traderA, traderB]) {
      await sendAndRecord(
        evidence,
        `Approve SeedX trading for ${trader.address}`,
        stable.connect(trader).approve(project.target, ethers.MaxUint256)
      );
    }
    const buyA = await sendAndRecord(
      evidence,
      "TraderA bonding-curve buy",
      project.connect(traderA).buy(usdG(1_000), 0)
    );
    const buyB = await sendAndRecord(
      evidence,
      "TraderB price-moving bonding-curve buy",
      project.connect(traderB).buy(usdG(10_000), 0, { gasLimit: 12_000_000n })
    );
    const sellA = await sendAndRecord(
      evidence,
      "TraderA profitable bonding-curve sell",
      project.connect(traderA).sell(token(100_000), 0)
    );
    const buyEvent = parseEvent(buyA.receipt, project, "Buy");
    const priceMoveEvent = parseEvent(buyB.receipt, project, "Buy");
    const sellEvent = parseEvent(sellA.receipt, project, "Sell");
    const taxEvent = parseEvent(sellA.receipt, project, "ProfitTaxCharged");
    requireTrue(taxEvent.args.tax > 0n, "profitable sell did not charge profit tax");
    evidence.coverage.tradingAndTax = {
      passed: true,
      buyA: {
        cashIn: buyEvent.args.cashIn.toString(),
        tokenOut: buyEvent.args.tokenOut.toString(),
        fee: buyEvent.args.fee.toString()
      },
      buyB: {
        cashIn: priceMoveEvent.args.cashIn.toString(),
        tokenOut: priceMoveEvent.args.tokenOut.toString(),
        fee: priceMoveEvent.args.fee.toString()
      },
      sellA: {
        tokenIn: sellEvent.args.tokenIn.toString(),
        cashOut: sellEvent.args.cashOut.toString(),
        fee: sellEvent.args.fee.toString(),
        profit: taxEvent.args.profit.toString(),
        profitTax: taxEvent.args.tax.toString()
      }
    };

    const pledge = await sendAndRecord(
      evidence,
      "TraderA pledge-buy",
      project.connect(traderA).pledgeBuy(token(20_000), token(50_000), ethers.MaxUint256)
    );
    const pledged = parseEvent(pledge.receipt, project, "PledgeCreated");
    const positionBeforeUnpledge = await project.pledgePosition(traderA.address);
    requireEqual(positionBeforeUnpledge.amount, token(20_000), "pledge amount");
    const unpledge = await sendAndRecord(
      evidence,
      "TraderA partial unpledge",
      project.connect(traderA).unpledge(token(5_000))
    );
    const unpledged = parseEvent(unpledge.receipt, project, "Unpledged");
    const positionAfterUnpledge = await project.pledgePosition(traderA.address);
    requireEqual(positionAfterUnpledge.amount, token(15_000), "remaining pledge amount");
    evidence.coverage.pledge = {
      passed: true,
      pledgedToken: pledged.args.pledgedToken.toString(),
      boughtToken: pledged.args.boughtToken.toString(),
      borrowed: pledged.args.borrowed.toString(),
      userPay: pledged.args.userPay.toString(),
      unpledgedToken: unpledged.args.tokenAmount.toString(),
      unpledgeCost: unpledged.args.unlockCost.toString(),
      remainingPledge: positionAfterUnpledge.amount.toString()
    };

    const nodeUnit = await project.nodeTokenUnit();
    const lock = await sendAndRecord(
      evidence,
      "TraderB lock one post-sale node",
      project.connect(traderB).lockNode(nodeUnit)
    );
    const locked = parseEvent(lock.receipt, project, "NodeLocked");
    const lockedInfo = await project.nodes(traderB.address);
    requireEqual(locked.args.amount, nodeUnit, "lockNode event amount");
    requireEqual(lockedInfo.totalLocked, nodeUnit, "lockNode stored amount");
    requireTrue(!lockedInfo.isPresaleNode, "post-sale locked node marked as presale");
    evidence.coverage.lockNode = {
      passed: true,
      user: traderB.address,
      amount: nodeUnit.toString(),
      txHash: lock.receipt.hash
    };

    const accidentalAmount = usdG(7);
    await transferUsdG(
      evidence,
      stable,
      whale,
      multisig.target,
      accidentalAmount,
      "Simulate accidental USDG transfer to PlatformMultisig"
    );
    const platformFees = await project.claimableFees(multisig.target);
    const platformTaxes = await project.claimableTaxes(multisig.target);
    requireTrue(platformFees > 0n, "platform fee claimable is zero");
    requireTrue(platformTaxes > 0n, "platform tax claimable is zero");
    const recipientBeforeClaims = await stable.balanceOf(revenueRecipient);
    const claims = [{ project: project.target, claimFees: true, claimTaxes: true }];
    const claimData = multisig.interface.encodeFunctionData(
      "batchClaimPlatformRevenue",
      [claims]
    );
    const platformClaim = await multisigCall({
      evidence,
      multisig,
      submitter: signerA,
      approver: signerB,
      target: multisig.target,
      data: claimData,
      label: "Claim and forward platform trading revenue"
    });
    requireEqual(
      (await stable.balanceOf(revenueRecipient)) - recipientBeforeClaims,
      platformFees + platformTaxes,
      "platform fee and tax forwarding"
    );
    requireEqual(
      await stable.balanceOf(multisig.target),
      accidentalAmount,
      "accidental Multisig balance isolation"
    );
    requireEqual(await project.claimableFees(multisig.target), 0n, "platform fees after claim");
    requireEqual(await project.claimableTaxes(multisig.target), 0n, "platform taxes after claim");
    evidence.coverage.platformRevenue = {
      passed: true,
      creationFeeForwarded: creationFee.toString(),
      tradingFeesForwarded: platformFees.toString(),
      tradingTaxesForwarded: platformTaxes.toString(),
      accidentalBalancePreserved: accidentalAmount.toString(),
      multisig: platformClaim
    };
    const recipientBeforeAccidentalRecovery = await stable.balanceOf(revenueRecipient);
    const recoveryData = stable.interface.encodeFunctionData("transfer", [
      revenueRecipient,
      accidentalAmount
    ]);
    const accidentalRecovery = await multisigCall({
      evidence,
      multisig,
      submitter: signerA,
      approver: signerB,
      target: stable.target,
      data: recoveryData,
      label: "Recover accidentally transferred USDG"
    });
    requireEqual(
      await stable.balanceOf(multisig.target),
      0n,
      "PlatformMultisig balance after accidental-token recovery"
    );
    requireEqual(
      (await stable.balanceOf(revenueRecipient)) - recipientBeforeAccidentalRecovery,
      accidentalAmount,
      "accidental-token recovery recipient delta"
    );
    evidence.coverage.accidentalTokenRecovery = {
      passed: true,
      token: stable.target,
      recoveredAmount: accidentalAmount.toString(),
      recipient: revenueRecipient,
      multisigBalanceAfter: "0",
      multisig: accidentalRecovery
    };

    evidence.coverage.issuerRevenue = {
      fees: await claimIfPositive(
        evidence,
        project,
        issuer,
        "claimFees",
        "Issuer claims trading fees"
      ),
      taxes: await claimIfPositive(
        evidence,
        project,
        issuer,
        "claimTaxes",
        "Issuer claims trading taxes"
      )
    };
    evidence.coverage.nodeRevenue = {
      fees: await claimIfPositive(
        evidence,
        project,
        nodeBuyer,
        "claimFees",
        "Presale node owner claims trading fees"
      ),
      taxes: await claimIfPositive(
        evidence,
        project,
        nodeBuyer,
        "claimTaxes",
        "Presale node owner claims trading taxes"
      )
    };
    requireTrue(
      BigInt(evidence.coverage.issuerRevenue.fees.claimed) > 0n &&
        BigInt(evidence.coverage.issuerRevenue.taxes.claimed) > 0n &&
        BigInt(evidence.coverage.nodeRevenue.fees.claimed) > 0n &&
        BigInt(evidence.coverage.nodeRevenue.taxes.claimed) > 0n,
      "issuer or node fee/tax claim was not exercised"
    );

    const proposal = await sendAndRecord(
      evidence,
      "Create ratchet-threshold governance proposal",
      project.connect(nodeBuyer).createProposal(12, 240)
    );
    const proposalEvent = parseEvent(proposal.receipt, project, "ProposalCreated");
    const proposalId = proposalEvent.args.proposalId;
    await sendAndRecord(
      evidence,
      "Presale node owner votes yes",
      project.connect(nodeBuyer).vote(proposalId, true)
    );
    await sendAndRecord(
      evidence,
      "Post-sale locked node votes yes",
      project.connect(traderB).vote(proposalId, true)
    );
    const voteEnd = Number((await project.proposals(proposalId)).voteEndTime);
    await jumpTo(evidence, "Governance 7-day voting period", voteEnd + 1);
    await sendAndRecord(
      evidence,
      "Tally governance proposal",
      project.connect(permissionlessCaller).tallyVotes(proposalId)
    );
    const queued = await project.proposals(proposalId);
    requireTrue(queued.queuedTime > 0n, "governance proposal did not pass");
    await jumpTo(
      evidence,
      "Governance 24-hour timelock",
      Number(queued.queuedTime) + MAINNET_CONFIG.tier.timing.governanceTimelock + 1
    );
    await sendAndRecord(
      evidence,
      "Execute governance proposal",
      project.connect(permissionlessCaller).executeProposal(proposalId)
    );
    requireEqual(await project.ratchetThresholdBps(), 240n, "governance result");
    evidence.coverage.governance = {
      passed: true,
      proposalId: proposalId.toString(),
      paramId: 12,
      previousValue: "200",
      newValue: "240",
      votingPeriod: MAINNET_CONFIG.tier.timing.governanceVotingPeriod,
      timelock: MAINNET_CONFIG.tier.timing.governanceTimelock
    };

    const presaleLockStart = Number(await project.presaleLockStart());
    await jumpTo(
      evidence,
      "Pass 30-day vesting cliff",
      presaleLockStart + MAINNET_CONFIG.tier.timing.nodeVestingCliffDuration + DAY
    );
    const claimableUnlocked = await project.claimableUnlocked(nodeBuyer.address);
    requireTrue(claimableUnlocked > 0n, "node vesting claimable is zero after cliff");
    const nodeTokenBeforeClaim = await project.balanceOf(nodeBuyer.address);
    const unlocked = await sendAndRecord(
      evidence,
      "Claim vested presale node tokens",
      project.connect(nodeBuyer).claimUnlocked()
    );
    const unlockedEvent = parseEvent(unlocked.receipt, project, "UnlockedClaimed");
    requireTrue(
      unlockedEvent.args.tokenAmount >= claimableUnlocked,
      "vesting claim event is below the immediately preceding view quote"
    );
    requireEqual(
      (await project.balanceOf(nodeBuyer.address)) - nodeTokenBeforeClaim,
      unlockedEvent.args.tokenAmount,
      "vesting token delta"
    );
    evidence.coverage.vesting = {
      passed: true,
      cliff: MAINNET_CONFIG.tier.timing.nodeVestingCliffDuration,
      total: MAINNET_CONFIG.tier.timing.nodeVestingTotalDuration,
      quotedBeforeTransaction: claimableUnlocked.toString(),
      claimed: unlockedEvent.args.tokenAmount.toString(),
      txHash: unlocked.receipt.hash
    };

    const lastVolumeBlock = await ethers.provider.getBlock(pledge.receipt.blockNumber);
    const tradingStartedAt = Number(await project.tradingStartedAt());
    const graduationEligibleAt = Math.max(
      tradingStartedAt + MAINNET_CONFIG.tier.timing.graduationMinTradingDuration + 1,
      lastVolumeBlock.timestamp + MAINNET_CONFIG.tier.timing.graduationVolumeWindow + 1
    );
    await jumpTo(
      evidence,
      "Graduation 180-day trading and 30-day volume-window eligibility",
      graduationEligibleAt
    );
    const graduationTrigger = await sendAndRecord(
      evidence,
      "Issuer triggers graduation",
      project.connect(issuer).triggerGraduation()
    );
    const announced = parseEvent(graduationTrigger.receipt, project, "GraduationAnnounced");
    requireEqual(await project.projectState(), 3n, "Graduating state");
    requireTrue(
      announced.args.turnoverRate <
        BigInt(MAINNET_CONFIG.tier.timing.graduationTurnoverThresholdBps),
      "graduation turnover threshold"
    );
    await jumpTo(
      evidence,
      "Graduation 7-day notice",
      Number(announced.args.executableAt) + 1
    );

    const preGraduation = {
      reserveCash: await project.reserveCash(),
      floorPool: await project.floorPool(),
      totalSupply: await project.totalSupply(),
      supplyUser: await project.supplyUserTotal(),
      supplyNode: await project.supplyNode(),
      supplyPledged: await project.supplyPledged(),
      totalPledgeDebt: await project.totalPledgeDebt(),
      price: await project.currentPrice()
    };
    requireTrue(preGraduation.supplyPledged > 0n, "graduation pledge-burn path not staged");
    const graduation = await sendAndRecord(
      evidence,
      "Permissionless official Uniswap v4 graduation",
      project.connect(permissionlessCaller).executeGraduation({ gasLimit: 12_000_000n })
    );
    const graduationEvent = parseEvent(graduation.receipt, project, "GraduationExecuted");
    requireEqual(await project.projectState(), 4n, "Graduated state");
    requireEqual(graduationEvent.args.migratedCash, preGraduation.reserveCash, "migrated cash");
    requireEqual(graduationEvent.args.graduationPrice, preGraduation.price, "graduation price");
    requireEqual(graduationEvent.args.pledgedBurned, preGraduation.supplyPledged, "pledged burn");
    requireEqual(await project.reserveCash(), 0n, "graduated reserveCash");
    requireEqual(await project.floorPool(), 0n, "graduated floorPool");
    requireEqual(await project.supplyPledged(), 0n, "graduated supplyPledged");
    requireEqual(await project.totalPledgeDebt(), 0n, "graduated pledge debt");

    await jumpTo(
      evidence,
      "Reach 365-day full presale-node vesting",
      presaleLockStart + MAINNET_CONFIG.tier.timing.nodeVestingTotalDuration + 1
    );
    const finalVestingClaimable = await project.claimableUnlocked(nodeBuyer.address);
    requireTrue(finalVestingClaimable > 0n, "final node vesting tranche is zero");
    const fullUnlock = await sendAndRecord(
      evidence,
      "Claim all remaining presale node tokens",
      project.connect(nodeBuyer).claimUnlocked()
    );
    const fullUnlockEvent = parseEvent(fullUnlock.receipt, project, "UnlockedClaimed");
    const finalNodeInfo = await project.nodes(nodeBuyer.address);
    requireEqual(
      fullUnlockEvent.args.tokenAmount,
      finalVestingClaimable,
      "final vesting claim event"
    );
    requireEqual(
      finalNodeInfo.claimed,
      finalNodeInfo.totalLocked,
      "fully vested node claimed amount"
    );
    requireEqual(
      await project.claimableUnlocked(nodeBuyer.address),
      0n,
      "fully vested node residual claimable"
    );
    evidence.coverage.vesting.fullUnlock = {
      atTotalDuration: MAINNET_CONFIG.tier.timing.nodeVestingTotalDuration,
      claimed: finalVestingClaimable.toString(),
      totalLocked: finalNodeInfo.totalLocked.toString(),
      totalClaimed: finalNodeInfo.claimed.toString(),
      claimableAfter: "0",
      txHash: fullUnlock.receipt.hash
    };

    const poolId = await project.graduatedPoolId();
    const hook = await project.graduationHookOrLock();
    const key = poolKey(project.target, stable.target, hook);
    requireEqual(poolIdFor(key), poolId, "official v4 poolId");
    requireEqual(BigInt(hook) & HOOK_MASK, HOOK_FLAGS, "SeedX hook flags");
    const adapterPosition = await adapter.positions(poolId);
    const positionManager = new ethers.Contract(
      MAINNET_CONFIG.dependencies.positionManager.address,
      POSITION_MANAGER_ABI,
      ethers.provider
    );
    const nftOwner = await positionManager.ownerOf(adapterPosition.tokenId);
    const nftLiquidity = await positionManager.getPositionLiquidity(adapterPosition.tokenId);
    requireEqual(
      ethers.getAddress(nftOwner),
      ethers.getAddress(adapter.target),
      "protocol position owner"
    );
    requireTrue(nftLiquidity > 0n, "official v4 protocol position has no liquidity");
    evidence.coverage.graduation = {
      passed: true,
      minimumTradingDuration: MAINNET_CONFIG.tier.timing.graduationMinTradingDuration,
      notice: MAINNET_CONFIG.tier.timing.graduationNotice,
      volumeWindow: MAINNET_CONFIG.tier.timing.graduationVolumeWindow,
      turnoverRate: announced.args.turnoverRate.toString(),
      poolId,
      hook,
      tokenId: adapterPosition.tokenId.toString(),
      nftOwner,
      nftLiquidity: nftLiquidity.toString(),
      migratedCash: graduationEvent.args.migratedCash.toString(),
      graduationPrice: graduationEvent.args.graduationPrice.toString(),
      pledgedBurned: graduationEvent.args.pledgedBurned.toString(),
      txHash: graduation.receipt.hash
    };

    const permit2 = new ethers.Contract(
      MAINNET_CONFIG.dependencies.permit2.address,
      PERMIT2_ABI,
      ethers.provider
    );
    const quoter = new ethers.Contract(
      MAINNET_CONFIG.dependencies.quoter.address,
      QUOTER_ABI,
      ethers.provider
    );
    const router = new ethers.Contract(
      MAINNET_CONFIG.dependencies.universalRouter.address,
      UNIVERSAL_ROUTER_ABI,
      ethers.provider
    );
    const stateView = new ethers.Contract(
      MAINNET_CONFIG.dependencies.stateView.address,
      STATE_VIEW_ABI,
      ethers.provider
    );
    const traderBTokenBalance = await project.balanceOf(traderB.address);
    // Keep the route bounded while exercising the Robinhood Universal Router
    // v2.1.1 encoding in both directions.
    const tokenInput = traderBTokenBalance / 2n < token(1_000)
      ? traderBTokenBalance / 2n
      : token(1_000);
    requireTrue(tokenInput > 0n, "TraderB has no project token for v4 swap");
    const tokenToStable = await exactInputSwap({
      evidence,
      label: "Official v4 project token to USDG swap",
      signer: traderB,
      tokenIn: project,
      tokenOut: stable,
      key,
      amountIn: tokenInput,
      quoter,
      permit2,
      router
    });
    const stableInput = BigInt(tokenToStable.actualOutput) / 2n;
    requireTrue(stableInput > 0n, "token-to-USDG swap returned too little for reverse swap");
    const stableToToken = await exactInputSwap({
      evidence,
      label: "Official v4 USDG to project token swap",
      signer: traderB,
      tokenIn: stable,
      tokenOut: project,
      key,
      amountIn: stableInput,
      quoter,
      permit2,
      router
    });
    const slot0 = await stateView.getSlot0(poolId);
    const activeLiquidity = await stateView.getLiquidity(poolId);
    requireTrue(slot0.sqrtPriceX96 > 0n, "official v4 pool was not initialized");
    evidence.coverage.uniswapV4Swaps = {
      passed: true,
      tokenToStable,
      stableToToken,
      slot0: {
        sqrtPriceX96: slot0.sqrtPriceX96.toString(),
        tick: Number(slot0.tick),
        protocolFee: Number(slot0.protocolFee),
        lpFee: Number(slot0.lpFee),
        activeLiquidity: activeLiquidity.toString()
      }
    };

    const beforeLpDistribution = {
      totalSupply: await project.totalSupply(),
      issuerClaimable: await project.claimableFees(issuer.address),
      nodeClaimable: await project.claimableFees(nodeBuyer.address),
      platformClaimable: await project.claimableFees(multisig.target)
    };
    const collect = await sendAndRecord(
      evidence,
      "Collect and distribute official v4 LP fees",
      project.connect(permissionlessCaller).collectAndDistribute()
    );
    const distributed = parseEvent(collect.receipt, project, "LPFeeDistributed");
    requireTrue(
      distributed.args.distributedUsdt > 0n || distributed.args.burnedTokens > 0n,
      "v4 swaps produced no collectible LP fees"
    );
    requireEqual(
      distributed.args.nodePart + distributed.args.creatorPart + distributed.args.platformPart,
      distributed.args.distributedUsdt,
      "LP stable fee split"
    );
    requireEqual(
      beforeLpDistribution.totalSupply - (await project.totalSupply()),
      distributed.args.burnedTokens,
      "LP project-token fee burn"
    );

    const lpNodeClaim = await claimIfPositive(
      evidence,
      project,
      traderB,
      "claimFees",
      "Post-sale locked node owner claims LP fees"
    );
    const lpIssuerClaim = await claimIfPositive(
      evidence,
      project,
      issuer,
      "claimFees",
      "Issuer claims LP fees"
    );
    const lpPlatformFees = await project.claimableFees(multisig.target);
    requireTrue(lpPlatformFees > 0n, "platform LP fee claimable is zero");
    const recipientBeforeLpClaim = await stable.balanceOf(revenueRecipient);
    const lpClaimData = multisig.interface.encodeFunctionData(
      "batchClaimPlatformRevenue",
      [[{ project: project.target, claimFees: true, claimTaxes: false }]]
    );
    const lpPlatformClaim = await multisigCall({
      evidence,
      multisig,
      submitter: signerA,
      approver: signerB,
      target: multisig.target,
      data: lpClaimData,
      label: "Claim and forward platform LP revenue"
    });
    requireEqual(
      (await stable.balanceOf(revenueRecipient)) - recipientBeforeLpClaim,
      lpPlatformFees,
      "platform LP fee forwarding"
    );
    requireEqual(
      await stable.balanceOf(multisig.target),
      0n,
      "PlatformMultisig balance after LP claim"
    );
    evidence.coverage.lpFeeDistribution = {
      passed: true,
      burnedTokens: distributed.args.burnedTokens.toString(),
      distributedUsdG: distributed.args.distributedUsdt.toString(),
      nodePart: distributed.args.nodePart.toString(),
      creatorPart: distributed.args.creatorPart.toString(),
      platformPart: distributed.args.platformPart.toString(),
      nodeClaim: lpNodeClaim,
      issuerClaim: lpIssuerClaim,
      platformForwarded: lpPlatformFees.toString(),
      platformMultisig: lpPlatformClaim,
      multisigBalanceAfter: "0"
    };

    const finalSupply = await project.totalSupply();
    const classifiedSupply =
      (await project.supplyUserTotal()) +
      (await project.supplyNode()) +
      (await project.supplyPledged());
    requireEqual(finalSupply, classifiedSupply, "final supply classification");
    requireEqual(await project.projectState(), 4n, "final project state");
    evidence.invariants = {
      finalProjectState: "Graduated",
      reserveCash: (await project.reserveCash()).toString(),
      floorPool: (await project.floorPool()).toString(),
      totalPledgeDebt: (await project.totalPledgeDebt()).toString(),
      supplyPledged: (await project.supplyPledged()).toString(),
      totalSupply: finalSupply.toString(),
      classifiedSupply: classifiedSupply.toString(),
      platformMultisigUsdG: (await stable.balanceOf(multisig.target)).toString(),
      platformRevenueRecipient: revenueRecipient,
      platformClaimableFees: (await project.claimableFees(multisig.target)).toString(),
      platformClaimableTaxes: (await project.claimableTaxes(multisig.target)).toString()
    };
    evidence.coverage.pointsAndThreeLevelTeam = {
      status: "not-applicable-to-contract-layer",
      passed: null,
      reason:
        "SeedX Solidity contracts expose no points, referral, inviter, or team state or entrypoint. This requires separate backend/frontend multi-account acceptance and cannot be truthfully represented as an on-chain fork test."
    };
    requireEqual(BigInt(evidence.invariants.reserveCash), 0n, "final reserveCash");
    requireEqual(BigInt(evidence.invariants.floorPool), 0n, "final floorPool");
    requireEqual(BigInt(evidence.invariants.totalPledgeDebt), 0n, "final pledge debt");
    requireEqual(BigInt(evidence.invariants.supplyPledged), 0n, "final pledged supply");
    requireEqual(BigInt(evidence.invariants.platformMultisigUsdG), 0n, "final Multisig USDG");
    requireEqual(BigInt(evidence.invariants.platformClaimableFees), 0n, "final platform fees");
    requireEqual(BigInt(evidence.invariants.platformClaimableTaxes), 0n, "final platform taxes");

    evidence.status = "passed";
    evidence.completedAt = new Date().toISOString();
    evidence.totalGasUsed = (
      BigInt(evidence.deployment.gas.totalGasUsed) +
      BigInt(evidence.totalLifecycleGasUsed)
    ).toString();
    writeForkReport(REPORT_PATH, evidence);
    console.log(
      JSON.stringify(
        {
          passed: true,
          forkBlockNumber: evidence.network.forkBlockNumber,
          project: project.target,
          poolId,
          deploymentTransactions: evidence.deployment.gas.transactionCount,
          lifecycleTransactions: evidence.transactions.length,
          totalGasUsed: evidence.totalGasUsed,
          report: REPORT_PATH
        },
        null,
        2
      )
    );
    return evidence;
  } catch (error) {
    evidence.status = "failed";
    evidence.completedAt = new Date().toISOString();
    evidence.failure = sanitizeError(error);
    writeForkReport(REPORT_PATH, evidence);
    throw error;
  }
}

module.exports = { main };

if (require.main === module) {
  main().catch((error) => {
    console.error(sanitizeError(error));
    process.exitCode = 1;
  });
}
