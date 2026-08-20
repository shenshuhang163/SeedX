import type { GovernanceProposalItem, ProjectDetail, ProjectFees } from '@/types/api';
import type { Proposal } from '@/types/launchpad';

export interface GovernanceParamOption {
  id: number;
  key: string;
  labelZh: string;
  labelEn: string;
  unit: 'ppm' | 'bps';
  minChangeUnit: number;
  hintZh: string;
  hintEn: string;
  category: 'fee_rate' | 'fee_split' | 'mechanism';
}

const PARAM_HARD_CAPS: Record<number, number> = {
  1: 50_000,
  2: 50_000,
  3: 300_000,
  4: 10_000,
  5: 2_500,
  6: 2_500,
  7: 10_000,
  8: 2_500,
  9: 2_500,
  10: 10_000,
  11: 10_000,
  12: 2_000,
};

export interface GovernanceValidationResult {
  ok: boolean;
  messageZh?: string;
  messageEn?: string;
}

function fail(messageZh: string, messageEn: string): GovernanceValidationResult {
  return { ok: false, messageZh, messageEn };
}

export const GOVERNANCE_PARAMS: GovernanceParamOption[] = [
  {
    id: 1,
    key: 'buy_fee_rate',
    labelZh: '买入手续费率',
    labelEn: 'Buy Fee Rate',
    unit: 'ppm',
    minChangeUnit: 100,
    hintZh: '百分比，上限 5.00%，最小改动 0.01%',
    hintEn: 'Percent, max 5.00%, min step 0.01%',
    category: 'fee_rate',
  },
  {
    id: 2,
    key: 'sell_fee_rate',
    labelZh: '卖出手续费率',
    labelEn: 'Sell Fee Rate',
    unit: 'ppm',
    minChangeUnit: 100,
    hintZh: '百分比，上限 5.00%，最小改动 0.01%',
    hintEn: 'Percent, max 5.00%, min step 0.01%',
    category: 'fee_rate',
  },
  {
    id: 3,
    key: 'profit_tax_rate',
    labelZh: '利润税率',
    labelEn: 'Profit Tax Rate',
    unit: 'ppm',
    minChangeUnit: 100,
    hintZh: '百分比，上限 30.00%，最小改动 0.01%',
    hintEn: 'Percent, max 30.00%, min step 0.01%',
    category: 'fee_rate',
  },
  {
    id: 4,
    key: 'fee_floor_bps',
    labelZh: '手续费地板分配',
    labelEn: 'Fee Floor Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '百分比，50.00%–100.00%，最小改动 0.01%',
    hintEn: 'Percent, 50.00%–100.00%, min step 0.01%',
    category: 'fee_split',
  },
  {
    id: 5,
    key: 'fee_issuer_bps',
    labelZh: '发起人手续费分配',
    labelEn: 'Fee Issuer Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '百分比，上限 25.00%，最小改动 0.01%',
    hintEn: 'Percent, max 25.00%, min step 0.01%',
    category: 'fee_split',
  },
  {
    id: 6,
    key: 'fee_platform_bps',
    labelZh: '平台手续费分配',
    labelEn: 'Fee Platform Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '百分比，上限 25.00%，最小改动 0.01%',
    hintEn: 'Percent, max 25.00%, min step 0.01%',
    category: 'fee_split',
  },
  {
    id: 7,
    key: 'tax_floor_bps',
    labelZh: '盈利税地板分配',
    labelEn: 'Tax Floor Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '百分比，50.00%–100.00%，最小改动 0.01%',
    hintEn: 'Percent, 50.00%–100.00%, min step 0.01%',
    category: 'fee_split',
  },
  {
    id: 8,
    key: 'tax_issuer_bps',
    labelZh: '发起人盈利税分配',
    labelEn: 'Tax Issuer Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '百分比，上限 25.00%，最小改动 0.01%',
    hintEn: 'Percent, max 25.00%, min step 0.01%',
    category: 'fee_split',
  },
  {
    id: 9,
    key: 'tax_platform_bps',
    labelZh: '平台盈利税分配',
    labelEn: 'Tax Platform Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '百分比，上限 25.00%，最小改动 0.01%',
    hintEn: 'Percent, max 25.00%, min step 0.01%',
    category: 'fee_split',
  },
  {
    id: 10,
    key: 'lp_fee_creator_bps',
    labelZh: '毕业后 LP 发起人分配',
    labelEn: 'Graduated LP Creator Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '百分比，发起人与平台合计不低于 10.00%，最小改动 0.01%',
    hintEn: 'Percent; creator + platform must be at least 10.00%, min step 0.01%',
    category: 'fee_split',
  },
  {
    id: 11,
    key: 'lp_fee_platform_bps',
    labelZh: '毕业后 LP 平台分配',
    labelEn: 'Graduated LP Platform Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '百分比，发起人与平台合计不低于 10.00%，最小改动 0.01%',
    hintEn: 'Percent; creator + platform must be at least 10.00%, min step 0.01%',
    category: 'fee_split',
  },
  {
    id: 12,
    key: 'ratchet_threshold_bps',
    labelZh: '地板棘轮步长',
    labelEn: 'Floor Ratchet Step',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '地板每次上调所需的最小涨幅，范围 1.00%–20.00%，最小改动 0.01%',
    hintEn: 'Minimum rise required before the floor ratchets, 1.00%-20.00%, min step 0.01%',
    category: 'mechanism',
  },
];

const ACTION_PARAM_MAP: Record<string, number> = {
  buy_fee_rate: 1,
  sell_fee_rate: 2,
  profit_tax_rate: 3,
  fee_floor_bps: 4,
  fee_issuer_bps: 5,
  fee_platform_bps: 6,
  tax_floor_bps: 7,
  tax_issuer_bps: 8,
  tax_platform_bps: 9,
  lp_fee_creator_bps: 10,
  lp_fee_platform_bps: 11,
  set_buy_fee_rate: 1,
  set_sell_fee_rate: 2,
  set_profit_tax_rate: 3,
  set_fee_floor_bps: 4,
  set_fee_issuer_bps: 5,
  set_fee_platform_bps: 6,
  set_tax_floor_bps: 7,
  set_tax_issuer_bps: 8,
  set_tax_platform_bps: 9,
  set_lp_fee_creator_bps: 10,
  set_lp_fee_platform_bps: 11,
  ratchet_threshold_bps: 12,
  set_ratchet_threshold_bps: 12,
};

export function getParamOption(paramId?: number) {
  if (!paramId) return undefined;
  return GOVERNANCE_PARAMS.find((item) => item.id === paramId);
}

/** API detail 返回小数比例（0.02 = 2%），链上/治理使用 ppm（20000 = 2%）。 */
function detailFeeRateToPpm(value?: string): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 1_000_000);
}

export function getCurrentParamValue(
  detail: ProjectDetail,
  fees?: ProjectFees,
  paramId?: number,
): number | undefined {
  if (!paramId) return undefined;

  switch (paramId) {
    case 1:
      if (fees?.buyFeeRatePpm !== undefined) return Number(fees.buyFeeRatePpm);
      return detailFeeRateToPpm(detail.buyFeeRate);
    case 2:
      if (fees?.sellFeeRatePpm !== undefined) return Number(fees.sellFeeRatePpm);
      return detailFeeRateToPpm(detail.sellFeeRate);
    case 3:
      if (fees?.profitTaxRatePpm !== undefined) return Number(fees.profitTaxRatePpm);
      return detailFeeRateToPpm(detail.profitTaxRate);
    case 4:
      return fees?.feeFloorBps;
    case 5:
      return fees?.feeIssuerBps;
    case 6:
      return fees?.feePlatformBps;
    case 7:
      if (fees?.taxFloorBps !== undefined) return Number(fees.taxFloorBps);
      return detail.onChainState?.taxFloorBps ? Number(detail.onChainState.taxFloorBps) : undefined;
    case 8:
      if (fees?.taxIssuerBps !== undefined) return Number(fees.taxIssuerBps);
      return detail.onChainState?.taxIssuerBps
        ? Number(detail.onChainState.taxIssuerBps)
        : undefined;
    case 9:
      if (fees?.taxPlatformBps !== undefined) return Number(fees.taxPlatformBps);
      return detail.onChainState?.taxPlatformBps
        ? Number(detail.onChainState.taxPlatformBps)
        : undefined;
    case 10:
      return fees?.lpFeeCreatorBps;
    case 11:
      return fees?.lpFeePlatformBps;
    case 12:
      return detail.onChainState?.ratchetThresholdBps
        ? Number(detail.onChainState.ratchetThresholdBps)
        : undefined;
    default:
      return undefined;
  }
}

export function getMaxAdjustmentDelta(paramId: number, current = 0): number {
  const hardCap = PARAM_HARD_CAPS[paramId];
  if (!hardCap) return 0;
  return current === 0 ? hardCap / 100 : Math.floor(current * 0.2);
}

export function getMinChangeUnit(paramId: number): number {
  return getParamOption(paramId)?.minChangeUnit ?? 1;
}

/** 链上原始值（ppm/bps）→ 百分比，保留 2 位小数 */
export function paramRawToPct(paramId: number, raw: number): number {
  const option = getParamOption(paramId);
  if (!option || !Number.isFinite(raw)) return 0;
  if (option.unit === 'ppm') return Number((raw / 10_000).toFixed(2));
  return Number((raw / 100).toFixed(2));
}

/** 百分比 → 链上原始值（ppm/bps） */
export function paramPctToRaw(paramId: number, pct: number): number {
  const option = getParamOption(paramId);
  if (!option || !Number.isFinite(pct)) return 0;
  if (option.unit === 'ppm') return Math.round(Math.max(0, pct) * 10_000);
  return Math.round(Math.max(0, pct) * 100);
}

/** 最小改动单位对应的百分比步长（均为 0.01%） */
export function getMinChangePct(paramId: number): number {
  return paramRawToPct(paramId, getMinChangeUnit(paramId));
}

export function validateGovernanceParamValue(
  paramId: number,
  newValue: number,
): GovernanceValidationResult {
  if (!Number.isFinite(newValue) || newValue < 0) {
    return fail('新参数值无效', 'Invalid new value');
  }

  if (paramId === 1 || paramId === 2) {
    if (newValue > 50_000) {
      return fail('买入/卖出手续费率上限为 5.00%', 'Buy/sell fee rate max is 5.00%');
    }
  } else if (paramId === 3) {
    if (newValue > 300_000) {
      return fail('利润税率上限为 30.00%', 'Profit tax rate max is 30.00%');
    }
  } else if (paramId === 4) {
    if (newValue < 5_000 || newValue > 10_000) {
      return fail(
        '手续费地板分配须在 50.00%–100.00% 之间',
        'Fee floor share must be between 50.00% and 100.00%',
      );
    }
  } else if (paramId === 5 || paramId === 6) {
    if (newValue > 2_500) {
      return fail(
        '发起人/平台手续费分配上限为 25.00%',
        'Issuer/platform fee share max is 25.00%',
      );
    }
  } else if (paramId === 7) {
    if (newValue < 5_000 || newValue > 10_000) {
      return fail(
        '盈利税地板分配须在 50.00%–100.00% 之间',
        'Tax floor share must be between 50.00% and 100.00%',
      );
    }
  } else if (paramId === 8 || paramId === 9) {
    if (newValue > 2_500) {
      return fail(
        '发起人/平台盈利税分配上限为 25.00%',
        'Issuer/platform tax share max is 25.00%',
      );
    }
  } else if (paramId === 10 || paramId === 11) {
    if (newValue > 10_000) {
      return fail('毕业后 LP 分配不能超过 100.00%', 'Graduated LP share max is 100.00%');
    }
  } else if (paramId === 12) {
    if (newValue < 100 || newValue > 2_000) {
      return fail(
        '地板棘轮步长须在 1.00%–20.00% 之间',
        'Floor ratchet step must be between 1.00% and 20.00%',
      );
    }
  } else {
    return fail('无效参数 ID', 'Invalid parameter id');
  }

  return { ok: true };
}

export function validateGovernanceAdjustment(
  paramId: number,
  newValue: number,
  current = 0,
): GovernanceValidationResult {
  const paramCheck = validateGovernanceParamValue(paramId, newValue);
  if (!paramCheck.ok) return paramCheck;

  const maxChange = getMaxAdjustmentDelta(paramId, current);
  const diff = Math.abs(newValue - current);
  if (diff > maxChange) {
    const maxChangePct = paramRawToPct(paramId, maxChange).toFixed(2);
    const currentPct = paramRawToPct(paramId, current).toFixed(2);
    return fail(
      `调整幅度不能超过 ${maxChangePct}%（当前值 ${currentPct}%，单次最多 ±20%）`,
      `Adjustment exceeds ${maxChangePct}% (current ${currentPct}%, max ±20% per proposal)`,
    );
  }

  return { ok: true };
}

export function validateGovernanceProposalInput(
  paramId: number,
  newValueRaw: string,
  detail: ProjectDetail,
  fees?: ProjectFees,
): GovernanceValidationResult {
  const newValue = Number(newValueRaw);
  const current = getCurrentParamValue(detail, fees, paramId) ?? 0;
  const baseCheck = validateGovernanceAdjustment(paramId, newValue, current);
  if (!baseCheck.ok) return baseCheck;

  if (paramId === 10 && newValue + (fees?.lpFeePlatformBps ?? 0) < 1_000) {
    return fail(
      '毕业后 LP 发起人与平台分配合计不得低于 10.00%',
      'Graduated LP creator + platform share must be at least 10.00%',
    );
  }

  if (paramId === 11 && newValue + (fees?.lpFeeCreatorBps ?? 0) < 1_000) {
    return fail(
      '毕业后 LP 发起人与平台分配合计不得低于 10.00%',
      'Graduated LP creator + platform share must be at least 10.00%',
    );
  }

  return { ok: true };
}

export function parseActionToParamId(action?: string): number | undefined {
  if (!action) return undefined;

  const normalized = action.trim().toLowerCase();
  if (ACTION_PARAM_MAP[normalized]) return ACTION_PARAM_MAP[normalized];

  const paramMatch = normalized.match(/param[_-]?(\d+)/);
  if (paramMatch) return Number(paramMatch[1]);

  const numeric = Number(normalized);
  // 上界跟随 GOVERNANCE_PARAMS，新增参数时无需再改这里
  const maxParamId = GOVERNANCE_PARAMS.reduce((max, item) => Math.max(max, item.id), 0);
  if (Number.isFinite(numeric) && numeric >= 1 && numeric <= maxParamId) return numeric;

  return undefined;
}

export function parseMetadataValue(metadataUri?: string): {
  paramId?: number;
  newValue?: string;
  title?: string;
  description?: string;
} {
  if (!metadataUri) return {};

  try {
    const parsed = JSON.parse(metadataUri) as Record<string, unknown>;
    return {
      paramId:
        typeof parsed.paramId === 'number'
          ? parsed.paramId
          : parseActionToParamId(String(parsed.action || parsed.paramKey || '')),
      newValue:
        parsed.newValue !== undefined
          ? String(parsed.newValue)
          : parsed.value !== undefined
            ? String(parsed.value)
            : undefined,
      title: typeof parsed.title === 'string' ? parsed.title : undefined,
      description: typeof parsed.description === 'string' ? parsed.description : undefined,
    };
  } catch {
    return {};
  }
}

export function mapProposalStatus(status?: string): Proposal['status'] {
  const normalized = (status || 'active').toLowerCase();
  if (['active', 'voting', 'open', 'pending'].includes(normalized)) return 'active';
  if (['pending_tally', 'pending-tally', 'awaiting_tally', 'awaiting-tally'].includes(normalized)) {
    return 'pending_tally';
  }
  if (['queued', 'tallied', 'passed', 'succeeded'].includes(normalized)) return 'passed';
  if (['executed', 'completed'].includes(normalized)) return 'executed';
  if (['defeated', 'failed', 'rejected', 'cancelled'].includes(normalized)) return 'rejected';
  return 'active';
}

export function formatParamValue(
  paramId: number | undefined,
  value: string | undefined,
  _lang: 'zh' | 'en' = 'zh',
) {
  if (!value) return '-';
  const option = getParamOption(paramId);
  if (!option) return value;

  const num = Number(value);
  if (!Number.isFinite(num)) return value;

  return `${paramRawToPct(option.id, num).toFixed(2)}%`;
}

export function parseGovernanceAmount(value?: string | number | null): number {
  if (value === undefined || value === null || value === '') return 0;
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

export function formatGovernanceAmount(value?: string | number | null): string {
  const num = parseGovernanceAmount(value);
  if (num === 0) return '0';
  if (Number.isInteger(num) || num >= 1_000) {
    return Math.round(num).toLocaleString();
  }
  return num.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function formatGovernanceVotesDisplay(
  display?: string | null,
  raw?: string | number | null,
  lang: 'zh' | 'en' = 'zh',
): string {
  const trimmed = display?.trim();
  if (trimmed) return trimmed;

  const amount = formatGovernanceAmount(raw);
  if (lang === 'zh') return `${amount}票`;
  const count = parseGovernanceAmount(raw);
  return count === 1 ? '1 vote' : `${amount} votes`;
}

export function formatVotingPowerDisplay(
  display?: string | null,
  raw?: string | number | null,
  lang: 'zh' | 'en' = 'zh',
): string {
  const trimmed = display?.trim();
  if (trimmed) return trimmed;
  return formatGovernanceVotesDisplay(undefined, raw, lang);
}

export function isUnknownGovernanceAction(action?: string): boolean {
  const normalized = (action || '').trim().toLowerCase();
  return !normalized || normalized === 'unknown';
}

export function formatGovernancePassThreshold() {
  return '51%';
}

export function normalizeGovernanceProposal(
  proposal: GovernanceProposalItem | Record<string, unknown>,
): GovernanceProposalItem {
  const item = proposal as GovernanceProposalItem & Record<string, unknown>;
  const metadata = parseMetadataValue(item.metadataUri);
  const paramId = item.paramId ?? parseActionToParamId(item.action) ?? metadata.paramId;

  return {
    ...item,
    paramId,
    newValue: item.newValue ?? metadata.newValue,
    title: item.title ?? metadata.title,
    description: item.description ?? metadata.description,
    forVotes: item.forVotes ?? String((item as { votesFor?: string }).votesFor || '0'),
    againstVotes:
      item.againstVotes ?? String((item as { votesAgainst?: string }).votesAgainst || '0'),
    proposerAddress: item.proposerAddress ?? (item as { proposer?: string }).proposer ?? '',
    status: item.status,
  };
}
