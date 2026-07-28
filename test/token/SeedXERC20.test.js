const { expect } = require("chai");
const { ethers } = require("hardhat");

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("SeedXERC20", function () {
  async function deployHarness() {
    const [owner, alice, bob, vault] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("SeedXERC20Harness");
    const token = await Token.deploy();
    return { token, owner, alice, bob, vault };
  }

  it("adds cost basis when minting project tokens", async function () {
    const { token, alice } = await deployHarness();

    await token.mintWithCostBasis(alice.address, units("100"), units("250"));

    expect(await token.balanceOf(alice.address)).to.equal(units("100"));
    expect(await token.costBasis(alice.address)).to.equal(units("250"));
  });

  it("external transfer consumes sender cost basis and gives receiver zero basis", async function () {
    const { token, alice, bob } = await deployHarness();

    await token.mintWithCostBasis(alice.address, units("100"), units("250"));
    await token.connect(alice).transfer(bob.address, units("40"));

    expect(await token.balanceOf(alice.address)).to.equal(units("60"));
    expect(await token.costBasis(alice.address)).to.equal(units("150"));
    expect(await token.zeroCostBalance(alice.address)).to.equal(0n);
    expect(await token.balanceOf(bob.address)).to.equal(units("40"));
    expect(await token.costBasis(bob.address)).to.equal(0n);
    expect(await token.zeroCostBalance(bob.address)).to.equal(units("40"));
  });

  it("emits cost-basis snapshots after transfer balances have changed", async function () {
    const { token, alice, bob } = await deployHarness();

    await token.mintWithCostBasis(alice.address, units("100"), units("250"));
    const receipt = await (await token.connect(alice).transfer(bob.address, units("40"))).wait();
    const events = receipt.logs.map((log) => token.interface.parseLog(log));

    expect(events.map((event) => event.name)).to.deep.equal([
      "Transfer",
      "CostBasisUpdated",
      "CostBasisUpdated"
    ]);
    expect(events[1].args[0]).to.equal(alice.address);
    expect(events[1].args[1]).to.equal(units("150"));
    expect(events[1].args[2]).to.equal(units("60"));
    expect(events[2].args[0]).to.equal(bob.address);
    expect(events[2].args[1]).to.equal(0n);
    expect(events[2].args[2]).to.equal(0n);
  });

  it("emits final balance snapshots for transferFrom and burn", async function () {
    const { token, owner, alice, bob } = await deployHarness();

    await token.mintWithCostBasis(alice.address, units("100"), units("250"));
    await token.connect(alice).approve(owner.address, units("20"));
    const transferReceipt = await (
      await token.transferFrom(alice.address, bob.address, units("20"))
    ).wait();
    const transferEvents = transferReceipt.logs.map((log) => token.interface.parseLog(log));
    expect(transferEvents.map((event) => event.name)).to.deep.equal([
      "Approval",
      "Transfer",
      "CostBasisUpdated",
      "CostBasisUpdated"
    ]);
    expect(transferEvents[2].args[2]).to.equal(units("80"));
    expect(transferEvents[3].args[2]).to.equal(0n);

    const burnReceipt = await (await token.burnWithCostBasis(alice.address, units("20"))).wait();
    const burnEvents = burnReceipt.logs.map((log) => token.interface.parseLog(log));
    expect(burnEvents.map((event) => event.name)).to.deep.equal(["Transfer", "CostBasisUpdated"]);
    expect(burnEvents[1].args[2]).to.equal(units("60"));
  });

  it("burn consumes proportional cost basis for sell accounting", async function () {
    const { token, alice } = await deployHarness();

    await token.mintWithCostBasis(alice.address, units("100"), units("250"));
    await token.burnWithCostBasis(alice.address, units("25"));

    expect(await token.balanceOf(alice.address)).to.equal(units("75"));
    expect(await token.costBasis(alice.address)).to.equal(units("187.5"));
  });

  it("keeps received tokens zero-cost when the receiver already has paid inventory", async function () {
    const { token, alice, bob } = await deployHarness();

    await token.mintWithCostBasis(alice.address, units("100"), units("100"));
    await token.mintWithCostBasis(bob.address, units("100"), units("1000"));
    await token.connect(alice).transfer(bob.address, units("100"));

    expect(await token.balanceOf(bob.address)).to.equal(units("200"));
    expect(await token.costBasis(bob.address)).to.equal(units("1000"));
    expect(await token.zeroCostBalance(bob.address)).to.equal(units("100"));

    expect(await token.burnWithCostBasis.staticCall(bob.address, units("100"))).to.equal(0n);
    await token.burnWithCostBasis(bob.address, units("100"));

    expect(await token.balanceOf(bob.address)).to.equal(units("100"));
    expect(await token.costBasis(bob.address)).to.equal(units("1000"));
    expect(await token.zeroCostBalance(bob.address)).to.equal(0n);
  });

  it("consumes zero-cost tokens first and divides paid cost only by paid balance", async function () {
    const { token, alice, bob, vault } = await deployHarness();

    await token.mintWithCostBasis(alice.address, units("40"), units("40"));
    await token.mintWithCostBasis(bob.address, units("100"), units("1000"));
    await token.connect(alice).transfer(bob.address, units("40"));
    await token.connect(bob).transfer(vault.address, units("60"));

    expect(await token.balanceOf(bob.address)).to.equal(units("80"));
    expect(await token.zeroCostBalance(bob.address)).to.equal(0n);
    expect(await token.costBasis(bob.address)).to.equal(units("800"));
    expect(await token.balanceOf(vault.address)).to.equal(units("60"));
    expect(await token.zeroCostBalance(vault.address)).to.equal(units("60"));
    expect(await token.costBasis(vault.address)).to.equal(0n);
  });

  it("applies the same mixed-bucket accounting through transferFrom", async function () {
    const { token, owner, alice, bob, vault } = await deployHarness();

    await token.mintWithCostBasis(alice.address, units("40"), units("40"));
    await token.mintWithCostBasis(bob.address, units("100"), units("1000"));
    await token.mintWithCostBasis(vault.address, units("50"), units("500"));
    await token.connect(alice).transfer(bob.address, units("40"));
    await token.connect(bob).approve(owner.address, units("60"));
    await token.transferFrom(bob.address, vault.address, units("60"));

    expect(await token.allowance(bob.address, owner.address)).to.equal(0n);
    expect(await token.balanceOf(bob.address)).to.equal(units("80"));
    expect(await token.zeroCostBalance(bob.address)).to.equal(0n);
    expect(await token.costBasis(bob.address)).to.equal(units("800"));
    expect(await token.balanceOf(vault.address)).to.equal(units("110"));
    expect(await token.zeroCostBalance(vault.address)).to.equal(units("60"));
    expect(await token.costBasis(vault.address)).to.equal(units("500"));
  });

  it("protocol transfer can lock tokens without consuming cost basis", async function () {
    const { token, alice, vault } = await deployHarness();

    await token.mintWithCostBasis(alice.address, units("100"), units("250"));
    await token.protocolTransferWithoutCostBasis(alice.address, vault.address, units("40"));

    expect(await token.balanceOf(alice.address)).to.equal(units("60"));
    expect(await token.costBasis(alice.address)).to.equal(units("250"));
    expect(await token.balanceOf(vault.address)).to.equal(units("40"));
    expect(await token.costBasis(vault.address)).to.equal(0n);
  });

  it("accepts zero-value transfer and transferFrom without changing mixed cost buckets", async function () {
    const { token, owner, alice, bob } = await deployHarness();
    await token.mintWithCostBasis(alice.address, units("100"), units("250"));
    await token.connect(alice).transfer(bob.address, units("20"));

    await expect(token.connect(bob).transfer(alice.address, 0))
      .to.emit(token, "Transfer")
      .withArgs(bob.address, alice.address, 0);
    await expect(token.transferFrom(bob.address, alice.address, 0))
      .to.emit(token, "Transfer")
      .withArgs(bob.address, alice.address, 0);

    expect(await token.balanceOf(alice.address)).to.equal(units("80"));
    expect(await token.balanceOf(bob.address)).to.equal(units("20"));
    expect(await token.costBasis(alice.address)).to.equal(units("200"));
    expect(await token.costBasis(bob.address)).to.equal(0n);
    expect(await token.zeroCostBalance(alice.address)).to.equal(0n);
    expect(await token.zeroCostBalance(bob.address)).to.equal(units("20"));
    expect(await token.allowance(bob.address, owner.address)).to.equal(0n);
  });

  it("accepts self-transfer without changing mixed cost buckets", async function () {
    const { token, owner, alice, bob } = await deployHarness();
    await token.mintWithCostBasis(alice.address, units("100"), units("250"));
    await token.connect(alice).transfer(bob.address, units("40"));
    await token.connect(bob).transfer(alice.address, units("40"));

    await expect(token.connect(alice).transfer(alice.address, units("40")))
      .to.emit(token, "Transfer")
      .withArgs(alice.address, alice.address, units("40"));
    await token.connect(alice).approve(owner.address, units("40"));
    await expect(token.transferFrom(alice.address, alice.address, units("40")))
      .to.emit(token, "Transfer")
      .withArgs(alice.address, alice.address, units("40"));

    expect(await token.balanceOf(alice.address)).to.equal(units("100"));
    expect(await token.costBasis(alice.address)).to.equal(units("150"));
    expect(await token.zeroCostBalance(alice.address)).to.equal(units("40"));
  });
});
