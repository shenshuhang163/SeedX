const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");
const { mineHookSalt } = require("../../scripts/lib/uniswap-v4-hook");

function usd6(value) {
  return ethers.parseUnits(value, 6);
}

function tokenUnits(value) {
  return ethers.parseUnits(value, 18);
}

async function mineAfter(seconds) {
  await network.provider.send("evm_increaseTime", [seconds]);
  await network.provider.send("evm_mine");
}

async function deployAdapter(stableIsCurrency0, stableContract = "MockSixDecimalToken", initializeTick = 0) {
  const Project = await ethers.getContractFactory("MockGraduationProject");
  const Stable = await ethers.getContractFactory(stableContract);
  let project;
  let stable;
  for (let i = 0; i < 32; i++) {
    const projectCandidate = await Project.deploy();
    const stableCandidate = await Stable.deploy();
    if ((BigInt(await stableCandidate.getAddress()) < BigInt(await projectCandidate.getAddress())) === stableIsCurrency0) {
      project = projectCandidate;
      stable = stableCandidate;
      break;
    }
  }
  if (!stable) throw new Error("Could not deploy the requested token ordering");

  const Permit2 = await ethers.getContractFactory("MockPermit2");
  const permit2 = await Permit2.deploy();
  const PoolManager = await ethers.getContractFactory("MockUniswapV4PoolManager");
  const poolManager = await PoolManager.deploy();
  await poolManager.setNextInitializeTick(initializeTick);
  const PositionManager = await ethers.getContractFactory("MockUniswapV4PositionManager");
  const positionManager = await PositionManager.deploy(
    await poolManager.getAddress(),
    await permit2.getAddress()
  );
  const Adapter = await ethers.getContractFactory("UniswapV4GraduationAdapter");
  const Hook = await ethers.getContractFactory("SeedXUniswapV4Hook");
  const [deployer] = await ethers.getSigners();
  const adapterAddress = ethers.getCreateAddress({
    from: deployer.address,
    nonce: await ethers.provider.getTransactionCount(deployer.address)
  });
  const hookDeployment = await Hook.getDeployTransaction(
    await poolManager.getAddress(),
    await positionManager.getAddress(),
    adapterAddress
  );
  const { salt: hookSalt } = mineHookSalt(adapterAddress, hookDeployment.data);
  const adapter = await Adapter.deploy(
    await positionManager.getAddress(),
    await poolManager.getAddress(),
    await permit2.getAddress(),
    3_000,
    60,
    hookSalt
  );
  return { project, stable, permit2, poolManager, positionManager, adapter };
}

describe("UniswapV4GraduationAdapter", function () {
  for (const stableIsCurrency0 of [false, true]) {
    it(`creates an adapter-locked USDG position (${stableIsCurrency0 ? "stable0" : "stable1"})`, async function () {
      const [feePayer, outsider] = await ethers.getSigners();
      const { project, stable, permit2, poolManager, positionManager, adapter } = await deployAdapter(stableIsCurrency0);

      const [currency0, currency1] = BigInt(await stable.getAddress()) < BigInt(await project.getAddress())
        ? [await stable.getAddress(), await project.getAddress()]
        : [await project.getAddress(), await stable.getAddress()];
      const key = {
        currency0,
        currency1,
        fee: 3000,
        tickSpacing: 60,
        hooks: await adapter.hook()
      };
      const hook = await ethers.getContractAt("SeedXUniswapV4Hook", await adapter.hook());
      await expect(poolManager.connect(outsider).initialize(key, 1n << 96n))
        .to.be.revertedWithCustomError(hook, "UnauthorizedInitialization");

      await stable.mint(await project.getAddress(), usd6("1000"));
      await project.callTarget(
        await stable.getAddress(),
        stable.interface.encodeFunctionData("approve", [await adapter.getAddress(), ethers.MaxUint256])
      );
      const tx = await project.callTarget(
        await adapter.getAddress(),
        adapter.interface.encodeFunctionData("graduate", [
          await project.getAddress(),
          await project.getAddress(),
          await stable.getAddress(),
          usd6("1000"),
          usd6("0.001")
        ])
      );
      await expect(tx).to.emit(adapter, "UniswapV4Graduated");

      const [event] = await adapter.queryFilter(adapter.filters.UniswapV4Graduated());
      const position = await adapter.positions(event.args.poolId);
      expect(await positionManager.ownerOf(position.tokenId)).to.equal(await adapter.getAddress());
      expect(await positionManager.getPositionLiquidity(position.tokenId)).to.be.gt(0n);
      expect(position.stableIsCurrency0).to.equal(stableIsCurrency0);
      expect(event.args.stableUsed + position.stableDust).to.equal(usd6("1000"));
      expect(await stable.balanceOf(await adapter.getAddress())).to.equal(position.stableDust);
      expect(await positionManager.observedPermit2Allowance()).to.equal(event.args.stableUsed);
      expect(await positionManager.observedTokenAllowance()).to.equal(event.args.stableUsed);
      expect(await stable.allowance(await adapter.getAddress(), await permit2.getAddress())).to.equal(0n);
      expect(await permit2.allowance(
        await adapter.getAddress(),
        await stable.getAddress(),
        await positionManager.getAddress()
      )).to.equal(0n);
      await expect(positionManager.attemptRemove(position.tokenId, 1))
        .to.be.revertedWithCustomError(hook, "LiquidityRemovalLocked");
      await expect(poolManager.callBeforeRemove(
        outsider.address,
        key,
        { tickLower: -60, tickUpper: 60, liquidityDelta: -1, salt: ethers.ZeroHash }
      )).to.not.be.reverted;

      await expect(adapter.connect(outsider).collectFees(event.args.poolId))
        .to.be.revertedWithCustomError(adapter, "InvalidCaller");

      await stable.mint(feePayer.address, usd6("10"));
      await stable.connect(feePayer).approve(await positionManager.getAddress(), usd6("10"));
      if (stableIsCurrency0) {
        await positionManager.connect(feePayer).setFees(position.tokenId, usd6("10"), 0);
      } else {
        await positionManager.connect(feePayer).setFees(position.tokenId, 0, usd6("10"));
      }
      await project.callTarget(
        await adapter.getAddress(),
        adapter.interface.encodeFunctionData("collectFees", [event.args.poolId])
      );
      expect(await stable.balanceOf(await project.getAddress())).to.equal(usd6("10") + position.stableDust);
      expect((await adapter.positions(event.args.poolId)).stableDust).to.equal(0n);
    });
  }

  it("graduates a real SeedXProject using 6-decimal USDG accounting", async function () {
    const [issuer, platform, feePayer, caller] = await ethers.getSigners();
    const { project } = await deploySeedXProject();
    const { stable, positionManager, adapter } = await deployAdapter(false);

    const CurveTable = await ethers.getContractFactory("CurveTable");
    const curveParamsHash = ethers.id("robinhood-usdg-uniswap-v4");
    const curve = await CurveTable.deploy(
      curveParamsHash,
      [tokenUnits("0"), tokenUnits("30000000"), tokenUnits("300000000")],
      [usd6("0.001"), usd6("0.001"), usd6("0.01")],
      false
    );

    await project.initialize({
      issuer: issuer.address,
      platformPayout: platform.address,
      stableToken: await stable.getAddress(),
      curveTable: await curve.getAddress(),
      graduationAdapter: await adapter.getAddress(),
      altToken: ethers.ZeroAddress,
      tokenName: "SeedX Robinhood USDG",
      tokenSymbol: "SXUSDG",
      nodeCount: 150,
      nodePrice: usd6("200"),
      fOpen: usd6("0.001"),
      nodeSaleDuration: 7 * 24 * 60 * 60,
      maxNodesPerAddress: 150,
      nodeVestingCliffDuration: 30 * 24 * 60 * 60,
      nodeVestingTotalDuration: 365 * 24 * 60 * 60,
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
      minSingleBuy: usd6("1"),
    feeFloorBps: 6_000,
    feeNodeBps: 2_000,
    feeIssuerBps: 1_000,
    feePlatformBps: 1_000,
    taxFloorBps: 6_000,
    taxNodeBps: 2_000,
    taxIssuerBps: 1_000,
    taxPlatformBps: 1_000,
      curveParamsHash
    });

    await stable.mint(issuer.address, usd6("30000"));
    await stable.connect(issuer).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(issuer).subscribeNode(100);
    await project.connect(issuer).subscribeNode(50);
    expect(await stable.decimals()).to.equal(6n);

    await stable.mint(feePayer.address, usd6("10"));
    await stable.connect(feePayer).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(feePayer).buy(usd6("10"), 0);
    await project.connect(issuer).claimFees();
    await project.connect(platform).claimFees();
    await mineAfter(31);
    await project.connect(issuer).triggerGraduation();
    await mineAfter(2);

    const migratedCash = await project.reserveCash();
    await expect(project.connect(caller).executeGraduation())
      .to.emit(project, "GraduationExecuted")
      .and.to.emit(adapter, "UniswapV4Graduated");

    const poolId = await project.graduatedPoolId();
    const position = await adapter.positions(poolId);
    expect(await project.projectState()).to.equal(4n);
    expect(await project.graduationHookOrLock()).to.equal(await adapter.hook());
    // A single raw unit may remain in high-precision node-reward carry after the new 20% node split.
    expect(await stable.balanceOf(await project.getAddress())).to.be.lte(1n);
    expect(await positionManager.ownerOf(position.tokenId)).to.equal(await adapter.getAddress());
    expect(migratedCash - position.stableDust).to.be.gt(0n);
  });

  it("does not block stable0 graduation when amount0 has an equal-cost liquidity plateau", async function () {
    const { project, stable, positionManager, adapter } = await deployAdapter(true, "MockUSDT", 0);
    const stableAmount = 1_414_231_624_255_605_306_763_340n;
    const conservativeLiquidity = 1_418_480_476_781_595_747_093_016n;
    await stable.mint(await project.getAddress(), stableAmount);
    await project.callTarget(
      await stable.getAddress(),
      stable.interface.encodeFunctionData("approve", [await adapter.getAddress(), ethers.MaxUint256])
    );

    const tx = await project.callTarget(
      await adapter.getAddress(),
      adapter.interface.encodeFunctionData("graduate", [
        await project.getAddress(),
        await project.getAddress(),
        await stable.getAddress(),
        stableAmount,
        tokenUnits("1")
      ])
    );
    const receipt = await tx.wait();
    const event = receipt.logs
      .map((log) => {
        try {
          return adapter.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((parsed) => parsed?.name === "UniswapV4Graduated");
    const position = await adapter.positions(event.args.poolId);

    expect(await positionManager.getPositionLiquidity(position.tokenId)).to.equal(conservativeLiquidity);
    expect(event.args.stableUsed).to.equal(stableAmount);
    expect(position.stableDust).to.equal(0n);
  });
});
