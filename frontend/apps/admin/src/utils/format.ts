export function formatAmount(value?: string | number | null): string {
  if (value === null || value === undefined || value === '') return '-';

  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);

  const formatted = num.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });

  return `$${formatted}`;
}

export function formatDecimal(value?: string | number | null, fractionDigits = 5): string {
  if (value === null || value === undefined || value === '') return '-';

  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);

  return num.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: fractionDigits,
  });
}

/** 稳定币 / 价格 / 市值等金额字段 */
export const MONEY_DATA_INDEXES = new Set([
  'amount',
  'amountStable',
  'price',
  'currentPrice',
  'floorPrice',
  'graduationPrice',
  'curveCurrentPrice',
  'nodePriceStable',
  'nodeFundraiseStable',
  'circulatingMarketCap',
  'fdv',
  'volume24h',
  'volume30d',
  'rCashMigrated',
  'floorPool',
  'marketPool',
  'reserveCash',
  'availableReserve',
  'redeemableValue',
  'maxSafeFloor',
  'minSingleBuyStable',
  'totalFeePaid',
  'totalTaxPaid',
  'totalClaimedFees',
  'totalClaimedTaxes',
  'totalPlatformIncome',
  'claimableFeeStable',
  'claimableTaxStable',
  'claimableTotalStable',
  'creationFeeStable',
  'forwardedFeeStable',
  'forwardedTaxStable',
  'forwardedRevenueStable',
  'totalPlatformIncomeStable',
  'stableFees',
  'tokenFees',
]);
