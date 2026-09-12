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
      nodeCount: overrides.nodeCount ?? 150,
      nodePrice: overrides.nodePrice ?? units("200"),
      fOpen: overrides.fOpen ?? units("0.001"),
      nodeSaleDuration: overrides.nodeSaleDuration ?? 7 * DAY,
      maxNodesPerAddress: overrides.maxNodesPerAddress ?? 3,
      nodeVestingCliffDuration: overrides.nodeVestingCliffDuration ?? 30 * DAY,
      nodeVestingTotalDuration: overrides.nodeVestingTotalDuration ?? 365 * DAY,
      governanceVotingPeriod: overrides.governanceVotingPeriod ?? 7 * DAY,
      governanceTimelock: overrides.governanceTimelock ?? DAY,
      graduationMinTradingDuration: overrides.graduationMinTradingDuration ?? 180 * DAY,
      graduationNotice: overrides.graduationNotice ?? 7 * DAY,
      graduationVolumeWindow: overrides.graduationVolumeWindow ?? 30 * DAY,
      graduationTurnoverThresholdBps: overrides.graduationTurnoverThresholdBps ?? 1_000,
      altTokenPerNode: overrides.altToken === false ? 0 : units("10"),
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

    await expect(project.connect(alice).subscribeNode(3))
      .to.emit(project, "NodeSubscribed")
      .withArgs(alice.address, 3, config.nodePrice * 3n, units("600000"), units("30"));

    expect(await project.nodeSold()).to.equal(3n);
    expect(await project.nodeSoldBy(alice.address)).to.equal(3n);

    await expect(project.connect(alice).subscribeNode(1)).to.be.revertedWithCustomError(project, "PerAddressNodeLimit");
  });

  it("allows two sequential contract subscriptions in one outer transaction", async function () {
    const { project, usdt, alt } = await deployFixture({ maxNodesPerAddress: 150 });
    const Caller = await ethers.getContractFactory("ContractCaller");
    const caller = await Caller.deploy();
    const callerAddress = await caller.getAddress();
    const projectAddress = await project.getAddress();

    await usdt.mint(callerAddress, units("1000"));
    await alt.mint(callerAddress, units("100"));
    await caller.callTarget(
      await usdt.getAddress(),
      usdt.interface.encodeFunctionData("approve", [projectAddress, ethers.MaxUint256])
    );
    await caller.callTarget(
      await alt.getAddress(),
      alt.interface.encodeFunctionData("approve", [projectAddress, ethers.MaxUint256])
    );

    const subscribeOne = project.interface.encodeFunctionData("subscribeNode", [1]);
    await expect(caller.callTargetTwice(projectAddress, subscribeOne, subscribeOne))
      .to.emit(project, "NodeSubscribed");

    expect(await project.nodeSold()).to.equal(2n);
    expect(await project.nodeSoldBy(callerAddress)).to.equal(2n);
    expect(await project.altTokenLocked(callerAddress)).to.equal(units("20"));
  });

  it("does not retain the subscription lock after an outer-call revert", async function () {
    const { project, usdt, alice } = await deployFixture();
    const projectAddress = await project.getAddress();

    await usdt.connect(alice).approve(projectAddress, 0);
    await expect(project.connect(alice).subscribeNode(1)).to.be.reverted;

    await usdt.connect(alice).approve(projectAddress, ethers.MaxUint256);
    await expect(project.connect(alice).subscribeNode(1)).to.emit(project, "NodeSubscribed");
    expect(await project.nodeSoldBy(alice.address)).to.equal(1n);
  });

  it("prevents a reentrant Alt Token from overselling the final node", async function () {
    const ReentrantAlt = await ethers.getContractFactory("MockReentrantAltToken");
    const alt = await ReentrantAlt.deploy();
    const { project, usdt, alice, config } = await deployFixture({
      altTokenContract: alt,
      nodeCount: 100,
      nodePrice: units("300"),
      maxNodesPerAddress: 100
    });
    const Caller = await ethers.getContractFactory("ContractCaller");
    const caller = await Caller.deploy();
    const callerAddress = await caller.getAddress();
    const projectAddress = await project.getAddress();
    const altAddress = await alt.getAddress();

    await project.connect(alice).subscribeNode(99);
    await usdt.mint(callerAddress, units("1000"));
    await alt.mint(callerAddress, units("100"));
    await caller.callTarget(
      await usdt.getAddress(),
      usdt.interface.encodeFunctionData("approve", [projectAddress, ethers.MaxUint256])
    );
    await caller.callTarget(
      altAddress,
      alt.interface.encodeFunctionData("approve", [projectAddress, ethers.MaxUint256])
    );
    await usdt.mint(altAddress, units("1000"));
    await alt.mint(altAddress, units("100"));
    await alt.approveExternal(await usdt.getAddress(), projectAddress, ethers.MaxUint256);
    await alt.approveSelf(projectAddress, ethers.MaxUint256);
    await alt.configureCallback(
      projectAddress,
      project.interface.encodeFunctionData("subscribeNode", [1]),
      true
    );

    const transaction = await caller.callTarget(
      projectAddress,
      project.interface.encodeFunctionData("subscribeNode", [1])
    );
    await expect(transaction)
      .to.emit(project, "NodeSubscribed")
      .withArgs(callerAddress, 1, config.nodePrice, units("300000"), units("10"))
      .and.to.emit(project, "TradingStarted");
    const receipt = await transaction.wait();
    const tradingStartedEvents = receipt.logs.filter((log) => {
      try {
        return project.interface.parseLog(log)?.name === "TradingStarted";
      } catch {
        return false;
      }
    });

    expect(await alt.callbackAttempted()).to.equal(true);
    expect(await alt.callbackSucceeded()).to.equal(false);
    expect(await alt.callbackError()).to.equal(project.interface.getError("InvalidConfig").selector);
    expect(tradingStartedEvents).to.have.length(1);
    expect(await project.nodeSold()).to.equal(100n);
    expect(await project.nodeSoldBy(alice.address)).to.equal(99n);
    expect(await project.nodeSoldBy(callerAddress)).to.equal(1n);
    expect(await project.nodeSoldBy(altAddress)).to.equal(0n);
    expect(await project.altTokenLocked(callerAddress)).to.equal(units("10"));
    expect(await alt.balanceOf(projectAddress)).to.equal(units("1000"));
    expect(await usdt.balanceOf(projectAddress)).to.equal(units("30000"));
    expect(await project.supplyNode()).to.equal(units("30000000"));
    expect(await project.projectState()).to.equal(2n);
  });

  it("finalizes automatically when nodes sell out", async function () {
    const { project, alice, config } = await deployFixture({ altToken: false, maxNodesPerAddress: 150 });

    await project.connect(alice).subscribeNode(100);
    await project.connect(alice).subscribeNode(50);

    expect(await project.projectState()).to.equal(2n);
    expect(await project.supplyNode()).to.equal(units("30000000"));
    expect(await project.balanceOf(await project.getAddress())).to.equal(units("30000000"));
    expect(await project.floorPool()).to.equal(config.nodePrice * 150n);
    expect(await project.reserveCash()).to.equal(config.nodePrice * 150n);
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
      .withArgs(alice.address, units("400"), 0);

    expect(await usdt.balanceOf(alice.address)).to.equal(beforeUsdt + units("400"));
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
      .withArgs(alice.address, 2, units("400"), units("400000"), units("18"));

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
    expect(await usdt.balanceOf(alice.address)).to.equal(stableBefore + units("400"));
    await expect(project.connect(alice).claimAltToken()).to.be.revertedWith("balance disabled");
  });

  it("isolates Alt Token failures from trading and node-token release", async function () {
    const ToggleToken = await ethers.getContractFactory("MockToggleToken");
    const alt = await ToggleToken.deploy();
    const { project, alice, bob } = await deployFixture({
      altTokenContract: alt,
      maxNodesPerAddress: 150
    });

    await project.connect(alice).subscribeNode(100);
    await project.connect(alice).subscribeNode(50);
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
