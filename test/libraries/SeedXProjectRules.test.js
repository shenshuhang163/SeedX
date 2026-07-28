const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeedXProjectRules", function () {
  async function deployRules() {
    const Rules = await ethers.getContractFactory("SeedXProjectRules");
    return Rules.deploy();
  }

  it("derives the minimum valid creator and platform LP share", async function () {
    const rules = await deployRules();

    expect(await rules.deriveLpFeeSplit(4_500, 250, 250)).to.deep.equal([
      9_000n,
      500n,
      500n
    ]);
    await expect(rules.deriveLpFeeSplit(4_550, 200, 250))
      .to.be.revertedWithCustomError(rules, "InvalidProposal");
  });

  it("returns the violated core invariant id", async function () {
    const rules = await deployRules();

    await expect(rules.checkCoreInvariant(
      true,
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      ethers.ZeroAddress
    )).to.be.revertedWithCustomError(rules, "InvariantViolation").withArgs(5);
  });
});
