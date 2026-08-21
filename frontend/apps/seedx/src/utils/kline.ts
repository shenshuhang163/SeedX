import type { UTCTimestamp } from 'lightweight-charts';

import type { KlineBar, KlineFloorPoint, KlineInterval, KlineSummary } from '@/types/api';

/** 接口固定返回 Asia/Shanghai 口径，图表时间统一偏移到北京时间展示 */
export const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

export function resolveKlineWsUrl(): string {
  if (typeof window === 'undefined') return '';
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/ws`;
}

export function barChartTime(timeMs: number): UTCTimestamp {
  return Math.floor((timeMs + BEIJING_OFFSET_MS) / 1000) as UTCTimestamp;
}

/** 图表时间轴刻度还原为真实 Unix 毫秒 */
export function chartTimeToMs(time: number): number {
  return time * 1000 - BEIJING_OFFSET_MS;
}

export interface BeijingParts {
  year: number;
  month: number;
  date: number;
  hour: string;
  minute: string;
}

export function beijingParts(timeMs: number): BeijingParts {
  const shifted = new Date(timeMs + BEIJING_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    date: shifted.getUTCDate(),
    hour: String(shifted.getUTCHours()).padStart(2, '0'),
    minute: String(shifted.getUTCMinutes()).padStart(2, '0'),
  };
}

export function applyBarUpdate(bars: KlineBar[], newBar: KlineBar): KlineBar[] {
  if (!bars.length) return [newBar];
  const last = bars[bars.length - 1]!;
  if (newBar.time === last.time) {
    return [...bars.slice(0, -1), newBar];
  }
  if (newBar.time > last.time) {
    return [...bars, newBar];
  }
  return bars;
}

export const KLINE_PRICE_FORMAT = {
  type: 'price' as const,
  precision: 6,
  minMove: 0.000_001,
};

/** 币价普遍极小，按量级选择小数位，避免 0.001013 被截断成 0.00 */
export function resolvePriceDecimals(price: number): number {
  const abs = Math.abs(price);
  if (!Number.isFinite(abs) || abs === 0) return 6;
  if (abs >= 1) return 4;
  if (abs >= 0.01) return 5;
  if (abs >= 0.000_1) return 6;
  if (abs >= 0.000_001) return 8;
  return 10;
}

export function resolvePriceFormat(price: number) {
  const precision = resolvePriceDecimals(price);
  return {
    type: 'price' as const,
    precision,
    minMove: Number((10 ** -precision).toFixed(precision)),
  };
}

export function formatKlinePrice(price: number, decimals?: number): string {
  if (!Number.isFinite(price)) return '-';
  return price.toFixed(decimals ?? resolvePriceDecimals(price));
}

/** 成交额按 K/M/B 压缩，对齐截图中的 $234.4K */
export function formatCompactAmount(value: number): string {
  if (!Number.isFinite(value)) return '-';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  if (abs >= 1) return value.toFixed(2);
  if (abs === 0) return '0';
  return value.toFixed(4);
}

export function toCandlestickPoint(bar: KlineBar) {
  return {
    time: barChartTime(bar.time),
    open: Number(bar.open),
    high: Number(bar.high),
    low: Number(bar.low),
    close: Number(bar.close),
  };
}

export function toCloseLinePoint(bar: KlineBar) {
  return {
    time: barChartTime(bar.time),
    value: Number(bar.close),
  };
}

/** 仅真实成交蜡烛用于 K 线实体，补齐段由收盘价连线展示 */
export function toTradeCandlestickPoint(bar: KlineBar) {
  if (bar.synthetic) return null;
  return toCandlestickPoint(bar);
}

export function toVolumePoint(bar: KlineBar) {
  const open = Number(bar.open);
  const close = Number(bar.close);
  return {
    time: barChartTime(bar.time),
    value: Number(bar.volumeStable),
    color: close >= open ? 'rgba(16, 185, 129, 0.45)' : 'rgba(244, 63, 94, 0.45)',
  };
}

/**
 * 地板价阶梯序列：把 floorSeries 的任意时刻事件归入所属 bar 桶，
 * 避免向时间轴插入非整点刻度导致蜡烛间距错乱；缺失桶沿用前值。
 */
export function buildFloorStepSeries(bars: KlineBar[], floorPoints: KlineFloorPoint[] = []) {
  if (!bars.length) return [];

  const firstBarTime = bars[0]!.time;
  const bucketFloor = new Map<number, number>();
  let carry: number | null = null;
  let cursor = 0;

  const sortedPoints = [...floorPoints].sort((a, b) => a.time - b.time);
  for (const point of sortedPoints) {
    const value = Number(point.floorPrice);
    // 地板价为 0 表示尚未 ratchet，纳入序列会把价格轴压到 0
    if (!Number.isFinite(value) || value <= 0) continue;
    if (point.time < firstBarTime) {
      carry = value;
      continue;
    }
    while (cursor + 1 < bars.length && bars[cursor + 1]!.time <= point.time) cursor += 1;
    bucketFloor.set(bars[cursor]!.time, value);
  }

  const series: { time: UTCTimestamp; value: number }[] = [];
  for (const bar of bars) {
    const mapped = bucketFloor.get(bar.time);
    if (mapped !== undefined) {
      carry = mapped;
    } else if (carry === null) {
      const own = Number(bar.floorPrice);
      if (Number.isFinite(own) && own > 0) carry = own;
    }
    if (carry === null) continue;
    series.push({ time: barChartTime(bar.time), value: carry });
  }
  return series;
}

export interface KlineUpdatedMessage {
  type: 'kline.updated';
  project: string;
  data: {
    interval: KlineInterval;
    priceBasis: string;
    bar: KlineBar;
    floorPoint?: KlineFloorPoint;
    summary?: KlineSummary;
  };
  time: number;
  sequence: number;
}

export function isKlineUpdatedMessage(value: unknown): value is KlineUpdatedMessage {
  if (!value || typeof value !== 'object') return false;
  const msg = value as Partial<KlineUpdatedMessage>;
  return msg.type === 'kline.updated' && typeof msg.sequence === 'number' && !!msg.data?.bar;
}
