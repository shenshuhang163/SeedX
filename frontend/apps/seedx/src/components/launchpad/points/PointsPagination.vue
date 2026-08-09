<template>
  <div
    v-if="total > limit"
    class="flex flex-wrap items-center justify-between gap-3 pt-1 font-mono text-[12px]"
  >
    <span class="text-slate-500">
      {{
        t('launchpad.points.pagination.range', {
          from: rangeFrom,
          to: rangeTo,
          total,
        })
      }}
    </span>
    <div class="flex items-center gap-2">
      <button
        type="button"
        class="cursor-pointer rounded-lg border px-3 py-1.5 transition-all disabled:cursor-not-allowed disabled:opacity-40"
        :class="controlClass"
        :disabled="loading || offset <= 0"
        @click="emit('change', Math.max(0, offset - limit))"
      >
        {{ t('launchpad.points.pagination.prev') }}
      </button>
      <span class="text-slate-500">
        {{ t('launchpad.points.pagination.page', { current: currentPage, pages: totalPages }) }}
      </span>
      <button
        type="button"
        class="cursor-pointer rounded-lg border px-3 py-1.5 transition-all disabled:cursor-not-allowed disabled:opacity-40"
        :class="controlClass"
        :disabled="loading || offset + limit >= total"
        @click="emit('change', offset + limit)"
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
  limit: number;
  offset: number;
  loading?: boolean;
}>();

const emit = defineEmits<{ change: [offset: number] }>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();

const controlClass = computed(() =>
  theme.value.isLight
    ? 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25',
);

const rangeFrom = computed(() => (props.total ? props.offset + 1 : 0));
const rangeTo = computed(() => Math.min(props.offset + props.limit, props.total));
const totalPages = computed(() => Math.max(1, Math.ceil(props.total / props.limit)));
const currentPage = computed(() => Math.floor(props.offset / props.limit) + 1);
</script>
