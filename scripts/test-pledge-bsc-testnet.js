const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { ethers } = hre;

const DOC_PATH = path.join(__dirname, "..", "BSC测试网部署.md");
const DEPLOYMENT_PATH = path.join(__dirname, "..", "deployments", "bsc-testnet.json");
const OUTPUT_DIR = path.join(__dirname, "..", "deployments");
const WAD = 10n ** 18n;
const RATE_DENOMINATOR = 1_000_000n;

function units(value) {
  return ethers.parseUnits(value, 18);
}

function normalizePrivateKey(privateKey) {
  return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
}

function readOwner() {
  const content = fs.readFileSync(DOC_PATH, "utf8");
  const section = content.match(/合约部署Owner[\s\S]*?地址：([^\s]+)[\s\S]*?私钥：([^\s]+)/);
  if (!section) {
    throw new Error(`Missing owner account in ${DOC_PATH}`);
  }
  return {
    address: ethers.getAddress(section[1].trim()),
    privateKey: normalizePrivateKey(section[2].trim())
  };
}

function ceilMul(amount, rate) {
  return (amount * BigInt(rate) + RATE_DENOMINATOR - 1n) / RATE_DENOMINATOR;
}

async function sendAndWait(label, txPromise) {
  const tx = await txPromise;
  console.log(`${label} submitted: ${tx.hash}`);
  const receipt = await tx.wait(1);
  if (receipt.status !== 1) {
    throw new Error(`${label} reverted: ${receipt.hash}`);
  }
  console.log(`${label} confirmed: ${receipt.hash} block=${receipt.blockNumber}`);
  return {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString()
  };
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const projectAddress = ethers.getAddress(
    process.env.PROJECT_ADDRESS || deployment.contracts.demoProjectSDXT
  );
  const provider = new ethers.JsonRpcProvider(process.env.BSC_TESTNET_RPC || deployment.network.rpc);
  const ownerMeta = readOwner();
  const owner = new ethers.Wallet(ownerMeta.privateKey, provider);
  if (ethers.getAddress(owner.address) !== ownerMeta.address) {
    throw new Error("Owner private key does not match owner address");
  }

  const feeData = await provider.getFeeData();
  const gasPrice = feeData.gasPrice ? feeData.gasPrice * 12n / 10n : ethers.parseUnits("3", "gwei");
  const overrides = { gasPrice };
  const project = await ethers.getContractAt("SeedXProject", projectAddress, owner);
  const stableTokenAddress = await project.stableToken();
  const stableToken = await ethers.getContractAt("MockUSDT", stableTokenAddress, owner);

  const wallet = ethers.Wallet.createRandom().connect(provider);
  const buyCashIn = units(process.env.BUY_CASH_IN || "100");
  const pledgeToken = units(process.env.PLEDGE_TOKEN || "10000");
  const buyToken = units(process.env.PLEDGE_BUY_TOKEN || "50000");
  const unpledgeToken = units(process.env.UNPLEDGE_TOKEN || "5000");
  const sellToken = units(process.env.SELL_TOKEN || "1000");
  const profitSellToken = units(process.env.PROFIT_SELL_TOKEN || "1000");
  const mintStable = units(process.env.MINT_STABLE || "10000");
  const nativeTopUp = ethers.parseEther(process.env.NATIVE_TOP_UP || "0.02");

  const states = ["NodeSale", "LaunchFailed", "Trading", "Graduating", "Graduated"];
  const state = await project.projectState();
  if (state !== 2n) {
    throw new Error(`Project is not Trading: ${states[Number(state)] || state.toString()}`);
  }

  console.log(`Project: ${projectAddress}`);
  console.log(`Tester: ${wallet.address}`);
  console.log(`Buy cash in: ${ethers.formatEther(buyCashIn)} stable`);
  console.log(`Pledge token: ${ethers.formatEther(pledgeToken)}`);
  console.log(`Pledge buy token: ${ethers.formatEther(buyToken)}`);

  const txs = {};
  txs.fundNative = await sendAndWait(
    "Fund native",
    owner.sendTransaction({ to: wallet.address, value: nativeTopUp, gasPrice, gasLimit: 21_000n })
  );
  txs.mintStable = await sendAndWait(
    "Mint stable",
    stableToken.mint(wallet.address, mintStable, { ...overrides, gasLimit: 100_000n })
  );
  txs.approveStable = await sendAndWait(
    "Approve stable",
    stableToken.connect(wallet).approve(projectAddress, ethers.MaxUint256, { ...overrides, gasLimit: 80_000n })
  );

  const buyPreviewBefore = {
    totalSupply: (await project.totalSupply()).toString(),
    floorPrice: (await project.floorPrice()).toString(),
    currentPrice: (await project.currentPrice()).toString()
  };
  await project.connect(wallet).buy.staticCall(buyCashIn, 0);
  const buyGas = await project.connect(wallet).buy.estimateGas(buyCashIn, 0);
  txs.buy = await sendAndWait(
    "Buy",
    project.connect(wallet).buy(buyCashIn, 0, { ...overrides, gasLimit: buyGas * 13n / 10n })
  );

  const tokenBalanceAfterBuy = await project.balanceOf(wallet.address);
  const stableBalanceAfterBuy = await stableToken.balanceOf(wallet.address);
  console.log(`Token balance after buy: ${ethers.formatEther(tokenBalanceAfterBuy)}`);
  console.log(`Stable balance after buy: ${ethers.formatEther(stableBalanceAfterBuy)}`);
  if (tokenBalanceAfterBuy < pledgeToken) {
    throw new Error(
      `Not enough free project token for pledge: balance=${tokenBalanceAfterBuy} pledgeToken=${pledgeToken}`
    );
  }

  const [curveTableAddress, totalSupply, floorPrice, buyFeeRate] = await Promise.all([
    project.curveTable(),
    project.totalSupply(),
    project.floorPrice(),
    project.buyFeeRate()
  ]);
  const curveTable = await ethers.getContractAt("CurveTable", curveTableAddress, provider);
  const curveCost = await curveTable.buyCost(totalSupply, buyToken, floorPrice);
  const fee = ceilMul(curveCost, buyFeeRate);
  const borrowLimit = pledgeToken * floorPrice / WAD;
  const borrowed = borrowLimit < curveCost ? borrowLimit : curveCost;
  const userPay = curveCost - borrowed + fee;

  console.log(`Pledge curve cost: ${ethers.formatEther(curveCost)}`);
  console.log(`Pledge fee: ${ethers.formatEther(fee)}`);
  console.log(`Pledge borrowed: ${ethers.formatEther(borrowed)}`);
  console.log(`Pledge userPay: ${ethers.formatEther(userPay)}`);

  try {
    await project.connect(wallet).pledgeBuy.staticCall(pledgeToken, buyToken, ethers.MaxUint256);
    console.log("Pledge staticCall: ok");
  } catch (error) {
    const parsed = error.data ? project.interface.parseError(error.data) : null;
    throw new Error(`Pledge staticCall failed: ${parsed?.name || error.shortMessage || error.message}`);
  }

  const pledgeGas = await project.connect(wallet).pledgeBuy.estimateGas(
    pledgeToken, buyToken, ethers.MaxUint256
  );
  txs.pledgeBuy = await sendAndWait(
    "Pledge buy",
    project.connect(wallet).pledgeBuy(
      pledgeToken,
      buyToken,
      ethers.MaxUint256,
      { ...overrides, gasLimit: pledgeGas * 13n / 10n }
    )
  );

  await project.connect(wallet).unpledge.staticCall(unpledgeToken);
  const unpledgeGas = await project.connect(wallet).unpledge.estimateGas(unpledgeToken);
  txs.unpledge = await sendAndWait(
    "Unpledge",
    project.connect(wallet).unpledge(unpledgeToken, {
      ...overrides,
      gasLimit: unpledgeGas * 13n / 10n
    })
  );

  await project.connect(wallet).sell.staticCall(sellToken, 0);
  const sellGas = await project.connect(wallet).sell.estimateGas(sellToken, 0);
  txs.sell = await sendAndWait(
    "Sell",
    project.connect(wallet).sell(sellToken, 0, {
      ...overrides,
      gasLimit: sellGas * 13n / 10n
    })
  );

  const zeroBasisSeller = ethers.Wallet.createRandom().connect(provider);
  txs.fundZeroBasisSeller = await sendAndWait(
    "Fund zero-basis seller",
    owner.sendTransaction({ to: zeroBasisSeller.address, value: nativeTopUp, gasPrice, gasLimit: 21_000n })
  );
  txs.transferToZeroBasisSeller = await sendAndWait(
    "Transfer to zero-basis seller",
    project.connect(wallet).transfer(zeroBasisSeller.address, profitSellToken, {
      ...overrides,
      gasLimit: 150_000n
    })
  );
  if (await project.costBasis(zeroBasisSeller.address) !== 0n) {
    throw new Error("Transferred tokens unexpectedly carried cost basis");
  }
  const issuerTaxBefore = await project.claimableTaxes(owner.address);
  const platformTaxBefore = await project.claimableTaxes(await project.platformPayout());
  await project.connect(zeroBasisSeller).sell.staticCall(profitSellToken, 0);
  const profitSellGas = await project.connect(zeroBasisSeller).sell.estimateGas(profitSellToken, 0);
  txs.profitSell = await sendAndWait(
    "Profit sell from zero basis",
    project.connect(zeroBasisSeller).sell(profitSellToken, 0, {
      ...overrides,
      gasLimit: profitSellGas * 13n / 10n
    })
  );
  const profitTaxAccrued = (await project.claimableTaxes(owner.address)) - issuerTaxBefore
    + (await project.claimableTaxes(await project.platformPayout())) - platformTaxBefore;
  if (profitTaxAccrued <= 0n) {
    throw new Error("Zero-basis sell did not accrue profit tax");
  }

  const pledgePosition = await project.pledgePosition(wallet.address);
  const result = {
    project: projectAddress,
    tester: {
      address: wallet.address,
      privateKey: wallet.privateKey,
      mnemonic: wallet.mnemonic?.phrase || null
    },
    params: {
      buyCashIn: buyCashIn.toString(),
      pledgeToken: pledgeToken.toString(),
      buyToken: buyToken.toString(),
      unpledgeToken: unpledgeToken.toString(),
      sellToken: sellToken.toString(),
      profitSellToken: profitSellToken.toString(),
      profitTaxAccrued: profitTaxAccrued.toString(),
      curveCost: curveCost.toString(),
      fee: fee.toString(),
      borrowed: borrowed.toString(),
      userPay: userPay.toString(),
      buyPreviewBefore
    },
    after: {
      zeroBasisSeller: zeroBasisSeller.address,
      tokenBalance: (await project.balanceOf(wallet.address)).toString(),
      stableBalance: (await stableToken.balanceOf(wallet.address)).toString(),
      pledgedAmount: pledgePosition.amount.toString(),
      pledgeDebt: pledgePosition.debt.toString(),
      pledgeCostBasis: pledgePosition.costBasis.toString(),
      supplyPledged: (await project.supplyPledged()).toString(),
      supplyUserTotal: (await project.supplyUserTotal()).toString(),
      totalSupply: (await project.totalSupply()).toString()
    },
    transactions: txs,
    generatedAt: new Date().toISOString()
  };

  const outputPath = path.join(OUTPUT_DIR, `pledge-test-${projectAddress.toLowerCase()}.json`);
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Wrote ${outputPath}`);
  console.log(`Pledged amount: ${ethers.formatEther(result.after.pledgedAmount)}`);
  console.log(`Pledge debt: ${ethers.formatEther(result.after.pledgeDebt)}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
