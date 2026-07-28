const { ethers } = require("hardhat");

async function deploySeedXProject(signer) {
  const Rules = await ethers.getContractFactory("SeedXProjectRules", signer);
  const rules = await Rules.deploy();
  await rules.waitForDeployment();

  const Project = await ethers.getContractFactory("SeedXProject", {
    libraries: { SeedXProjectRules: await rules.getAddress() },
    signer
  });
  const project = await Project.deploy();
  await project.waitForDeployment();
  return { project, rules };
}

module.exports = { deploySeedXProject };
