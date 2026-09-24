import type { GovernanceProposalItem, ProjectDetail, ProjectFees } from '@/types/api';
import type { Proposal } from '@/types/launchpad';

export interface GovernanceParamOption {
  id: number;
  key: string;
  labelZh: string;
  labelEn: string;
  unit: 'ppm' | 'bps' | 'seconds';
  minChangeUnit: number;
  hintZh: string;
  hintEn: string;
  category: 'fee_split' | 'parameter';
}

const BPS_DENOMINATOR = 10_000;
const LP_CREATOR_PLATFORM_MIN_BPS = 1_000;
const MAX_GRADUATION_MIN_TRADING_DURATION_SECONDS = 180 * 24 * 60 * 60;
const TRADING_PARAM_IDS = [4, 5, 6, 7, 8, 9, 12, 13];
const GRADUATED_PARAM_IDS = [4, 5, 6, 7, 8, 9, 10, 11, 12];

const PARAM_HARD_CAPS: Record<number, number> = {
  4: BPS_DENOMINATOR,
  5: BPS_DENOMINATOR,
  6: BPS_DENOMINATOR,
  7: BPS_DENOMINATOR,
  8: BPS_DENOMINATOR,
  9: BPS_DENOMINATOR,
  10: BPS_DENOMINATOR,
  11: BPS_DENOMINATOR,
  12: 2_000,
  13: MAX_GRADUATION_MIN_TRADING_DURATION_SECONDS,
};

export interface GovernanceValidationResult {
  ok: boolean;
  messageZh?: string;
  messageEn?: string;
}

function fail(messageZh: string, messageEn: string): GovernanceValidationResult {
  return { ok: false, messageZh, messageEn };
}

function toBps(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

export const GOVERNANCE_PARAMS: GovernanceParamOption[] = [
  {
    id: 4,
    key: 'fee_floor_bps',
    labelZh: '手续费地板分配',
    labelEn: 'Fee Floor Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '节点份额 = 100% − 地板 − 发起人 − 平台；目标值与派生节点均受单次 20% 限制',
    hintEn:
      'Node share = 100% − floor − issuer − platform; both the target and derived node are capped at ±20%',
    category: 'fee_split',
  },
  {
    id: 5,
    key: 'fee_issuer_bps',
    labelZh: '手续费发起人分配',
    labelEn: 'Fee Issuer Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '节点份额自动派生为剩余值；目标值与派生节点均受单次 20% 限制',
    hintEn: 'Node share is the remainder; both the target and derived node are capped at ±20%',
    category: 'fee_split',
  },
  {
    id: 6,
    key: 'fee_platform_bps',
    labelZh: '手续费平台分配',
    labelEn: 'Fee Platform Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '节点份额自动派生为剩余值；手续费四向还必须能派生合法毕业 LP',
    hintEn: 'Node share is the remainder; fee splits must still derive a valid graduated LP split',
    category: 'fee_split',
  },
  {
    id: 7,
    key: 'tax_floor_bps',
    labelZh: '盈利税地板分配',
    labelEn: 'Tax Floor Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '节点份额 = 100% − 地板 − 发起人 − 平台；目标值与派生节点均受单次 20% 限制',
    hintEn:
      'Node share = 100% − floor − issuer − platform; both the target and derived node are capped at ±20%',
    category: 'fee_split',
  },
  {
    id: 8,
    key: 'tax_issuer_bps',
    labelZh: '盈利税发起人分配',
    labelEn: 'Tax Issuer Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '节点份额自动派生为剩余值；目标值与派生节点均受单次 20% 限制',
    hintEn: 'Node share is the remainder; both the target and derived node are capped at ±20%',
    category: 'fee_split',
  },
  {
    id: 9,
    key: 'tax_platform_bps',
    labelZh: '盈利税平台分配',
    labelEn: 'Tax Platform Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '节点份额自动派生为剩余值；目标值与派生节点均受单次 20% 限制',
    hintEn: 'Node share is the remainder; both the target and derived node are capped at ±20%',
    category: 'fee_split',
  },
  {
    id: 10,
    key: 'lp_fee_creator_bps',
    labelZh: '毕业后 LP 发起人分配',
    labelEn: 'Graduated LP Creator Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '仅已毕业项目可改；发起人与平台合计不低于 10.00%，节点为剩余值',
    hintEn: 'Graduated only; creator + platform must be at least 10.00%, node is the remainder',
    category: 'fee_split',
  },
  {
    id: 11,
    key: 'lp_fee_platform_bps',
    labelZh: '毕业后 LP 平台分配',
    labelEn: 'Graduated LP Platform Share',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '仅已毕业项目可改；发起人与平台合计不低于 10.00%，节点为剩余值',
    hintEn: 'Graduated only; creator + platform must be at least 10.00%, node is the remainder',
    category: 'fee_split',
  },
  {
    id: 12,
    key: 'ratchet_threshold_bps',
    labelZh: '地板棘轮阈值',
    labelEn: 'Floor Ratchet Threshold',
    unit: 'bps',
    minChangeUnit: 1,
    hintZh: '百分比，范围 1.00%–20.00%，最小改动 0.01%',
    hintEn: 'Percent, range 1.00%–20.00%, min step 0.01%',
    category: 'parameter',
  },
  {
    id: 13,
    key: 'graduation_min_trading_duration',
    labelZh: '毕业最短交易期',
    labelEn: 'Graduation Min Trading Duration',
    unit: 'seconds',
    minChangeUnit: 1,
    hintZh: '单位秒；仅交易中可改，只能缩短为正数且不超过 180 天，不受单次 20% 限制',
    hintEn:
      'Seconds; Trading only. Must strictly shorten to a positive value no greater than 180 days and is not capped by 20%',
    category: 'parameter',
  },
];

const ACTION_PARAM_MAP: Record<string, number> = {
  fee_floor_bps: 4,
  fee_issuer_bps: 5,
  fee_platform_bps: 6,
  tax_floor_bps: 7,
  tax_issuer_bps: 8,
  tax_platform_bps: 9,
  lp_fee_creator_bps: 10,
  lp_fee_platform_bps: 11,
  ratchet_threshold_bps: 12,
  graduation_min_trading_duration: 13,
  set_fee_floor_bps: 4,
  set_fee_issuer_bps: 5,
  set_fee_platform_bps: 6,
  set_tax_floor_bps: 7,
  set_tax_issuer_bps: 8,
  set_tax_platform_bps: 9,
  set_lp_fee_creator_bps: 10,
  set_lp_fee_platform_bps: 11,
  set_ratchet_threshold_bps: 12,
  set_graduation_min_trading_duration: 13,
};

export function getParamOption(paramId?: number) {
  if (!paramId) return undefined;
  return GOVERNANCE_PARAMS.find((item) => item.id === paramId);
}

export function isGovernanceParamAllowed(paramId: number, lifecycleState?: string) {
  if (paramId < 4 || paramId > 13) return false;
  const state = String(lifecycleState || '').toLowerCase();
  if (state === 'graduated') return GRADUATED_PARAM_IDS.includes(paramId);
  if (state === 'trading' || !state) return TRADING_PARAM_IDS.includes(paramId);
  return false;
}

export function getAllowedGovernanceParams(lifecycleState?: string) {
  return GOVERNANCE_PARAMS.filter((item) => isGovernanceParamAllowed(item.id, lifecycleState));
}

function readFeeSplit(detail: ProjectDetail, fees?: ProjectFees, tax = false) {
  const chain = detail.onChainState;
  const floor = tax
    ? (toBps(fees?.taxFloorBps) ?? toBps(chain?.taxFloorBps))
    : (toBps(fees?.feeFloorBps) ?? toBps(chain?.feeFloorBps));
  const issuer = tax
    ? (toBps(fees?.taxIssuerBps) ?? toBps(chain?.taxIssuerBps))
    : (toBps(fees?.feeIssuerBps) ?? toBps(chain?.feeIssuerBps));
  const platform = tax
    ? (toBps(fees?.taxPlatformBps) ?? toBps(chain?.taxPlatformBps))
    : (toBps(fees?.feePlatformBps) ?? toBps(chain?.feePlatformBps));
  const node = tax
    ? (toBps(fees?.taxNodeBps) ?? toBps(chain?.taxNodeBps))
    : (toBps(fees?.feeNodeBps) ?? toBps(chain?.feeNodeBps));
  return {
    floor: floor ?? 0,
    issuer: issuer ?? 0,
    platform: platform ?? 0,
    node: node ?? Math.max(0, BPS_DENOMINATOR - (floor ?? 0) - (issuer ?? 0) - (platform ?? 0)),
  };
}

export function deriveNodeBps(floorBps: number, issuerBps: number, platformBps: number) {
  return BPS_DENOMINATOR - floorBps - issuerBps - platformBps;
}

export function getCurrentParamValue(
  detail: ProjectDetail,
  fees?: ProjectFees,
  paramId?: number,
): number | undefined {
  if (!paramId) return undefined;
  const feeSplit = readFeeSplit(detail, fees, false);
  const taxSplit = readFeeSplit(detail, fees, true);

  switch (paramId) {
    case 4:
      return feeSplit.floor;
    case 5:
      return feeSplit.issuer;
    case 6:
      return feeSplit.platform;
    case 7:
      return taxSplit.floor;
    case 8:
      return taxSplit.issuer;
    case 9:
      return taxSplit.platform;
    case 10:
      return toBps(fees?.lpFeeCreatorBps) ?? toBps(detail.onChainState?.lpFeeCreatorBps);
    case 11:
      return toBps(fees?.lpFeePlatformBps) ?? toBps(detail.onChainState?.lpFeePlatformBps);
    case 12:
      return (
        toBps(detail.onChainState?.ratchetThresholdBps) ??
        toBps(detail.onChainState?.ratchetThreshold)
      );
    case 13:
      return toBps(detail.onChainState?.graduationTradingDuration);
    default:
      return undefined;
  }
}

export function getMaxAdjustmentDelta(paramId: number, current = 0): number {
  if (paramId === 13) return Math.max(0, current - 1);
  const hardCap = PARAM_HARD_CAPS[paramId];
  if (!hardCap) return 0;
  return current === 0 ? Math.floor(hardCap / 100) : Math.floor((current * 20) / 100);
}

export function getMinChangeUnit(paramId: number): number {
  return getParamOption(paramId)?.minChangeUnit ?? 1;
}

/** 链上原始值（ppm/bps）→ 百分比，保留 2 位小数 */
export function paramRawToPct(paramId: number, raw: number): number {
  const option = getParamOption(paramId);
  if (!option || !Number.isFinite(raw)) return 0;
  if (option.unit === 'seconds') return Math.max(0, Math.floor(raw));
  if (option.unit === 'ppm') return Number((raw / 10_000).toFixed(2));
  return Number((raw / 100).toFixed(2));
}

/** 百分比 → 链上原始值（ppm/bps） */
export function paramPctToRaw(paramId: number, pct: number): number {
  const option = getParamOption(paramId);
  if (!option || !Number.isFinite(pct)) return 0;
  if (option.unit === 'seconds') return Math.max(0, Math.floor(pct));
  if (option.unit === 'ppm') return Math.round(Math.max(0, pct) * 10_000);
  return Math.round(Math.max(0, pct) * 100);
}

/** 最小改动单位对应的百分比步长（均为 0.01%） */
export function getMinChangePct(paramId: number): number {
  return paramRawToPct(paramId, getMinChangeUnit(paramId));
}

export function previewDerivedNodeBps(
  paramId: number,
  newValue: number,
  detail: ProjectDetail,
  fees?: ProjectFees,
): number | undefined {
  if (paramId < 4 || paramId > 9) return undefined;
  const tax = paramId >= 7;
  const split = readFeeSplit(detail, fees, tax);
  const floor = paramId === 4 || paramId === 7 ? newValue : split.floor;
  const issuer = paramId === 5 || paramId === 8 ? newValue : split.issuer;
  const platform = paramId === 6 || paramId === 9 ? newValue : split.platform;
  return deriveNodeBps(floor, issuer, platform);
}

export function validateGovernanceParamValue(
  paramId: number,
  newValue: number,
): GovernanceValidationResult {
  if (!Number.isFinite(newValue) || newValue < 0) {
    return fail('新参数值无效', 'Invalid new value');
  }

  if (paramId >= 4 && paramId <= 11) {
    if (newValue > BPS_DENOMINATOR) {
      return fail('分配不能超过 100.00%', 'Share max is 100.00%');
    }
  } else if (paramId === 12) {
    if (newValue < 100 || newValue > 2_000) {
      return fail('地板棘轮阈值须在 1.00%–20.00% 之间', 'Ratchet threshold must be 1.00%–20.00%');
    }
  } else if (paramId === 13) {
    if (
      !Number.isInteger(newValue) ||
      newValue <= 0 ||
      newValue > MAX_GRADUATION_MIN_TRADING_DURATION_SECONDS
    ) {
      return fail(
        '毕业最短交易期须为 1 秒到 180 天之间的整数秒',
        'Graduation min trading duration must be integer seconds between 1 second and 180 days',
      );
    }
  } else {
    return fail('无效参数 ID（费率 1-3 已禁用）', 'Invalid parameter id (params 1-3 are disabled)');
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

  if (paramId === 13) {
    if (current <= 0 || newValue >= current) {
      return fail(
        '毕业最短交易期只能严格缩短，不能延长或保持不变',
        'Graduation min trading duration must be strictly shortened',
      );
    }
    return { ok: true };
  }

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

  if (paramId >= 4 && paramId <= 9) {
    const tax = paramId >= 7;
    const split = readFeeSplit(detail, fees, tax);
    const floor = paramId === 4 || paramId === 7 ? newValue : split.floor;
    const issuer = paramId === 5 || paramId === 8 ? newValue : split.issuer;
    const platform = paramId === 6 || paramId === 9 ? newValue : split.platform;
    const node = deriveNodeBps(floor, issuer, platform);
    if (node < 0) {
      return fail(
        '地板、发起人与平台合计不能超过 100.00%',
        'Floor + issuer + platform cannot exceed 100.00%',
      );
    }

    const nodeMaxChange =
      split.node === 0 ? Math.floor(BPS_DENOMINATOR / 100) : Math.floor((split.node * 20) / 100);
    if (Math.abs(node - split.node) > nodeMaxChange) {
      return fail(
        `派生节点份额变化超过 20%（当前 ${paramRawToPct(5, split.node).toFixed(2)}% → ${paramRawToPct(5, node).toFixed(2)}%）`,
        `Derived node share exceeds ±20% (current ${paramRawToPct(5, split.node).toFixed(2)}% → ${paramRawToPct(5, node).toFixed(2)}%)`,
      );
    }

    if (!tax) {
      const nonFloor = node + issuer + platform;
      if (nonFloor <= 0) {
        return fail('手续费非地板份额必须大于 0', 'Fee non-floor share must be greater than 0');
      }
      const lpCreator = Math.floor((issuer * BPS_DENOMINATOR) / nonFloor);
      const lpNode = Math.floor((node * BPS_DENOMINATOR) / nonFloor);
      const lpPlatform = BPS_DENOMINATOR - lpNode - lpCreator;
      if (lpCreator + lpPlatform < LP_CREATOR_PLATFORM_MIN_BPS) {
        return fail(
          '手续费非地板份额派生的毕业 LP 发起人+平台须至少 10.00%',
          'Derived graduated LP creator + platform share must be at least 10.00%',
        );
      }
    }
  }

  if (paramId === 10 && newValue + (fees?.lpFeePlatformBps ?? 0) < LP_CREATOR_PLATFORM_MIN_BPS) {
    return fail(
      '毕业后 LP 发起人与平台分配合计不得低于 10.00%',
      'Graduated LP creator + platform share must be at least 10.00%',
    );
  }

  if (paramId === 11 && newValue + (fees?.lpFeeCreatorBps ?? 0) < LP_CREATOR_PLATFORM_MIN_BPS) {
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
  if ([4, 5, 6, 7, 8, 9, 10, 11, 12, 13].includes(numeric)) return numeric;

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
  _lang: 'zh' | 'en' = 'en',
) {
  if (!value) return '-';
  const option = getParamOption(paramId);
  if (!option) return value;

  const num = Number(value);
  if (!Number.isFinite(num)) return value;

  if (option.unit === 'seconds') return `${Math.floor(num).toLocaleString()}s`;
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
  lang: 'zh' | 'en' = 'en',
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
  lang: 'zh' | 'en' = 'en',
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
