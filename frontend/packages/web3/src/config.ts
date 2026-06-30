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
    UsdtAddress: '0xB6Bce3E48E8f0818680EfC80CBdBFBc15e620110',
    UsdtDecimals: TOKEN_DECIMALS,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x7B1D647A330aa0D24e7Dc43237a56f40761d1406',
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
