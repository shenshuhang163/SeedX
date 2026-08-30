const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("PlatformMultisig adversarial", function () {
  async function deployMultisig(signers, threshold) {
    const Multisig = await ethers.getContractFactory("PlatformMultisig");
    return Multisig.deploy(signers.map((signer) => signer.address), threshold, signers[0].address);
  }

  async function deployDefaultFixture() {
    const [alice, bob, carol, dave, eve, recipient, stranger] = await ethers.getSigners();
    const multisig = await deployMultisig([alice, bob, carol], 2);

    const USDT = await ethers.getContractFactory("MockUSDT");
    const usdt = await USDT.deploy();

    return { multisig, usdt, alice, bob, carol, dave, eve, recipient, stranger };
  }

  async function submit(multisig, proposer, target, value, data) {
    const transactionId = await multisig.transactionCount();
    await multisig.connect(proposer).submit(target, value, data);
    return transactionId;
  }

  async function expectFailedSelfCall(multisig, proposer, approver, data, innerError) {
    const transactionId = await submit(
      multisig,
      proposer,
      await multisig.getAddress(),
      0,
      data
    );
    const innerResult = multisig.interface.encodeErrorResult(innerError);

    await expect(multisig.connect(approver).approve(transactionId))
      .to.be.revertedWithCustomError(multisig, "CallFailed")
      .withArgs(innerResult);

    const transaction = await multisig.transactions(transactionId);
    expect(transaction.executed).to.equal(false);
    expect(transaction.approvalCount).to.equal(1n);
    expect(await multisig.approvedBy(transactionId, approver.address)).to.equal(false);
  }

  it("rejects zero, duplicate, undersized signer sets and invalid two-thirds thresholds", async function () {
    const [alice, bob, carol, dave] = await ethers.getSigners();
    const Multisig = await ethers.getContractFactory("PlatformMultisig");

    await expect(Multisig.deploy([], 0, alice.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidSignerSet");
    await expect(Multisig.deploy([alice.address, bob.address], 2, alice.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidSignerSet");
    await expect(Multisig.deploy([alice.address, bob.address, ethers.ZeroAddress], 2, alice.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidSignerSet");
    await expect(Multisig.deploy([alice.address, bob.address, bob.address], 2, alice.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidSignerSet");

    await expect(Multisig.deploy([alice.address, bob.address, carol.address], 0, alice.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidThreshold");
    await expect(Multisig.deploy([alice.address, bob.address, carol.address], 1, alice.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidThreshold");
    await expect(Multisig.deploy([alice.address, bob.address, carol.address], 4, alice.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidThreshold");
    await expect(Multisig.deploy([alice.address, bob.address, carol.address, dave.address], 2, alice.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidThreshold");
  });

  it("enforces onlySigner and onlySelf on every guarded entry point", async function () {
    const { multisig, alice, bob, carol, dave, stranger } = await deployDefaultFixture();

    await expect(multisig.connect(stranger).submit(alice.address, 0, "0x"))
      .to.be.revertedWithCustomError(multisig, "NotSigner");
    await expect(multisig.connect(stranger).approve(0))
      .to.be.revertedWithCustomError(multisig, "NotSigner");
    await expect(multisig.connect(stranger).execute(0))
      .to.be.revertedWithCustomError(multisig, "NotSigner");

    await expect(multisig.connect(alice).addSigner(dave.address))
      .to.be.revertedWithCustomError(multisig, "OnlySelf");
    await expect(multisig.connect(alice).removeSigner(carol.address))
      .to.be.revertedWithCustomError(multisig, "OnlySelf");
    await expect(multisig.connect(alice).replaceSigner(carol.address, dave.address))
      .to.be.revertedWithCustomError(multisig, "OnlySelf");
    await expect(multisig.connect(alice).updateThreshold(3))
      .to.be.revertedWithCustomError(multisig, "OnlySelf");
    await expect(multisig.connect(alice).updateRevenueRecipient(stranger.address))
      .to.be.revertedWithCustomError(multisig, "OnlySelf");
    await expect(multisig.connect(alice).executePlatformRevenueClaim(alice.address, "0x00000000"))
      .to.be.revertedWithCustomError(multisig, "OnlySelf");

    expect(await multisig.getSigners()).to.deep.equal([alice.address, bob.address, carol.address]);
    expect(await multisig.threshold()).to.equal(2n);
    expect(await multisig.configVersion()).to.equal(0n);
  });

  it("rejects zero targets without consuming a transaction id", async function () {
    const { multisig, alice } = await deployDefaultFixture();

    await expect(multisig.connect(alice).submit(ethers.ZeroAddress, 0, "0x"))
      .to.be.revertedWithCustomError(multisig, "ZeroAddress");

    expect(await multisig.transactionCount()).to.equal(0n);
  });

  it("rejects missing, under-approved, duplicate, and already executed operations", async function () {
    const { multisig, usdt, alice, bob, carol, recipient } = await deployDefaultFixture();

    await expect(multisig.connect(alice).approve(99))
      .to.be.revertedWithCustomError(multisig, "TransactionMissing");
    await expect(multisig.connect(alice).execute(99))
      .to.be.revertedWithCustomError(multisig, "TransactionMissing");

    const data = usdt.interface.encodeFunctionData("transfer", [recipient.address, 0]);
    const transactionId = await submit(multisig, alice, await usdt.getAddress(), 0, data);

    await expect(multisig.connect(bob).execute(transactionId))
      .to.be.revertedWithCustomError(multisig, "ThresholdNotMet");
    await expect(multisig.connect(alice).approve(transactionId))
      .to.be.revertedWithCustomError(multisig, "AlreadyApproved");

    await expect(multisig.connect(bob).approve(transactionId))
      .to.emit(multisig, "TransactionExecuted");

    await expect(multisig.connect(carol).approve(transactionId))
      .to.be.revertedWithCustomError(multisig, "AlreadyExecuted");
    await expect(multisig.connect(bob).execute(transactionId))
      .to.be.revertedWithCustomError(multisig, "AlreadyExecuted");
  });

  it("rolls back execution and value atomically on target failure, then retries the same transaction", async function () {
    const { multisig, alice, bob, stranger } = await deployDefaultFixture();
    const Target = await ethers.getContractFactory("MockMultisigTarget");
    const target = await Target.deploy();
    const multisigAddress = await multisig.getAddress();
    const targetAddress = await target.getAddress();
    const value = ethers.parseEther("1");

    await stranger.sendTransaction({ to: multisigAddress, value: ethers.parseEther("2") });
    await target.setShouldRevert(true);
    const data = target.interface.encodeFunctionData("receiveValue");
    const transactionId = await submit(multisig, alice, targetAddress, value, data);
    const forcedRevert = target.interface.encodeErrorResult("ForcedRevert");

    await expect(multisig.connect(bob).approve(transactionId))
      .to.be.revertedWithCustomError(multisig, "CallFailed")
      .withArgs(forcedRevert);

    let transaction = await multisig.transactions(transactionId);
    expect(transaction.executed).to.equal(false);
    expect(transaction.approvalCount).to.equal(1n);
    expect(await multisig.approvedBy(transactionId, bob.address)).to.equal(false);
    expect(await target.callCount()).to.equal(0n);
    expect(await ethers.provider.getBalance(multisigAddress)).to.equal(ethers.parseEther("2"));
    expect(await ethers.provider.getBalance(targetAddress)).to.equal(0n);

    await target.setShouldRevert(false);
    await expect(multisig.connect(bob).approve(transactionId))
      .to.emit(multisig, "TransactionExecuted");

    transaction = await multisig.transactions(transactionId);
    expect(transaction.executed).to.equal(true);
    expect(transaction.approvalCount).to.equal(2n);
    expect(await target.callCount()).to.equal(1n);
    expect(await ethers.provider.getBalance(multisigAddress)).to.equal(ethers.parseEther("1"));
    expect(await ethers.provider.getBalance(targetAddress)).to.equal(value);
  });

  it("accepts native currency through receive and executes a call with value", async function () {
    const { multisig, alice, bob, stranger } = await deployDefaultFixture();
    const Target = await ethers.getContractFactory("MockMultisigTarget");
    const target = await Target.deploy();
    const multisigAddress = await multisig.getAddress();
    const deposit = ethers.parseEther("3");
    const value = ethers.parseEther("1.25");

    await expect(stranger.sendTransaction({ to: multisigAddress, value: deposit }))
      .to.emit(multisig, "NativeReceived")
      .withArgs(stranger.address, deposit);

    const transactionId = await submit(
      multisig,
      alice,
      await target.getAddress(),
      value,
      target.interface.encodeFunctionData("receiveValue")
    );

    await expect(multisig.connect(bob).approve(transactionId))
      .to.emit(multisig, "TransactionExecuted");

    expect(await ethers.provider.getBalance(multisigAddress)).to.equal(deposit - value);
    expect(await ethers.provider.getBalance(await target.getAddress())).to.equal(value);
    expect(await target.callCount()).to.equal(1n);
  });

  it("supports valid add, remove, and replace signer transitions", async function () {
    const [alice, bob, carol, dave, eve] = await ethers.getSigners();
    const multisig = await deployMultisig([alice, bob, carol], 3);
    const multisigAddress = await multisig.getAddress();

    let data = multisig.interface.encodeFunctionData("addSigner", [dave.address]);
    let transactionId = await submit(multisig, alice, multisigAddress, 0, data);
    await multisig.connect(bob).approve(transactionId);
    await expect(multisig.connect(carol).approve(transactionId))
      .to.emit(multisig, "SignerAdded")
      .withArgs(dave.address);

    expect(await multisig.getSigners()).to.deep.equal([alice.address, bob.address, carol.address, dave.address]);
    expect(await multisig.configVersion()).to.equal(1n);

    data = multisig.interface.encodeFunctionData("removeSigner", [bob.address]);
    transactionId = await submit(multisig, alice, multisigAddress, 0, data);
    await multisig.connect(bob).approve(transactionId);
    await expect(multisig.connect(carol).approve(transactionId))
      .to.emit(multisig, "SignerRemoved")
      .withArgs(bob.address);

    expect(await multisig.getSigners()).to.deep.equal([alice.address, dave.address, carol.address]);
    expect(await multisig.isSigner(bob.address)).to.equal(false);
    expect(await multisig.configVersion()).to.equal(2n);

    data = multisig.interface.encodeFunctionData("replaceSigner", [carol.address, eve.address]);
    transactionId = await submit(multisig, alice, multisigAddress, 0, data);
    await multisig.connect(dave).approve(transactionId);
    await expect(multisig.connect(carol).approve(transactionId))
      .to.emit(multisig, "SignerReplaced")
      .withArgs(carol.address, eve.address);

    expect(await multisig.getSigners()).to.deep.equal([alice.address, dave.address, eve.address]);
    expect(await multisig.isSigner(bob.address)).to.equal(false);
    expect(await multisig.isSigner(carol.address)).to.equal(false);
    expect(await multisig.isSigner(eve.address)).to.equal(true);
    expect(await multisig.configVersion()).to.equal(3n);
  });

  it("rejects every invalid add, remove, replace, and threshold boundary through self-calls", async function () {
    const { multisig, alice, bob, carol, dave, stranger } = await deployDefaultFixture();

    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("addSigner", [ethers.ZeroAddress]),
      "InvalidSignerSet"
    );
    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("addSigner", [carol.address]),
      "InvalidSignerSet"
    );
    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("addSigner", [dave.address]),
      "InvalidThreshold"
    );
    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("removeSigner", [stranger.address]),
      "InvalidSignerSet"
    );
    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("removeSigner", [carol.address]),
      "InvalidSignerSet"
    );
    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("replaceSigner", [stranger.address, dave.address]),
      "InvalidSignerSet"
    );
    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("replaceSigner", [carol.address, ethers.ZeroAddress]),
      "InvalidSignerSet"
    );
    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("replaceSigner", [carol.address, bob.address]),
      "InvalidSignerSet"
    );
    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("updateThreshold", [1]),
      "InvalidThreshold"
    );
    await expectFailedSelfCall(
      multisig,
      alice,
      bob,
      multisig.interface.encodeFunctionData("updateThreshold", [4]),
      "InvalidThreshold"
    );

    expect(await multisig.getSigners()).to.deep.equal([alice.address, bob.address, carol.address]);
    expect(await multisig.threshold()).to.equal(2n);
    expect(await multisig.configVersion()).to.equal(0n);

    const strictMultisig = await deployMultisig([alice, bob, carol, dave], 4);
    const removeData = strictMultisig.interface.encodeFunctionData("removeSigner", [dave.address]);
    const removeTransactionId = await submit(
      strictMultisig,
      alice,
      await strictMultisig.getAddress(),
      0,
      removeData
    );
    await strictMultisig.connect(bob).approve(removeTransactionId);
    await strictMultisig.connect(carol).approve(removeTransactionId);
    await expect(strictMultisig.connect(dave).approve(removeTransactionId))
      .to.be.revertedWithCustomError(strictMultisig, "CallFailed")
      .withArgs(strictMultisig.interface.encodeErrorResult("InvalidThreshold"));

    const removeTransaction = await strictMultisig.transactions(removeTransactionId);
    expect(removeTransaction.executed).to.equal(false);
    expect(removeTransaction.approvalCount).to.equal(3n);
    expect(await strictMultisig.isSigner(dave.address)).to.equal(true);
    expect(await strictMultisig.configVersion()).to.equal(0n);
  });

  it("invalidates both approval and execution paths after a configuration change", async function () {
    const [alice, bob, carol, dave, recipient] = await ethers.getSigners();
    const multisig = await deployMultisig([alice, bob, carol, dave], 4);
    const USDT = await ethers.getContractFactory("MockUSDT");
    const usdt = await USDT.deploy();
    await usdt.mint(await multisig.getAddress(), 1n);

    const transfer = usdt.interface.encodeFunctionData("transfer", [recipient.address, 1n]);
    const staleTransactionId = await submit(multisig, alice, await usdt.getAddress(), 0, transfer);
    await multisig.connect(bob).approve(staleTransactionId);
    await multisig.connect(carol).approve(staleTransactionId);

    const updateThreshold = multisig.interface.encodeFunctionData("updateThreshold", [3]);
    const configTransactionId = await submit(
      multisig,
      alice,
      await multisig.getAddress(),
      0,
      updateThreshold
    );
    await multisig.connect(bob).approve(configTransactionId);
    await multisig.connect(carol).approve(configTransactionId);
    await multisig.connect(dave).approve(configTransactionId);

    expect(await multisig.threshold()).to.equal(3n);
    expect(await multisig.configVersion()).to.equal(1n);

    await expect(multisig.connect(dave).approve(staleTransactionId))
      .to.be.revertedWithCustomError(multisig, "StaleTransaction");
    await expect(multisig.connect(alice).execute(staleTransactionId))
      .to.be.revertedWithCustomError(multisig, "StaleTransaction");

    const staleTransaction = await multisig.transactions(staleTransactionId);
    expect(staleTransaction.executed).to.equal(false);
    expect(staleTransaction.approvalCount).to.equal(3n);
    expect(await multisig.approvedBy(staleTransactionId, dave.address)).to.equal(false);
    expect(await usdt.balanceOf(recipient.address)).to.equal(0n);
  });

  it("enforces a four-of-five minimum while allowing the exact boundary quorum", async function () {
    const [alice, bob, carol, dave, eve, recipient] = await ethers.getSigners();
    const signerAddresses = [alice.address, bob.address, carol.address, dave.address, eve.address];
    const Multisig = await ethers.getContractFactory("PlatformMultisig");

    await expect(Multisig.deploy(signerAddresses, 3, recipient.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidThreshold");
    await expect(Multisig.deploy(signerAddresses, 6, recipient.address))
      .to.be.revertedWithCustomError(Multisig, "InvalidThreshold");

    const fiveOfFive = await Multisig.deploy(signerAddresses, 5, recipient.address);
    expect(await fiveOfFive.threshold()).to.equal(5n);

    const multisig = await Multisig.deploy(signerAddresses, 4, recipient.address);
    const USDT = await ethers.getContractFactory("MockUSDT");
    const usdt = await USDT.deploy();
    await usdt.mint(await multisig.getAddress(), 1n);

    const data = usdt.interface.encodeFunctionData("transfer", [recipient.address, 1n]);
    const transactionId = await submit(multisig, alice, await usdt.getAddress(), 0, data);
    await multisig.connect(bob).approve(transactionId);
    await multisig.connect(carol).approve(transactionId);

    await expect(multisig.connect(eve).execute(transactionId))
      .to.be.revertedWithCustomError(multisig, "ThresholdNotMet");
    await expect(multisig.connect(dave).approve(transactionId))
      .to.emit(multisig, "TransactionExecuted");

    expect((await multisig.transactions(transactionId)).approvalCount).to.equal(4n);
    expect(await multisig.approvedBy(transactionId, eve.address)).to.equal(false);
    expect(await usdt.balanceOf(recipient.address)).to.equal(1n);
  });

  it("marks a transaction executed before an authorized target can reenter it", async function () {
    const [alice, bob] = await ethers.getSigners();
    const Target = await ethers.getContractFactory("MockMultisigTarget");
    const target = await Target.deploy();
    const Multisig = await ethers.getContractFactory("PlatformMultisig");
    const multisig = await Multisig.deploy(
      [alice.address, bob.address, await target.getAddress()],
      2,
      alice.address
    );
    const multisigAddress = await multisig.getAddress();
    const transactionId = await multisig.transactionCount();
    const data = target.interface.encodeFunctionData("attemptReentry", [multisigAddress, transactionId]);

    await multisig.connect(alice).submit(await target.getAddress(), 0, data);
    const approval = await multisig.connect(bob).approve(transactionId);
    const receipt = await approval.wait();
    const executedEvents = receipt.logs
      .filter((log) => log.address.toLowerCase() === multisigAddress.toLowerCase())
      .map((log) => {
        try {
          return multisig.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .filter((event) => event && event.name === "TransactionExecuted");

    expect(executedEvents).to.have.length(1);
    expect(await target.callCount()).to.equal(1n);
    expect(await target.reentrySucceeded()).to.equal(false);
    expect(await target.reentryResult()).to.equal(multisig.interface.encodeErrorResult("AlreadyExecuted"));
    expect((await multisig.transactions(transactionId)).executed).to.equal(true);
    expect(await multisig.transactionCount()).to.equal(1n);
  });
});
