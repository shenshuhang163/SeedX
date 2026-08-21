const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deploySeedXProject } = require("../helpers/deploySeedXProject");

const DAY = 24 * 60 * 60;

function units(value) {
  return ethers.parseUnits(value, 18);
}

describe("PlatformMultisig platform revenue integration", function () {
  async function deployRevenueProject({
    index,
    issuer,
    multisig,
    stable,
    curve,
    adapter,
    node,
    buyer,
    seller
  }) {
    const { project } = await deploySeedXProject();
    await project.initialize({
      issuer: issuer.address,
      platformPayout: await multisig.getAddress(),
      stableToken: await stable.getAddress(),
      curveTable: await curve.getAddress(),
      graduationAdapter: await adapter.getAddress(),
      altToken: ethers.ZeroAddress,
      tokenName: `SeedX Revenue ${index}`,
      tokenSymbol: `SXR${index}`,
      nodeCount: 150,
      nodePrice: units("200"),
      fOpen: units("0.001"),
      nodeSaleDuration: 7 * DAY,
      maxNodesPerAddress: 150,
      nodeVestingCliffDuration: 30 * DAY,
      nodeVestingTotalDuration: 365 * DAY,
      governanceVotingPeriod: 7 * DAY,
      governanceTimelock: DAY,
      graduationMinTradingDuration: 180 * DAY,
      graduationNotice: 7 * DAY,
      graduationVolumeWindow: 30 * DAY,
      altTokenPerNode: 0,
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000,
      minSingleBuy: units("1"),
      feeFloorBps: 6000,
      feeNodeBps: 2000,
      feeIssuerBps: 1000,
      feePlatformBps: 1000,
      taxFloorBps: 6000,
      taxNodeBps: 2000,
      taxIssuerBps: 1000,
      taxPlatformBps: 1000,
      curveParamsHash: await curve.paramsHash()
    });

    const projectAddress = await project.getAddress();
    await stable.mint(node.address, units("30000"));
    await stable.connect(node).approve(projectAddress, units("30000"));
    await project.connect(node).subscribeNode(100);
    await project.connect(node).subscribeNode(50);

    await stable.mint(buyer.address, units("1000"));
    await stable.connect(buyer).approve(projectAddress, units("1000"));
    await project.connect(buyer).buy(units("1000"), 0);

    const zeroCostTokens = (await project.balanceOf(buyer.address)) / 2n;
    await project.connect(buyer).transfer(seller.address, zeroCostTokens);
    await project.connect(seller).sell(zeroCostTokens, 0);

    return project;
  }

  async function deployFixture() {
    const [alice, bob, carol, issuer, node, buyer, seller] = await ethers.getSigners();

    const Multisig = await ethers.getContractFactory("PlatformMultisig");
    const multisig = await Multisig.deploy([alice.address, bob.address, carol.address], 2);

    const Stable = await ethers.getContractFactory("MockUSDT");
    const stable = await Stable.deploy();

    const curveParamsHash = ethers.keccak256(ethers.toUtf8Bytes("platform-revenue-integration"));
    const Curve = await ethers.getContractFactory("CurveTable");
    const curve = await Curve.deploy(
      curveParamsHash,
      [units("0"), units("30000000"), units("60000000"), units("300000000")],
      [units("0.001"), units("0.001"), units("0.002"), units("0.01")],
      false
    );

    const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
    const adapter = await Adapter.deploy();

    const common = { issuer, multisig, stable, curve, adapter, node, buyer, seller };
    const projectA = await deployRevenueProject({ ...common, index: "A" });
    const projectB = await deployRevenueProject({ ...common, index: "B" });

    return { multisig, stable, projectA, projectB, alice, bob };
  }

  it("collects fees and taxes from real projects and isolates a failed claim", async function () {
    const { multisig, stable, projectA, projectB, alice, bob } = await deployFixture();
    const multisigAddress = await multisig.getAddress();
    const projectAAddress = await projectA.getAddress();
    const projectBAddress = await projectB.getAddress();
    const [aFees, aTaxes, bFees, bTaxes] = await Promise.all([
      projectA.claimableFees(multisigAddress),
      projectA.claimableTaxes(multisigAddress),
      projectB.claimableFees(multisigAddress),
      projectB.claimableTaxes(multisigAddress)
    ]);

    for (const amount of [aFees, aTaxes, bFees, bTaxes]) {
      expect(amount).to.be.gt(0n);
    }

    // The duplicate Project A fee claim intentionally fails after its first entry
    // succeeds. Project B must still be processed by the same approved transaction.
    const claims = [
      { project: projectAAddress, claimFees: true, claimTaxes: true },
      { project: projectAAddress, claimFees: true, claimTaxes: false },
      { project: projectBAddress, claimFees: true, claimTaxes: true }
    ];
    const data = multisig.interface.encodeFunctionData("batchClaimPlatformRevenue", [claims]);
    const nothingToClaim = projectA.interface.encodeErrorResult("NothingToClaim");
    const balanceBefore = await stable.balanceOf(multisigAddress);

    await multisig.connect(alice).submit(multisigAddress, 0, data);
    await expect(multisig.connect(bob).approve(0))
      .to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(0, projectAAddress, 0, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(0, projectAAddress, 1, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(1, projectAAddress, 0, false, nothingToClaim)
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(2, projectBAddress, 0, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueClaimProcessed")
      .withArgs(2, projectBAddress, 1, true, "0x")
      .and.to.emit(multisig, "PlatformRevenueBatchCompleted")
      .withArgs(5, 4, 1)
      .and.to.emit(multisig, "TransactionExecuted");

    expect(await stable.balanceOf(multisigAddress)).to.equal(
      balanceBefore + aFees + aTaxes + bFees + bTaxes
    );
    expect(await projectA.claimableFees(multisigAddress)).to.equal(0n);
    expect(await projectA.claimableTaxes(multisigAddress)).to.equal(0n);
    expect(await projectB.claimableFees(multisigAddress)).to.equal(0n);
    expect(await projectB.claimableTaxes(multisigAddress)).to.equal(0n);
    expect((await multisig.transactions(0)).executed).to.equal(true);
  });
});
