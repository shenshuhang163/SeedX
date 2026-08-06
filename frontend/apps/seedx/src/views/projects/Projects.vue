<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import {
  Anchor,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Copy,
  Flame,
  Grid,
  Layers,
  List,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, onMounted, ref } from 'vue';
import type { Component } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { Project } from '@/types/launchpad';
import { formatRelativeTime } from '@/utils/projectMapper';

type FilterTag = 'all' | 'hot' | 'new' | 'trending' | 'near_floor' | 'rich_dev' | 'verified';
type SortField = keyof Project | 'priceChange' | 'nodeProgressPct' | 'raisedAmount' | 'updatedAt';

const router = useRouter();
const { t, locale } = useI18n();
const { theme } = useLaunchpadTheme();
const launchpadStore = useLaunchpadStore();
const { projects, loadingProjects, stableTokenSymbol } = storeToRefs(launchpadStore);

onMounted(() => {
  void launchpadStore.fetchProjects();
});

const viewMode = ref<'list' | 'grid'>('list');
const searchQuery = ref('');
const activeTag = ref<FilterTag>('all');
const sortField = ref<SortField>('marketCap');
const sortAsc = ref(false);
const mcapFilter = ref('all');
const volumeFilter = ref('all');
const lockedFilter = ref('all');
const statusFilter = ref('all');
const copiedId = ref<string | null>(null);

const filterTags: { id: FilterTag; labelKey: string; icon: Component }[] = [
  { id: 'all', labelKey: 'launchpad.list.filter.all', icon: Layers },
  { id: 'hot', labelKey: 'launchpad.list.filter.hot', icon: Flame },
  { id: 'new', labelKey: 'launchpad.list.filter.new', icon: Sparkles },
  { id: 'trending', labelKey: 'launchpad.list.filter.trending', icon: TrendingUp },
  { id: 'near_floor', labelKey: 'launchpad.list.filter.nearFloor', icon: Anchor },
  // { id: 'rich_dev', labelKey: 'launchpad.list.filter.richDev', icon: Compass },
  { id: 'verified', labelKey: 'launchpad.list.filter.verified', icon: ShieldCheck },
];

const processedProjects = computed(() => {
  return projects.value
    .filter((p) => {
      const query = searchQuery.value.toLowerCase();
      const matchSearch =
        (p.name || '').toLowerCase().includes(query) ||
        (p.symbol || '').toLowerCase().includes(query) ||
        (p.creatorAddress || '').toLowerCase().includes(query);

      if (!matchSearch) return false;

      if (mcapFilter.value !== 'all') {
        const mc = p.marketCap || 0;
        if (mcapFilter.value === 'high' && mc < 1000000) return false;
        if (mcapFilter.value === 'low' && mc >= 1000000) return false;
      }
      if (volumeFilter.value !== 'all') {
        const vol = p.volume24h || 0;
        if (volumeFilter.value === 'some' && vol === 0) return false;
        if (volumeFilter.value === 'none' && vol > 0) return false;
      }
      if (lockedFilter.value !== 'all') {
        if (lockedFilter.value === 'staked' && p.totalPledged === 0) return false;
        if (lockedFilter.value === 'empty' && p.totalPledged > 0) return false;
      }
      if (statusFilter.value !== 'all') {
        if (statusFilter.value === 'node_sale' && p.status !== 'node_sale') return false;
        if (statusFilter.value === 'graduated' && p.status !== 'graduated') return false;
        if (statusFilter.value === 'curve' && p.status !== 'curve_trading') return false;
        if (statusFilter.value === 'upcoming' && p.status !== 'upcoming') return false;
      }

      if (activeTag.value === 'all') return true;
      if (activeTag.value === 'hot') return (p.volume24h || 0) > 10000 || (p.aboveFloor || 0) > 30;
      if (activeTag.value === 'new') {
        if (!p.updatedAt) return false;
        return Date.now() - new Date(p.updatedAt).getTime() < 7 * 24 * 60 * 60 * 1000;
      }
      if (activeTag.value === 'trending') return (p.aboveFloor || 0) > 20;
      if (activeTag.value === 'near_floor') return (p.aboveFloor || 0) <= 5;
      if (activeTag.value === 'rich_dev')
        return p.creatorAddress.startsWith('0x7M') || p.creatorAddress.startsWith('0x3x');
      if (activeTag.value === 'verified') return p.isVerified === true;

      return true;
    })
    .sort((a, b) => {
      let valA: number | string = (a[sortField.value as keyof Project] as number | string) ?? 0;
      let valB: number | string = (b[sortField.value as keyof Project] as number | string) ?? 0;

      if (sortField.value === 'priceChange') {
        valA = a.aboveFloor ?? 0;
        valB = b.aboveFloor ?? 0;
      }

      if (sortField.value === 'updatedAt') {
        valA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        valB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      }

      if (valA < valB) return sortAsc.value ? -1 : 1;
      if (valA > valB) return sortAsc.value ? 1 : -1;
      return 0;
    });
});

const marketOverviewCards = computed(() => {
  const volume = projects.value.reduce((sum, project) => sum + (project.volume24h || 0), 0);
  const totalReserve = projects.value.reduce((sum, project) => sum + (project.marketCap || 0), 0);
  const averageProgress = projects.value.length
    ? projects.value.reduce((sum, project) => sum + (project.nodeProgressPct || 0), 0) /
      projects.value.length
    : 0;

  return [
    {
      label: t('launchpad.list.overviewVolume'),
      value: volume ? formatUsdAmount(volume) : '$0.00',
      meta: t('launchpad.list.metaLive'),
    },
    {
      label: t('launchpad.list.overviewActive'),
      value: String(projects.value.length).padStart(2, '0'),
      meta: t('launchpad.list.metaOnChain'),
    },
    {
      label: t('launchpad.list.overviewReserve'),
      value: formatUsdAmount(totalReserve),
      meta: t('launchpad.list.metaVerified'),
    },
    {
      label: t('launchpad.list.overviewAvgNode'),
      value: `${averageProgress.toFixed(2)}%`,
      meta: t('launchpad.list.metaUpdated'),
    },
  ];
});

function formatRelativeUpdatedAt(isoDate?: string) {
  if (!isoDate) return t('launchpad.list.dash');
  const lang = locale.value.startsWith('zh') ? 'zh' : 'en';
  return formatRelativeTime(isoDate, lang);
}

function formatStablePrice(value: number) {
  if (!value) return t('launchpad.list.pendingLaunch');
  if (value < 0.000001) return `${value.toExponential(2)} ${stableTokenSymbol.value}`;
  return `${value.toFixed(6)} ${stableTokenSymbol.value}`;
}

function formatUsdAmount(value: number) {
  if (!value) return t('launchpad.list.dash');
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

function formatRaisedAmount(value: number) {
  if (!value) return t('launchpad.list.dash');
  const symbol = stableTokenSymbol.value;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M ${symbol}`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K ${symbol}`;
  return `${value.toFixed(2)} ${symbol}`;
}

function formatProgress(p: Project) {
  const pct = p.nodeProgressPct ?? 0;
  if (p.status === 'node_sale') {
    return `${pct.toFixed(2)}% (${p.soldNodes}/${p.totalNodes})`;
  }
  if (!pct) return t('launchpad.list.dash');
  return `${pct.toFixed(2)}%`;
}

function handleCopyAddr(event: MouseEvent, addr: string, id: string) {
  event.stopPropagation();
  navigator.clipboard.writeText(addr);
  copiedId.value = id;
  setTimeout(() => {
    copiedId.value = null;
  }, 1500);
}

function handleSort(field: SortField) {
  if (sortField.value === field) {
    sortAsc.value = !sortAsc.value;
  } else {
    sortField.value = field;
    sortAsc.value = false;
  }
}

function selectProject(id: string) {
  router.push(`/project/${id}`);
}

function getGridStatusLabel(status: Project['status']) {
  if (status === 'node_sale') return t('launchpad.list.status.nodeSale');
  if (status === 'curve_trading') return t('launchpad.list.status.curve');
  if (status === 'graduated') return t('launchpad.list.status.graduated');
  return status.replace('_', ' ');
}

function getGridStatusClass(status: Project['status']) {
  if (status === 'graduated') {
    return theme.value.isLight
      ? 'bg-sky-50 text-sky-700 border border-sky-300'
      : 'bg-sky-500/10 text-sky-400 border border-sky-450/20';
  }
  if (status === 'curve_trading') {
    return theme.value.isLight
      ? 'bg-emerald-50 text-emerald-700 border border-emerald-300'
      : 'bg-emerald-500/10 text-emerald-400 border border-emerald-450/20';
  }
  if (status === 'node_sale') {
    return theme.value.isLight
      ? 'bg-amber-50 text-amber-800 border border-amber-300'
      : 'bg-amber-500/10 text-amber-400 border border-amber-450/20';
  }
  return 'bg-slate-800 text-slate-400';
}
</script>

<template>
  <div class="space-y-6">
    <header class="py-2 text-left">
      <div class="seedx-page-kicker">{{ t('launchpad.page.kicker.projects') }}</div>
      <h1 class="seedx-page-title">{{ t('launchpad.list.title') }}</h1>
      <!-- <p class="seedx-page-description">
        {{ t('launchpad.list.pageDesc') }}
      </p> -->
      <div class="seedx-page-rule" />
    </header>

    <section class="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <div
        v-for="item in marketOverviewCards"
        :key="item.label"
        class="seedx-panel flex min-h-[96px] items-end justify-between p-5 text-left"
      >
        <div>
          <div class="font-mono text-[12px] text-[#667066]">{{ item.label }}</div>
          <div class="mt-2 font-mono text-xl text-[#f5f7f2]">{{ item.value }}</div>
        </div>
        <span class="font-mono text-[12px] text-[#74f3a0]">{{ item.meta }}</span>
      </div>
    </section>

    <div class="seedx-panel flex flex-wrap items-center gap-3 p-2">
      <div class="flex flex-1 items-center gap-2">
        <span class="font-mono text-[12px] text-[#b8ff47]">
          {{ t('launchpad.list.liveBadge') }}
        </span>
        <span class="font-mono text-[12px] text-[#667066]">
          {{ t('launchpad.list.updateAgo') }}
        </span>
      </div>
      <!-- <div
        class="scrollbar-none flex max-w-full flex-wrap items-center gap-1.5 overflow-x-auto py-1"
      >
        <button
          v-for="tag in filterTags"
          :key="tag.id"
          type="button"
          class="flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 font-sans text-[11px] whitespace-nowrap transition-all duration-300 active:scale-95"
          :class="
            activeTag === tag.id
              ? `${theme.accentText} ${theme.accentBg} ${theme.accentBorder} font-bold shadow-md shadow-emerald-500/5`
              : theme.isLight
                ? 'bg-slate-150/70 border-slate-200 text-slate-500 hover:bg-slate-200/50 hover:text-slate-800'
                : 'border-white/5 bg-white/[0.02] text-slate-400 hover:border-white/10 hover:text-slate-200'
          "
          @click="activeTag = tag.id"
        >
          <component
            :is="tag.icon"
            class="h-3.5 w-3.5 transition-colors"
            :class="activeTag === tag.id ? theme.accentText : 'text-slate-500'"
          />
          <span>{{ t(tag.labelKey) }}</span>
        </button>
      </div> -->
      <div class="flex flex-col items-stretch justify-between gap-4 lg:flex-row lg:items-center">
        <div class="relative flex-1">
          <span
            class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-500"
          >
            <Search class="h-4 w-4" />
          </span>
          <input
            v-model="searchQuery"
            type="text"
            :placeholder="t('launchpad.list.searchPlaceholder')"
            class="w-full max-w-[360px] min-w-[280px] rounded-xl border py-2 pr-4 pl-10 font-sans text-xs transition-all focus:outline-none"
            :class="
              theme.isLight
                ? 'border-slate-200 bg-white text-slate-800 placeholder-slate-400 focus:border-indigo-400'
                : 'border-white/10 bg-[#070A08] text-white placeholder-slate-600 focus:border-white/25'
            "
          />
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <!-- <div
            class="flex items-center rounded-xl border px-3 py-1.5 transition-all duration-300"
            :class="
              theme.isLight
                ? 'border-sky-100 bg-sky-50/40 text-slate-800'
                : 'border-white/10 bg-[#070A08] text-slate-200'
            "
          >
            <span class="mr-1 font-mono text-[12px] text-slate-500 uppercase">
              {{ t('launchpad.list.mcap') }}
            </span>
            <select
              v-model="mcapFilter"
              class="cursor-pointer bg-transparent text-xs font-semibold outline-none"
              :class="theme.isLight ? 'text-slate-800' : 'text-slate-200'"
            >
              <option
                value="all"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.mcapAll') }}
              </option>
              <option
                value="high"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.mcapHigh') }}
              </option>
              <option
                value="low"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.mcapLow') }}
              </option>
            </select>
          </div>

          <div
            class="flex items-center rounded-xl border px-3 py-1.5 transition-all duration-300"
            :class="
              theme.isLight
                ? 'border-sky-100 bg-sky-50/40 text-slate-800'
                : 'border-white/10 bg-[#070A08] text-slate-200'
            "
          >
            <span class="mr-1 font-mono text-[12px] text-slate-500 uppercase">
              {{ t('launchpad.list.vol') }}
            </span>
            <select
              v-model="volumeFilter"
              class="cursor-pointer bg-transparent text-xs font-semibold outline-none"
              :class="theme.isLight ? 'text-slate-800' : 'text-slate-200'"
            >
              <option
                value="all"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.volAll') }}
              </option>
              <option
                value="some"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.volSome') }}
              </option>
              <option
                value="none"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.volNone') }}
              </option>
            </select>
          </div>

          <div
            class="flex items-center rounded-xl border px-3 py-1.5 transition-all duration-300"
            :class="
              theme.isLight
                ? 'border-sky-100 bg-sky-50/40 text-slate-800'
                : 'border-white/10 bg-[#070A08] text-slate-200'
            "
          >
            <span class="mr-1 font-mono text-[12px] text-slate-500 uppercase">
              {{ t('launchpad.list.lock') }}
            </span>
            <select
              v-model="lockedFilter"
              class="cursor-pointer bg-transparent text-xs font-semibold outline-none"
              :class="theme.isLight ? 'text-slate-800' : 'text-slate-200'"
            >
              <option
                value="all"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.lockAll') }}
              </option>
              <option
                value="staked"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.lockStaked') }}
              </option>
              <option
                value="empty"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.lockEmpty') }}
              </option>
            </select>
          </div>

          <div
            class="flex items-center rounded-xl border px-3 py-1.5 transition-all duration-300"
            :class="
              theme.isLight
                ? 'border-sky-100 bg-sky-50/40 text-slate-800'
                : 'border-white/10 bg-[#070A08] text-slate-200'
            "
          >
            <span class="mr-1 font-mono text-[12px] text-slate-500 uppercase">
              {{ t('launchpad.list.launch') }}
            </span>
            <select
              v-model="statusFilter"
              class="cursor-pointer bg-transparent text-xs font-semibold outline-none"
              :class="theme.isLight ? 'text-slate-800' : 'text-slate-200'"
            >
              <option
                value="all"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.statusAll') }}
              </option>
              <option
                value="node_sale"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.statusNodeSale') }}
              </option>
              <option
                value="graduated"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.statusGraduated') }}
              </option>
              <option
                value="curve"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.statusCurve') }}
              </option>
              <option
                value="upcoming"
                :class="theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'"
              >
                {{ t('launchpad.list.statusUpcoming') }}
              </option>
            </select>
          </div> -->

          <div
            class="flex items-center gap-1 rounded-xl border p-1 transition-all duration-300"
            :class="
              theme.isLight ? 'border-[#cbd4c8] bg-white/50' : 'border-[#1b291e] bg-[#0b110d]/80'
            "
          >
            <button
              type="button"
              class="cursor-pointer rounded-lg p-1.5 transition-all"
              :class="
                viewMode === 'list'
                  ? `${theme.accentText} ${theme.accentBg} ${theme.accentBorder} border font-bold`
                  : theme.isLight
                    ? 'text-[#667066] hover:bg-[#b8ff47]/10 hover:text-[#507c11]'
                    : 'text-[#667066] hover:bg-[#b8ff47]/5 hover:text-[#b8ff47]'
              "
              :title="t('launchpad.list.listView')"
              @click="viewMode = 'list'"
            >
              <List class="h-4 w-4" />
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-lg p-1.5 transition-all"
              :class="
                viewMode === 'grid'
                  ? `${theme.accentText} ${theme.accentBg} ${theme.accentBorder} border font-bold`
                  : theme.isLight
                    ? 'text-[#667066] hover:bg-[#b8ff47]/10 hover:text-[#507c11]'
                    : 'text-[#667066] hover:bg-[#b8ff47]/5 hover:text-[#b8ff47]'
              "
              :title="t('launchpad.list.gridView')"
              @click="viewMode = 'grid'"
            >
              <Grid class="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-2 font-mono text-[12px] text-slate-400">
        <div class="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-500" />
        <span>{{ t('launchpad.list.found', { count: processedProjects.length }) }}</span>
      </div>
    </div>

    <div
      v-if="viewMode === 'list'"
      class="overflow-hidden rounded-[2px] border shadow-2xl transition-all duration-300"
      :class="[theme.cardBg, theme.cardBorder]"
    >
      <div v-if="loadingProjects" class="py-16 text-center font-mono text-xs text-slate-500">
        Loading...
      </div>
      <div v-else class="overflow-x-auto">
        <table class="relative w-full min-w-[1000px] border-collapse text-left">
          <thead>
            <tr
              class="border-b font-sans text-xs uppercase transition-colors select-none"
              :class="
                theme.isLight
                  ? 'border-sky-200 bg-sky-100/40 text-slate-600'
                  : 'border-white/10 bg-white/[0.01] text-slate-400'
              "
            >
              <th class="w-[22rem] py-4 pl-6 font-medium">
                <div
                  class="flex cursor-pointer items-center gap-1"
                  :class="theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'"
                  @click="handleSort('name')"
                >
                  <span>{{ t('launchpad.list.columns.token') }}</span>
                  <ArrowUpDown class="h-3 w-3 text-slate-500" />
                </div>
              </th>
              <th class="min-w-[9rem] px-4 py-4 font-medium whitespace-nowrap">
                {{ t('launchpad.list.columns.status') }}
              </th>
              <th class="px-4 py-4 font-medium">
                <div
                  class="flex cursor-pointer items-center gap-1"
                  :class="theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'"
                  @click="handleSort('nodeProgressPct')"
                >
                  <span>{{ t('launchpad.list.columns.progress') }}</span>
                  <ArrowUpDown class="h-3 w-3 text-slate-500" />
                </div>
              </th>
              <th class="px-4 py-4 font-medium">
                <div
                  class="flex cursor-pointer items-center gap-1"
                  :class="theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'"
                  @click="handleSort('raisedAmount')"
                >
                  <span>{{ t('launchpad.list.columns.raised') }}</span>
                  <ArrowUpDown class="h-3 w-3 text-slate-500" />
                </div>
              </th>
              <th class="px-4 py-4 font-medium">
                <div
                  class="flex cursor-pointer items-center gap-1"
                  :class="theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'"
                  @click="handleSort('currentPrice')"
                >
                  <span>{{ t('launchpad.list.columns.price') }}</span>
                  <ArrowUpDown class="h-3 w-3 text-slate-500" />
                </div>
              </th>
              <th class="px-4 py-4 font-medium">
                <div
                  class="flex cursor-pointer items-center gap-1"
                  :class="theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'"
                  @click="handleSort('marketCap')"
                >
                  <span>{{ t('launchpad.list.columns.mcap') }}</span>
                  <ArrowUpDown class="h-3 w-3 text-slate-500" />
                </div>
              </th>
              <th class="px-4 py-4 font-medium">
                <div
                  class="flex cursor-pointer items-center gap-1"
                  :class="theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'"
                  @click="handleSort('floorPrice')"
                >
                  <span>{{ t('launchpad.list.columns.floor') }}</span>
                  <ArrowUpDown class="h-3 w-3 text-slate-500" />
                </div>
              </th>
              <!-- <th class="py-4 pr-6 pl-4 text-right font-medium">
                <div
                  class="flex cursor-pointer items-center justify-end gap-1"
                  :class="theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'"
                  @click="handleSort('fdv')"
                >
                  <span>{{ t('launchpad.list.columns.fdv') }}</span>
                  <ArrowUpDown class="h-3 w-3 text-slate-500" />
                </div>
              </th> -->
            </tr>
          </thead>
          <tbody class="divide-y" :class="theme.isLight ? 'divide-sky-100' : 'divide-white/5'">
            <tr
              v-for="p in processedProjects"
              :key="p.id"
              class="group cursor-pointer bg-transparent transition-colors"
              :class="
                theme.isLight
                  ? 'text-slate-800 hover:bg-sky-100/30'
                  : 'text-slate-200 hover:bg-white/[0.02]'
              "
              @click="selectProject(p.id)"
            >
              <td class="py-3.5 pl-6">
                <div class="flex items-center gap-3">
                  <img
                    v-if="p.brandImage"
                    :src="p.brandImage"
                    :alt="`${p.name} logo`"
                    referrerpolicy="no-referrer"
                    class="h-10 w-10 shrink-0 rounded-full border object-cover"
                    :class="theme.isLight ? 'border-sky-250 bg-white' : 'border-white/10'"
                  />
                  <div
                    v-else
                    class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-bold"
                    :class="[
                      p.textColor,
                      theme.isLight ? 'border-sky-200 bg-sky-100/50' : 'border-white/10 bg-white/5',
                    ]"
                  >
                    {{ p.symbol.slice(0, 2).toUpperCase() }}
                  </div>

                  <div class="space-y-0.5 text-left">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span
                        class="font-sans text-sm font-bold transition-colors"
                        :class="
                          theme.isLight
                            ? 'text-slate-900 group-hover:text-sky-600'
                            : 'group-hover:text-sky-350 text-white'
                        "
                      >
                        {{ p.name }}
                      </span>
                      <CheckCircle2
                        v-if="p.isVerified"
                        class="h-3.5 w-3.5"
                        :class="theme.isLight ? 'text-sky-600' : 'fill-sky-900/40 text-sky-400'"
                        title="AVM Verified"
                      />
                      <span class="font-mono text-[12px] font-bold text-slate-500 uppercase">
                        {{ p.symbol }}
                      </span>
                    </div>
                    <div class="flex items-center gap-2 font-mono text-[12px] text-slate-500">
                      <span>{{ formatRelativeUpdatedAt(p.createdAt) }}</span>
                      <span>•</span>
                      <div
                        class="flex items-center gap-1.5 transition-colors"
                        :class="
                          theme.isLight ? 'text-slate-500 hover:text-sky-700' : 'hover:text-sky-300'
                        "
                        title="Copy creator address"
                        @click="handleCopyAddr($event, p.creatorAddress, p.id)"
                      >
                        <span>{{ formatAddress(p.creatorAddress) }}</span>
                        <Check v-if="copiedId === p.id" class="h-2.5 w-2.5 text-emerald-400" />
                        <Copy v-else class="h-2.5 w-2.5" />
                      </div>
                    </div>
                  </div>
                </div>
              </td>
              <td class="px-4 py-3.5 whitespace-nowrap">
                <span
                  class="inline-block shrink-0 rounded border px-2 py-0.5 font-mono text-[11px] font-bold tracking-wide whitespace-nowrap uppercase"
                  :class="getGridStatusClass(p.status)"
                >
                  {{ getGridStatusLabel(p.status) }}
                </span>
              </td>
              <td
                class="px-4 py-3.5 font-mono text-xs font-semibold transition-colors"
                :class="theme.isLight ? 'text-slate-900' : 'text-white'"
              >
                {{ formatProgress(p) }}
              </td>
              <td
                class="px-4 py-3.5 font-mono text-xs font-semibold transition-colors"
                :class="theme.isLight ? 'text-emerald-700' : 'text-emerald-400'"
              >
                {{ formatRaisedAmount(p.raisedAmount) }}
              </td>
              <td
                class="px-4 py-3.5 font-mono text-xs font-bold transition-colors"
                :class="theme.isLight ? 'text-slate-900' : 'text-white'"
              >
                {{ formatStablePrice(p.currentPrice) }}
              </td>
              <td
                class="px-4 py-3.5 font-mono text-xs font-semibold transition-colors"
                :class="theme.isLight ? 'text-slate-900' : 'text-white'"
              >
                {{ formatUsdAmount(p.marketCap || 0) }}
              </td>
              <td
                class="px-4 py-3.5 font-mono text-xs transition-colors"
                :class="theme.isLight ? 'text-slate-700' : 'text-slate-350'"
              >
                {{ p.floorPrice ? formatStablePrice(p.floorPrice) : t('launchpad.list.dash') }}
              </td>
              <!-- <td
                class="py-3.5 pr-6 pl-4 text-right font-mono text-xs font-medium transition-colors"
                :class="theme.isLight ? 'text-slate-700' : 'text-slate-300'"
              >
                {{ formatUsdAmount(p.fdv || 0) }}
              </td> -->
            </tr>
          </tbody>
        </table>
      </div>

      <div
        v-if="!loadingProjects && processedProjects.length === 0"
        class="space-y-2 bg-white/[0.01] py-16 text-center font-sans"
      >
        <p class="font-mono text-xs tracking-wider text-slate-500 uppercase">
          {{ t('launchpad.list.emptyTitle') }}
        </p>
        <p class="text-xs text-slate-400">{{ t('launchpad.list.emptySub') }}</p>
      </div>
    </div>

    <div v-else class="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
      <div
        v-for="p in processedProjects"
        :key="p.id"
        class="group relative flex min-h-[380px] flex-col justify-between overflow-hidden rounded-2xl border p-6 shadow-sm transition-all duration-350"
        :class="
          theme.isLight
            ? 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
            : 'border-white/10 bg-white/[0.02] text-slate-200 hover:border-white/20'
        "
      >
        <div
          class="pointer-events-none absolute inset-0 opacity-40"
          :style="{ background: p.radialBg }"
        />

        <div class="relative z-10 space-y-6 text-left">
          <div class="flex items-center justify-between gap-2">
            <span
              class="shrink-0 rounded px-2.5 py-0.5 font-mono text-[12px] font-bold uppercase"
              :class="getGridStatusClass(p.status)"
            >
              {{ getGridStatusLabel(p.status) }}
            </span>
            <span class="truncate font-mono text-[12px] tracking-wide break-all text-slate-500">
              {{ formatAddress(p.id) }}
            </span>
          </div>

          <div class="flex items-center gap-3">
            <img
              v-if="p.brandImage"
              :src="p.brandImage"
              :alt="`${p.name} Logo`"
              referrerpolicy="no-referrer"
              class="h-12 w-12 shrink-0 rounded-xl border object-cover"
              :class="theme.isLight ? 'border-slate-200 bg-white' : 'border-white/10'"
            />
            <div
              v-else
              class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border font-mono text-base font-bold"
              :class="[
                p.textColor,
                theme.isLight ? 'border-slate-200 bg-slate-100' : 'border-white/10 bg-white/5',
              ]"
            >
              {{ p.symbol.slice(0, 2).toUpperCase() }}
            </div>
            <div class="space-y-1 text-left">
              <h3
                class="text-xl leading-tight font-bold tracking-tight"
                :class="theme.isLight ? 'font-extrabold text-slate-950' : 'text-white'"
              >
                {{ p.name }}
              </h3>
              <div class="font-mono text-xs font-bold" :class="p.textColor">{{ p.symbol }}</div>
            </div>
          </div>

          <p
            v-if="p.description"
            class="min-h-[48px] text-left font-sans text-xs leading-relaxed"
            :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'"
          >
            {{ p.description }}
          </p>
          <p
            v-else
            class="min-h-[48px] text-left font-sans text-xs leading-relaxed"
            :class="theme.isLight ? 'font-medium text-slate-500' : 'text-slate-500'"
          >
            {{ formatRelativeUpdatedAt(p.updatedAt) }}
          </p>

          <div
            class="grid grid-cols-2 gap-4 border-t pt-4 font-mono text-[12px] leading-tight"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
          >
            <template v-if="p.status === 'node_sale'">
              <div>
                <span class="text-slate-500">{{ t('launchpad.list.grid.progress') }}</span>
                <div
                  class="text-xs font-bold"
                  :class="theme.isLight ? 'font-extrabold text-slate-900' : 'text-white'"
                >
                  {{ formatProgress(p) }}
                </div>
              </div>
              <div>
                <span class="text-slate-500">{{ t('launchpad.list.grid.raised') }}</span>
                <div
                  class="text-xs font-bold"
                  :class="theme.isLight ? 'font-extrabold text-emerald-700' : 'text-emerald-300'"
                >
                  {{ formatRaisedAmount(p.raisedAmount) }}
                </div>
              </div>
              <div>
                <span class="text-slate-500">{{ t('launchpad.list.grid.price') }}</span>
                <div
                  class="text-xs font-bold"
                  :class="theme.isLight ? 'font-extrabold text-slate-900' : 'text-white'"
                >
                  {{ formatStablePrice(p.currentPrice) }}
                </div>
              </div>
              <!-- <div>
                <span class="text-slate-500">{{ t('launchpad.list.columns.fdv') }}</span>
                <div
                  class="text-xs font-bold"
                  :class="theme.isLight ? 'font-extrabold text-slate-900' : 'text-white'"
                >
                  {{ formatUsdAmount(p.fdv || 0) }}
                </div>
              </div> -->
            </template>
            <template v-else>
              <div>
                <span class="text-slate-500">{{ t('launchpad.list.grid.price') }}</span>
                <div
                  class="text-xs font-bold"
                  :class="theme.isLight ? 'font-extrabold text-slate-900' : 'text-white'"
                >
                  {{ formatStablePrice(p.currentPrice) }}
                </div>
              </div>
              <div>
                <span class="text-slate-500">{{ t('launchpad.list.grid.floor') }}</span>
                <div
                  class="text-xs font-bold"
                  :class="theme.isLight ? 'font-extrabold text-emerald-700' : 'text-emerald-300'"
                >
                  {{ p.floorPrice ? formatStablePrice(p.floorPrice) : t('launchpad.list.dash') }}
                </div>
              </div>
              <div>
                <span class="text-slate-500">{{ t('launchpad.list.grid.staking') }}</span>
                <div
                  class="text-xs font-bold"
                  :class="theme.isLight ? 'font-extrabold text-slate-900' : 'text-white'"
                >
                  {{ p.totalPledged.toLocaleString() }} {{ p.symbol }}
                </div>
              </div>
              <div>
                <span class="text-slate-500">
                  {{ t('launchpad.list.columns.aboveFloor') }}
                </span>
                <div
                  class="text-xs font-bold"
                  :class="theme.isLight ? 'font-extrabold text-indigo-600' : 'text-[#f7d794]'"
                >
                  {{ p.aboveFloor || 0 }}%
                </div>
              </div>
            </template>
          </div>
        </div>

        <div class="relative z-10 pt-6">
          <button
            type="button"
            class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-3 font-mono text-xs font-bold transition-all"
            :class="
              theme.isLight
                ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                : 'border-white/10 bg-white/5 text-slate-200 hover:border-white/20 hover:bg-white/10'
            "
            @click="selectProject(p.id)"
          >
            <span>{{ t('launchpad.list.grid.analyze') }}</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
