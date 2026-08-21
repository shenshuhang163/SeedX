import { SeedXPlatformAbi, UsdtAbi } from './abi';

export const ROBINHOOD_TESTNET_CHAIN_ID = 46630;
export const ROBINHOOD_MAINNET_CHAIN_ID = 4663;
export const SEPOLIA_CHAIN_ID = 11155111;
export const TOKEN_DECIMALS = 18;

/** 前端对齐的 SeedX 协议基线，须与 /api/config/public.protocolVersion 一致 */
export const EXPECTED_PROTOCOL_VERSION = 'seedx_sepolia_20260821_22d71686';

/** 固定节点募集目标（人类可读稳定币数量）；建项须 nodeCount * nodePrice 严格等于该值 */
export const FIXED_NODE_RAISE_TARGET = 30_000;

/** Standard Production Curve V2：513 点派生端点归一化 tanh 曲线 */
export const EXPECTED_CURVE_MODEL = 'seedx-derived-endpoint-normalized-tanh-v2';
export const EXPECTED_CURVE_POINT_COUNT = 513;
export const EXPECTED_CURVE_PARAMS_HASH =
  '102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a';
export const EXPECTED_CURVE_POINTS_HASH =
  '74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62';
/** flat 结束 / 2x 价格锚点 / 10x 价格锚点（Token 可读数量，不是 2×/10× openingSupply） */
export const STANDARD_CURVE_X1 = 30_000_000;
export const STANDARD_CURVE_X2 = 45_470_513.165870115;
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
    UsdtAddress: '0xF3132573De630EB84F4f7C3939AC8Bd08Fd97a89',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x633a8B7668370dC2444162435C58C1534E488943',
  },
  production: {
    chainId: SEPOLIA_CHAIN_ID,
    chainIdHex: '0xaa36a7',
    chainName: 'Ethereum Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    explorerUrl: 'https://sepolia.etherscan.io',
    UsdtAbi,
    UsdtAddress: '0xF3132573De630EB84F4f7C3939AC8Bd08Fd97a89',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x633a8B7668370dC2444162435C58C1534E488943',
  },
};

/** Sepolia 20260821 Curve V2 handoff source bundle SHA-256（无 0x 前缀） */
export const EXPECTED_SOURCE_BUNDLE_HASH =
  '22d7168618d2674546aeae149eaec03055cb3fdfa13830ddafacd3a03f8c2a92';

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
