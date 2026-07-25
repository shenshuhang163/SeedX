export const ROBINHOOD_BRIDGE_CHAIN_ID = 4663;
export const ROBINHOOD_USDG_ADDRESS = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
export const ROBINHOOD_MAINNET_RPC = 'https://rpc.chain.robinhood.com';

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
    currencyIn?: { currency?: { chainId?: number; address?: string; symbol?: string }; amount?: string };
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

function sameAddress(left?: string, right?: string) {
  return !!left && !!right && left.toLowerCase() === right.toLowerCase();
}

/** Relay 返回的是待签名交易，执行前必须再次验证固定目标和当前钱包。 */
export function assertRelayQuoteSafe(
  quote: RelayQuote,
  expected: { user: string; originChainId: number },
) {
  const output = quote.details?.currencyOut?.currency;
  if (
    output?.chainId !== ROBINHOOD_BRIDGE_CHAIN_ID ||
    !sameAddress(output.address, ROBINHOOD_USDG_ADDRESS)
  ) {
    throw new Error('Relay 报价目标不是 Robinhood 官方 USDG，已阻止执行');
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
  expected: { user: string; originChainId: number },
  onProgress?: (progress: { stepId: string; itemIndex: number; txHash?: string }) => void,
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
      onProgress?.({ stepId: step.id, itemIndex });

      const txHash = (await window.ethereum.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: expected.user,
            to: item.data.to,
            data: item.data.data,
            value: item.data.value || '0x0',
          },
        ],
      })) as string;
      txHashes.push(txHash);
      onProgress?.({ stepId: step.id, itemIndex, txHash });
      await waitForReceipt(txHash);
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

/** Relay 成功后独立读取 Robinhood 主网余额，避免只信任路由状态。 */
export async function getRobinhoodUsdGBalance(address: string) {
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) throw new Error('无效的钱包地址');
  const calldata = `0x70a08231${address.slice(2).toLowerCase().padStart(64, '0')}`;
  const response = await fetch(ROBINHOOD_MAINNET_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_call',
      params: [{ to: ROBINHOOD_USDG_ADDRESS, data: calldata }, 'latest'],
    }),
  });
  if (!response.ok) throw new Error('Robinhood RPC 余额查询失败');
  const payload = (await response.json()) as { result?: string; error?: { message?: string } };
  if (!payload.result) throw new Error(payload.error?.message || 'Robinhood RPC 未返回 USDG 余额');
  const units = BigInt(payload.result);
  const whole = units / 1_000_000n;
  const fraction = (units % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}
