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
    floorPrice,
    reserveCash,
    stableBalance
  ] = await Promise.all([
    project.totalSupply(),
    project.supplyUserTotal(),
    project.supplyNode(),
    project.supplyPledged(),
    project.floorPool(),
    project.floorPrice(),
    project.reserveCash(),
    stable.balanceOf(projectAddress)
  ]);

  expect(totalSupply, `${label}: supply composition`).to.equal(userSupply + nodeSupply + pledgedSupply);

  const redeemableSupply = totalSupply - pledgedSupply;
  expect(floorPool, `${label}: floor commitment`).to.be.gte(floorPrice * redeemableSupply / WAD);
  expect(reserveCash, `${label}: reserve covers floor pool`).to.be.gte(floorPool);

  const curveLiability = await curve.effectiveAreaBetween(0, totalSupply, floorPrice);
  const pledgedCredit = floorPrice * pledgedSupply / WAD;
  const cashLiability = curveLiability > pledgedCredit ? curveLiability - pledgedCredit : 0n;
  expect(reserveCash, `${label}: reserve covers curve liability`).to.be.gte(cashLiability);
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
      altTokenPerNode: 0,
      buyFeeRate: 20_000,
      sellFeeRate: 20_000,
      profitTaxRate: 100_000,
      minSingleBuy: stableUnits("1"),
      feeFloorBps: 7000,
      feeNodeBps: 1500,
      feeIssuerBps: 750,
      feePlatformBps: 750,
      taxFloorBps: 7000,
      taxNodeBps: 1500,
      taxIssuerBps: 750,
      taxPlatformBps: 750,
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
    expect(await project.totalSupply()).to.equal(30_977_137_168_401_356_566_483_452n);
    expect(await project.balanceOf(buyer.address)).to.equal(977_137_168_401_356_566_483_452n);

    const liveSupplyBefore = await project.totalSupply();
    const liveRequestedToken = liveSupplyBefore * 15_000n / 10_000n;
    const livePledgeToken = await project.balanceOf(buyer.address) / 2n;
    expect(liveRequestedToken).to.equal(46_465_705_752_602_034_849_725_178n);
    expect(livePledgeToken).to.equal(488_568_584_200_678_283_241_726n);

    const liveFloorPrice = await project.floorPrice();
    const liveCurveCost = await curve.buyCost(
      liveSupplyBefore,
      liveRequestedToken,
      liveFloorPrice
    );
    expect(liveCurveCost).to.equal(83_972_831_989n);
    const liveFee = (liveCurveCost * 20_000n + 999_999n) / 1_000_000n;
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
      units("98"),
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
