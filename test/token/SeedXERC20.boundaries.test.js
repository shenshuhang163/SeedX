const { expect } = require("chai");
const { ethers } = require("hardhat");

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("SeedXERC20 boundaries", function () {
  async function deployHarness() {
    const [owner, alice, bob, carol, vault] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("SeedXERC20Harness");
    const token = await Token.deploy();
    return { token, owner, alice, bob, carol, vault };
  }

  async function deployUninitializedHarness() {
    const [owner, alice, bob] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("SeedXERC20UninitializedHarness");
    const token = await Token.deploy();
    return { token, owner, alice, bob };
  }

  async function expectAccountingInvariant(token, accounts, historicalCostCaps) {
    const balances = await Promise.all(accounts.map((account) => token.balanceOf(account.address)));
    const balanceSum = balances.reduce((sum, balance) => sum + balance, 0n);
    expect(await token.totalSupply()).to.equal(balanceSum);

    for (let index = 0; index < accounts.length; index += 1) {
      expect(await token.zeroCostBalance(accounts[index].address)).to.be.lte(balances[index]);
      expect(await token.costBasis(accounts[index].address)).to.be.lte(historicalCostCaps[index]);
    }
  }

  it("reports deterministic metadata, supply, balances, and default allowances", async function () {
    const { token, alice, bob } = await deployHarness();

    expect(await token.name()).to.equal("SeedX Harness");
    expect(await token.symbol()).to.equal("SXH");
    expect(await token.decimals()).to.equal(18n);
    expect(await token.totalSupply()).to.equal(0n);
    expect(await token.balanceOf(alice.address)).to.equal(0n);
    expect(await token.allowance(alice.address, bob.address)).to.equal(0n);

    await token.mintWithCostBasis(alice.address, units("12"), units("30"));
    expect(await token.totalSupply()).to.equal(units("12"));
  });

  it("rejects every state-changing token path before initialization and rejects reinitialization", async function () {
    const { token, alice, bob } = await deployUninitializedHarness();

    expect(await token.name()).to.equal("");
    expect(await token.symbol()).to.equal("");
    expect(await token.totalSupply()).to.equal(0n);

    await expect(token.connect(alice).approve(bob.address, 1n))
      .to.be.revertedWithCustomError(token, "ERC20NotInitialized");
    await expect(token.connect(alice).transfer(bob.address, 0n))
      .to.be.revertedWithCustomError(token, "ERC20NotInitialized");
    await expect(token.rawMint(alice.address, 1n))
      .to.be.revertedWithCustomError(token, "ERC20NotInitialized");
    await expect(token.rawBurn(alice.address, 1n))
      .to.be.revertedWithCustomError(token, "ERC20NotInitialized");

    await token.initialize("Boundary Token", "BND");
    expect(await token.name()).to.equal("Boundary Token");
    expect(await token.symbol()).to.equal("BND");

    await expect(token.initialize("Replacement", "RPL"))
      .to.be.revertedWithCustomError(token, "ERC20AlreadyInitialized");
    expect(await token.name()).to.equal("Boundary Token");
    expect(await token.symbol()).to.equal("BND");
  });

  it("rejects zero senders and receivers across approve, transfer, mint, burn, and protocol paths", async function () {
    const { token, alice, bob } = await deployHarness();
    const { token: rawToken } = await deployUninitializedHarness();
    await rawToken.initialize("Raw Boundary Token", "RBT");
    await token.mintWithCostBasis(alice.address, units("5"), units("10"));

    await expect(token.connect(alice).approve(ethers.ZeroAddress, 1n))
      .to.be.revertedWithCustomError(token, "ERC20InvalidReceiver");
    await expect(token.connect(alice).transfer(ethers.ZeroAddress, 0n))
      .to.be.revertedWithCustomError(token, "ERC20InvalidReceiver");
    await expect(token.mintWithCostBasis(ethers.ZeroAddress, 0n, 0n))
      .to.be.revertedWithCustomError(token, "ERC20InvalidReceiver");
    await expect(rawToken.rawMint(ethers.ZeroAddress, 0n))
      .to.be.revertedWithCustomError(rawToken, "ERC20InvalidReceiver");
    await expect(rawToken.rawBurn(ethers.ZeroAddress, 0n))
      .to.be.revertedWithCustomError(rawToken, "ERC20InvalidSender");
    await expect(token.protocolTransferWithoutCostBasis(ethers.ZeroAddress, bob.address, 0n))
      .to.be.revertedWithCustomError(token, "ERC20InvalidSender");
    await expect(token.protocolTransferWithoutCostBasis(alice.address, ethers.ZeroAddress, 1n))
      .to.be.revertedWithCustomError(token, "ERC20InvalidReceiver");
  });

  it("rejects insufficient balances and allowances at their exact guard boundaries", async function () {
    const { token, owner, alice, bob } = await deployHarness();
    await token.mintWithCostBasis(alice.address, units("5"), units("10"));
    await token.connect(alice).approve(owner.address, units("2"));

    await expect(token.connect(alice).transfer(bob.address, units("5.000000000000000001")))
      .to.be.revertedWithCustomError(token, "InsufficientCostBasisBalance");
    await expect(token.protocolTransferWithoutCostBasis(alice.address, bob.address, units("5.000000000000000001")))
      .to.be.revertedWithCustomError(token, "ERC20InsufficientBalance");
    await expect(token.transferFrom(alice.address, bob.address, units("2.000000000000000001")))
      .to.be.revertedWithCustomError(token, "ERC20InsufficientAllowance");

    expect(await token.balanceOf(alice.address)).to.equal(units("5"));
    expect(await token.balanceOf(bob.address)).to.equal(0n);
    expect(await token.allowance(alice.address, owner.address)).to.equal(units("2"));
    expect(await token.costBasis(alice.address)).to.equal(units("10"));
    expect(await token.zeroCostBalance(alice.address)).to.equal(0n);
  });

  it("decrements allowance by the exact transferred amount, including to zero", async function () {
    const { token, owner, alice, bob } = await deployHarness();
    await token.mintWithCostBasis(alice.address, units("10"), units("25"));
    await token.connect(alice).approve(owner.address, units("7"));

    await expect(token.transferFrom(alice.address, bob.address, units("3")))
      .to.emit(token, "Approval")
      .withArgs(alice.address, owner.address, units("4"));
    expect(await token.allowance(alice.address, owner.address)).to.equal(units("4"));

    await expect(token.transferFrom(alice.address, bob.address, units("4")))
      .to.emit(token, "Approval")
      .withArgs(alice.address, owner.address, 0n);
    expect(await token.allowance(alice.address, owner.address)).to.equal(0n);
    expect(await token.balanceOf(alice.address)).to.equal(units("3"));
    expect(await token.balanceOf(bob.address)).to.equal(units("7"));
  });

  it("defines zero mint and cost-basis-aware zero burn semantics without hidden state changes", async function () {
    const { token, alice } = await deployHarness();

    const mintReceipt = await (await token.mintWithCostBasis(alice.address, 0n, 0n)).wait();
    const mintEvents = mintReceipt.logs.map((log) => token.interface.parseLog(log).name);
    expect(mintEvents).to.deep.equal(["Transfer"]);
    expect(await token.totalSupply()).to.equal(0n);
    expect(await token.balanceOf(alice.address)).to.equal(0n);
    expect(await token.costBasis(alice.address)).to.equal(0n);

    await token.mintWithCostBasis(alice.address, units("5"), units("12"));
    await expect(token.burnWithCostBasis(alice.address, 0n))
      .to.be.revertedWithCustomError(token, "InvalidTransferAmount");
    expect(await token.totalSupply()).to.equal(units("5"));
    expect(await token.balanceOf(alice.address)).to.equal(units("5"));
    expect(await token.costBasis(alice.address)).to.equal(units("12"));
  });

  it("clears all cost basis on a full burn and returns the full consumed portion", async function () {
    const { token, alice } = await deployHarness();
    await token.mintWithCostBasis(alice.address, units("100"), units("333"));

    expect(await token.burnWithCostBasis.staticCall(alice.address, units("100"))).to.equal(units("333"));
    await expect(token.burnWithCostBasis(alice.address, units("100")))
      .to.emit(token, "CostBasisUpdated")
      .withArgs(alice.address, 0n, 0n);

    expect(await token.totalSupply()).to.equal(0n);
    expect(await token.balanceOf(alice.address)).to.equal(0n);
    expect(await token.costBasis(alice.address)).to.equal(0n);
  });

  it("handles transfer and burn from the zero-cost-basis path without division or phantom basis", async function () {
    const { token, alice, bob } = await deployHarness();
    await token.mintWithCostBasis(alice.address, units("100"), 0n);

    await token.connect(alice).transfer(bob.address, units("40"));
    expect(await token.costBasis(alice.address)).to.equal(0n);
    expect(await token.costBasis(bob.address)).to.equal(0n);
    expect(await token.zeroCostBalance(bob.address)).to.equal(units("40"));

    expect(await token.burnWithCostBasis.staticCall(bob.address, units("15"))).to.equal(0n);
    await token.burnWithCostBasis(bob.address, units("15"));
    expect(await token.balanceOf(bob.address)).to.equal(units("25"));
    expect(await token.costBasis(bob.address)).to.equal(0n);
    expect(await token.zeroCostBalance(bob.address)).to.equal(units("25"));
    expect(await token.totalSupply()).to.equal(units("85"));
  });

  it("clears rounding dust on the final paid-token burn after consuming zero-cost tokens first", async function () {
    const { token, alice, bob } = await deployHarness();
    await token.mintWithCostBasis(alice.address, 3n, 10n);
    await token.mintWithCostBasis(bob.address, 2n, 0n);
    await token.connect(bob).transfer(alice.address, 2n);

    expect(await token.burnWithCostBasis.staticCall(alice.address, 2n)).to.equal(0n);
    await token.burnWithCostBasis(alice.address, 2n);
    expect(await token.zeroCostBalance(alice.address)).to.equal(0n);
    expect(await token.costBasis(alice.address)).to.equal(10n);

    expect(await token.burnWithCostBasis.staticCall(alice.address, 1n)).to.equal(3n);
    await token.burnWithCostBasis(alice.address, 1n);
    expect(await token.burnWithCostBasis.staticCall(alice.address, 1n)).to.equal(3n);
    await token.burnWithCostBasis(alice.address, 1n);
    expect(await token.burnWithCostBasis.staticCall(alice.address, 1n)).to.equal(4n);
    await token.burnWithCostBasis(alice.address, 1n);

    expect(await token.balanceOf(alice.address)).to.equal(0n);
    expect(await token.costBasis(alice.address)).to.equal(0n);
    expect(await token.zeroCostBalance(alice.address)).to.equal(0n);
  });

  it("treats increaseCostBasis(0) as a silent no-op", async function () {
    const { token, alice } = await deployHarness();
    await token.mintWithCostBasis(alice.address, units("5"), units("12"));

    const receipt = await (await token.increaseCostBasis(alice.address, 0n)).wait();
    expect(receipt.logs).to.have.length(0);
    expect(await token.costBasis(alice.address)).to.equal(units("12"));
    expect(await token.balanceOf(alice.address)).to.equal(units("5"));
    expect(await token.totalSupply()).to.equal(units("5"));
  });

  it("rolls back allowance, balances, cost basis, supply, and events when a late transferFrom guard fails", async function () {
    const { token, owner, alice, bob } = await deployHarness();
    await token.mintWithCostBasis(alice.address, units("10"), units("25"));
    await token.mintWithCostBasis(bob.address, units("2"), units("2"));
    await token.connect(bob).transfer(alice.address, units("2"));
    await token.connect(alice).approve(owner.address, units("8"));

    const beforeBlock = await ethers.provider.getBlockNumber();
    await expect(token.transferFrom(alice.address, ethers.ZeroAddress, units("3"), { gasLimit: 1_000_000 }))
      .to.be.revertedWithCustomError(token, "ERC20InvalidReceiver");
    const afterBlock = await ethers.provider.getBlockNumber();

    expect(await token.allowance(alice.address, owner.address)).to.equal(units("8"));
    expect(await token.balanceOf(alice.address)).to.equal(units("12"));
    expect(await token.costBasis(alice.address)).to.equal(units("25"));
    expect(await token.zeroCostBalance(alice.address)).to.equal(units("2"));
    expect(await token.balanceOf(bob.address)).to.equal(0n);
    expect(await token.costBasis(bob.address)).to.equal(0n);
    expect(await token.zeroCostBalance(bob.address)).to.equal(0n);
    expect(await token.zeroCostBalance(ethers.ZeroAddress)).to.equal(0n);
    expect(await token.totalSupply()).to.equal(units("12"));

    let persistedLogs = [];
    if (afterBlock > beforeBlock) {
      persistedLogs = await ethers.provider.getLogs({
        address: await token.getAddress(),
        fromBlock: beforeBlock + 1,
        toBlock: afterBlock
      });
    }
    expect(persistedLogs).to.deep.equal([]);
  });

  it("keeps protocol-transfer failures atomic", async function () {
    const { token, alice, vault } = await deployHarness();
    await token.mintWithCostBasis(alice.address, units("5"), units("12"));

    await expect(token.protocolTransferWithoutCostBasis(alice.address, vault.address, units("6")))
      .to.be.revertedWithCustomError(token, "ERC20InsufficientBalance");
    expect(await token.balanceOf(alice.address)).to.equal(units("5"));
    expect(await token.balanceOf(vault.address)).to.equal(0n);
    expect(await token.costBasis(alice.address)).to.equal(units("12"));
    expect(await token.costBasis(vault.address)).to.equal(0n);
    expect(await token.totalSupply()).to.equal(units("5"));
  });

  it("preserves supply and historical-cost invariants through a deterministic transfer sequence", async function () {
    const { token, owner, alice, bob, carol } = await deployHarness();
    const accounts = [owner, alice, bob, carol];
    const historicalCostCaps = [0n, units("303"), units("140"), 0n];

    await token.mintWithCostBasis(alice.address, units("101"), units("303"));
    await expectAccountingInvariant(token, accounts, historicalCostCaps);
    await token.mintWithCostBasis(bob.address, units("70"), units("140"));
    await expectAccountingInvariant(token, accounts, historicalCostCaps);

    await token.connect(alice).transfer(bob.address, units("31"));
    expect(await token.costBasis(alice.address)).to.equal(units("210"));
    expect(await token.zeroCostBalance(bob.address)).to.equal(units("31"));
    await expectAccountingInvariant(token, accounts, historicalCostCaps);

    const bobBasisBefore = await token.costBasis(bob.address);
    const bobTransferAmount = units("21");
    await token.connect(bob).approve(owner.address, units("25"));
    await token.transferFrom(bob.address, carol.address, bobTransferAmount);
    expect(await token.costBasis(bob.address)).to.equal(bobBasisBefore);
    expect(await token.zeroCostBalance(bob.address)).to.equal(units("10"));
    expect(await token.costBasis(carol.address)).to.equal(0n);
    expect(await token.zeroCostBalance(carol.address)).to.equal(bobTransferAmount);
    await expectAccountingInvariant(token, accounts, historicalCostCaps);

    await token.connect(alice).transfer(alice.address, units("7"));
    const aliceBasisBeforeHop = await token.costBasis(alice.address);
    const aliceZeroBeforeHop = await token.zeroCostBalance(alice.address);
    await token.connect(carol).transfer(alice.address, units("9"));
    expect(await token.costBasis(alice.address)).to.equal(aliceBasisBeforeHop);
    expect(await token.zeroCostBalance(alice.address)).to.equal(aliceZeroBeforeHop + units("9"));
    expect(await token.costBasis(carol.address)).to.equal(0n);
    expect(await token.zeroCostBalance(carol.address)).to.equal(units("12"));
    await expectAccountingInvariant(token, accounts, historicalCostCaps);

    const aliceBasisBeforeBurn = await token.costBasis(alice.address);
    const aliceZeroBeforeBurn = await token.zeroCostBalance(alice.address);
    const alicePaidBeforeBurn = await token.balanceOf(alice.address) - aliceZeroBeforeBurn;
    const burnAmount = units("19");
    await token.burnWithCostBasis(alice.address, burnAmount);
    const paidBurned = burnAmount - aliceZeroBeforeBurn;
    const expectedAliceBasis = aliceBasisBeforeBurn - (aliceBasisBeforeBurn * paidBurned / alicePaidBeforeBurn);
    expect(await token.costBasis(alice.address)).to.equal(expectedAliceBasis);
    expect(await token.totalSupply()).to.equal(units("152"));
    await expectAccountingInvariant(token, accounts, historicalCostCaps);
  });
});
