import Web3, { utils as web3Utils } from 'web3';

import { getAllowance } from './contract';
import { config, ensureCorrectChain, ensureWalletProvider, walletAddress, web3 } from './core';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const UINT160_MAX = (1n << 160n) - 1n;
const PERMIT2_EXPIRATION_SECONDS = 30n * 24n * 60n * 60n;

const SEPOLIA_UNISWAP_V4 = {
  chainId: 11155111,
  poolManager: '0xE03A1074c86CFeDd5C142C4F04F1a1536e203543',
  permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  universalRouter: '0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b',
  stateView: '0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c',
  quoter: '0x61b3f2011a92d183c7dbadbda940a7555ccf9227',
  hook: '0xAa161c3a3Dba4637Be9f5B416F5B28B792B1e200',
  fee: 3000,
  tickSpacing: 60,
  exactInputSingleUsesMinHopPriceX36: false,
} as const;

const ROBINHOOD_MAINNET_UNISWAP_V4 = {
  chainId: 4663,
  poolManager: '0x8366a39CC670B4001A1121B8F6A443A643e40951',
  permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  universalRouter: '0x8876789976dEcBfCbBbe364623C63652db8C0904',
  stateView: '0xF3334192D15450CdD385c8B70e03f9A6bD9E673b',
  quoter: '0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94',
  hook: '0xDcebD292B5C2F86Dd4050bb764f1F9E429126200',
  fee: 3000,
  tickSpacing: 60,
  exactInputSingleUsesMinHopPriceX36: true,
} as const;

const POOL_KEY_COMPONENTS = [
  { name: 'currency0', type: 'address' },
  { name: 'currency1', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'tickSpacing', type: 'int24' },
  { name: 'hooks', type: 'address' },
] as const;

const QUOTER_ABI = [
  {
    type: 'function',
    name: 'quoteExactInputSingle',
    stateMutability: 'nonpayable',
    inputs: [
      {
        name: 'params',
        type: 'tuple',
        components: [
          { name: 'poolKey', type: 'tuple', components: POOL_KEY_COMPONENTS },
          { name: 'zeroForOne', type: 'bool' },
          { name: 'exactAmount', type: 'uint128' },
          { name: 'hookData', type: 'bytes' },
        ],
      },
    ],
    outputs: [
      { name: 'amountOut', type: 'uint256' },
      { name: 'gasEstimate', type: 'uint256' },
    ],
  },
] as const;

const STATE_VIEW_ABI = [
  {
    type: 'function',
    name: 'getLiquidity',
    stateMutability: 'view',
    inputs: [{ name: 'poolId', type: 'bytes32' }],
    outputs: [{ name: 'liquidity', type: 'uint128' }],
  },
] as const;

const PERMIT2_ABI = [
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'token', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [
      { name: 'amount', type: 'uint160' },
      { name: 'expiration', type: 'uint48' },
      { name: 'nonce', type: 'uint48' },
    ],
  },
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint160' },
      { name: 'expiration', type: 'uint48' },
    ],
    outputs: [],
  },
] as const;

const ROUTER_ABI = [
  {
    type: 'function',
    name: 'execute',
    stateMutability: 'payable',
    inputs: [
      { name: 'commands', type: 'bytes' },
      { name: 'inputs', type: 'bytes[]' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [],
  },
] as const;

const ERC20_APPROVE_ABI = [
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

export interface UniswapV4PoolKey {
  currency0: string;
  currency1: string;
  fee: number;
  tickSpacing: number;
  hooks: string;
}

export interface GraduatedSwapConfig {
  chainId: number;
  poolManager: string;
  permit2: string;
  universalRouter: string;
  stateView: string;
  quoter: string;
  hook: string;
  fee: number;
  tickSpacing: number;
  exactInputSingleUsesMinHopPriceX36?: boolean;
}

export interface GraduatedSwapQuote {
  amountOut: string;
  gasEstimate: string;
  liquidity: string;
}

export interface ExecuteGraduatedSwapParams {
  poolKey: UniswapV4PoolKey;
  zeroForOne: boolean;
  amountIn: string;
  amountOutMinimum: string;
  expectedPoolId: string;
  expectedAddress?: string;
  deadlineSeconds?: number;
  onStatus?: (status: 'token_approval' | 'permit2_approval' | 'swap_signature') => void;
}

const ERROR_UNEXPECTED_REVERT_BYTES = web3Utils
  .keccak256('UnexpectedRevertBytes(bytes)')
  .slice(0, 10);
const ERROR_NOT_ENOUGH_LIQUIDITY = web3Utils.keccak256('NotEnoughLiquidity(bytes32)').slice(0, 10);
const ERROR_POOL_NOT_INITIALIZED = web3Utils.keccak256('PoolNotInitialized()').slice(0, 10);
const ERROR_V4_TOO_LITTLE_RECEIVED = web3Utils
  .keccak256('V4TooLittleReceived(uint256,uint256)')
  .slice(0, 10);

const UNISWAP_V4_ERROR_MESSAGES: Record<string, string> = {
  [ERROR_NOT_ENOUGH_LIQUIDITY]:
    '当前价格区间流动性不足，无法按该数量成交。请减小数量或切换买卖方向后重试',
  [ERROR_POOL_NOT_INITIALIZED]: '毕业池尚未初始化或 PoolKey 不匹配',
  [ERROR_V4_TOO_LITTLE_RECEIVED]: '成交量低于最低接收额，请提高滑点或重新报价',
};

function extractRevertHex(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 10 && current; depth += 1) {
    if (typeof current === 'string') {
      const match = current.match(/0x[a-fA-F0-9]{8,}/);
      return match?.[0];
    }
    if (current instanceof Error) {
      const err = current as Error & { cause?: unknown; innerError?: unknown; data?: unknown };
      if (typeof err.data === 'string' && err.data.startsWith('0x')) return err.data;
      current = err.cause ?? err.innerError ?? err.data;
      continue;
    }
    if (typeof current === 'object' && current) {
      const obj = current as Record<string, unknown>;
      if (typeof obj.data === 'string' && obj.data.startsWith('0x')) return obj.data;
      if (typeof obj.data === 'object' && obj.data) {
        const nested = (obj.data as Record<string, unknown>).data;
        if (typeof nested === 'string' && nested.startsWith('0x')) return nested;
      }
      current = obj.cause ?? obj.error ?? obj.innerError ?? obj.originalError;
      continue;
    }
    break;
  }
  return undefined;
}

function unwrapUnexpectedRevertBytes(data: string): string | undefined {
  if (!data.toLowerCase().startsWith(ERROR_UNEXPECTED_REVERT_BYTES) || data.length < 74) {
    return undefined;
  }
  try {
    return String(new Web3().eth.abi.decodeParameter('bytes', `0x${data.slice(10)}`));
  } catch {
    // Fallback for already-unwrapped payload layouts.
    if (data.length >= 138) {
      const length = Number.parseInt(data.slice(74, 138), 16);
      if (Number.isFinite(length) && length > 0) {
        return `0x${data.slice(138, 138 + length * 2)}`;
      }
    }
    return undefined;
  }
}

/** 将 Quoter / Universal Router 的自定义错误转为可读中文 */
export function decodeUniswapV4Error(error: unknown): string {
  const revertHex = extractRevertHex(error);
  const candidates = [
    revertHex,
    revertHex ? unwrapUnexpectedRevertBytes(revertHex) : undefined,
  ].filter(Boolean) as string[];

  for (const data of candidates) {
    const selector = data.slice(0, 10).toLowerCase();
    if (UNISWAP_V4_ERROR_MESSAGES[selector]) {
      return UNISWAP_V4_ERROR_MESSAGES[selector];
    }
    const unwrapped = unwrapUnexpectedRevertBytes(data);
    if (unwrapped) {
      const inner = unwrapped.slice(0, 10).toLowerCase();
      if (UNISWAP_V4_ERROR_MESSAGES[inner]) return UNISWAP_V4_ERROR_MESSAGES[inner];
    }
  }

  const text = String(
    (error as any)?.cause?.message ||
      (error as any)?.innerError?.message ||
      (error as any)?.message ||
      error ||
      '',
  );
  if (/0x7a5ed734|NotEnoughLiquidity|liquidity/i.test(text)) {
    return UNISWAP_V4_ERROR_MESSAGES[ERROR_NOT_ENOUGH_LIQUIDITY];
  }
  if (/No matching error abi found/i.test(text) && /0x6190b2b0|0x7a5ed734/i.test(text)) {
    return UNISWAP_V4_ERROR_MESSAGES[ERROR_NOT_ENOUGH_LIQUIDITY];
  }
  return text.replace(/^Returned error:\s*/i, '') || 'Uniswap V4 交易失败';
}

function throwDecodedUniswapV4Error(error: unknown): never {
  throw new Error(decodeUniswapV4Error(error));
}

function normalizeAddress(address: string): string {
  if (!web3Utils.isAddress(address)) {
    throw new Error(`无效的合约地址：${address || '-'}`);
  }
  return web3Utils.toChecksumAddress(address);
}

function poolKeyValues(poolKey: UniswapV4PoolKey) {
  return [
    normalizeAddress(poolKey.currency0),
    normalizeAddress(poolKey.currency1),
    poolKey.fee,
    poolKey.tickSpacing,
    normalizeAddress(poolKey.hooks),
  ];
}

export function getGraduatedSwapConfig(overrides: Partial<GraduatedSwapConfig> = {}) {
  // API 聚合字段可能暂时返回空字符串；空地址不得覆盖当前网络的可信默认配置。
  const sanitizedOverrides = Object.fromEntries(
    Object.entries(overrides).filter(
      ([, value]) => typeof value !== 'string' || value.trim().length > 0,
    ),
  ) as Partial<GraduatedSwapConfig>;
  const chainId = sanitizedOverrides.chainId ?? config.chainId;
  const networkDefaults =
    chainId === ROBINHOOD_MAINNET_UNISWAP_V4.chainId
      ? ROBINHOOD_MAINNET_UNISWAP_V4
      : SEPOLIA_UNISWAP_V4;
  if (
    chainId !== SEPOLIA_UNISWAP_V4.chainId &&
    chainId !== ROBINHOOD_MAINNET_UNISWAP_V4.chainId &&
    (!sanitizedOverrides.quoter ||
      !sanitizedOverrides.stateView ||
      !sanitizedOverrides.universalRouter ||
      !sanitizedOverrides.permit2 ||
      !sanitizedOverrides.poolManager)
  ) {
    throw new Error(`当前网络 ${chainId} 未配置完整的 Uniswap V4 交易地址`);
  }
  return { ...networkDefaults, ...sanitizedOverrides };
}

export function buildGraduatedPoolKey(
  projectToken: string,
  stableToken: string,
  hook: string = SEPOLIA_UNISWAP_V4.hook,
  fee: number = SEPOLIA_UNISWAP_V4.fee,
  tickSpacing: number = SEPOLIA_UNISWAP_V4.tickSpacing,
): UniswapV4PoolKey {
  const project = normalizeAddress(projectToken);
  const stable = normalizeAddress(stableToken);
  const [currency0, currency1] =
    BigInt(project.toLowerCase()) < BigInt(stable.toLowerCase())
      ? [project, stable]
      : [stable, project];
  return {
    currency0,
    currency1,
    fee,
    tickSpacing,
    hooks: normalizeAddress(hook),
  };
}

export function computeUniswapV4PoolId(poolKey: UniswapV4PoolKey): string {
  const encoded = new Web3().eth.abi.encodeParameter(
    { type: 'tuple', components: POOL_KEY_COMPONENTS } as any,
    poolKeyValues(poolKey),
  );
  return web3Utils.keccak256(encoded);
}

export function assertGraduatedPoolKey(poolKey: UniswapV4PoolKey, expectedPoolId: string): string {
  if (!/^0x[0-9a-fA-F]{64}$/.test(expectedPoolId || '')) {
    throw new Error('毕业池 Pool ID 无效');
  }
  const calculated = computeUniswapV4PoolId(poolKey);
  if (calculated.toLowerCase() !== expectedPoolId.toLowerCase()) {
    throw new Error('完整 PoolKey 与项目毕业池 Pool ID 不一致，已阻止交易');
  }
  return calculated;
}

export async function quoteGraduatedSwap(
  poolKey: UniswapV4PoolKey,
  zeroForOne: boolean,
  amountIn: string,
  expectedPoolId: string,
  overrides: Partial<GraduatedSwapConfig> = {},
): Promise<GraduatedSwapQuote> {
  const poolId = assertGraduatedPoolKey(poolKey, expectedPoolId);
  if (BigInt(amountIn) <= 0n) throw new Error('交易数量必须大于 0');

  const addresses = getGraduatedSwapConfig(overrides);
  const reader = new Web3(config.rpcUrl);
  const stateView = new reader.eth.Contract(STATE_VIEW_ABI as any, addresses.stateView);
  const quoter = new reader.eth.Contract(QUOTER_ABI as any, addresses.quoter);

  // 当前 tick 的 active liquidity 可能为 0（毕业后首笔常见），不据此硬阻断；
  // 能否成交由 Quoter 判断（可跨 tick 吃到区间流动性）。
  const liquidity = String(await stateView.methods.getLiquidity(poolId).call());

  let result: {
    amountOut?: string | bigint;
    gasEstimate?: string | bigint;
    0?: string | bigint;
    1?: string | bigint;
  };
  try {
    result = (await quoter.methods
      .quoteExactInputSingle({
        poolKey: {
          currency0: poolKey.currency0,
          currency1: poolKey.currency1,
          fee: poolKey.fee,
          tickSpacing: poolKey.tickSpacing,
          hooks: poolKey.hooks,
        },
        zeroForOne,
        exactAmount: amountIn,
        hookData: '0x',
      })
      .call()) as unknown as typeof result;
  } catch (error) {
    throwDecodedUniswapV4Error(error);
  }

  const amountOut = String(result.amountOut ?? result[0] ?? '0');
  if (BigInt(amountOut) <= 0n) {
    throw new Error(UNISWAP_V4_ERROR_MESSAGES[ERROR_NOT_ENOUGH_LIQUIDITY]);
  }
  return {
    amountOut,
    gasEstimate: String(result.gasEstimate ?? result[1] ?? '0'),
    liquidity,
  };
}

export async function getGraduatedPoolLiquidity(
  poolKey: UniswapV4PoolKey,
  expectedPoolId: string,
  overrides: Partial<GraduatedSwapConfig> = {},
): Promise<string> {
  const poolId = assertGraduatedPoolKey(poolKey, expectedPoolId);
  const addresses = getGraduatedSwapConfig(overrides);
  const reader = new Web3(config.rpcUrl);
  const stateView = new reader.eth.Contract(STATE_VIEW_ABI as any, addresses.stateView);
  return String(await stateView.methods.getLiquidity(poolId).call());
}

function encodeV4SwapInput(
  poolKey: UniswapV4PoolKey,
  zeroForOne: boolean,
  amountIn: string,
  amountOutMinimum: string,
  exactInputSingleUsesMinHopPriceX36 = false,
) {
  const coder = new Web3().eth.abi;
  const inputCurrency = zeroForOne ? poolKey.currency0 : poolKey.currency1;
  const outputCurrency = zeroForOne ? poolKey.currency1 : poolKey.currency0;
  const exactInputSingle = exactInputSingleUsesMinHopPriceX36
    ? coder.encodeParameter(
        {
          type: 'tuple',
          components: [
            { name: 'poolKey', type: 'tuple', components: POOL_KEY_COMPONENTS },
            { name: 'zeroForOne', type: 'bool' },
            { name: 'amountIn', type: 'uint128' },
            { name: 'amountOutMinimum', type: 'uint128' },
            { name: 'minHopPriceX36', type: 'uint256' },
            { name: 'hookData', type: 'bytes' },
          ],
        } as any,
        [poolKeyValues(poolKey), zeroForOne, amountIn, amountOutMinimum, '0', '0x'],
      )
    : coder.encodeParameter(
        {
          type: 'tuple',
          components: [
            { name: 'poolKey', type: 'tuple', components: POOL_KEY_COMPONENTS },
            { name: 'zeroForOne', type: 'bool' },
            { name: 'amountIn', type: 'uint128' },
            { name: 'amountOutMinimum', type: 'uint128' },
            { name: 'hookData', type: 'bytes' },
          ],
        } as any,
        [poolKeyValues(poolKey), zeroForOne, amountIn, amountOutMinimum, '0x'],
      );
  const settleAll = coder.encodeParameters(['address', 'uint256'], [inputCurrency, amountIn]);
  const takeAll = coder.encodeParameters(
    ['address', 'uint256'],
    [outputCurrency, amountOutMinimum],
  );

  // V4 actions: SWAP_EXACT_IN_SINGLE (0x06), SETTLE_ALL (0x0c), TAKE_ALL (0x0f).
  return coder.encodeParameters(
    ['bytes', 'bytes[]'],
    ['0x060c0f', [exactInputSingle, settleAll, takeAll]],
  );
}

export async function executeGraduatedSwap(
  params: ExecuteGraduatedSwapParams,
  overrides: Partial<GraduatedSwapConfig> = {},
): Promise<string> {
  assertGraduatedPoolKey(params.poolKey, params.expectedPoolId);
  if (BigInt(params.amountIn) <= 0n) throw new Error('交易数量必须大于 0');
  if (BigInt(params.amountOutMinimum) <= 0n) throw new Error('最低接收数量必须大于 0');

  await ensureWalletProvider(params.expectedAddress);
  await ensureCorrectChain();
  if (!web3 || !walletAddress) throw new Error('钱包未连接');

  const addresses = getGraduatedSwapConfig(overrides);
  const inputToken = params.zeroForOne ? params.poolKey.currency0 : params.poolKey.currency1;
  const erc20Allowance = await getAllowance(inputToken, addresses.permit2, walletAddress);
  if (BigInt(erc20Allowance) < BigInt(params.amountIn)) {
    params.onStatus?.('token_approval');
    const token = new web3.eth.Contract(ERC20_APPROVE_ABI as any, inputToken, {
      from: walletAddress,
    });
    // Permit2 是固定官方合约；一次 ERC-20 授权后，后续额度由 Permit2 的限时授权管理。
    await token.methods
      .approve(addresses.permit2, UINT160_MAX.toString())
      .send({ from: walletAddress });
  }

  const permit2 = new web3.eth.Contract(PERMIT2_ABI as any, addresses.permit2, {
    from: walletAddress,
  });
  const allowance = (await permit2.methods
    .allowance(walletAddress, inputToken, addresses.universalRouter)
    .call()) as unknown as {
    amount?: string | bigint;
    expiration?: string | bigint;
    0?: string | bigint;
    1?: string | bigint;
  };
  const permitAmount = BigInt(allowance.amount ?? allowance[0] ?? 0);
  const permitExpiration = BigInt(allowance.expiration ?? allowance[1] ?? 0);
  const now = BigInt(Math.floor(Date.now() / 1000));
  if (permitAmount < BigInt(params.amountIn) || permitExpiration <= now) {
    params.onStatus?.('permit2_approval');
    await permit2.methods
      .approve(
        inputToken,
        addresses.universalRouter,
        UINT160_MAX.toString(),
        (now + PERMIT2_EXPIRATION_SECONDS).toString(),
      )
      .send({ from: walletAddress });
  }

  params.onStatus?.('swap_signature');
  const router = new web3.eth.Contract(ROUTER_ABI as any, addresses.universalRouter, {
    from: walletAddress,
  });
  const deadline = Math.floor(Date.now() / 1000) + (params.deadlineSeconds ?? 1200);
  const input = encodeV4SwapInput(
    params.poolKey,
    params.zeroForOne,
    params.amountIn,
    params.amountOutMinimum,
    addresses.exactInputSingleUsesMinHopPriceX36 === true,
  );

  let receipt: unknown;
  try {
    receipt = await router.methods
      .execute('0x10', [input], deadline)
      .send({ from: walletAddress, value: '0' });
  } catch (error) {
    throwDecodedUniswapV4Error(error);
  }

  const transactionHash = (receipt as any)?.transactionHash;
  if (!transactionHash) throw new Error('Universal Router 未返回交易哈希');
  return String(transactionHash);
}

export const UNISWAP_V4_ZERO_ADDRESS = ZERO_ADDRESS;
