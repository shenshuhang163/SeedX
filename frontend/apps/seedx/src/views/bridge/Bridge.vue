<template>
  <div
    class="bridge-page animate-fade-in space-y-6 py-2 text-left"
    :class="{ 'bridge-page--light': theme.isLight }"
  >
    <header class="bridge-header">
      <div class="seedx-page-kicker">{{ t('launchpad.bridge.kicker') }}</div>
      <div class="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <h1 class="seedx-page-title">{{ t('launchpad.nav.bridge') }}</h1>
          <p class="seedx-page-description hidden">
            {{ t('launchpad.bridge.desc') }}
          </p>
        </div>
        <div class="bridge-network-status !hidden">
          <span class="bridge-status-dot" />
          {{ t('launchpad.bridge.routerOnline') }}
        </div>
      </div>
    </header>

    <section class="bridge-card">
      <div
        class="!hidden flex items-start justify-between gap-4 border-b border-[var(--bridge-line)] pb-5"
      >
        <div>
          <!-- <div class="bridge-section-index">{{ t('launchpad.bridge.sectionRoute') }}</div> -->
          <h2 class="mt-2 text-lg font-medium">
            {{ t('launchpad.bridge.configureTransfer') }}
          </h2>
        </div>
        <!-- <div class="bridge-verified">
          <ShieldCheck class="h-3.5 w-3.5" />
          {{ t('launchpad.bridge.verified') }}
        </div> -->
      </div>

      <p class="mt-5 hidden text-sm leading-6 text-[var(--bridge-muted)]">
        {{ t('launchpad.bridge.routeHint') }}
      </p>

      <div v-if="configLoading" class="bridge-loading mt-6">
        <Loader2 class="h-4 w-4 animate-spin" />
        {{ t('launchpad.bridge.configLoading') }}
      </div>

      <div
        v-else-if="!bridgeConfig?.enabled"
        class="mt-6 rounded-xl border border-amber-400/20 bg-amber-400/10 p-4 text-sm text-amber-700 dark:text-amber-200"
      >
        {{ disabledReason || t('launchpad.bridge.disabled') }}
      </div>

      <template v-else>
        <!-- <div
          class="mt-5 border p-3 font-mono text-xs"
          :class="
            isMainnetMode
              ? 'border-red-400/30 bg-red-400/10 text-red-700 dark:text-red-200'
              : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-700 dark:text-emerald-200'
          "
        >
          {{
            isMainnetMode
              ? t('launchpad.bridge.mainnetWarning')
              : t('launchpad.bridge.testnetWarning')
          }}
        </div> -->

        <a-form layout="vertical" class="mt-6">
          <a-form-item class="!my-5" :label="t('launchpad.bridge.directionRoute')">
            <a-select
              v-model:value="selectedPairKey"
              class="bridge-input"
              :disabled="configLoading || executing"
              :options="pairOptions"
            />
          </a-form-item>

          <div v-if="selectedRoute" class="bridge-route-preview">
            <div>
              <span class="bridge-route-caption">{{ t('launchpad.bridge.originNetwork') }}</span>
              <strong>{{ selectedRoute.originChainName }}</strong>
              <small>{{ selectedRoute.originSymbol }}</small>
            </div>
            <div class="bridge-route-line">
              <span />
              <button
                type="button"
                class="bridge-route-swap"
                :disabled="!reversedRouteKey || executing"
                :title="
                  reversedRouteKey
                    ? t('launchpad.bridge.swapDirection')
                    : t('launchpad.bridge.swapUnavailable')
                "
                :aria-label="t('launchpad.bridge.swapDirection')"
                @click="swapDirection"
              >
                <ArrowRightLeft class="h-4 w-4" />
              </button>
              <span />
            </div>
            <div class="text-right">
              <span class="bridge-route-caption">{{ t('launchpad.bridge.destNetwork') }}</span>
              <strong>{{ selectedRoute.destinationChainName }}</strong>
              <small>{{ selectedRoute.destinationSymbol }}</small>
            </div>
          </div>

          <a-form-item
            class="!my-2"
            :label="`${t('launchpad.bridge.sourceAmount')}${
              selectedRoute ? ` (${selectedRoute.originSymbol})` : ''
            }`"
          >
            <a-input
              v-model:value="amount"
              class="bridge-input font-mono"
              inputmode="decimal"
              :disabled="executing || !selectedRoute"
              :placeholder="selectedRoute?.originDecimals === 18 ? '0.001' : '100.00'"
              @input="handleAmountInput"
            />
          </a-form-item>

          <p v-if="configError" class="mt-3 text-sm text-red-500">{{ configError }}</p>

          <div class="mt-6 flex flex-wrap gap-3 border-t border-[var(--bridge-line)] pt-5">
            <a-button
              v-if="!store.walletConnected"
              type="primary"
              html-type="button"
              class="bridge-primary"
              :loading="store.walletConnecting"
              :disabled="store.walletConnecting"
              @click="store.connectWallet()"
            >
              {{ t('launchpad.wallet.connect') }}
            </a-button>
            <a-button
              v-else
              type="primary"
              html-type="button"
              class="bridge-primary"
              :loading="quoteLoading"
              :disabled="quoteLoading || !amount || !selectedRoute || executing"
              @click="loadQuote"
            >
              {{ t('launchpad.bridge.getQuote') }}
            </a-button>
          </div>
        </a-form>
      </template>
    </section>

    <section v-if="quote && quotedRoute" class="bridge-card bridge-quote space-y-5">
      <div class="flex items-center justify-between border-b border-[var(--bridge-line)] pb-4">
        <div>
          <div class="bridge-section-index">{{ t('launchpad.bridge.sectionQuote') }}</div>
          <h2 class="mt-2 text-lg font-medium">{{ t('launchpad.bridge.quoteDetails') }}</h2>
        </div>
        <span class="bridge-live-badge">
          <CircleDot class="h-3 w-3" />
          {{ t('launchpad.bridge.liveBadge') }}
        </span>
      </div>

      <div class="bridge-quote-grid">
        <div class="bridge-stat">
          <span>{{ t('launchpad.bridge.quote.source') }}</span>
          {{ quotedRoute.originChainName }} / {{ quotedRoute.originSymbol }}
        </div>
        <div class="bridge-stat">
          <span>{{ t('launchpad.bridge.quote.destination') }}</span>
          {{ quotedRoute.destinationChainName }} / {{ quotedRoute.destinationSymbol }}
        </div>
        <div class="bridge-stat bridge-stat--accent">
          <span>{{ t('launchpad.bridge.quote.estimatedOutput') }}</span>
          {{ outputAmount }} {{ quotedRoute.destinationSymbol }}
        </div>
        <div class="bridge-stat">
          <span>{{ t('launchpad.bridge.quote.minimumOutput') }}</span>
          {{ minimumAmount }} {{ quotedRoute.destinationSymbol }}
        </div>
        <div class="bridge-stat">
          <span>{{ t('launchpad.bridge.quote.estimatedTime') }}</span>
          {{ estimatedTime }}
        </div>
        <div class="bridge-stat truncate" :title="quotedWallet">
          <span>{{ t('launchpad.bridge.quote.recipient') }}</span>
          {{ quotedWallet }}
        </div>
        <div class="bridge-stat truncate sm:col-span-2" :title="quoteOrderId">
          <span>{{ t('launchpad.bridge.seedxOrder') }}</span>
          {{ quoteOrderId }}
        </div>
      </div>

      <div
        class="rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-xs text-amber-700 dark:text-amber-200"
      >
        {{ t('launchpad.bridge.executeWarning') }}
      </div>

      <a-button
        type="primary"
        html-type="button"
        class="bridge-primary"
        :loading="executing"
        :disabled="executing || executionStarted"
        @click="executeBridge"
      >
        {{ executing ? progressText : t('launchpad.bridge.executeSteps') }}
      </a-button>
    </section>

    <section v-if="statusText || activeOrderId" class="bridge-card text-sm">
      <div class="bridge-section-index">{{ t('launchpad.bridge.sectionStatus') }}</div>
      <div class="mt-3 flex items-center gap-2 font-semibold">
        <span class="bridge-status-dot" />
        {{ statusText }}
      </div>
      <!-- <div v-if="activeOrderId" class="mt-2 font-mono text-xs break-all text-slate-500">
        {{ t('launchpad.bridge.order') }}: {{ activeOrderId }}
      </div>
      <div
        v-for="hash in txHashes"
        :key="hash"
        class="mt-2 font-mono text-xs break-all text-slate-500"
      >
        {{ hash }}
      </div> -->
      <!-- <p v-if="bridgeSubmitted" class="mt-3 text-xs text-slate-500">
        {{
          activeRouteIsMainnet
            ? t('launchpad.bridge.mainnetVerifyHint')
            : isMainnetMode
              ? t('launchpad.bridge.mainnetDestHint')
              : t('launchpad.bridge.testnetSuccessHint')
        }}
      </p> -->
    </section>
  </div>
</template>

<script setup lang="ts">
import {
  assertRelayQuoteSafe,
  assertSufficientOriginTokenBalance,
  executeRelayQuote,
  formatTokenUnits,
  getRobinhoodDestinationBalance,
  InsufficientOriginBalanceError,
  parseTokenUnits,
  type RelayQuote,
  type RelayQuoteExpectation,
  ROBINHOOD_BRIDGE_CHAIN_ID,
} from '@packages/web3';
import { message } from 'ant-design-vue';
import { ArrowRightLeft, CircleDot, Loader2, ShieldCheck } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import {
  type BridgeConfig,
  type BridgeRoute,
  bridgeRouteKey,
  fetchBridgeConfig,
  fetchBridgeQuote,
  type NormalizedBridgeStatus,
  recordBridgeTransactions,
  waitForBridgeStatus,
} from '@/api/bridge';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';

const RECENT_ORDER_STORAGE_KEY = 'seedx:bridge:recent-order:v1';

interface StoredBridgeOrder {
  version: 1;
  orderId: string;
  wallet: string;
  routeKey: string;
  txHashes: string[];
  status: NormalizedBridgeStatus | 'quoted';
  updatedAt: string;
}

const store = useLaunchpadStore();
const { theme } = useLaunchpadTheme();
const { t } = useI18n();
const bridgeConfig = ref<BridgeConfig | null>(null);
const configLoading = ref(true);
const configError = ref('');
const selectedRouteKey = ref('');
const amount = ref('');
const quote = ref<RelayQuote | null>(null);
const quotedRoute = ref<BridgeRoute | null>(null);
const quotedAmountUnits = ref('');
const quotedWallet = ref('');
const quoteOrderId = ref('');
const quoteLoading = ref(false);
const executing = ref(false);
const executionStarted = ref(false);
const progressText = ref('');
const statusText = ref('');
const txHashes = ref<string[]>([]);
const bridgeSubmitted = ref(false);
const activeOrderId = ref('');
const activeRoute = ref<BridgeRoute | null>(null);
const restoredOrderId = ref('');
/** 执行前的目标链余额快照，复核时用增量而不是绝对余额判断到账。 */
const destinationBalanceBefore = ref<bigint | null>(null);
const quotedMinimumUnits = ref('');
let pollingController: AbortController | null = null;
let quoteRequestVersion = 0;

const routes = computed(() => bridgeConfig.value?.routes || []);
/** 同一币对的正反两条路线折叠成一个选项，方向交由双箭头切换。 */
const routePairs = computed(() => {
  const pairs = new Map<string, BridgeRoute>();
  for (const route of routes.value) {
    const key = routePairKey(route);
    if (!pairs.has(key)) pairs.set(key, route);
  }
  return pairs;
});
const pairOptions = computed(() =>
  [...routePairs.value].map(([key, route]) => ({
    label: pairLabel(route),
    value: key,
  })),
);
const selectedRoute = computed(
  () => routes.value.find((route) => bridgeRouteKey(route) === selectedRouteKey.value) || null,
);
const selectedPairKey = computed({
  get: () => (selectedRoute.value ? routePairKey(selectedRoute.value) : ''),
  set: (key: string) => {
    const route = routes.value.find((candidate) => routePairKey(candidate) === key);
    if (!route) return;
    resetOrderTracking();
    selectedRouteKey.value = bridgeRouteKey(route);
  },
});
const reversedRouteKey = computed(() => {
  const route = selectedRoute.value;
  if (!route) return '';
  const reversed = routes.value.find(
    (candidate) =>
      candidate.originChainId === route.destinationChainId &&
      candidate.destinationChainId === route.originChainId &&
      candidate.originCurrency.toLowerCase() === route.destinationCurrency.toLowerCase() &&
      candidate.destinationCurrency.toLowerCase() === route.originCurrency.toLowerCase(),
  );
  return reversed ? bridgeRouteKey(reversed) : '';
});
const isMainnetMode = computed(() => {
  const mode = bridgeConfig.value?.mode.toLowerCase() || '';
  return mode === 'mainnet' || mode === 'production' || mode === 'prod';
});
const activeRouteIsMainnet = computed(() => isRobinhoodMainnetRoute(activeRoute.value));
const disabledReason = computed(
  () => bridgeConfig.value?.disabledReason || store.publicConfig?.bridgeDisabledReason || '',
);

function isRobinhoodMainnetRoute(route: BridgeRoute | null) {
  return !!route && route.destinationChainId === ROBINHOOD_BRIDGE_CHAIN_ID;
}

function routePairKey(route: BridgeRoute) {
  return [
    `${route.originChainId}:${route.originCurrency.toLowerCase()}`,
    `${route.destinationChainId}:${route.destinationCurrency.toLowerCase()}`,
  ]
    .sort()
    .join('<->');
}

function pairLabel(route: BridgeRoute) {
  return `${route.originChainName} ${route.originSymbol} ⇄ ${route.destinationChainName} ${route.destinationSymbol}`;
}

function swapDirection() {
  if (executing.value) return;
  if (!reversedRouteKey.value) {
    message.warning(t('launchpad.bridge.swapUnavailable'));
    return;
  }
  resetOrderTracking();
  selectedRouteKey.value = reversedRouteKey.value;
}

function clearQuote() {
  quoteRequestVersion += 1;
  quote.value = null;
  quotedRoute.value = null;
  quotedAmountUnits.value = '';
  quotedWallet.value = '';
  quoteOrderId.value = '';
  executionStarted.value = false;
}

/** 用户开始新一轮操作时丢弃上一笔的状态展示与轮询，执行中的交易不受影响。 */
function resetOrderTracking() {
  if (executing.value) return;
  pollingController?.abort();
  pollingController = null;
  activeOrderId.value = '';
  activeRoute.value = null;
  statusText.value = '';
  progressText.value = '';
  txHashes.value = [];
  bridgeSubmitted.value = false;
  executionStarted.value = false;
}

function handleAmountInput() {
  clearQuote();
  resetOrderTracking();
}

function expectationFor(
  route: BridgeRoute,
  wallet: string,
  originAmount: string,
): RelayQuoteExpectation {
  return {
    user: wallet,
    originChainId: route.originChainId,
    originCurrency: route.originCurrency,
    originAmount,
    destinationChainId: route.destinationChainId,
    destinationCurrency: route.destinationCurrency,
  };
}

function formatQuoteUnits(value: string | undefined, decimals: number) {
  if (!value) return '-';
  try {
    return formatTokenUnits(value, decimals);
  } catch {
    return '-';
  }
}

const outputAmount = computed(() =>
  formatQuoteUnits(
    quote.value?.details?.currencyOut?.amount,
    quotedRoute.value?.destinationDecimals || 0,
  ),
);
const minimumAmount = computed(() =>
  formatQuoteUnits(
    quote.value?.details?.currencyOut?.minimumAmount,
    quotedRoute.value?.destinationDecimals || 0,
  ),
);
const estimatedTime = computed(() => {
  const seconds = quote.value?.details?.timeEstimate;
  if (!seconds) return '-';
  return t('launchpad.bridge.estimatedMinutes', { n: Math.ceil(seconds / 60) });
});

function readRecentOrder() {
  try {
    const raw = localStorage.getItem(RECENT_ORDER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredBridgeOrder;
    if (
      parsed.version !== 1 ||
      !parsed.orderId ||
      !/^0x[a-fA-F0-9]{40}$/.test(parsed.wallet) ||
      !parsed.routeKey ||
      !Array.isArray(parsed.txHashes)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearRecentOrder() {
  try {
    localStorage.removeItem(RECENT_ORDER_STORAGE_KEY);
  } catch {
    // 存储不可用时无需处理，恢复逻辑本身也会跳过非法记录。
  }
}

function isTerminalOrderStatus(status: StoredBridgeOrder['status']) {
  return status === 'success' || status === 'refunded' || status === 'failed';
}

function persistRecentOrder(status: StoredBridgeOrder['status']) {
  if (isTerminalOrderStatus(status)) {
    clearRecentOrder();
    return;
  }
  const route = activeRoute.value || quotedRoute.value;
  const orderId = activeOrderId.value || quoteOrderId.value;
  const wallet = quotedWallet.value || store.walletAddress;
  if (!route || !orderId || !wallet) return;
  const stored: StoredBridgeOrder = {
    version: 1,
    orderId,
    wallet: wallet.toLowerCase(),
    routeKey: bridgeRouteKey(route),
    txHashes: [...new Set(txHashes.value)],
    status,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(RECENT_ORDER_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // 隐私模式或存储额度不足不应阻断链上流程。
  }
}

function statusLabel(status: NormalizedBridgeStatus) {
  return t(`launchpad.bridge.status.${status}`);
}

async function finishSuccessfulOrder(route: BridgeRoute, wallet: string) {
  if (isRobinhoodMainnetRoute(route)) {
    try {
      const balance = await getRobinhoodDestinationBalance(wallet, route.destinationCurrency);
      statusText.value = t('launchpad.bridge.successMainnetBalance', {
        symbol: route.destinationSymbol,
        balance,
      });
    } catch {
      statusText.value = t('launchpad.bridge.balanceCheckFailed');
    }
    return;
  }
  statusText.value = isMainnetMode.value
    ? t('launchpad.bridge.successCompleted', { chain: route.destinationChainName })
    : t('launchpad.bridge.successTestnet', { chain: route.destinationChainName });
}

async function monitorOrder(orderId: string, route: BridgeRoute, wallet: string) {
  pollingController?.abort();
  pollingController = new AbortController();
  const controller = pollingController;
  try {
    const result = await waitForBridgeStatus(
      orderId,
      (status, payload) => {
        const backendHashes = [
          payload.order?.sourceTxHash,
          payload.order?.destinationTxHash,
        ].filter((hash): hash is string => !!hash && /^0x[a-fA-F0-9]{64}$/.test(hash));
        txHashes.value = [...new Set([...txHashes.value, ...backendHashes])];
        statusText.value = statusLabel(status);
        persistRecentOrder(status);
      },
      600000,
      controller.signal,
    );
    if (result.status === 'success') {
      await finishSuccessfulOrder(route, wallet);
    }
    persistRecentOrder(result.status);
    return result;
  } finally {
    if (pollingController === controller) pollingController = null;
  }
}

async function loadQuote() {
  const route = selectedRoute.value;
  if (!route || !bridgeConfig.value?.enabled) return;
  resetOrderTracking();
  const requestVersion = ++quoteRequestVersion;
  quoteLoading.value = true;
  try {
    const wallet = store.walletAddress;
    const originAmount = parseTokenUnits(amount.value, route.originDecimals);
    await assertSufficientOriginTokenBalance({
      wallet,
      chainId: route.originChainId,
      currency: route.originCurrency,
      amount: originAmount,
      decimals: route.originDecimals,
      symbol: route.originSymbol,
      chainName: route.originChainName,
    });
    const response = await fetchBridgeQuote({
      recipient: wallet,
      originChainId: route.originChainId,
      originCurrency: route.originCurrency,
      destinationChainId: route.destinationChainId,
      destinationCurrency: route.destinationCurrency,
      amount: originAmount,
    });
    const accounts = window.ethereum
      ? ((await window.ethereum.request({ method: 'eth_accounts' })) as string[])
      : [];
    if (
      requestVersion !== quoteRequestVersion ||
      store.walletAddress.toLowerCase() !== wallet.toLowerCase() ||
      accounts[0]?.toLowerCase() !== wallet.toLowerCase()
    ) {
      throw new Error(t('launchpad.bridge.quoteStale'));
    }
    if (!response.orderId) throw new Error(t('launchpad.bridge.missingOrderId'));
    assertRelayQuoteSafe(response.quote, expectationFor(route, wallet, originAmount));

    quote.value = response.quote;
    quotedRoute.value = route;
    quotedAmountUnits.value = originAmount;
    quotedWallet.value = wallet;
    quoteOrderId.value = response.orderId;
    activeOrderId.value = response.orderId;
    activeRoute.value = route;
    bridgeSubmitted.value = false;
    statusText.value = t('launchpad.bridge.quoteCreated');
    txHashes.value = [];
    persistRecentOrder('quoted');
  } catch (error: any) {
    const insufficient =
      error instanceof InsufficientOriginBalanceError ||
      error?.name === 'InsufficientOriginBalanceError'
        ? t('launchpad.bridge.insufficientOriginBalance', {
            chain: error.chainName,
            symbol: error.symbol,
            required: error.required,
            available: error.available,
          })
        : '';
    message.error(
      insufficient ||
        error?.response?.data?.message ||
        error?.message ||
        t('launchpad.bridge.quoteFailed'),
    );
  } finally {
    quoteLoading.value = false;
  }
}

async function executeBridge() {
  const relayQuote = quote.value;
  const route = quotedRoute.value;
  const orderId = quoteOrderId.value;
  const wallet = quotedWallet.value;
  const originAmount = quotedAmountUnits.value;
  if (!relayQuote || !route || !orderId || !wallet || !originAmount) return;

  executing.value = true;
  executionStarted.value = true;
  bridgeSubmitted.value = false;
  activeOrderId.value = orderId;
  activeRoute.value = route;
  try {
    const hashes = await executeRelayQuote(
      relayQuote,
      expectationFor(route, wallet, originAmount),
      async ({ stepId, itemIndex, phase, txHash }) => {
        progressText.value = `${stepId} #${itemIndex + 1} · ${phase}`;
        if (phase === 'submitted' && txHash) {
          if (!txHashes.value.includes(txHash)) txHashes.value.push(txHash);
          persistRecentOrder('processing');
          try {
            await recordBridgeTransactions(orderId, { sourceTxHash: txHash });
          } catch {
            message.warning(t('launchpad.bridge.hashReportFailed'));
          }
        }
      },
    );
    txHashes.value = [...new Set([...txHashes.value, ...hashes])];
    bridgeSubmitted.value = true;
    statusText.value = t('launchpad.bridge.sourceConfirmed');
    persistRecentOrder('source_confirmed');
    await monitorOrder(orderId, route, wallet);
  } catch (error: any) {
    if (error?.name !== 'AbortError') {
      statusText.value = error?.message || t('launchpad.bridge.executeFailed');
      message.error(statusText.value);
    }
  } finally {
    executing.value = false;
    if (txHashes.value.length === 0) executionStarted.value = false;
  }
}

async function tryRestoreRecentOrder() {
  const wallet = store.walletAddress;
  if (!wallet || !bridgeConfig.value?.enabled) return;
  const stored = readRecentOrder();
  if (
    !stored ||
    stored.wallet !== wallet.toLowerCase() ||
    stored.orderId === restoredOrderId.value
  ) {
    return;
  }
  if (isTerminalOrderStatus(stored.status)) {
    clearRecentOrder();
    return;
  }
  const route = routes.value.find((candidate) => bridgeRouteKey(candidate) === stored.routeKey);
  if (!route) return;

  restoredOrderId.value = stored.orderId;
  selectedRouteKey.value = stored.routeKey;
  activeOrderId.value = stored.orderId;
  activeRoute.value = route;
  quotedWallet.value = wallet;
  txHashes.value = (stored.txHashes || []).filter((hash) => /^0x[a-fA-F0-9]{64}$/.test(hash));
  bridgeSubmitted.value = txHashes.value.length > 0;
  if (stored.status === 'quoted' && txHashes.value.length === 0) {
    activeOrderId.value = '';
    activeRoute.value = null;
    bridgeSubmitted.value = false;
    clearRecentOrder();
    return;
  }
  statusText.value = t('launchpad.bridge.restoringOrder');
  try {
    await monitorOrder(stored.orderId, route, wallet);
  } catch (error: any) {
    if (error?.name !== 'AbortError') {
      statusText.value = error?.message || t('launchpad.bridge.restoreFailed');
    }
  }
}

async function loadBridgeConfig() {
  configLoading.value = true;
  configError.value = '';
  try {
    const config = await fetchBridgeConfig();
    bridgeConfig.value = config;
    if (!config.enabled) {
      selectedRouteKey.value = '';
      return;
    }
    const availableRoutes = config.routes || [];
    if (!availableRoutes.length) {
      throw new Error(t('launchpad.bridge.noRoutes'));
    }
    selectedRouteKey.value = bridgeRouteKey(availableRoutes[0]);
    void tryRestoreRecentOrder();
  } catch (error: any) {
    bridgeConfig.value = {
      enabled: false,
      disabledReason:
        store.publicConfig?.bridgeDisabledReason ||
        error?.message ||
        t('launchpad.bridge.configUnreadable'),
      mode: '',
      slippageBps: 0,
      routes: [],
    };
    configError.value = error?.message || t('launchpad.bridge.configLoadFailed');
  } finally {
    configLoading.value = false;
  }
}

watch(selectedRouteKey, clearQuote);
watch(
  () => store.walletAddress,
  (next, previous) => {
    if (next.toLowerCase() === (previous || '').toLowerCase()) return;
    pollingController?.abort();
    clearQuote();
    activeOrderId.value = '';
    activeRoute.value = null;
    statusText.value = '';
    txHashes.value = [];
    bridgeSubmitted.value = false;
    restoredOrderId.value = '';
    void tryRestoreRecentOrder();
  },
);

onMounted(loadBridgeConfig);
onBeforeUnmount(() => pollingController?.abort());
</script>

<style scoped>
.bridge-page {
  --bridge-bg: rgb(11 17 13 / 88%);
  --bridge-bg-raised: #0e1710;
  --bridge-line: #1b291e;
  --bridge-line-strong: #2a3b2d;
  --bridge-text: #f5f7f2;
  --bridge-muted: #92998f;
  --bridge-dim: #667066;
  --bridge-accent: #b8ff47;
  color: var(--bridge-text);
}

.bridge-page--light {
  --bridge-bg: rgb(255 255 255 / 72%);
  --bridge-bg-raised: #f7f9f3;
  --bridge-line: #cbd4c8;
  --bridge-line-strong: #aebaaa;
  --bridge-text: #101510;
  --bridge-muted: #5f695d;
  --bridge-dim: #778075;
  --bridge-accent: #618f1c;
}

.bridge-header {
  border-bottom: 1px solid var(--bridge-line);
  padding-bottom: 1.5rem;
}

.bridge-network-status,
.bridge-verified,
.bridge-live-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  width: fit-content;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.6875rem;
  color: var(--bridge-accent);
}

.bridge-verified,
.bridge-live-badge {
  border: 1px solid color-mix(in srgb, var(--bridge-accent) 35%, transparent);
  padding: 0.375rem 0.5rem;
  background: color-mix(in srgb, var(--bridge-accent) 8%, transparent);
}

.bridge-status-dot {
  width: 0.4375rem;
  height: 0.4375rem;
  border-radius: 999px;
  background: var(--bridge-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--bridge-accent) 12%, transparent);
}

.bridge-card {
  border: 1px solid var(--bridge-line);
  border-radius: 2px;
  background: var(--bridge-bg);
  padding: 1.5rem;
}

.bridge-quote {
  border-color: color-mix(in srgb, var(--bridge-accent) 26%, var(--bridge-line));
  background:
    linear-gradient(color-mix(in srgb, var(--bridge-accent) 3%, transparent), transparent 55%),
    var(--bridge-bg);
}

.bridge-section-index,
.bridge-label,
.bridge-route-caption {
  display: block;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.6875rem;
  line-height: 1.4;
  letter-spacing: 0.04em;
  color: var(--bridge-dim);
  text-transform: uppercase;
}

.bridge-label {
  color: var(--bridge-muted);
}

.bridge-loading {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--bridge-muted);
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.75rem;
}

.bridge-input {
  width: 100%;
}

:deep(.ant-form-item-label > label) {
  color: var(--bridge-muted) !important;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.6875rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

:deep(.bridge-input.ant-input),
:deep(.bridge-input.ant-select .ant-select-selector) {
  min-height: 2.875rem;
  border: 1px solid var(--bridge-line-strong) !important;
  border-radius: 1px !important;
  background: var(--bridge-bg-raised) !important;
  color: var(--bridge-text);
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.8125rem;
  box-shadow: none !important;
  transition:
    border-color 160ms ease,
    background 160ms ease;
}

:deep(.bridge-input.ant-input) {
  padding: 0.75rem 0.875rem;
}

:deep(.bridge-input.ant-select .ant-select-selection-item),
:deep(.bridge-input.ant-select .ant-select-selection-placeholder) {
  line-height: 2.75rem;
  color: var(--bridge-text);
}

:deep(.bridge-input.ant-select .ant-select-arrow) {
  color: var(--bridge-muted);
}

:deep(.bridge-input.ant-input:hover),
:deep(.bridge-input.ant-input:focus),
:deep(.bridge-input.ant-select:hover .ant-select-selector),
:deep(.bridge-input.ant-select-focused .ant-select-selector) {
  border-color: var(--bridge-accent) !important;
}

.bridge-route-preview {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(5rem, 0.65fr) minmax(0, 1fr);
  align-items: center;
  gap: 1rem;
  border: 1px solid var(--bridge-line);
  background: color-mix(in srgb, var(--bridge-bg-raised) 70%, transparent);
  padding: 1rem;
}

.bridge-route-preview strong,
.bridge-route-preview small {
  display: block;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
}

.bridge-route-preview strong {
  margin-top: 0.35rem;
  font-size: 0.8125rem;
  font-weight: 600;
}

.bridge-route-preview small {
  margin-top: 0.2rem;
  color: var(--bridge-accent);
  font-size: 0.6875rem;
}

.bridge-route-line {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--bridge-accent);
}

.bridge-route-line span {
  height: 1px;
  flex: 1;
  background: var(--bridge-line-strong);
}

.bridge-route-swap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border: 1px solid color-mix(in srgb, var(--bridge-accent) 35%, transparent);
  border-radius: 1px;
  background: color-mix(in srgb, var(--bridge-accent) 8%, transparent);
  color: var(--bridge-accent);
  cursor: pointer;
  transition:
    background 160ms ease,
    border-color 160ms ease,
    transform 160ms ease;
}

.bridge-route-swap:hover:not(:disabled) {
  border-color: var(--bridge-accent);
  background: color-mix(in srgb, var(--bridge-accent) 16%, transparent);
  transform: rotate(180deg);
}

.bridge-route-swap:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.bridge-quote-grid {
  display: grid;
  gap: 1px;
  overflow: hidden;
  border: 1px solid var(--bridge-line);
  background: var(--bridge-line);
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.bridge-stat {
  min-width: 0;
  background: var(--bridge-bg-raised);
  padding: 1rem;
  color: var(--bridge-text);
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.75rem;
}

.bridge-stat span {
  display: block;
  margin-bottom: 0.45rem;
  color: var(--bridge-dim);
  font-size: 0.625rem;
  text-transform: uppercase;
}

.bridge-stat--accent {
  color: var(--bridge-accent);
}

.bridge-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: 2.75rem;
  border: 1px solid var(--bridge-accent) !important;
  border-radius: 1px;
  background: var(--bridge-accent) !important;
  padding: 0.75rem 1rem;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.75rem;
  font-weight: 600;
  color: #020617 !important;
  transition:
    filter 160ms ease,
    opacity 160ms ease;
}

.bridge-primary:hover:not(:disabled) {
  filter: brightness(1.08);
}

.bridge-primary:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

@media (max-width: 639px) {
  .bridge-card {
    padding: 1.25rem;
  }

  .bridge-route-preview {
    grid-template-columns: 1fr auto 1fr;
    gap: 0.625rem;
    padding: 0.875rem;
  }

  .bridge-route-line span {
    display: none;
  }

  .bridge-quote-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
