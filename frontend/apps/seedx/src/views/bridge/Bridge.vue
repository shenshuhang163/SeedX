<template>
  <div class="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
    <section
      class="rounded-2xl border p-6"
      :class="theme.isLight ? 'border-slate-200 bg-white' : 'border-white/10 bg-slate-900/70'"
    >
      <h1 class="text-2xl font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
        {{ isZh ? 'Relay 跨链桥' : 'Relay Bridge' }}
      </h1>
      <p class="mt-2 text-sm text-slate-500">
        {{
          isZh
            ? '路线由 SeedX 后端按当前环境提供；报价、订单和状态均通过 SeedX 后端记录。'
            : 'Routes are environment-controlled by SeedX. Quotes, orders, and status are recorded through the SeedX backend.'
        }}
      </p>

      <div v-if="configLoading" class="mt-6 text-sm text-slate-500">
        {{ isZh ? '正在读取协议跨链配置…' : 'Loading protocol bridge configuration…' }}
      </div>

      <div
        v-else-if="!bridgeConfig?.enabled"
        class="mt-6 rounded-xl border border-amber-400/20 bg-amber-400/10 p-4 text-sm text-amber-700 dark:text-amber-200"
      >
        {{
          disabledReason ||
          (isZh
            ? '当前协议网络未启用跨链功能。'
            : 'Bridging is disabled on the current protocol network.')
        }}
      </div>

      <template v-else>
        <div
          class="mt-4 rounded-xl border p-3 text-xs"
          :class="
            isMainnetMode
              ? 'border-red-400/30 bg-red-400/10 text-red-700 dark:text-red-200'
              : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-700 dark:text-emerald-200'
          "
        >
          {{
            isMainnetMode
              ? isZh
                ? '主网模式：将使用真实资产和 Gas，交易不可撤销。请先小额验证。'
                : 'Mainnet mode: this uses real assets and gas. Transactions are irreversible; verify with a small amount first.'
              : isZh
                ? 'Relay Testnet 模式：仅使用 Sepolia / Base Sepolia 测试币，测试币没有任何价值。请勿发送主网资产。'
                : 'Relay Testnet mode: Sepolia / Base Sepolia test tokens have no value. Never send mainnet assets.'
          }}
        </div>

        <div class="mt-6 grid gap-4">
          <label class="space-y-2">
            <span class="text-xs font-semibold text-slate-500">
              {{ isZh ? '跨链方向 / 路线' : 'Direction / route' }}
            </span>
            <select
              v-model="selectedRouteKey"
              class="bridge-input"
              :disabled="configLoading || executing"
            >
              <option
                v-for="route in routes"
                :key="bridgeRouteKey(route)"
                :value="bridgeRouteKey(route)"
              >
                {{ routeLabel(route) }}
              </option>
            </select>
          </label>
          <label class="space-y-2">
            <span class="text-xs font-semibold text-slate-500">
              {{ isZh ? '来源数量' : 'Source amount' }}
              <template v-if="selectedRoute">({{ selectedRoute.originSymbol }})</template>
            </span>
            <input
              v-model.trim="amount"
              class="bridge-input"
              inputmode="decimal"
              :disabled="executing || !selectedRoute"
              :placeholder="selectedRoute?.originDecimals === 18 ? '0.001' : '100.00'"
              @input="clearQuote"
            />
          </label>
        </div>

        <p v-if="configError" class="mt-3 text-sm text-red-500">{{ configError }}</p>

        <div class="mt-5 flex flex-wrap gap-3">
          <button
            v-if="!store.walletConnected"
            class="bridge-primary"
            :disabled="store.walletConnecting"
            @click="store.connectWallet()"
          >
            {{ isZh ? '连接钱包' : 'Connect wallet' }}
          </button>
          <button
            v-else
            class="bridge-primary"
            :disabled="quoteLoading || !amount || !selectedRoute || executing"
            @click="loadQuote"
          >
            <Loader2 v-if="quoteLoading" class="h-4 w-4 animate-spin" />
            {{ isZh ? '获取实时报价' : 'Get live quote' }}
          </button>
        </div>
      </template>
    </section>

    <section
      v-if="quote && quotedRoute"
      class="space-y-4 rounded-2xl border p-6"
      :class="
        theme.isLight ? 'border-indigo-200 bg-indigo-50/40' : 'border-sky-500/20 bg-sky-500/5'
      "
    >
      <div class="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <span class="text-slate-500">{{ isZh ? '来源' : 'Source' }}：</span>
          {{ quotedRoute.originChainName }} / {{ quotedRoute.originSymbol }}
        </div>
        <div>
          <span class="text-slate-500">{{ isZh ? '目标' : 'Destination' }}：</span>
          {{ quotedRoute.destinationChainName }} / {{ quotedRoute.destinationSymbol }}
        </div>
        <div>
          <span class="text-slate-500">{{ isZh ? '预计到账' : 'Estimated output' }}：</span>
          {{ outputAmount }} {{ quotedRoute.destinationSymbol }}
        </div>
        <div>
          <span class="text-slate-500">{{ isZh ? '最少到账' : 'Minimum output' }}：</span>
          {{ minimumAmount }} {{ quotedRoute.destinationSymbol }}
        </div>
        <div>
          <span class="text-slate-500">{{ isZh ? '预计时间' : 'Estimated time' }}：</span>
          {{ estimatedTime }}
        </div>
        <div class="truncate" :title="quotedWallet">
          <span class="text-slate-500">{{ isZh ? '收款地址' : 'Recipient' }}：</span>
          {{ quotedWallet }}
        </div>
        <div class="truncate sm:col-span-2" :title="quoteOrderId">
          <span class="text-slate-500">{{ isZh ? 'SeedX 订单' : 'SeedX order' }}：</span>
          {{ quoteOrderId }}
        </div>
      </div>

      <div
        class="rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-xs text-amber-700 dark:text-amber-200"
      >
        {{
          isZh
            ? '执行前会重新核对当前钱包、输入/输出链、币种、数量和每个交易步骤。报价与 calldata 会过期，失败后请重新报价。'
            : 'Before execution, SeedX rechecks the active wallet, route, currencies, amounts, and every transaction step. Request a new quote if calldata expires.'
        }}
      </div>

      <button
        class="bridge-primary"
        :disabled="executing || executionStarted"
        @click="executeBridge"
      >
        <Loader2 v-if="executing" class="h-4 w-4 animate-spin" />
        {{ executing ? progressText : isZh ? '按顺序执行跨链步骤' : 'Execute bridge steps' }}
      </button>
    </section>

    <section
      v-if="statusText || activeOrderId"
      class="rounded-2xl border p-5 text-sm"
      :class="
        theme.isLight
          ? 'border-slate-200 bg-white text-slate-700'
          : 'border-white/10 bg-slate-900 text-slate-200'
      "
    >
      <div class="font-semibold">{{ statusText }}</div>
      <div v-if="activeOrderId" class="mt-2 font-mono text-xs break-all text-slate-500">
        {{ isZh ? '订单' : 'Order' }}: {{ activeOrderId }}
      </div>
      <div
        v-for="hash in txHashes"
        :key="hash"
        class="mt-2 font-mono text-xs break-all text-slate-500"
      >
        {{ hash }}
      </div>
      <p v-if="bridgeSubmitted" class="mt-3 text-xs text-slate-500">
        {{
          activeRouteIsMainnet
            ? isZh
              ? 'Relay 成功后会通过 Robinhood 主网 RPC 再次核对官方 USDG 余额。'
              : 'After Relay succeeds, SeedX verifies the official USDG balance through Robinhood mainnet RPC.'
            : isZh
              ? 'Relay 成功状态表示测试流程已在目标测试链完成；测试币没有任何价值。'
              : 'Relay success means the test flow completed on the destination testnet. Test tokens have no value.'
        }}
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import {
  assertRelayQuoteSafe,
  executeRelayQuote,
  formatTokenUnits,
  getRobinhoodUsdGBalance,
  parseTokenUnits,
  type RelayQuote,
  type RelayQuoteExpectation,
  ROBINHOOD_BRIDGE_CHAIN_ID,
  ROBINHOOD_USDG_ADDRESS,
} from '@packages/web3';
import { message } from 'ant-design-vue';
import { Loader2 } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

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
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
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
const { isZh } = useLaunchpadLocalize();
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
let pollingController: AbortController | null = null;
let quoteRequestVersion = 0;

const routes = computed(() => bridgeConfig.value?.routes || []);
const selectedRoute = computed(
  () => routes.value.find((route) => bridgeRouteKey(route) === selectedRouteKey.value) || null,
);
const isMainnetMode = computed(() => {
  const mode = bridgeConfig.value?.mode.toLowerCase() || '';
  return mode === 'mainnet' || mode === 'production' || mode === 'prod';
});
const activeRouteIsMainnet = computed(() => isRobinhoodMainnetRoute(activeRoute.value));
const disabledReason = computed(
  () =>
    bridgeConfig.value?.disabledReason ||
    store.publicConfig?.bridgeDisabledReason ||
    '',
);

function isRobinhoodMainnetRoute(route: BridgeRoute | null) {
  return (
    !!route &&
    route.destinationChainId === ROBINHOOD_BRIDGE_CHAIN_ID &&
    route.destinationCurrency.toLowerCase() === ROBINHOOD_USDG_ADDRESS.toLowerCase()
  );
}

function routeLabel(route: BridgeRoute) {
  return `${route.originChainName} ${route.originSymbol} → ${route.destinationChainName} ${route.destinationSymbol}`;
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
  return isZh.value ? `约 ${Math.ceil(seconds / 60)} 分钟` : `~${Math.ceil(seconds / 60)} min`;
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

function persistRecentOrder(status: StoredBridgeOrder['status']) {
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
  const labels = isZh.value
    ? {
        waiting_for_approval: '等待钱包授权',
        waiting_for_deposit: '等待源链交易',
        source_confirmed: '源链已确认，等待目标链',
        processing: 'Relay 正在处理中',
        success: '跨链成功',
        refunded: '跨链已退款',
        failed: '跨链失败',
      }
    : {
        waiting_for_approval: 'Waiting for wallet approval',
        waiting_for_deposit: 'Waiting for source transaction',
        source_confirmed: 'Source confirmed; waiting for destination',
        processing: 'Relay is processing',
        success: 'Bridge completed',
        refunded: 'Bridge refunded',
        failed: 'Bridge failed',
      };
  return labels[status];
}

async function finishSuccessfulOrder(route: BridgeRoute, wallet: string) {
  if (isRobinhoodMainnetRoute(route)) {
    try {
      const balance = await getRobinhoodUsdGBalance(wallet);
      statusText.value = isZh.value
        ? `跨链成功，Robinhood 主网官方 USDG 余额：${balance}`
        : `Bridge completed. Official Robinhood mainnet USDG balance: ${balance}`;
    } catch {
      statusText.value = isZh.value
        ? 'Relay 已确认跨链成功，但 Robinhood 主网 USDG 余额复核失败，请稍后在区块浏览器核对。'
        : 'Relay confirmed success, but the Robinhood mainnet USDG balance check failed. Verify it in the explorer.';
    }
    return;
  }
  statusText.value = isZh.value
    ? `Relay 已确认目标链 ${route.destinationChainName} 完成。测试币没有任何价值。`
    : `Relay confirmed completion on ${route.destinationChainName}. Test tokens have no value.`;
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
  pollingController?.abort();
  const requestVersion = ++quoteRequestVersion;
  quoteLoading.value = true;
  try {
    const wallet = store.walletAddress;
    const originAmount = parseTokenUnits(amount.value, route.originDecimals);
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
      throw new Error('钱包账户或报价输入已变化，请重新获取报价');
    }
    if (!response.orderId) throw new Error('SeedX 后端未返回跨链订单号');
    assertRelayQuoteSafe(response.quote, expectationFor(route, wallet, originAmount));

    quote.value = response.quote;
    quotedRoute.value = route;
    quotedAmountUnits.value = originAmount;
    quotedWallet.value = wallet;
    quoteOrderId.value = response.orderId;
    activeOrderId.value = response.orderId;
    activeRoute.value = route;
    bridgeSubmitted.value = false;
    statusText.value = isZh.value
      ? '报价已创建，等待钱包执行。'
      : 'Quote created; waiting for wallet execution.';
    txHashes.value = [];
    persistRecentOrder('quoted');
  } catch (error: any) {
    message.error(error?.message || (isZh.value ? '获取报价失败' : 'Failed to fetch quote'));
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
            message.warning(
              isZh.value
                ? '交易已广播，但哈希暂未上报成功；将继续等待回执并由 Relay 状态回填。'
                : 'Transaction submitted, but hash reporting failed. Receipt tracking will continue and Relay status will backfill it.',
            );
          }
        }
      },
    );
    txHashes.value = [...new Set([...txHashes.value, ...hashes])];
    bridgeSubmitted.value = true;
    statusText.value = isZh.value
      ? '源链交易已确认，正在通过 SeedX 后端查询 Relay 状态。'
      : 'Source transaction confirmed; checking Relay through the SeedX backend.';
    persistRecentOrder('source_confirmed');
    await monitorOrder(orderId, route, wallet);
  } catch (error: any) {
    if (error?.name !== 'AbortError') {
      statusText.value = error?.message || (isZh.value ? '跨链执行失败' : 'Bridge failed');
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
    statusText.value = isZh.value
      ? '上次报价尚未执行且无法安全恢复，请重新获取实时报价。'
      : 'The previous quote was not executed and cannot be safely restored. Request a fresh quote.';
    try {
      localStorage.removeItem(RECENT_ORDER_STORAGE_KEY);
    } catch {
      // 存储不可用不影响重新报价。
    }
    return;
  }
  statusText.value = isZh.value ? '正在恢复最近跨链订单…' : 'Restoring recent bridge order…';
  try {
    await monitorOrder(stored.orderId, route, wallet);
  } catch (error: any) {
    if (error?.name !== 'AbortError') {
      statusText.value =
        error?.message || (isZh.value ? '最近订单状态查询失败' : 'Failed to restore recent order');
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
    if (!config.routes?.length) {
      throw new Error(
        isZh.value ? '当前环境没有可用的跨链路线' : 'No bridge routes available in this environment',
      );
    }
    selectedRouteKey.value = bridgeRouteKey(config.routes[0]);
    void tryRestoreRecentOrder();
  } catch (error: any) {
    bridgeConfig.value = {
      enabled: false,
      disabledReason:
        store.publicConfig?.bridgeDisabledReason ||
        error?.message ||
        (isZh.value ? '无法读取跨链配置' : 'Unable to load bridge configuration'),
      mode: '',
      slippageBps: 0,
      routes: [],
    };
    configError.value =
      error?.message || (isZh.value ? '跨链配置加载失败' : 'Failed to load bridge configuration');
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
.bridge-input {
  width: 100%;
  border: 1px solid rgb(148 163 184 / 0.3);
  border-radius: 0.75rem;
  background: transparent;
  padding: 0.75rem 0.875rem;
  outline: none;
}
.bridge-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  border-radius: 0.75rem;
  background: linear-gradient(to right, #38bdf8, #6366f1);
  padding: 0.75rem 1rem;
  font-weight: 700;
  color: #020617;
}
.bridge-primary:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
</style>
