<script setup lang="ts">
import {
  AreaSeries,
  CandlestickSeries,
  createChart,
  HistogramSeries,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  LineSeries,
  LineStyle,
  LineType,
} from 'lightweight-charts';
import { CandlestickChart, Loader2, TrendingDown, TrendingUp } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { fetchProjectKlines } from '@/api/projects';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { KlineBar, KlineFloorPoint, KlineInterval, KlineSummary } from '@/types/api';
import type { Project } from '@/types/launchpad';
import {
  applyBarUpdate,
  beijingParts,
  buildFloorStepSeries,
  chartTimeToMs,
  formatCompactAmount,
  formatKlinePrice,
  isKlineUpdatedMessage,
  resolveKlineWsUrl,
  resolvePriceDecimals,
  resolvePriceFormat,
  toCloseLinePoint,
  toTradeCandlestickPoint,
  toVolumePoint,
} from '@/utils/kline';
import { normalizeStablePrice } from '@/utils/projectMapper';

type Timeframe = Extract<KlineInterval, '1m' | '5m' | '1h' | '1d' | '1w' | '1mo'>;
type ChartType = 'candle' | 'line';

interface DisplayCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  floor: number | null;
}

const props = defineProps<{
  project: Project;
}>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const { publicConfig, stableTokenSymbol } = storeToRefs(useLaunchpadStore());

const timeframe = ref<Timeframe>('1d');
const chartType = ref<ChartType>('candle');
const chartContainerRef = ref<HTMLDivElement | null>(null);
const rawBars = ref<KlineBar[]>([]);
const floorPoints = ref<KlineFloorPoint[]>([]);
const summary = ref<KlineSummary | null>(null);
const klineLoading = ref(false);
const klineError = ref<string | null>(null);
const isCrosshairActive = ref(false);
const inspectedCandle = ref<DisplayCandle | null>(null);

let chart: IChartApi | null = null;
let closeLineSeries: ISeriesApi<'Line'> | null = null;
let candleSeries: ISeriesApi<'Candlestick'> | null = null;
let floorAreaSeries: ISeriesApi<'Area'> | null = null;
let volumeSeries: ISeriesApi<'Histogram'> | null = null;
let currentPriceLine: IPriceLine | null = null;
let resizeObserver: ResizeObserver | null = null;
let fetchSeq = 0;
let ws: WebSocket | null = null;
let wsSeq: number | null = null;
let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let wsIntentionalClose = false;

const timeframes: Timeframe[] = ['1m', '5m', '1h', '1d', '1w', '1mo'];
const MAX_BAR_SPACING = 20;

function resolveSummaryPrice(raw: string | undefined, fallback: number) {
  const value = normalizeStablePrice(raw, {
    stableDecimals: publicConfig.value?.stableTokenDecimals ?? 6,
    referencePrice: fallback,
  });
  if (value == null || value <= 0) return fallback;
  return value;
}

const headerPrice = computed(() =>
  resolveSummaryPrice(summary.value?.currentPrice, props.project.currentPrice),
);

const headerFloor = computed(() => {
  const fromSummary = Number(summary.value?.floorPrice);
  return Number.isFinite(fromSummary) && fromSummary > 0 ? fromSummary : props.project.floorPrice;
});

const priceDecimals = computed(() => resolvePriceDecimals(headerPrice.value));

const changePct = computed(() => {
  const pct = Number(summary.value?.change24hPct);
  return Number.isFinite(pct) ? pct : null;
});

const isUp = computed(() => (changePct.value ?? 0) >= 0);

const changePctText = computed(() => {
  const pct = changePct.value;
  if (pct === null) return '';
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
});

const tokenName = computed(() => summary.value?.tokenName || props.project.name);
const tokenSymbol = computed(() => summary.value?.tokenSymbol || props.project.symbol);
const tokenLogo = computed(() => summary.value?.logoUrl || props.project.brandImage);

function priceText(value: number) {
  return `${formatKlinePrice(value, priceDecimals.value)} ${stableTokenSymbol.value}`;
}

/** OHLC 信息栏空间紧张，稳定币符号只在行尾出现一次 */
function plainPrice(value: number) {
  return formatKlinePrice(value, priceDecimals.value);
}

function timeLabel(timeMs: number) {
  const parts = beijingParts(timeMs);
  if (timeframe.value === '1mo') {
    return t('launchpad.detail.chart.monthLabel', { year: parts.year, month: parts.month });
  }
  if (timeframe.value === '1d' || timeframe.value === '1w') {
    return t('launchpad.detail.chart.dayLabel', { month: parts.month, date: parts.date });
  }
  return t('launchpad.detail.chart.timeLabel', {
    month: parts.month,
    date: parts.date,
    hour: parts.hour,
    minute: parts.minute,
  });
}

function barToDisplay(bar: KlineBar): DisplayCandle {
  const floor = Number(bar.floorPrice);
  return {
    time: bar.time,
    open: Number(bar.open),
    high: Number(bar.high),
    low: Number(bar.low),
    close: Number(bar.close),
    volume: Number(bar.volumeStable),
    floor: Number.isFinite(floor) ? floor : null,
  };
}

function syncInspectedFromLastBar() {
  const last = rawBars.value[rawBars.value.length - 1];
  inspectedCandle.value = last ? barToDisplay(last) : null;
}

function getChartOptions() {
  const isLight = theme.value.isLight;
  const intraday =
    timeframe.value !== '1d' && timeframe.value !== '1w' && timeframe.value !== '1mo';
  return {
    layout: {
      background: { color: 'transparent' },
      textColor: isLight ? '#475569' : '#8a94a6',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 10,
    },
    grid: {
      vertLines: {
        color: isLight ? 'rgba(0, 0, 0, 0.04)' : 'rgba(255, 255, 255, 0.03)',
        style: LineStyle.Dotted,
      },
      horzLines: {
        color: isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.04)',
        style: LineStyle.Dotted,
      },
    },
    crosshair: {
      vertLine: {
        color: isLight ? 'rgba(15, 23, 42, 0.3)' : 'rgba(255, 255, 255, 0.3)',
        style: LineStyle.Dashed,
        labelBackgroundColor: isLight ? '#e2e8f0' : '#1e293b',
      },
      horzLine: {
        color: isLight ? 'rgba(15, 23, 42, 0.3)' : 'rgba(255, 255, 255, 0.3)',
        style: LineStyle.Dashed,
        labelBackgroundColor: isLight ? '#e2e8f0' : '#1e293b',
      },
    },
    rightPriceScale: {
      borderVisible: false,
      autoScale: true,
      scaleMargins: { top: 0.08, bottom: 0.26 },
    },
    localization: {
      priceFormatter: (price: number) => formatKlinePrice(price, priceDecimals.value),
    },
    timeScale: {
      borderVisible: false,
      timeVisible: intraday,
      secondsVisible: false,
      rightOffset: 6,
      // 固定 barSpacing 会覆盖 fitContent 的铺满结果，只约束上下限
      minBarSpacing: 0.4,
      maxBarSpacing: MAX_BAR_SPACING,
      lockVisibleTimeRangeOnResize: true,
    },
    handleScroll: true,
    handleScale: true,
  };
}

function syncChartData(bars: KlineBar[], options: { fit?: boolean } = {}) {
  if (!closeLineSeries || !candleSeries || !volumeSeries || !floorAreaSeries) return;
  closeLineSeries.setData(bars.map(toCloseLinePoint));
  candleSeries.setData(
    bars
      .map(toTradeCandlestickPoint)
      .filter((point): point is NonNullable<typeof point> => !!point),
  );
  volumeSeries.setData(bars.map(toVolumePoint));
  floorAreaSeries.setData(buildFloorStepSeries(bars, floorPoints.value));
  applyPriceFormat();
  if (options.fit !== false) resetVisibleRange(bars.length);
}

function resetVisibleRange(barCount: number) {
  const timeScale = chart?.timeScale();
  if (!timeScale || !barCount) return;

  timeScale.fitContent();

  // bar 数不足以铺满时 fitContent 会把蜡烛堆在左侧，改为贴右显示最新数据
  const width = chartContainerRef.value?.clientWidth ?? 0;
  const capacity = Math.floor(width / MAX_BAR_SPACING);
  if (capacity > barCount) {
    timeScale.setVisibleLogicalRange({ from: barCount - capacity, to: barCount + 2 });
  }
}

function applyPriceFormat() {
  const format = resolvePriceFormat(headerPrice.value);
  candleSeries?.applyOptions({ priceFormat: format });
  closeLineSeries?.applyOptions({ priceFormat: format });
  floorAreaSeries?.applyOptions({ priceFormat: format });
}

function applySeriesLayout() {
  if (!chart || !candleSeries || !closeLineSeries || !volumeSeries) return;
  const showCandles = chartType.value === 'candle';

  candleSeries.applyOptions({ visible: showCandles });
  volumeSeries.applyOptions({ visible: true });
  closeLineSeries.applyOptions({
    lineWidth: showCandles ? 1 : 2,
    lineStyle: showCandles ? LineStyle.Dotted : LineStyle.Solid,
    color: showCandles ? 'rgba(16, 185, 129, 0.5)' : '#10b981',
    lastValueVisible: !showCandles,
  });

  chart.priceScale('volume').applyOptions({
    scaleMargins: { top: 0.8, bottom: 0 },
  });
  chart.applyOptions(getChartOptions());
}

function updatePriceLines() {
  if (!candleSeries) return;

  if (currentPriceLine) {
    candleSeries.removePriceLine(currentPriceLine);
    currentPriceLine = null;
  }

  const currentPrice = headerPrice.value;
  if (Number.isFinite(currentPrice) && currentPrice > 0) {
    currentPriceLine = candleSeries.createPriceLine({
      price: currentPrice,
      color: '#10b981',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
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

  // 地板价：阶梯线 + 下方填充，永不平滑插值
  floorAreaSeries = chart.addSeries(AreaSeries, {
    lineColor: '#ff4d79',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    lineType: LineType.WithSteps,
    topColor: 'rgba(255, 77, 121, 0.16)',
    bottomColor: 'rgba(255, 77, 121, 0.12)',
    priceLineVisible: false,
    lastValueVisible: true,
    crosshairMarkerVisible: false,
    title: 'Floor',
  });

  closeLineSeries = chart.addSeries(LineSeries, {
    color: 'rgba(16, 185, 129, 0.5)',
    lineWidth: 1,
    lineStyle: LineStyle.Dotted,
    priceLineVisible: false,
    lastValueVisible: false,
    crosshairMarkerVisible: true,
  });

  candleSeries = chart.addSeries(CandlestickSeries, {
    upColor: '#26c281',
    downColor: '#f6465d',
    borderUpColor: '#26c281',
    borderDownColor: '#f6465d',
    wickUpColor: '#26c281',
    wickDownColor: '#f6465d',
    // 最新价标签由 currentPriceLine 统一提供，避免右轴出现两个绿色标签
    lastValueVisible: false,
    priceLineVisible: false,
  });

  volumeSeries = chart.addSeries(HistogramSeries, {
    priceScaleId: 'volume',
    priceFormat: { type: 'volume' },
    lastValueVisible: false,
    priceLineVisible: false,
  });

  chart.subscribeCrosshairMove((param) => {
    if (!param.time || !param.point || !candleSeries) {
      isCrosshairActive.value = false;
      syncInspectedFromLastBar();
      return;
    }

    const timeMs = chartTimeToMs(Number(param.time));
    const candle = param.seriesData.get(candleSeries);
    const closePoint = closeLineSeries ? param.seriesData.get(closeLineSeries) : undefined;
    const floorPoint = floorAreaSeries ? param.seriesData.get(floorAreaSeries) : undefined;
    const volume = volumeSeries ? param.seriesData.get(volumeSeries) : undefined;
    const vol = volume && 'value' in volume ? Number(volume.value) : 0;
    const floor = floorPoint && 'value' in floorPoint ? Number(floorPoint.value) : null;

    if (candle && 'open' in candle) {
      isCrosshairActive.value = true;
      inspectedCandle.value = {
        time: timeMs,
        open: Number(candle.open),
        high: Number(candle.high),
        low: Number(candle.low),
        close: Number(candle.close),
        volume: vol,
        floor,
      };
      return;
    }

    if (closePoint && 'value' in closePoint) {
      const price = Number(closePoint.value);
      isCrosshairActive.value = true;
      inspectedCandle.value = {
        time: timeMs,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: vol,
        floor,
      };
      return;
    }

    isCrosshairActive.value = false;
    syncInspectedFromLastBar();
  });

  applySeriesLayout();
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
  floorAreaSeries = null;
  volumeSeries = null;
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
  const socket = ws;
  ws = null;
  wsSeq = null;
  const address = props.project?.id;
  if (socket?.readyState === WebSocket.OPEN && address) {
    socket.send(JSON.stringify({ action: 'unsubscribe', project: address }));
  }
  socket?.close();
}

function connectWs() {
  const address = props.project?.id;
  if (!address) return;

  disconnectWs();
  wsIntentionalClose = false;
  wsSeq = null;

  const url = resolveKlineWsUrl();
  if (!url) return;

  const socket = new WebSocket(url);
  ws = socket;

  socket.onopen = () => {
    if (socket !== ws) return;
    socket.send(JSON.stringify({ action: 'subscribe', project: address }));
  };

  socket.onmessage = (event) => {
    if (socket !== ws) return;
    try {
      const payload: unknown = JSON.parse(event.data);
      handleWsMessage(payload);
    } catch {
      // ignore malformed frames
    }
  };

  socket.onclose = () => {
    if (socket !== ws) return;
    ws = null;
    if (!wsIntentionalClose) {
      void loadKlines({ silent: true });
      scheduleWsReconnect();
    }
  };

  socket.onerror = () => {
    if (socket !== ws) return;
    socket.close();
  };
}

function appendFloorPoint(point: KlineFloorPoint) {
  const last = floorPoints.value[floorPoints.value.length - 1];
  if (!last) {
    floorPoints.value = [point];
    return;
  }
  if (point.time < last.time) return;
  floorPoints.value =
    point.time === last.time
      ? [...floorPoints.value.slice(0, -1), point]
      : [...floorPoints.value, point];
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

  if (payload.data.summary) summary.value = payload.data.summary;
  if (payload.data.floorPoint) appendFloorPoint(payload.data.floorPoint);

  const nextBars = applyBarUpdate(rawBars.value, payload.data.bar);
  rawBars.value = nextBars;

  if (!closeLineSeries || !candleSeries || !volumeSeries || !floorAreaSeries) return;
  const bar = payload.data.bar;
  closeLineSeries.update(toCloseLinePoint(bar));
  if (!bar.synthetic) {
    candleSeries.update(toTradeCandlestickPoint(bar)!);
  }
  volumeSeries.update(toVolumePoint(bar));
  floorAreaSeries.setData(buildFloorStepSeries(nextBars, floorPoints.value));
  updatePriceLines();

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
    floorPoints.value = res.floorSeries ?? [];
    summary.value = res.summary ?? null;
    wsSeq = null;
    syncChartData(rawBars.value, { fit: !silent });
    updatePriceLines();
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
    // silent 请求也会 bump fetchSeq；若仅在非 silent 时清 loading，会与 WS 重连竞态导致永久 loading
    if (requestId === fetchSeq) {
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

watch(chartType, () => {
  applySeriesLayout();
});

watch(
  () => [props.project.floorPrice, props.project.currentPrice] as const,
  () => {
    applyPriceFormat();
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
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-2 transition-colors"
      :class="theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.01]'"
    >
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div class="flex items-center gap-1.5">
          <img
            v-if="tokenLogo"
            :src="tokenLogo"
            :alt="`${tokenName} logo`"
            referrerpolicy="no-referrer"
            class="h-5 w-5 shrink-0 rounded-full border object-cover"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
          />
          <div class="flex flex-col leading-tight">
            <span
              class="font-sans text-[13px] font-extrabold"
              :class="theme.isLight ? 'text-slate-900' : 'text-white'"
            >
              {{ tokenName }}
            </span>
            <span class="font-mono text-[10px] font-bold text-slate-500 uppercase">
              {{ tokenSymbol }}
            </span>
          </div>
        </div>

        <div
          class="flex items-center gap-3 border-l pl-3 font-mono text-[11px]"
          :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
        >
          <div>
            <span
              class="mr-1"
              :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-500'"
            >
              {{ t('launchpad.detail.chart.price') }}
            </span>
            <span class="font-bold" :class="theme.isLight ? 'text-slate-950' : 'text-white'">
              {{ priceText(headerPrice) }}
            </span>
          </div>
          <div>
            <span
              class="mr-1"
              :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-500'"
            >
              {{ t('launchpad.detail.chart.floor') }}
            </span>
            <span class="font-bold text-[#ff5c8a]">{{ priceText(headerFloor) }}</span>
          </div>
          <div
            v-if="changePct !== null"
            class="flex items-center gap-0.5 font-bold"
            :class="isUp ? 'text-emerald-500' : 'text-rose-500'"
          >
            <TrendingUp v-if="isUp" class="h-3.5 w-3.5" />
            <TrendingDown v-else class="h-3.5 w-3.5" />
            <span>{{ changePctText }}</span>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <div
          class="flex items-center rounded-lg border p-0.5"
          :class="theme.isLight ? 'border-slate-200 bg-slate-100' : 'border-white/10 bg-[#070A08]'"
        >
          <button
            type="button"
            class="cursor-pointer rounded-md px-1.5 py-1 transition-all"
            :class="
              chartType === 'line'
                ? theme.isLight
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'bg-white/10 text-white'
                : 'text-slate-500 hover:text-slate-300'
            "
            :title="t('launchpad.detail.chart.lineMode')"
            @click="chartType = 'line'"
          >
            <TrendingUp class="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            class="cursor-pointer rounded-md px-1.5 py-1 transition-all"
            :class="
              chartType === 'candle'
                ? theme.isLight
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'bg-white/10 text-white'
                : 'text-slate-500 hover:text-slate-300'
            "
            :title="t('launchpad.detail.chart.candleMode')"
            @click="chartType = 'candle'"
          >
            <CandlestickChart class="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          class="flex items-center rounded-lg border p-0.5"
          :class="theme.isLight ? 'border-slate-200 bg-slate-100' : 'border-white/10 bg-[#070A08]'"
        >
          <button
            v-for="tf in timeframes"
            :key="tf"
            type="button"
            class="cursor-pointer rounded-md px-2 py-1 font-mono text-[11px] font-bold transition-all"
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
      </div>
    </div>

    <div
      v-if="displayCandle"
      class="z-10 flex items-center gap-x-2.5 overflow-x-auto border-b px-4 py-1 font-mono text-[10px] whitespace-nowrap transition-colors"
      :class="
        theme.isLight
          ? 'border-slate-200 bg-slate-50/80 text-slate-700'
          : 'border-white/5 bg-[#070A08]/60 text-slate-400'
      "
    >
      <span :class="theme.isLight ? 'font-bold text-slate-700' : 'font-bold text-slate-300'">
        {{ timeLabel(displayCandle.time) }}
      </span>
      <span>
        {{ t('launchpad.detail.chart.open') }}
        <span
          :class="
            displayCandle.close >= displayCandle.open
              ? 'text-emerald-555 font-semibold'
              : 'text-rose-555 font-semibold'
          "
        >
          {{ plainPrice(displayCandle.open) }}
        </span>
      </span>
      <span>
        {{ t('launchpad.detail.chart.high') }}
        <span class="text-emerald-555 font-semibold">{{ plainPrice(displayCandle.high) }}</span>
      </span>
      <span>
        {{ t('launchpad.detail.chart.low') }}
        <span class="text-rose-555 font-semibold">{{ plainPrice(displayCandle.low) }}</span>
      </span>
      <span>
        {{ t('launchpad.detail.chart.close') }}
        <span
          :class="
            displayCandle.close >= displayCandle.open
              ? 'text-emerald-555 font-semibold'
              : 'text-rose-555 font-semibold'
          "
        >
          {{ plainPrice(displayCandle.close) }}
        </span>
      </span>
      <span v-if="displayCandle.floor !== null">
        {{ t('launchpad.detail.chart.floor') }}
        <span class="font-semibold text-[#ff4d79]">{{ plainPrice(displayCandle.floor) }}</span>
      </span>
      <span>
        {{ t('launchpad.detail.chart.volume') }}
        <span class="font-semibold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
          {{ formatCompactAmount(displayCandle.volume) }}
        </span>
      </span>
      <span class="text-slate-500">{{ stableTokenSymbol }}</span>
      <span
        class="ml-auto flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-bold"
        :class="
          isCrosshairActive
            ? theme.isLight
              ? 'bg-slate-200/60 text-slate-700'
              : 'bg-white/5 text-slate-500'
            : theme.isLight
              ? 'bg-emerald-50 text-emerald-700'
              : 'bg-[#10b981]/10 text-emerald-400'
        "
      >
        <span
          v-if="!isCrosshairActive"
          class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500"
        />
        {{
          isCrosshairActive ? t('launchpad.detail.chart.history') : t('launchpad.detail.chart.live')
        }}
      </span>
    </div>

    <div class="relative flex-grow px-1 py-1" style="min-height: 480px">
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
        :class="{ 'pointer-events-none opacity-0': !hasBars && !klineError }"
      />

      <div
        class="pointer-events-none absolute bottom-6 left-2 flex items-center gap-1 opacity-[0.08]"
      >
        <TrendingUp class="h-3 w-3" :class="theme.isLight ? 'text-slate-400' : 'text-white'" />
        <span
          class="font-mono text-[9px] font-bold tracking-widest uppercase"
          :class="theme.isLight ? 'text-slate-550' : 'text-white'"
        >
          AVM
        </span>
      </div>
    </div>
  </div>
</template>
