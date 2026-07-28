const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { computeSourceBundleHash } = require("./lib/source-bundle");

const { ethers } = hre;
const ROOT = path.join(__dirname, "..");
const DEPLOYMENT_PATH = path.join(ROOT, "deployments", "bsc-testnet.json");
const CREDENTIAL_PATH = path.join(ROOT, "BSC测试网部署.md");
const BSC_TESTNET_CHAIN_ID = 97n;
const WAD = 10n ** 18n;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function normalizePrivateKey(privateKey) {
  return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
}

function readCredential(label) {
  const content = fs.readFileSync(CREDENTIAL_PATH, "utf8");
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = content.match(
    new RegExp(`${escaped}[\\s\\S]*?地址：([^\\s]+)[\\s\\S]*?私钥：([^\\s]+)`)
  );
  assert(match, `Missing ${label} in ${CREDENTIAL_PATH}`);
  return {
    address: ethers.getAddress(match[1]),
    privateKey: normalizePrivateKey(match[2])
  };
}

function transactionEvidence(receipt) {
  assert(receipt.status === 1, `Transaction reverted: ${receipt.hash}`);
  return {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
}

async function sendAndWait(label, transactionPromise) {
  const transaction = await transactionPromise;
  console.log(`${label} submitted: ${transaction.hash}`);
  const receipt = await transaction.wait(1);
  const evidence = transactionEvidence(receipt);
  console.log(`${label} confirmed: ${evidence.txHash} gas=${evidence.gasUsed}`);
  return evidence;
}

async function claimSnapshot(project, stableToken, account) {
  const [
    stableBalance,
    directFees,
    directTaxes,
    nodeFees,
    nodeTaxes,
    node,
    nodeFeeDebt,
    nodeTaxDebt,
    accFeePerNode,
    accTaxPerNode
  ] = await Promise.all([
    stableToken.balanceOf(account),
    project.claimableFees(account),
    project.claimableTaxes(account),
    project.claimableNodeFees(account),
    project.claimableNodeTaxes(account),
    project.nodes(account),
    project.nodeFeeDebt(account),
    project.nodeTaxDebt(account),
    project.accFeePerNode(),
    project.accTaxPerNode()
  ]);

  const unreleasedNode = node.totalLocked > node.claimed ? node.totalLocked - node.claimed : 0n;
  const accruedNodeFees = unreleasedNode * accFeePerNode / WAD;
  const accruedNodeTaxes = unreleasedNode * accTaxPerNode / WAD;
  const pendingNodeFees = accruedNodeFees > nodeFeeDebt ? accruedNodeFees - nodeFeeDebt : 0n;
  const pendingNodeTaxes = accruedNodeTaxes > nodeTaxDebt ? accruedNodeTaxes - nodeTaxDebt : 0n;

  return {
    stableBalance,
    directFees,
    directTaxes,
    nodeFees,
    nodeTaxes,
    pendingNodeFees,
    pendingNodeTaxes,
    totalFees: directFees + nodeFees + pendingNodeFees,
    totalTaxes: directTaxes + nodeTaxes + pendingNodeTaxes
  };
}

function serializableSnapshot(snapshot) {
  return Object.fromEntries(
    Object.entries(snapshot).map(([key, value]) => [key, value.toString()])
  );
}

async function assertDirectClaimsAvailable(project, signer, label) {
  for (const method of ["claimFees", "claimTaxes"]) {
    try {
      await project.connect(signer)[method].staticCall();
    } catch (error) {
      throw new Error(
        `${label} ${method} preflight failed: ${error.shortMessage || error.message}`
      );
    }
  }
}

async function directClaim(project, stableToken, signer, kind, gasPrice) {
  const method = kind === "fees" ? "claimFees" : "claimTaxes";
  const totalKey = kind === "fees" ? "totalFees" : "totalTaxes";
  const account = signer.address;
  const before = await claimSnapshot(project, stableToken, account);
  const expectedAmount = before[totalKey];
  assert(expectedAmount > 0n, `${account} has no ${kind} to claim`);

  const gas = await project.connect(signer)[method].estimateGas();
  const transaction = await sendAndWait(
    `${account} ${method}`,
    project.connect(signer)[method]({ gasPrice, gasLimit: gas * 13n / 10n })
  );
  const after = await claimSnapshot(project, stableToken, account);
  assert(after[totalKey] === 0n, `${account} ${kind} claimable amount was not cleared`);
  assert(
    after.stableBalance - before.stableBalance === expectedAmount,
    `${account} ${kind} stable-token balance delta mismatch`
  );

  return {
    expectedAmount: expectedAmount.toString(),
    before: serializableSnapshot(before),
    after: serializableSnapshot(after),
    transaction
  };
}

async function multisigClaim(
  project,
  stableToken,
  multisig,
  owner,
  userA,
  kind,
  gasPrice
) {
  const method = kind === "fees" ? "claimFees" : "claimTaxes";
  const totalKey = kind === "fees" ? "totalFees" : "totalTaxes";
  const multisigAddress = await multisig.getAddress();
  const projectAddress = await project.getAddress();
  const data = project.interface.encodeFunctionData(method);
  const before = await claimSnapshot(project, stableToken, multisigAddress);
  const expectedAmount = before[totalKey];
  assert(expectedAmount > 0n, `PlatformMultisig has no ${kind} to claim`);

  const transactionId = await multisig.transactionCount();
  const submitGas = await multisig.connect(owner).submit.estimateGas(projectAddress, 0, data);
  const submit = await sendAndWait(
    `PlatformMultisig submit ${method}`,
    multisig.connect(owner).submit(projectAddress, 0, data, {
      gasPrice,
      gasLimit: submitGas * 13n / 10n
    })
  );

  const pending = await multisig.transactions(transactionId);
  assert(ethers.getAddress(pending.target) === ethers.getAddress(projectAddress), "Multisig target mismatch");
  assert(pending.value === 0n, "Multisig claim value must be zero");
  assert(pending.data === data, "Multisig claim calldata mismatch");
  assert(pending.approvalCount === 1n, "Multisig submit approval count mismatch");
  assert(!pending.executed, "Multisig claim executed before reaching threshold");
  assert(await multisig.approvedBy(transactionId, owner.address), "Owner approval missing");

  const approveGas = await multisig.connect(userA).approve.estimateGas(transactionId);
  const approve = await sendAndWait(
    `PlatformMultisig approve ${method}`,
    multisig.connect(userA).approve(transactionId, {
      gasPrice,
      gasLimit: approveGas * 13n / 10n
    })
  );

  const executed = await multisig.transactions(transactionId);
  assert(executed.executed, "Multisig transaction was not executed");
  assert(executed.approvalCount === 2n, "Multisig executed with unexpected approval count");
  assert(await multisig.approvedBy(transactionId, userA.address), "UserA approval missing");

  const after = await claimSnapshot(project, stableToken, multisigAddress);
  assert(after[totalKey] === 0n, `PlatformMultisig ${kind} claimable amount was not cleared`);
  assert(
    after.stableBalance - before.stableBalance === expectedAmount,
    `PlatformMultisig ${kind} stable-token balance delta mismatch`
  );

  return {
    transactionId: transactionId.toString(),
    expectedAmount: expectedAmount.toString(),
    before: serializableSnapshot(before),
    after: serializableSnapshot(after),
    submit,
    approve,
    executed: true
  };
}

async function topUpNodeGasIfNeeded(provider, owner, node, gasPrice) {
  const balanceBefore = await provider.getBalance(node.address);
  const targetBalance = ethers.parseEther("0.01");
  if (balanceBefore >= targetBalance) {
    return {
      required: false,
      balanceBefore: balanceBefore.toString(),
      balanceAfter: balanceBefore.toString()
    };
  }

  const amount = targetBalance - balanceBefore;
  const transaction = await sendAndWait(
    `Top up node gas ${node.address}`,
    owner.sendTransaction({
      to: node.address,
      value: amount,
      gasPrice,
      gasLimit: 21_000n
    })
  );
  const balanceAfter = await provider.getBalance(node.address);
  assert(balanceAfter >= targetBalance, "Node gas top-up balance mismatch");
  return {
    required: true,
    amount: amount.toString(),
    balanceBefore: balanceBefore.toString(),
    balanceAfter: balanceAfter.toString(),
    transaction
  };
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  assert(deployment.network?.chainId === 97, "Deployment file is not for BSC testnet");
  assert(
    deployment.build?.sourceBundleHash === computeSourceBundleHash(ROOT),
    "Local source does not match deployments/bsc-testnet.json"
  );

  const provider = new ethers.JsonRpcProvider(
    process.env.BSC_TESTNET_RPC || deployment.network.rpc,
    undefined,
    { batchMaxCount: 1 }
  );
  const network = await provider.getNetwork();
  assert(network.chainId === BSC_TESTNET_CHAIN_ID, `Unexpected chain id ${network.chainId}`);

  const projectAddress = ethers.getAddress(deployment.contracts.demoProjectSDXT);
  const multisigAddress = ethers.getAddress(deployment.contracts.platformMultisig);
  const stableTokenAddress = ethers.getAddress(deployment.contracts.usdtTest);
  const implementationAddress = ethers.getAddress(deployment.contracts.seedXProjectImplementation);
  const nodeEvidencePath = path.join(
    ROOT,
    "deployments",
    `node-sale-fill-${projectAddress.toLowerCase()}.json`
  );
  assert(fs.existsSync(nodeEvidencePath), `Missing node-sale evidence for ${projectAddress}`);
  const nodeEvidence = JSON.parse(fs.readFileSync(nodeEvidencePath, "utf8"));
  assert(nodeEvidence.network?.chainId === 97, "Node-sale evidence is not for BSC testnet");
  assert(
    ethers.getAddress(nodeEvidence.project) === projectAddress,
    "Node-sale evidence project mismatch"
  );
  assert(
    ethers.getAddress(nodeEvidence.stableToken) === stableTokenAddress,
    "Node-sale evidence stable-token mismatch"
  );
  assert(nodeEvidence.after?.state === "Trading", "Node-sale evidence did not reach Trading");
  assert(nodeEvidence.accounts?.length > 0, "Node-sale evidence has no node wallet");

  const ownerCredential = readCredential("合约部署Owner");
  const userACredential = readCredential("UserA");
  const owner = new ethers.Wallet(ownerCredential.privateKey, provider);
  const userA = new ethers.Wallet(userACredential.privateKey, provider);
  const nodeRecord = nodeEvidence.accounts[0];
  const node = new ethers.Wallet(normalizePrivateKey(nodeRecord.privateKey), provider);
  assert(owner.address === ownerCredential.address, "Owner private key does not match address");
  assert(userA.address === userACredential.address, "UserA private key does not match address");
  assert(node.address === ethers.getAddress(nodeRecord.address), "Node private key does not match evidence");
  assert(
    owner.address === ethers.getAddress(deployment.deployer.owner),
    "Owner does not match deployment"
  );
  const expectedUserA = deployment.testAccounts.find((account) => account.label === "UserA");
  assert(expectedUserA && userA.address === ethers.getAddress(expectedUserA.address), "UserA does not match deployment");

  const cloneRuntime = (await provider.getCode(projectAddress)).toLowerCase();
  const expectedCloneRuntime =
    `0x363d3d373d3d3d363d73${implementationAddress.slice(2).toLowerCase()}5af43d82803e903d91602b57fd5bf3`;
  assert(cloneRuntime === expectedCloneRuntime, "Project clone does not match deployed implementation");
  assert(await provider.getCode(multisigAddress) !== "0x", "PlatformMultisig has no code");

  const project = await ethers.getContractAt("SeedXProject", projectAddress, provider);
  const stableToken = await ethers.getContractAt("IERC20", stableTokenAddress, provider);
  const multisig = await ethers.getContractAt("PlatformMultisig", multisigAddress, provider);
  const [state, issuer, platformPayout, projectStable, threshold, signers, nodeInfo] = await Promise.all([
    project.projectState(),
    project.issuer(),
    project.platformPayout(),
    project.stableToken(),
    multisig.threshold(),
    multisig.getSigners(),
    project.nodes(node.address)
  ]);
  assert(state === 2n, `Project is not Trading: state=${state}`);
  assert(ethers.getAddress(issuer) === owner.address, "Project issuer does not match Owner");
  assert(ethers.getAddress(platformPayout) === multisigAddress, "Project platformPayout mismatch");
  assert(ethers.getAddress(projectStable) === stableTokenAddress, "Project stable token mismatch");
  assert(threshold === 2n && signers.length === 3, "PlatformMultisig is not 2-of-3");
  assert(await multisig.isSigner(owner.address), "Owner is not a multisig signer");
  assert(await multisig.isSigner(userA.address), "UserA is not a multisig signer");
  assert(nodeInfo.totalLocked > nodeInfo.claimed, "Evidence wallet has no unreleased node position");

  await assertDirectClaimsAvailable(project, owner, "Owner/issuer");
  await assertDirectClaimsAvailable(project, node, "Node wallet");
  for (const method of ["claimFees", "claimTaxes"]) {
    await provider.call({
      from: multisigAddress,
      to: projectAddress,
      data: project.interface.encodeFunctionData(method)
    });
  }

  const [ownerBefore, nodeBefore, platformBefore] = await Promise.all([
    claimSnapshot(project, stableToken, owner.address),
    claimSnapshot(project, stableToken, node.address),
    claimSnapshot(project, stableToken, multisigAddress)
  ]);
  for (const [label, snapshot] of [
    ["Owner/issuer", ownerBefore],
    ["Node wallet", nodeBefore],
    ["PlatformMultisig", platformBefore]
  ]) {
    assert(snapshot.totalFees > 0n, `${label} has no fees to claim`);
    assert(snapshot.totalTaxes > 0n, `${label} has no taxes to claim`);
  }

  const feeData = await provider.getFeeData();
  const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
  const evidence = {
    verifiedAt: new Date().toISOString(),
    network: { name: "BSC Testnet", chainId: 97 },
    sourceBundleHash: deployment.build.sourceBundleHash,
    project: projectAddress,
    stableToken: stableTokenAddress,
    issuer: owner.address,
    node: node.address,
    platformMultisig: multisigAddress,
    preflight: {
      projectState: "Trading",
      owner: serializableSnapshot(ownerBefore),
      node: serializableSnapshot(nodeBefore),
      platform: serializableSnapshot(platformBefore)
    },
    transactions: {}
  };

  evidence.transactions.owner = {
    claimFees: await directClaim(project, stableToken, owner, "fees", gasPrice),
    claimTaxes: await directClaim(project, stableToken, owner, "taxes", gasPrice)
  };
  evidence.transactions.nodeGasTopUp = await topUpNodeGasIfNeeded(provider, owner, node, gasPrice);
  evidence.transactions.node = {
    claimFees: await directClaim(project, stableToken, node, "fees", gasPrice),
    claimTaxes: await directClaim(project, stableToken, node, "taxes", gasPrice)
  };
  evidence.transactions.platform = {
    claimFees: await multisigClaim(
      project,
      stableToken,
      multisig,
      owner,
      userA,
      "fees",
      gasPrice
    ),
    claimTaxes: await multisigClaim(
      project,
      stableToken,
      multisig,
      owner,
      userA,
      "taxes",
      gasPrice
    )
  };

  const finalNode = await claimSnapshot(project, stableToken, node.address);
  assert(finalNode.directFees === 0n && finalNode.nodeFees === 0n && finalNode.pendingNodeFees === 0n, "Node fee mappings were not cleared");
  assert(finalNode.directTaxes === 0n && finalNode.nodeTaxes === 0n && finalNode.pendingNodeTaxes === 0n, "Node tax mappings were not cleared");

  const outputPath = path.join(
    ROOT,
    "deployments",
    `claims-multisig-test-${projectAddress.toLowerCase()}.json`
  );
  const serializedEvidence = JSON.stringify(evidence, null, 2);
  assert(!/\"(?:privateKey|mnemonic)\"\s*:/i.test(serializedEvidence), "Evidence contains credentials");
  fs.writeFileSync(outputPath, `${serializedEvidence}\n`);
  console.log(`Evidence written: ${outputPath}`);
  console.log("Issuer, node, and PlatformMultisig fee/tax claims passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
