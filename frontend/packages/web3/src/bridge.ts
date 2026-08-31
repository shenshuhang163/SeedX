export const ROBINHOOD_BRIDGE_CHAIN_ID = 4663;
export const ROBINHOOD_USDG_ADDRESS = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
export const ROBINHOOD_MAINNET_RPC =
  'https://bold-few-brook.robinhood-mainnet.quiknode.pro/5d9cddf65fe3876c5efd492aad1a7f6dc427e9b0';
export const ETHEREUM_MAINNET_CHAIN_ID = 1;
export const BSC_MAINNET_CHAIN_ID = 56;
export const ETHEREUM_MAINNET_RPC =
  'https://attentive-stylish-sea.ethereum-mainnet.quiknode.pro/012c604f3651335f70dd8e26a87321f35b352e46/';
export const BSC_MAINNET_RPC =
  'https://spring-yolo-fog.bsc.quiknode.pro/1225dcd53c42c07ad5e9dbed533bbfaed98a8929/';
const NATIVE_CURRENCY_ADDRESS = '0x0000000000000000000000000000000000000000';
const ROBINHOOD_ALLOWED_DESTINATIONS = [ROBINHOOD_USDG_ADDRESS, NATIVE_CURRENCY_ADDRESS];
const UINT256_MAX = (1n << 256n) - 1n;
const BRIDGE_ORIGIN_RPCS: Record<number, string> = {
  [ETHEREUM_MAINNET_CHAIN_ID]: ETHEREUM_MAINNET_RPC,
  [BSC_MAINNET_CHAIN_ID]: BSC_MAINNET_RPC,
  [ROBINHOOD_BRIDGE_CHAIN_ID]: ROBINHOOD_MAINNET_RPC,
};

export interface RelayTransactionData {
  from: string;
  to: string;
  data: string;
  value?: string;
  chainId?: number;
}

export interface RelayStepItem {
  status?: string;
  data?: RelayTransactionData;
  requestId?: string;
  check?: { endpoint?: string };
}

export interface RelayStep {
  id: string;
  action?: string;
  description?: string;
  items: RelayStepItem[];
}

export interface RelayQuote {
  steps: RelayStep[];
  details?: {
    currencyIn?: {
      currency?: { chainId?: number; address?: string; symbol?: string };
      amount?: string;
    };
    currencyOut?: {
      currency?: { chainId?: number; address?: string; symbol?: string };
      amount?: string;
      amountFormatted?: string;
      minimumAmount?: string;
    };
    timeEstimate?: number;
    totalImpact?: { percent?: string };
  };
  fees?: Record<string, unknown>;
}

export interface RelayQuoteExpectation {
  user: string;
  originChainId: number;
  originCurrency: string;
  originAmount: string;
  destinationChainId: number;
  destinationCurrency: string;
}

export type RelayExecutionPhase = 'preparing' | 'submitted' | 'confirmed';

export interface RelayExecutionProgress {
  stepId: string;
  itemIndex: number;
  phase: RelayExecutionPhase;
  txHash?: string;
}

function sameAddress(left?: string, right?: string) {
  return !!left && !!right && left.toLowerCase() === right.toLowerCase();
}

/** EIP-1193 交易数量必须使用 0x 前缀的十六进制格式。Relay 的 value 通常是十进制 wei。 */
function toRpcQuantity(value?: string) {
  const raw = value?.trim() || '0';
  if (!/^(?:0x[0-9a-fA-F]+|[0-9]+)$/.test(raw)) {
    throw new Error('Relay 返回了无效的交易金额');
  }

  const quantity = BigInt(raw);
  if (quantity > UINT256_MAX) {
    throw new Error('Relay 返回的交易金额超出 uint256 范围');
  }
  return `0x${quantity.toString(16)}`;
}

/** Relay 返回的是待签名交易，执行前必须再次验证固定目标和当前钱包。 */
export function assertRelayQuoteSafe(quote: RelayQuote, expected: RelayQuoteExpectation) {
  const input = quote.details?.currencyIn;
  const output = quote.details?.currencyOut?.currency;
  const nativeInputAmount = sameAddress(expected.originCurrency, NATIVE_CURRENCY_ADDRESS)
    ? BigInt(expected.originAmount)
    : undefined;

  if (
    output?.chainId !== expected.destinationChainId ||
    !sameAddress(output?.address, expected.destinationCurrency)
  ) {
    throw new Error('Relay 报价目标资产与所选路线不一致，已阻止执行');
  }

  if (expected.destinationChainId === ROBINHOOD_BRIDGE_CHAIN_ID) {
    // 桥入 Robinhood 时只接受官方 USDG 与原生币，避免落到同名的仿冒合约。
    const allowed = ROBINHOOD_ALLOWED_DESTINATIONS.some((address) =>
      sameAddress(expected.destinationCurrency, address),
    );
    if (!allowed) {
      throw new Error('Relay 报价目标不是 Robinhood 官方资产，已阻止执行');
    }
    if (
      output?.symbol?.toUpperCase() === 'USDG' &&
      !sameAddress(output.address, ROBINHOOD_USDG_ADDRESS)
    ) {
      throw new Error('Relay 报价目标不是 Robinhood 官方 USDG，已阻止执行');
    }
  }

  if (input?.currency?.chainId != null && input.currency.chainId !== expected.originChainId) {
    throw new Error('Relay 报价来源链与所选路线不一致，已阻止执行');
  }
  if (input?.currency?.address && !sameAddress(input.currency.address, expected.originCurrency)) {
    throw new Error('Relay 报价来源资产与所选路线不一致，已阻止执行');
  }
  if (input?.amount && input.amount !== expected.originAmount) {
    throw new Error('Relay 报价金额与请求不一致，已阻止执行');
  }

  for (const step of quote.steps || []) {
    for (const item of step.items || []) {
      if (!item.data) continue;
      if (!sameAddress(item.data.from, expected.user)) {
        throw new Error('Relay 交易发送方与当前钱包不一致，已阻止执行');
      }
      if (item.data.chainId != null && Number(item.data.chainId) !== expected.originChainId) {
        throw new Error('Relay 交易来源链与报价不一致，已阻止执行');
      }
      if (!item.data.to || !item.data.data) {
        throw new Error('Relay 返回了不完整的交易数据');
      }
      const transactionValue = BigInt(toRpcQuantity(item.data.value));
      if (nativeInputAmount != null && transactionValue > nativeInputAmount) {
        throw new Error('Relay 交易金额超过本次报价输入，已阻止执行');
      }
    }
  }
}

async function switchToChain(chainId: number) {
  if (!window.ethereum) throw new Error('未检测到 EVM 钱包');
  const chainIdHex = `0x${chainId.toString(16)}`;
  try {
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: chainIdHex }],
    });
  } catch (error: any) {
    const networks: Record<
      number,
      { chainName: string; rpcUrls: string[]; blockExplorerUrls: string[]; symbol: string }
    > = {
      1: {
        chainName: 'Ethereum',
        rpcUrls: [ETHEREUM_MAINNET_RPC],
        blockExplorerUrls: ['https://etherscan.io'],
        symbol: 'ETH',
      },
      56: {
        chainName: 'BNB Smart Chain',
        rpcUrls: [BSC_MAINNET_RPC],
        blockExplorerUrls: ['https://bscscan.com'],
        symbol: 'BNB',
      },
      11155111: {
        chainName: 'Ethereum Sepolia',
        rpcUrls: [
          'https://thrilling-intensive-dew.ethereum-sepolia.quiknode.pro/6b26040921a8be6333d8022b233eb0c1c3719784/',
        ],
        blockExplorerUrls: ['https://sepolia.etherscan.io'],
        symbol: 'ETH',
      },
      84532: {
        chainName: 'Base Sepolia',
        rpcUrls: ['https://sepolia.base.org'],
        blockExplorerUrls: ['https://sepolia.basescan.org'],
        symbol: 'ETH',
      },
      42161: {
        chainName: 'Arbitrum One',
        rpcUrls: ['https://arb1.arbitrum.io/rpc'],
        blockExplorerUrls: ['https://arbiscan.io'],
        symbol: 'ETH',
      },
      8453: {
        chainName: 'Base',
        rpcUrls: ['https://mainnet.base.org'],
        blockExplorerUrls: ['https://basescan.org'],
        symbol: 'ETH',
      },
      137: {
        chainName: 'Polygon',
        rpcUrls: ['https://polygon-rpc.com'],
        blockExplorerUrls: ['https://polygonscan.com'],
        symbol: 'POL',
      },
    };
    const network = networks[chainId];
    if (error?.code !== 4902 || !network) throw error;
    await window.ethereum.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: chainIdHex,
          chainName: network.chainName,
          nativeCurrency: { name: network.symbol, symbol: network.symbol, decimals: 18 },
          rpcUrls: network.rpcUrls,
          blockExplorerUrls: network.blockExplorerUrls,
        },
      ],
    });
  }
}

async function waitForReceipt(txHash: string, timeoutMs = 180000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const receipt = (await window.ethereum!.request({
      method: 'eth_getTransactionReceipt',
      params: [txHash],
    })) as { status?: string } | null;
    if (receipt) {
      if (receipt.status === '0x0') throw new Error(`源链交易失败：${txHash}`);
      return receipt;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`等待源链交易确认超时：${txHash}`);
}

export async function executeRelayQuote(
  quote: RelayQuote,
  expected: RelayQuoteExpectation,
  onProgress?: (progress: RelayExecutionProgress) => void | Promise<void>,
) {
  if (!window.ethereum) throw new Error('未检测到 EVM 钱包');
  assertRelayQuoteSafe(quote, expected);

  const txHashes: string[] = [];
  for (const step of quote.steps || []) {
    for (let itemIndex = 0; itemIndex < (step.items || []).length; itemIndex += 1) {
      const item = step.items[itemIndex];
      if (!item.data || item.status === 'complete') continue;

      const chainId = Number(item.data.chainId || expected.originChainId);
      await switchToChain(chainId);
      await onProgress?.({ stepId: step.id, itemIndex, phase: 'preparing' });

      const txHash = (await window.ethereum.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: expected.user,
            to: item.data.to,
            data: item.data.data,
            value: toRpcQuantity(item.data.value),
          },
        ],
      })) as string;
      txHashes.push(txHash);
      await onProgress?.({ stepId: step.id, itemIndex, phase: 'submitted', txHash });
      await waitForReceipt(txHash);
      await onProgress?.({ stepId: step.id, itemIndex, phase: 'confirmed', txHash });
    }
  }

  return txHashes;
}

export function getRelayStatusEndpoint(quote: RelayQuote) {
  for (const step of quote.steps || []) {
    for (const item of step.items || []) {
      if (item.check?.endpoint) return item.check.endpoint;
    }
  }
  return undefined;
}

function parseRpcQuantity(result?: string) {
  const raw = result?.trim();
  if (!raw || raw === '0x') return 0n;
  return BigInt(raw);
}

function formatRpcBalance(result: string, decimals: number) {
  const units = parseRpcQuantity(result);
  const base = 10n ** BigInt(decimals);
  const whole = units / base;
  const fraction = (units % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

async function jsonRpc(rpcUrl: string, method: string, params: unknown[]) {
  const response = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!response.ok) throw new Error('链上 RPC 余额查询失败');
  const payload = (await response.json()) as { result?: string; error?: { message?: string } };
  if (payload.error || payload.result == null) {
    throw new Error(payload.error?.message || '链上 RPC 未返回余额');
  }
  return payload.result;
}

async function robinhoodRpc(method: string, params: unknown[]) {
  return jsonRpc(ROBINHOOD_MAINNET_RPC, method, params);
}

export class InsufficientOriginBalanceError extends Error {
  readonly name = 'InsufficientOriginBalanceError';
  readonly required: string;
  readonly available: string;
  readonly symbol: string;
  readonly chainName: string;

  constructor(params: { required: string; available: string; symbol: string; chainName: string }) {
    super(
      `${params.chainName} 上 ${params.symbol} 余额不足：需要 ${params.required}，当前 ${params.available}`,
    );
    this.required = params.required;
    this.available = params.available;
    this.symbol = params.symbol;
    this.chainName = params.chainName;
  }
}

function originRpcUrl(chainId: number) {
  const rpcUrl = BRIDGE_ORIGIN_RPCS[chainId];
  if (!rpcUrl) throw new Error(`当前源链 ${chainId} 暂不支持报价前余额校验`);
  return rpcUrl;
}

async function getOriginTokenBalanceRaw(chainId: number, wallet: string, currency: string) {
  if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) throw new Error('无效的钱包地址');
  if (!/^0x[a-fA-F0-9]{40}$/.test(currency)) throw new Error('无效的代币地址');
  const rpcUrl = originRpcUrl(chainId);
  if (sameAddress(currency, NATIVE_CURRENCY_ADDRESS)) {
    return jsonRpc(rpcUrl, 'eth_getBalance', [wallet, 'latest']);
  }
  const calldata = `0x70a08231${wallet.slice(2).toLowerCase().padStart(64, '0')}`;
  return jsonRpc(rpcUrl, 'eth_call', [{ to: currency, data: calldata }, 'latest']);
}

/** 报价前独立读取源链代币余额，不足则阻止请求 Relay。 */
export async function assertSufficientOriginTokenBalance(params: {
  wallet: string;
  chainId: number;
  currency: string;
  amount: string;
  decimals: number;
  symbol: string;
  chainName: string;
}) {
  const required = BigInt(params.amount);
  const available = parseRpcQuantity(
    await getOriginTokenBalanceRaw(params.chainId, params.wallet, params.currency),
  );
  if (available >= required) return;
  throw new InsufficientOriginBalanceError({
    required: formatRpcBalance(`0x${required.toString(16)}`, params.decimals),
    available: formatRpcBalance(`0x${available.toString(16)}`, params.decimals),
    symbol: params.symbol,
    chainName: params.chainName,
  });
}

/** Relay 成功后独立读取 Robinhood 主网 USDG 余额，避免只信任路由状态。 */
export async function getRobinhoodUsdGBalance(address: string) {
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) throw new Error('无效的钱包地址');
  const calldata = `0x70a08231${address.slice(2).toLowerCase().padStart(64, '0')}`;
  const result = await robinhoodRpc('eth_call', [
    { to: ROBINHOOD_USDG_ADDRESS, data: calldata },
    'latest',
  ]);
  return formatRpcBalance(result, 6);
}

/** Relay 成功后独立读取 Robinhood 主网原生币余额。 */
export async function getRobinhoodNativeBalance(address: string) {
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) throw new Error('无效的钱包地址');
  const result = await robinhoodRpc('eth_getBalance', [address, 'latest']);
  return formatRpcBalance(result, 18);
}

/** 按目标资产读取 Robinhood 主网余额（官方 USDG 或原生币）。 */
export async function getRobinhoodDestinationBalance(address: string, currency: string) {
  if (sameAddress(currency, ROBINHOOD_USDG_ADDRESS)) return getRobinhoodUsdGBalance(address);
  if (sameAddress(currency, NATIVE_CURRENCY_ADDRESS)) return getRobinhoodNativeBalance(address);
  throw new Error('不支持的 Robinhood 资产余额查询');
}
