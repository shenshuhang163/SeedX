<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import {
  assertGraduatedPoolKey,
  buildGraduatedPoolKey,
  decodeUniswapV4Error,
  executeGraduatedSwap,
  formatTokenUnits,
  getGraduatedPoolLiquidity,
  getGraduatedSwapConfig,
  type GraduatedSwapQuote,
  parseTokenUnits,
  quoteGraduatedSwap,
  type UniswapV4PoolKey,
} from '@packages/web3';
import { message } from 'ant-design-vue';
import { ArrowDown, Check, Copy, Loader2, RefreshCw, ShieldCheck } from 'lucide-vue-next';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useClipboard } from '@/hooks';

const props = defineProps<{
  projectAddress: string;
  projectSymbol: string;
  stableAddress: string;
  stableSymbol: string;
  stableDecimals: number;
  poolId: string;
  hookAddress: string;
  chainId: number;
  chainName: string;
  walletAddress: string;
  walletChainId: string;
  walletConnected: boolean;
  stableBalance: number;
  tokenBalance: number;
}>();

const emit = defineEmits<{
  swapped: [txHash: string];
}>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const { copy } = useClipboard();
const copiedId = ref<'poolId' | 'hook' | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

const side = ref<'buy' | 'sell'>('buy');
const amount = ref('');
const slippagePct = ref(1);
const quote = ref<GraduatedSwapQuote | null>(null);
const quoteLoading = ref(false);
const quoteError = ref('');
const liquidity = ref('');
const swapLoading = ref(false);
const swapStatus = ref('');
let quoteTimer: ReturnType<typeof setTimeout> | undefined;
let quoteSequence = 0;

const protocolConfig = computed(() => {
  try {
    return getGraduatedSwapConfig({
      chainId: props.chainId,
      hook: props.hookAddress,
    });
  } catch {
    return null;
  }
});

const poolKey = computed<UniswapV4PoolKey | null>(() => {
  try {
    return buildGraduatedPoolKey(
      props.projectAddress,
      props.stableAddress,
      props.hookAddress,
      protocolConfig.value?.fee,
      protocolConfig.value?.tickSpacing,
    );
  } catch {
    return null;
  }
});

const poolValidationError = computed(() => {
  if (!protocolConfig.value) return t('launchpad.detail.swap.graduated.unsupportedNetwork');
  if (!poolKey.value) return t('launchpad.detail.swap.graduated.invalidPoolKey');
  try {
    assertGraduatedPoolKey(poolKey.value, props.poolId);
    return '';
  } catch (error: any) {
    return error?.message || t('launchpad.detail.swap.graduated.poolMismatch');
  }
});

const normalizedWalletChainId = computed(() => {
  const value = props.walletChainId;
  if (!value) return 0;
  return value.startsWith('0x') ? Number.parseInt(value, 16) : Number(value);
});
const networkMismatch = computed(
  () =>
    props.walletConnected &&
    normalizedWalletChainId.value > 0 &&
    normalizedWalletChainId.value !== props.chainId,
);

const payToken = computed(() =>
  side.value === 'buy'
    ? { address: props.stableAddress, symbol: props.stableSymbol, decimals: props.stableDecimals }
    : { address: props.projectAddress, symbol: props.projectSymbol, decimals: 18 },
);
const receiveToken = computed(() =>
  side.value === 'buy'
    ? { address: props.projectAddress, symbol: props.projectSymbol, decimals: 18 }
    : { address: props.stableAddress, symbol: props.stableSymbol, decimals: props.stableDecimals },
);
const payBalance = computed(() =>
  side.value === 'buy' ? props.stableBalance : props.tokenBalance,
);
const zeroForOne = computed(() => {
  if (!poolKey.value) return false;
  return payToken.value.address.toLowerCase() === poolKey.value.currency0.toLowerCase();
});
const amountRaw = computed(() => {
  try {
    return parseTokenUnits(amount.value, payToken.value.decimals);
  } catch {
    return '';
  }
});
const quoteDisplay = computed(() =>
  quote.value
    ? formatDisplayAmount(formatTokenUnits(quote.value.amountOut, receiveToken.value.decimals))
    : '0',
);
const slippageValid = computed(
  () => Number.isFinite(slippagePct.value) && slippagePct.value >= 0.1 && slippagePct.value <= 5,
);
const minimumOutRaw = computed(() => {
  if (!quote.value || !slippageValid.value) return '';
  const bps = BigInt(Math.round(slippagePct.value * 100));
  return ((BigInt(quote.value.amountOut) * (10_000n - bps)) / 10_000n).toString();
});
const minimumOutDisplay = computed(() =>
  minimumOutRaw.value
    ? formatDisplayAmount(formatTokenUnits(minimumOutRaw.value, receiveToken.value.decimals))
    : '-',
);
const insufficientBalance = computed(
  () => Number(amount.value || 0) > Math.max(0, payBalance.value),
);
// 不以 activeLiquidity<=0 硬阻断；仅当 Quoter 报错时视为不可成交
const canSwap = computed(
  () =>
    props.walletConnected &&
    !networkMismatch.value &&
    !poolValidationError.value &&
    !!quote.value &&
    !!amountRaw.value &&
    !quoteLoading.value &&
    !swapLoading.value &&
    slippageValid.value &&
    !insufficientBalance.value &&
    !quoteError.value,
);

function formatDisplayAmount(value: string) {
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  if (number === 0) return '0';
  if (Math.abs(number) < 0.000001) return number.toExponential(4);
  return number.toLocaleString(undefined, { maximumFractionDigits: 8 });
}

function extractError(error: any) {
  const decoded = decodeUniswapV4Error(error);
  if (
    /流动性不足|NotEnoughLiquidity|0x7a5ed734|0x6190b2b0|0x486aa307|SPL/i.test(decoded)
  ) {
    return t('launchpad.detail.swap.graduated.insufficientLiquidity');
  }
  if (/最低接收|V4TooLittleReceived|滑点/i.test(decoded)) {
    return t('launchpad.detail.swap.graduated.slippageExceeded');
  }
  return decoded || t('launchpad.detail.swap.graduated.quoteFailed');
}

async function refreshLiquidity() {
  const key = poolKey.value;
  if (!key || poolValidationError.value) return;
  try {
    liquidity.value = await getGraduatedPoolLiquidity(key, props.poolId, {
      chainId: props.chainId,
      hook: props.hookAddress,
    });
  } catch (error: any) {
    liquidity.value = '';
    quoteError.value = extractError(error);
  }
}

async function refreshQuote() {
  const current = ++quoteSequence;
  quote.value = null;
  quoteError.value = '';
  if (!amountRaw.value || BigInt(amountRaw.value) <= 0n || poolValidationError.value) return;
  const key = poolKey.value;
  if (!key) return;

  quoteLoading.value = true;
  try {
    const result = await quoteGraduatedSwap(
      key,
      zeroForOne.value,
      amountRaw.value,
      props.poolId,
      {
        chainId: props.chainId,
        hook: props.hookAddress,
      },
    );
    if (current !== quoteSequence) return;
    quote.value = result;
    liquidity.value = result.liquidity;
  } catch (error: any) {
    if (current !== quoteSequence) return;
    quoteError.value = extractError(error);
  } finally {
    if (current === quoteSequence) quoteLoading.value = false;
  }
}

function scheduleQuote() {
  if (quoteTimer) clearTimeout(quoteTimer);
  quoteTimer = setTimeout(() => void refreshQuote(), 450);
}

function flipSide() {
  side.value = side.value === 'buy' ? 'sell' : 'buy';
  amount.value = '';
  quote.value = null;
  quoteError.value = '';
}

function setMaxAmount() {
  amount.value = String(Math.max(0, payBalance.value));
}

async function handleCopyField(id: 'poolId' | 'hook', value: string) {
  if (!value) return;
  await copy(value);
  copiedId.value = id;
  if (copiedTimer) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copiedId.value = null;
  }, 2000);
}

async function handleSwap() {
  if (!canSwap.value || !poolKey.value || !quote.value || !minimumOutRaw.value) return;
  swapLoading.value = true;
  swapStatus.value = t('launchpad.detail.swap.graduated.preparing');
  try {
    const txHash = await executeGraduatedSwap(
      {
        poolKey: poolKey.value,
        zeroForOne: zeroForOne.value,
        amountIn: amountRaw.value,
        amountOutMinimum: minimumOutRaw.value,
        expectedPoolId: props.poolId,
        expectedAddress: props.walletAddress,
        onStatus(status) {
          swapStatus.value = t(`launchpad.detail.swap.graduated.status.${status}`);
        },
      },
      {
        chainId: props.chainId,
        hook: props.hookAddress,
      },
    );
    message.success(t('launchpad.detail.swap.graduated.success'));
    amount.value = '';
    quote.value = null;
    emit('swapped', txHash);
  } catch (error: any) {
    message.error(extractError(error));
  } finally {
    swapLoading.value = false;
    swapStatus.value = '';
  }
}

watch(
  () => [
    amount.value,
    side.value,
    props.poolId,
    props.projectAddress,
    props.stableAddress,
    props.hookAddress,
  ],
  scheduleQuote,
);
watch(
  () => [props.poolId, props.hookAddress],
  () => void refreshLiquidity(),
  { immediate: true },
);
onUnmounted(() => {
  if (quoteTimer) clearTimeout(quoteTimer);
  if (copiedTimer) clearTimeout(copiedTimer);
  quoteSequence += 1;
});
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-3">
      <div>
        <div class="flex items-center gap-2 text-sm font-bold">
          <ShieldCheck class="h-4 w-4 text-emerald-500" />
          <span>{{ t('launchpad.detail.swap.graduated.title') }}</span>
        </div>
        <p class="!mt-2 text-xs !mb-0" :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'">
          {{ t('launchpad.detail.swap.graduated.desc') }}
        </p>
      </div>
      <button
        type="button"
        class="cursor-pointer rounded-lg border p-2 transition-colors"
        :class="
          theme.isLight
            ? 'border-slate-200 text-slate-500 hover:bg-slate-100'
            : 'border-white/10 text-slate-400 hover:bg-white/5'
        "
        :title="t('launchpad.detail.swap.graduated.refreshQuote')"
        @click="refreshQuote"
      >
        <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': quoteLoading }" />
      </button>
    </div>

    <div
      v-if="poolValidationError || networkMismatch"
      class="rounded-xl border border-rose-400/30 bg-rose-500/5 p-3 text-xs text-rose-500"
    >
      {{
        networkMismatch
          ? t('launchpad.detail.swap.graduated.networkMismatch', { network: chainName })
          : poolValidationError
      }}
    </div>

    <div
      class="grid gap-2 overflow-hidden rounded-xl border p-3 font-mono text-[12px]"
      :class="
        theme.isLight
          ? 'border-slate-200 bg-slate-50 text-slate-600'
          : 'border-white/10 bg-slate-950/60 text-slate-400'
      "
    >
      <div class="flex min-w-0 items-center justify-between gap-3">
        <span class="shrink-0">{{ t('launchpad.detail.swap.graduated.network') }}</span>
        <span
          class="min-w-0 truncate text-right"
          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
          :title="`${chainName} (${chainId})`"
        >
          {{ chainName }} ({{ chainId }})
        </span>
      </div>
      <div class="flex min-w-0 items-center justify-between gap-3">
        <span class="shrink-0">{{ t('launchpad.detail.swap.graduated.tokens') }}</span>
        <span
          class="min-w-0 truncate text-right"
          :title="`${projectAddress} / ${stableAddress}`"
        >
          {{ projectSymbol }} / {{ stableSymbol }}
        </span>
      </div>
      <div class="flex min-w-0 items-center justify-between gap-3">
        <span class="shrink-0">{{ t('launchpad.detail.swap.graduated.poolId') }}</span>
        <div class="flex min-w-0 items-center justify-end gap-1.5">
          <span class="truncate font-mono" :title="poolId">
            {{ poolId ? formatAddress(poolId) : '-' }}
          </span>
          <button
            v-if="poolId"
            type="button"
            class="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded transition-colors"
            :class="
              theme.isLight
                ? 'text-slate-500 hover:bg-slate-200 hover:text-slate-900'
                : 'text-slate-400 hover:bg-white/10 hover:text-white'
            "
            :title="t('launchpad.detail.swap.graduated.copyPoolId')"
            @click="handleCopyField('poolId', poolId)"
          >
            <Check v-if="copiedId === 'poolId'" class="h-3 w-3 text-emerald-500" />
            <Copy v-else class="h-3 w-3" />
          </button>
        </div>
      </div>
      <div class="flex min-w-0 items-center justify-between gap-3">
        <span class="shrink-0">{{ t('launchpad.detail.swap.graduated.hook') }}</span>
        <div class="flex min-w-0 items-center justify-end gap-1.5">
          <span class="truncate font-mono" :title="hookAddress">
            {{ hookAddress ? formatAddress(hookAddress) : '-' }}
          </span>
          <button
            v-if="hookAddress"
            type="button"
            class="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded transition-colors"
            :class="
              theme.isLight
                ? 'text-slate-500 hover:bg-slate-200 hover:text-slate-900'
                : 'text-slate-400 hover:bg-white/10 hover:text-white'
            "
            :title="t('launchpad.detail.swap.graduated.copyHook')"
            @click="handleCopyField('hook', hookAddress)"
          >
            <Check v-if="copiedId === 'hook'" class="h-3 w-3 text-emerald-500" />
            <Copy v-else class="h-3 w-3" />
          </button>
        </div>
      </div>
      <!-- <div class="flex min-w-0 items-center justify-between gap-3">
        <span class="shrink-0">{{ t('launchpad.detail.swap.graduated.feeTickSpacing') }}</span>
        <span class="min-w-0 truncate text-right">
          {{ poolKey?.fee ?? '-' }} / {{ poolKey?.tickSpacing ?? '-' }}
        </span>
      </div> -->
      <!-- <div class="flex min-w-0 items-center justify-between gap-3">
        <span class="shrink-0">{{ t('launchpad.detail.swap.graduated.liquidity') }}</span>
        <span
          class="min-w-0 truncate text-right"
          :class="quoteError ? 'text-rose-500' : 'text-emerald-500'"
          :title="liquidity || undefined"
        >
          {{
            liquidity
              ? liquidity
              : '-'
          }}
        </span>
      </div> -->
    </div>

    <div class="space-y-2">
      <div
        class="rounded-2xl border p-4"
        :class="
          theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-slate-950/80'
        "
      >
        <div class="mb-2 flex justify-between text-xs text-slate-500">
          <span>{{ t('launchpad.detail.swap.pay') }}</span>
          <button type="button" class="cursor-pointer hover:underline" @click="setMaxAmount">
            {{ t('launchpad.detail.swap.balance') }}:
            {{ formatDisplayAmount(String(payBalance)) }}
          </button>
        </div>
        <div class="flex items-center gap-3">
          <input
            v-model="amount"
            type="text"
            inputmode="decimal"
            placeholder="0.0"
            class="min-w-0 flex-1 bg-transparent !text-xl font-bold outline-none"
            :class="theme.isLight ? 'text-slate-950' : 'text-white'"
          />
          <span class="font-mono text-sm font-bold">{{ payToken.symbol }}</span>
        </div>
      </div>

      <div class="relative z-10 -my-4 flex justify-center">
        <button
          type="button"
          class="cursor-pointer rounded-xl border p-2 shadow-sm transition-transform hover:rotate-180"
          :class="
            theme.isLight
              ? 'border-slate-200 bg-white text-slate-600'
              : 'border-white/10 bg-slate-900 text-slate-300'
          "
          :title="t('launchpad.detail.swap.flip')"
          @click="flipSide"
        >
          <ArrowDown class="h-4 w-4" />
        </button>
      </div>

      <div
        class="rounded-2xl border p-4"
        :class="
          theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-slate-950/80'
        "
      >
        <div class="mb-2 flex justify-between text-xs text-slate-500">
          <span>{{ t('launchpad.detail.swap.receive') }}</span>
          <span>{{ t('launchpad.detail.swap.graduated.v4Quote') }}</span>
        </div>
        <div class="flex items-center gap-3">
          <span
            class="min-w-0 flex-1 truncate text-xl font-bold"
            :class="theme.isLight ? 'text-slate-950' : 'text-white'"
          >
            <Loader2 v-if="quoteLoading" class="inline h-5 w-5 animate-spin" />
            <template v-else>{{ quoteDisplay }}</template>
          </span>
          <span class="font-mono text-sm font-bold">{{ receiveToken.symbol }}</span>
        </div>
      </div>
    </div>

    <div
      v-if="quoteError || insufficientBalance || !slippageValid"
      class="rounded-xl border border-rose-400/30 bg-rose-500/5 p-3 text-xs text-rose-500"
    >
      {{
        insufficientBalance
          ? t('launchpad.detail.swap.graduated.insufficientBalance')
          : !slippageValid
            ? t('launchpad.detail.swap.graduated.invalidSlippage')
            : quoteError
      }}
    </div>

    <div class="grid gap-2 text-xs" :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'">
      <label class="flex items-center justify-between gap-3">
        <span>{{ t('launchpad.detail.swap.slippage') }}</span>
        <span class="flex items-center gap-1">
          <input
            v-model.number="slippagePct"
            type="number"
            min="0.1"
            max="5"
            step="0.1"
            class="w-16 rounded-lg border bg-transparent px-2 py-1 text-right outline-none"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
          />
          %
        </span>
      </label>
      <div class="flex justify-between gap-3">
        <span>{{ t('launchpad.detail.swap.graduated.minimumReceived') }}</span>
        <span>{{ minimumOutDisplay }} {{ receiveToken.symbol }}</span>
      </div>
      <div class="flex justify-between gap-3">
        <span>{{ t('launchpad.detail.swap.graduated.route') }}</span>
        <span>{{ t('launchpad.detail.swap.graduated.routeValue') }}</span>
      </div>
    </div>

    <button
      type="button"
      :disabled="!canSwap"
      class="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border py-3.5 text-sm font-bold transition-all disabled:cursor-not-allowed disabled:opacity-50"
      :class="
        theme.isLight
          ? 'border-indigo-300 bg-indigo-600 text-white hover:bg-indigo-700'
          : 'border-sky-400/30 bg-sky-400 text-slate-950 hover:bg-sky-300'
      "
      @click="handleSwap"
    >
      <Loader2 v-if="swapLoading" class="h-4 w-4 animate-spin" />
      <span>
        {{
          swapLoading
            ? swapStatus
            : !walletConnected
              ? t('launchpad.detail.swap.messages.connectWallet')
              : t('launchpad.detail.swap.graduated.submit', {
                  from: payToken.symbol,
                  to: receiveToken.symbol,
                })
        }}
      </span>
    </button>
  </div>
</template>
