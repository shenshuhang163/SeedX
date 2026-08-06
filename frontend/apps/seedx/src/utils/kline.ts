import type { UTCTimestamp } from 'lightweight-charts';

import type { KlineBar } from '@/types/api';

export function resolveKlineWsUrl(): string {
  if (typeof window === 'undefined') return '';
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/ws`;
}

export function barChartTime(timeMs: number): UTCTimestamp {
  return Math.floor(timeMs / 1000) as UTCTimestamp;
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

export interface KlineUpdatedMessage {
  type: 'kline.updated';
  project: string;
  data: {
    interval: string;
    priceBasis: string;
    bar: KlineBar;
  };
  time: number;
  sequence: number;
}

export function isKlineUpdatedMessage(value: unknown): value is KlineUpdatedMessage {
  if (!value || typeof value !== 'object') return false;
  const msg = value as Partial<KlineUpdatedMessage>;
  return msg.type === 'kline.updated' && typeof msg.sequence === 'number' && !!msg.data?.bar;
}
