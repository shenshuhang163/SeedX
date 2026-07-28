const { expect } = require("chai");
const { ethers } = require("hardhat");

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("PancakeInfinityCLGraduationAdapter boundaries", function () {
  async function deployInfrastructure() {
    const [outsider] = await ethers.getSigners();
    const Permit2 = await ethers.getContractFactory("MockPermit2");
    const permit2 = await Permit2.deploy();
    const PoolManager = await ethers.getContractFactory("MockInfinityCLPoolManager");
    const poolManager = await PoolManager.deploy();
    const PositionManager = await ethers.getContractFactory("MockInfinityCLPositionManager");
    const positionManager = await PositionManager.deploy(
      await poolManager.getAddress(),
      await permit2.getAddress()
    );
    return { outsider, permit2, poolManager, positionManager };
  }

  async function deployFixture(options = {}) {
    const infrastructure = await deployInfrastructure();
    const { permit2, poolManager, positionManager } = infrastructure;
    const Project = await ethers.getContractFactory("MockGraduationProject");
    const project = await Project.deploy();
    const Stable = await ethers.getContractFactory(options.taxedStable ? "MockTaxToken" : "MockUSDT");
    const stable = options.taxedStable
      ? await Stable.deploy(1_000, options.senderPaysExtra ?? false)
      : await Stable.deploy();
    const Adapter = await ethers.getContractFactory("PancakeInfinityCLGraduationAdapter");
    const adapter = await Adapter.deploy(
      await positionManager.getAddress(),
      await poolManager.getAddress(),
      await permit2.getAddress(),
      2_500,
      50
    );
    await stable.mint(await project.getAddress(), units("10000"));
    await project.callTarget(
      await stable.getAddress(),
      stable.interface.encodeFunctionData("approve", [await adapter.getAddress(), ethers.MaxUint256])
    );
    return { ...infrastructure, project, token: project, stable, adapter };
  }

  function graduateData(adapter, project, stable, overrides = {}) {
    const projectAddress = overrides.project ?? project.target;
    return adapter.interface.encodeFunctionData("graduate", [
      projectAddress,
      overrides.token ?? projectAddress,
      overrides.stableToken ?? stable.target,
      overrides.stableAmount ?? units("1000"),
      overrides.graduationPrice ?? units("0.001")
    ]);
  }

  it("rejects every invalid constructor boundary", async function () {
    const [eoa] = await ethers.getSigners();
    const { permit2, poolManager, positionManager } = await deployInfrastructure();
    const Adapter = await ethers.getContractFactory("PancakeInfinityCLGraduationAdapter");
    const valid = [
      await positionManager.getAddress(),
      await poolManager.getAddress(),
      await permit2.getAddress(),
      2_500,
      50
    ];
    const invalid = [
      [ethers.ZeroAddress, valid[1], valid[2], valid[3], valid[4]],
      [valid[0], ethers.ZeroAddress, valid[2], valid[3], valid[4]],
      [valid[0], valid[1], ethers.ZeroAddress, valid[3], valid[4]],
      [eoa.address, valid[1], valid[2], valid[3], valid[4]],
      [valid[0], eoa.address, valid[2], valid[3], valid[4]],
      [valid[0], valid[1], eoa.address, valid[3], valid[4]],
      [valid[0], valid[1], valid[2], 1_000_001, valid[4]],
      [valid[0], valid[1], valid[2], valid[3], 0],
      [valid[0], valid[1], valid[2], valid[3], -1],
      [valid[0], valid[1], valid[2], valid[3], 32_768]
    ];
    for (const args of invalid) {
      await expect(Adapter.deploy(...args)).to.be.revertedWithCustomError(Adapter, "InvalidConfig");
    }

    const OtherPool = await ethers.getContractFactory("MockInfinityCLPoolManager");
    const otherPool = await OtherPool.deploy();
    await expect(Adapter.deploy(valid[0], await otherPool.getAddress(), valid[2], valid[3], valid[4]))
      .to.be.revertedWithCustomError(Adapter, "InvalidConfig");
  });

  it("rejects invalid callers and graduation arguments before moving funds", async function () {
    const { outsider, project, stable, adapter } = await deployFixture();
    const projectAddress = await project.getAddress();
    const stableAddress = await stable.getAddress();
    const adapterBalance = await stable.balanceOf(await adapter.getAddress());

    await expect(adapter.connect(outsider).graduate(
      projectAddress,
      projectAddress,
      stableAddress,
      units("1"),
      units("0.001")
    )).to.be.revertedWithCustomError(adapter, "InvalidCaller");

    const invalidArgs = [
      { token: outsider.address },
      { stableToken: ethers.ZeroAddress },
      { stableToken: projectAddress },
      { stableAmount: 0 },
      { stableAmount: 1n << 128n },
      { graduationPrice: 0 }
    ];
    for (const overrides of invalidArgs) {
      await expect(project.callTarget(
        await adapter.getAddress(),
        graduateData(adapter, project, stable, overrides)
      )).to.be.revertedWithCustomError(adapter, "InvalidConfig");
    }
    expect(await stable.balanceOf(await adapter.getAddress())).to.equal(adapterBalance);
  });

  for (const senderPaysExtra of [false, true]) {
    it(`rejects taxed stable transfers (${senderPaysExtra ? "sender-extra" : "recipient-short"})`, async function () {
      const { project, stable, adapter } = await deployFixture({ taxedStable: true, senderPaysExtra });
      await expect(project.callTarget(
        await adapter.getAddress(),
        graduateData(adapter, project, stable)
      )).to.be.revertedWithCustomError(adapter, "StableAmountMismatch");
      expect(await stable.balanceOf(await adapter.getAddress())).to.equal(0n);
    });
  }

  it("prevents PositionManager from pulling one wei above the exact temporary allowance", async function () {
    const { project, stable, adapter, permit2, positionManager } = await deployFixture();
    const projectBalance = await stable.balanceOf(await project.getAddress());
    await positionManager.setPullExtraWei(true);

    await expect(project.callTarget(
      await adapter.getAddress(),
      graduateData(adapter, project, stable)
    )).to.be.revertedWith("permit2 allowance");

    expect(await stable.balanceOf(await project.getAddress())).to.equal(projectBalance);
    expect(await stable.balanceOf(await adapter.getAddress())).to.equal(0n);
    expect(await stable.allowance(await adapter.getAddress(), await permit2.getAddress())).to.equal(0n);
    expect(await permit2.allowance(
      await adapter.getAddress(),
      await stable.getAddress(),
      await positionManager.getAddress()
    )).to.equal(0n);
  });

  it("rejects changed Pancake dependency runtimes before moving graduation assets", async function () {
    for (const dependency of ["positionManager", "poolManager", "permit2"]) {
      const fixture = await deployFixture();
      const dependencyAddress = await fixture[dependency].getAddress();
      const projectBalance = await fixture.stable.balanceOf(await fixture.project.getAddress());
      await ethers.provider.send("hardhat_setCode", [dependencyAddress, "0x00"]);
      await ethers.provider.send("evm_mine", []);

      await expect(fixture.project.callTarget(
        await fixture.adapter.getAddress(),
        graduateData(fixture.adapter, fixture.project, fixture.stable)
      ), dependency).to.be.revertedWithCustomError(fixture.adapter, "InvalidConfig");
      expect(await fixture.stable.balanceOf(await fixture.project.getAddress())).to.equal(projectBalance);
      expect(await fixture.stable.balanceOf(await fixture.adapter.getAddress())).to.equal(0n);
    }
  });

  it("rejects a changed Pancake dependency runtime before fee collection", async function () {
    const { project, stable, adapter, positionManager } = await deployFixture();
    const receipt = await (
      await project.callTarget(await adapter.getAddress(), graduateData(adapter, project, stable))
    ).wait();
    const event = receipt.logs.map((log) => {
      try {
        return adapter.interface.parseLog(log);
      } catch {
        return null;
      }
    }).find((parsed) => parsed?.name === "InfinityGraduated");

    await ethers.provider.send("hardhat_setCode", [await positionManager.getAddress(), "0x00"]);
    await ethers.provider.send("evm_mine", []);
    await expect(project.callTarget(
      await adapter.getAddress(),
      adapter.interface.encodeFunctionData("collectFees", [event.args.poolId])
    )).to.be.revertedWithCustomError(adapter, "InvalidConfig");
  });

  it("rejects duplicate pools, invalid minted positions, and amount-consumption mismatches atomically", async function () {
    const { project, stable, adapter, positionManager } = await deployFixture();
    const target = await adapter.getAddress();
    const data = graduateData(adapter, project, stable);
    await project.callTarget(target, data);
    await expect(project.callTarget(target, data)).to.be.revertedWithCustomError(adapter, "InvalidPosition");

    for (const faults of [
      [true, false, 0],
      [false, true, 0],
      [false, false, 1]
    ]) {
      const fixture = await deployFixture();
      await fixture.positionManager.configureFaults(...faults);
      const call = fixture.project.callTarget(
        await fixture.adapter.getAddress(),
        graduateData(fixture.adapter, fixture.project, fixture.stable)
      );
      if (faults[2] === 1) {
        await expect(call).to.be.revertedWithCustomError(fixture.adapter, "StableAmountMismatch");
      } else {
        await expect(call).to.be.revertedWithCustomError(fixture.adapter, "InvalidPosition");
      }
      expect(await fixture.stable.balanceOf(await fixture.adapter.getAddress())).to.equal(0n);
      expect(await fixture.positionManager.nextTokenId()).to.equal(1n);
      expect(await fixture.stable.allowance(
        await fixture.adapter.getAddress(),
        await fixture.permit2.getAddress()
      )).to.equal(0n);
      expect(await fixture.permit2.allowance(
        await fixture.adapter.getAddress(),
        await fixture.stable.getAddress(),
        await fixture.positionManager.getAddress()
      )).to.equal(0n);
    }
  });

  it("rejects unusable edge ticks without retaining funds", async function () {
    for (const [stableIsCurrency0, tick] of [[true, 887_250], [false, -887_250]]) {
      let fixture;
      for (let i = 0; i < 64; i++) {
        const candidate = await deployFixture();
        const ordering = BigInt(await candidate.stable.getAddress()) < BigInt(await candidate.project.getAddress());
        if (ordering === stableIsCurrency0) {
          fixture = candidate;
          break;
        }
      }
      if (!fixture) throw new Error("Could not deploy requested ordering");
      await fixture.poolManager.setNextInitializeTick(tick);
      await expect(fixture.project.callTarget(
        await fixture.adapter.getAddress(),
        graduateData(fixture.adapter, fixture.project, fixture.stable)
      )).to.be.revertedWithCustomError(fixture.adapter, "InvalidPosition");
      expect(await fixture.stable.balanceOf(await fixture.adapter.getAddress())).to.equal(0n);
    }
  });

  it("enforces Hook caller, key, add, and remove authorization", async function () {
    const { outsider, project, stable, adapter, poolManager, positionManager } = await deployFixture();
    const Hook = await ethers.getContractFactory("SeedXInfinityHook");
    await expect(Hook.deploy(ethers.ZeroAddress, await positionManager.getAddress(), await adapter.getAddress()))
      .to.be.revertedWithCustomError(Hook, "InvalidPoolKey");

    const hook = await ethers.getContractAt("SeedXInfinityHook", await adapter.hook());
    expect(await hook.getHooksRegistrationBitmap()).to.equal(21);
    const [currency0, currency1] = BigInt(await project.getAddress()) < BigInt(await stable.getAddress())
      ? [await project.getAddress(), await stable.getAddress()]
      : [await stable.getAddress(), await project.getAddress()];
    const key = {
      currency0,
      currency1,
      hooks: await hook.getAddress(),
      poolManager: await poolManager.getAddress(),
      fee: 2_500,
      parameters: ethers.toBeHex(21n | (50n << 16n), 32)
    };
    const params = { tickLower: -100, tickUpper: 100, liquidityDelta: 1, salt: ethers.ZeroHash };

    await expect(hook.connect(outsider).beforeInitialize(await adapter.getAddress(), key, 1n << 96n))
      .to.be.revertedWithCustomError(hook, "NotPoolManager");
    await expect(poolManager.connect(outsider).initialize({ ...key, hooks: outsider.address }, 1n << 96n)).to.be.reverted;
    await expect(poolManager.connect(outsider).initialize({ ...key, poolManager: outsider.address }, 1n << 96n))
      .to.be.revertedWithCustomError(hook, "InvalidPoolKey");
    await expect(poolManager.connect(outsider).initialize({ ...key, currency0: currency1, currency1: currency0 }, 1n << 96n))
      .to.be.revertedWithCustomError(hook, "InvalidPoolKey");
    await expect(poolManager.connect(outsider).initialize(key, 1n << 96n))
      .to.be.revertedWithCustomError(hook, "UnauthorizedInitialization");

    await expect(poolManager.callBeforeAdd(await positionManager.getAddress(), key, params))
      .to.be.revertedWithCustomError(hook, "UnauthorizedLiquidityAddition");
    await expect(poolManager.callBeforeAdd(outsider.address, key, params))
      .to.be.revertedWithCustomError(hook, "UnauthorizedLiquidityAddition");
    await expect(poolManager.callBeforeAdd(
      await positionManager.getAddress(),
      key,
      { ...params, liquidityDelta: 0 }
    )).to.be.revertedWithCustomError(hook, "UnauthorizedLiquidityAddition");

    await expect(poolManager.callBeforeRemove(
      await positionManager.getAddress(),
      key,
      { ...params, liquidityDelta: -1 }
    )).to.be.revertedWithCustomError(hook, "LiquidityRemovalLocked");
    await expect(poolManager.callBeforeRemove(
      await positionManager.getAddress(),
      key,
      { ...params, liquidityDelta: 1 }
    )).to.be.revertedWithCustomError(hook, "LiquidityRemovalLocked");
    await expect(poolManager.callBeforeRemove(outsider.address, key, { ...params, liquidityDelta: 0 }))
      .to.be.revertedWithCustomError(hook, "LiquidityRemovalLocked");
    await expect(poolManager.callBeforeRemove(
      await positionManager.getAddress(),
      key,
      { ...params, liquidityDelta: 0 }
    )).to.not.be.reverted;
  });

  it("allows only the recorded Project to collect a known pool", async function () {
    const { outsider, project, stable, adapter } = await deployFixture();
    await expect(adapter.connect(outsider).collectFees(ethers.ZeroHash))
      .to.be.revertedWithCustomError(adapter, "InvalidCaller");

    const receipt = await (await project.callTarget(
      await adapter.getAddress(),
      graduateData(adapter, project, stable)
    )).wait();
    const event = receipt.logs.map((log) => {
      try {
        return adapter.interface.parseLog(log);
      } catch {
        return null;
      }
    }).find((parsed) => parsed?.name === "InfinityGraduated");

    await expect(adapter.connect(outsider).collectFees(event.args.poolId))
      .to.be.revertedWithCustomError(adapter, "InvalidCaller");
    await expect(project.callTarget(
      await adapter.getAddress(),
      adapter.interface.encodeFunctionData("collectFees", [event.args.poolId])
    )).to.not.be.reverted;
  });
});
