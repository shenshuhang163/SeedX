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
    [units("0"), units("30000000"), units("60000000"), units("300000000")],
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
    nodeCount: 150,
    nodePrice: units("200"),
    fOpen: units("0.001"),
    nodeSaleDuration: 7 * DAY,
    maxNodesPerAddress: 3,
    nodeVestingCliffDuration: 30 * DAY,
    nodeVestingTotalDuration: 365 * DAY,
    governanceVotingPeriod: 7 * DAY,
    governanceTimelock: DAY,
    graduationMinTradingDuration: 180 * DAY,
    graduationNotice: 7 * DAY,
    graduationVolumeWindow: 30 * DAY,
    graduationTurnoverThresholdBps: 1_000,
    altTokenPerNode: 0,
    buyFeeRate: 20_000,
    sellFeeRate: 20_000,
    profitTaxRate: 100_000,
    minSingleBuy: units("1"),
    feeFloorBps: 6000,
    feeNodeBps: 2000,
    feeIssuerBps: 1000,
    feePlatformBps: 1000,
    taxFloorBps: 6000,
    taxNodeBps: 2000,
    taxIssuerBps: 1000,
    taxPlatformBps: 1000,
    curveParamsHash: ethers.keccak256(ethers.toUtf8Bytes("standard")),
    ...configOverrides
  };

  const { project } = await deploySeedXProject();
  await project.initialize(config);

  if (singleNodeSale) {
    await usdt.mint(node.address, BigInt(config.nodeCount) * config.nodePrice);
    await usdt.connect(node).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(node).subscribeNode(100);
    await project.connect(node).subscribeNode(config.nodeCount - 100);
  } else {
    // Sell out nodes with 50 wallets at the 3-node per-address cap.
    for (let i = 0; i < 50; i++) {
      const wallet = i === 0 ? node : ethers.Wallet.createRandom().connect(ethers.provider);
      await network.provider.send("hardhat_setBalance", [wallet.address, "0x1000000000000000000"]);
      await usdt.mint(wallet.address, units("1000"));
      await usdt.connect(wallet).approve(await project.getAddress(), ethers.MaxUint256);
      await project.connect(wallet).subscribeNode(3);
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
    expect(await project.claimableFees(issuer.address)).to.equal(fee * 1000n / 10000n);
    expect(await project.claimableFees(platform.address)).to.equal(fee * 1000n / 10000n);

    const nodeBalanceBefore = await usdt.balanceOf(node.address);
    await project.connect(node).claimFees();
    expect(await usdt.balanceOf(node.address)).to.be.gt(nodeBalanceBefore);

    expect(await project.floorPool()).to.be.gt(units("30000"));
    expect(await project.reserveCash()).to.equal(units("30000") + units("100") - (fee * 2000n / 10000n) - (fee * 1000n / 10000n) - (fee * 1000n / 10000n));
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
    const { project, buyer, node } = await deployTradingFixture({
      maxNodesPerAddress: 150,
      sellFeeRate: 50_000,
      profitTaxRate: 300_000
    }, flatPrices, true);
    const initialFloor = await project.floorPrice();
    // R2:initialize 应写入默认阈值 2%(200 bps)
    expect(await project.ratchetThresholdBps()).to.equal(200);
    // R1:θ 应由曲线几何推导;本用例为全平曲线,地板面积占比 100%
    expect(await project.floorAllocationBps()).to.equal(10_000);
    let ratchetEvent;

    await network.provider.send("evm_increaseTime", [365 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(node).claimUnlocked();
    await project.connect(node).transfer(buyer.address, await project.balanceOf(node.address));
    expect(await project.costBasis(buyer.address)).to.equal(0n);

    for (let i = 0; i < 60 && !ratchetEvent; i++) {
      const receipt = await (
        await project.connect(buyer).sell((await project.totalSupply()) / 100n, 0)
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
    // 阈值现为可治理参数(R2)，断言跟随合约取值而非硬编码 20%
    const thresholdBps = BigInt(await project.ratchetThresholdBps());
    expect(ratchetEvent.args.newFloorPrice).to.be.gte(
      initialFloor * (10_000n + thresholdBps) / 10_000n
    );
    // 地板按全部已铸币计价，分子含质押应收
    const supply = await project.totalSupply();
    expect(ratchetEvent.args.floorPool).to.equal(await project.floorPool());
    expect(ratchetEvent.args.totalSupplyAtRatchet).to.equal(await project.totalSupply());
    expect(ratchetEvent.args.newFloorPrice).to.equal(
      (await project.floorPool() + await project.totalPledgeDebt()) * units("1") / supply
    );
  });

  it("allows large buy, pledge-buy, and sell operations without a supply-percentage limit", async function () {
    const flatPrices = [units("0.001"), units("0.001"), units("0.001"), units("0.001")];
    const { project, curve, buyer, config } = await deployTradingFixture({
      maxNodesPerAddress: 150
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

  it("allows a project to sell the full supply and trade again from zero", async function () {
    const flatPrices = [units("0.001"), units("0.001"), units("0.001"), units("0.001")];
    const { project, buyer, node, config } = await deployTradingFixture({
      maxNodesPerAddress: 150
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

  it("allows deployed contracts to buy and sell", async function () {
    const { project, usdt } = await deployTradingFixture();
    const Caller = await ethers.getContractFactory("ContractCaller");
    const caller = await Caller.deploy();
    const callerAddress = await caller.getAddress();
    const projectAddress = await project.getAddress();

    await usdt.mint(callerAddress, units("1000"));
    await caller.callTarget(
      await usdt.getAddress(),
      usdt.interface.encodeFunctionData("approve", [projectAddress, ethers.MaxUint256])
    );
    await expect(caller.callTarget(
      projectAddress,
      project.interface.encodeFunctionData("buy", [units("100"), 0])
    )).to.emit(project, "Buy");

    const balance = await project.balanceOf(callerAddress);
    expect(balance).to.be.gt(0n);
    await expect(caller.callTarget(
      projectAddress,
      project.interface.encodeFunctionData("sell", [balance, 0])
    )).to.emit(project, "Sell");
    expect(await project.balanceOf(callerAddress)).to.equal(0n);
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

  it("keeps strict floor accounting through a deterministic long buy/sell sequence", async function () {
    this.timeout(120_000);
    const { project, buyer } = await deployTradingFixture();

    for (let i = 0; i < 96; i++) {
      await project.connect(buyer).buy(units("1") + BigInt(i * 137 + 1), 0);
      if (i % 2 === 1) {
        const tokenIn = await project.balanceOf(buyer.address) / 11n;
        await project.connect(buyer).sell(tokenIn, 0);
      }

      const [pool, reserve, debt, floor, supply] = await Promise.all([
        project.floorPool(), project.reserveCash(), project.totalPledgeDebt(),
        project.floorPrice(), project.totalSupply()
      ]);
      expect(pool, `strict invariant 4 after step ${i}`).to.be.lte(reserve);
      expect(pool + debt, `floor commitment after step ${i}`)
        .to.be.gte(floor * supply / units("1"));
    }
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
    const floorPart = fee * 6_000n / 10_000n;
    const nodePart = fee * 2_000n / 10_000n;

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
    const supplyAfter = buyEvent.args.totalSupply;
    const baseline = floorPrice * supplyAfter / units("1")
      - floorPrice * (supplyAfter - buyEvent.args.tokenOut) / units("1");
    expect(await project.floorPool()).to.equal(floorBefore + baseline + floorPart);
  });
});
