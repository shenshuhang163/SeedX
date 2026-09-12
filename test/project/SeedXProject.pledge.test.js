const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;
const WAD = 10n ** 18n;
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

async function assertPledgeInvariants(project, floor) {
  const [pool, reserve, supply, pledged, debt] = await Promise.all([
    project.floorPool(), project.reserveCash(), project.totalSupply(), project.supplyPledged(),
    project.totalPledgeDebt()
  ]);
  expect(pool + debt, "不变式2: Floor_Pool + debt >= F x S_total").to.be.gte(floor * supply / WAD);
  expect(pool, "不变式4: Floor_Pool <= R_cash").to.be.lte(reserve);
  expect(pledged, "新增质押准入: S_pledged <= 70%").to.be.lte(supply * 70n / 100n);
}

describe("SeedXProject pledge-buy", function () {
  it("allows deployed contracts to pledge-buy", async function () {
    const { project, usdt, user } = await deployTradingFixture();
    const Caller = await ethers.getContractFactory("ContractCaller");
    const caller = await Caller.deploy();
    const callerAddress = await caller.getAddress();
    const projectAddress = await project.getAddress();
    const pledgeToken = units("10000");

    await project.connect(user).transfer(callerAddress, pledgeToken);
    await usdt.mint(callerAddress, units("1000"));
    await caller.callTarget(
      await usdt.getAddress(),
      usdt.interface.encodeFunctionData("approve", [projectAddress, ethers.MaxUint256])
    );

    await expect(caller.callTarget(
      projectAddress,
      project.interface.encodeFunctionData("pledgeBuy", [
        pledgeToken,
        units("50000"),
        ethers.MaxUint256
      ])
    )).to.emit(project, "PledgeCreated");

    const position = await project.pledgePosition(callerAddress);
    expect(position.amount).to.equal(pledgeToken);
    expect(position.debt).to.equal(units("10"));
  });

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

  it("fully unpledges principal and preserves cash-plus-receivable accounting exactly", async function () {
    const { project, usdt, user } = await deployTradingFixture();
    const pledgeToken = units("10000");
    await project.connect(user).pledgeBuy(pledgeToken, units("50000"), ethers.MaxUint256);

    const positionBefore = await project.pledgePosition(user.address);
    const poolBefore = await project.floorPool();
    const reserveBefore = await project.reserveCash();
    const debtBefore = await project.totalPledgeDebt();
    const stableBefore = await usdt.balanceOf(user.address);
    expect(positionBefore.debt).to.equal(debtBefore);

    await expect(project.connect(user).unpledge(positionBefore.amount))
      .to.emit(project, "Unpledged")
      .withArgs(user.address, positionBefore.amount, positionBefore.debt, await project.floorPrice());

    const positionAfter = await project.pledgePosition(user.address);
    expect(positionAfter.amount).to.equal(0n);
    expect(positionAfter.debt).to.equal(0n);
    expect(await project.supplyPledged()).to.equal(0n);
    expect(await project.totalPledgeDebt()).to.equal(0n);
    expect(await project.floorPool()).to.equal(poolBefore + debtBefore);
    expect(await project.reserveCash()).to.equal(reserveBefore + debtBefore);
    expect(await usdt.balanceOf(user.address)).to.equal(stableBefore - debtBefore);
    expect(await project.floorPool()).to.be.lte(await project.reserveCash());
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


  it("R1：pledgeBuy 在平坦段退化到 F×新增币数 保护项", async function () {
    const { project, curve, user } = await deployTradingFixture();

    const thetaBps = await project.floorAllocationBps();
    expect(thetaBps).to.be.gt(0n);
    expect(thetaBps).to.be.lt(10_000n);   // 该曲线 θ ≈ 19.9%

    const pledgeToken = units("10000");
    const buyToken = units("50000");
    const [supply, floor, poolBefore] = await Promise.all([
      project.totalSupply(), project.floorPrice(), project.floorPool()
    ]);

    // 平坦段上 curveCost = F × buyToken，故 θ×curveCost < F×buyToken，max() 应取保护项
    const curveCost = await curve.buyCost(supply, buyToken, floor);
    const byCurve = curveCost * thetaBps / 10_000n;
    const baseline = floor * (supply + buyToken) / WAD - floor * supply / WAD;
    expect(byCurve).to.be.lt(baseline);

    const floorRelease = pledgeToken * floor / WAD;
    await project.connect(user).pledgeBuy(pledgeToken, buyToken, ethers.MaxUint256);

    // 分配额取 baseline，扣掉释放项后地板池净增不少于 baseline - floorRelease
    expect(await project.floorPool() - poolBefore).to.be.gte(baseline - floorRelease);
    await assertPledgeInvariants(project, floor);
  });

  it("R1：价格抬升后 pledgeBuy 走 θ，地板贡献高于旧公式", async function () {
    const { project, usdt, curve, user } = await deployTradingFixture();
    const thetaBps = await project.floorAllocationBps();
    await usdt.mint(user.address, units("20000000"));

    // 买到 θ 起作用的区间：θ×curveCost > F×buyToken，即均价 > F/θ
    const probe = units("50000");
    let bound = false;
    for (let i = 0; i < 40 && !bound; i++) {
      await project.connect(user).buy(units("500000"), 0);
      const [sup, f] = await Promise.all([project.totalSupply(), project.floorPrice()]);
      const cost = await curve.buyCost(sup, probe, f);
      bound = cost * thetaBps / 10_000n > probe * f / WAD;
    }
    expect(bound, "未能进入 θ 生效区间").to.equal(true);

    const pledgeToken = units("10000");
    const buyToken = probe;
    const [supply, floor, poolBefore, reserveBefore, buyFeeRate] = await Promise.all([
      project.totalSupply(), project.floorPrice(), project.floorPool(),
      project.reserveCash(), project.buyFeeRate()
    ]);

    const curveCost = await curve.buyCost(supply, buyToken, floor);
    const byCurve = curveCost * thetaBps / 10_000n;   // θ × curveCost
    const baseline = floor * (supply + buyToken) / WAD - floor * supply / WAD;
    expect(byCurve).to.be.gt(baseline);               // θ 路径生效

    const fee = (curveCost * buyFeeRate + 999_999n) / 1_000_000n;
    const feeFloorPart = fee * 6_000n / 10_000n;      // feeFloorBps
    const feeNodePart = fee * 2_000n / 10_000n;       // feeNodeBps
    const floorRelease = pledgeToken * floor / WAD;

    await project.connect(user).pledgeBuy(pledgeToken, buyToken, ethers.MaxUint256);
    const delta = await project.floorPool() - poolBefore;

    // delta = byCurve + feeFloorPart + (feeNodePart - 已分发) - floorRelease，未分发部分 ∈ [0, feeNodePart]
    expect(delta).to.be.gte(byCurve + feeFloorPart - floorRelease);
    expect(delta).to.be.lte(byCurve + feeFloorPart + feeNodePart - floorRelease);

    // θ 相对旧公式的净增量
    expect(byCurve - baseline).to.be.gt(0n);
    await assertPledgeInvariants(project, floor);
    expect(await project.reserveCash()).to.be.gt(reserveBefore - floorRelease);
  });

  it("R1：pledgeBuy 的地板贡献不低于等额 buy 的地板贡献", async function () {
    // 同一条曲线、同一起点，铸出同样多的币：两条路径的 θ 分配额应当一致
    const a = await deployTradingFixture();
    const b = await deployTradingFixture();

    const buyToken = units("50000");
    const supply = await a.project.totalSupply();
    const floor = await a.project.floorPrice();
    const thetaBps = await a.project.floorAllocationBps();
    const curveCost = await a.curve.buyCost(supply, buyToken, floor);

    // buy 路径：给足现金铸出同样多的币
    const buyFeeRate = await b.project.buyFeeRate();
    const cashIn = curveCost * 1_000_000n / (1_000_000n - buyFeeRate) + 1n;

    const aBefore = await a.project.floorPool();
    await a.project.connect(a.user).pledgeBuy(units("10000"), buyToken, ethers.MaxUint256);
    const aDelta = await a.project.floorPool() - aBefore;

    const bBefore = await b.project.floorPool();
    await b.project.connect(b.user).buy(cashIn, 0);
    const bDelta = await b.project.floorPool() - bBefore;

    // pledgeBuy 额外释放了 F × 质押量，扣回后两者的曲线侧分配应当同阶
    const floorRelease = units("10000") * floor / WAD;
    const aAlloc = aDelta + floorRelease;
    const expected = curveCost * thetaBps / 10_000n;
    expect(aAlloc).to.be.gte(expected);
    expect(bDelta).to.be.gte(expected);
    // 两条路径的分配额相对偏差 < 1%（差异仅来自手续费基数：cashIn 对 curveCost）
    const diff = aAlloc > bDelta ? aAlloc - bDelta : bDelta - aAlloc;
    expect(diff * 100n / expected).to.be.lt(1n);
  });

  stressIt("caps new pledges at 70 percent without blocking sells that passively raise the ratio", async function () {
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

    await expect(project.connect(user).sell(units("1"), 0)).to.emit(project, "Sell");
    expect(await project.supplyPledged() * 100n).to.be.gt(await project.totalSupply() * 70n);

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

  stressIt("R1 网格验证：跨价位/质押量/买入倍数的 pledgeBuy 全程守恒", async function () {
    this.timeout(300000);
    let executed = 0, thetaBound = 0, baselineBound = 0, skipped = 0;
    const gates = {};
    let minMarketMargin = null, minSurplus = null, maxSurplus = null;

    // 每个价位用独立 fixture，避免供应跨价位累积撞到曲线终点
    for (const climb of [units("0"), units("80000"), units("200000"), units("400000")]) {
      const { project, usdt, curve, user } = await deployTradingFixture();
      const thetaBps = await project.floorAllocationBps();
      await usdt.mint(user.address, units("5000000"));
      if (climb > 0n) await project.connect(user).buy(climb, 0);

      for (const target of [units("200000"), units("800000"), units("2000000")]) {
        for (const buyMultiple of [2n, 3n, 5n]) {
          // 质押量不得超过余额；起步阶段余额较小，按 60% 余额收敛
          const bal = await project.balanceOf(user.address);
          const cap = bal * 60n / 100n;
          const pledgeToken = target < cap ? target : cap;
          if (pledgeToken === 0n) { skipped++; continue; }
          const buyToken = pledgeToken * buyMultiple;
          const [supply, floor, poolBefore] = await Promise.all([
            project.totalSupply(), project.floorPrice(), project.floorPool()
          ]);

          const curveCost = await curve.buyCost(supply, buyToken, floor);
          const byCurve = curveCost * thetaBps / 10_000n;
          const baseline = floor * (supply + buyToken) / WAD - floor * supply / WAD;
          const alloc = byCurve > baseline ? byCurve : baseline;
          const floorRelease = pledgeToken * floor / WAD;

          try {
            await project.connect(user).pledgeBuy(pledgeToken, buyToken, ethers.MaxUint256);
          } catch (e) {
            // 自付比例、质押上限等合约既有闸门触发属正常，不计为失败
            skipped++;
            const m = (e.shortMessage || e.message || "").match(/custom error '([A-Za-z]+)/);
            const key = m ? m[1] : "other";
            gates[key] = (gates[key] || 0) + 1;
            continue;
          }
          executed++;
          if (byCurve > baseline) thetaBound++; else baselineBound++;

          // 地板池净增下界：θ 分配额扣掉质押释放项（手续费贡献只会让它更高）
          expect(await project.floorPool() - poolBefore).to.be.gte(alloc - floorRelease);
          await assertPledgeInvariants(project, floor);

          const [pool, reserve, sup, pl] = await Promise.all([
            project.floorPool(), project.reserveCash(), project.totalSupply(), project.supplyPledged()
          ]);
          const margin = reserve - pool;
          if (minMarketMargin === null || margin < minMarketMargin) minMarketMargin = margin;
          const committed = floor * (sup - pl) / WAD;
          const surplus = Number(pool - committed) / Number(committed) * 100;
          if (minSurplus === null || surplus < minSurplus) minSurplus = surplus;
          if (maxSurplus === null || surplus > maxSurplus) maxSurplus = surplus;

          const pos = await project.pledgePosition(user.address);
          if (pos.amount > 0n) await project.connect(user).unpledge(pos.amount);
        }
      }
    }

    console.log(`      执行 ${executed} 例（θ 生效 ${thetaBound} / 保护项 ${baselineBound}）` +
      `，闸门跳过 ${skipped} ${JSON.stringify(gates)}`);
    console.log(`      Market_Pool 最小余量 ${ethers.formatUnits(minMarketMargin, 18)} U` +
      `，地板池盈余区间 [${minSurplus.toFixed(2)}%, ${maxSurplus.toFixed(2)}%]`);
    expect(executed).to.be.gte(30);
    expect(thetaBound).to.be.gte(3);
    expect(baselineBound).to.be.gte(3);
    expect(minMarketMargin).to.be.gte(0n);
  });
});
