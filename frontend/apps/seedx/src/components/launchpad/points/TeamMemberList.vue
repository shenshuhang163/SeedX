<template>
  <div class="space-y-4">
    <div
      class="grid grid-cols-1 gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-5"
      :class="theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'"
    >
      <label class="space-y-1.5">
        <span class="block font-mono text-[12px] text-slate-400 uppercase">
          {{ t('launchpad.points.team.filters.keyword') }}
        </span>
        <input
          v-model="filters.keyword"
          type="text"
          class="w-full rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
          :class="inputClass"
          :placeholder="t('launchpad.points.team.filters.keywordPlaceholder')"
          @keyup.enter="handleSearch"
        />
      </label>

      <label class="space-y-1.5">
        <span class="block font-mono text-[12px] text-slate-400 uppercase">
          {{ t('launchpad.points.team.filters.level') }}
        </span>
        <select
          v-model="filters.personalLevel"
          class="w-full cursor-pointer rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
          :class="inputClass"
        >
          <option value="">{{ t('launchpad.points.team.filters.allLevels') }}</option>
          <option v-for="level in LEVEL_OPTIONS" :key="level" :value="level">{{ level }}</option>
        </select>
      </label>

      <label class="space-y-1.5">
        <span class="block font-mono text-[12px] text-slate-400 uppercase">
          {{ t('launchpad.points.team.filters.depth') }}
        </span>
        <input
          v-model="filters.depth"
          type="number"
          min="1"
          class="w-full rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
          :class="inputClass"
          :placeholder="t('launchpad.points.team.filters.depthPlaceholder')"
          @keyup.enter="handleSearch"
        />
      </label>

      <label class="space-y-1.5">
        <span class="block font-mono text-[12px] text-slate-400 uppercase">
          {{ t('launchpad.points.team.filters.minPoints') }}
        </span>
        <input
          v-model="filters.minBasePoints"
          type="text"
          class="w-full rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
          :class="inputClass"
          placeholder="0"
          @keyup.enter="handleSearch"
        />
      </label>

      <label class="space-y-1.5">
        <span class="block font-mono text-[12px] text-slate-400 uppercase">
          {{ t('launchpad.points.team.filters.maxPoints') }}
        </span>
        <input
          v-model="filters.maxBasePoints"
          type="text"
          class="w-full rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
          :class="inputClass"
          placeholder="-"
          @keyup.enter="handleSearch"
        />
      </label>

      <div class="flex items-end gap-2 sm:col-span-2 lg:col-span-5">
        <button
          type="button"
          class="cursor-pointer rounded-lg px-4 py-2 font-mono text-xs transition-all disabled:cursor-not-allowed disabled:opacity-50"
          :class="[theme.activeBtnBg, theme.activeBtnText]"
          :disabled="loading"
          @click="handleSearch"
        >
          {{ t('launchpad.points.team.filters.search') }}
        </button>
        <button
          type="button"
          class="cursor-pointer rounded-lg border px-4 py-2 font-mono text-xs transition-all"
          :class="inputClass"
          :disabled="loading"
          @click="handleReset"
        >
          {{ t('launchpad.points.team.filters.reset') }}
        </button>
      </div>
    </div>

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
        v-for="member in items"
        :key="member.address"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-left font-mono text-xs transition-all duration-300"
        :class="theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'"
      >
        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="font-bold"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
              :title="member.address"
            >
              {{ formatAddress(member.address) }}
            </span>
            <span
              class="rounded-full border px-2 py-0.5 text-[12px]"
              :class="levelBadgeClass(member.personalLevel)"
            >
              {{ member.personalLevel || 'L0' }}
            </span>
            <span class="rounded bg-slate-500/10 px-2 py-0.5 text-[12px] text-slate-400">
              {{ t('launchpad.points.team.memberDepth', { depth: member.depth }) }}
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-slate-500">
            <span v-if="member.directReferrerAddress" :title="member.directReferrerAddress">
              {{ t('launchpad.points.team.memberReferrer') }}:
              {{ formatAddress(member.directReferrerAddress) }}
            </span>
            <span>
              {{ t('launchpad.points.team.memberJoined') }}:
              {{ formatPointTime(member.joinedAt) }}
            </span>
          </div>
        </div>

        <div class="shrink-0 text-right">
          <div class="text-[12px] text-slate-500">{{ t('launchpad.points.team.memberBase') }}</div>
          <div class="font-bold" :class="theme.isLight ? 'text-slate-800' : 'text-white'">
            {{ formatPoints(member.basePoints) }}
          </div>
          <div class="mt-0.5 text-[12px] text-slate-500">
            {{ t('launchpad.points.team.memberEffective') }}:
            {{ formatPoints(member.personalEffectivePoints) }}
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
import { computed, reactive } from 'vue';
import { useI18n } from 'vue-i18n';

import PointsPagination from '@/components/launchpad/points/PointsPagination.vue';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import type { FetchTeamMembersParams, TeamMemberItem } from '@/types/api';
import { formatPoints, formatPointTime, levelBadgeClass } from '@/utils/points';

defineProps<{
  items: TeamMemberItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
  emptyText: string;
  loading?: boolean;
}>();

const emit = defineEmits<{
  page: [page: number];
  search: [filters: FetchTeamMembersParams];
}>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();

const LEVEL_OPTIONS = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5'];

const filters = reactive({
  keyword: '',
  personalLevel: '',
  depth: '' as string | number,
  minBasePoints: '',
  maxBasePoints: '',
});

const inputClass = computed(() =>
  theme.value.isLight
    ? 'border-slate-200 bg-white text-slate-800 placeholder:text-slate-400 focus:border-sky-400'
    : 'border-white/10 bg-[#070A08] text-white placeholder:text-slate-500 focus:border-[#b8ff47]/40',
);

function buildParams(): FetchTeamMembersParams {
  const params: FetchTeamMembersParams = {};
  const keyword = filters.keyword.trim();
  const depth = Number(filters.depth);
  const min = filters.minBasePoints.trim();
  const max = filters.maxBasePoints.trim();

  if (keyword) params.keyword = keyword;
  if (filters.personalLevel) params.personalLevel = filters.personalLevel;
  if (Number.isFinite(depth) && depth > 0) params.depth = depth;
  if (min) params.minBasePoints = min;
  if (max) params.maxBasePoints = max;

  return params;
}

function handleSearch() {
  emit('search', buildParams());
}

function handleReset() {
  filters.keyword = '';
  filters.personalLevel = '';
  filters.depth = '';
  filters.minBasePoints = '';
  filters.maxBasePoints = '';
  emit('search', {});
}
</script>
