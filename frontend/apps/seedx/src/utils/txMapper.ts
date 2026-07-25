import type { PledgeHistoryItem, UserTransactionItem } from '@/types/api';
import type { TxHistory } from '@/types/launchpad';
import { formatRelativeTime } from '@/utils/projectMapper';

const TRADE_TX_TYPES = new Set([
  'buy',
  'sell',
  'node_buy',
  'nodesubscribed',
  'subscribe_node',
  'curve_buy',
  'curve_sell',
]);
const PLEDGE_TX_TYPES = new Set([
  'pledge',
  'unpledge',
  'pledge_buy',
  'pledgecreated',
  'unpledged',
]);

function normalizeTxTypeKey(txType: string) {
  return txType.toLowerCase().replace(/[_\s-]/g, '');
}

export function normalizeTxType(txType: string): TxHistory['type'] {
  const normalized = normalizeTxTypeKey(txType);

  if (normalized.includes('unpledge')) return 'unpledge';
  if (normalized.includes('pledge')) return 'pledge';
  if (normalized.includes('node') && normalized.includes('buy')) return 'node_buy';
  if (normalized === 'nodesubscribed' || normalized === 'subscribenode') return 'node_buy';
  if (normalized === 'sell' || normalized === 'curvesell') return 'sell';
  if (normalized === 'buy' || normalized === 'curvebuy') return 'buy';

  return 'buy';
}

export function isTradeTxType(txType: string) {
  const normalized = normalizeTxTypeKey(txType);
  return TRADE_TX_TYPES.has(normalized) || normalized === 'buy' || normalized === 'sell';
}

export function isPledgeTxType(txType: string) {
  const normalized = normalizeTxTypeKey(txType);
  return PLEDGE_TX_TYPES.has(normalized) || normalized.includes('pledge');
}

/** 文档约定：amountToken/amountStable 为非负字符串，方向由 txType 决定。 */
export function getTxAmountSign(
  type: TxHistory['type'],
  field: 'token' | 'stable',
): '+' | '-' | '' {
  switch (type) {
    case 'buy':
      return field === 'token' ? '+' : '-';
    case 'sell':
      return field === 'token' ? '-' : '+';
    case 'pledge':
      return field === 'token' ? '+' : '-';
    case 'unpledge':
      return field === 'token' ? '+' : '-';
    case 'node_buy':
    case 'node':
      return field === 'token' ? '' : '-';
    default:
      return field === 'token' ? '+' : '-';
  }
}

function formatHistoryAmount(value: string | undefined): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return value || '0';
  if (num >= 1000) return num.toLocaleString(undefined, { maximumFractionDigits: 4 });
  return num.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

function normalizeEventType(eventType: string) {
  return eventType.toLowerCase().replace(/[_\s-]/g, '');
}

export function formatPledgeHistorySummary(
  item: PledgeHistoryItem,
  tokenSymbol: string,
  stableSymbol: string,
  lang: 'zh' | 'en' = 'zh',
): string {
  const symbol = tokenSymbol || 'TOKEN';
  const stable = stableSymbol || 'USDT';
  const pledged = formatHistoryAmount(item.tokenAmount);
  const eventType = normalizeEventType(item.eventType);

  if (eventType === 'unpledged' || eventType.includes('unpledge')) {
    const repay = formatHistoryAmount(item.unlockCostStable);
    return lang === 'zh'
      ? `解除质押 ${pledged} ${symbol}\n偿还 ${repay} ${stable}`
      : `Unpledged ${pledged} ${symbol}\nRepaid ${repay} ${stable}`;
  }

  const bought = formatHistoryAmount(item.boughtToken);
  const userPay = formatHistoryAmount(item.userPayStable);
  const borrowed = formatHistoryAmount(item.borrowedStable);

  return lang === 'zh'
    ? `质押 ${pledged} ${symbol}\n新购 ${bought} ${symbol}\n自付 ${userPay} ${stable}，地板借款 ${borrowed} ${stable}`
    : `Pledged ${pledged} ${symbol}\nBought ${bought} ${symbol}\nPaid ${userPay} ${stable}, floor borrow ${borrowed} ${stable}`;
}

function formatUserPledgeTransactionSummary(
  item: UserTransactionItem,
  stableSymbol: string,
  lang: 'zh' | 'en',
): string {
  const symbol = item.tokenSymbol || 'TOKEN';
  const stable = stableSymbol || 'USDT';
  const normalized = normalizeTxTypeKey(item.txType);

  if (normalized.includes('unpledge')) {
    const unlocked = formatHistoryAmount(item.amountToken);
    const repaid = formatHistoryAmount(item.amountStable);
    return lang === 'zh'
      ? `解除质押 ${unlocked} ${symbol}\n偿还 ${repaid} ${stable}`
      : `Unpledged ${unlocked} ${symbol}\nRepaid ${repaid} ${stable}`;
  }

  const bought = formatHistoryAmount(item.amountToken);
  const paid = formatHistoryAmount(item.amountStable);
  return lang === 'zh'
    ? `新购 ${bought} ${symbol}\n自付 ${paid} ${stable}\n（质押抵押数量见质押流水）`
    : `Bought ${bought} ${symbol}\nPaid ${paid} ${stable}\n(Collateral amount: see pledge history)`;
}

export function mapUserTransactionItem(
  item: UserTransactionItem,
  userAddress: string,
  lang: 'zh' | 'en' = 'zh',
  stableSymbol = 'USDT',
): TxHistory {
  const type = normalizeTxType(item.txType);
  const normalized = normalizeTxTypeKey(item.txType);
  const isPledgeAction = normalized.includes('pledge');

  let amount = item.amountToken || '0';
  let valueUsd = item.amountStable || '0';

  if (type === 'node_buy' || type === 'node') {
    amount = item.amountToken || '0';
    valueUsd = item.amountStable || '0';
  }

  const summary = isPledgeAction
    ? formatUserPledgeTransactionSummary(item, stableSymbol, lang)
    : item.summary || undefined;

  return {
    id: `${item.txHash}-${item.txType}`,
    type,
    projectSymbol: item.tokenSymbol || item.projectAddress.slice(0, 8),
    amount,
    valueUsd,
    userAddress,
    status: 'success',
    timestamp: item.blockTime,
    txHash: item.txHash,
    summary,
    timeLabel: formatRelativeTime(item.blockTime, lang),
  };
}

export function mapPledgeHistoryItem(
  item: PledgeHistoryItem,
  tokenSymbol: string,
  lang: 'zh' | 'en' = 'zh',
  stableSymbol = 'USDT',
): TxHistory {
  const type = normalizeTxType(item.eventType);
  const eventType = normalizeEventType(item.eventType);
  const isUnpledge = eventType === 'unpledged' || eventType.includes('unpledge');

  return {
    id: `${item.txHash}-${item.eventType}`,
    type,
    projectSymbol: tokenSymbol,
    amount: item.tokenAmount || '0',
    valueUsd: isUnpledge ? item.unlockCostStable || '0' : item.userPayStable || '0',
    userAddress: item.address,
    status: 'success',
    timestamp: item.blockTime,
    txHash: item.txHash,
    summary:
      item.summary?.trim() ||
      formatPledgeHistorySummary(item, tokenSymbol, stableSymbol, lang),
    timeLabel: formatRelativeTime(item.blockTime, lang),
  };
}
