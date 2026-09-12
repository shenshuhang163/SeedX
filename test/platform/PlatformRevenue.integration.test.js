const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("PlatformMultisig platform revenue integration", function () {
  async function deployRevenueProject({
    index,
    issuer,
    multisig,
    stable,
    curve,
    adapter,
    node,
    buyer,
    seller
  }) {
    const { project } = await deploySeedXProject();
    await project.initialize({
      issuer: issuer.address,
      platformPayout: await multisig.getAddress(),
      stableToken: await stable.getAddress(),
      curveTable: await curve.getAddress(),
      graduationAdapter: await adapter.getAddress(),
      altToken: ethers.ZeroAddress,
      tokenName: `SeedX Revenue ${index}`,
      tokenSymbol: `SXR${index}`,
      nodeCount: 150,
      nodePrice: units("200"),
      fOpen: units("0.001"),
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
      minSingleBuy: units("1"),
      feeFloorBps: 6000,
      feeNodeBps: 2000,
      feeIssuerBps: 1000,
      feePlatformBps: 1000,
      taxFloorBps: 6000,
      taxNodeBps: 2000,
      taxIssuerBps: 1000,
      taxPlatformBps: 1000,
      curveParamsHash: await curve.paramsHash()
    });

    const projectAddress = await project.getAddress();
    await stable.mint(node.address, units("30000"));
    await stable.connect(node).approve(projectAddress, units("30000"));
    await project.connect(node).subscribeNode(100);
    await project.connect(node).subscribeNode(50);

    await stable.mint(buyer.address, units("1000"));
    await stable.connect(buyer).approve(projectAddress, units("1000"));
    await project.connect(buyer).buy(units("1000"), 0);

    const zeroCostTokens = (await project.balanceOf(buyer.address)) / 2n;
    await project.connect(buyer).transfer(seller.address, zeroCostTokens);
    await project.connect(seller).sell(zeroCostTokens, 0);

    return project;
  }

  async function deployFixture() {
    const [alice, bob, carol, issuer, node, buyer, seller, treasury, nextTreasury] =
      await ethers.getSigners();

    const Multisig = await ethers.getContractFactory("PlatformMultisig");
    const multisig = await Multisig.deploy(
      [alice.address, bob.address, carol.address],
      2,
      treasury.address
    );

    const Stable = await ethers.getContractFactory("MockBlockableUSDT");
    const stable = await Stable.deploy();

    const curveParamsHash = ethers.keccak256(ethers.toUtf8Bytes("platform-revenue-integration"));
    const Curve = await ethers.getContractFactory("CurveTable");
    const curve = await Curve.deploy(
      curveParamsHash,
      [units("0"), units("30000000"), units("60000000"), units("300000000")],
      [units("0.001"), units("0.001"), units("0.002"), units("0.01")],
      false
    );

    const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
    const adapter = await Adapter.deploy();

    const common = { issuer, multisig, stable, curve, adapter, node, buyer, seller };
    const projectA = await deployRevenueProject({ ...common, index: "A" });
    const projectB = await deployRevenueProject({ ...common, index: "B" });

    return {
      multisig,
      stable,
      projectA,
      projectB,
      alice,
      bob,
      treasury,
      nextTreasury
    };
  }

  it("collects fees and taxes from real projects and isolates a failed claim", async function () {
    const { multisig, stable, projectA, projectB, alice, bob, treasury } = await deployFixture();
    const multisigAddress = await multisig.getAddress();
    const projectAAddress = await projectA.getAddress();
    const projectBAddress = await projectB.getAddress();
    const [aFees, aTaxes, bFees, bTaxes] = await Promise.all([
      projectA.claimableFees(multisigAddress),
      projectA.claimableTaxes(multisigAddress),
      projectB.claimableFees(multisigAddress),
      projectB.claimableTaxes(multisigAddress)
    ]);

    for (const amount of [aFees, aTaxes, bFees, bTaxes]) {
      expect(amount).to.be.gt(0n);
    }

    // The duplicate Project A fee claim intentionally fails after its first entry
    // succeeds. Project B must still be processed by the same approved transaction.
    const claims = [
      { project: projectAAddress, claimFees: true, claimTaxes: true },
      { project: projectAAddress, claimFees: true, claimTaxes: false },
      { project: projectBAddress, claimFees: true, claimTaxes: true }
    ];
    const data = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);
    const nothingToClaim = projectA.interface.encodeErrorResult("NothingToClaim");
    const multisigBalanceBefore = await stable.balanceOf(multisigAddress);
    const treasuryBalanceBefore = await stable.balanceOf(treasury.address);

    await multisig.connect(alice).submit(multisigAddress, 0, data);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(0, projectAAddress, 0, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(0, projectAAddress, 1, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(1, projectAAddress, 0, false, nothingToClaim)
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(2, projectBAddress, 0, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(2, projectBAddress, 1, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueForwarded")
      .withArgs(projectAAddress, await stable.getAddress(), treasury.address, 1, aTaxes)
      .and.to.emit(multisig, "PlatformRevenueBatchCompleted")
      .withArgs(5, 4, 1)
      .and.to.emit(multisig, "TransactionExecuted");

    expect(await stable.balanceOf(multisigAddress)).to.equal(multisigBalanceBefore);
    expect(await stable.balanceOf(treasury.address)).to.equal(
      treasuryBalanceBefore + aFees + aTaxes + bFees + bTaxes
    );
    expect(await projectA.claimableFees(multisigAddress)).to.equal(0n);
    expect(await projectA.claimableTaxes(multisigAddress)).to.equal(0n);
    expect(await projectB.claimableFees(multisigAddress)).to.equal(0n);
    expect(await projectB.claimableTaxes(multisigAddress)).to.equal(0n);
    expect((await multisig.transactions(0)).executed).to.equal(true);
  });

  it("routes previously accrued revenue to the recipient current at claim time", async function () {
    const {
      multisig,
      stable,
      projectA,
      alice,
      bob,
      treasury,
      nextTreasury
    } = await deployFixture();
    const multisigAddress = await multisig.getAddress();
    const projectAddress = await projectA.getAddress();
    const fees = await projectA.claimableFees(multisigAddress);
    const taxes = await projectA.claimableTaxes(multisigAddress);
    const updateData = multisig.interface.encodeFunctionData(
      "updateRevenueRecipient",
      [nextTreasury.address]
    );

    await multisig.connect(alice).submit(multisigAddress, 0, updateData);
    await multisig.connect(bob).approve(0);

    const claims = [{ project: projectAddress, claimFees: true, claimTaxes: true }];
    const claimData = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);
    const oldRecipientBefore = await stable.balanceOf(treasury.address);
    const nextRecipientBefore = await stable.balanceOf(nextTreasury.address);
    const multisigBefore = await stable.balanceOf(multisigAddress);

    await multisig.connect(alice).submit(multisigAddress, 0, claimData);
    await expect(multisig.connect(bob).approve(1))
      .to.emit(multisig, "PlatformRevenueBatchCompleted")
      .withArgs(2, 2, 0);

    expect(await stable.balanceOf(treasury.address)).to.equal(oldRecipientBefore);
    expect(await stable.balanceOf(nextTreasury.address)).to.equal(
      nextRecipientBefore + fees + taxes
    );
    expect(await stable.balanceOf(multisigAddress)).to.equal(multisigBefore);
  });

  it("forwards a single generic multisig claim in the same transaction", async function () {
    const { multisig, stable, projectA, alice, bob, treasury } = await deployFixture();
    const multisigAddress = await multisig.getAddress();
    const projectAddress = await projectA.getAddress();
    const fees = await projectA.claimableFees(multisigAddress);
    const claimData = projectA.interface.encodeFunctionData("claimFees");
    await stable.mint(multisigAddress, units("7"));
    const treasuryBefore = await stable.balanceOf(treasury.address);
    const multisigBefore = await stable.balanceOf(multisigAddress);

    await multisig.connect(alice).submit(projectAddress, 0, claimData);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "PlatformRevenueForwarded")
      .withArgs(projectAddress, await stable.getAddress(), treasury.address, 0, fees)
      .and.to.emit(multisig, "TransactionExecuted");

    expect(await projectA.claimableFees(multisigAddress)).to.equal(0n);
    expect(await stable.balanceOf(treasury.address)).to.equal(treasuryBefore + fees);
    expect(await stable.balanceOf(multisigAddress)).to.equal(multisigBefore);
  });

  it("keeps a failed direct routing helper transaction retryable", async function () {
    const { multisig, projectA, alice, bob } = await deployFixture();
    const multisigAddress = await multisig.getAddress();
    const projectAddress = await projectA.getAddress();
    const claimSelector = projectA.interface.getFunction("claimFees").selector;
    const claimData = projectA.interface.encodeFunctionData("claimFees");

    await multisig.connect(alice).submit(projectAddress, 0, claimData);
    await multisig.connect(bob).approve(0);

    const helperData = multisig.interface.encodeFunctionData("executePlatformRevenueClaim", [
      projectAddress,
      claimSelector
    ]);
    const nothingToClaim = projectA.interface.encodeErrorResult("NothingToClaim");
    await multisig.connect(alice).submit(multisigAddress, 0, helperData);
    await expect(multisig.connect(bob).approve(1))
      .to.be.revertedWithCustomError(multisig, "CallFailed")
      .withArgs(nothingToClaim);

    expect((await multisig.transactions(1)).executed).to.equal(false);
    expect((await multisig.transactions(1)).approvalCount).to.equal(1n);
  });

  it("rolls a claim back when forwarding fails and allows a later retry", async function () {
    const { multisig, stable, projectA, alice, bob, treasury } = await deployFixture();
    const multisigAddress = await multisig.getAddress();
    const projectAddress = await projectA.getAddress();
    const fees = await projectA.claimableFees(multisigAddress);
    const claims = [{ project: projectAddress, claimFees: true, claimTaxes: false }];
    const claimData = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);
    const multisigBefore = await stable.balanceOf(multisigAddress);
    const treasuryBefore = await stable.balanceOf(treasury.address);

    await stable.setBlockedSender(multisigAddress);
    await multisig.connect(alice).submit(multisigAddress, 0, claimData);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "PlatformRevenueBatchCompleted")
      .withArgs(1, 0, 1);

    expect(await projectA.claimableFees(multisigAddress)).to.equal(fees);
    expect(await stable.balanceOf(multisigAddress)).to.equal(multisigBefore);
    expect(await stable.balanceOf(treasury.address)).to.equal(treasuryBefore);

    await stable.setBlockedSender(ethers.ZeroAddress);
    await multisig.connect(alice).submit(multisigAddress, 0, claimData);
    await expect(multisig.connect(bob).approve(1))
      .to.emit(multisig, "PlatformRevenueBatchCompleted")
      .withArgs(1, 1, 0);
    expect(await projectA.claimableFees(multisigAddress)).to.equal(0n);
    expect(await stable.balanceOf(treasury.address)).to.equal(treasuryBefore + fees);
  });
});
