<script setup lang="ts">
import { Loader2, TrendingUp } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { fetchProjectKlines } from '@/api/projects';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { KlineCandle } from '@/types/api';
import type { Project } from '@/types/launchpad';

type Timeframe = '1m' | '5m' | '1h' | '1d';

interface CandleData {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  floor: number;
}

const props = defineProps<{
  project: Project;
}>();

const { t, locale } = useI18n();
const { theme } = useLaunchpadTheme();
const { stableTokenSymbol } = storeToRefs(useLaunchpadStore());

const timeframe = ref<Timeframe>('1d');
const containerRef = ref<HTMLDivElement | null>(null);
const dimensions = ref({ width: 680, height: 350 });
const hoverIndex = ref<number | null>(null);
const mouseY = ref<number | null>(null);
const rawCandles = ref<KlineCandle[]>([]);
const klineLoading = ref(false);
const klineError = ref<string | null>(null);

let resizeObserver: ResizeObserver | null = null;
let fetchSeq = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;

const POLL_MS: Record<Timeframe, number> = {
  '1m': 15_000,
  '5m': 30_000,
  '1h': 60_000,
  '1d': 120_000,
};

function stopPolling() {
  if (pollTimer != null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPolling() {
  stopPolling();
  const ms = POLL_MS[timeframe.value] ?? 30_000;
  pollTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void loadKlines({ silent: true });
  }, ms);
}

function handleVisibilityChange() {
  if (document.visibilityState === 'visible') {
    void loadKlines({ silent: true });
  }
}

function parseOpenTime(value: string | number) {
  if (typeof value === 'number') {
    return value > 1e12 ? value : value * 1000;
  }
  const numeric = Number(value);
  if (Number.isFinite(numeric)) {
    return numeric > 1e12 ? numeric : numeric * 1000;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function formatTimeLabel(openTime: number, interval: Timeframe) {
  const d = new Date(openTime);
  if (interval === '1d') {
    const month = d.getMonth() + 1;
    const date = d.getDate();
    return t('launchpad.detail.chart.dayLabel', { month, date });
  }
  if (interval === '1h') {
    return `${d.getHours()}:00`;
  }
  const minutes = d.getMinutes();
  return `${d.getHours()}:${minutes < 10 ? '0' : ''}${minutes}`;
}

function shouldShowXLabel(index: number, total: number, interval: Timeframe) {
  if (total <= 10) return true;
  if (index === 0 || index === total - 1) return true;
  const step = interval === '1d' ? Math.ceil(total / 6) : Math.ceil(total / 8);
  return index % step === 0;
}

async function loadKlines(options: { silent?: boolean } = {}) {
  const address = props.project?.id;
  if (!address) return;

  const requestId = ++fetchSeq;
  const silent = options.silent === true;
  if (!silent) {
    klineLoading.value = true;
    klineError.value = null;
  }

  try {
    const res = await fetchProjectKlines(address, {
      interval: timeframe.value,
      limit: 200,
    });
    if (requestId !== fetchSeq) return;
    rawCandles.value = res.candles ?? [];
    if (!silent) klineError.value = null;
  } catch (error: any) {
    if (requestId !== fetchSeq) return;
    // 静默轮询失败时保留已有蜡烛，避免闪空
    if (!silent || rawCandles.value.length === 0) {
      klineError.value = error?.message || t('launchpad.detail.chart.loadFailed');
      if (!silent) rawCandles.value = [];
    }
  } finally {
    if (requestId === fetchSeq && !silent) {
      klineLoading.value = false;
    }
  }
}

watch(
  [() => props.project?.id, timeframe],
  () => {
    hoverIndex.value = null;
    mouseY.value = null;
    void loadKlines();
    startPolling();
  },
  { immediate: true },
);

// 本页成交后 loadProjectDetail 会更新 supply / price，顺带拉一次 K 线
watch(
  () => [props.project?.supply, props.project?.currentPrice, props.project?.updatedAt] as const,
  (next, prev) => {
    if (!prev) return;
    if (next[0] === prev[0] && next[1] === prev[1] && next[2] === prev[2]) return;
    void loadKlines({ silent: true });
  },
);

onMounted(() => {
  document.addEventListener('visibilitychange', handleVisibilityChange);
  if (!containerRef.value) return;
  resizeObserver = new ResizeObserver((entries) => {
    if (!entries.length) return;
    const { width, height } = entries[0]!.contentRect;
    dimensions.value = {
      width: Math.max(width, 300),
      height: Math.max(height, 280),
    };
  });
  resizeObserver.observe(containerRef.value);
});

onUnmounted(() => {
  stopPolling();
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  resizeObserver?.disconnect();
  fetchSeq += 1;
});

const candleSeries = computed<CandleData[]>(() => {
  void locale.value;
  const floorPrice = Number(props.project.floorPrice);
  const safeFloor = Number.isFinite(floorPrice) ? floorPrice : 0;
  const interval = timeframe.value;
  const candles = rawCandles.value;

  return candles.map((candle, index) => {
    const open = Number(candle.open);
    const high = Number(candle.high);
    const low = Number(candle.low);
    const close = Number(candle.close);
    const volume = Number(candle.volumeStable);

    return {
      time: shouldShowXLabel(index, candles.length, interval)
        ? formatTimeLabel(parseOpenTime(candle.openTime), interval)
        : '',
      open: Number.isFinite(open) ? open : 0,
      high: Number.isFinite(high) ? high : 0,
      low: Number.isFinite(low) ? low : 0,
      close: Number.isFinite(close) ? close : 0,
      volume: Number.isFinite(volume) ? volume : 0,
      floor: safeFloor,
    };
  });
});

const scales = computed(() => {
  const padding = { top: 30, right: 80, bottom: 30, left: 15 };
  const candles = candleSeries.value;

  if (!candles.length) {
    return {
      xScale: () => 0,
      yScale: () => 0,
      vScale: () => 0,
      stepWidth: 0,
      ...padding,
      yMin: 0,
      yMax: 0,
      maxVolume: 0,
    };
  }

  const currentPrice = Number(props.project.currentPrice);
  const yValues = candles
    .flatMap((c) => [c.high, c.low, c.floor])
    .concat(Number.isFinite(currentPrice) ? [currentPrice] : [])
    .filter(Number.isFinite);

  let yMin = yValues.length ? Math.min(...yValues) : 0;
  let yMax = yValues.length ? Math.max(...yValues) : 1;
  let yRange = yMax - yMin;

  // 所有价格相同时（如你给的样例全是 0.001），yRange 为 0 会导致 yScale 除零得到 NaN
  if (!Number.isFinite(yRange) || yRange <= 0) {
    const mid = Number.isFinite(yMax) ? yMax : Number.isFinite(yMin) ? yMin : 0;
    const pad = mid === 0 ? 1e-6 : Math.abs(mid) * 0.1;
    yMin = Math.max(0, mid - pad);
    yMax = mid + pad;
    yRange = yMax - yMin;
  } else {
    yMin = Math.max(0, yMin - yRange * 0.12);
    yMax = yMax + yRange * 0.12;
    yRange = yMax - yMin;
  }

  const maxVolume = Math.max(0, ...candles.map((c) => c.volume));
  const totalWidth = dimensions.value.width;
  const totalHeight = dimensions.value.height;
  const availWidth = totalWidth - padding.left - padding.right;
  const availHeight = totalHeight - padding.top - padding.bottom;
  const stepWidth = availWidth / candles.length;

  const xScale = (idx: number) => padding.left + idx * stepWidth + stepWidth / 2;
  const yScale = (val: number) => {
    if (!Number.isFinite(val) || yRange <= 0) {
      return padding.top + availHeight / 2;
    }
    const pct = (val - yMin) / yRange;
    return padding.top + (1 - pct) * availHeight;
  };
  const vScale = (vol: number) => {
    if (maxVolume === 0 || !Number.isFinite(vol)) return 0;
    return (vol / maxVolume) * (availHeight * 0.15);
  };

  return { xScale, yScale, vScale, stepWidth, ...padding, yMin, yMax, maxVolume };
});

const inspectedCandle = computed(() => {
  const candles = candleSeries.value;
  if (!candles.length) return null;
  if (hoverIndex.value !== null) return candles[hoverIndex.value]!;
  return candles[candles.length - 1]!;
});

const yTicks = computed(() => {
  const ticks: number[] = [];
  const step = (scales.value.yMax - scales.value.yMin) / 6;
  for (let i = 1; i <= 5; i++) {
    ticks.push(scales.value.yMin + step * i);
  }
  return ticks;
});

const floorAreaPath = computed(() => {
  const candles = candleSeries.value;
  if (!candles.length) return { fill: '', line: '' };
  const s = scales.value;
  const startX = s.xScale(0);
  const endX = s.xScale(candles.length - 1);
  const fillBottomY = dimensions.value.height - s.bottom;
  const linePoints = candles.map((c, i) => `L ${s.xScale(i)},${s.yScale(c.floor)}`).join(' ');
  const fill =
    `M ${startX},${s.yScale(candles[0]!.floor)} ` +
    linePoints +
    ` L ${endX},${fillBottomY} L ${startX},${fillBottomY} Z`;
  const line = `M ${startX},${s.yScale(candles[0]!.floor)} ` + linePoints;
  return { fill, line };
});

function handleMouseMove(e: MouseEvent) {
  const svg = e.currentTarget as SVGSVGElement;
  const rect = svg.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const relativeX = x - scales.value.left;
  const index = Math.floor(relativeX / scales.value.stepWidth);

  if (index >= 0 && index < candleSeries.value.length) {
    hoverIndex.value = index;
    mouseY.value = y;
  } else {
    hoverIndex.value = null;
    mouseY.value = null;
  }
}

function handleMouseLeave() {
  hoverIndex.value = null;
  mouseY.value = null;
}

const timeframes: Timeframe[] = ['1m', '5m', '1h', '1d'];
</script>

<template>
  <div
    id="candlestick-chart-container"
    class="relative flex flex-col justify-between overflow-hidden rounded-2xl border text-left transition-all duration-300"
    :class="
      theme.isLight ? 'border-slate-205 bg-white shadow-xs' : 'border-white/10 bg-[#070A08]/40'
    "
  >
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 transition-colors"
      :class="theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.01]'"
    >
      <div class="flex items-center gap-4">
        <div class="flex items-center gap-1.5">
          <img
            v-if="project.brandImage"
            :src="project.brandImage"
            :alt="`${project.name} logo`"
            referrerpolicy="no-referrer"
            class="h-5 w-5 shrink-0 rounded-full border object-cover"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
          />
          <span
            class="font-sans text-sm font-extrabold"
            :class="theme.isLight ? 'text-slate-900' : 'text-white'"
          >
            {{ project.name }}
          </span>
          <span class="font-mono text-[12px] font-bold text-slate-500 uppercase">
            {{ project.symbol }}
          </span>
        </div>

        <div
          class="flex items-center gap-4 border-l pl-4 font-mono text-[12px]"
          :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
        >
          <div>
            <span
              class="mr-1.5"
              :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-500'"
            >
              {{ t('launchpad.detail.chart.price') }}
            </span>
            <span class="font-bold" :class="theme.isLight ? 'text-slate-950' : 'text-white'">
              {{ project.currentPrice.toFixed(6) }} {{ stableTokenSymbol }}
            </span>
          </div>
          <div>
            <span
              class="mr-1.5"
              :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-500'"
            >
              {{ t('launchpad.detail.chart.floor') }}
            </span>
            <span class="text-pink-550 font-bold">
              {{ project.floorPrice.toFixed(6) }} {{ stableTokenSymbol }}
            </span>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-3">
        <div
          class="flex items-center rounded-lg border p-0.5"
          :class="theme.isLight ? 'border-slate-200 bg-slate-100' : 'border-white/10 bg-[#070A08]'"
        >
          <button
            v-for="tf in timeframes"
            :key="tf"
            type="button"
            class="cursor-pointer rounded-md px-2.5 py-1 font-mono text-[12px] font-bold transition-all"
            :class="
              timeframe === tf
                ? theme.isLight
                  ? 'border border-slate-200/60 bg-white text-indigo-700 shadow-xs'
                  : 'border border-white/10 bg-white/10 text-white shadow-sm'
                : theme.isLight
                  ? 'text-slate-500 hover:text-slate-900'
                  : 'text-slate-500 hover:text-slate-200'
            "
            @click="timeframe = tf"
          >
            {{ tf }}
          </button>
        </div>

        <span
          class="flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[12px] font-bold transition-colors select-none"
          :class="
            theme.isLight
              ? 'border-emerald-305 bg-emerald-50 text-emerald-800'
              : 'border border-[#10b981]/15 bg-[#10b981]/10 text-emerald-400'
          "
        >
          <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
          <span>{{ t('launchpad.detail.chart.live') }}</span>
        </span>
      </div>
    </div>

    <div
      v-if="inspectedCandle"
      class="z-10 flex flex-wrap gap-x-4 gap-y-0.5 border-b px-5 py-1.5 font-mono text-[12px] transition-colors"
      :class="
        theme.isLight
          ? 'border-slate-200 bg-slate-50/80 text-slate-700'
          : 'border-white/5 bg-[#070A08]/60 text-slate-400'
      "
    >
      <span :class="theme.isLight ? 'text-indigo-650 font-bold' : 'font-bold text-sky-300'">
        {{ project.symbol }}
      </span>
      <span>
        Open:
        <span
          :class="
            inspectedCandle.close >= inspectedCandle.open
              ? 'text-emerald-555 font-semibold'
              : 'text-rose-555 font-semibold'
          "
        >
          {{ inspectedCandle.open.toFixed(6) }}
        </span>
      </span>
      <span>
        High:
        <span class="text-emerald-555 font-semibold">{{ inspectedCandle.high.toFixed(6) }}</span>
      </span>
      <span>
        Low:
        <span class="text-rose-555 font-semibold">{{ inspectedCandle.low.toFixed(6) }}</span>
      </span>
      <span>
        Close:
        <span
          :class="
            inspectedCandle.close >= inspectedCandle.open
              ? 'text-emerald-555 font-semibold'
              : 'text-rose-555 font-semibold'
          "
        >
          {{ inspectedCandle.close.toFixed(6) }}
        </span>
      </span>
      <span>
        Vol:
        <span class="font-semibold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
          {{ inspectedCandle.volume.toLocaleString() }}
        </span>
      </span>
      <span
        v-if="hoverIndex !== null"
        class="ml-auto rounded px-1"
        :class="theme.isLight ? 'bg-slate-200/60 text-slate-700' : 'bg-white/5 text-slate-500'"
      >
        {{ t('launchpad.detail.chart.history') }}
      </span>
    </div>

    <div ref="containerRef" class="relative flex-grow p-4" style="min-height: 280px">
      <div
        v-if="klineLoading && !candleSeries.length"
        class="absolute inset-0 z-20 flex items-center justify-center"
      >
        <Loader2
          class="h-6 w-6 animate-spin"
          :class="theme.isLight ? 'text-slate-400' : 'text-slate-500'"
        />
      </div>

      <div
        v-else-if="klineError"
        class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 px-6 text-center"
      >
        <p class="font-mono text-sm" :class="theme.isLight ? 'text-rose-600' : 'text-rose-400'">
          {{ klineError }}
        </p>
        <button
          type="button"
          class="cursor-pointer rounded-md border px-3 py-1 font-mono text-xs font-bold transition-colors"
          :class="
            theme.isLight
              ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
              : 'border-white/10 text-slate-300 hover:bg-white/5'
          "
          @click="() => loadKlines()"
        >
          {{ t('launchpad.detail.chart.retry') }}
        </button>
      </div>

      <div
        v-else-if="!candleSeries.length"
        class="absolute inset-0 z-20 flex items-center justify-center px-6 text-center"
      >
        <p class="font-mono text-sm" :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'">
          {{ t('launchpad.detail.chart.empty') }}
        </p>
      </div>

      <svg
        v-else
        :width="dimensions.width"
        :height="dimensions.height"
        class="absolute inset-0 cursor-crosshair overflow-visible select-none"
        @mousemove="handleMouseMove"
        @mouseleave="handleMouseLeave"
      >
        <g v-for="(tick, i) in yTicks" :key="`y-grid-${i}`">
          <line
            :x1="scales.left"
            :y1="scales.yScale(tick)"
            :x2="dimensions.width - scales.right"
            :y2="scales.yScale(tick)"
            :stroke="theme.isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.05)'"
            stroke-dasharray="2 4"
          />
          <text
            :x="dimensions.width - scales.right + 8"
            :y="scales.yScale(tick) + 3"
            :fill="theme.isLight ? 'rgba(71, 85, 105, 0.9)' : 'rgba(156, 163, 175, 0.6)'"
            font-size="9"
            font-family="monospace"
          >
            {{ tick.toFixed(6) }}
          </text>
        </g>

        <rect
          v-for="(c, i) in candleSeries"
          :key="`volume-${i}`"
          :x="scales.xScale(i) - scales.stepWidth * 0.35"
          :y="dimensions.height - scales.bottom - scales.vScale(c.volume)"
          :width="scales.stepWidth * 0.7"
          :height="Math.max(1, scales.vScale(c.volume))"
          :fill="c.close >= c.open ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)'"
          :stroke="c.close >= c.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)'"
          stroke-width="0.5"
        />

        <g v-if="floorAreaPath.fill">
          <defs>
            <linearGradient id="pinkFloorGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#ef4444" :stop-opacity="theme.isLight ? 0.08 : 0.15" />
              <stop offset="100%" stop-color="#ef4444" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path :d="floorAreaPath.fill" fill="url(#pinkFloorGrad)" />
          <path
            :d="floorAreaPath.line"
            fill="none"
            stroke="#ef4444"
            stroke-width="1.5"
            stroke-dasharray="2 3"
          />
        </g>

        <g v-for="(c, i) in candleSeries" :key="`candle-${i}`">
          <line
            :x1="scales.xScale(i)"
            :y1="scales.yScale(c.high)"
            :x2="scales.xScale(i)"
            :y2="scales.yScale(c.low)"
            :stroke="c.close >= c.open ? '#10b981' : '#f43f5e'"
            stroke-width="1.2"
          />
          <rect
            :x="scales.xScale(i) - Math.max(3, scales.stepWidth * 0.7) / 2"
            :y="Math.min(scales.yScale(c.open), scales.yScale(c.close))"
            :width="Math.max(3, scales.stepWidth * 0.7)"
            :height="Math.max(1, Math.abs(scales.yScale(c.open) - scales.yScale(c.close)))"
            :fill="c.close >= c.open ? '#10b981' : '#f43f5e'"
            rx="0.5"
          />
        </g>

        <g>
          <line
            :x1="scales.left"
            :y1="scales.yScale(project.floorPrice)"
            :x2="dimensions.width - scales.right"
            :y2="scales.yScale(project.floorPrice)"
            stroke="#ef4444"
            :stroke-opacity="theme.isLight ? 0.3 : 0.4"
            stroke-width="1"
            stroke-dasharray="2 2"
          />
          <g
            :transform="`translate(${dimensions.width - scales.right}, ${scales.yScale(project.floorPrice) - 7.5})`"
          >
            <rect width="72" height="15" rx="2" fill="#ec4899" />
            <text
              x="4"
              y="10.5"
              fill="#ffffff"
              font-size="8"
              font-family="monospace"
              font-weight="bold"
            >
              Floor {{ project.floorPrice.toFixed(6) }}
            </text>
          </g>
        </g>

        <g>
          <line
            :x1="scales.left"
            :y1="scales.yScale(project.currentPrice)"
            :x2="dimensions.width - scales.right"
            :y2="scales.yScale(project.currentPrice)"
            stroke="#10b981"
            stroke-opacity="0.6"
            stroke-width="1.2"
          />
          <g
            :transform="`translate(${dimensions.width - scales.right}, ${scales.yScale(project.currentPrice) - 7.5})`"
          >
            <rect width="72" height="15" rx="2" fill="#10b981" />
            <text
              x="4"
              y="10.5"
              fill="#ffffff"
              font-size="8"
              font-family="monospace"
              font-weight="bold"
            >
              {{ project.currentPrice.toFixed(6) }}
            </text>
          </g>
        </g>

        <g v-if="hoverIndex !== null && inspectedCandle">
          <line
            :x1="scales.xScale(hoverIndex)"
            :y1="scales.top"
            :x2="scales.xScale(hoverIndex)"
            :y2="dimensions.height - scales.bottom"
            :stroke="theme.isLight ? 'rgba(0,0,0,0.2)' : 'rgba(255, 255, 255, 0.25)'"
            stroke-dasharray="3 3"
            stroke-width="1"
          />
          <line
            v-if="mouseY !== null"
            :x1="scales.left"
            :y1="mouseY"
            :x2="dimensions.width - scales.right"
            :y2="mouseY"
            :stroke="theme.isLight ? 'rgba(0,0,0,0.2)' : 'rgba(255, 255, 255, 0.25)'"
            stroke-dasharray="3 3"
            stroke-width="1"
          />
          <g
            v-if="inspectedCandle.time"
            :transform="`translate(${scales.xScale(hoverIndex) - 25}, ${dimensions.height - scales.bottom + 4})`"
          >
            <rect
              width="50"
              height="14"
              rx="2"
              :fill="theme.isLight ? '#f1f5f9' : '#1e293b'"
              :stroke="theme.isLight ? '#cbd5e1' : 'rgba(255,255,255,0.15)'"
              stroke-width="0.5"
            />
            <text
              x="25"
              y="10"
              text-anchor="middle"
              :fill="theme.isLight ? '#475569' : '#9ca3af'"
              font-size="8"
              font-family="sans-serif"
            >
              {{ inspectedCandle.time }}
            </text>
          </g>
        </g>

        <text
          v-for="(c, i) in candleSeries"
          v-show="c.time"
          :key="`x-label-${i}`"
          :x="scales.xScale(i)"
          :y="dimensions.height - 8"
          text-anchor="middle"
          :fill="theme.isLight ? 'rgba(71, 85, 105, 0.6)' : 'rgba(156, 163, 175, 0.4)'"
          font-size="9"
          font-family="sans-serif"
        >
          {{ c.time }}
        </text>
      </svg>

      <div class="pointer-events-none absolute bottom-10 left-5 flex items-center gap-1 opacity-20">
        <TrendingUp class="h-4 w-4" :class="theme.isLight ? 'text-slate-400' : 'text-white'" />
        <span
          class="font-mono text-[12px] font-bold tracking-widest uppercase"
          :class="theme.isLight ? 'text-slate-550' : 'text-white'"
        >
          AVM CHART ENG
        </span>
      </div>
    </div>
  </div>
</template>
