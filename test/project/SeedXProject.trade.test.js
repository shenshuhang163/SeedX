const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;
const RATE_DENOMINATOR = 1_000_000n;

function units(value) {
  return ethers.parseUnits(value, 18);
}

function ceilMul(amount, rate) {
  return (amount * BigInt(rate) + RATE_DENOMINATOR - 1n) / RATE_DENOMINATOR;
}

function cashInForExactNet(net, rate) {
  const rateValue = BigInt(rate);
  let cashIn = (net * RATE_DENOMINATOR + RATE_DENOMINATOR - rateValue - 1n)
    / (RATE_DENOMINATOR - rateValue);
  while (cashIn - ceilMul(cashIn, rateValue) < net) cashIn += 1n;
  if (cashIn - ceilMul(cashIn, rateValue) !== net) {
    throw new Error(`Cannot represent exact net cash ${net} at rate ${rateValue}`);
  }
  return cashIn;
}

async function deployTradingFixture(
  configOverrides = {},
  curvePrices = [units("0.001"), units("0.001"), units("0.002"), units("0.01")],
  singleNodeSale = false
) {
  const [issuer, platform, buyer, node] = await ethers.getSigners();

  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();

  const CurveTable = await ethers.getContractFactory("CurveTable");
  const curve = await CurveTable.deploy(
    ethers.keccak256(ethers.toUtf8Bytes("standard")),
    [units("0"), units("10000000"), units("20000000"), units("100000000")],
    curvePrices,
    false
  );

  const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
  const adapter = await Adapter.deploy();

  const config = {
    issuer: issuer.address,
    platformPayout: platform.address,
    stableToken: await usdt.getAddress(),
    curveTable: await curve.getAddress(),
    graduationAdapter: await adapter.getAddress(),
    altToken: ethers.ZeroAddress,
    tokenName: "SeedX Demo",
    tokenSymbol: "SDX",
    nodeCount: 100,
    nodePrice: units("100"),
    fOpen: units("0.001"),
    nodeSaleDuration: 7 * DAY,
    maxNodePurchaseBps: 200,
    maxSingleTradeBps: 100,
    nodeVestingCliffDuration: 30 * DAY,
    nodeVestingTotalDuration: 365 * DAY,
    governanceVotingPeriod: 7 * DAY,
    governanceTimelock: DAY,
    graduationMinTradingDuration: 180 * DAY,
    graduationNotice: 7 * DAY,
    graduationVolumeWindow: 30 * DAY,
    altTokenPerNode: 0,
    buyFeeRate: 20_000,
    sellFeeRate: 20_000,
    profitTaxRate: 100_000,
    minSingleBuy: units("1"),
    maxSingleBuy: units("100000"),
    feeFloorBps: 7000,
    feeNodeBps: 1500,
    feeIssuerBps: 750,
    feePlatformBps: 750,
    taxFloorBps: 7000,
    taxNodeBps: 1500,
    taxIssuerBps: 750,
    taxPlatformBps: 750,
    curveParamsHash: ethers.keccak256(ethers.toUtf8Bytes("standard")),
    ...configOverrides
  };

  const { project } = await deploySeedXProject();
  await project.initialize(config);

  if (singleNodeSale) {
    await usdt.mint(node.address, BigInt(config.nodeCount) * config.nodePrice);
    await usdt.connect(node).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(node).subscribeNode(config.nodeCount);
  } else {
    // Sell out nodes with 50 wallets at the 2-node per-address cap.
    for (let i = 0; i < 50; i++) {
      const wallet = i === 0 ? node : ethers.Wallet.createRandom().connect(ethers.provider);
      await network.provider.send("hardhat_setBalance", [wallet.address, "0x1000000000000000000"]);
      await usdt.mint(wallet.address, units("1000"));
      await usdt.connect(wallet).approve(await project.getAddress(), ethers.MaxUint256);
      await project.connect(wallet).subscribeNode(2);
    }
  }

  await usdt.mint(buyer.address, units("1000000"));
  await usdt.connect(buyer).approve(await project.getAddress(), ethers.MaxUint256);

  return { project, usdt, curve, issuer, platform, buyer, node, config };
}

describe("SeedXProject trading", function () {
  it("buys through the curve, splits fees, and updates floor reserve", async function () {
    const { project, usdt, buyer, issuer, platform, node } = await deployTradingFixture();

    await expect(project.connect(buyer).buy(units("100"), 0))
      .to.emit(project, "Buy");

    const buyerBalance = await project.balanceOf(buyer.address);
    expect(buyerBalance).to.be.gt(0n);
    expect(await project.costBasis(buyer.address)).to.equal(units("100"));

    const fee = units("2");
    expect(await project.claimableFees(issuer.address)).to.equal(fee * 750n / 10000n);
    expect(await project.claimableFees(platform.address)).to.equal(fee * 750n / 10000n);

    await project.connect(node).claimFees();
    expect(await usdt.balanceOf(node.address)).to.be.gt(units("800"));

    expect(await project.floorPool()).to.be.gt(units("10000"));
    expect(await project.reserveCash()).to.equal(units("10000") + units("100") - (fee * 1500n / 10000n) - (fee * 750n / 10000n) - (fee * 750n / 10000n));
  });

  it("sells tokens, charges profit tax, and keeps floor monotonic", async function () {
    const { project, buyer, issuer, platform } = await deployTradingFixture();

    await project.connect(buyer).buy(units("100"), 0);
    const floorBefore = await project.floorPrice();
    const balance = await project.balanceOf(buyer.address);
    const sellAmount = balance / 2n;

    await expect(project.connect(buyer).sell(sellAmount, 0))
      .to.emit(project, "Sell")
      .and.to.emit(project, "ProfitTaxCharged");

    expect(await project.floorPrice()).to.be.gte(floorBefore);
    expect(await project.balanceOf(buyer.address)).to.equal(balance - sellAmount);
    expect(await project.costBasis(buyer.address)).to.be.lt(units("100"));
    expect(await project.claimableFees(issuer.address)).to.be.gt(0n);
    expect(await project.claimableFees(platform.address)).to.be.gt(0n);
  });

  it("rejects buy, sell, and pledge-buy before moving assets when the frozen Curve runtime changes", async function () {
    const { project, usdt, curve, buyer } = await deployTradingFixture();
    await project.connect(buyer).buy(units("100"), 0);
    const projectAddress = await project.getAddress();
    const before = {
      stable: await usdt.balanceOf(buyer.address),
      projectStable: await usdt.balanceOf(projectAddress),
      token: await project.balanceOf(buyer.address),
      supply: await project.totalSupply(),
      reserve: await project.reserveCash()
    };

    await ethers.provider.send("hardhat_setCode", [await curve.getAddress(), "0x00"]);
    await ethers.provider.send("evm_mine", []);

    for (const call of [
      () => project.connect(buyer).buy(units("100"), 0),
      () => project.connect(buyer).sell(units("1000"), 0),
      () => project.connect(buyer).pledgeBuy(units("1000"), units("2000"), ethers.MaxUint256)
    ]) {
      await expect(call()).to.be.revertedWithCustomError(project, "InvalidConfig");
    }

    expect(await usdt.balanceOf(buyer.address)).to.equal(before.stable);
    expect(await usdt.balanceOf(projectAddress)).to.equal(before.projectStable);
    expect(await project.balanceOf(buyer.address)).to.equal(before.token);
    expect(await project.totalSupply()).to.equal(before.supply);
    expect(await project.reserveCash()).to.equal(before.reserve);
  });

  it("ratchets the floor upward once accumulated floor surplus reaches the threshold", async function () {
    this.timeout(process.env.SOLIDITY_COVERAGE ? 180_000 : 40_000);
    const flatPrices = [units("0.001"), units("0.001"), units("0.001"), units("0.001")];
    const { project, buyer, node, config } = await deployTradingFixture({
      maxNodePurchaseBps: 10_000,
      sellFeeRate: 50_000,
      profitTaxRate: 300_000,
      feeFloorBps: 9_999,
      feeNodeBps: 0,
      feeIssuerBps: 1,
      feePlatformBps: 0,
      taxFloorBps: 10_000,
      taxNodeBps: 0,
      taxIssuerBps: 0,
      taxPlatformBps: 0
    }, flatPrices, true);
    const initialFloor = await project.floorPrice();
    let ratchetEvent;

    await network.provider.send("evm_increaseTime", [365 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(node).claimUnlocked();
    await project.connect(node).transfer(buyer.address, await project.balanceOf(node.address));
    expect(await project.costBasis(buyer.address)).to.equal(0n);

    for (let i = 0; i < 60 && !ratchetEvent; i++) {
      const receipt = await (
        await project.connect(buyer).sell(
          (await project.totalSupply()) * BigInt(config.maxSingleTradeBps) / 10_000n,
          0
        )
      ).wait();
      ratchetEvent = receipt.logs
        .map((log) => {
          try {
            return project.interface.parseLog(log);
          } catch {
            return null;
          }
        })
        .find((event) => event?.name === "FloorRatchet");
    }

    expect(ratchetEvent).to.not.equal(undefined);
    expect(ratchetEvent.args.oldFloorPrice).to.equal(initialFloor);
    expect(ratchetEvent.args.newFloorPrice).to.equal(await project.floorPrice());
    expect(ratchetEvent.args.newFloorPrice).to.equal(await project.currentPrice());
    expect(ratchetEvent.args.newFloorPrice).to.be.gte(initialFloor * 120n / 100n);
    const redeemable = await project.totalSupply() - await project.supplyPledged();
    expect(ratchetEvent.args.floorPool).to.equal(await project.floorPool());
    expect(ratchetEvent.args.redeemableSupply).to.equal(redeemable);
    expect(ratchetEvent.args.newFloorPrice).to.equal(await project.floorPool() * units("1") / redeemable);
  });

  it("enforces the frozen 100 and 500 bps limits at exact buy, sell, and pledge-buy boundaries", async function () {
    for (const bps of [100n, 500n]) {
      const { project, curve, buyer, config } = await deployTradingFixture({
        maxNodePurchaseBps: 10_000,
        maxSingleTradeBps: bps
      }, undefined, true);

      for (let buyIndex = 0; buyIndex < 2; buyIndex++) {
        const supplyBefore = await project.totalSupply();
        const maxTokenOut = supplyBefore * bps / 10_000n;
        const maxNet = await curve.buyCost(supplyBefore, maxTokenOut, await project.floorPrice());
        const exactCashIn = cashInForExactNet(maxNet, config.buyFeeRate);
        const overCashIn = cashInForExactNet(maxNet + 1n, config.buyFeeRate);

        await expect(project.connect(buyer).buy(overCashIn, 0))
          .to.be.revertedWithCustomError(project, "SingleTradeLimit");
        const balanceBefore = await project.balanceOf(buyer.address);
        await project.connect(buyer).buy(exactCashIn, maxTokenOut);
        expect(await project.balanceOf(buyer.address) - balanceBefore).to.equal(maxTokenOut);
      }

      const sellSupplyBefore = await project.totalSupply();
      const maxSell = sellSupplyBefore * bps / 10_000n;
      await expect(project.connect(buyer).sell(maxSell + 1n, 0))
        .to.be.revertedWithCustomError(project, "SingleTradeLimit");
      await expect(project.connect(buyer).sell(maxSell, 0)).to.emit(project, "Sell");

      const pledgeSupplyBefore = await project.totalSupply();
      const maxPledgeBuy = pledgeSupplyBefore * bps / 10_000n;
      const pledgeToken = maxPledgeBuy / 2n;
      await expect(project.connect(buyer).pledgeBuy(pledgeToken, maxPledgeBuy + 1n, ethers.MaxUint256))
        .to.be.revertedWithCustomError(project, "SingleTradeLimit");
      await expect(project.connect(buyer).pledgeBuy(pledgeToken, maxPledgeBuy, ethers.MaxUint256))
        .to.emit(project, "PledgeCreated");
    }
  });

  it("disables the supply-percentage limit at 10000 bps on a debug curve", async function () {
    const flatPrices = [units("0.001"), units("0.001"), units("0.001"), units("0.001")];
    const { project, curve, buyer, config } = await deployTradingFixture({
      maxNodePurchaseBps: 10_000,
      maxSingleTradeBps: 10_000
    }, flatPrices, true);

    const supplyBeforeBuy = await project.totalSupply();
    const buyToken = supplyBeforeBuy * 3n / 2n;
    const net = await curve.buyCost(supplyBeforeBuy, buyToken, await project.floorPrice());
    const cashIn = cashInForExactNet(net, config.buyFeeRate);
    const balanceBeforeBuy = await project.balanceOf(buyer.address);
    await project.connect(buyer).buy(cashIn, buyToken);
    expect(await project.balanceOf(buyer.address) - balanceBeforeBuy).to.equal(buyToken);
    expect(buyToken).to.be.gt(supplyBeforeBuy);

    const supplyBeforePledge = await project.totalSupply();
    const pledgeBuyToken = supplyBeforePledge * 6n / 5n;
    const pledgeToken = (await project.balanceOf(buyer.address)) / 2n;
    await expect(
      project.connect(buyer).pledgeBuy(pledgeToken, pledgeBuyToken, ethers.MaxUint256)
    ).to.emit(project, "PledgeCreated");
    expect(pledgeBuyToken).to.be.gt(supplyBeforePledge);

    const sellAmount = await project.balanceOf(buyer.address);
    await expect(project.connect(buyer).sell(sellAmount, 0)).to.emit(project, "Sell");
    expect(await project.balanceOf(buyer.address)).to.equal(0n);
  });

  it("allows a sentinel project to sell the full supply and trade again from zero", async function () {
    const flatPrices = [units("0.001"), units("0.001"), units("0.001"), units("0.001")];
    const { project, buyer, node, config } = await deployTradingFixture({
      maxNodePurchaseBps: 10_000,
      maxSingleTradeBps: 10_000
    }, flatPrices, true);

    await network.provider.send("evm_increaseTime", [config.nodeVestingTotalDuration + 1]);
    await network.provider.send("evm_mine");
    await project.connect(node).claimUnlocked();
    const releasedSupply = await project.balanceOf(node.address);
    expect(releasedSupply).to.equal(await project.totalSupply());
    await project.connect(node).transfer(buyer.address, releasedSupply);

    await expect(project.connect(buyer).sell(releasedSupply, 0)).to.emit(project, "Sell");
    expect(await project.totalSupply()).to.equal(0n);

    await expect(project.connect(buyer).buy(units("100"), 0)).to.emit(project, "Buy");
    expect(await project.totalSupply()).to.be.gt(0n);
  });

  it("rejects contract callers even while their constructor is running", async function () {
    const { project } = await deployTradingFixture();
    const ConstructorCaller = await ethers.getContractFactory("ConstructorCaller");

    await expect(ConstructorCaller.deploy(
      await project.getAddress(),
      project.interface.encodeFunctionData("buy", [units("1"), 0])
    )).to.be.revertedWithCustomError(project, "InvalidConfig");
  });

  it("keeps trades from both edge buckets in the rolling 30-day window", async function () {
    const { project, buyer } = await deployTradingFixture();
    const latest = await ethers.provider.getBlock("latest");
    await network.provider.send("evm_setNextBlockTimestamp", [latest.timestamp + 1]);
    const first = await project.connect(buyer).buy(units("100"), 0);
    const firstReceipt = await first.wait();
    const firstBlock = await ethers.provider.getBlock(firstReceipt.blockNumber);
    const nextBoundary = (Math.floor(firstBlock.timestamp / DAY) + 30) * DAY;

    await network.provider.send("evm_setNextBlockTimestamp", [nextBoundary]);
    await project.connect(buyer).buy(units("100"), 0);

    expect(await project.volume30d()).to.equal(units("200"));
  });

  it("prorates the oldest partially overlapping volume bucket", async function () {
    const { project, buyer } = await deployTradingFixture();
    const latest = await ethers.provider.getBlock("latest");
    const firstBucketStart = (Math.floor(latest.timestamp / DAY) + 1) * DAY;
    await network.provider.send("evm_setNextBlockTimestamp", [firstBucketStart]);
    await project.connect(buyer).buy(units("100"), 0);

    await network.provider.send("evm_setNextBlockTimestamp", [firstBucketStart + 30 * DAY + DAY / 2]);
    await project.connect(buyer).buy(units("100"), 0);

    expect(await project.volume30d()).to.equal(units("150"));
  });

  it("retains all live buckets when the volume window is not divisible by 30", async function () {
    const { project, buyer } = await deployTradingFixture({ graduationVolumeWindow: 59 });
    const first = await project.connect(buyer).buy(units("100"), 0);
    const firstReceipt = await first.wait();
    const firstBlock = await ethers.provider.getBlock(firstReceipt.blockNumber);

    await network.provider.send("evm_setNextBlockTimestamp", [firstBlock.timestamp + 31]);
    await project.connect(buyer).buy(units("100"), 0);

    expect(await project.volume30d()).to.equal(units("200"));
  });

  it("retains node distribution rounding dust in node claimable fees", async function () {
    const { project, usdt, buyer, node } = await deployTradingFixture();
    const cashIn = units("1") + 301n;
    const supplyNode = await project.supplyNode();
    const nodeInfo = await project.nodes(node.address);
    const nodeUnreleased = nodeInfo.totalLocked - nodeInfo.claimed;
    const floorPrice = await project.floorPrice();
    const floorBefore = await project.floorPool();
    const claimableBefore = await project.claimableFees(node.address);
    const fee = (cashIn * 20_000n + 999_999n) / 1_000_000n;
    const floorPart = fee * 7_000n / 10_000n;
    const nodePart = fee * 1_500n / 10_000n;

    const tx = await project.connect(buyer).buy(cashIn, 0);
    const receipt = await tx.wait();
    const buyEvent = receipt.logs
      .map((log) => {
        try {
          return project.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((event) => event?.name === "Buy");
    const expectedAccumulatorDelta = nodePart * 10n ** 36n / supplyNode;
    const expectedNodeReward = nodeUnreleased * expectedAccumulatorDelta / 10n ** 36n;
    const claimable = await project.claimableFees(node.address);

    expect(claimable - claimableBefore).to.equal(expectedNodeReward);
    const nodeBalanceBefore = await usdt.balanceOf(node.address);
    await expect(project.connect(node).claimFees())
      .to.emit(project, "FeesClaimed")
      .withArgs(node.address, claimable);
    expect(await usdt.balanceOf(node.address)).to.equal(nodeBalanceBefore + claimable);
    expect(await project.claimableFees(node.address)).to.equal(0n);
    expect(await project.floorPool()).to.equal(
      floorBefore + buyEvent.args.tokenOut * floorPrice / units("1") + floorPart
    );
  });
});
