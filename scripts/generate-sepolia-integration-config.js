const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

function buildIntegrationConfig(deployment) {
  if (deployment?.network?.chainId !== 11155111) {
    throw new Error("Integration config requires a live Ethereum Sepolia deployment");
  }
  const contracts = deployment.contracts;
  const uniswap = deployment.officialUniswapV4;
  return {
    protocolVersion: deployment.protocolVersion,
    sourceBundleHash: deployment.build.sourceBundleHash,
    deploymentStartBlock: deployment.deploymentStartBlock,
    network: {
      chainId: deployment.network.chainId,
      chainIdHex: "0xaa36a7",
      chainName: deployment.network.name,
      nativeCurrency: {
        name: "Sepolia Ether",
        symbol: "ETH",
        decimals: 18
      },
      rpcUrl: deployment.network.rpc,
      explorerUrl: deployment.network.explorer,
      faucetUrl: deployment.network.faucet
    },
    contracts: {
      stableTokenAddress: contracts.usdGTest,
      stableTokenSymbol: "USDGTest",
      stableTokenDecimals: deployment.params.stableDecimals,
      platformAddress: contracts.seedXPlatform,
      platformMultisig: contracts.platformMultisig,
      curveTableRegistry: contracts.curveTableRegistry,
      projectImplementation: contracts.seedXProjectImplementation,
      projectRules: contracts.seedXProjectRules,
      graduationAdapter: contracts.uniswapV4GraduationAdapter,
      uniswapV4Hook: contracts.seedXUniswapV4Hook
    },
    projects: {
      nodeSale: {
        symbol: "SXSN",
        address: contracts.demoNodeSaleProjectSXSN
      },
      graduation: {
        symbol: "SXSG",
        address: contracts.demoGraduationProjectSXSG,
        poolId: deployment.graduationVerification.poolId,
        lpNftTokenId: deployment.graduationVerification.tokenId
      }
    },
    officialUniswapV4: {
      poolManager: uniswap.poolManager,
      positionManager: uniswap.positionManager,
      permit2: uniswap.permit2,
      universalRouter: uniswap.universalRouter,
      stateView: uniswap.stateView,
      quoter: uniswap.quoter
    },
    features: {
      graduationEnabled: true,
      lpFeeCollectionEnabled: true,
      bridgeEnabled: true,
      bridgeMode: "testnet",
      bridgeScope:
        "Relay testnet route: Sepolia native ETH <-> Base Sepolia native ETH. This is an application feature and does not deploy a SeedX bridge contract."
    }
  };
}

function writeIntegrationConfig(deployment, target) {
  const output =
    target || path.join(ROOT, "config", "sepolia-integration.json");
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(
    output,
    `${JSON.stringify(buildIntegrationConfig(deployment), null, 2)}\n`
  );
  return output;
}

module.exports = { buildIntegrationConfig, writeIntegrationConfig };

if (require.main === module) {
  const deploymentPath =
    process.argv[2] || path.join(ROOT, "deployments", "sepolia.json");
  const target = process.argv[3];
  if (!fs.existsSync(deploymentPath)) {
    throw new Error(`Missing Sepolia deployment record: ${deploymentPath}`);
  }
  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  console.log(writeIntegrationConfig(deployment, target));
}
