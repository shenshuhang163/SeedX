const hre = require("hardhat");

const { ethers } = hre;

const EXPECTED_CHAIN_ID = 4663n;
const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const POOL_MANAGER = "0x8366a39CC670B4001A1121B8F6A443A643e40951";
const POSITION_MANAGER = "0x58daec3116aae6D93017bAAea7749052E8a04fA7";
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";

async function requireCode(label, address) {
  const code = await ethers.provider.getCode(address);
  if (code === "0x") throw new Error(`${label} has no runtime code at ${address}`);
  console.log(`${label}: ${address} (${(code.length - 2) / 2} runtime bytes)`);
}

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== EXPECTED_CHAIN_ID) {
    throw new Error(`Unexpected chain id ${network.chainId}; expected ${EXPECTED_CHAIN_ID}`);
  }

  await requireCode("USDG", USDG);
  await requireCode("Uniswap v4 PoolManager", POOL_MANAGER);
  await requireCode("Uniswap v4 PositionManager", POSITION_MANAGER);
  await requireCode("Permit2", PERMIT2);

  const usdG = new ethers.Contract(
    USDG,
    ["function decimals() view returns (uint8)", "function symbol() view returns (string)"],
    ethers.provider
  );
  if (await usdG.decimals() !== 6n) throw new Error("USDG decimals mismatch");

  const positionManager = new ethers.Contract(
    POSITION_MANAGER,
    ["function poolManager() view returns (address)"],
    ethers.provider
  );
  if (ethers.getAddress(await positionManager.poolManager()) !== ethers.getAddress(POOL_MANAGER)) {
    throw new Error("PositionManager.poolManager mismatch");
  }

  console.log(`Chain ID: ${network.chainId}`);
  console.log(`USDG symbol/decimals: ${await usdG.symbol()}/6`);
  console.log("Robinhood mainnet dependency checks passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
