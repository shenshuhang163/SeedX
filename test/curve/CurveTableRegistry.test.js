const { expect } = require("chai");
const { ethers } = require("hardhat");

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("CurveTableRegistry", function () {
  it("registers a curve once and resolves it by parameter hash", async function () {
    const Registry = await ethers.getContractFactory("CurveTableRegistry");
    const registry = await Registry.deploy();
    const paramsHash = ethers.id("registry-test");
    const supplies = [units("0"), units("100"), units("200")];
    const prices = [units("1"), units("2"), units("3")];

    const tx = await registry.register(paramsHash, supplies, prices, false);
    const receipt = await tx.wait();
    const event = receipt.logs
      .map((log) => registry.interface.parseLog(log))
      .find((parsed) => parsed.name === "CurveTableRegistered");

    expect(await registry.get(paramsHash)).to.equal(event.args.table);
    const table = await ethers.getContractAt("CurveTable", event.args.table);
    expect(await table.paramsHash()).to.equal(paramsHash);
    expect(await table.pointCount()).to.equal(3n);
    await expect(registry.register(paramsHash, supplies, prices, false))
      .to.be.revertedWithCustomError(registry, "CurveTableAlreadyExists");
  });

  it("rejects lookups for unknown parameter hashes", async function () {
    const Registry = await ethers.getContractFactory("CurveTableRegistry");
    const registry = await Registry.deploy();

    await expect(registry.get(ethers.id("missing")))
      .to.be.revertedWithCustomError(registry, "CurveTableNotFound");
  });

  it("creates and registers only finalized 513-point production curves", async function () {
    const [builder] = await ethers.getSigners();
    const Registry = await ethers.getContractFactory("CurveTableRegistry");
    const registry = await Registry.deploy();
    const paramsHash = ethers.id("registry-production");
    const receipt = await (
      await registry.createProductionCurve(paramsHash, builder.address)
    ).wait();
    const event = receipt.logs
      .map((log) => registry.interface.parseLog(log))
      .find((parsed) => parsed.name === "ProductionCurveCreated");
    const table = await ethers.getContractAt("ChunkedCurveTable", event.args.table);

    await expect(registry.registerProductionCurve(event.args.table))
      .to.be.revertedWithCustomError(registry, "InvalidCurveTable");

    const supplies = Array.from({ length: 513 }, (_, index) => units(String(index)));
    const prices = Array.from({ length: 513 }, (_, index) => units(String(index + 1)));
    for (let start = 0; start < supplies.length; start += 64) {
      await table.appendPoints(supplies.slice(start, start + 64), prices.slice(start, start + 64));
    }
    await table.finalize();
    await registry.registerProductionCurve(event.args.table);

    const pointsHash = await table.pointsHash();
    expect(await registry.factoryCreated(event.args.table)).to.equal(true);
    expect(await registry.isRegistered(event.args.table, paramsHash, pointsHash)).to.equal(true);
    expect(await registry.getByCommitment(paramsHash, pointsHash)).to.equal(event.args.table);
  });

  it("rejects directly deployed and proxy curves", async function () {
    const Registry = await ethers.getContractFactory("CurveTableRegistry");
    const registry = await Registry.deploy();
    const Curve = await ethers.getContractFactory("CurveTable");
    const paramsHash = ethers.id("external-curve");
    const curve = await Curve.deploy(
      paramsHash,
      [units("0"), units("100"), units("200")],
      [units("1"), units("2"), units("3")],
      false
    );
    const Proxy = await ethers.getContractFactory("MockCurveProxy");
    const proxy = await Proxy.deploy(await curve.getAddress());
    const pointsHash = await curve.pointsHash();

    expect(await registry.isRegistered(await curve.getAddress(), paramsHash, pointsHash)).to.equal(false);
    expect(await registry.isRegistered(await proxy.getAddress(), paramsHash, pointsHash)).to.equal(false);
    await expect(registry.registerProductionCurve(await curve.getAddress()))
      .to.be.revertedWithCustomError(registry, "InvalidCurveTable");
    await expect(registry.registerProductionCurve(await proxy.getAddress()))
      .to.be.revertedWithCustomError(registry, "InvalidCurveTable");
  });

  it("keys uniqueness by params and points commitment and detects runtime changes", async function () {
    const Registry = await ethers.getContractFactory("CurveTableRegistry");
    const registry = await Registry.deploy();
    const paramsHash = ethers.id("shared-params");
    const supplies = [units("0"), units("100"), units("200")];
    await registry.register(paramsHash, supplies, [units("1"), units("2"), units("3")], false);
    await registry.register(paramsHash, supplies, [units("1"), units("3"), units("4")], false);

    const first = await registry.tableByParamsHash(paramsHash);
    const firstCurve = await ethers.getContractAt("CurveTable", first);
    const firstPointsHash = await firstCurve.pointsHash();
    expect(await registry.isRegistered(first, paramsHash, firstPointsHash)).to.equal(true);

    await ethers.provider.send("hardhat_setCode", [first, "0x00"]);
    await ethers.provider.send("evm_mine", []);
    expect(await registry.isRegistered(first, paramsHash, firstPointsHash)).to.equal(false);
  });
});
