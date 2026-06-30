import type { PledgeHistoryItem, UserTransactionItem } from '@/types/api';
import type { TxHistory } from '@/types/launchpad';
import { formatRelativeTime } from '@/utils/projectMapper';

const TRADE_TX_TYPES = new Set(['buy', 'sell', 'node_buy', 'nodesubscribed', 'curve_buy', 'curve_sell']);
const PLEDGE_TX_TYPES = new Set([
  'pledge',
  'unpledge',
  'pledge_buy',
  'pledgecreated',
  'unpledged',
]);

export function normalizeTxType(txType: string): TxHistory['type'] {
  const normalized = txType.toLowerCase().replace(/[_\s-]/g, '');

  if (normalized.includes('unpledge')) return 'unpledge';
  if (normalized.includes('pledge')) return 'pledge';
  if (normalized.includes('node') && normalized.includes('buy')) return 'node_buy';
  if (normalized === 'nodesubscribed') return 'node_buy';
  if (normalized === 'sell' || normalized === 'curvesell') return 'sell';
  if (normalized === 'buy' || normalized === 'curvebuy') return 'buy';

  return 'buy';
}

export function isTradeTxType(txType: string) {
  const normalized = txType.toLowerCase().replace(/[_\s-]/g, '');
  return TRADE_TX_TYPES.has(normalized) || normalized === 'buy' || normalized === 'sell';
}

export function isPledgeTxType(txType: string) {
  const normalized = txType.toLowerCase().replace(/[_\s-]/g, '');
  return PLEDGE_TX_TYPES.has(normalized) || normalized.includes('pledge');
}

export function mapUserTransactionItem(
  item: UserTransactionItem,
  userAddress: string,
  lang: 'zh' | 'en' = 'zh',
): TxHistory {
  const type = normalizeTxType(item.txType);
  const amount = item.amountToken || item.amountStable || '0';

  return {
    id: `${item.txHash}-${item.txType}`,
    type,
    projectSymbol: item.tokenSymbol || item.projectAddress.slice(0, 8),
    amount,
    valueUsd: item.amountStable || '0',
    userAddress,
    status: 'success',
    timestamp: item.blockTime,
    txHash: item.txHash,
    summary: item.summary,
    timeLabel: formatRelativeTime(item.blockTime, lang),
  };
}

export function mapPledgeHistoryItem(
  item: PledgeHistoryItem,
  tokenSymbol: string,
  lang: 'zh' | 'en' = 'zh',
): TxHistory {
  const type = normalizeTxType(item.eventType);

  return {
    id: `${item.txHash}-${item.eventType}`,
    type,
    projectSymbol: tokenSymbol,
    amount: item.tokenAmount || '0',
    valueUsd: item.borrowedStable || item.userPayStable || item.unlockCostStable || '0',
    userAddress: item.address,
    status: 'success',
    timestamp: item.blockTime,
    txHash: item.txHash,
    summary: item.summary,
    timeLabel: formatRelativeTime(item.blockTime, lang),
  };
}
