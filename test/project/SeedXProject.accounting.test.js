const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;
const WAD = 10n ** 18n;

function units(value) {
  return ethers.parseUnits(value, 18);
}

function deterministicWallet(index) {
  const privateKey = ethers.zeroPadValue(ethers.toBeHex(10_000n + BigInt(index)), 32);
  return new ethers.Wallet(privateKey, ethers.provider);
}

function parsedEvent(receipt, contract, eventName) {
  return receipt.logs
    .map((log) => {
      try {
        return contract.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((event) => event?.name === eventName);
}

function ceilPpm(amount, rate) {
  return (amount * rate + 999_999n) / 1_000_000n;
}

async function expectedProfitTax(project, curve, user, tokenIn, config) {
  const [totalSupply, floorPrice, balance, zeroCost, costBasis] = await Promise.all([
    project.totalSupply(),
    project.floorPrice(),
    project.balanceOf(user),
    project.zeroCostBalance(user),
    project.costBasis(user)
  ]);
  const gross = await curve.sellReturn(totalSupply, tokenIn, floorPrice);
  const zeroCostPortion = tokenIn < zeroCost ? tokenIn : zeroCost;
  const paidTokenPortion = tokenIn - zeroCostPortion;
  const paidBalance = balance - zeroCost;
  const costBasisPortion = paidTokenPortion === 0n
    ? 0n
    : paidTokenPortion === paidBalance
      ? costBasis
      : costBasis * paidTokenPortion / paidBalance;
  const profit = gross > costBasisPortion ? gross - costBasisPortion : 0n;
  const tax = ceilPpm(profit, BigInt(config.profitTaxRate));
  const floorPart = tax * BigInt(config.taxFloorBps) / 10_000n;
  const nodePart = tax * BigInt(config.taxNodeBps) / 10_000n;
  const issuerPart = tax * BigInt(config.taxIssuerBps) / 10_000n;
  const platformPart = tax - floorPart - nodePart - issuerPart;

  return {
    gross,
    costBasisPortion,
    profit,
    tax,
    floorPart,
    nodePart,
    issuerPart,
    platformPart
  };
}

function expectExactProfitTax(event, seller, expected) {
  expect(event).to.not.equal(undefined);
  expect(event.args.seller).to.equal(seller);
  expect(event.args.gross).to.equal(expected.gross);
  expect(event.args.costBasisPortion).to.equal(expected.costBasisPortion);
  expect(event.args.profit).to.equal(expected.profit);
  expect(event.args.tax).to.equal(expected.tax);
  expect(event.args.floorPart).to.equal(expected.floorPart);
  expect(event.args.nodePart).to.equal(expected.nodePart);
  expect(event.args.issuerPart).to.equal(expected.issuerPart);
  expect(event.args.platformPart).to.equal(expected.platformPart);
}

async function deployAccountingFixture(configOverrides = {}) {
  const [issuer, platform, buyer, zeroCostSeller, presaleNode] = await ethers.getSigners();

  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();
  await usdt.waitForDeployment();

  const curveParamsHash = ethers.keccak256(ethers.toUtf8Bytes("accounting-standard"));
  const CurveTable = await ethers.getContractFactory("CurveTable");
  const curve = await CurveTable.deploy(
    curveParamsHash,
    [units("0"), units("30000000"), units("60000000"), units("300000000")],
    [units("0.001"), units("0.001"), units("0.002"), units("0.01")],
    false
  );
  await curve.waitForDeployment();

  const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
  const adapter = await Adapter.deploy();
  await adapter.waitForDeployment();

  const config = {
    issuer: issuer.address,
    platformPayout: platform.address,
    stableToken: await usdt.getAddress(),
    curveTable: await curve.getAddress(),
    graduationAdapter: await adapter.getAddress(),
    altToken: ethers.ZeroAddress,
    tokenName: "SeedX Accounting",
    tokenSymbol: "SDXA",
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
    curveParamsHash
  };
  Object.assign(config, configOverrides);

  const { project } = await deploySeedXProject(issuer);
  await project.initialize(config);
  const projectAddress = await project.getAddress();

  const nodeAccounts = [presaleNode];
  for (let i = 0; i < 49; i++) {
    nodeAccounts.push(deterministicWallet(i));
  }

  for (const node of nodeAccounts) {
    await network.provider.send("hardhat_setBalance", [node.address, "0x1000000000000000000"]);
    await usdt.mint(node.address, units("600"));
    await usdt.connect(node).approve(projectAddress, ethers.MaxUint256);
    await project.connect(node).subscribeNode(3);
  }

  await usdt.mint(buyer.address, units("1000000"));
  await usdt.connect(buyer).approve(projectAddress, ethers.MaxUint256);

  const payoutAddresses = [
    issuer.address,
    platform.address,
    ...nodeAccounts.map((node) => node.address)
  ];

  return {
    project,
    usdt,
    curve,
    adapter,
    issuer,
    platform,
    buyer,
    zeroCostSeller,
    presaleNode,
    nodeAccounts,
    payoutAddresses,
    config
  };
}

async function deployCustomSplitAccountingFixture() {
  return deployAccountingFixture({
    feeFloorBps: 5500,
    feeNodeBps: 2500,
    feeIssuerBps: 500,
    feePlatformBps: 1500,
    taxFloorBps: 5500,
    taxNodeBps: 2500,
    taxIssuerBps: 500,
    taxPlatformBps: 1500
  });
}

async function outstandingPayoutFor(project, account) {
  const [fees, taxes] = await Promise.all([
    project.claimableFees(account),
    project.claimableTaxes(account)
  ]);
  return fees + taxes;
}

async function expectedClaim(project, account, kind) {
  return kind === "fees"
    ? project.claimableFees(account)
    : project.claimableTaxes(account);
}

async function assertAccountingInvariants(fixture, step) {
  const { project, usdt, curve, payoutAddresses } = fixture;
  const projectAddress = await project.getAddress();
  const [
    totalSupply,
    supplyUserTotal,
    supplyNode,
    supplyPledged,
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
    usdt.balanceOf(projectAddress)
  ]);

  expect(
    totalSupply,
    `${step}: total supply must equal user + node + pledged supply`
  ).to.equal(supplyUserTotal + supplyNode + supplyPledged);

  const floorCommitment = floorPrice * totalSupply / WAD;
  expect(
    floorPool + totalPledgeDebt,
    `${step}: floor cash plus pledge receivable must cover the floor commitment`
  ).to.be.gte(floorCommitment);
  expect(reserveCash, `${step}: floor pool must remain a strict reserve subset`).to.be.gte(floorPool);

  const curveLiability = await curve.effectiveAreaBetween(0, totalSupply, floorPrice);
  expect(
    reserveCash + totalPledgeDebt,
    `${step}: reserve cash plus pledge receivable must cover the full curve liability`
  ).to.be.gte(curveLiability);

  const outstandingPayouts = await Promise.all(
    payoutAddresses.map((account) => outstandingPayoutFor(project, account))
  );
  const knownUnclaimed = outstandingPayouts.reduce((sum, amount) => sum + amount, 0n);
  expect(
    stableBalance,
    `${step}: real stable balance must cover reserve cash and every known unclaimed payout`
  ).to.be.gte(reserveCash + knownUnclaimed);
}

async function executeAndCheck(fixture, step, transactionPromise) {
  const transaction = await transactionPromise;
  const receipt = await transaction.wait();
  await assertAccountingInvariants(fixture, step);
  return receipt;
}

async function claimAndCheck(fixture, signer, kind, role) {
  const { project, usdt } = fixture;
  const account = await signer.getAddress();
  const method = kind === "fees" ? "claimFees" : "claimTaxes";
  const eventName = kind === "fees" ? "FeesClaimed" : "TaxesClaimed";
  const expected = await expectedClaim(project, account, kind);
  expect(expected, `${role} must have ${kind} to claim`).to.be.gt(0n);

  const balanceBefore = await usdt.balanceOf(account);
  const receipt = await executeAndCheck(
    fixture,
    `${role} ${method}`,
    project.connect(signer)[method]()
  );
  const event = parsedEvent(receipt, project, eventName);

  expect(event, `${role} ${method} must emit ${eventName}`).to.not.equal(undefined);
  expect(event.args[0]).to.equal(account);
  expect(event.args[1]).to.equal(expected);
  expect(await usdt.balanceOf(account)).to.equal(balanceBefore + expected);

  await expect(project.connect(signer)[method]())
    .to.be.revertedWithCustomError(project, "NothingToClaim");
  await assertAccountingInvariants(fixture, `${role} ${method} NothingToClaim`);
}

async function createZeroCostProfit(fixture, buyCash, tokenToSell, label) {
  const { project, buyer, zeroCostSeller } = fixture;

  await executeAndCheck(
    fixture,
    `${label} buy`,
    project.connect(buyer).buy(buyCash, 0)
  );
  expect(await project.costBasis(buyer.address), `${label}: buyer must hold cost basis`).to.be.gt(0n);

  await executeAndCheck(
    fixture,
    `${label} transfer to zero-cost seller`,
    project.connect(buyer).transfer(zeroCostSeller.address, tokenToSell)
  );
  expect(await project.costBasis(zeroCostSeller.address), `${label}: receiver cost basis must be zero`).to.equal(0n);
  expect(await project.zeroCostBalance(zeroCostSeller.address), `${label}: receiver must enter zero-cost bucket`)
    .to.equal(tokenToSell);

  const sellReceipt = await executeAndCheck(
    fixture,
    `${label} zero-cost sell`,
    project.connect(zeroCostSeller).sell(tokenToSell, 0)
  );
  const taxEvent = parsedEvent(sellReceipt, project, "ProfitTaxCharged");

  expect(taxEvent, `${label}: sell must emit ProfitTaxCharged`).to.not.equal(undefined);
  expect(taxEvent.args.seller).to.equal(zeroCostSeller.address);
  expect(taxEvent.args.costBasisPortion).to.equal(0n);
  expect(taxEvent.args.profit).to.equal(taxEvent.args.gross);
  expect(taxEvent.args.tax).to.be.gt(0n);
  return taxEvent;
}

describe("SeedXProject production accounting", function () {
  this.timeout(120_000);

  it("keeps supply, floor, reserve, and payout coverage through deterministic trades and role claims", async function () {
    const fixture = await loadFixture(deployAccountingFixture);
    const { project, buyer, issuer, platform, presaleNode } = fixture;

    expect(await project.projectState()).to.equal(2n);
    await assertAccountingInvariants(fixture, "node sale finalized into Trading");

    await createZeroCostProfit(fixture, units("100"), units("20000"), "primary sequence");

    await executeAndCheck(
      fixture,
      "pledge-buy",
      project.connect(buyer).pledgeBuy(units("10000"), units("50000"), ethers.MaxUint256)
    );
    let position = await project.pledgePosition(buyer.address);
    expect(position.amount).to.equal(units("10000"));
    expect(position.debt).to.be.gt(0n);

    await executeAndCheck(
      fixture,
      "partial unpledge",
      project.connect(buyer).unpledge(units("2500"))
    );
    position = await project.pledgePosition(buyer.address);
    expect(position.amount).to.equal(units("7500"));
    expect(position.debt).to.be.gt(0n);

    for (const [role, signer] of [
      ["issuer", issuer],
      ["platform", platform],
      ["presale node", presaleNode]
    ]) {
      await claimAndCheck(fixture, signer, "fees", role);
    }

    for (const [role, signer] of [
      ["issuer", issuer],
      ["platform", platform],
      ["presale node", presaleNode]
    ]) {
      await claimAndCheck(fixture, signer, "taxes", role);
    }
  });

  it("uses a non-default administrator split for real fee and profit-tax accounting", async function () {
    const fixture = await loadFixture(deployCustomSplitAccountingFixture);
    const { project, buyer, issuer, platform } = fixture;
    const issuerFeesBefore = await project.claimableFees(issuer.address);
    const platformFeesBefore = await project.claimableFees(platform.address);
    const buyReceipt = await executeAndCheck(
      fixture,
      "custom split buy",
      project.connect(buyer).buy(units("100"), 0)
    );
    const buyEvent = parsedEvent(buyReceipt, project, "Buy");
    const fee = buyEvent.args.fee;
    const feeFloor = fee * 5500n / 10_000n;
    const feeNode = fee * 2500n / 10_000n;
    const feeIssuer = fee * 500n / 10_000n;
    const feePlatform = fee - feeFloor - feeNode - feeIssuer;
    expect(await project.claimableFees(issuer.address)).to.equal(issuerFeesBefore + feeIssuer);
    expect(await project.claimableFees(platform.address)).to.equal(platformFeesBefore + feePlatform);

    const taxEvent = await createZeroCostProfit(
      fixture,
      units("20"),
      units("5000"),
      "custom split tax"
    );
    const tax = taxEvent.args.tax;
    const taxFloor = tax * 5500n / 10_000n;
    const taxNode = tax * 2500n / 10_000n;
    const taxIssuer = tax * 500n / 10_000n;
    expect(taxEvent.args.floorPart).to.equal(taxFloor);
    expect(taxEvent.args.nodePart).to.equal(taxNode);
    expect(taxEvent.args.issuerPart).to.equal(taxIssuer);
    expect(taxEvent.args.platformPart).to.equal(tax - taxFloor - taxNode - taxIssuer);
  });

  it("stops allocating new fees and taxes to a fully released presale node", async function () {
    const fixture = await loadFixture(deployAccountingFixture);
    const { project, presaleNode, nodeAccounts } = fixture;

    await assertAccountingInvariants(fixture, "release sequence initial state");
    await createZeroCostProfit(fixture, units("100"), units("20000"), "pre-release rewards");
    await claimAndCheck(fixture, presaleNode, "fees", "presale node before release");
    await claimAndCheck(fixture, presaleNode, "taxes", "presale node before release");

    const releaseTimestamp = Number(await project.presaleLockStart()) + 365 * DAY;
    await network.provider.send("evm_setNextBlockTimestamp", [releaseTimestamp]);
    await executeAndCheck(
      fixture,
      "full presale node release",
      project.connect(presaleNode).claimUnlocked()
    );

    const nodeInfo = await project.nodes(presaleNode.address);
    expect(nodeInfo.claimed).to.equal(nodeInfo.totalLocked);
    expect(await expectedClaim(project, presaleNode.address, "fees")).to.equal(0n);
    expect(await expectedClaim(project, presaleNode.address, "taxes")).to.equal(0n);

    const activeNode = nodeAccounts[1];
    const activeFeeBefore = await project.claimableFees(activeNode.address);
    const activeTaxBefore = await project.claimableTaxes(activeNode.address);
    await createZeroCostProfit(fixture, units("20"), units("5000"), "post-release rewards");
    expect(await project.claimableFees(activeNode.address)).to.be.gt(activeFeeBefore);
    expect(await project.claimableTaxes(activeNode.address)).to.be.gt(activeTaxBefore);
    expect(await expectedClaim(project, presaleNode.address, "fees")).to.equal(0n);
    expect(await expectedClaim(project, presaleNode.address, "taxes")).to.equal(0n);

    await expect(project.connect(presaleNode).claimFees())
      .to.be.revertedWithCustomError(project, "NothingToClaim");
    await assertAccountingInvariants(fixture, "released node claimFees NothingToClaim");

    await expect(project.connect(presaleNode).claimTaxes())
      .to.be.revertedWithCustomError(project, "NothingToClaim");
    await assertAccountingInvariants(fixture, "released node claimTaxes NothingToClaim");
  });

  it("prevents a high-cost wallet from offsetting profit on externally received tokens", async function () {
    const fixture = await loadFixture(deployAccountingFixture);
    const { project, usdt, buyer, zeroCostSeller } = fixture;
    const projectAddress = await project.getAddress();

    await usdt.mint(zeroCostSeller.address, units("1000000"));
    await usdt.connect(zeroCostSeller).approve(projectAddress, ethers.MaxUint256);
    await executeAndCheck(fixture, "cheap wallet buy", project.connect(buyer).buy(units("100"), 0));
    await executeAndCheck(
      fixture,
      "high-cost wallet buy",
      project.connect(zeroCostSeller).buy(units("100"), 0)
    );

    const transferred = await project.balanceOf(buyer.address);
    const recipientCostBefore = await project.costBasis(zeroCostSeller.address);
    await executeAndCheck(
      fixture,
      "transfer into high-cost wallet",
      project.connect(buyer).transfer(zeroCostSeller.address, transferred)
    );
    expect(await project.zeroCostBalance(zeroCostSeller.address)).to.equal(transferred);

    const receipt = await executeAndCheck(
      fixture,
      "sell received zero-cost tokens",
      project.connect(zeroCostSeller).sell(transferred, 0)
    );
    const taxEvent = parsedEvent(receipt, project, "ProfitTaxCharged");
    const expectedTax = (taxEvent.args.gross * 100_000n + 999_999n) / 1_000_000n;

    expect(taxEvent.args.costBasisPortion).to.equal(0n);
    expect(taxEvent.args.profit).to.equal(taxEvent.args.gross);
    expect(taxEvent.args.tax).to.equal(expectedTax);
    expect(await project.costBasis(zeroCostSeller.address)).to.equal(recipientCostBefore);
    expect(await project.zeroCostBalance(zeroCostSeller.address)).to.equal(0n);
  });

  it("charges exact profit tax across the zero-cost boundary and clears every cost bucket on full exit", async function () {
    const fixture = await loadFixture(deployAccountingFixture);
    const { project, usdt, curve, buyer, zeroCostSeller, config } = fixture;
    const projectAddress = await project.getAddress();

    await usdt.mint(zeroCostSeller.address, units("1000000"));
    await usdt.connect(zeroCostSeller).approve(projectAddress, ethers.MaxUint256);
    await project.connect(zeroCostSeller).buy(units("2"), 0);
    await project.connect(buyer).buy(units("1"), 0);

    const transferred = await project.balanceOf(buyer.address);
    await project.connect(buyer).transfer(zeroCostSeller.address, transferred);

    const mixedBalance = await project.balanceOf(zeroCostSeller.address);
    const zeroCost = await project.zeroCostBalance(zeroCostSeller.address);
    const paidBalance = mixedBalance - zeroCost;
    const firstSellAmount = zeroCost + paidBalance / 2n;
    const firstExpected = await expectedProfitTax(
      project,
      curve,
      zeroCostSeller.address,
      firstSellAmount,
      config
    );
    const firstReceipt = await (
      await project.connect(zeroCostSeller).sell(firstSellAmount, 0)
    ).wait();

    expectExactProfitTax(
      parsedEvent(firstReceipt, project, "ProfitTaxCharged"),
      zeroCostSeller.address,
      firstExpected
    );
    expect(await project.zeroCostBalance(zeroCostSeller.address)).to.equal(0n);
    expect(await project.costBasis(zeroCostSeller.address))
      .to.equal(units("2") - firstExpected.costBasisPortion);

    const remainingBalance = await project.balanceOf(zeroCostSeller.address);
    const finalExpected = await expectedProfitTax(
      project,
      curve,
      zeroCostSeller.address,
      remainingBalance,
      config
    );
    const finalReceipt = await (
      await project.connect(zeroCostSeller).sell(remainingBalance, 0)
    ).wait();

    expectExactProfitTax(
      parsedEvent(finalReceipt, project, "ProfitTaxCharged"),
      zeroCostSeller.address,
      finalExpected
    );
    expect(await project.balanceOf(zeroCostSeller.address)).to.equal(0n);
    expect(await project.costBasis(zeroCostSeller.address)).to.equal(0n);
    expect(await project.zeroCostBalance(zeroCostSeller.address)).to.equal(0n);
    await assertAccountingInvariants(fixture, "mixed-bucket full exit");
  });

  it("rolls back every token, cost, supply, stable, and event change when minCashOut fails after burn accounting", async function () {
    const fixture = await loadFixture(deployAccountingFixture);
    const { project, usdt, buyer, zeroCostSeller } = fixture;
    const projectAddress = await project.getAddress();

    await usdt.mint(zeroCostSeller.address, units("1000000"));
    await usdt.connect(zeroCostSeller).approve(projectAddress, ethers.MaxUint256);
    await project.connect(zeroCostSeller).buy(units("2"), 0);
    await project.connect(buyer).buy(units("1"), 0);
    const transferred = await project.balanceOf(buyer.address);
    await project.connect(buyer).transfer(zeroCostSeller.address, transferred);

    const mixedBalance = await project.balanceOf(zeroCostSeller.address);
    const zeroCost = await project.zeroCostBalance(zeroCostSeller.address);
    const sellAmount = zeroCost + (mixedBalance - zeroCost) / 2n;
    const before = {
      balance: mixedBalance,
      totalSupply: await project.totalSupply(),
      supplyUserTotal: await project.supplyUserTotal(),
      costBasis: await project.costBasis(zeroCostSeller.address),
      zeroCostBalance: zeroCost,
      userStable: await usdt.balanceOf(zeroCostSeller.address),
      projectStable: await usdt.balanceOf(projectAddress)
    };
    const beforeBlock = await ethers.provider.getBlockNumber();

    await expect(
      project.connect(zeroCostSeller).sell(
        sellAmount,
        ethers.MaxUint256,
        { gasLimit: 10_000_000 }
      )
    ).to.be.revertedWithCustomError(project, "SlippageExceeded");

    const afterBlock = await ethers.provider.getBlockNumber();
    expect(await project.balanceOf(zeroCostSeller.address)).to.equal(before.balance);
    expect(await project.totalSupply()).to.equal(before.totalSupply);
    expect(await project.supplyUserTotal()).to.equal(before.supplyUserTotal);
    expect(await project.costBasis(zeroCostSeller.address)).to.equal(before.costBasis);
    expect(await project.zeroCostBalance(zeroCostSeller.address)).to.equal(before.zeroCostBalance);
    expect(await usdt.balanceOf(zeroCostSeller.address)).to.equal(before.userStable);
    expect(await usdt.balanceOf(projectAddress)).to.equal(before.projectStable);

    let persistedLogs = [];
    if (afterBlock > beforeBlock) {
      persistedLogs = await ethers.provider.getLogs({
        address: projectAddress,
        fromBlock: beforeBlock + 1,
        toBlock: afterBlock
      });
    }
    expect(persistedLogs).to.deep.equal([]);
    await assertAccountingInvariants(fixture, "late minCashOut rollback");
  });
});
