import { SeedXPlatformAbi, UsdtAbi } from './abi';

export const ROBINHOOD_TESTNET_CHAIN_ID = 46630;
export const ROBINHOOD_MAINNET_CHAIN_ID = 4663;
export const TOKEN_DECIMALS = 18;

/** 前端对齐的 SeedX 协议基线，须与 /api/config/public.protocolVersion 一致 */
export const EXPECTED_PROTOCOL_VERSION = 'seedx_robinhood_20260725';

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
    chainId: ROBINHOOD_TESTNET_CHAIN_ID,
    chainIdHex: '0xb626',
    chainName: 'Robinhood Chain Testnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://rpc.testnet.chain.robinhood.com',
    explorerUrl: 'https://explorer.testnet.chain.robinhood.com',
    UsdtAbi,
    UsdtAddress: '0x4a9Aa559819F0614265C7D860952a370318C50fD',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0xcBfC14A8e46ABe8e21dC584E357c1b4C08eD0F32',
  },
  production: {
    chainId: ROBINHOOD_MAINNET_CHAIN_ID,
    chainIdHex: '0x1237',
    chainName: 'Robinhood Chain',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://rpc.mainnet.chain.robinhood.com',
    explorerUrl: 'https://robinhoodchain.blockscout.com',
    UsdtAbi,
    UsdtAddress: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '',
  },
};

/** Robinhood 20260725 交接包 source bundle SHA-256 */
export const EXPECTED_SOURCE_BUNDLE_HASH =
  '1c2c23a71f8473748d4e4b6515b8d6b24735de792846a810c0540ea90d4651e5';

export const ROBINHOOD_TESTNET_FAUCET_URL = 'https://faucet.testnet.chain.robinhood.com';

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
