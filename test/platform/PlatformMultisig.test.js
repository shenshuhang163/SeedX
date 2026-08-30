const { expect } = require("chai");
const { ethers } = require("hardhat");

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("PlatformMultisig", function () {
  async function deployMultisigFixture() {
    const [alice, bob, carol, recipient, stranger] = await ethers.getSigners();

    const Multisig = await ethers.getContractFactory("PlatformMultisig");
    const multisig = await Multisig.deploy(
      [alice.address, bob.address, carol.address],
      2,
      recipient.address
    );

    const USDT = await ethers.getContractFactory("MockUSDT");
    const usdt = await USDT.deploy();
    await usdt.mint(await multisig.getAddress(), units("10"));

    return { multisig, usdt, alice, bob, carol, recipient, stranger };
  }

  it("executes a call after reaching the approval threshold", async function () {
    const { multisig, usdt, alice, bob, recipient } = await deployMultisigFixture();
    const data = usdt.interface.encodeFunctionData("transfer", [recipient.address, units("3")]);

    await expect(multisig.connect(alice).submit(await usdt.getAddress(), 0, data))
      .to.emit(multisig, "TransactionSubmitted")
      .and.to.emit(multisig, "TransactionApproved");

    expect(await usdt.balanceOf(recipient.address)).to.equal(0);

    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "TransactionExecuted");

    expect(await usdt.balanceOf(recipient.address)).to.equal(units("3"));
    expect((await multisig.transactions(0)).executed).to.equal(true);
  });

  it("can update its threshold through a self-call", async function () {
    const { multisig, alice, bob } = await deployMultisigFixture();
    const data = multisig.interface.encodeFunctionData("updateThreshold", [3]);

    await multisig.connect(alice).submit(await multisig.getAddress(), 0, data);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "ThresholdUpdated")
      .withArgs(2, 3)
      .and.to.emit(multisig, "TransactionExecuted");

    expect(await multisig.threshold()).to.equal(3);
  });

  it("updates the revenue recipient only through a quorum-approved self-call", async function () {
    const { multisig, alice, bob, recipient, stranger } = await deployMultisigFixture();
    const multisigAddress = await multisig.getAddress();
    const data = multisig.interface.encodeFunctionData("updateRevenueRecipient", [stranger.address]);

    expect(await multisig.revenueRecipient()).to.equal(recipient.address);
    await expect(multisig.connect(alice).updateRevenueRecipient(stranger.address))
      .to.be.revertedWithCustomError(multisig, "OnlySelf");

    await multisig.connect(alice).submit(multisigAddress, 0, data);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "RevenueRecipientUpdated")
      .withArgs(recipient.address, stranger.address)
      .and.to.emit(multisig, "TransactionExecuted");

    expect(await multisig.revenueRecipient()).to.equal(stranger.address);
    expect(await multisig.configVersion()).to.equal(1n);
  });

  it("rejects invalid revenue recipients through the multisig path", async function () {
    const { multisig, alice, bob, recipient } = await deployMultisigFixture();
    const multisigAddress = await multisig.getAddress();
    const invalidRecipients = [ethers.ZeroAddress, multisigAddress, recipient.address];

    for (const invalidRecipient of invalidRecipients) {
      const transactionId = await multisig.transactionCount();
      const data = multisig.interface.encodeFunctionData("updateRevenueRecipient", [invalidRecipient]);
      const innerError = multisig.interface.encodeErrorResult("InvalidRevenueRecipient");
      await multisig.connect(alice).submit(multisigAddress, 0, data);
      await expect(multisig.connect(bob).approve(transactionId))
        .to.be.revertedWithCustomError(multisig, "CallFailed")
        .withArgs(innerError);
    }
  });

  it("invalidates pending transactions when the revenue recipient changes", async function () {
    const { multisig, usdt, alice, bob, recipient, stranger } = await deployMultisigFixture();
    const transferData = usdt.interface.encodeFunctionData("transfer", [recipient.address, units("1")]);
    await multisig.connect(alice).submit(await usdt.getAddress(), 0, transferData);

    const updateData = multisig.interface.encodeFunctionData("updateRevenueRecipient", [stranger.address]);
    await multisig.connect(alice).submit(await multisig.getAddress(), 0, updateData);
    await multisig.connect(bob).approve(1);

    await expect(multisig.connect(bob).approve(0))
      .to.be.revertedWithCustomError(multisig, "StaleTransaction");
    expect(await usdt.balanceOf(recipient.address)).to.equal(0n);
  });

  it("claims fee and tax revenue from multiple projects through one approved self-call", async function () {
    const { multisig, alice, bob } = await deployMultisigFixture();
    const Target = await ethers.getContractFactory("MockMultisigTarget");
    const projectA = await Target.deploy();
    const projectB = await Target.deploy();
    const multisigAddress = await multisig.getAddress();
    const projectAAddress = await projectA.getAddress();
    const projectBAddress = await projectB.getAddress();
    const claims = [
      { project: projectAAddress, claimFees: true, claimTaxes: true },
      { project: projectBAddress, claimFees: true, claimTaxes: false }
    ];
    const data = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);

    await expect(multisig.connect(alice).batchClaimPlatformRevenue(claims))
      .to.be.revertedWithCustomError(multisig, "OnlySelf");

    await multisig.connect(alice).submit(multisigAddress, 0, data);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(0, projectAAddress, 0, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(0, projectAAddress, 1, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(1, projectBAddress, 0, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueBatchCompleted")
      .withArgs(3, 3, 0)
      .and.to.emit(multisig, "TransactionExecuted");

    expect(await projectA.feeClaimCount()).to.equal(1n);
    expect(await projectA.taxClaimCount()).to.equal(1n);
    expect(await projectB.feeClaimCount()).to.equal(1n);
    expect(await projectB.taxClaimCount()).to.equal(0n);
    expect(await projectA.lastFeeClaimCaller()).to.equal(multisigAddress);
    expect(await projectA.lastTaxClaimCaller()).to.equal(multisigAddress);
    expect(await projectB.lastFeeClaimCaller()).to.equal(multisigAddress);
  });

  it("isolates a failed project claim and completes the remaining revenue claims", async function () {
    const { multisig, alice, bob } = await deployMultisigFixture();
    const Target = await ethers.getContractFactory("MockMultisigTarget");
    const projectA = await Target.deploy();
    const projectB = await Target.deploy();
    const multisigAddress = await multisig.getAddress();
    const projectAAddress = await projectA.getAddress();
    const projectBAddress = await projectB.getAddress();
    await projectA.setRevenueClaimReverts(true, false);
    const claims = [
      { project: projectAAddress, claimFees: true, claimTaxes: true },
      { project: projectBAddress, claimFees: true, claimTaxes: true }
    ];
    const data = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);
    const feeFailure = projectA.interface.encodeErrorResult("ForcedFeeRevert");

    await multisig.connect(alice).submit(multisigAddress, 0, data);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(0, projectAAddress, 0, false, feeFailure)
      .and.to.emit(multisig, "PlatformRevenueBatchCompleted")
      .withArgs(4, 3, 1)
      .and.to.emit(multisig, "TransactionExecuted");

    expect(await projectA.feeClaimCount()).to.equal(0n);
    expect(await projectA.taxClaimCount()).to.equal(1n);
    expect(await projectB.feeClaimCount()).to.equal(1n);
    expect(await projectB.taxClaimCount()).to.equal(1n);
    expect((await multisig.transactions(0)).executed).to.equal(true);
  });

  it("keeps malformed stable-token discovery isolated within its claim", async function () {
    const { multisig, alice, bob } = await deployMultisigFixture();
    const MalformedTarget = await ethers.getContractFactory("MockMalformedStableTokenTarget");
    const malformed = await MalformedTarget.deploy();
    const Target = await ethers.getContractFactory("MockMultisigTarget");
    const project = await Target.deploy();
    const malformedAddress = await malformed.getAddress();
    const projectAddress = await project.getAddress();
    const multisigAddress = await multisig.getAddress();
    const claims = [
      { project: malformedAddress, claimFees: true, claimTaxes: true },
      { project: projectAddress, claimFees: true, claimTaxes: false }
    ];
    const data = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);
    const feeFailure = malformed.interface.encodeErrorResult("ForcedFeeRevert");

    await multisig.connect(alice).submit(multisigAddress, 0, data);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(0, malformedAddress, 0, false, feeFailure)
      .and.to.emit(multisig, "PlatformRevenueBatchCompleted")
      .withArgs(3, 2, 1)
      .and.to.emit(multisig, "TransactionExecuted");

    expect(await malformed.taxClaimCount()).to.equal(1n);
    expect(await project.feeClaimCount()).to.equal(1n);
  });

  it("rejects invalid direct revenue-routing helper requests", async function () {
    const { multisig, alice, bob } = await deployMultisigFixture();
    const Target = await ethers.getContractFactory("MockMultisigTarget");
    const target = await Target.deploy();
    const multisigAddress = await multisig.getAddress();
    const invalidSelectorData = multisig.interface.encodeFunctionData(
      "executePlatformRevenueClaim",
      [await target.getAddress(), "0xdeadbeef"]
    );

    await multisig.connect(alice).submit(multisigAddress, 0, invalidSelectorData);
    await expect(multisig.connect(bob).approve(0))
      .to.be.revertedWithCustomError(multisig, "CallFailed")
      .withArgs(multisig.interface.encodeErrorResult("InvalidRevenueSelector"));

    const claimSelector = ethers.id("claimFees()").slice(0, 10);
    const missingTokenData = multisig.interface.encodeFunctionData(
      "executePlatformRevenueClaim",
      [await target.getAddress(), claimSelector]
    );
    await multisig.connect(alice).submit(multisigAddress, 0, missingTokenData);
    await expect(multisig.connect(bob).approve(1))
      .to.be.revertedWithCustomError(multisig, "CallFailed")
      .withArgs(multisig.interface.encodeErrorResult("InvalidRevenueToken"));
  });

  it("rolls back a non-exact recipient transfer and records only that claim as failed", async function () {
    const { multisig, alice, bob, recipient } = await deployMultisigFixture();
    const Token = await ethers.getContractFactory("MockTaxToken");
    const token = await Token.deploy(100, false);
    const RevenueProject = await ethers.getContractFactory("MockRevenueClaimProject");
    const claimAmount = units("100");
    const project = await RevenueProject.deploy(await token.getAddress(), claimAmount);
    const projectAddress = await project.getAddress();
    await token.mint(projectAddress, claimAmount);

    const claims = [{ project: projectAddress, claimFees: true, claimTaxes: false }];
    const data = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);
    const mismatch = multisig.interface.encodeErrorResult("RevenueTransferMismatch");
    await multisig.connect(alice).submit(await multisig.getAddress(), 0, data);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(0, projectAddress, 0, false, mismatch)
      .and.to.emit(multisig, "PlatformRevenueBatchCompleted")
      .withArgs(1, 0, 1);

    expect(await token.balanceOf(projectAddress)).to.equal(claimAmount);
    expect(await token.balanceOf(await multisig.getAddress())).to.equal(0n);
    expect(await token.balanceOf(recipient.address)).to.equal(0n);
  });

  it("validates the complete revenue batch before calling any project", async function () {
    const { multisig, alice, bob, recipient } = await deployMultisigFixture();
    const Target = await ethers.getContractFactory("MockMultisigTarget");
    const project = await Target.deploy();
    const multisigAddress = await multisig.getAddress();
    const claims = [
      { project: await project.getAddress(), claimFees: true, claimTaxes: true },
      { project: recipient.address, claimFees: true, claimTaxes: false }
    ];
    const data = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);
    const invalidClaim = multisig.interface.encodeErrorResult("InvalidRevenueClaim", [1]);

    await multisig.connect(alice).submit(multisigAddress, 0, data);
    await expect(multisig.connect(bob).approve(0))
      .to.be.revertedWithCustomError(multisig, "CallFailed")
      .withArgs(invalidClaim);

    expect(await project.feeClaimCount()).to.equal(0n);
    expect(await project.taxClaimCount()).to.equal(0n);
    expect((await multisig.transactions(0)).approvalCount).to.equal(1n);
    expect(await multisig.approvedBy(0, bob.address)).to.equal(false);
  });

  it("rejects empty, oversized, and actionless revenue batches", async function () {
    const { multisig, alice, bob } = await deployMultisigFixture();
    const Target = await ethers.getContractFactory("MockMultisigTarget");
    const project = await Target.deploy();
    const projectAddress = await project.getAddress();
    const multisigAddress = await multisig.getAddress();

    const invalidBatches = [
      {
        claims: [],
        error: multisig.interface.encodeErrorResult("InvalidRevenueBatch")
      },
      {
        claims: Array.from({ length: 33 }, () => ({
          project: projectAddress,
          claimFees: true,
          claimTaxes: false
        })),
        error: multisig.interface.encodeErrorResult("InvalidRevenueBatch")
      },
      {
        claims: [{ project: projectAddress, claimFees: false, claimTaxes: false }],
        error: multisig.interface.encodeErrorResult("InvalidRevenueClaim", [0])
      }
    ];

    for (const { claims, error } of invalidBatches) {
      const transactionId = await multisig.transactionCount();
      const data = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);
      await multisig.connect(alice).submit(multisigAddress, 0, data);
      await expect(multisig.connect(bob).approve(transactionId))
        .to.be.revertedWithCustomError(multisig, "CallFailed")
        .withArgs(error);
    }

    expect(await project.feeClaimCount()).to.equal(0n);
    expect(await project.taxClaimCount()).to.equal(0n);
  });

  it("rejects non-signers and duplicate approvals", async function () {
    const { multisig, usdt, alice, stranger, recipient } = await deployMultisigFixture();
    const data = usdt.interface.encodeFunctionData("transfer", [recipient.address, units("1")]);

    await expect(multisig.connect(stranger).submit(await usdt.getAddress(), 0, data))
      .to.be.revertedWithCustomError(multisig, "NotSigner");

    await multisig.connect(alice).submit(await usdt.getAddress(), 0, data);
    await expect(multisig.connect(alice).approve(0))
      .to.be.revertedWithCustomError(multisig, "AlreadyApproved");
  });

  it("enforces at least three signers and a two-thirds threshold", async function () {
    const [alice, bob, carol, dave] = await ethers.getSigners();
    const Multisig = await ethers.getContractFactory("PlatformMultisig");

    await expect(Multisig.deploy([alice.address, bob.address], 2, dave.address)).to.be.reverted;
    await expect(Multisig.deploy([alice.address, bob.address, carol.address], 1, dave.address)).to.be.reverted;
    await expect(Multisig.deploy(
      [alice.address, bob.address, carol.address],
      2,
      ethers.ZeroAddress
    )).to.be.revertedWithCustomError(Multisig, "ZeroAddress");

    const multisig = await Multisig.deploy([alice.address, bob.address, carol.address], 2, dave.address);
    const lowThreshold = multisig.interface.encodeFunctionData("updateThreshold", [1]);
    await multisig.connect(alice).submit(await multisig.getAddress(), 0, lowThreshold);
    await expect(multisig.connect(bob).approve(0)).to.be.revertedWithCustomError(multisig, "CallFailed");

    const addSigner = multisig.interface.encodeFunctionData("addSigner", [dave.address]);
    await multisig.connect(alice).submit(await multisig.getAddress(), 0, addSigner);
    await expect(multisig.connect(bob).approve(1)).to.be.revertedWithCustomError(multisig, "CallFailed");
  });

  it("atomically replaces a signer when only the current quorum is available", async function () {
    const { multisig, alice, bob, carol } = await deployMultisigFixture();
    const [, , , , , dave] = await ethers.getSigners();
    const replaceSigner = multisig.interface.encodeFunctionData("replaceSigner", [carol.address, dave.address]);

    await multisig.connect(alice).submit(await multisig.getAddress(), 0, replaceSigner);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "SignerReplaced")
      .withArgs(carol.address, dave.address)
      .and.to.emit(multisig, "TransactionExecuted");

    expect(await multisig.getSigners()).to.deep.equal([alice.address, bob.address, dave.address]);
    expect(await multisig.threshold()).to.equal(2n);
    expect(await multisig.configVersion()).to.equal(1n);
    expect(await multisig.isSigner(carol.address)).to.equal(false);
    expect(await multisig.isSigner(dave.address)).to.equal(true);
  });

  it("invalidates pending approvals when the signer configuration changes", async function () {
    const { multisig, usdt, alice, bob, carol, recipient } = await deployMultisigFixture();
    const [, , , , , dave] = await ethers.getSigners();

    const updateThreshold = multisig.interface.encodeFunctionData("updateThreshold", [3]);
    await multisig.connect(alice).submit(await multisig.getAddress(), 0, updateThreshold);
    await multisig.connect(bob).approve(0);

    const addSigner = multisig.interface.encodeFunctionData("addSigner", [dave.address]);
    await multisig.connect(alice).submit(await multisig.getAddress(), 0, addSigner);
    await multisig.connect(bob).approve(1);
    await multisig.connect(carol).approve(1);

    const transfer = usdt.interface.encodeFunctionData("transfer", [recipient.address, units("1")]);
    await multisig.connect(dave).submit(await usdt.getAddress(), 0, transfer);

    const removeSigner = multisig.interface.encodeFunctionData("removeSigner", [dave.address]);
    await multisig.connect(alice).submit(await multisig.getAddress(), 0, removeSigner);
    await multisig.connect(bob).approve(3);
    await multisig.connect(carol).approve(3);

    await expect(multisig.connect(alice).approve(2)).to.be.revertedWithCustomError(multisig, "StaleTransaction");
    expect(await usdt.balanceOf(recipient.address)).to.equal(0n);
  });
});
