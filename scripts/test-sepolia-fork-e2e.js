const { main: deploy } = require("./deploy-sepolia");
const { main: graduate } = require("./test-sepolia-graduation");

async function main() {
  await deploy();
  await graduate();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
