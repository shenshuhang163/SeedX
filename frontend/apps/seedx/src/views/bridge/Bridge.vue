<template>
  <div class="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
    <section
      class="rounded-2xl border p-6"
      :class="theme.isLight ? 'border-slate-200 bg-white' : 'border-white/10 bg-slate-900/70'"
    >
      <h1 class="text-2xl font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
        {{ isZh ? '跨链获取 USDG' : 'Bridge to USDG' }}
      </h1>
      <p class="mt-2 text-sm text-slate-500">
        {{
          isZh
            ? '通过 Relay 从 Arbitrum、Base 或 Polygon 将 USDC/USDT 跨链兑换为 Robinhood Chain 官方 USDG。跨链到账与 SeedX 买入是两笔独立交易。'
            : 'Use Relay to bridge USDC/USDT into official USDG on Robinhood Chain. Bridging and SeedX purchases are separate transactions.'
        }}
      </p>

      <div class="mt-6 grid gap-4 sm:grid-cols-2">
        <label class="space-y-2">
          <span class="text-xs font-semibold text-slate-500">{{ isZh ? '来源链' : 'Source chain' }}</span>
          <select v-model.number="originChainId" class="bridge-input">
            <option v-for="(chain, id) in sourceChains" :key="id" :value="Number(id)">
              {{ chain.name }}
            </option>
          </select>
        </label>
        <label class="space-y-2">
          <span class="text-xs font-semibold text-slate-500">{{ isZh ? '来源币' : 'Source token' }}</span>
          <select v-model="symbol" class="bridge-input">
            <option value="USDC">USDC</option>
            <option value="USDT">USDT</option>
          </select>
        </label>
        <label class="space-y-2 sm:col-span-2">
          <span class="text-xs font-semibold text-slate-500">{{ isZh ? '数量' : 'Amount' }}</span>
          <input
            v-model.trim="amount"
            class="bridge-input"
            inputmode="decimal"
            placeholder="100.00"
            @input="clearQuote"
          />
        </label>
      </div>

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
          :disabled="quoteLoading || !amount"
          @click="loadQuote"
        >
          <Loader2 v-if="quoteLoading" class="h-4 w-4 animate-spin" />
          {{ isZh ? '获取实时报价' : 'Get live quote' }}
        </button>
      </div>
    </section>

    <section
      v-if="quote"
      class="space-y-4 rounded-2xl border p-6"
      :class="theme.isLight ? 'border-indigo-200 bg-indigo-50/40' : 'border-sky-500/20 bg-sky-500/5'"
    >
      <div class="grid gap-3 text-sm sm:grid-cols-2">
        <div><span class="text-slate-500">{{ isZh ? '目标' : 'Destination' }}：</span>Robinhood Chain</div>
        <div><span class="text-slate-500">{{ isZh ? '目标币' : 'Token' }}：</span>USDG</div>
        <div>
          <span class="text-slate-500">{{ isZh ? '预计到账' : 'Estimated output' }}：</span>
          {{ outputAmount }} USDG
        </div>
        <div>
          <span class="text-slate-500">{{ isZh ? '最少到账' : 'Minimum output' }}：</span>
          {{ minimumAmount }} USDG
        </div>
        <div>
          <span class="text-slate-500">{{ isZh ? '预计时间' : 'Estimated time' }}：</span>
          {{ estimatedTime }}
        </div>
        <div class="truncate" :title="quotedWallet">
          <span class="text-slate-500">{{ isZh ? '收款地址' : 'Recipient' }}：</span>
          {{ quotedWallet }}
        </div>
      </div>

      <div class="rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-xs text-amber-700 dark:text-amber-200">
        {{
          isZh
            ? '请核对钱包展示的授权对象、授权数量和每笔交易。报价与 calldata 会过期，失败后请重新报价。'
            : 'Verify spender, amount, and every wallet transaction. Request a new quote if this one expires.'
        }}
      </div>

      <button class="bridge-primary" :disabled="executing" @click="executeBridge">
        <Loader2 v-if="executing" class="h-4 w-4 animate-spin" />
        {{ executing ? progressText : isZh ? '按顺序执行跨链步骤' : 'Execute bridge steps' }}
      </button>
    </section>

    <section
      v-if="statusText"
      class="rounded-2xl border p-5 text-sm"
      :class="theme.isLight ? 'border-slate-200 bg-white text-slate-700' : 'border-white/10 bg-slate-900 text-slate-200'"
    >
      <div class="font-semibold">{{ statusText }}</div>
      <div v-for="hash in txHashes" :key="hash" class="mt-2 break-all font-mono text-xs text-slate-500">
        {{ hash }}
      </div>
      <p v-if="bridgeSubmitted" class="mt-3 text-xs text-slate-500">
        {{
          isZh
            ? 'Relay 显示成功后，请切换到 Robinhood Chain 并再次核对 USDG 余额，再单独执行 SeedX 授权和买入。'
            : 'After Relay succeeds, switch to Robinhood Chain and verify the USDG balance before starting a separate SeedX transaction.'
        }}
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import {
  assertRelayQuoteSafe,
  executeRelayQuote,
  getRelayStatusEndpoint,
  getRobinhoodUsdGBalance,
  type RelayQuote,
} from '@packages/web3';
import { message } from 'ant-design-vue';
import { Loader2 } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';

import {
  BRIDGE_SOURCE_TOKENS,
  fetchBridgeQuote,
  type BridgeSourceChainId,
  type BridgeSourceSymbol,
  waitForBridgeStatus,
} from '@/api/bridge';
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';

const store = useLaunchpadStore();
const { theme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();
const sourceChains = BRIDGE_SOURCE_TOKENS;
const originChainId = ref<BridgeSourceChainId>(42161);
const symbol = ref<BridgeSourceSymbol>('USDC');
const amount = ref('');
const quote = ref<RelayQuote | null>(null);
const quotedWallet = ref('');
const quoteLoading = ref(false);
const executing = ref(false);
const progressText = ref('');
const statusText = ref('');
const txHashes = ref<string[]>([]);
const bridgeSubmitted = ref(false);

function toSixDecimals(value: string) {
  if (!/^\d+(\.\d{0,6})?$/.test(value)) throw new Error('数量最多支持 6 位小数');
  const [whole, fraction = ''] = value.split('.');
  const units = `${whole}${fraction.padEnd(6, '0')}`.replace(/^0+(?=\d)/, '');
  if (BigInt(units || '0') <= 0n) throw new Error('数量必须大于 0');
  return units || '0';
}

function clearQuote() {
  quote.value = null;
  bridgeSubmitted.value = false;
}

watch([originChainId, symbol], clearQuote);

const outputAmount = computed(
  () => quote.value?.details?.currencyOut?.amountFormatted || quote.value?.details?.currencyOut?.amount || '-',
);
const minimumAmount = computed(() => quote.value?.details?.currencyOut?.minimumAmount || '-');
const estimatedTime = computed(() => {
  const seconds = quote.value?.details?.timeEstimate;
  if (!seconds) return '-';
  return isZh.value ? `约 ${Math.ceil(seconds / 60)} 分钟` : `~${Math.ceil(seconds / 60)} min`;
});

async function loadQuote() {
  quoteLoading.value = true;
  try {
    const wallet = store.walletAddress;
    const chain = BRIDGE_SOURCE_TOKENS[originChainId.value];
    const nextQuote = await fetchBridgeQuote({
      user: wallet,
      recipient: wallet,
      originChainId: originChainId.value,
      originCurrency: chain.tokens[symbol.value],
      amount: toSixDecimals(amount.value),
    });
    assertRelayQuoteSafe(nextQuote, { user: wallet, originChainId: originChainId.value });
    quotedWallet.value = wallet;
    quote.value = nextQuote;
    statusText.value = '';
    txHashes.value = [];
  } catch (error: any) {
    message.error(error?.message || (isZh.value ? '获取报价失败' : 'Failed to fetch quote'));
  } finally {
    quoteLoading.value = false;
  }
}

async function executeBridge() {
  if (!quote.value || !quotedWallet.value) return;
  executing.value = true;
  bridgeSubmitted.value = false;
  try {
    txHashes.value = await executeRelayQuote(
      quote.value,
      { user: quotedWallet.value, originChainId: originChainId.value },
      ({ stepId, itemIndex, txHash }) => {
        progressText.value = `${stepId} #${itemIndex + 1}${txHash ? ' ✓' : ''}`;
      },
    );
    bridgeSubmitted.value = true;
    statusText.value = isZh.value ? '源链交易已确认，Relay 正在处理中。' : 'Source transactions confirmed; Relay is processing.';

    const endpoint = getRelayStatusEndpoint(quote.value);
    if (endpoint) {
      const result = await waitForBridgeStatus(endpoint, (relayStatus) => {
        statusText.value = `Relay: ${relayStatus}`;
      });
      if (result.status === 'success') {
        const balance = await getRobinhoodUsdGBalance(quotedWallet.value);
        statusText.value = isZh.value
          ? `跨链成功，Robinhood 链上 USDG 余额：${balance}`
          : `Bridge completed. Robinhood USDG balance: ${balance}`;
      }
    }
  } catch (error: any) {
    statusText.value = error?.message || (isZh.value ? '跨链执行失败' : 'Bridge failed');
    message.error(statusText.value);
  } finally {
    executing.value = false;
  }
}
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
