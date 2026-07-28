const { expect } = require("chai");
const { ethers } = require("hardhat");

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("PlatformMultisig", function () {
  async function deployMultisigFixture() {
    const [alice, bob, carol, recipient, stranger] = await ethers.getSigners();

    const Multisig = await ethers.getContractFactory("PlatformMultisig");
    const multisig = await Multisig.deploy([alice.address, bob.address, carol.address], 2);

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

    await expect(Multisig.deploy([alice.address, bob.address], 2)).to.be.reverted;
    await expect(Multisig.deploy([alice.address, bob.address, carol.address], 1)).to.be.reverted;

    const multisig = await Multisig.deploy([alice.address, bob.address, carol.address], 2);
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
