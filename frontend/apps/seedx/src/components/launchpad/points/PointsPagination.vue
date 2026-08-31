<template>
  <div
    v-if="showPagination"
    class="flex flex-wrap items-center justify-between gap-3 pt-1 font-mono text-[12px]"
  >
    <span class="text-slate-500">
      {{
        t('launchpad.points.pagination.range', {
          from: rangeFrom,
          to: rangeTo,
          total: displayTotal,
        })
      }}
    </span>
    <div class="flex items-center gap-2">
      <button
        type="button"
        class="cursor-pointer rounded-lg border px-3 py-1.5 transition-all disabled:cursor-not-allowed disabled:opacity-40"
        :class="controlClass"
        :disabled="loading || !canPrev"
        @click="emit('change', Math.max(1, page - 1))"
      >
        {{ t('launchpad.points.pagination.prev') }}
      </button>
      <span class="text-slate-500">
        {{ t('launchpad.points.pagination.page', { current: page, pages: pages }) }}
      </span>
      <button
        type="button"
        class="cursor-pointer rounded-lg border px-3 py-1.5 transition-all disabled:cursor-not-allowed disabled:opacity-40"
        :class="controlClass"
        :disabled="loading || !canNext"
        @click="emit('change', page + 1)"
      >
        {{ t('launchpad.points.pagination.next') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';

const props = defineProps<{
  total: number;
  page: number;
  pageSize: number;
  totalPages?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
  itemCount?: number;
  loading?: boolean;
}>();

const emit = defineEmits<{ change: [page: number] }>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();

const controlClass = computed(() =>
  theme.value.isLight
    ? 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25',
);

const pages = computed(() =>
  Math.max(1, props.totalPages || Math.ceil((props.total || 0) / (props.pageSize || 1))),
);
const displayTotal = computed(() => props.total || props.itemCount || 0);
const rangeFrom = computed(() =>
  displayTotal.value ? (props.page - 1) * props.pageSize + 1 : 0,
);
const rangeTo = computed(() =>
  Math.min(props.page * props.pageSize, displayTotal.value || props.page * props.pageSize),
);
const canPrev = computed(() => props.hasPreviousPage === true || props.page > 1);
const canNext = computed(() => {
  if (props.hasNextPage === true) return true;
  if (props.page < pages.value) return true;
  if ((props.itemCount ?? 0) >= props.pageSize) return true;
  return false;
});
const showPagination = computed(
  () => canPrev.value || canNext.value || props.total > props.pageSize || pages.value > 1,
);
</script>
