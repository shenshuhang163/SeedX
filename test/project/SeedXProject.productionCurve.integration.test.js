const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const {
  standardProductionCurve,
  standardProductionParamsHash
} = require("../../scripts/lib/curve");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;
const WAD = 10n ** 18n;
const STABLE_UNIT_6 = 10n ** 6n;
const CHUNK_SIZE = 64;
const EIP_7825_TRANSACTION_GAS_CAP = 16_777_216n;

function units(value) {
  return ethers.parseUnits(value, 18);
}

function deterministicWallet(index) {
  const privateKey = ethers.zeroPadValue(ethers.toBeHex(20_000n + BigInt(index)), 32);
  return new ethers.Wallet(privateKey, ethers.provider);
}

function productionCurve() {
  return standardProductionCurve(WAD, WAD);
}

async function assertTradingAccounting(project, stable, curve, label) {
  const projectAddress = await project.getAddress();
  const [
    totalSupply,
    userSupply,
    nodeSupply,
    pledgedSupply,
    floorPool,
    totalPledgeDebt,
    floorPrice,
    reserveCash,
    stableBalance
  ] = await Promise.all([
    project.totalSupply(),
    project.supplyUserTotal(),
    project.supplyNode(),
    project.supplyPledged(),
    project.floorPool(),
    project.totalPledgeDebt(),
    project.floorPrice(),
    project.reserveCash(),
    stable.balanceOf(projectAddress)
  ]);

  expect(totalSupply, `${label}: supply composition`).to.equal(userSupply + nodeSupply + pledgedSupply);

  expect(
    floorPool + totalPledgeDebt,
    `${label}: floor commitment`
  ).to.be.gte(floorPrice * totalSupply / WAD);
  expect(reserveCash, `${label}: reserve covers floor pool`).to.be.gte(floorPool);

  const curveLiability = await curve.effectiveAreaBetween(0, totalSupply, floorPrice);
  expect(
    reserveCash + totalPledgeDebt,
    `${label}: reserve plus pledge receivable covers curve liability`
  ).to.be.gte(curveLiability);
  expect(stableBalance, `${label}: stable balance covers reserve`).to.be.gte(reserveCash);
}

const productionCurveDescribe = process.env.SOLIDITY_COVERAGE ? describe.skip : describe;

productionCurveDescribe("SeedXProject production curve integration", function () {
  this.timeout(180_000);

  it("executes unrestricted large buy, pledge-buy, and sell transactions below the EIP-7825 gas cap", async function () {
    const [issuer, platform, buyer] = await ethers.getSigners();
    const curvePoints = standardProductionCurve(WAD, STABLE_UNIT_6);
    const curveParamsHash = standardProductionParamsHash(ethers, curvePoints.params);
    const stableUnits = (value) => ethers.parseUnits(value, 6);

    const ChunkedCurveTable = await ethers.getContractFactory("ChunkedCurveTable");
    const curve = await ChunkedCurveTable.deploy(curveParamsHash, issuer.address);
    for (let start = 0; start < curvePoints.supplies.length; start += CHUNK_SIZE) {
      await curve.appendPoints(
        curvePoints.supplies.slice(start, start + CHUNK_SIZE),
        curvePoints.prices.slice(start, start + CHUNK_SIZE)
      );
    }
    await curve.finalize();

    const MockSixDecimalToken = await ethers.getContractFactory("MockSixDecimalToken");
    const stable = await MockSixDecimalToken.deploy();
    const MockGraduationAdapter = await ethers.getContractFactory("MockGraduationAdapter");
    const adapter = await MockGraduationAdapter.deploy();
    const { project } = await deploySeedXProject(issuer);
    const projectAddress = await project.getAddress();

    await project.initialize({
      issuer: issuer.address,
      platformPayout: platform.address,
      stableToken: await stable.getAddress(),
      curveTable: await curve.getAddress(),
      graduationAdapter: await adapter.getAddress(),
      altToken: ethers.ZeroAddress,
      tokenName: "SeedX Large Production Trades",
      tokenSymbol: "SDXL",
      nodeCount: 150,
      nodePrice: stableUnits("200"),
      fOpen: stableUnits("0.001"),
      nodeSaleDuration: 7 * DAY,
      maxNodesPerAddress: 150,
      nodeVestingCliffDuration: 30 * DAY,
      nodeVestingTotalDuration: 365 * DAY,
      governanceVotingPeriod: 7 * DAY,
      governanceTimelock: DAY,
      graduationMinTradingDuration: 180 * DAY,
      graduationNotice: 7 * DAY,
      graduationVolumeWindow: 30 * DAY,
      graduationTurnoverThresholdBps: 1_000,
      altTokenPerNode: 0,
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000,
      minSingleBuy: stableUnits("1"),
    feeFloorBps: 6000,
    feeNodeBps: 2000,
    feeIssuerBps: 1000,
    feePlatformBps: 1000,
    taxFloorBps: 6000,
    taxNodeBps: 2000,
    taxIssuerBps: 1000,
    taxPlatformBps: 1000,
      curveParamsHash
    });

    await stable.mint(issuer.address, stableUnits("30000"));
    await stable.connect(issuer).approve(projectAddress, ethers.MaxUint256);
    await project.connect(issuer).subscribeNode(100);
    await project.connect(issuer).subscribeNode(50);
    expect(await project.totalSupply()).to.equal(units("30000000"));

    await stable.mint(buyer.address, stableUnits("10000000"));
    await stable.connect(buyer).approve(projectAddress, ethers.MaxUint256);

    const ordinaryBuyReceipt = await (
      await project.connect(buyer).buy(stableUnits("1000"), 0)
    ).wait();
    expect(ordinaryBuyReceipt.gasUsed).to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    expect(await project.totalSupply()).to.equal(30_967_694_431_241_212_499_883_158n);
    expect(await project.balanceOf(buyer.address)).to.equal(967_694_431_241_212_499_883_158n);

    // Reproduce the live acceptance ordering: a full-range theta buy first, followed by a
    // small pledge-buy at the ratcheted floor. Keep it behind a snapshot so the established
    // large-trade vectors below remain unchanged.
    const beforeThetaSequence = await network.provider.send("evm_snapshot");
    const thetaReceipt = await (
      await project.connect(buyer).buy(stableUnits("750000"), 0, { gasLimit: 12_000_000n })
    ).wait();
    expect(thetaReceipt.gasUsed).to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    const thetaPledgeToken = units("10000");
    const thetaBuyToken = units("50000");
    const thetaFloor = await project.floorPrice();
    const thetaCurveCost = await curve.buyCost(
      await project.totalSupply(),
      thetaBuyToken,
      thetaFloor
    );
    const thetaFee = (thetaCurveCost * 30_000n + 999_999n) / 1_000_000n;
    const thetaBorrowed = thetaPledgeToken * thetaFloor / WAD;
    const thetaUserPay = thetaCurveCost - thetaBorrowed + thetaFee;
    await project.connect(buyer).pledgeBuy.staticCall(
      thetaPledgeToken,
      thetaBuyToken,
      thetaUserPay,
      { gasLimit: 12_000_000n }
    );
    const thetaPledgeReceipt = await (
      await project.connect(buyer).pledgeBuy(
        thetaPledgeToken,
        thetaBuyToken,
        thetaUserPay,
        { gasLimit: 12_000_000n }
      )
    ).wait();
    expect(thetaPledgeReceipt.gasUsed).to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    await assertTradingAccounting(project, stable, curve, "post-theta pledge-buy");
    expect(await network.provider.send("evm_revert", [beforeThetaSequence])).to.equal(true);

    const liveSupplyBefore = await project.totalSupply();
    const liveRequestedToken = liveSupplyBefore * 15_000n / 10_000n;
    const livePledgeToken = await project.balanceOf(buyer.address) / 2n;
    expect(liveRequestedToken).to.equal(46_451_541_646_861_818_749_824_737n);
    expect(livePledgeToken).to.equal(483_847_215_620_606_249_941_579n);

    const liveFloorPrice = await project.floorPrice();
    const liveCurveCost = await curve.buyCost(
      liveSupplyBefore,
      liveRequestedToken,
      liveFloorPrice
    );
    expect(liveCurveCost).to.equal(69_122_705_262n);
    const liveFee = (liveCurveCost * 30_000n + 999_999n) / 1_000_000n;
    const liveBorrowed = livePledgeToken * liveFloorPrice / WAD;
    const liveUserPay = liveCurveCost - liveBorrowed + liveFee;
    const stableBeforeLivePledge = await stable.balanceOf(buyer.address);
    const livePledgeReceipt = await (
      await project.connect(buyer).pledgeBuy(livePledgeToken, liveRequestedToken, liveUserPay)
    ).wait();
    expect(livePledgeReceipt.gasUsed).to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    expect(stableBeforeLivePledge - await stable.balanceOf(buyer.address)).to.equal(liveUserPay);
    expect(await project.totalSupply()).to.equal(liveSupplyBefore + liveRequestedToken);
    let livePosition = await project.pledgePosition(buyer.address);
    expect(livePosition.amount).to.equal(livePledgeToken);
    expect(livePosition.debt).to.equal(liveBorrowed);
    await assertTradingAccounting(project, stable, curve, "live exact-token pledge-buy");

    const liveSellAmount = await project.balanceOf(buyer.address);
    const liveSellReceipt = await (
      await project.connect(buyer).sell(liveSellAmount, 0)
    ).wait();
    expect(liveSellReceipt.gasUsed).to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    expect(await project.totalSupply()).to.equal(await project.supplyNode() + await project.supplyPledged());
    await assertTradingAccounting(project, stable, curve, "live exact-token reverse sell");

    const largeBuyReceipt = await (
      await project.connect(buyer).buy(stableUnits("100000"), 0)
    ).wait();
    expect(largeBuyReceipt.gasUsed).to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    expect(await project.totalSupply()).to.be.gt(curvePoints.params.x2);
    await assertTradingAccounting(project, stable, curve, "large production-curve buy");

    const pledgeReceipt = await (
      await project.connect(buyer).pledgeBuy(units("5000000"), units("250000000"), ethers.MaxUint256)
    ).wait();
    expect(pledgeReceipt.gasUsed).to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    expect(await project.totalSupply()).to.be.gt(curvePoints.params.sRef);
    await assertTradingAccounting(project, stable, curve, "large production-curve pledge-buy");

    const sellAmount = await project.balanceOf(buyer.address);
    const largeSellReceipt = await (
      await project.connect(buyer).sell(sellAmount, 0)
    ).wait();
    expect(largeSellReceipt.gasUsed).to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    expect(await project.totalSupply()).to.equal(await project.supplyNode() + await project.supplyPledged());
    await assertTradingAccounting(project, stable, curve, "large production-curve sell");
  });

  it("completes trading, pledge, and graduation flows with the finalized 513-point curve within gas ceilings", async function () {
    const [issuer, platform, buyer, caller] = await ethers.getSigners();
    const curvePoints = productionCurve();
    const curveParamsHash = standardProductionParamsHash(ethers, curvePoints.params);

    const ChunkedCurveTable = await ethers.getContractFactory("ChunkedCurveTable");
    const curve = await ChunkedCurveTable.deploy(curveParamsHash, issuer.address);
    for (let start = 0; start < curvePoints.supplies.length; start += CHUNK_SIZE) {
      await curve.appendPoints(
        curvePoints.supplies.slice(start, start + CHUNK_SIZE),
        curvePoints.prices.slice(start, start + CHUNK_SIZE)
      );
    }
    await curve.finalize();

    expect(await curve.finalized()).to.equal(true);
    expect(await curve.pointCount()).to.equal(513n);
    expect(await curve.pointsHash()).to.equal(ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(
        ["uint256[]", "uint256[]"],
        [curvePoints.supplies, curvePoints.prices]
      )
    ));

    const MockUSDT = await ethers.getContractFactory("MockUSDT");
    const stable = await MockUSDT.deploy();
    const MockGraduationAdapter = await ethers.getContractFactory("MockGraduationAdapter");
    const adapter = await MockGraduationAdapter.deploy();
    const { project } = await deploySeedXProject(issuer);
    const projectAddress = await project.getAddress();

    await project.initialize({
      issuer: issuer.address,
      platformPayout: platform.address,
      stableToken: await stable.getAddress(),
      curveTable: await curve.getAddress(),
      graduationAdapter: await adapter.getAddress(),
      altToken: ethers.ZeroAddress,
      tokenName: "SeedX Production Curve",
      tokenSymbol: "SDXP",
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
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000,
      minSingleBuy: units("1"),
      feeFloorBps: 6000,
      feeNodeBps: 2000,
      feeIssuerBps: 1000,
      feePlatformBps: 1000,
      taxFloorBps: 6000,
      taxNodeBps: 2000,
      taxIssuerBps: 1000,
      taxPlatformBps: 1000,
      curveParamsHash
    });

    let finalSubscriptionReceipt;
    for (let i = 0; i < 50; i++) {
      const node = deterministicWallet(i);
      await network.provider.send("hardhat_setBalance", [node.address, "0x1000000000000000000"]);
      await stable.mint(node.address, units("600"));
      await stable.connect(node).approve(projectAddress, ethers.MaxUint256);
      finalSubscriptionReceipt = await (await project.connect(node).subscribeNode(3)).wait();
    }

    expect(await project.projectState()).to.equal(2n);
    expect(await project.nodeSold()).to.equal(150n);
    expect(await project.totalSupply()).to.equal(units("30000000"));
    expect(finalSubscriptionReceipt.gasUsed).to.be.lt(1_500_000n);
    await assertTradingAccounting(project, stable, curve, "node sale to Trading");

    await stable.mint(buyer.address, units("1000000"));
    await stable.connect(buyer).approve(projectAddress, ethers.MaxUint256);

    const expectedTokenOut = await curve.tokensForCash(
      await project.totalSupply(),
      units("97"),
      await project.floorPrice()
    );
    const buyReceipt = await (await project.connect(buyer).buy(units("100"), 0)).wait();
    expect(await project.balanceOf(buyer.address)).to.equal(expectedTokenOut);
    expect(buyReceipt.gasUsed).to.be.lt(4_000_000n);
    await assertTradingAccounting(project, stable, curve, "production-curve buy");

    const supplyBeforeSell = await project.totalSupply();
    const sellReceipt = await (await project.connect(buyer).sell(units("20000"), 0)).wait();
    expect(await project.totalSupply()).to.equal(supplyBeforeSell - units("20000"));
    expect(sellReceipt.gasUsed).to.be.lt(1_500_000n);
    await assertTradingAccounting(project, stable, curve, "production-curve sell");

    const pledgeReceipt = await (
      await project.connect(buyer).pledgeBuy(units("20000"), units("50000"), ethers.MaxUint256)
    ).wait();
    let position = await project.pledgePosition(buyer.address);
    expect(position.amount).to.equal(units("20000"));
    expect(position.debt).to.equal(units("20"));
    expect(pledgeReceipt.gasUsed).to.be.lt(1_750_000n);
    await assertTradingAccounting(project, stable, curve, "production-curve pledge-buy");

    const unpledgeReceipt = await (await project.connect(buyer).unpledge(units("5000"))).wait();
    position = await project.pledgePosition(buyer.address);
    expect(position.amount).to.equal(units("15000"));
    expect(position.debt).to.equal(units("15"));
    expect(unpledgeReceipt.gasUsed).to.be.lt(1_250_000n);
    await assertTradingAccounting(project, stable, curve, "production-curve partial unpledge");

    await network.provider.send("evm_increaseTime", [180 * DAY + 1]);
    await network.provider.send("evm_mine");
    const triggerReceipt = await (await project.connect(issuer).triggerGraduation()).wait();
    expect(await project.projectState()).to.equal(3n);
    expect(await project.volume30d()).to.equal(0n);
    expect(triggerReceipt.gasUsed).to.be.lt(500_000n);

    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");

    const supplyBeforeGraduation = await project.totalSupply();
    const userSupplyBeforeGraduation = await project.supplyUserTotal();
    const nodeSupplyBeforeGraduation = await project.supplyNode();
    const pledgedBurned = await project.supplyPledged();
    const migratedCash = await project.reserveCash();
    const projectStableBefore = await stable.balanceOf(projectAddress);
    const graduationReceipt = await (await project.executeGraduation()).wait();

    expect(await project.projectState()).to.equal(4n);
    expect(await project.reserveCash()).to.equal(0n);
    expect(await project.floorPool()).to.equal(0n);
    expect(await project.supplyPledged()).to.equal(0n);
    expect(await project.supplyUserTotal()).to.equal(userSupplyBeforeGraduation);
    expect(await project.supplyNode()).to.equal(nodeSupplyBeforeGraduation);
    expect(await project.totalSupply()).to.equal(supplyBeforeGraduation - pledgedBurned);
    expect(await project.totalSupply()).to.equal(userSupplyBeforeGraduation + nodeSupplyBeforeGraduation);
    expect(await stable.balanceOf(projectAddress)).to.equal(projectStableBefore - migratedCash);
    expect(await stable.balanceOf(await adapter.getAddress())).to.equal(migratedCash);
    expect(graduationReceipt.gasUsed).to.be.lt(750_000n);

    const pool = await adapter.pools(await project.graduatedPoolId());
    expect(pool.project).to.equal(projectAddress);
    expect(pool.token).to.equal(projectAddress);
    expect(pool.stableToken).to.equal(await stable.getAddress());
    expect(pool.stableAmount).to.equal(migratedCash);
    expect(pool.tokenAmount).to.equal(0n);
  });
});
