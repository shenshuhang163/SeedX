import { SeedXPlatformAbi, UsdtAbi } from './abi';

export const ROBINHOOD_TESTNET_CHAIN_ID = 46630;
export const ROBINHOOD_MAINNET_CHAIN_ID = 4663;
export const SEPOLIA_CHAIN_ID = 11155111;
export const TOKEN_DECIMALS = 18;

/** 前端对齐的 SeedX 协议基线，须与 /api/config/public.protocolVersion 一致 */
export const EXPECTED_PROTOCOL_VERSION = 'seedx_robinhood_mainnet_20260831_01982a11';

/** 固定节点募集目标（人类可读稳定币数量）；建项须 nodeCount * nodePrice 严格等于该值 */
export const FIXED_NODE_RAISE_TARGET = 30_000;

/** Standard Production Curve V2：513 点派生端点归一化 tanh 曲线 */
export const EXPECTED_CURVE_MODEL = 'seedx-derived-endpoint-normalized-tanh-v2';
export const EXPECTED_CURVE_POINT_COUNT = 513;
export const EXPECTED_CURVE_PARAMS_HASH =
  '102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a';
export const EXPECTED_CURVE_POINTS_HASH =
  '74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62';
/** flat 结束 / shoulder x2 / S_ref（5×F_open）锚点（Token 可读数量，不是 openingSupply 的倍数） */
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
    UsdtAddress: '0xCC1BfB530bAD08Efd64EA7ccC12C44580D2090A9',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x508e3706295f8460bfe2C32c90F20EaF5ebbDB6E',
  },
  production: {
    chainId: ROBINHOOD_MAINNET_CHAIN_ID,
    chainIdHex: '0x1237',
    chainName: 'Robinhood Chain Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl:
      'https://bold-few-brook.robinhood-mainnet.quiknode.pro/5d9cddf65fe3876c5efd492aad1a7f6dc427e9b0/',
    explorerUrl: 'https://robinhoodchain.blockscout.com',
    UsdtAbi,
    UsdtAddress: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
    UsdtDecimals: 6,
    SeedXPlatformAbi,
    SeedXPlatformAddress: '0x91D07C564F2576cf2cAb6AfC24C2992224150FeA',
  },
};

/** Robinhood Mainnet 20260831 交接包 source bundle SHA-256（无 0x 前缀） */
export const EXPECTED_SOURCE_BUNDLE_HASH =
  '01982a11831599cf680b715e4ca2ddd8e0df9a1ccf581265107c0931c4d1bc27';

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
