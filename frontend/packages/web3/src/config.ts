import { SeedXPlatformAbi, UsdtAbi } from './abi';

export const ROBINHOOD_TESTNET_CHAIN_ID = 46630;
export const ROBINHOOD_MAINNET_CHAIN_ID = 4663;
export const SEPOLIA_CHAIN_ID = 11155111;
export const TOKEN_DECIMALS = 18;

/** 前端对齐的 SeedX 协议基线，须与 /api/config/public.protocolVersion 一致 */
export const EXPECTED_PROTOCOL_VERSION = 'seedx_sepolia_20260812_9a943e14';

/** maxSingleTradeBps=10000 为关闭供应量比例上限的 sentinel（不是 100%） */
export const MAX_SINGLE_TRADE_BPS_DISABLED = 10_000;

/** Standard Production Curve V1：513 点绝对供给坐标，不随 S_open 缩放 */
export const EXPECTED_CURVE_MODEL = 'seedx-derived-endpoint-normalized-tanh-v2';
export const EXPECTED_CURVE_POINT_COUNT = 513;
export const EXPECTED_CURVE_PARAMS_HASH =
  '102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a';
export const EXPECTED_CURVE_POINTS_HASH =
  '74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62';
/** flat 结束 / shoulder 结束（由 λ 推导，非 2×x1）/ 参考供应点，均为 Token 可读数量 */
export const STANDARD_CURVE_X1 = 30_000_000;
export const STANDARD_CURVE_X2 = 45_470_513;
export const STANDARD_CURVE_S_REF = 300_000_000;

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
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    explorerUrl: 'https://sepolia.etherscan.io',
    UsdtAbi,
    // 本地兜底地址；运行时以 /api/config/public 覆盖（见 applyPublicWeb3Config）
    UsdtAddress: '0x864Fa400d0a076B57D4A5789eba33316c06D166f',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x0fc13300EEF1657E4BC504a983E28EAFeC3Ce820',
  },
  production: {
    chainId: SEPOLIA_CHAIN_ID,
    chainIdHex: '0xaa36a7',
    chainName: 'Ethereum Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    explorerUrl: 'https://sepolia.etherscan.io',
    UsdtAbi,
    UsdtAddress: '0x864Fa400d0a076B57D4A5789eba33316c06D166f',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x0fc13300EEF1657E4BC504a983E28EAFeC3Ce820',
  },
};

/** Sepolia 20260815 final 交接包 source bundle SHA-256（无 0x 前缀） */
export const EXPECTED_SOURCE_BUNDLE_HASH =
  '9a943e1468b40865462601051e3f33517ee675735b7af95b9063403feec7b484';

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
