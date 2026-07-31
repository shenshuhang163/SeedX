<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  RefreshCw,
  Shield,
  Sparkles,
} from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { ProjectStatus } from '@/types/launchpad';

const router = useRouter();
const { t, locale } = useI18n();
const { theme } = useLaunchpadTheme();
const { localizeProject } = useLaunchpadLocalize();
const isZh = computed(() => locale.value.startsWith('zh'));
const launchpadStore = useLaunchpadStore();
const { projects, stableTokenSymbol } = storeToRefs(launchpadStore);

const carouselIndex = ref(0);

const activeSpotlight = computed(() => projects.value.slice(0, 5));
const activeRawProject = computed(() => activeSpotlight.value[carouselIndex.value]);
const activeProject = computed(() =>
  activeRawProject.value ? localizeProject(activeRawProject.value) : null,
);

function handleNextSpotlight() {
  if (!activeSpotlight.value.length) return;
  carouselIndex.value = (carouselIndex.value + 1) % activeSpotlight.value.length;
}

function handlePrevSpotlight() {
  if (!activeSpotlight.value.length) return;
  carouselIndex.value =
    (carouselIndex.value - 1 + activeSpotlight.value.length) % activeSpotlight.value.length;
}

function getStatusLabel(status: ProjectStatus) {
  if (status === 'node_sale') return t('launchpad.detail.tag.nodesale');
  if (status === 'curve_trading') return t('launchpad.detail.tag.curve');
  if (status === 'graduated') return t('launchpad.detail.tag.graduated');
  return status.replace('_', ' ');
}

function getStatusClass(status: ProjectStatus) {
  if (status === 'graduated') return 'bg-sky-500/10 text-sky-400 border border-sky-450/20';
  if (status === 'curve_trading')
    return 'bg-emerald-500/10 text-emerald-400 border border-emerald-450/20';
  if (status === 'node_sale') return 'bg-amber-500/10 text-amber-400 border border-amber-450/20';
  return 'bg-slate-800 text-slate-400';
}

function openProject(id: string) {
  router.push(`/project/${id}`);
}

function formatUsdAmount(value: number) {
  if (!value) return '—';
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

function formatStablePrice(value: number) {
  if (!value) return t('launchpad.list.pendingLaunch');
  return `${value.toFixed(6)} ${stableTokenSymbol.value}`;
}

function getCarouselProgress(project: NonNullable<typeof activeProject.value>) {
  if (project.status === 'node_sale') {
    return project.nodeProgressPct ?? 0;
  }
  if (!project.maxSupply) return 0;
  return (project.supply / project.maxSupply) * 100;
}
</script>

<template>
  <div class="animate-fade-in space-y-28 pb-12 font-sans transition-colors duration-500">
    <!-- SECTION 1: HERO VIEW -->
    <section
      class="pb-[60px] relative flex min-h-[650px] flex-col justify-center overflow-hidden border-b border-[#1b291e]"
    >
      <div
        class="absolute top-1/4 left-1/4 -z-10 h-96 w-96 rounded-full blur-[130px] transition-all duration-1000"
        :class="theme.glow1"
      />
      <div
        class="absolute right-1/4 bottom-1/3 -z-10 h-96 w-96 rounded-full blur-[130px] transition-all duration-1000"
        :class="theme.glow2"
      />

      <div class="grid grid-cols-1 items-center gap-14 lg:grid-cols-12">
        <div class="space-y-8 text-left lg:col-span-7">
          <div class="seedx-page-kicker inline-flex items-center gap-2 text-[14px]">
            <Sparkles class="h-4 w-4" />
            <span>{{ t('launchpad.hero.badge') }}</span>
          </div>

          <div class="space-y-4">
            <h1
              class="font-['Space_Grotesk'] text-3xl leading-[1.2] font-medium tracking-[-0.055em] transition-colors duration-300 sm:text-7xl xl:text-[64px]"
              :class="theme.isLight ? 'text-slate-900' : 'text-white'"
            >
              {{ t('launchpad.hero.titlePart1') }}
              <br />
              <span class="text-[#b8ff47]">
                {{ t('launchpad.hero.titlePart2') }}
              </span>
            </h1>
            <p
              class="max-w-2xl text-sm leading-7 font-normal transition-colors duration-300 sm:text-base"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.hero.subtitle') }}
            </p>
          </div>

          <div class="flex flex-wrap gap-4 pt-4">
            <button
              type="button"
              class="seedx-primary-action flex cursor-pointer items-center gap-8 px-7 py-3.5 text-sm font-semibold transition-all active:scale-98"
              :class="[theme.activeBtnBg, theme.activeBtnText]"
              @click="router.push('/create')"
            >
              <span>{{ t('launchpad.hero.btn.launch') }}</span>
              <ArrowRight class="h-4 w-4" />
            </button>
            <button
              type="button"
              class="seedx-secondary-action flex cursor-pointer items-center gap-1 px-7 py-3.5 text-sm font-medium transition-all active:scale-98"
              :class="
                theme.isLight
                  ? 'border-sky-200 bg-white text-sky-700 hover:bg-sky-50'
                  : 'border-white/10 bg-white/5 text-white hover:bg-white/10'
              "
              @click="router.push('/projects')"
            >
              <span>{{ t('launchpad.hero.btn.projects') }}</span>
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-xl px-6 py-3.5 text-sm font-medium transition-all"
              :class="
                theme.isLight
                  ? 'text-slate-500 hover:text-slate-800'
                  : 'text-slate-400 hover:text-white'
              "
              @click="router.push('/governance')"
            >
              <span>{{ t('launchpad.hero.btn.governance') }}</span>
            </button>
          </div>
        </div>

        <div class="relative lg:col-span-5">
          <div class="seedx-panel relative overflow-hidden p-7 lg:p-9">
            <div
              class="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(184,255,71,0.12),transparent_45%)]"
            />
            <template v-if="activeProject">
              <div class="relative flex items-start justify-between">
                <div>
                  <div class="seedx-page-kicker">{{ t('launchpad.page.kicker.homeFeatured') }}</div>
                  <h2 class="mt-3 text-xl text-[#f5f7f2]">{{ activeProject.name }}</h2>
                  <div class="mt-1 font-mono text-[12px] text-[#667066]">
                    {{ activeProject.symbol }} / {{ stableTokenSymbol }}
                  </div>
                </div>
                <span
                  class="border border-[#b8ff47]/40 px-2 py-1 font-mono text-[12px] text-[#b8ff47]"
                >
                  {{ getStatusLabel(activeProject.status) }}
                </span>
              </div>
              <div class="relative mt-10">
                <div class="font-mono text-[12px] text-[#667066]">{{ t('launchpad.home.marketPrice') }}</div>
                <div class="mt-2 font-mono text-3xl text-[#f5f7f2]">
                  {{ formatStablePrice(activeProject.currentPrice) }}
                </div>
                <div class="mt-8 h-36 border-y border-[#1b291e] py-5">
                  <div class="flex h-full items-end gap-1">
                    <span
                      v-for="height in [22, 38, 31, 52, 47, 69, 61, 84, 78, 96, 88, 100]"
                      :key="height"
                      class="flex-1 bg-gradient-to-t from-[#b8ff47]/5 to-[#b8ff47]/70"
                      :style="{ height: `${height}%` }"
                    />
                  </div>
                </div>
                <div class="mt-6 flex items-end justify-between">
                  <div>
                    <div class="font-mono text-[12px] text-[#667066]">{{ t('launchpad.home.raised') }}</div>
                    <div class="mt-1 font-mono text-sm text-[#f5f7f2]">
                      {{ formatUsdAmount(activeProject.raisedAmount) }}
                    </div>
                  </div>
                  <div class="w-1/2">
                    <div class="flex justify-between font-mono text-[12px] text-[#92998f]">
                      <span>{{ t('launchpad.home.nodeSale') }}</span>
                      <span>{{ getCarouselProgress(activeProject).toFixed(0) }}%</span>
                    </div>
                    <div class="mt-2 h-[2px] bg-[#243027]">
                      <div
                        class="h-full bg-[#b8ff47]"
                        :style="{ width: `${Math.min(100, getCarouselProgress(activeProject))}%` }"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </template>
            <div v-else class="relative py-24 text-center font-mono text-xs text-[#667066]">
              {{ t('launchpad.home.noActiveMarket') }}
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- SECTION 2: WHY AVM -->
    <section class="space-y-12">
      <div class="mx-auto max-w-3xl space-y-4 text-center">
        <div
          class="font-mono text-xs tracking-widest uppercase transition-colors duration-300 md:text-sm"
          :class="theme.isLight ? 'font-extrabold text-sky-600' : 'text-emerald-400'"
        >
          {{ t('launchpad.why.section.tag') }}
        </div>
        <h2
          class="text-3xl font-semibold tracking-tight transition-colors duration-300 sm:text-5xl"
          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
        >
          {{ t('launchpad.why.section.title') }}
        </h2>
        <p
          class="text-sm transition-colors duration-300 sm:text-base"
          :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
        >
          {{ t('launchpad.why.section.sub') }}
        </p>
      </div>

      <div class="grid grid-cols-1 gap-8 text-left md:grid-cols-3">
        <div
          class="group space-y-6 rounded-2xl border p-8 backdrop-blur-md transition-all duration-300 hover:-translate-y-1"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <div
            class="flex h-12 w-12 items-center justify-center rounded-xl transition-transform group-hover:scale-110"
            :class="theme.isLight ? 'bg-sky-100 text-sky-600' : 'bg-sky-500/10 text-sky-300'"
          >
            <Shield class="h-6 w-6" />
          </div>
          <div class="space-y-3">
            <h3
              class="text-xl font-medium transition-colors"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
            >
              {{ t('launchpad.why.card1.title') }}
            </h3>
            <p
              class="text-sm leading-relaxed transition-colors"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.why.card1.desc') }}
            </p>
          </div>
          <div
            class="flex items-center gap-1.5 border-t pt-2 font-mono text-xs transition-colors"
            :class="
              theme.isLight ? 'border-slate-100 text-sky-600' : 'border-white/5 text-[#9be7ff]'
            "
          >
            <span>{{ t('launchpad.why.card1.foot') }}</span>
            <ChevronRight class="h-3 w-3 animate-pulse" />
          </div>
        </div>

        <div
          class="group space-y-6 rounded-2xl border p-8 backdrop-blur-md transition-all duration-300 hover:-translate-y-1"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <div
            class="flex h-12 w-12 items-center justify-center rounded-xl transition-transform group-hover:scale-110"
            :class="
              theme.isLight
                ? 'bg-emerald-50 text-emerald-600'
                : 'bg-emerald-500/10 text-emerald-300'
            "
          >
            <Cpu class="h-6 w-6" />
          </div>
          <div class="space-y-3">
            <h3
              class="text-xl font-medium transition-colors"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
            >
              {{ t('launchpad.why.card2.title') }}
            </h3>
            <p
              class="text-sm leading-relaxed transition-colors"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.why.card2.desc') }}
            </p>
          </div>
          <div
            class="flex items-center gap-1.5 border-t pt-2 font-mono text-xs transition-colors"
            :class="
              theme.isLight ? 'border-slate-100 text-emerald-600' : 'border-white/5 text-[#7cf7c3]'
            "
          >
            <span>{{ t('launchpad.why.card2.foot') }}</span>
            <ChevronRight class="h-3 w-3 animate-pulse" />
          </div>
        </div>

        <div
          class="group space-y-6 rounded-2xl border p-8 backdrop-blur-md transition-all duration-300 hover:-translate-y-1"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <div
            class="flex h-12 w-12 items-center justify-center rounded-xl transition-transform group-hover:scale-110"
            :class="theme.isLight ? 'bg-amber-50 text-amber-600' : 'bg-amber-500/10 text-amber-300'"
          >
            <RefreshCw class="h-6 w-6" />
          </div>
          <div class="space-y-3">
            <h3
              class="text-xl font-medium transition-colors"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
            >
              {{ t('launchpad.why.card3.title') }}
            </h3>
            <p
              class="text-sm leading-relaxed transition-colors"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.why.card3.desc') }}
            </p>
          </div>
          <div
            class="flex items-center gap-1.5 border-t pt-2 font-mono text-xs transition-colors"
            :class="
              theme.isLight ? 'border-slate-100 text-amber-600' : 'border-white/5 text-[#f7d794]'
            "
          >
            <span>{{ t('launchpad.why.card3.foot') }}</span>
            <ChevronRight class="h-3 w-3 animate-pulse" />
          </div>
        </div>
      </div>
    </section>

    <!-- SECTION 3: PLATFORM STATS -->
    <section
      class="relative overflow-hidden rounded-3xl border py-12 transition-all duration-300"
      :class="[theme.cardBg, theme.cardBorder]"
    >
      <div
        class="pointer-events-none absolute inset-0 bg-radial-[circle_at_center,rgba(99,102,241,0.03)_0%,transparent_80%]"
      />
      <div class="mx-auto grid max-w-6xl grid-cols-2 gap-8 px-4 text-center lg:grid-cols-4">
        <div class="space-y-2">
          <div
            class="animate-fade-in font-mono text-3xl font-bold tracking-tight transition-colors sm:text-5xl"
            :class="theme.isLight ? 'text-slate-800' : 'text-white'"
          >
            18
          </div>
          <div class="font-mono text-xs tracking-widest text-slate-400 uppercase">
            {{ t('launchpad.stats.launched') }}
          </div>
        </div>
        <div
          class="space-y-2 border-l"
          :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
        >
          <div
            class="animate-fade-in font-mono text-3xl font-bold tracking-tight sm:text-5xl"
            :class="theme.isLight ? 'text-emerald-600' : 'text-emerald-400'"
          >
            $2.84M
          </div>
          <div class="font-mono text-xs tracking-widest text-slate-400 uppercase">
            {{ t('launchpad.stats.volume') }}
          </div>
        </div>
        <div
          class="space-y-2 border-l"
          :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
        >
          <div
            class="animate-fade-in font-mono text-3xl font-bold tracking-tight sm:text-5xl"
            :class="theme.isLight ? 'text-sky-600' : 'text-sky-400'"
          >
            1,284
          </div>
          <div class="font-mono text-xs tracking-widest text-slate-400 uppercase">
            {{ t('launchpad.stats.participants') }}
          </div>
        </div>
        <div
          class="space-y-2 border-l"
          :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
        >
          <div
            class="animate-fade-in font-mono text-3xl font-bold tracking-tight sm:text-5xl"
            :class="theme.isLight ? 'text-amber-600' : 'text-amber-300'"
          >
            4
          </div>
          <div class="font-mono text-xs tracking-widest text-slate-400 uppercase">
            {{ t('launchpad.stats.graduated') }}
          </div>
        </div>
      </div>
    </section>

    <!-- SECTION 4: DEMO PROJECT SPOTLIGHT -->
    <section class="space-y-12">
      <div class="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
        <div class="space-y-4 text-left">
          <div class="font-mono text-xs tracking-widest text-[#f7d794] uppercase">
            {{ t('launchpad.carousel.tag') }}
          </div>
          <h2 class="text-3xl font-semibold tracking-tight">
            {{ t('launchpad.carousel.head') }}
          </h2>
          <p class="max-w-2xl text-sm text-slate-400">
            {{ t('launchpad.carousel.desc') }}
          </p>
        </div>
        <div class="flex items-center justify-start gap-2">
          <button
            type="button"
            class="cursor-pointer rounded-lg border border-white/10 bg-white/5 p-2 transition-all hover:bg-white/10 sm:p-3"
            @click="handlePrevSpotlight"
          >
            <ChevronLeft class="h-5 w-5" />
          </button>
          <span class="px-2 font-mono text-xs whitespace-nowrap text-slate-400">
            {{ carouselIndex + 1 }} {{ t('launchpad.carousel.of') }} {{ activeSpotlight.length }}
          </span>
          <button
            type="button"
            class="cursor-pointer rounded-lg border border-white/10 bg-white/5 p-2 transition-all hover:bg-white/10 sm:p-3"
            @click="handleNextSpotlight"
          >
            <ChevronRight class="h-5 w-5" />
          </button>
        </div>
      </div>

      <div
        v-if="activeProject"
        class="group relative grid grid-cols-1 gap-8 overflow-hidden rounded-3xl border border-white/10 bg-white/[0.02] p-6 transition-all duration-300 sm:p-12 lg:grid-cols-12"
      >
        <div
          class="pointer-events-none absolute inset-0 opacity-60 transition-all duration-500"
          :style="{ background: activeProject.radialBg }"
        />

        <div class="relative z-10 flex flex-col justify-between space-y-6 text-left lg:col-span-7">
          <div class="space-y-4">
            <div class="flex items-center gap-3">
              <div
                class="rounded px-2.5 py-0.5 font-mono text-[12px] font-bold uppercase"
                :class="getStatusClass(activeProject.status)"
              >
                {{ getStatusLabel(activeProject.status) }}
              </div>
              <span class="font-mono text-xs text-slate-400">
                {{ t('launchpad.carousel.id') }}: {{ formatAddress(activeProject.id) }}
              </span>
            </div>

            <div class="flex flex-col items-start gap-4 pt-1 sm:flex-row sm:items-center">
              <img
                v-if="activeProject.brandImage"
                :src="activeProject.brandImage"
                :alt="`${activeProject.name} Logo`"
                referrerpolicy="no-referrer"
                class="h-14 w-14 shrink-0 rounded-xl border border-white/10 object-cover outline-2 outline-offset-2"
                :class="theme.isLight ? 'outline-sky-200' : 'outline-white/15'"
              />
              <div
                v-else
                class="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 font-mono text-xl font-bold"
                :class="activeProject.textColor"
              >
                {{ activeProject.symbol.slice(0, 2).toUpperCase() }}
              </div>
              <h3
                class="mb-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-3xl leading-none font-semibold tracking-tight transition-colors sm:text-5xl"
                :class="theme.isLight ? 'text-slate-900' : 'text-white'"
              >
                <span>{{ activeProject.name }}</span>
                <span class="font-mono text-base leading-none sm:text-2xl" :class="activeProject.textColor">
                  ({{ activeProject.symbol }})
                </span>
              </h3>
            </div>

            <p
              class="max-w-xl text-sm leading-relaxed transition-colors duration-300 sm:text-base"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ activeProject.description }}
            </p>

            <div
              class="grid grid-cols-2 gap-4 border-t pt-6 font-mono md:grid-cols-4"
              :class="theme.isLight ? 'border-sky-100' : 'border-white/10'"
            >
              <div>
                <div class="text-[12px] tracking-wider text-slate-400 uppercase">
                  {{
                    activeProject.status === 'node_sale'
                      ? t('launchpad.list.grid.progress')
                      : t('launchpad.hall.card.price')
                  }}
                </div>
                <div
                  class="text-lg font-semibold transition-colors"
                  :class="theme.isLight ? 'text-slate-800' : 'text-white'"
                >
                  {{
                    activeProject.status === 'node_sale'
                      ? `${(activeProject.nodeProgressPct ?? 0).toFixed(2)}%`
                      : formatStablePrice(activeProject.currentPrice)
                  }}
                </div>
              </div>
              <div>
                <div class="text-[12px] tracking-wider text-slate-400 uppercase">
                  {{
                    activeProject.status === 'node_sale'
                      ? t('launchpad.list.grid.raised')
                      : t('launchpad.hall.card.floor')
                  }}
                </div>
                <div class="text-lg font-semibold text-[#7cf7c3]">
                  {{
                    activeProject.status === 'node_sale'
                      ? formatUsdAmount(activeProject.raisedAmount)
                      : activeProject.floorPrice
                        ? formatStablePrice(activeProject.floorPrice)
                        : '—'
                  }}
                </div>
              </div>
              <div>
                <div class="text-[12px] tracking-wider text-slate-400 uppercase">
                  {{ t('launchpad.carousel.supplyIssued') }}
                </div>
                <div
                  class="text-lg font-semibold transition-colors"
                  :class="theme.isLight ? 'text-slate-800' : 'text-white'"
                >
                  {{
                    activeProject.status === 'node_sale'
                      ? `${activeProject.soldNodes} / ${activeProject.totalNodes}`
                      : activeProject.supply.toLocaleString()
                  }}
                </div>
              </div>
              <div>
                <div class="text-[12px] tracking-wider text-slate-400 uppercase">
                  {{
                    activeProject.status === 'node_sale'
                      ? t('launchpad.list.columns.fdv')
                      : isZh
                        ? '相对地板'
                        : 'Above floor'
                  }}
                </div>
                <div class="text-lg font-semibold text-[#f7d794]">
                  {{
                    activeProject.status === 'node_sale'
                      ? formatUsdAmount(activeProject.fdv || 0)
                      : `${activeProject.aboveFloor || 0}%`
                  }}
                </div>
              </div>
            </div>
          </div>

          <div class="pt-6">
            <button
              type="button"
              class="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-semibold !text-slate-900 shadow-lg transition-all duration-200 hover:bg-slate-200 active:scale-95"
              @click="openProject(activeProject.id)"
            >
              <span>{{ t('launchpad.carousel.open') }}</span>
              <ArrowRight class="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          class="relative z-10 flex items-center justify-center rounded-2xl border p-6 text-left backdrop-blur-md transition-all duration-300 lg:col-span-5"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <div class="w-full space-y-4">
            <div class="flex items-center justify-between font-mono text-xs">
              <span class="text-slate-400">{{ t('launchpad.carousel.progression') }}</span>
              <span
                class="font-bold transition-colors"
                :class="theme.isLight ? 'text-slate-800' : 'text-white'"
              >
                {{ getCarouselProgress(activeProject).toFixed(1) }}%
              </span>
            </div>
            <div
              class="h-2 w-full overflow-hidden rounded-full"
              :class="theme.isLight ? 'bg-slate-200' : 'bg-slate-950'"
            >
              <div
                class="h-full rounded-full bg-gradient-to-r from-indigo-500 via-sky-400 to-[#7cf7c3]"
                :style="{ width: `${Math.min(getCarouselProgress(activeProject), 100)}%` }"
              />
            </div>

            <div
              class="space-y-2.5 rounded-xl border p-4 font-mono text-xs"
              :class="theme.isLight ? 'border-sky-100 bg-sky-50/50' : 'border-white/5 bg-white/5'"
            >
              <div class="flex justify-between">
                <span class="text-slate-400">{{ t('launchpad.carousel.totalNodes') }}</span>
                <span :class="theme.isLight ? 'text-slate-800' : 'text-white'">
                  {{ activeProject.totalNodes }}
                </span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-400">{{ t('launchpad.carousel.soldNodes') }}</span>
                <span class="font-bold text-amber-300">
                  {{ activeProject.soldNodes }} / {{ activeProject.totalNodes }}
                </span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-400">{{ t('launchpad.carousel.vaultReserves') }}</span>
                <span class="font-semibold text-emerald-400">
                  ${{ activeProject.raisedAmount.toLocaleString() }} USD
                </span>
              </div>
              <div class="flex items-center justify-between border-t border-white/5 pt-2">
                <span class="text-slate-400">{{ t('launchpad.carousel.sponsor') }}</span>
                <span class="max-w-xs truncate font-mono text-[12px] text-slate-300">
                  {{ activeProject.creatorAddress }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- SECTION 5: SIX-PHASE LIFECYCLE -->
    <section class="space-y-12">
      <div class="mx-auto max-w-2xl space-y-4 text-center">
        <div
          class="font-mono text-xs tracking-widest uppercase"
          :class="theme.isLight ? 'font-extrabold text-sky-600' : 'text-[#9be7ff]'"
        >
          {{ t('launchpad.lifecycle.tag') }}
        </div>
        <h2
          class="text-3xl font-semibold tracking-tight transition-colors sm:text-4xl"
          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
        >
          {{ t('launchpad.lifecycle.title') }}
        </h2>
        <p
          class="text-sm sm:text-base"
          :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
        >
          {{ t('launchpad.lifecycle.sub') }}
        </p>
      </div>

      <div class="relative grid grid-cols-1 gap-6 text-left md:grid-cols-6">
        <div
          class="absolute top-[44px] right-[10%] left-[10%] -z-10 hidden h-0.5 md:block"
          :class="
            theme.isLight
              ? 'bg-sky-200'
              : 'bg-gradient-to-r from-sky-500/20 via-emerald-500/20 to-amber-500/20'
          "
        />

        <div
          v-for="(step, index) in 6"
          :key="step"
          class="space-y-4 rounded-2xl border p-5 px-4 transition-all duration-300 hover:-translate-y-1"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <div
            class="flex h-10 w-10 items-center justify-center rounded-full font-mono text-sm font-bold"
            :class="
              index === 0
                ? theme.isLight
                  ? 'bg-sky-100 text-sky-700'
                  : 'bg-sky-500/10 text-sky-400'
                : index === 1
                  ? theme.isLight
                    ? 'bg-indigo-100 text-indigo-700'
                    : 'bg-indigo-500/10 text-indigo-400'
                  : index === 2
                    ? theme.isLight
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-emerald-500/10 text-emerald-400'
                    : index === 3
                      ? theme.isLight
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-yellow-500/10 text-yellow-500'
                      : index === 4
                        ? theme.isLight
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-pink-500/10 text-pink-400'
                        : theme.isLight
                          ? 'text-violet-750 bg-violet-100 font-extrabold'
                          : 'bg-violet-500/10 text-violet-400'
            "
          >
            {{ String(step).padStart(2, '0') }}
          </div>
          <div class="space-y-2">
            <h4
              class="text-base leading-tight font-semibold transition-colors"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
            >
              {{ t(`launchpad.lifecycle.step${step}.title`) }}
            </h4>
            <p
              class="text-xs leading-relaxed"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t(`launchpad.lifecycle.step${step}.desc`) }}
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- SECTION 6: TRUST CERTIFICATION -->
    <section class="space-y-8">
      <div class="mx-auto max-w-xl space-y-4 text-center">
        <div
          class="font-mono text-xs tracking-widest uppercase"
          :class="theme.isLight ? 'font-extrabold text-sky-600' : 'text-[#7cf7c3]'"
        >
          {{ t('launchpad.trust.tag') }}
        </div>
        <h2 class="text-2xl font-semibold tracking-tight sm:text-3xl">
          {{ t('launchpad.trust.title') }}
        </h2>
      </div>

      <div class="mx-auto grid max-w-5xl grid-cols-2 gap-6 text-left md:grid-cols-5">
        <div
          v-for="item in [
            { key: 'mysql' },
            { key: 'worker' },
            { key: 'rpc' },
            { key: 'smoke' },
            { key: 'multisig', wide: true },
          ]"
          :key="item.key"
          class="group space-y-2 rounded-2xl border p-5 text-center transition-all duration-300 hover:-translate-y-1"
          :class="[
            theme.cardBg,
            theme.isLight ? 'border-sky-200/50' : 'border-emerald-500/20'
          ]"
        >
          <CheckCircle2 class="mx-auto h-6 w-6 animate-pulse text-emerald-500" />
          <div
            class="font-mono text-xs font-bold uppercase transition-colors"
            :class="theme.isLight ? 'text-slate-800' : 'text-white'"
          >
            {{ t(`launchpad.trust.${item.key}.title`) }}
          </div>
          <div class="text-[12px] text-slate-400">
            {{ t(`launchpad.trust.${item.key}.sub`) }}
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
