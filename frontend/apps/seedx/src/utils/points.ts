import type { PointLevelRule } from '@/types/api';

const LEVEL_NAME_EN: Record<string, string> = {
  L0: 'Standard',
  L1: 'Bronze',
  L2: 'Silver',
  L3: 'Gold',
  L4: 'Platinum',
  L5: 'Black Gold',
};

export function toPointNumber(value?: string | number | null) {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

export function formatPoints(value?: string | number | null, maxFractionDigits = 2) {
  return toPointNumber(value).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  });
}

export function formatBpsPercent(bps?: number | null) {
  const rate = toPointNumber(bps) / 100;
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
  const points = toPointNumber(effectivePoints);
  const current = levels.find((item) => item.level === currentLevel);
  if (!current?.nextLevel) return 100;

  const min = toPointNumber(current.minPoints);
  const next = toPointNumber(current.nextMinimum);
  if (next <= min) return 100;

  return Math.min(100, Math.max(0, ((points - min) / (next - min)) * 100));
}

/**
 * 团队奖励阶梯进度按当前档位下线基础积分与下一档门槛计算。
 */
export function teamTierProgressPercent(
  cumulativeBasePoints?: string | number | null,
  nextThreshold?: string | number | null,
) {
  const current = toPointNumber(cumulativeBasePoints);
  const next = toPointNumber(nextThreshold);
  if (!next || next <= 0) return 100;
  return Math.min(100, Math.max(0, (current / next) * 100));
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
