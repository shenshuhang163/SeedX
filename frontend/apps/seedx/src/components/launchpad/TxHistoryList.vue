<template>
  <div class="space-y-3">
    <div v-if="loading" class="py-10 text-center font-mono text-xs text-slate-400">
      {{ isZh ? '加载中...' : 'Loading...' }}
    </div>

    <div
      v-else-if="!items.length"
      class="rounded-xl border border-dashed py-12 text-center font-mono text-xs text-slate-400"
      :class="theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.02]'"
    >
      {{ emptyText }}
    </div>

    <div v-else class="max-h-[480px] space-y-3 overflow-y-auto pr-1">
      <div
        v-for="tx in items"
        :key="tx.id"
        class="flex items-center justify-between rounded-xl border p-4 text-left font-mono text-xs transition-all duration-300"
        :class="
          theme.isLight ? 'border-slate-250/50 bg-slate-100/50' : 'border-white/5 bg-[#030712]'
        "
      >
        <div class="min-w-0 flex-1 space-y-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="rounded px-2 py-0.5 text-[10px] font-bold uppercase"
              :class="txTypeClass(tx.type)"
            >
              {{ txTypeLabel(tx.type) }}
            </span>
            <span
              class="font-bold uppercase transition-colors"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
            >
              {{ tx.projectSymbol }}
            </span>
            <span v-if="tx.timeLabel" class="text-[10px] text-slate-500">{{ tx.timeLabel }}</span>
          </div>
          <div class="max-w-full truncate text-[12px] text-slate-500" :title="tx.txHash">
            {{ tx.txHash }}
          </div>
          <p
            v-if="tx.summary && !isPledgeType(tx.type)"
            class="line-clamp-2 text-[11px] text-slate-400"
          >
            {{ tx.summary }}
          </p>
        </div>
        <div class="ml-3 shrink-0 text-right">
          <div
            v-if="isPledgeType(tx.type) && tx.summary"
            class="space-y-0.5 text-[11px] leading-relaxed font-medium"
            :class="theme.isLight ? 'text-slate-700' : 'text-slate-200'"
          >
            <div v-for="(line, index) in tx.summary.split('\n')" :key="index">
              {{ line }}
            </div>
          </div>
          <template v-else>
            <div
              v-if="hasTokenAmount(tx)"
              class="font-bold transition-colors"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
            >
              {{ tokenSign(tx.type) }}{{ formatAmount(tx.amount) }}
            </div>
            <div
              v-if="hasStableAmount(tx)"
              class="text-[12px] text-slate-500"
              :class="{ 'mt-0.5': hasTokenAmount(tx) }"
            >
              {{ stableSign(tx.type) }}${{ formatAmount(tx.valueUsd) }}
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import type { TxHistory } from '@/types/launchpad';
import { getTxAmountSign } from '@/utils/txMapper';

defineProps<{
  items: TxHistory[];
  loading?: boolean;
  emptyText: string;
}>();

const { theme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();

function formatAmount(value: string) {
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  if (num >= 1000) return num.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return num.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function hasTokenAmount(tx: TxHistory) {
  return Number(tx.amount) > 0;
}

function hasStableAmount(tx: TxHistory) {
  return Number(tx.valueUsd) > 0;
}

function tokenSign(type: TxHistory['type']) {
  return getTxAmountSign(type, 'token');
}

function stableSign(type: TxHistory['type']) {
  return getTxAmountSign(type, 'stable');
}

function isPledgeType(type: TxHistory['type']) {
  return type === 'pledge' || type === 'unpledge';
}

function txTypeClass(type: TxHistory['type']) {
  if (type === 'buy' || type === 'node_buy') return 'bg-emerald-500/10 text-emerald-500';
  if (type === 'pledge') return 'bg-amber-500/10 text-amber-500';
  if (type === 'unpledge' || type === 'sell') return 'bg-red-500/10 text-red-500';
  return 'bg-slate-850 text-slate-400';
}

function txTypeLabel(type: TxHistory['type']) {
  const map: Record<string, string> = {
    buy: isZh.value ? '买入' : 'Buy',
    sell: isZh.value ? '卖出' : 'Sell',
    pledge: isZh.value ? '质押' : 'Pledge',
    unpledge: isZh.value ? '解押' : 'Unpledge',
    node_buy: isZh.value ? '节点认购' : 'Node Buy',
  };
  return map[type] || type;
}
</script>
