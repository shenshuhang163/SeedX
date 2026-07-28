const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { ethers } = hre;
const root = path.join(__dirname, "..");
const deploymentPath = path.join(root, "deployments", "bsc-testnet.json");
const credentialPath = path.join(root, "BSC测试网部署.md");
const UNIVERSAL_ROUTER = "0x87FD5305E6a40F378da124864B2D479c2028BD86";
const INFI_SWAP = "0x10";
const CL_SWAP_EXACT_IN_SINGLE = "06";
const SETTLE_ALL = "0c";
const TAKE_ALL = "0f";
const MAX_UINT160 = (1n << 160n) - 1n;
const MAX_UINT48 = (1n << 48n) - 1n;

function accountFromDocument(label) {
  const content = fs.readFileSync(credentialPath, "utf8");
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = content.match(new RegExp(`${escaped}[\\s\\S]*?地址：([^\\s]+)[\\s\\S]*?私钥：([^\\s]+)`));
  if (!match) throw new Error(`Missing ${label} in ${credentialPath}`);
  return { address: ethers.getAddress(match[1]), privateKey: match[2].startsWith("0x") ? match[2] : `0x${match[2]}` };
}

async function send(label, promise) {
  const tx = await promise;
  console.log(`${label} submitted: ${tx.hash}`);
  const receipt = await tx.wait(1);
  console.log(`${label} confirmed: ${receipt.hash} gas=${receipt.gasUsed}`);
  return { txHash: receipt.hash, blockNumber: receipt.blockNumber, gasUsed: receipt.gasUsed.toString() };
}

function swapPlan(coder, poolKey, zeroForOne, amountIn, inputCurrency, outputCurrency) {
  const swapParams = coder.encode(
    ["tuple(tuple(address,address,address,address,uint24,bytes32),bool,uint128,uint128,bytes)"],
    [[poolKey, zeroForOne, amountIn, 0, "0x"]]
  );
  const settle = coder.encode(["address", "uint256"], [inputCurrency, ethers.MaxUint256]);
  const take = coder.encode(["address", "uint256"], [outputCurrency, 0]);
  return coder.encode(["bytes", "bytes[]"], [`0x${CL_SWAP_EXACT_IN_SINGLE}${SETTLE_ALL}${TAKE_ALL}`, [swapParams, settle, take]]);
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  const provider = new ethers.JsonRpcProvider(process.env.BSC_TESTNET_RPC || deployment.network.rpc);
  const network = await provider.getNetwork();
  if (network.chainId !== 97n) throw new Error("Unexpected chain ID");

  const projectAddress = ethers.getAddress(deployment.contracts.demoProjectSDXT);
  const pledgeEvidencePath = path.join(root, "deployments", `pledge-test-${projectAddress.toLowerCase()}.json`);
  const pledgeEvidence = JSON.parse(fs.readFileSync(pledgeEvidencePath, "utf8"));
  const ownerConfig = accountFromDocument("合约部署Owner");
  const owner = new ethers.Wallet(ownerConfig.privateKey, provider);
  const trader = new ethers.Wallet(pledgeEvidence.tester.privateKey, provider);
  const project = await ethers.getContractAt("SeedXProject", projectAddress, provider);
  if (await project.projectState() !== 4n) throw new Error("Project is not Graduated");

  const stableAddress = await project.stableToken();
  const adapterAddress = await project.graduationAdapter();
  const adapter = await ethers.getContractAt("PancakeInfinityCLGraduationAdapter", adapterAddress, provider);
  const stable = await ethers.getContractAt("IERC20", stableAddress, provider);
  const token = await ethers.getContractAt("IERC20", projectAddress, provider);
  const permit2 = new ethers.Contract(
    deployment.contracts.pancakeInfinityPermit2,
    [
      "function approve(address token,address spender,uint160 amount,uint48 expiration)",
      "function allowance(address owner,address token,address spender) view returns (uint160 amount,uint48 expiration,uint48 nonce)"
    ],
    provider
  );
  const router = new ethers.Contract(
    UNIVERSAL_ROUTER,
    ["function execute(bytes commands,bytes[] inputs,uint256 deadline) payable"],
    provider
  );
  if (await provider.getCode(UNIVERSAL_ROUTER) === "0x") throw new Error("Universal Router has no code");

  const feeData = await provider.getFeeData();
  const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
  const overrides = { gasPrice };
  const txs = {};
  for (const [label, currency] of [["token", token], ["stable", stable]]) {
    const currencyAddress = await currency.getAddress();
    txs[`approvePermit2${label}`] = await send(
      `Approve Permit2 for ${label}`,
      currency.connect(trader).approve(await permit2.getAddress(), ethers.MaxUint256, overrides)
    );
    txs[`approveRouter${label}`] = await send(
      `Approve Router in Permit2 for ${label}`,
      permit2.connect(trader).approve(currencyAddress, UNIVERSAL_ROUTER, MAX_UINT160, MAX_UINT48, overrides)
    );
  }

  const currency0 = BigInt(stableAddress) < BigInt(projectAddress) ? stableAddress : projectAddress;
  const currency1 = currency0 === stableAddress ? projectAddress : stableAddress;
  const poolKey = [
    currency0,
    currency1,
    await adapter.hook(),
    await adapter.poolManager(),
    Number(await adapter.poolFee()),
    ethers.toBeHex(21n | (BigInt(await adapter.tickSpacing()) << 16n), 32)
  ];
  const coder = ethers.AbiCoder.defaultAbiCoder();
  const tokenIn = ethers.parseUnits(process.env.TOKEN_IN || "1000", 18);
  const stableBefore = await stable.balanceOf(trader.address);
  const tokenBefore = await token.balanceOf(trader.address);
  const firstPlan = swapPlan(coder, poolKey, projectAddress === currency0, tokenIn, projectAddress, stableAddress);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800);
  const firstGas = await router.connect(trader).execute.estimateGas(INFI_SWAP, [firstPlan], deadline);
  txs.tokenToStable = await send(
    "Infinity token to stable swap",
    router.connect(trader).execute(INFI_SWAP, [firstPlan], deadline, { ...overrides, gasLimit: firstGas * 13n / 10n })
  );
  const stableReceived = await stable.balanceOf(trader.address) - stableBefore;
  if (stableReceived <= 0n) throw new Error("Token-to-stable swap produced no stable token");

  const stableIn = stableReceived / 2n;
  const secondPlan = swapPlan(coder, poolKey, stableAddress === currency0, stableIn, stableAddress, projectAddress);
  const secondDeadline = BigInt(Math.floor(Date.now() / 1000) + 1800);
  const secondGas = await router.connect(trader).execute.estimateGas(INFI_SWAP, [secondPlan], secondDeadline);
  txs.stableToToken = await send(
    "Infinity stable to token swap",
    router.connect(trader).execute(
      INFI_SWAP,
      [secondPlan],
      secondDeadline,
      { ...overrides, gasLimit: secondGas * 13n / 10n }
    )
  );
  const tokenAfterSwaps = await token.balanceOf(trader.address);

  const supplyBeforeCollect = await project.totalSupply();
  const classifiedBeforeCollect = await project.supplyUserTotal() + await project.supplyNode() + await project.supplyPledged();
  txs.collectAndDistribute = await send(
    "Collect and distribute Infinity fees",
    project.connect(owner).collectAndDistribute({ ...overrides, gasLimit: 2_000_000n })
  );
  const supplyAfterCollect = await project.totalSupply();
  const classifiedAfterCollect = await project.supplyUserTotal() + await project.supplyNode() + await project.supplyPledged();
  if (supplyBeforeCollect !== classifiedBeforeCollect || supplyAfterCollect !== classifiedAfterCollect) {
    throw new Error("Supply classification invariant failed");
  }
  if (supplyAfterCollect >= supplyBeforeCollect) throw new Error("No project-token LP fee was burned");
  const projectAdapterAllowance = await stable.allowance(projectAddress, adapterAddress);
  const adapterPermit2Allowance = await stable.allowance(adapterAddress, await permit2.getAddress());
  const permit2PositionAllowance = (await permit2.allowance(
    adapterAddress,
    stableAddress,
    await adapter.positionManager()
  )).amount;
  if (projectAdapterAllowance !== 0n || adapterPermit2Allowance !== 0n || permit2PositionAllowance !== 0n) {
    throw new Error("Graduation temporary allowance is not zero after fee collection");
  }

  const result = {
    verifiedAt: new Date().toISOString(),
    universalRouter: UNIVERSAL_ROUTER,
    trader: trader.address,
    tokenIn: tokenIn.toString(),
    stableReceived: stableReceived.toString(),
    stableIn: stableIn.toString(),
    tokenBalanceBefore: tokenBefore.toString(),
    tokenBalanceAfterSwaps: tokenAfterSwaps.toString(),
    tokenFeesBurned: (supplyBeforeCollect - supplyAfterCollect).toString(),
    supplyBeforeCollect: supplyBeforeCollect.toString(),
    supplyAfterCollect: supplyAfterCollect.toString(),
    classifiedSupplyAfterCollect: classifiedAfterCollect.toString(),
    projectAdapterAllowance: projectAdapterAllowance.toString(),
    adapterPermit2Allowance: adapterPermit2Allowance.toString(),
    permit2PositionAllowance: permit2PositionAllowance.toString(),
    transactions: txs
  };
  deployment.graduationVerification = {
    ...(deployment.graduationVerification || {}),
    infinitySwapsAndFees: result
  };
  fs.writeFileSync(deploymentPath, `${JSON.stringify(deployment, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
