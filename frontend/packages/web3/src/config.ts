import { SeedXPlatformAbi, UsdtAbi } from './abi';

export const ROBINHOOD_TESTNET_CHAIN_ID = 46630;
export const ROBINHOOD_MAINNET_CHAIN_ID = 4663;
export const SEPOLIA_CHAIN_ID = 11155111;
export const TOKEN_DECIMALS = 18;

/** 前端对齐的 SeedX 协议基线，须与 /api/config/public.protocolVersion 一致 */
export const EXPECTED_PROTOCOL_VERSION = 'seedx_sepolia_20260812_acbe58ba';

/** maxSingleTradeBps=10000 为关闭供应量比例上限的 sentinel（不是 100%） */
export const MAX_SINGLE_TRADE_BPS_DISABLED = 10_000;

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
    // 本地兜底地址；运行时以 /api/config/public 覆盖（见 applyPublicWeb3Config）
    UsdtAddress: '0x2B3186593e7316F27a99Fe02574F4cBF19C26814',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x2bD7319ECD335e1b467848e422620D16f17060D9',
  },
  production: {
    chainId: SEPOLIA_CHAIN_ID,
    chainIdHex: '0xaa36a7',
    chainName: 'Ethereum Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://thrilling-intensive-dew.ethereum-sepolia.quiknode.pro/6b26040921a8be6333d8022b233eb0c1c3719784/',
    explorerUrl: 'https://sepolia.etherscan.io',
    UsdtAbi,
    UsdtAddress: '0x2B3186593e7316F27a99Fe02574F4cBF19C26814',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x2bD7319ECD335e1b467848e422620D16f17060D9',
  },
};

/** Sepolia 20260812 交接包 source bundle SHA-256（无 0x 前缀） */
export const EXPECTED_SOURCE_BUNDLE_HASH =
  'acbe58baf9a65fff31e8d87360772d4cb3f54f8425a49ac774e308a3773ffdb0';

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
