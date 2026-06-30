import type { TxStatusResult } from '@/types/api';

import { request } from '../utils';

export async function fetchTxStatus(txHash: string) {
  const res = await request<TxStatusResult>({
    url: `/api/transactions/${txHash}/status`,
    method: 'get',
  });
  return res.data;
}

export async function waitForTxIndexed(
  txHash: string,
  options: { intervalMs?: number; timeoutMs?: number } = {},
) {
  const intervalMs = options.intervalMs ?? 3000;
  const timeoutMs = options.timeoutMs ?? 120000;
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const status = await fetchTxStatus(txHash);

    if (
      status.receiptStatus === 'failed' ||
      status.receiptStatus === 'reverted' ||
      status.status === 'reverted' ||
      status.status === 'failed'
    ) {
      throw new Error(status.failureReason || status.error || 'Transaction reverted on chain');
    }

    if (
      status.indexed ||
      status.status === 'indexed' ||
      status.status === 'confirmed_no_indexed_events'
    ) {
      return status;
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error('Transaction indexing timeout');
}
