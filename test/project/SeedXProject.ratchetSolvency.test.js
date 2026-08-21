const { expect } = require("chai");
const { ethers } = require("hardhat");

function units(v) { return ethers.parseUnits(v, 18); }

// 曲线: 0→3000万 平段 0.001, 3000万→6000万 升至 0.002, 6000万→3亿 升至 0.01
const SUPPLIES = [units("0"), units("30000000"), units("60000000"), units("300000000")];
const PRICES = [units("0.001"), units("0.001"), units("0.002"), units("0.01")];

async function deployHarness() {
  const [owner] = await ethers.getSigners();

  const Rules = await ethers.getContractFactory("SeedXProjectRules");
  const rules = await Rules.deploy();
  await rules.waitForDeployment();

  const Curve = await ethers.getContractFactory("CurveTable");
  const curve = await Curve.deploy(
    ethers.keccak256(ethers.toUtf8Bytes("ratchet-solvency")),
    SUPPLIES, PRICES, false
  );
  await curve.waitForDeployment();

  const Harness = await ethers.getContractFactory("SeedXProjectRatchetHarness", {
    libraries: { SeedXProjectRules: await rules.getAddress() }
  });
  const h = await Harness.deploy();
  await h.waitForDeployment();

  // 初始化 ERC20 并绑定曲线表
  await h.harnessInit("Ratchet Harness", "RH", await curve.getAddress());
  return { h, curve, owner };
}

describe("SeedXProject 棘轮偿付能力保护 (R9)", function () {
  it("I2不足时拒绝reconcile且不修改floorPool", async function () {
    const { h } = await deployHarness();
    const supply = units("60000000");
    const floor = units("0.001");
    const commitment = floor * supply / units("1");
    await h.harnessMint(await h.getAddress(), supply);
    await h.harnessSetState(
      floor,
      units("0.002"),
      commitment + units("1"),
      commitment - 1n,
      0,
      200,
      0
    );

    await expect(h.harnessReconcileFloorPool(floor))
      .to.be.revertedWithCustomError(h, "InvariantViolation")
      .withArgs(2);
    expect(await h.floorPool()).to.equal(commitment + units("1"));
    expect(await h.reserveCash()).to.equal(commitment - 1n);
  });

  it("I2充足但I3不足时拒绝reconcile且不修改floorPool", async function () {
    const { h, curve } = await deployHarness();
    const supply = units("60000000");
    const floor = units("0.001");
    const commitment = floor * supply / units("1");
    const liability = await curve.effectiveAreaBetween(0, supply, floor);
    expect(liability).to.be.gt(commitment);
    await h.harnessMint(await h.getAddress(), supply);
    await h.harnessSetState(
      floor,
      units("0.002"),
      commitment + units("1"),
      commitment,
      0,
      200,
      0
    );

    await expect(h.harnessReconcileFloorPool(floor))
      .to.be.revertedWithCustomError(h, "InvariantViolation")
      .withArgs(3);
    expect(await h.floorPool()).to.equal(commitment + units("1"));
    expect(await h.reserveCash()).to.equal(commitment);
  });

  it("I2/I3均充足时按单笔excess重分类并恢复严格I4", async function () {
    const { h, curve } = await deployHarness();
    const supply = units("60000000");
    const floor = units("0.001");
    const liability = await curve.effectiveAreaBetween(0, supply, floor);
    const excess = 777n;
    await h.harnessMint(await h.getAddress(), supply);
    await h.harnessSetState(
      floor,
      units("0.002"),
      liability + excess,
      liability,
      0,
      200,
      0
    );

    await expect(h.harnessReconcileFloorPool(floor))
      .to.emit(h, "FloorPoolReconciled")
      .withArgs(excess);
    expect(await h.floorPool()).to.equal(liability);
    expect(await h.floorPool()).to.equal(await h.reserveCash());
  });

  it("候选地板可负担时正常抬升并发出 FloorRatchet", async function () {
    const { h, curve } = await deployHarness();
    const supply = units("60000000");
    await h.harnessMint(await h.getAddress(), supply);

    const F = units("0.001");
    const candidate = units("0.0012");
    // 地板池 = candidate × supply → 触发阈值 (1.2×F)
    const floorPool = candidate * supply / units("1");
    // 储备给足:覆盖以 candidate 计的曲线负债
    const liability = await curve.effectiveAreaBetween(0, supply, candidate);
    await h.harnessSetState(F, units("0.002"), floorPool, liability, 0, 200, 0);

    expect(await h.harnessIsFloorAffordable(supply, candidate)).to.equal(true);
    await expect(h.harnessRatchet()).to.emit(h, "FloorRatchet");
    expect(await h.floorPrice()).to.equal(candidate);
  });

  it("候选地板会使负债超储备时跳过抬升，交易不 revert", async function () {
    const { h, curve } = await deployHarness();
    const supply = units("60000000");
    await h.harnessMint(await h.getAddress(), supply);

    const F = units("0.001");
    const candidate = units("0.0012");
    const floorPool = candidate * supply / units("1");
    const liability = await curve.effectiveAreaBetween(0, supply, candidate);
    // 储备比负债少 1 wei —— 恰好不可负担
    await h.harnessSetState(F, units("0.002"), floorPool, liability - 1n, 0, 200, 0);

    expect(await h.harnessIsFloorAffordable(supply, candidate)).to.equal(false);

    // 关键断言:不 revert，且发出 Skipped 事件
    await expect(h.harnessRatchet())
      .to.emit(h, "FloorRatchetSkipped")
      .and.not.to.emit(h, "FloorRatchet");

    // 地板保持原值
    expect(await h.floorPrice()).to.equal(F);
  });

  it("跳过后储备补足即可在后续调用中成功抬升（地板池继续累积、可重试）", async function () {
    const { h, curve } = await deployHarness();
    const supply = units("60000000");
    await h.harnessMint(await h.getAddress(), supply);

    const F = units("0.001");
    const candidate = units("0.0012");
    const floorPool = candidate * supply / units("1");
    const liability = await curve.effectiveAreaBetween(0, supply, candidate);

    await h.harnessSetState(F, units("0.002"), floorPool, liability - 1n, 0, 200, 0);
    await h.harnessRatchet();
    expect(await h.floorPrice()).to.equal(F); // 第一次被跳过

    // 储备补足 1 wei 后重试
    await h.harnessSetState(F, units("0.002"), floorPool, liability, 0, 200, 0);
    await expect(h.harnessRatchet()).to.emit(h, "FloorRatchet");
    expect(await h.floorPrice()).to.equal(candidate);
  });

  it("未达阈值时既不抬升也不发出跳过事件", async function () {
    const { h } = await deployHarness();
    const supply = units("60000000");
    await h.harnessMint(await h.getAddress(), supply);

    const F = units("0.001");
    // 地板池仅为 1.01×F×supply，低于默认 2% 阈值
    const floorPool = units("0.00101") * supply / units("1");
    await h.harnessSetState(F, units("0.002"), floorPool, floorPool * 10n, 0, 200, 0);

    await expect(h.harnessRatchet())
      .to.not.emit(h, "FloorRatchet")
      .and.not.to.emit(h, "FloorRatchetSkipped");
    expect(await h.floorPrice()).to.equal(F);
  });

  it("质押债务计入偿付资产：还款与抵免释放相互抵消", async function () {
    const { h, curve } = await deployHarness();
    const supply = units("60000000");
    await h.harnessMint(await h.getAddress(), supply);

    const F = units("0.001");
    const candidate = units("0.0012");
    const pledged = units("10000000");
    const debt = F * pledged / units("1");            // 质押时按当时地板释放、记为应收
    // 棘轮分母是全部已铸币（质押与否不影响地板），故地板池按 supply 计价；
    // 其中 debt 部分是应收，现金部分为余下
    const accounted = candidate * supply / units("1");
    const floorPool = accounted - debt;

    const liability = await curve.effectiveAreaBetween(0, supply, candidate);
    // 偿付资产 = 现金 + 应收，恰好等于负债时应当可负担
    await h.harnessSetState(F, units("0.002"), floorPool, liability - debt, pledged, 200, debt);
    expect(await h.harnessIsFloorAffordable(supply, candidate)).to.equal(true);
    await expect(h.harnessRatchet()).to.emit(h, "FloorRatchet");

    // 少 1 wei 即不可负担
    const g = await deployHarness();
    await g.h.harnessMint(await g.h.getAddress(), supply);
    await g.h.harnessSetState(F, units("0.002"), floorPool, liability - debt - 1n, pledged, 200, debt);
    expect(await g.h.harnessIsFloorAffordable(supply, candidate)).to.equal(false);
  });
});
