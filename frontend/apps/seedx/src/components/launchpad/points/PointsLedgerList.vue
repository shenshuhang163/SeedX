<template>
  <div class="space-y-3">
    <div v-if="loading" class="py-10 text-center font-mono text-xs text-slate-400">
      {{ t('common.loading') }}
    </div>

    <div
      v-else-if="!items.length"
      class="rounded-xl border border-dashed py-12 text-center font-mono text-xs text-slate-400"
      :class="theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.02]'"
    >
      {{ emptyText }}
    </div>

    <div v-else class="space-y-3">
      <div
        v-for="entry in items"
        :key="`${entry.id}-${entry.sourceType}`"
        class="flex items-start justify-between gap-3 rounded-xl border p-4 text-left font-mono text-xs transition-all duration-300"
        :class="theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'"
      >
        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="flex flex-wrap items-center gap-1.5">
            <span
              class="rounded px-2 py-0.5 text-[12px] font-bold uppercase"
              :class="sourceTypeClass(entry.sourceType)"
            >
              {{ sourceTypeLabel(entry.sourceType) }}
            </span>
            <span v-if="entry.rewardRateBps" class="text-[12px] text-slate-500">
              {{ formatBpsPercent(entry.rewardRateBps) }}
            </span>
            <span class="text-[12px] text-slate-500">
              {{ formatPointTime(entry.blockTime || entry.createdAt) }}
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-slate-500">
            <span v-if="entry.projectAddress" :title="entry.projectAddress">
              {{ t('launchpad.points.ledger.project') }}:
              {{ formatAddress(entry.projectAddress) }}
            </span>
            <span v-if="showSourceUser && entry.sourceUserAddress" :title="entry.sourceUserAddress">
              {{ t('launchpad.points.ledger.sourceUser') }}:
              {{ formatAddress(entry.sourceUserAddress) }}
            </span>
            <span v-if="isPositivePoints(entry.netCurveAmount)">
              {{ t('launchpad.points.ledger.netAmount') }}:
              {{ formatPoints(entry.netCurveAmount) }}
            </span>
            <span v-if="Number(entry.pointMultiplier || 0) > 0">
              {{ t('launchpad.points.ledger.multiplier') }}: ×{{ Number(entry.pointMultiplier).toFixed(2) }}
            </span>
          </div>

          <div
            v-if="entry.sourceTxHash"
            class="max-w-full truncate text-[12px] text-slate-500"
            :title="entry.sourceTxHash"
          >
            {{ entry.sourceTxHash }}
          </div>
        </div>

        <div class="shrink-0 text-right">
          <div class="font-bold text-[#b8ff47]" :title="normalizePointString(entry.points)">
            +{{ formatPoints(entry.points) }}
          </div>
          <div
            v-if="isPositivePoints(entry.basePoints)"
            class="mt-0.5 text-[12px] text-slate-500"
            :title="normalizePointString(entry.basePoints)"
          >
            {{ t('launchpad.points.ledger.basePoints') }}: {{ formatPoints(entry.basePoints) }}
          </div>
        </div>
      </div>
    </div>

    <PointsPagination
      :total="total"
      :page="page"
      :page-size="pageSize"
      :total-pages="totalPages"
      :has-previous-page="hasPreviousPage"
      :has-next-page="hasNextPage"
      :item-count="items.length"
      :loading="loading"
      @change="(next) => emit('page', next)"
    />
  </div>
</template>

<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import { useI18n } from 'vue-i18n';

import PointsPagination from '@/components/launchpad/points/PointsPagination.vue';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import type { PointLedgerItem } from '@/types/api';
import { formatBpsPercent, formatPoints, formatPointTime, isPositivePoints, normalizePointString } from '@/utils/points';

defineProps<{
  items: PointLedgerItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
  emptyText: string;
  loading?: boolean;
  showSourceUser?: boolean;
}>();

const emit = defineEmits<{ page: [page: number] }>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();

function sourceTypeLabel(sourceType: string) {
  const key = `launchpad.points.sourceType.${sourceType}`;
  const label = t(key);
  return label === key ? sourceType : label;
}

function sourceTypeClass(sourceType: string) {
  if (sourceType === 'base_buy') return 'bg-emerald-500/10 text-emerald-500';
  if (sourceType === 'base_pledge') return 'bg-amber-500/10 text-amber-500';
  if (sourceType === 'direct_referral_reward') return 'bg-sky-500/10 text-sky-400';
  if (sourceType === 'team_operation_reward') return 'bg-[#b8ff47]/10 text-[#b8ff47]';
  return 'bg-slate-500/10 text-slate-400';
}
</script>
