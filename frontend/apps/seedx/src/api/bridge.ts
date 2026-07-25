import {
  ROBINHOOD_BRIDGE_CHAIN_ID,
  ROBINHOOD_USDG_ADDRESS,
  type RelayQuote,
} from '@packages/web3';
import axios from 'axios';

export const RELAY_API_ORIGIN = 'https://api.relay.link';

export const BRIDGE_SOURCE_TOKENS = {
  42161: {
    name: 'Arbitrum',
    tokens: {
      USDC: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
      USDT: '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
    },
  },
  8453: {
    name: 'Base',
    tokens: {
      USDC: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      USDT: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2',
    },
  },
  137: {
    name: 'Polygon',
    tokens: {
      USDC: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
      USDT: '0xc2132d05d31c914a87c6611c10748aeb04b58e8f',
    },
  },
} as const;

export type BridgeSourceChainId = keyof typeof BRIDGE_SOURCE_TOKENS;
export type BridgeSourceSymbol = 'USDC' | 'USDT';

export interface BridgeQuoteRequest {
  user: string;
  recipient: string;
  originChainId: BridgeSourceChainId;
  originCurrency: string;
  amount: string;
}

export async function fetchBridgeQuote(params: BridgeQuoteRequest) {
  const allowed = Object.values(BRIDGE_SOURCE_TOKENS[params.originChainId].tokens).some(
    (address) => address.toLowerCase() === params.originCurrency.toLowerCase(),
  );
  if (!allowed) throw new Error('不支持的来源链或稳定币');
  if (params.user.toLowerCase() !== params.recipient.toLowerCase()) {
    throw new Error('收款地址必须与当前钱包一致');
  }

  const { data } = await axios.post<RelayQuote>(
    `${RELAY_API_ORIGIN}/quote/v2`,
    {
      ...params,
      destinationChainId: ROBINHOOD_BRIDGE_CHAIN_ID,
      destinationCurrency: ROBINHOOD_USDG_ADDRESS,
      tradeType: 'EXACT_INPUT',
    },
    { timeout: 30000, withCredentials: false },
  );
  return data;
}

export async function fetchBridgeStatus(endpoint: string) {
  const url = new URL(endpoint, RELAY_API_ORIGIN);
  if (url.protocol !== 'https:' || url.origin !== RELAY_API_ORIGIN) {
    throw new Error('Relay 状态查询地址不可信');
  }
  const { data } = await axios.get<Record<string, unknown>>(url.href, {
    timeout: 30000,
    withCredentials: false,
  });
  return data;
}

export function normalizeBridgeStatus(payload: Record<string, unknown>) {
  const raw = String(payload.status || payload.state || 'processing').toLowerCase();
  if (/success|complete|completed/.test(raw)) return 'success';
  if (/refund|refunded/.test(raw)) return 'refunded';
  if (/fail|failed|error/.test(raw)) return 'failed';
  if (/deposit|source.*confirm/.test(raw)) return 'source_confirmed';
  return 'processing';
}

export async function waitForBridgeStatus(
  endpoint: string,
  onStatus?: (status: string, payload: Record<string, unknown>) => void,
  timeoutMs = 600000,
) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const payload = await fetchBridgeStatus(endpoint);
    const status = normalizeBridgeStatus(payload);
    onStatus?.(status, payload);
    if (status === 'success' || status === 'refunded' || status === 'failed') {
      return { status, payload };
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  throw new Error('Relay 状态查询超时，请稍后使用交易哈希继续查询');
}
