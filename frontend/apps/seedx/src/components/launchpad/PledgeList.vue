<template>
  <div class="space-y-6">
    <div v-if="loading" class="py-10 text-center font-mono text-xs text-slate-400">
      {{ isZh ? '加载中...' : 'Loading...' }}
    </div>

    <template v-else>
      <div v-if="positions.length" class="space-y-3">
        <h4
          class="font-mono text-xs font-semibold tracking-wider uppercase"
          :class="theme.isLight ? 'text-slate-700' : 'text-slate-300'"
        >
          {{ isZh ? '当前质押仓位' : 'Active Pledges' }}
        </h4>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div
            v-for="position in positions"
            :key="position.projectAddress"
            class="rounded-xl border p-4 font-mono text-xs"
            :class="
              theme.isLight ? 'border-amber-500/20 bg-amber-50/50' : 'border-amber-500/15 bg-amber-500/5'
            "
          >
            <div class="flex items-start justify-between gap-2">
              <div>
                <div
                  class="text-sm font-bold uppercase"
                  :class="theme.isLight ? 'text-slate-900' : 'text-white'"
                >
                  {{ position.tokenSymbol || position.projectAddress.slice(0, 8) }}
                </div>
                <div class="mt-1 text-[11px] text-slate-500">{{ position.tokenName }}</div>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  class="cursor-pointer text-[11px] text-rose-500 hover:underline"
                  @click="toggleUnpledgeForm(position)"
                >
                  {{ isZh ? '解质押' : 'Unpledge' }}
                </button>
                <button
                  type="button"
                  class="cursor-pointer text-[11px] text-sky-500 hover:underline"
                  @click="router.push(`/project/${position.projectAddress}`)"
                >
                  {{ isZh ? '查看' : 'View' }}
                </button>
              </div>
            </div>
            <div class="mt-3 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-3">
              <div>
                <div class="text-slate-500">{{ isZh ? '质押数量' : 'Pledged' }}</div>
                <div :class="theme.isLight ? 'text-slate-800' : 'text-white'">
                  {{ formatAmount(position.pledgedAmount) }}
                </div>
              </div>
              <div>
                <div class="text-slate-500">{{ isZh ? '质押负债' : 'Debt' }}</div>
                <div :class="theme.isLight ? 'text-slate-800' : 'text-white'">
                  ${{ formatAmount(position.pledgeDebtStable) }}
                </div>
              </div>
              <div v-if="Number(position.pledgeCostBasisStable || 0) > 0">
                <div class="text-slate-500">{{ isZh ? '质押成本基准' : 'Cost basis' }}</div>
                <div :class="theme.isLight ? 'text-slate-800' : 'text-white'">
                  ${{ formatAmount(position.pledgeCostBasisStable) }}
                </div>
              </div>
            </div>

            <div
              v-if="expandedUnpledge === position.projectAddress"
              class="mt-3 space-y-2.5 border-t pt-3"
              :class="theme.isLight ? 'border-amber-500/15' : 'border-amber-500/10'"
            >
              <label class="block text-[11px] text-slate-500">
                {{ isZh ? '解质押数量' : 'Unpledge amount' }}
                ({{ position.tokenSymbol || 'TOKEN' }})
              </label>
              <div
                class="flex items-center gap-2 rounded-lg border px-3 py-2"
                :class="theme.isLight ? 'border-slate-200 bg-white' : 'border-white/10 bg-slate-950'"
              >
                <input
                  v-model.number="unpledgeAmounts[position.projectAddress]"
                  type="number"
                  min="0"
                  :max="Number(position.pledgedAmount || 0)"
                  step="any"
                  class="min-w-0 flex-1 bg-transparent text-sm font-bold focus:outline-none"
                  :class="theme.isLight ? 'text-slate-900' : 'text-white'"
                  @input="scheduleQuote(position.projectAddress)"
                />
                <button
                  type="button"
                  class="shrink-0 cursor-pointer text-[10px] text-sky-500 hover:underline"
                  @click="setMaxAmount(position)"
                >
                  MAX
                </button>
              </div>

              <div
                v-if="quoteLoading[position.projectAddress]"
                class="text-[11px] text-slate-400"
              >
                {{ isZh ? '计算解锁成本...' : 'Estimating unlock cost...' }}
              </div>
              <div
                v-else-if="unpledgeQuotes[position.projectAddress]"
                class="space-y-1 rounded-lg border px-3 py-2 text-[11px]"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-slate-50 text-slate-600'
                    : 'border-white/5 bg-slate-950 text-slate-400'
                "
              >
                <div class="flex justify-between">
                  <span>{{ isZh ? '需支付解锁成本' : 'Unlock cost' }}</span>
                  <span class="font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ unpledgeQuotes[position.projectAddress]?.unlockCostStable }}
                    {{ store.stableTokenSymbol }}
                  </span>
                </div>
                <div class="flex justify-between">
                  <span>{{ isZh ? '剩余质押' : 'Remaining pledged' }}</span>
                  <span>
                    {{
                      formatRemaining(
                        position.pledgedAmount,
                        unpledgeAmounts[position.projectAddress],
                      )
                    }}
                  </span>
                </div>
              </div>

              <button
                type="button"
                :disabled="isUnpledgeDisabled(position)"
                class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2.5 font-mono text-[11px] font-bold transition-all"
                :class="
                  isUnpledgeDisabled(position)
                    ? 'cursor-not-allowed bg-rose-500/30 text-white/60'
                    : 'bg-rose-500 text-white hover:bg-rose-600 active:scale-[0.98]'
                "
                @click="handleUnpledge(position)"
              >
                <Loader2
                  v-if="unpledgingProject === position.projectAddress"
                  class="h-3.5 w-3.5 animate-spin"
                />
                {{
                  unpledgingProject === position.projectAddress
                    ? unpledgeStatus
                    : isZh
                      ? '确认解质押'
                      : 'Confirm Unpledge'
                }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="space-y-3">
        <h4
          class="font-mono text-xs font-semibold tracking-wider uppercase"
          :class="theme.isLight ? 'text-slate-700' : 'text-slate-300'"
        >
          {{ isZh ? '质押流水' : 'Pledge History' }}
        </h4>
        <TxHistoryList
          :items="history"
          :loading="false"
          :empty-text="isZh ? '暂无质押记录' : 'No pledge history yet'"
        />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { Loader2 } from 'lucide-vue-next';
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import TxHistoryList from './TxHistoryList.vue';

import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { QuoteUnpledgeResult, UserPosition } from '@/types/api';
import type { TxHistory } from '@/types/launchpad';

defineProps<{
  positions: UserPosition[];
  history: TxHistory[];
  loading?: boolean;
}>();

const emit = defineEmits<{
  unpledged: [];
}>();

const router = useRouter();
const store = useLaunchpadStore();
const { theme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();

const expandedUnpledge = ref<string | null>(null);
const unpledgeAmounts = reactive<Record<string, number>>({});
const unpledgeQuotes = reactive<Record<string, QuoteUnpledgeResult | undefined>>({});
const quoteLoading = reactive<Record<string, boolean>>({});
const unpledgingProject = ref<string | null>(null);
const unpledgeStatus = ref('');
const quoteTimers: Record<string, ReturnType<typeof setTimeout>> = {};

function formatAmount(value?: string) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return value || '0';
  return num.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function formatRemaining(pledged?: string, amount?: number) {
  const total = Number(pledged || 0);
  const unpledge = Number(amount || 0);
  const remaining = Math.max(total - unpledge, 0);
  return remaining.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function toggleUnpledgeForm(position: UserPosition) {
  const address = position.projectAddress;
  if (expandedUnpledge.value === address) {
    expandedUnpledge.value = null;
    return;
  }

  expandedUnpledge.value = address;
  if (!unpledgeAmounts[address]) {
    unpledgeAmounts[address] = Number(position.pledgedAmount || 0);
  }
  void refreshQuote(address);
}

function setMaxAmount(position: UserPosition) {
  unpledgeAmounts[position.projectAddress] = Number(position.pledgedAmount || 0);
  scheduleQuote(position.projectAddress);
}

function scheduleQuote(projectAddress: string) {
  if (quoteTimers[projectAddress]) {
    clearTimeout(quoteTimers[projectAddress]);
  }

  quoteTimers[projectAddress] = setTimeout(() => {
    void refreshQuote(projectAddress);
  }, 300);
}

async function refreshQuote(projectAddress: string) {
  const amount = unpledgeAmounts[projectAddress];
  if (!amount || amount <= 0) {
    unpledgeQuotes[projectAddress] = undefined;
    return;
  }

  quoteLoading[projectAddress] = true;
  try {
    unpledgeQuotes[projectAddress] = await store.quoteUnpledge(
      projectAddress,
      String(amount),
    );
  } catch (error: any) {
    unpledgeQuotes[projectAddress] = undefined;
    message.error(error?.message || (isZh.value ? '报价失败' : 'Quote failed'));
  } finally {
    quoteLoading[projectAddress] = false;
  }
}

function isUnpledgeDisabled(position: UserPosition) {
  const address = position.projectAddress;
  const amount = Number(unpledgeAmounts[address] || 0);
  const max = Number(position.pledgedAmount || 0);

  return (
    !store.walletConnected ||
    unpledgingProject.value === address ||
    quoteLoading[address] ||
    amount <= 0 ||
    amount > max
  );
}

async function handleUnpledge(position: UserPosition) {
  const address = position.projectAddress;
  const amount = Number(unpledgeAmounts[address] || 0);
  const max = Number(position.pledgedAmount || 0);

  if (!store.walletConnected) {
    message.warning(isZh.value ? '请先连接钱包' : 'Please connect your wallet first');
    return;
  }

  if (amount <= 0 || amount > max) {
    message.warning(
      isZh.value ? '请输入有效的解质押数量' : 'Please enter a valid unpledge amount',
    );
    return;
  }

  unpledgingProject.value = address;
  unpledgeStatus.value = isZh.value ? '正在准备解质押交易...' : 'Preparing unpledge transaction...';

  try {
    if (!unpledgeQuotes[address]) {
      await refreshQuote(address);
    }

    unpledgeStatus.value =
      isZh.value ? '等待钱包签名解质押交易...' : 'Awaiting wallet signature...';

    await store.executeProjectAction(address, 'unpledge', {
      tokenAmount: String(amount),
    });

    expandedUnpledge.value = null;
    delete unpledgeAmounts[address];
    delete unpledgeQuotes[address];

    message.success(
      isZh.value
        ? `已成功解质押 ${amount} ${position.tokenSymbol || 'TOKEN'}`
        : `Unpledged ${amount} ${position.tokenSymbol || 'TOKEN'} successfully`,
    );
    emit('unpledged');
  } catch (error: any) {
    message.error(error?.message || (isZh.value ? '解质押失败' : 'Unpledge failed'));
  } finally {
    unpledgingProject.value = null;
    unpledgeStatus.value = '';
  }
}
</script>
