import { SeedXPlatformAbi, UsdtAbi } from './abi';

export const ROBINHOOD_TESTNET_CHAIN_ID = 46630;
export const ROBINHOOD_MAINNET_CHAIN_ID = 4663;
export const SEPOLIA_CHAIN_ID = 11155111;
export const TOKEN_DECIMALS = 18;

/** 前端对齐的 SeedX 协议基线，须与 /api/config/public.protocolVersion 一致 */
export const EXPECTED_PROTOCOL_VERSION = 'seedx_sepolia_20260726_1a7f3ee7';

export interface Web3NetworkConfig {
  chainId: number;
  chainIdHex: string;
  chainName: string;
  nativeCurrency: {
    name: string;
    symbol: string;
    decimals: number;
  };
  rpcUrl: string;
  explorerUrl: string;
  UsdtAbi: typeof UsdtAbi;
  UsdtAddress: string;
  UsdtDecimals: number;
  SeedXPlatformAbi: typeof SeedXPlatformAbi;
  SeedXPlatformAddress: string;
}

export interface PublicWeb3Addresses {
  chainId?: number;
  chainName?: string;
  nativeCurrency?: Web3NetworkConfig['nativeCurrency'];
  rpcUrl?: string;
  explorerUrl?: string;
  stableTokenAddress?: string;
  stableTokenDecimals?: number;
  platformAddress?: string;
}

const configs: Record<string, Web3NetworkConfig> = {
  lab: {
    chainId: SEPOLIA_CHAIN_ID,
    chainIdHex: '0xaa36a7',
    chainName: 'Ethereum Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://thrilling-intensive-dew.ethereum-sepolia.quiknode.pro/6b26040921a8be6333d8022b233eb0c1c3719784/',
    explorerUrl: 'https://sepolia.etherscan.io',
    UsdtAbi,
    UsdtAddress: '0x4a9Aa559819F0614265C7D860952a370318C50fD',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x870235185e6FaF8dEBa62cc821e9A792d77C4558',
  },
  production: {
    chainId: SEPOLIA_CHAIN_ID,
    chainIdHex: '0xaa36a7',
    chainName: 'Ethereum Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://thrilling-intensive-dew.ethereum-sepolia.quiknode.pro/6b26040921a8be6333d8022b233eb0c1c3719784/',
    explorerUrl: 'https://sepolia.etherscan.io',
    UsdtAbi,
    UsdtAddress: '0x4a9Aa559819F0614265C7D860952a370318C50fD',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x870235185e6FaF8dEBa62cc821e9A792d77C4558',
  },
};

/** Sepolia 20260726 交接包 source bundle SHA-256 */
export const EXPECTED_SOURCE_BUNDLE_HASH =
  '1a7f3ee7fe7c7a2a37df3856636f1a48acb6243862044ab0a51f999f45993e6d';

export const TESTNET_FAUCET_URL =
  'https://cloud.google.com/application/web3/faucet/ethereum/sepolia';
/** @deprecated 使用 TESTNET_FAUCET_URL。 */
export const ROBINHOOD_TESTNET_FAUCET_URL = TESTNET_FAUCET_URL;

// @ts-ignore
export const config: Web3NetworkConfig = configs[import.meta?.env?.MODE || 'lab'] || configs.lab;

/** 以 /api/config/public 为单一真相源，覆盖本地硬编码地址 */
export function applyPublicWeb3Config(addresses: PublicWeb3Addresses): void {
  if (addresses.stableTokenAddress) {
    config.UsdtAddress = addresses.stableTokenAddress;
  }
  if (
    typeof addresses.stableTokenDecimals === 'number' &&
    Number.isFinite(addresses.stableTokenDecimals)
  ) {
    config.UsdtDecimals = addresses.stableTokenDecimals;
  }
  if (addresses.platformAddress) {
    config.SeedXPlatformAddress = addresses.platformAddress;
  }
  if (addresses.rpcUrl) {
    config.rpcUrl = addresses.rpcUrl;
  }
  if (addresses.explorerUrl) {
    config.explorerUrl = addresses.explorerUrl;
  }
  if (addresses.chainName) {
    config.chainName = addresses.chainName;
  }
  if (addresses.nativeCurrency) {
    config.nativeCurrency = addresses.nativeCurrency;
  }
  if (typeof addresses.chainId === 'number' && Number.isFinite(addresses.chainId)) {
    config.chainId = addresses.chainId;
    config.chainIdHex = `0x${addresses.chainId.toString(16)}`;
  }
}
