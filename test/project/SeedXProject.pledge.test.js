const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;
const stressIt = process.env.SOLIDITY_COVERAGE ? it.skip : it;

function units(value) {
  return ethers.parseUnits(value, 18);
}

async function deployTradingFixture() {
  const [issuer, platform, user, donor] = await ethers.getSigners();

  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();

  const CurveTable = await ethers.getContractFactory("CurveTable");
  const curve = await CurveTable.deploy(
    ethers.keccak256(ethers.toUtf8Bytes("standard")),
    [units("0"), units("30000000"), units("60000000"), units("300000000")],
    [units("0.001"), units("0.001"), units("0.002"), units("0.01")],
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
    altTokenPerNode: 0,
    buyFeeRate: 20_000,
    sellFeeRate: 20_000,
    profitTaxRate: 100_000,
    minSingleBuy: units("1"),
    feeFloorBps: 7000,
    feeNodeBps: 1500,
    feeIssuerBps: 750,
    feePlatformBps: 750,
    taxFloorBps: 7000,
    taxNodeBps: 1500,
    taxIssuerBps: 750,
    taxPlatformBps: 750,
    curveParamsHash: ethers.keccak256(ethers.toUtf8Bytes("standard"))
  };
  const { project } = await deploySeedXProject();
  await project.initialize(config);

  for (let i = 0; i < 50; i++) {
    const wallet = ethers.Wallet.createRandom().connect(ethers.provider);
    await network.provider.send("hardhat_setBalance", [wallet.address, "0x1000000000000000000"]);
    await usdt.mint(wallet.address, units("1000"));
    await usdt.connect(wallet).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(wallet).subscribeNode(3);
  }

  await usdt.mint(user.address, units("1000000"));
  await usdt.connect(user).approve(await project.getAddress(), ethers.MaxUint256);
  await project.connect(user).buy(units("100"), 0);

  return { project, usdt, curve, user, donor, issuer, platform };
}

function parsedEvent(receipt, contract, eventName) {
  return receipt.logs
    .map((log) => {
      try {
        return contract.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event) => event?.name === eventName);
}

describe("SeedXProject pledge-buy", function () {
  it("pledges existing token, mints target token, and records aggregate debt", async function () {
    const { project, user } = await deployTradingFixture();

    const balanceBefore = await project.balanceOf(user.address);
    const costBefore = await project.costBasis(user.address);
    const pledgeToken = units("10000");
    const buyToken = units("50000");

    await expect(project.connect(user).pledgeBuy(pledgeToken, buyToken, ethers.MaxUint256))
      .to.emit(project, "PledgeCreated");

    const position = await project.pledgePosition(user.address);
    expect(position.amount).to.equal(pledgeToken);
    expect(position.debt).to.equal(units("10"));
    expect(await project.balanceOf(user.address)).to.equal(balanceBefore - pledgeToken + buyToken);
    expect(await project.supplyPledged()).to.equal(pledgeToken);
    expect(position.costBasis).to.be.gt(0n);
    expect(await project.costBasis(user.address)).to.be.lt(costBefore + units("100"));
  });

  it("counts the curve-funded portion of pledge-buy in rolling volume", async function () {
    const { project, curve, user } = await deployTradingFixture();
    const pledgeToken = units("10000");
    const buyToken = units("50000");
    const volumeBefore = await project.volume30d();
    const curveCost = await curve.buyCost(
      await project.totalSupply(),
      buyToken,
      await project.floorPrice()
    );

    await project.connect(user).pledgeBuy(pledgeToken, buyToken, ethers.MaxUint256);

    expect(await project.volume30d()).to.equal(volumeBefore + curveCost);
  });

  it("rejects pure-credit style pledge-buy below the 20 percent self-pay threshold", async function () {
    const { project, user } = await deployTradingFixture();

    await expect(project.connect(user).pledgeBuy(units("50000"), units("50000"), ethers.MaxUint256))
      .to.be.revertedWithCustomError(project, "SelfPayTooLow");
  });

  it("unpledges partially with proportional repayment", async function () {
    const { project, usdt, user } = await deployTradingFixture();

    await project.connect(user).pledgeBuy(units("10000"), units("50000"), ethers.MaxUint256);

    const usdtBefore = await usdt.balanceOf(user.address);
    const freeCostBefore = await project.costBasis(user.address);
    const pledgeCostBefore = (await project.pledgePosition(user.address)).costBasis;
    await expect(project.connect(user).unpledge(units("2500")))
      .to.emit(project, "Unpledged")
      .withArgs(user.address, units("2500"), units("2.5"), await project.floorPrice());

    const position = await project.pledgePosition(user.address);
    expect(position.amount).to.equal(units("7500"));
    expect(position.debt).to.equal(units("7.5"));
    expect(await project.supplyPledged()).to.equal(units("7500"));
    expect(await usdt.balanceOf(user.address)).to.equal(usdtBefore - units("2.5"));
    expect(await project.costBasis(user.address)).to.be.gt(freeCostBefore);
    expect(position.costBasis).to.be.lt(pledgeCostBefore);
  });

  it("preserves zero-cost classification through pledge and consumes it first on unpledge", async function () {
    const { project, user, donor } = await deployTradingFixture();
    const zeroAmount = units("10000");
    const pledgeAmount = units("20000");

    await project.connect(user).transfer(donor.address, zeroAmount);
    await project.connect(donor).transfer(user.address, zeroAmount);
    const freeCostBefore = await project.costBasis(user.address);
    const freePaidBefore = await project.balanceOf(user.address) - await project.zeroCostBalance(user.address);
    const expectedPledgeCost = freeCostBefore * units("10000") / freePaidBefore;

    await project.connect(user).pledgeBuy(pledgeAmount, units("50000"), ethers.MaxUint256);

    expect(await project.zeroCostBalance(user.address)).to.equal(0n);
    expect((await project.pledgePosition(user.address)).costBasis).to.equal(expectedPledgeCost);

    const freeCostBeforeZeroRelease = await project.costBasis(user.address);
    await project.connect(user).unpledge(units("5000"));
    expect(await project.zeroCostBalance(user.address)).to.equal(units("5000"));
    expect(await project.costBasis(user.address)).to.equal(freeCostBeforeZeroRelease);

    const sellReceipt = await (await project.connect(user).sell(units("5000"), 0)).wait();
    expect(parsedEvent(sellReceipt, project, "ProfitTaxCharged").args.costBasisPortion).to.equal(0n);

    const crossBoundaryAmount = units("7500");
    const paidReleased = units("2500");
    const expectedPartialCost = expectedPledgeCost * paidReleased / units("10000");
    await project.connect(user).unpledge(crossBoundaryAmount);
    expect(await project.zeroCostBalance(user.address)).to.equal(units("5000"));
    expect(await project.costBasis(user.address)).to.equal(freeCostBeforeZeroRelease + expectedPartialCost);
    expect((await project.pledgePosition(user.address)).costBasis)
      .to.equal(expectedPledgeCost - expectedPartialCost);

    await project.connect(user).unpledge(crossBoundaryAmount);
    const finalPosition = await project.pledgePosition(user.address);
    expect(finalPosition.amount).to.equal(0n);
    expect(finalPosition.costBasis).to.equal(0n);
    expect(await project.costBasis(user.address)).to.equal(freeCostBeforeZeroRelease + expectedPledgeCost);
  });

  it("round-trips an all-zero-cost pledge without restoring paid cost", async function () {
    const { project, user, donor } = await deployTradingFixture();
    const zeroAmount = units("10000");

    await project.connect(user).transfer(donor.address, zeroAmount);
    await project.connect(donor).transfer(user.address, zeroAmount);
    await project.connect(user).pledgeBuy(zeroAmount, units("50000"), ethers.MaxUint256);

    expect((await project.pledgePosition(user.address)).costBasis).to.equal(0n);
    const freeCostAfterPledge = await project.costBasis(user.address);

    await project.connect(user).unpledge(units("4000"));
    expect(await project.zeroCostBalance(user.address)).to.equal(units("4000"));
    expect(await project.costBasis(user.address)).to.equal(freeCostAfterPledge);

    await project.connect(user).unpledge(units("6000"));
    expect(await project.zeroCostBalance(user.address)).to.equal(zeroAmount);
    expect(await project.costBasis(user.address)).to.equal(freeCostAfterPledge);
    const finalPosition = await project.pledgePosition(user.address);
    expect(finalPosition.amount).to.equal(0n);
    expect(finalPosition.costBasis).to.equal(0n);
  });

  it("rejects unpledge above user pledged balance", async function () {
    const { project, user } = await deployTradingFixture();

    await expect(project.connect(user).unpledge(1)).to.be.revertedWithCustomError(project, "InvalidPledgeAmount");
  });

  it("enforces maximum payment and allows a position above one percent", async function () {
    const { project, user } = await deployTradingFixture();

    await expect(project.connect(user).pledgeBuy(units("10000"), units("50000"), 0))
      .to.be.revertedWithCustomError(project, "SlippageExceeded");

    const supplyBefore = await project.totalSupply();
    const overOnePercent = supplyBefore / 100n + 1n;
    await expect(project.connect(user).pledgeBuy(units("10000"), overOnePercent, ethers.MaxUint256))
      .to.emit(project, "PledgeCreated");
    expect(overOnePercent).to.be.gt(supplyBefore / 100n);
    expect((await project.pledgePosition(user.address)).amount).to.equal(units("10000"));
  });

  stressIt("allows exactly 70 percent pledged supply and atomically rejects one unit above", async function () {
    this.timeout(120_000);
    const { project, usdt, user, donor } = await deployTradingFixture();
    await project.connect(user).buy(units("10000"), 0);

    while (true) {
      const totalSupply = await project.totalSupply();
      const supplyPledged = await project.supplyPledged();
      const maxBuy = totalSupply * 100n / 10_000n;
      const distance = 70n * totalSupply - 100n * supplyPledged;
      if (distance <= 30n * maxBuy) break;
      await project.connect(user).pledgeBuy(maxBuy * 82n / 100n, maxBuy, ethers.MaxUint256);
    }

    const totalBeforeBoundary = await project.totalSupply();
    const pledgedBeforeBoundary = await project.supplyPledged();
    const distance = 70n * totalBeforeBoundary - 100n * pledgedBeforeBoundary;
    let boundaryBuy = totalBeforeBoundary * 100n / 10_000n;
    while ((distance + 70n * boundaryBuy) % 100n !== 0n) boundaryBuy -= 1n;
    const boundaryPledge = (distance + 70n * boundaryBuy) / 100n;

    await project.connect(user).pledgeBuy(boundaryPledge, boundaryBuy, ethers.MaxUint256);
    expect(await project.supplyPledged() * 100n).to.equal(await project.totalSupply() * 70n);

    await project.connect(user).transfer(donor.address, 1n);
    await project.connect(donor).transfer(user.address, 1n);

    const before = {
      totalSupply: await project.totalSupply(),
      supplyUserTotal: await project.supplyUserTotal(),
      supplyPledged: await project.supplyPledged(),
      totalPledgeDebt: await project.totalPledgeDebt(),
      userBalance: await project.balanceOf(user.address),
      userCostBasis: await project.costBasis(user.address),
      userZeroCostBalance: await project.zeroCostBalance(user.address),
      userPledgePosition: await project.pledgePosition(user.address),
      stableBalance: await usdt.balanceOf(user.address),
      floorPool: await project.floorPool(),
      reserveCash: await project.reserveCash(),
      volume: await project.volume30d()
    };
    const overBuy = units("1000");
    const overPledge = overBuy * 82n / 100n;

    await expect(project.connect(user).pledgeBuy(overPledge, overBuy, ethers.MaxUint256))
      .to.be.revertedWithCustomError(project, "InvalidPledgeAmount");

    expect(await project.totalSupply()).to.equal(before.totalSupply);
    expect(await project.supplyUserTotal()).to.equal(before.supplyUserTotal);
    expect(await project.supplyPledged()).to.equal(before.supplyPledged);
    expect(await project.totalPledgeDebt()).to.equal(before.totalPledgeDebt);
    expect(await project.balanceOf(user.address)).to.equal(before.userBalance);
    expect(await project.costBasis(user.address)).to.equal(before.userCostBasis);
    expect(await project.zeroCostBalance(user.address)).to.equal(before.userZeroCostBalance);
    const position = await project.pledgePosition(user.address);
    expect(position.amount).to.equal(before.userPledgePosition.amount);
    expect(position.debt).to.equal(before.userPledgePosition.debt);
    expect(position.costBasis).to.equal(before.userPledgePosition.costBasis);
    expect(await usdt.balanceOf(user.address)).to.equal(before.stableBalance);
    expect(await project.floorPool()).to.equal(before.floorPool);
    expect(await project.reserveCash()).to.equal(before.reserveCash);
    expect(await project.volume30d()).to.equal(before.volume);
  });
});
