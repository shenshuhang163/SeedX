const { expect } = require("chai");
const { ethers } = require("hardhat");

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("PancakeInfinityCLGraduationAdapter", function () {
  async function deployFixture(stableIsCurrency0, initializeTick = 0, tickSpacing = 50) {
    const [feePayer, outsider] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("MockUSDT");
    const Project = await ethers.getContractFactory("MockGraduationProject");
    let project;
    let stable;
    for (let i = 0; i < 32; i++) {
      const candidateProject = await Project.deploy();
      const candidateStable = await Token.deploy();
      const candidateIsCurrency0 =
        BigInt(await candidateStable.getAddress()) < BigInt(await candidateProject.getAddress());
      if (stableIsCurrency0 === undefined || candidateIsCurrency0 === stableIsCurrency0) {
        project = candidateProject;
        stable = candidateStable;
        break;
      }
    }
    if (!stable) throw new Error("Could not create requested token ordering");
    const token = project;
    const Permit2 = await ethers.getContractFactory("MockPermit2");
    const permit2 = await Permit2.deploy();
    const PoolManager = await ethers.getContractFactory("MockInfinityCLPoolManager");
    const poolManager = await PoolManager.deploy();
    await poolManager.setNextInitializeTick(initializeTick);
    const PositionManager = await ethers.getContractFactory("MockInfinityCLPositionManager");
    const positionManager = await PositionManager.deploy(await poolManager.getAddress(), await permit2.getAddress());
    const Adapter = await ethers.getContractFactory("PancakeInfinityCLGraduationAdapter");
    const adapter = await Adapter.deploy(
      await positionManager.getAddress(),
      await poolManager.getAddress(),
      await permit2.getAddress(),
      2500,
      tickSpacing
    );
    await stable.mint(await project.getAddress(), units("1000"));
    await project.callTarget(
      await stable.getAddress(),
      stable.interface.encodeFunctionData("approve", [await adapter.getAddress(), ethers.MaxUint256])
    );
    return { feePayer, outsider, stable, token, project, permit2, poolManager, positionManager, adapter };
  }

  it("creates a single-sided locked Infinity position and collects fees", async function () {
    const { feePayer, stable, token, project, permit2, positionManager, adapter } = await deployFixture(false);
    const graduationTx = await project.callTarget(
      await adapter.getAddress(),
      adapter.interface.encodeFunctionData("graduate", [
        await project.getAddress(),
        await token.getAddress(),
        await stable.getAddress(),
        units("1000"),
        units("0.001")
      ])
    );
    await expect(graduationTx).to.emit(adapter, "InfinityGraduated");

    const tokenId = 1n;
    expect(await positionManager.ownerOf(tokenId)).to.equal(await adapter.getAddress());
    expect(await positionManager.getPositionLiquidity(tokenId)).to.be.greaterThan(0n);
    expect(await stable.balanceOf(await adapter.getAddress())).to.be.at.most(1n);

    const eventFilter = adapter.filters.InfinityGraduated();
    const [event] = await adapter.queryFilter(eventFilter);
    const poolId = event.args.poolId;
    expect(await positionManager.observedPermit2Allowance()).to.equal(event.args.stableUsed);
    expect(await positionManager.observedTokenAllowance()).to.equal(event.args.stableUsed);
    expect(await stable.allowance(await adapter.getAddress(), await permit2.getAddress())).to.equal(0n);
    expect(await permit2.allowance(
      await adapter.getAddress(),
      await stable.getAddress(),
      await positionManager.getAddress()
    )).to.equal(0n);
    const position = await adapter.positions(poolId);
    await stable.mint(feePayer.address, units("10"));
    await stable.connect(feePayer).approve(await positionManager.getAddress(), units("10"));
    if (position.stableIsCurrency0) {
      await positionManager.connect(feePayer).setFees(tokenId, units("10"), 0);
    } else {
      await positionManager.connect(feePayer).setFees(tokenId, 0, units("10"));
    }
    await project.callTarget(
      await adapter.getAddress(),
      adapter.interface.encodeFunctionData("collectFees", [poolId])
    );
    expect(await stable.balanceOf(await project.getAddress())).to.equal(units("10"));
  });

  it("rejects third-party initialization and every negative liquidity change", async function () {
    const { outsider, stable, token, poolManager, positionManager, adapter } = await deployFixture();
    await expect(adapter.connect(outsider).graduate(
      outsider.address,
      await token.getAddress(),
      await stable.getAddress(),
      units("1"),
      units("0.001")
    )).to.be.revertedWithCustomError(adapter, "InvalidConfig");
    const hookAddress = await adapter.hook();
    const [currency0, currency1] = BigInt(await token.getAddress()) < BigInt(await stable.getAddress())
      ? [await token.getAddress(), await stable.getAddress()]
      : [await stable.getAddress(), await token.getAddress()];
    const key = {
      currency0,
      currency1,
      hooks: hookAddress,
      poolManager: await poolManager.getAddress(),
      fee: 2500,
      parameters: ethers.toBeHex(21n | (50n << 16n), 32)
    };
    const hook = await ethers.getContractAt("SeedXInfinityHook", hookAddress);
    await expect(poolManager.connect(outsider).initialize(key, 1n << 96n))
      .to.be.revertedWithCustomError(hook, "UnauthorizedInitialization");
    await expect(poolManager.callBeforeRemove(
      await positionManager.getAddress(),
      key,
      { tickLower: -887250, tickUpper: 0, liquidityDelta: -1, salt: ethers.ZeroHash }
    )).to.be.revertedWithCustomError(hook, "LiquidityRemovalLocked");
  });

  it("supports the opposite token ordering with stable-only liquidity", async function () {
    const { stable, token, project, permit2, positionManager, adapter } = await deployFixture(true);
    await project.callTarget(
      await adapter.getAddress(),
      adapter.interface.encodeFunctionData("graduate", [
        await project.getAddress(),
        await token.getAddress(),
        await stable.getAddress(),
        units("1000"),
        units("0.001")
      ])
    );
    expect(await positionManager.ownerOf(1)).to.equal(await adapter.getAddress());
    expect(await stable.balanceOf(await adapter.getAddress())).to.be.at.most(1n);
    expect(await stable.allowance(await adapter.getAddress(), await permit2.getAddress())).to.equal(0n);
    expect(await permit2.allowance(
      await adapter.getAddress(),
      await stable.getAddress(),
      await positionManager.getAddress()
    )).to.equal(0n);
  });

  it("matches the official Pancake Infinity TickMath reference values", async function () {
    const Harness = await ethers.getContractFactory("InfinityCLMathHarness");
    const harness = await Harness.deploy();

    expect(await harness.sqrtRatioAtTick(-887272)).to.equal(4295128739n);
    expect(await harness.sqrtRatioAtTick(-1)).to.equal(79224201403219477170569942574n);
    expect(await harness.sqrtRatioAtTick(0)).to.equal(79228162514264337593543950336n);
    expect(await harness.sqrtRatioAtTick(1)).to.equal(79232123823359799118286999568n);
    expect(await harness.sqrtRatioAtTick(887272)).to.equal(
      1461446703485210103287273052203988822378723970342n
    );
  });

  for (const stableIsCurrency0 of [false, true]) {
    it(`accounts standard-formula liquidity for the audit rounding input (${stableIsCurrency0 ? "stable0" : "stable1"})`, async function () {
      const initializeTick = stableIsCurrency0 ? -14801 : 14800;
      const { stable, token, project, adapter } = await deployFixture(stableIsCurrency0, initializeTick);
      const stableAmount = units("1");
      const graduationPrice = 4_392_620_636_651_151_340n;

      const tx = await project.callTarget(
        await adapter.getAddress(),
        adapter.interface.encodeFunctionData("graduate", [
          await project.getAddress(),
          await token.getAddress(),
          await stable.getAddress(),
          stableAmount,
          graduationPrice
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
        .find((parsed) => parsed?.name === "InfinityGraduated");
      const position = await adapter.positions(event.args.poolId);

      expect(event.args.stableUsed + position.stableDust).to.equal(stableAmount);
      expect(await stable.balanceOf(await adapter.getAddress())).to.equal(position.stableDust);

      await project.callTarget(
        await adapter.getAddress(),
        adapter.interface.encodeFunctionData("collectFees", [event.args.poolId])
      );
      expect((await adapter.positions(event.args.poolId)).stableDust).to.equal(0n);
      expect(await stable.balanceOf(await adapter.getAddress())).to.equal(0n);
    });
  }

  it("does not block stable0 graduation when amount0 has an equal-cost liquidity plateau", async function () {
    const { stable, token, project, positionManager, adapter } = await deployFixture(true, 0, 60);
    const stableAmount = 1_414_231_624_255_605_306_763_340n;
    const conservativeLiquidity = 1_418_480_476_781_595_747_093_016n;
    await stable.mint(await project.getAddress(), stableAmount);

    const tx = await project.callTarget(
      await adapter.getAddress(),
      adapter.interface.encodeFunctionData("graduate", [
        await project.getAddress(),
        await token.getAddress(),
        await stable.getAddress(),
        stableAmount,
        units("1")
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
      .find((parsed) => parsed?.name === "InfinityGraduated");
    const position = await adapter.positions(event.args.poolId);

    expect(await positionManager.getPositionLiquidity(position.tokenId)).to.equal(conservativeLiquidity);
    expect(event.args.stableUsed).to.equal(stableAmount);
    expect(position.stableDust).to.equal(0n);
  });
});
