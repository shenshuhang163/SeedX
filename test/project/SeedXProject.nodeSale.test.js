const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("SeedXProject node sale", function () {
  async function deployFixture(overrides = {}) {
    const [issuer, platform, alice, bob] = await ethers.getSigners();

    const USDT = await ethers.getContractFactory("MockUSDT");
    const usdt = overrides.stableTokenContract ?? await USDT.deploy();

    const Alt = await ethers.getContractFactory("MockUSDT");
    const alt = overrides.altTokenContract ?? await Alt.deploy();

    const CurveTable = await ethers.getContractFactory("CurveTable");
    const curve = await CurveTable.deploy(
      ethers.keccak256(ethers.toUtf8Bytes("standard")),
      [units("0"), units("50000000"), units("100000000")],
      [units("0.001"), units("0.001"), units("0.002")],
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
      altToken: overrides.altToken === false ? ethers.ZeroAddress : await alt.getAddress(),
      tokenName: "SeedX Demo",
      tokenSymbol: "SDX",
      nodeCount: overrides.nodeCount ?? 100,
      nodePrice: overrides.nodePrice ?? units("100"),
      fOpen: overrides.fOpen ?? units("0.001"),
      nodeSaleDuration: overrides.nodeSaleDuration ?? 7 * DAY,
      maxNodePurchaseBps: overrides.maxNodePurchaseBps ?? 200,
      maxSingleTradeBps: overrides.maxSingleTradeBps ?? 100,
      nodeVestingCliffDuration: overrides.nodeVestingCliffDuration ?? 30 * DAY,
      nodeVestingTotalDuration: overrides.nodeVestingTotalDuration ?? 365 * DAY,
      governanceVotingPeriod: overrides.governanceVotingPeriod ?? 7 * DAY,
      governanceTimelock: overrides.governanceTimelock ?? DAY,
      graduationMinTradingDuration: overrides.graduationMinTradingDuration ?? 180 * DAY,
      graduationNotice: overrides.graduationNotice ?? 7 * DAY,
      graduationVolumeWindow: overrides.graduationVolumeWindow ?? 30 * DAY,
      altTokenPerNode: overrides.altToken === false ? 0 : units("10"),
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
      curveParamsHash: ethers.keccak256(ethers.toUtf8Bytes("standard"))
    };

    const { project } = await deploySeedXProject();
    await project.initialize(config);

    for (const user of [alice, bob]) {
      await usdt.mint(user.address, units("1000000"));
      await usdt.connect(user).approve(await project.getAddress(), ethers.MaxUint256);
      await alt.mint(user.address, units("1000000"));
      await alt.connect(user).approve(await project.getAddress(), ethers.MaxUint256);
    }

    return { project, usdt, alt, issuer, platform, alice, bob, config };
  }

  it("accepts node subscriptions and enforces per-address cap", async function () {
    const { project, alice, config } = await deployFixture();

    await expect(project.connect(alice).subscribeNode(2))
      .to.emit(project, "NodeSubscribed")
      .withArgs(alice.address, 2, config.nodePrice * 2n, units("200000"), units("20"));

    expect(await project.nodeSold()).to.equal(2n);
    expect(await project.nodeSoldBy(alice.address)).to.equal(2n);

    await expect(project.connect(alice).subscribeNode(1)).to.be.revertedWithCustomError(project, "PerAddressNodeLimit");
  });

  it("finalizes automatically when nodes sell out", async function () {
    const { project, alice, config } = await deployFixture({ nodeCount: 100, altToken: false, maxNodePurchaseBps: 10_000 });

    await project.connect(alice).subscribeNode(100);

    expect(await project.projectState()).to.equal(2n);
    expect(await project.supplyNode()).to.equal(units("10000000"));
    expect(await project.balanceOf(await project.getAddress())).to.equal(units("10000000"));
    expect(await project.floorPool()).to.equal(config.nodePrice * 100n);
    expect(await project.reserveCash()).to.equal(config.nodePrice * 100n);
    expect(await project.floorPrice()).to.equal(units("0.001"));
  });

  it("allows anyone to mark failed sale after deadline and users pull refunds", async function () {
    const { project, usdt, alt, alice, bob } = await deployFixture();

    await project.connect(alice).subscribeNode(2);
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");

    await expect(project.connect(bob).markLaunchFailed()).to.emit(project, "LaunchFailed");
    expect(await project.projectState()).to.equal(1n);

    const beforeUsdt = await usdt.balanceOf(alice.address);
    const beforeAlt = await alt.balanceOf(alice.address);

    await expect(project.connect(alice).claimRefund())
      .to.emit(project, "RefundClaimed")
      .withArgs(alice.address, units("200"), 0);

    expect(await usdt.balanceOf(alice.address)).to.equal(beforeUsdt + units("200"));
    expect(await alt.balanceOf(alice.address)).to.equal(beforeAlt);
    await expect(project.connect(alice).claimAltToken())
      .to.emit(project, "AltTokenClaimed")
      .withArgs(alice.address, units("20"));
    expect(await alt.balanceOf(alice.address)).to.equal(beforeAlt + units("20"));
    expect(await project.nodeSoldBy(alice.address)).to.equal(0n);
  });

  it("accounts for actual Alt Token custody and supports recipient-tax releases", async function () {
    const TaxToken = await ethers.getContractFactory("MockTaxToken");
    const alt = await TaxToken.deploy(1000, false);
    const { project, alice, bob } = await deployFixture({ altTokenContract: alt });

    await expect(project.connect(alice).subscribeNode(2))
      .to.emit(project, "NodeSubscribed")
      .withArgs(alice.address, 2, units("200"), units("200000"), units("18"));

    expect(await project.altTokenLocked(alice.address)).to.equal(units("18"));
    expect(await alt.balanceOf(await project.getAddress())).to.equal(units("18"));

    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(bob).markLaunchFailed();

    const balanceBefore = await alt.balanceOf(alice.address);
    await project.connect(alice).claimRefund();
    await project.connect(alice).claimAltToken();
    expect(await alt.balanceOf(alice.address) - balanceBefore).to.equal(units("16.2"));
    expect(await alt.balanceOf(await project.getAddress())).to.equal(0n);
  });

  it("rejects Alt Token releases that debit more than the scheduled custody amount", async function () {
    const TaxToken = await ethers.getContractFactory("MockTaxToken");
    const alt = await TaxToken.deploy(1000, true);
    const { project, alice, bob } = await deployFixture({ altTokenContract: alt });

    await project.connect(alice).subscribeNode(2);
    await alt.mint(await project.getAddress(), units("2"));
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(bob).markLaunchFailed();

    await expect(project.connect(alice).claimRefund()).to.emit(project, "RefundClaimed");
    await expect(project.connect(alice).claimAltToken())
      .to.be.revertedWithCustomError(project, "AltTokenTransferMismatch");
    expect(await alt.balanceOf(await project.getAddress())).to.equal(units("22"));
    expect(await project.altTokenLocked(alice.address)).to.equal(units("20"));
  });

  it("keeps stable refunds available when the Alt Token balance query fails", async function () {
    const ToggleToken = await ethers.getContractFactory("MockToggleToken");
    const alt = await ToggleToken.deploy();
    const { project, usdt, alice, bob } = await deployFixture({ altTokenContract: alt });

    await project.connect(alice).subscribeNode(2);
    await alt.setBalanceReadsDisabled(true);
    await network.provider.send("evm_increaseTime", [7 * DAY + 1]);
    await network.provider.send("evm_mine");
    await project.connect(bob).markLaunchFailed();

    const stableBefore = await usdt.balanceOf(alice.address);
    await expect(project.connect(alice).claimRefund()).to.emit(project, "RefundClaimed");
    expect(await usdt.balanceOf(alice.address)).to.equal(stableBefore + units("200"));
    await expect(project.connect(alice).claimAltToken()).to.be.revertedWith("balance disabled");
  });

  it("isolates Alt Token failures from trading and node-token release", async function () {
    const ToggleToken = await ethers.getContractFactory("MockToggleToken");
    const alt = await ToggleToken.deploy();
    const { project, alice, bob } = await deployFixture({
      altTokenContract: alt,
      maxNodePurchaseBps: 10_000
    });

    await project.connect(alice).subscribeNode(100);
    await alt.setBalanceReadsDisabled(true);
    await expect(project.connect(bob).buy(units("100"), 0)).to.emit(project, "Buy");

    await network.provider.send("evm_increaseTime", [365 * DAY + 1]);
    await network.provider.send("evm_mine");
    await expect(project.connect(alice).claimUnlocked()).to.emit(project, "UnlockedClaimed");
    await expect(project.connect(alice).claimAltToken()).to.be.revertedWith("balance disabled");
  });

  it("rejects stable tokens that do not transfer the exact requested amount", async function () {
    const TaxToken = await ethers.getContractFactory("MockTaxToken");
    for (const senderPaysExtra of [false, true]) {
      const stable = await TaxToken.deploy(1000, senderPaysExtra);
      const { project, alice } = await deployFixture({ stableTokenContract: stable });
      await expect(project.connect(alice).subscribeNode(2))
        .to.be.revertedWithCustomError(project, "StableTransferMismatch");
    }
  });
});
