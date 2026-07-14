import { SeedXPlatformAbi, UsdtAbi } from './abi';

export const BSC_TESTNET_CHAIN_ID = 97;
export const BSC_MAINNET_CHAIN_ID = 56;
export const TOKEN_DECIMALS = 18;

/** 前端对齐的 SeedX 协议基线，须与 /api/config/public.protocolVersion 一致 */
export const EXPECTED_PROTOCOL_VERSION = 'seedx_20260714_bca51d94';

export interface Web3NetworkConfig {
  chainId: number;
  chainIdHex: string;
  chainName: string;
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
  rpcUrl?: string;
  explorerUrl?: string;
  stableTokenAddress?: string;
  stableTokenDecimals?: number;
  platformAddress?: string;
}

const configs: Record<string, Web3NetworkConfig> = {
  lab: {
    chainId: BSC_TESTNET_CHAIN_ID,
    chainIdHex: '0x61',
    chainName: 'BSC Testnet',
    rpcUrl: 'https://data-seed-prebsc-1-s1.binance.org:8545',
    explorerUrl: 'https://testnet.bscscan.com',
    UsdtAbi,
    // SeedX_BSC测试网合约地址切换交付说明_20260714
    UsdtAddress: '0x358F89cf7891d5953401ca2AC5A3923dc59360B1',
    UsdtDecimals: TOKEN_DECIMALS,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0xEb6e879663EDFAa5dE3696aBE1a9A363297a6f66',
  },
  production: {
    chainId: BSC_MAINNET_CHAIN_ID,
    chainIdHex: '0x38',
    chainName: 'BNB Smart Chain',
    rpcUrl: 'https://bsc-dataseed.binance.org',
    explorerUrl: 'https://bscscan.com',
    UsdtAbi,
    UsdtAddress: '0x55d398326f99059fF775485246999027B3197955',
    UsdtDecimals: TOKEN_DECIMALS,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '',
  },
};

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
  if (typeof addresses.chainId === 'number' && Number.isFinite(addresses.chainId)) {
    config.chainId = addresses.chainId;
    config.chainIdHex = `0x${addresses.chainId.toString(16)}`;
  }
}
