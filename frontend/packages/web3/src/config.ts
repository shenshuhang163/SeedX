import { SeedXPlatformAbi, UsdtAbi } from './abi';

export const BSC_TESTNET_CHAIN_ID = 97;
export const BSC_MAINNET_CHAIN_ID = 56;
export const TOKEN_DECIMALS = 18;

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

const configs: Record<string, Web3NetworkConfig> = {
  lab: {
    chainId: BSC_TESTNET_CHAIN_ID,
    chainIdHex: '0x61',
    chainName: 'BSC Testnet',
    rpcUrl: 'https://data-seed-prebsc-1-s1.binance.org:8545',
    explorerUrl: 'https://testnet.bscscan.com',
    UsdtAbi,
    UsdtAddress: '0x9B7DFF0cd73f445C772a044c68bbde6044fC54eD',
    UsdtDecimals: TOKEN_DECIMALS,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0xbee6F430bfdf598cd389ca64C35e01db14799931',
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
