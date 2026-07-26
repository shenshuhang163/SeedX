import type { RelayQuote } from '@packages/web3';

import { request } from '../utils';

export interface BridgeRoute {
  originChainId: number;
  originChainName: string;
  originCurrency: string;
  originSymbol: string;
  originDecimals: number;
  destinationChainId: number;
  destinationChainName: string;
  destinationCurrency: string;
  destinationSymbol: string;
  destinationDecimals: number;
}

export interface BridgeConfig {
  enabled: boolean;
  disabledReason: string;
  mode: string;
  slippageBps: number;
  routes: BridgeRoute[];
}

export interface BridgeQuoteRequest {
  recipient: string;
  originChainId: number;
  originCurrency: string;
  destinationChainId: number;
  destinationCurrency: string;
  amount: string;
}

export interface BridgeQuoteResponse extends BridgeQuoteRequest {
  orderId: string;
  relayRequestId?: string;
  statusEndpointPresent?: boolean;
  quote: RelayQuote;
  createdAt?: string;
}

export interface BridgeOrder {
  orderId: string;
  status: string;
  sourceTxHash?: string;
  destinationTxHash?: string;
  originChainId?: number;
  destinationChainId?: number;
  originCurrency?: string;
  destinationCurrency?: string;
  amount?: string;
  recipient?: string;
  updatedAt?: string;
  lastStatusAt?: string;
}

export interface BridgeStatusResponse {
  order: BridgeOrder;
  relay?: Record<string, unknown>;
}

export interface BridgeTransactionReport {
  sourceTxHash?: string;
  destinationTxHash?: string;
}

export type NormalizedBridgeStatus =
  | 'waiting_for_approval'
  | 'waiting_for_deposit'
  | 'source_confirmed'
  | 'processing'
  | 'success'
  | 'refunded'
  | 'failed';

export function bridgeRouteKey(route: BridgeRoute) {
  return [
    route.originChainId,
    route.originCurrency.toLowerCase(),
    route.destinationChainId,
    route.destinationCurrency.toLowerCase(),
  ].join(':');
}

export async function fetchBridgeConfig() {
  const res = await request<BridgeConfig>({
    url: '/api/bridge/config',
    method: 'get',
  });
  return res.data;
}

export async function fetchBridgeQuote(params: BridgeQuoteRequest) {
  const res = await request<BridgeQuoteResponse>({
    url: '/api/bridge/quote',
    method: 'post',
    data: params,
  });
  return res.data;
}

export async function fetchBridgeStatus(orderId: string, signal?: AbortSignal) {
  const res = await request<BridgeStatusResponse>({
    url: `/api/bridge/status/${encodeURIComponent(orderId)}`,
    method: 'get',
    showError: false,
    signal,
  });
  return res.data;
}

export async function recordBridgeTransactions(orderId: string, report: BridgeTransactionReport) {
  const res = await request<BridgeOrder>({
    url: `/api/bridge/orders/${encodeURIComponent(orderId)}/transactions`,
    method: 'post',
    data: report,
  });
  return res.data;
}

export function normalizeBridgeStatus(payload: BridgeStatusResponse): NormalizedBridgeStatus {
  const raw = String(
    payload.order?.status || payload.relay?.status || payload.relay?.state || 'processing',
  )
    .trim()
    .toLowerCase();
  switch (raw) {
    case 'success':
    case 'complete':
    case 'completed':
      return 'success';
    case 'refund':
    case 'refunded':
      return 'refunded';
    case 'failure':
    case 'failed':
    case 'error':
      return 'failed';
    case 'waiting_for_approval':
      return 'waiting_for_approval';
    case 'waiting':
    case 'waiting_for_deposit':
      return 'waiting_for_deposit';
    case 'depositing':
    case 'received':
    case 'source_confirmed':
      return 'source_confirmed';
    default:
      return 'processing';
  }
}

function wait(delayMs: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timeout);
      reject(new DOMException('Bridge status polling aborted', 'AbortError'));
    };
    const timeout = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function waitForBridgeStatus(
  orderId: string,
  onStatus?: (status: NormalizedBridgeStatus, payload: BridgeStatusResponse) => void,
  timeoutMs = 600000,
  signal?: AbortSignal,
) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (signal?.aborted) throw new DOMException('Bridge status polling aborted', 'AbortError');
    let payload: BridgeStatusResponse;
    try {
      payload = await fetchBridgeStatus(orderId, signal);
    } catch (error) {
      if (signal?.aborted) {
        throw new DOMException('Bridge status polling aborted', 'AbortError');
      }
      throw error;
    }
    if (signal?.aborted) throw new DOMException('Bridge status polling aborted', 'AbortError');
    const status = normalizeBridgeStatus(payload);
    onStatus?.(status, payload);
    if (status === 'success' || status === 'refunded' || status === 'failed') {
      return { status, payload };
    }
    await wait(5000, signal);
  }
  throw new Error('Relay 状态查询超时，请稍后从最近订单继续查询');
}
