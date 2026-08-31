import type { PointLevelRule } from '@/types/api';

const LEVEL_NAME_EN: Record<string, string> = {
  L0: 'Standard',
  L1: 'Bronze',
  L2: 'Silver',
  L3: 'Gold',
  L4: 'Platinum',
  L5: 'Black Gold',
};

/** 接口积分精度：存储、对账、汇总比较一律用 6 位小数字符串，禁止转成 JavaScript Number。 */
export const POINT_DECIMALS = 6;
const POINT_SCALE = 10n ** BigInt(POINT_DECIMALS);

function parsePointParts(value?: string | number | null) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const match = raw.match(/^([+-])?(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  return {
    negative: match[1] === '-',
    whole: match[2].replace(/^0+(?=\d)/, '') || '0',
    frac: match[3] || '',
  };
}

/** 保留接口原始 6 位小数，例如 `2.040200`，不得收成 `2.0402` 后再对账。 */
export function normalizePointString(value?: string | number | null): string {
  const parts = parsePointParts(value);
  if (!parts) return `0.${'0'.repeat(POINT_DECIMALS)}`;
  const frac = `${parts.frac}${'0'.repeat(POINT_DECIMALS)}`.slice(0, POINT_DECIMALS);
  return `${parts.negative ? '-' : ''}${parts.whole}.${frac}`;
}

export function pointToScaledInt(value?: string | number | null): bigint {
  const normalized = normalizePointString(value);
  const negative = normalized.startsWith('-');
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [whole, frac = ''] = unsigned.split('.');
  const scaled = BigInt(whole || '0') * POINT_SCALE + BigInt(frac.padEnd(POINT_DECIMALS, '0'));
  return negative ? -scaled : scaled;
}

export function comparePoints(a?: string | number | null, b?: string | number | null) {
  const diff = pointToScaledInt(a) - pointToScaledInt(b);
  if (diff > 0n) return 1;
  if (diff < 0n) return -1;
  return 0;
}

export function isPositivePoints(value?: string | number | null) {
  return pointToScaledInt(value) > 0n;
}

function ratioPercent(numerator: bigint, denominator: bigint) {
  if (denominator <= 0n) return 100;
  if (numerator <= 0n) return 0;
  if (numerator >= denominator) return 100;
  return Number((numerator * 10000n) / denominator) / 100;
}

/** 视觉展示可收成 2 位（`2.040200` → `2.04`）；汇总 / 流水 / 直推奖励必须走同一函数。 */
export function formatPoints(value?: string | number | null, maxFractionDigits = 2) {
  const digits = Math.min(POINT_DECIMALS, Math.max(0, maxFractionDigits));
  const scaled = pointToScaledInt(value);
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = 10n ** BigInt(POINT_DECIMALS - digits);
  const rounded = (abs + factor / 2n) / factor;
  const displayScale = 10n ** BigInt(digits);
  const whole = rounded / displayScale;
  const frac = rounded % displayScale;
  const wholeLabel = whole.toLocaleString();
  if (digits === 0 || frac === 0n) {
    return `${negative ? '-' : ''}${wholeLabel}`;
  }
  const fracLabel = frac.toString().padStart(digits, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${wholeLabel}.${fracLabel}`;
}

export function formatBpsPercent(bps?: number | null) {
  const rate = Number(bps ?? 0) / 100;
  return `${rate.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
}

export function levelName(level?: string | null, nameZh?: string | null, isZh = true) {
  const normalized = (level || '').toUpperCase();
  if (isZh) return nameZh || normalized || '-';
  return LEVEL_NAME_EN[normalized] || normalized || '-';
}

export function levelBadgeClass(level?: string | null) {
  switch ((level || '').toUpperCase()) {
    case 'L5':
      return 'bg-[#b8ff47]/15 text-[#b8ff47] border-[#b8ff47]/35';
    case 'L4':
      return 'bg-sky-500/10 text-sky-400 border-sky-500/30';
    case 'L3':
      return 'bg-amber-500/10 text-amber-400 border-amber-500/30';
    case 'L2':
      return 'bg-slate-400/10 text-slate-300 border-slate-400/30';
    case 'L1':
      return 'bg-orange-500/10 text-orange-400 border-orange-500/30';
    default:
      return 'bg-slate-500/10 text-slate-400 border-slate-500/25';
  }
}

/**
 * 等级进度按「当前等级门槛 → 下一等级门槛」区间计算，缺少规则时退化为已达成 100%。
 */
export function levelProgressPercent(
  effectivePoints?: string | number | null,
  currentLevel?: string | null,
  levels: PointLevelRule[] = [],
) {
  const current = levels.find((item) => item.level === currentLevel);
  if (!current?.nextLevel) return 100;

  const min = pointToScaledInt(current.minPoints);
  const next = pointToScaledInt(current.nextMinimum);
  return ratioPercent(pointToScaledInt(effectivePoints) - min, next - min);
}

/**
 * 团队奖励阶梯进度按当前档位下线基础积分与下一档门槛计算。
 */
export function teamTierProgressPercent(
  cumulativeBasePoints?: string | number | null,
  nextThreshold?: string | number | null,
) {
  const next = pointToScaledInt(nextThreshold);
  if (next <= 0n) return 100;
  return ratioPercent(pointToScaledInt(cumulativeBasePoints), next);
}

export function formatPointTime(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const pad = (input: number) => String(input).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}
