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
        v-for="item in items"
        :key="item.id"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-left font-mono text-xs transition-all duration-300"
        :class="theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'"
      >
        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="rounded-full border px-2 py-0.5 text-[12px]"
              :class="levelBadgeClass(item.oldLevel)"
            >
              {{ item.oldLevel || 'L0' }}
            </span>
            <ArrowRight class="h-3.5 w-3.5 text-slate-500" />
            <span
              class="rounded-full border px-2 py-0.5 text-[12px]"
              :class="levelBadgeClass(item.newLevel)"
            >
              {{ item.newLevel }}
            </span>
            <span class="text-[12px] text-slate-500">{{ formatPointTime(item.achievedAt) }}</span>
          </div>
          <div
            v-if="item.sourceTxHash"
            class="max-w-full truncate text-[12px] text-slate-500"
            :title="item.sourceTxHash"
          >
            {{ item.sourceTxHash }}
          </div>
        </div>

        <div class="shrink-0 text-right">
          <div class="text-[12px] text-slate-500">
            {{ t('launchpad.points.levelHistory.points') }}
          </div>
          <div class="font-bold" :class="theme.isLight ? 'text-slate-800' : 'text-white'">
            {{ formatPoints(item.effectivePoints) }}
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
import { ArrowRight } from 'lucide-vue-next';
import { useI18n } from 'vue-i18n';

import PointsPagination from '@/components/launchpad/points/PointsPagination.vue';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import type { PointLevelHistoryItem } from '@/types/api';
import { formatPoints, formatPointTime, levelBadgeClass } from '@/utils/points';

defineProps<{
  items: PointLevelHistoryItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
  emptyText: string;
  loading?: boolean;
}>();

const emit = defineEmits<{ page: [page: number] }>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
</script>
