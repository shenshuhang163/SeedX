const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor !== 20) {
  throw new Error(`SeedX build requires Node.js 20.x; current runtime is ${process.versions.node}`);
}

require("@nomicfoundation/hardhat-toolbox");

const bscTestnetRpc = process.env.BSC_TESTNET_RPC || "https://data-seed-prebsc-1-s1.binance.org:8545";
const robinhoodRpc = process.env.ROBINHOOD_RPC || "https://rpc.mainnet.chain.robinhood.com";
const robinhoodTestnetRpc = process.env.ROBINHOOD_TESTNET_RPC || "https://rpc.testnet.chain.robinhood.com";
const sepoliaRpc = process.env.SEPOLIA_RPC || "https://ethereum-sepolia-rpc.publicnode.com";
const sepoliaForkRpc = process.env.SEPOLIA_FORK_RPC;
const robinhoodMainnetForkRpc = process.env.ROBINHOOD_MAINNET_FORK_RPC;
const deployerPrivateKey = process.env.DEPLOYER_PRIVATE_KEY;

if (sepoliaForkRpc && robinhoodMainnetForkRpc) {
  throw new Error("SEPOLIA_FORK_RPC and ROBINHOOD_MAINNET_FORK_RPC cannot both be set");
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      viaIR: true,
      evmVersion: "paris",
      optimizer: {
        enabled: true,
        runs: 0
      }
    }
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts"
  },
  networks: {
    hardhat: robinhoodMainnetForkRpc
      ? {
          chainId: 4663,
          forking: {
            url: robinhoodMainnetForkRpc
          },
          chains: {
            4663: {
              // Robinhood is an Arbitrum Nitro chain. Hardhat ignores an activation at block 0.
              hardforkHistory: {
                shanghai: 1
              }
            }
          }
        }
      : sepoliaForkRpc
      ? {
          chainId: 31337,
          forking: {
            url: sepoliaForkRpc
          }
        }
      : {
          chainId: 31337
        },
    bscTestnet: {
      url: bscTestnetRpc,
      chainId: 97,
      accounts: deployerPrivateKey ? [deployerPrivateKey] : []
    },
    robinhood: {
      url: robinhoodRpc,
      chainId: 4663,
      accounts: deployerPrivateKey ? [deployerPrivateKey] : []
    },
    robinhoodTestnet: {
      url: robinhoodTestnetRpc,
      chainId: 46630,
      accounts: deployerPrivateKey ? [deployerPrivateKey] : []
    },
    sepolia: {
      url: sepoliaRpc,
      chainId: 11155111,
      accounts: deployerPrivateKey ? [deployerPrivateKey] : []
    }
  },
  etherscan: {
    apiKey: {
      bscTestnet: process.env.BSCSCAN_API_KEY || "",
      sepolia: process.env.ETHERSCAN_API_KEY || "",
      robinhood: process.env.ROBINHOOD_EXPLORER_API_KEY || "blockscout"
    },
    customChains: [
      {
        network: "robinhood",
        chainId: 4663,
        urls: {
          apiURL: "https://robinhoodchain.blockscout.com/api",
          browserURL: "https://robinhoodchain.blockscout.com"
        }
      }
    ]
  }
};
