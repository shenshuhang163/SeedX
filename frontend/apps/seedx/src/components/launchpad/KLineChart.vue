<script setup lang="ts">
import {
  CandlestickSeries,
  createChart,
  HistogramSeries,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  LineSeries,
  LineStyle,
} from 'lightweight-charts';
import { Loader2, TrendingUp } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { fetchProjectKlines } from '@/api/projects';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { KlineBar, KlineInterval } from '@/types/api';
import type { Project } from '@/types/launchpad';
import {
  applyBarUpdate,
  isKlineUpdatedMessage,
  KLINE_PRICE_FORMAT,
  resolveKlineWsUrl,
  toCloseLinePoint,
  toTradeCandlestickPoint,
  toVolumePoint,
} from '@/utils/kline';

type Timeframe = Extract<KlineInterval, '1m' | '5m' | '1h' | '1d'>;

interface DisplayCandle {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const props = defineProps<{
  project: Project;
}>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const { stableTokenSymbol } = storeToRefs(useLaunchpadStore());

const timeframe = ref<Timeframe>('1d');
const chartContainerRef = ref<HTMLDivElement | null>(null);
const rawBars = ref<KlineBar[]>([]);
const klineLoading = ref(false);
const klineError = ref<string | null>(null);
const isCrosshairActive = ref(false);
const inspectedCandle = ref<DisplayCandle | null>(null);

let chart: IChartApi | null = null;
let closeLineSeries: ISeriesApi<'Line'> | null = null;
let candleSeries: ISeriesApi<'Candlestick'> | null = null;
let volumeSeries: ISeriesApi<'Histogram'> | null = null;
let floorPriceLine: IPriceLine | null = null;
let currentPriceLine: IPriceLine | null = null;
let resizeObserver: ResizeObserver | null = null;
let fetchSeq = 0;
let ws: WebSocket | null = null;
let wsSeq: number | null = null;
let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let wsIntentionalClose = false;

const timeframes: Timeframe[] = ['1m', '5m', '1h', '1d'];

function barToDisplay(bar: KlineBar): DisplayCandle {
  return {
    open: Number(bar.open),
    high: Number(bar.high),
    low: Number(bar.low),
    close: Number(bar.close),
    volume: Number(bar.volumeStable),
  };
}

function syncInspectedFromLastBar() {
  const last = rawBars.value[rawBars.value.length - 1];
  inspectedCandle.value = last ? barToDisplay(last) : null;
}

function getChartOptions() {
  const isLight = theme.value.isLight;
  return {
    layout: {
      background: { color: 'transparent' },
      textColor: isLight ? '#475569' : '#9ca3af',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 10,
    },
    grid: {
      vertLines: { color: isLight ? 'rgba(0, 0, 0, 0.04)' : 'rgba(255, 255, 255, 0.04)' },
      horzLines: { color: isLight ? 'rgba(0, 0, 0, 0.06)' : 'rgba(255, 255, 255, 0.05)' },
    },
    crosshair: {
      vertLine: {
        color: isLight ? 'rgba(15, 23, 42, 0.25)' : 'rgba(255, 255, 255, 0.25)',
        labelBackgroundColor: isLight ? '#e2e8f0' : '#1e293b',
      },
      horzLine: {
        color: isLight ? 'rgba(15, 23, 42, 0.25)' : 'rgba(255, 255, 255, 0.25)',
        labelBackgroundColor: isLight ? '#e2e8f0' : '#1e293b',
      },
    },
    rightPriceScale: {
      borderVisible: false,
      autoScale: true,
    },
    localization: {
      priceFormatter: (price: number) => price.toFixed(6),
    },
    timeScale: {
      borderVisible: false,
      timeVisible: true,
      secondsVisible: timeframe.value === '1m' || timeframe.value === '5m',
    },
    handleScroll: true,
    handleScale: true,
  };
}

function syncChartData(bars: KlineBar[]) {
  if (!closeLineSeries || !candleSeries || !volumeSeries) return;
  closeLineSeries.setData(bars.map(toCloseLinePoint));
  candleSeries.setData(
    bars.map(toTradeCandlestickPoint).filter((point): point is NonNullable<typeof point> => !!point),
  );
  volumeSeries.setData(bars.map(toVolumePoint));
  chart?.timeScale().fitContent();
}

function updatePriceLines() {
  if (!candleSeries) return;

  if (floorPriceLine) {
    candleSeries.removePriceLine(floorPriceLine);
    floorPriceLine = null;
  }
  if (currentPriceLine) {
    candleSeries.removePriceLine(currentPriceLine);
    currentPriceLine = null;
  }

  const floorPrice = Number(props.project.floorPrice);
  if (Number.isFinite(floorPrice)) {
    floorPriceLine = candleSeries.createPriceLine({
      price: floorPrice,
      color: '#ec4899',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'Floor',
    });
  }

  const currentPrice = Number(props.project.currentPrice);
  if (Number.isFinite(currentPrice)) {
    currentPriceLine = candleSeries.createPriceLine({
      price: currentPrice,
      color: '#10b981',
      lineWidth: 1,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title: '',
    });
  }
}

function initChart() {
  if (!chartContainerRef.value || chart) return;

  chart = createChart(chartContainerRef.value, {
    ...getChartOptions(),
    width: chartContainerRef.value.clientWidth,
    height: Math.max(chartContainerRef.value.clientHeight, 280),
  });

  closeLineSeries = chart.addSeries(LineSeries, {
    color: 'rgba(16, 185, 129, 0.55)',
    lineWidth: 2,
    priceFormat: KLINE_PRICE_FORMAT,
    priceLineVisible: false,
    lastValueVisible: false,
    crosshairMarkerVisible: true,
  });

  candleSeries = chart.addSeries(CandlestickSeries, {
    upColor: '#10b981',
    downColor: '#f43f5e',
    borderUpColor: '#10b981',
    borderDownColor: '#f43f5e',
    wickUpColor: '#10b981',
    wickDownColor: '#f43f5e',
    priceFormat: KLINE_PRICE_FORMAT,
  });

  volumeSeries = chart.addSeries(HistogramSeries, {
    priceScaleId: 'volume',
    priceFormat: { type: 'volume' },
  });

  chart.priceScale('volume').applyOptions({
    scaleMargins: { top: 0.78, bottom: 0 },
  });

  chart.subscribeCrosshairMove((param) => {
    if (!param.time || !param.point || !candleSeries) {
      isCrosshairActive.value = false;
      syncInspectedFromLastBar();
      return;
    }

    const candle = param.seriesData.get(candleSeries);
    const closePoint = closeLineSeries ? param.seriesData.get(closeLineSeries) : undefined;
    const volume = volumeSeries ? param.seriesData.get(volumeSeries) : undefined;
    const vol = volume && 'value' in volume ? Number(volume.value) : 0;

    if (candle && 'open' in candle) {
      isCrosshairActive.value = true;
      inspectedCandle.value = {
        open: Number(candle.open),
        high: Number(candle.high),
        low: Number(candle.low),
        close: Number(candle.close),
        volume: vol,
      };
      return;
    }

    if (closePoint && 'value' in closePoint) {
      const price = Number(closePoint.value);
      isCrosshairActive.value = true;
      inspectedCandle.value = {
        open: price,
        high: price,
        low: price,
        close: price,
        volume: vol,
      };
      return;
    }

    isCrosshairActive.value = false;
    syncInspectedFromLastBar();
  });

  if (rawBars.value.length) {
    syncChartData(rawBars.value);
  }
  updatePriceLines();
  syncInspectedFromLastBar();
}

function destroyChart() {
  chart?.remove();
  chart = null;
  closeLineSeries = null;
  candleSeries = null;
  volumeSeries = null;
  floorPriceLine = null;
  currentPriceLine = null;
}

function applyChartTheme() {
  if (!chart) return;
  chart.applyOptions(getChartOptions());
  updatePriceLines();
}

function clearWsReconnectTimer() {
  if (wsReconnectTimer != null) {
    clearTimeout(wsReconnectTimer);
    wsReconnectTimer = null;
  }
}

function scheduleWsReconnect() {
  clearWsReconnectTimer();
  wsReconnectTimer = setTimeout(() => {
    connectWs();
  }, 3_000);
}

function disconnectWs() {
  wsIntentionalClose = true;
  clearWsReconnectTimer();
  const address = props.project?.id;
  if (ws?.readyState === WebSocket.OPEN && address) {
    ws.send(JSON.stringify({ action: 'unsubscribe', project: address }));
  }
  ws?.close();
  ws = null;
  wsSeq = null;
}

function connectWs() {
  const address = props.project?.id;
  if (!address) return;

  disconnectWs();
  wsIntentionalClose = false;
  wsSeq = null;

  const url = resolveKlineWsUrl();
  if (!url) return;

  ws = new WebSocket(url);

  ws.onopen = () => {
    ws?.send(JSON.stringify({ action: 'subscribe', project: address }));
  };

  ws.onmessage = (event) => {
    try {
      const payload: unknown = JSON.parse(event.data);
      handleWsMessage(payload);
    } catch {
      // ignore malformed frames
    }
  };

  ws.onclose = () => {
    ws = null;
    if (!wsIntentionalClose) {
      void loadKlines({ silent: true });
      scheduleWsReconnect();
    }
  };

  ws.onerror = () => {
    ws?.close();
  };
}

function handleWsMessage(payload: unknown) {
  if (!isKlineUpdatedMessage(payload)) return;

  const address = props.project?.id;
  if (!address || payload.project.toLowerCase() !== address.toLowerCase()) return;
  if (payload.data.interval !== timeframe.value) return;

  if (wsSeq !== null && payload.sequence !== wsSeq + 1) {
    wsSeq = payload.sequence;
    void loadKlines({ silent: true });
    return;
  }
  wsSeq = payload.sequence;

  const nextBars = applyBarUpdate(rawBars.value, payload.data.bar);
  rawBars.value = nextBars;

  if (!closeLineSeries || !candleSeries || !volumeSeries) return;
  const bar = payload.data.bar;
  closeLineSeries.update(toCloseLinePoint(bar));
  if (!bar.synthetic) {
    candleSeries.update(toTradeCandlestickPoint(bar)!);
  }
  volumeSeries.update(toVolumePoint(bar));

  if (!isCrosshairActive.value) {
    syncInspectedFromLastBar();
  }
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
      limit: 500,
      fill: 'carry',
      priceBasis: 'curve_spot',
    });
    if (requestId !== fetchSeq) return;

    rawBars.value = res.bars ?? res.candles ?? [];
    wsSeq = null;
    syncChartData(rawBars.value);
    if (!isCrosshairActive.value) {
      syncInspectedFromLastBar();
    }
    if (!silent) klineError.value = null;
  } catch (error: any) {
    if (requestId !== fetchSeq) return;
    if (!silent || rawBars.value.length === 0) {
      klineError.value = error?.message || t('launchpad.detail.chart.loadFailed');
      if (!silent) rawBars.value = [];
    }
  } finally {
    if (requestId === fetchSeq && !silent) {
      klineLoading.value = false;
    }
  }
}

function handleVisibilityChange() {
  if (document.visibilityState === 'visible') {
    void loadKlines({ silent: true });
  }
}

function refreshKlineFeed() {
  void loadKlines();
  disconnectWs();
  connectWs();
}

watch(
  [() => props.project?.id, timeframe],
  () => {
    isCrosshairActive.value = false;
    refreshKlineFeed();
  },
  { immediate: true },
);

watch(
  () => [props.project.floorPrice, props.project.currentPrice] as const,
  () => {
    updatePriceLines();
  },
);

watch(
  () => theme.value.isLight,
  () => {
    applyChartTheme();
  },
);

onMounted(async () => {
  document.addEventListener('visibilitychange', handleVisibilityChange);
  await nextTick();
  initChart();

  if (!chartContainerRef.value) return;
  resizeObserver = new ResizeObserver((entries) => {
    if (!entries.length || !chart) return;
    const { width, height } = entries[0]!.contentRect;
    chart.applyOptions({
      width: Math.max(width, 300),
      height: Math.max(height, 280),
    });
  });
  resizeObserver.observe(chartContainerRef.value);
});

onUnmounted(() => {
  fetchSeq += 1;
  disconnectWs();
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  resizeObserver?.disconnect();
  destroyChart();
});

const hasBars = computed(() => rawBars.value.length > 0);
const displayCandle = computed(() => inspectedCandle.value);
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
      v-if="displayCandle"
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
            displayCandle.close >= displayCandle.open
              ? 'text-emerald-555 font-semibold'
              : 'text-rose-555 font-semibold'
          "
        >
          {{ displayCandle.open.toFixed(6) }}
        </span>
      </span>
      <span>
        High:
        <span class="text-emerald-555 font-semibold">{{ displayCandle.high.toFixed(6) }}</span>
      </span>
      <span>
        Low:
        <span class="text-rose-555 font-semibold">{{ displayCandle.low.toFixed(6) }}</span>
      </span>
      <span>
        Close:
        <span
          :class="
            displayCandle.close >= displayCandle.open
              ? 'text-emerald-555 font-semibold'
              : 'text-rose-555 font-semibold'
          "
        >
          {{ displayCandle.close.toFixed(6) }}
        </span>
      </span>
      <span>
        Vol:
        <span class="font-semibold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
          {{ displayCandle.volume.toLocaleString() }}
        </span>
      </span>
      <span
        v-if="isCrosshairActive"
        class="ml-auto rounded px-1"
        :class="theme.isLight ? 'bg-slate-200/60 text-slate-700' : 'bg-white/5 text-slate-500'"
      >
        {{ t('launchpad.detail.chart.history') }}
      </span>
    </div>

    <div class="relative flex-grow p-4" style="min-height: 280px">
      <div
        v-if="klineLoading && !hasBars"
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
        v-else-if="!hasBars"
        class="absolute inset-0 z-20 flex items-center justify-center px-6 text-center"
      >
        <p class="font-mono text-sm" :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'">
          {{ t('launchpad.detail.chart.empty') }}
        </p>
      </div>

      <div
        ref="chartContainerRef"
        class="absolute inset-0"
        :class="{ 'opacity-0 pointer-events-none': !hasBars && !klineError }"
      />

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
