const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;
const BPS = 10_000n;
const RATE_DENOMINATOR = 1_000_000n;
const REWARD_PRECISION = 10n ** 36n;

function tokenUnits(value) {
  return ethers.parseUnits(value, 18);
}

function eventFrom(receipt, contract, eventName) {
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

async function fundStable(stable, signer, amount, decimals) {
  if (decimals !== 8) {
    await stable.mint(signer.address, amount);
    return;
  }

  // MockEightDecimalToken intentionally has no public mint entrypoint. Its OZ ERC20
  // balance mapping is slot zero, so seed only this test fixture's account balance.
  const balanceSlot = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [signer.address, 0])
  );
  await network.provider.send("hardhat_setStorageAt", [
    await stable.getAddress(),
    balanceSlot,
    ethers.toBeHex(amount, 32)
  ]);
  expect(await stable.balanceOf(signer.address)).to.equal(amount);
}

class RewardOracle {
  constructor() {
    this.accumulator = 0n;
    this.accounts = new Map();
  }

  key(account) {
    return account.toLowerCase();
  }

  account(account) {
    const key = this.key(account);
    if (!this.accounts.has(key)) {
      this.accounts.set(key, {
        balance: 0n,
        checkpoint: 0n,
        remainder: 0n,
        stored: 0n,
        claimed: 0n
      });
    }
    return this.accounts.get(key);
  }

  distribute(amount, supply) {
    expect(supply).to.be.gt(0n);
    this.accumulator += amount * REWARD_PRECISION / supply;
  }

  settle(account) {
    const state = this.account(account);
    const delta = this.accumulator - state.checkpoint;
    if (delta > 0n && state.balance > 0n) {
      const scaled = state.balance * delta + state.remainder;
      state.stored += scaled / REWARD_PRECISION;
      state.remainder = scaled % REWARD_PRECISION;
    }
    state.checkpoint = this.accumulator;
    return state;
  }

  setBalance(account, balance) {
    const state = this.settle(account);
    state.balance = balance;
  }

  pending(account) {
    const state = this.account(account);
    const delta = this.accumulator - state.checkpoint;
    if (delta === 0n || state.balance === 0n) return state.stored;
    return state.stored + (state.balance * delta + state.remainder) / REWARD_PRECISION;
  }

  claim(account) {
    const state = this.settle(account);
    const amount = state.stored;
    state.stored = 0n;
    state.claimed += amount;
    return amount;
  }
}

async function deployRewardFixture(options = {}) {
  const {
    decimals = 18,
    irregularNodeSupply = true,
    nodeCount = 150,
    nodePrice: requestedNodePrice,
    fOpen: requestedFOpen,
    curveSupplies: requestedCurveSupplies,
    curvePrices: requestedCurvePrices,
    configOverrides = {}
  } = options;
  const [issuer, platform, node, buyer, seller, activeNode, caller] = await ethers.getSigners();
  const unit = 10n ** BigInt(decimals);

  const stableContract = decimals === 6
    ? "MockSixDecimalToken"
    : decimals === 8
      ? "MockEightDecimalToken"
      : "MockUSDT";
  const Stable = await ethers.getContractFactory(stableContract);
  const stable = await Stable.deploy();
  const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
  const adapter = await Adapter.deploy();

  const nodePrice = requestedNodePrice ?? 30_000n * unit / BigInt(nodeCount);
  const fOpen = requestedFOpen ?? unit / 1_000n + (irregularNodeSupply ? 1n : 0n);
  const curveSupplies = requestedCurveSupplies ?? [
    0n,
    tokenUnits("30000000"),
    tokenUnits("60000000"),
    tokenUnits("300000000")
  ];
  const curveParamsHash = ethers.id(
    `node-reward-${decimals}-${nodePrice}-${fOpen}-${curveSupplies[curveSupplies.length - 1]}`
  );
  const CurveTable = await ethers.getContractFactory("CurveTable");
  const curve = await CurveTable.deploy(
    curveParamsHash,
    curveSupplies,
    requestedCurvePrices ?? [fOpen, fOpen, fOpen * 2n, fOpen * 10n],
    false
  );

  const config = {
    issuer: issuer.address,
    platformPayout: platform.address,
    stableToken: await stable.getAddress(),
    curveTable: await curve.getAddress(),
    graduationAdapter: await adapter.getAddress(),
    altToken: ethers.ZeroAddress,
    tokenName: "SeedX Node Reward Precision",
    tokenSymbol: "NRP",
    nodeCount,
    nodePrice,
    maxNodesPerAddress: nodeCount,
    fOpen,
    nodeSaleDuration: 7 * DAY,
    nodeVestingCliffDuration: 100,
    nodeVestingTotalDuration: 1_000,
    governanceVotingPeriod: 1,
    governanceTimelock: 1,
    graduationMinTradingDuration: 1,
    graduationNotice: 1,
    graduationVolumeWindow: 30,
    graduationTurnoverThresholdBps: 1_000,
    altTokenPerNode: 0,
    buyFeeRate: 20_000,
    sellFeeRate: 20_000,
    profitTaxRate: 100_000,
    minSingleBuy: unit,
    feeFloorBps: 6_000,
    feeNodeBps: 2_000,
    feeIssuerBps: 1_000,
    feePlatformBps: 1_000,
    taxFloorBps: 6_000,
    taxNodeBps: 2_000,
    taxIssuerBps: 1_000,
    taxPlatformBps: 1_000,
    curveParamsHash,
    ...configOverrides
  };

  const { project } = await deploySeedXProject();
  await project.initialize(config);
  const projectAddress = await project.getAddress();
  const funding = 2_000_000n * unit;
  for (const signer of [node, buyer, seller, activeNode, caller]) {
    await fundStable(stable, signer, funding, decimals);
    await stable.connect(signer).approve(projectAddress, ethers.MaxUint256);
  }
  await project.connect(node).subscribeNode(Math.min(config.nodeCount, 100));
  if (config.nodeCount > 100) {
    await project.connect(node).subscribeNode(config.nodeCount - 100);
  }

  return {
    project,
    stable,
    curve,
    adapter,
    issuer,
    platform,
    node,
    buyer,
    seller,
    activeNode,
    caller,
    unit,
    config
  };
}

async function buyAndReadNodePart(fixture, cashIn, signer = fixture.buyer) {
  const receipt = await (await fixture.project.connect(signer).buy(cashIn, 0)).wait();
  const buy = eventFrom(receipt, fixture.project, "Buy");
  expect(buy).to.not.equal(undefined);
  return {
    event: buy,
    nodePart: buy.args.fee * BigInt(fixture.config.feeNodeBps) / BPS
  };
}

describe("SeedXProject high-precision node rewards", function () {
  this.timeout(120_000);

  for (const decimals of [6, 8, 18]) {
    it(`lets the sole node claim a non-zero buy fee with a ${decimals}-decimal stable token`, async function () {
      const fixture = await deployRewardFixture({ decimals });
      const { project, stable, node, unit, config } = fixture;
      expect(await stable.decimals()).to.equal(decimals);
      const { event, nodePart } = await buyAndReadNodePart(fixture, 100n * unit);

      expect(event.args.fee).to.equal(100n * unit * BigInt(config.buyFeeRate) / RATE_DENOMINATOR);
      expect(nodePart).to.be.gt(0n);
      const claimable = await project.claimableFees(node.address);
      expect(claimable).to.be.gte(nodePart - 1n);
      expect(claimable).to.be.lte(nodePart);
      expect(claimable).to.be.gt(0n);

      const before = await stable.balanceOf(node.address);
      await expect(project.connect(node).claimFees())
        .to.emit(project, "FeesClaimed")
        .withArgs(node.address, claimable);
      expect(await stable.balanceOf(node.address) - before).to.equal(claimable);
      expect(await project.claimableFees(node.address)).to.equal(0n);
    });
  }

  it("charges zero-cost profit tax and lets the node claim its tax share", async function () {
    const fixture = await deployRewardFixture({ decimals: 6 });
    const { project, stable, buyer, seller, node, unit } = fixture;
    const { event: buy } = await buyAndReadNodePart(fixture, 200n * unit);
    const tokenIn = buy.args.tokenOut / 2n;
    await project.connect(buyer).transfer(seller.address, tokenIn);

    const receipt = await (await project.connect(seller).sell(tokenIn, 0)).wait();
    const tax = eventFrom(receipt, project, "ProfitTaxCharged");
    expect(tax).to.not.equal(undefined);
    expect(tax.args.costBasisPortion).to.equal(0n);
    expect(tax.args.profit).to.equal(tax.args.gross);
    expect(tax.args.tax).to.be.gt(0n);
    expect(tax.args.nodePart).to.be.gt(0n);

    const claimable = await project.claimableTaxes(node.address);
    expect(claimable).to.be.gte(tax.args.nodePart - 1n);
    expect(claimable).to.be.lte(tax.args.nodePart);
    expect(claimable).to.be.gt(0n);
    const before = await stable.balanceOf(node.address);
    await expect(project.connect(node).claimTaxes())
      .to.emit(project, "TaxesClaimed")
      .withArgs(node.address, claimable);
    expect(await stable.balanceOf(node.address) - before).to.equal(claimable);
    expect(await project.claimableTaxes(node.address)).to.equal(0n);
  });

  it("preserves raw-unit fractions across a seeded sequence of micro distributions and claims", async function () {
    const fixture = await deployRewardFixture({
      decimals: 6,
      curvePrices: [1_000n, 1_000n, 1_000n, 1_000n],
      configOverrides: {
        buyFeeRate: 100,
        feeFloorBps: 6_000,
        feeNodeBps: 100,
        feeIssuerBps: 2_900,
        feePlatformBps: 1_000
      }
    });
    const { project, stable, node, issuer, platform, unit } = fixture;
    const oracle = new RewardOracle();
    const supply = await project.supplyNode();
    oracle.setBalance(node.address, supply);
    let seed = 0x5eedn;
    let totalNodeParts = 0n;

    for (let i = 0; i < 64; i++) {
      const { nodePart } = await buyAndReadNodePart(fixture, unit);
      expect(nodePart).to.equal(1n);
      totalNodeParts += nodePart;
      oracle.distribute(nodePart, supply);
      expect(await project.claimableFees(node.address), `pending after micro distribution ${i}`)
        .to.equal(oracle.pending(node.address));

      seed = (seed * 1_103_515_245n + 12_345n) & 0x7fff_ffffn;
      if (seed % 5n === 0n && oracle.pending(node.address) > 0n) {
        const expected = oracle.claim(node.address);
        const before = await stable.balanceOf(node.address);
        await project.connect(node).claimFees();
        expect(await stable.balanceOf(node.address) - before).to.equal(expected);
      }
    }

    if (oracle.pending(node.address) > 0n) {
      const expected = oracle.claim(node.address);
      const before = await stable.balanceOf(node.address);
      await project.connect(node).claimFees();
      expect(await stable.balanceOf(node.address) - before).to.equal(expected);
    }
    expect(await project.claimableFees(node.address)).to.equal(oracle.pending(node.address));
    expect(oracle.account(node.address).claimed).to.be.lte(totalNodeParts);
    expect(totalNodeParts - oracle.account(node.address).claimed).to.be.lte(1n);

    const direct = await project.claimableFees(issuer.address) + await project.claimableFees(platform.address);
    const unclassified = await stable.balanceOf(await project.getAddress())
      - await project.reserveCash()
      - direct
      - await project.claimableFees(node.address);
    expect(unclassified).to.be.gte(0n);
    expect(unclassified).to.be.lte(1n);
  });

  it("isolates historical rewards across active lock, partial unlock, full unlock, and later distributions", async function () {
    const fixture = await deployRewardFixture({ decimals: 6 });
    const { project, stable, node, buyer, activeNode, unit } = fixture;
    const oracle = new RewardOracle();
    oracle.setBalance(node.address, await project.supplyNode());

    async function distribute(cashIn) {
      const supplyBefore = await project.supplyNode();
      const { nodePart } = await buyAndReadNodePart(fixture, cashIn);
      oracle.distribute(nodePart, supplyBefore);
    }

    await distribute(10n * unit);
    await distribute(200n * unit);
    const activeAmount = await project.nodeTokenUnit();
    expect(await project.balanceOf(buyer.address)).to.be.gte(activeAmount);
    await project.connect(buyer).transfer(activeNode.address, activeAmount);
    await project.connect(activeNode).lockNode(activeAmount);
    oracle.setBalance(activeNode.address, activeAmount);

    expect(await project.claimableFees(activeNode.address)).to.equal(0n);
    expect(await project.claimableFees(node.address)).to.equal(oracle.pending(node.address));

    await distribute(20n * unit);
    expect(await project.claimableFees(node.address)).to.equal(oracle.pending(node.address));
    expect(await project.claimableFees(activeNode.address)).to.equal(oracle.pending(activeNode.address));

    const start = Number(await project.presaleLockStart());
    await network.provider.send("evm_setNextBlockTimestamp", [start + 550]);
    const partialReceipt = await (await project.connect(node).claimUnlocked()).wait();
    const partial = eventFrom(partialReceipt, project, "UnlockedClaimed").args.tokenAmount;
    const oldState = oracle.account(node.address);
    oracle.setBalance(node.address, oldState.balance - partial);
    expect(await project.supplyNode()).to.equal(
      oracle.account(node.address).balance + oracle.account(activeNode.address).balance
    );

    await distribute(20n * unit);
    for (const signer of [node, activeNode]) {
      const address = signer.address;
      expect(await project.claimableFees(address)).to.equal(oracle.pending(address));
      const expected = oracle.claim(address);
      const before = await stable.balanceOf(address);
      await project.connect(signer).claimFees();
      expect(await stable.balanceOf(address) - before).to.equal(expected);
      expect(await project.claimableFees(address)).to.equal(0n);
    }

    await network.provider.send("evm_setNextBlockTimestamp", [start + 1_001]);
    const finalReceipt = await (await project.connect(node).claimUnlocked()).wait();
    const finalRelease = eventFrom(finalReceipt, project, "UnlockedClaimed").args.tokenAmount;
    oracle.setBalance(node.address, oracle.account(node.address).balance - finalRelease);
    expect(oracle.account(node.address).balance).to.equal(0n);

    await distribute(10n * unit);
    expect(await project.claimableFees(node.address)).to.equal(oracle.pending(node.address));
    expect(await project.claimableFees(node.address)).to.equal(0n);
    expect(await project.claimableFees(activeNode.address)).to.equal(oracle.pending(activeNode.address));
    expect(await project.claimableFees(activeNode.address)).to.be.gt(0n);
  });

  it("isolates fee and tax rewards across a full active-lock exit and same-address relock", async function () {
    const fixture = await deployRewardFixture({
      decimals: 6,
      curvePrices: [1_000n, 1_000n, 1_000n, 1_000n]
    });
    const { project, stable, buyer, seller, activeNode, unit, config } = fixture;
    const feeOracle = new RewardOracle();
    const taxOracle = new RewardOracle();
    let eligibleFeeParts = 0n;
    let eligibleTaxParts = 0n;
    let claimedFees = 0n;
    let claimedTaxes = 0n;

    async function distributeBuy(cashIn, eligible) {
      const supplyBefore = await project.supplyNode();
      const { event, nodePart } = await buyAndReadNodePart(fixture, cashIn);
      feeOracle.distribute(nodePart, supplyBefore);
      if (eligible) eligibleFeeParts += nodePart;
      return event;
    }

    async function distributeZeroCostSell(tokenIn, eligible) {
      await project.connect(buyer).transfer(seller.address, tokenIn);
      const supplyBefore = await project.supplyNode();
      const receipt = await (await project.connect(seller).sell(tokenIn, 0)).wait();
      const sell = eventFrom(receipt, project, "Sell");
      const tax = eventFrom(receipt, project, "ProfitTaxCharged");
      expect(sell).to.not.equal(undefined);
      expect(tax).to.not.equal(undefined);
      expect(tax.args.costBasisPortion).to.equal(0n);
      expect(tax.args.profit).to.equal(tax.args.gross);
      expect(tax.args.tax).to.be.gt(0n);

      const feeNodePart = sell.args.fee * BigInt(config.feeNodeBps) / BPS;
      feeOracle.distribute(feeNodePart, supplyBefore);
      taxOracle.distribute(tax.args.nodePart, supplyBefore);
      if (eligible) {
        eligibleFeeParts += feeNodePart;
        eligibleTaxParts += tax.args.nodePart;
      }
    }

    async function distributeBatch(cashIn, eligible) {
      const buy = await distributeBuy(cashIn, eligible);
      await distributeZeroCostSell(buy.args.tokenOut / 4n, eligible);
    }

    async function claimReward(viewName, claimName, oracle) {
      const expected = oracle.pending(activeNode.address);
      expect(await project[viewName](activeNode.address)).to.equal(expected);
      expect(expected).to.be.gt(0n);
      const before = await stable.balanceOf(activeNode.address);
      await project.connect(activeNode)[claimName]();
      expect(await stable.balanceOf(activeNode.address) - before).to.equal(expected);
      expect(oracle.claim(activeNode.address)).to.equal(expected);
      expect(await project[viewName](activeNode.address)).to.equal(0n);
      return expected;
    }

    const preLockBuy = await distributeBuy(300n * unit, false);
    await distributeZeroCostSell(preLockBuy.args.tokenOut / 5n, false);
    const activeAmount = await project.nodeTokenUnit();
    expect(await project.balanceOf(buyer.address)).to.be.gte(activeAmount);
    await project.connect(buyer).transfer(activeNode.address, activeAmount);
    expect(await project.claimableFees(activeNode.address)).to.equal(0n);
    expect(await project.claimableTaxes(activeNode.address)).to.equal(0n);

    await project.connect(activeNode).lockNode(activeAmount);
    feeOracle.setBalance(activeNode.address, activeAmount);
    taxOracle.setBalance(activeNode.address, activeAmount);
    expect(await project.claimableFees(activeNode.address)).to.equal(0n);
    expect(await project.claimableTaxes(activeNode.address)).to.equal(0n);

    await distributeBatch(200n * unit, true);
    claimedFees += await claimReward("claimableFees", "claimFees", feeOracle);
    claimedTaxes += await claimReward("claimableTaxes", "claimTaxes", taxOracle);

    await distributeBatch(200n * unit, true);
    const frozenFees = feeOracle.pending(activeNode.address);
    const frozenTaxes = taxOracle.pending(activeNode.address);
    expect(frozenFees).to.be.gt(0n);
    expect(frozenTaxes).to.be.gt(0n);

    const firstLock = await project.nodes(activeNode.address);
    await network.provider.send("evm_setNextBlockTimestamp", [
      Number(firstLock.lockStart) + config.nodeVestingTotalDuration
    ]);
    await expect(project.connect(activeNode).claimUnlocked())
      .to.emit(project, "UnlockedClaimed")
      .withArgs(activeNode.address, activeAmount, 0);
    feeOracle.setBalance(activeNode.address, 0n);
    taxOracle.setBalance(activeNode.address, 0n);
    expect(await project.claimableFees(activeNode.address)).to.equal(frozenFees);
    expect(await project.claimableTaxes(activeNode.address)).to.equal(frozenTaxes);

    claimedFees += await claimReward("claimableFees", "claimFees", feeOracle);
    claimedTaxes += await claimReward("claimableTaxes", "claimTaxes", taxOracle);

    await distributeBatch(200n * unit, false);
    expect(await project.claimableFees(activeNode.address)).to.equal(0n);
    expect(await project.claimableTaxes(activeNode.address)).to.equal(0n);
    expect(feeOracle.pending(activeNode.address)).to.equal(0n);
    expect(taxOracle.pending(activeNode.address)).to.equal(0n);

    await project.connect(activeNode).lockNode(activeAmount);
    feeOracle.setBalance(activeNode.address, activeAmount);
    taxOracle.setBalance(activeNode.address, activeAmount);
    const secondLock = await project.nodes(activeNode.address);
    expect(secondLock.totalLocked).to.equal(activeAmount);
    expect(secondLock.claimed).to.equal(0n);
    expect(secondLock.lockStart).to.be.gt(firstLock.lockStart);
    expect(await project.claimableFees(activeNode.address)).to.equal(0n);
    expect(await project.claimableTaxes(activeNode.address)).to.equal(0n);

    await distributeBatch(200n * unit, true);
    claimedFees += await claimReward("claimableFees", "claimFees", feeOracle);
    claimedTaxes += await claimReward("claimableTaxes", "claimTaxes", taxOracle);

    expect(claimedFees).to.equal(feeOracle.account(activeNode.address).claimed);
    expect(claimedTaxes).to.equal(taxOracle.account(activeNode.address).claimed);
    expect(feeOracle.account(activeNode.address).remainder + taxOracle.account(activeNode.address).remainder)
      .to.be.gt(0n);
    expect(claimedFees).to.be.lte(eligibleFeeParts);
    expect(claimedTaxes).to.be.lte(eligibleTaxParts);
  });

  it("preserves pre-graduation rewards and distributes LP stable fees to a separate node", async function () {
    const fixture = await deployRewardFixture({ decimals: 18, irregularNodeSupply: false });
    const { project, stable, adapter, node, buyer, issuer, platform, caller, unit } = fixture;
    await buyAndReadNodePart(fixture, 10n * unit);
    const preGraduationNodeFees = await project.claimableFees(node.address);
    expect(preGraduationNodeFees).to.be.gt(0n);

    await network.provider.send("evm_increaseTime", [2]);
    await network.provider.send("evm_mine");
    await project.connect(issuer).triggerGraduation();
    await network.provider.send("evm_increaseTime", [2]);
    await network.provider.send("evm_mine");
    await project.executeGraduation();
    expect(await project.projectState()).to.equal(4n);
    expect(await project.claimableFees(node.address)).to.equal(preGraduationNodeFees);

    const nodeBeforeMigrationClaim = await stable.balanceOf(node.address);
    await project.connect(node).claimFees();
    expect(await stable.balanceOf(node.address) - nodeBeforeMigrationClaim).to.equal(preGraduationNodeFees);

    const stableFees = 100n * unit;
    const poolId = await project.graduatedPoolId();
    await stable.connect(buyer).approve(await adapter.getAddress(), stableFees);
    await adapter.connect(buyer).setMockFees(poolId, stableFees, 0);
    const issuerBefore = await project.claimableFees(issuer.address);
    const platformBefore = await project.claimableFees(platform.address);
    const receipt = await (await project.connect(caller).collectAndDistribute()).wait();
    const distributed = eventFrom(receipt, project, "LPFeeDistributed");
    expect(distributed.args.nodePart + distributed.args.creatorPart + distributed.args.platformPart)
      .to.equal(stableFees);
    const nodeClaimable = await project.claimableFees(node.address);
    expect(nodeClaimable).to.be.gte(distributed.args.nodePart - 1n);
    expect(nodeClaimable).to.be.lte(distributed.args.nodePart);
    expect(await project.claimableFees(issuer.address) - issuerBefore).to.equal(distributed.args.creatorPart);
    expect(await project.claimableFees(platform.address) - platformBefore).to.equal(distributed.args.platformPart);

    const nodeBeforeLpClaim = await stable.balanceOf(node.address);
    await project.connect(node).claimFees();
    expect(await stable.balanceOf(node.address) - nodeBeforeLpClaim).to.equal(nodeClaimable);
  });

  it("supports node supply above the reward-precision scale without losing node fees", async function () {
    const unit = 10n ** 18n;
    const fixture = await deployRewardFixture({
      decimals: 18,
      irregularNodeSupply: false,
      nodeCount: 100,
      nodePrice: 300n * unit,
      fOpen: 30_000n,
      curveSupplies: [0n, REWARD_PRECISION, 2n * REWARD_PRECISION, 3n * REWARD_PRECISION]
    });
    const { project, buyer } = fixture;
    expect(await project.supplyNode()).to.equal(REWARD_PRECISION);

    await buyAndReadNodePart(fixture, 400n * unit);
    const activeAmount = await project.nodeTokenUnit();
    expect(await project.balanceOf(buyer.address)).to.be.gte(activeAmount);
    await project.connect(buyer).lockNode(activeAmount);
    expect(await project.supplyNode()).to.equal(REWARD_PRECISION + activeAmount);

    const { nodePart } = await buyAndReadNodePart(fixture, 200n * unit);
    expect(nodePart).to.be.gt(0n);
    expect(await project.claimableFees(fixture.node.address)).to.be.gt(0n);
    expect(await project.claimableFees(buyer.address)).to.be.gt(0n);
  });
});
