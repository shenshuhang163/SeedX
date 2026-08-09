<template>
  <div
    class="space-y-5 rounded-2xl border p-6 text-left transition-all duration-300"
    :class="[theme.cardBg, theme.cardBorder]"
  >
    <div class="flex items-start justify-between gap-4">
      <div>
        <h3
          class="flex items-center gap-2 font-mono text-sm font-semibold tracking-wider uppercase transition-colors"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          <Crown class="h-4 w-4 text-amber-400" />
          <span>{{ t('launchpad.points.team.title') }}</span>
          <span
            class="rounded-full border px-2 py-0.5 text-[12px] tracking-wide"
            :class="
              isTeamLeader
                ? 'border-[#b8ff47]/35 bg-[#b8ff47]/10 text-[#b8ff47]'
                : 'border-slate-500/25 bg-slate-500/10 text-slate-400'
            "
          >
            {{
              isTeamLeader
                ? t('launchpad.points.team.leaderBadge')
                : t('launchpad.points.team.memberBadge')
            }}
          </span>
        </h3>
        <p class="mt-1 text-[12px] text-slate-400">{{ t('launchpad.points.team.desc') }}</p>
      </div>
      <Loader2 v-if="loading" class="h-4 w-4 shrink-0 animate-spin text-slate-400" />
    </div>

    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <div
        v-for="item in statItems"
        :key="item.label"
        class="min-w-0 rounded-xl border p-4 transition-all duration-300"
        :class="theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'"
      >
        <div class="mb-2 font-mono text-[12px] text-slate-400 uppercase">{{ item.label }}</div>
        <div
          class="truncate font-mono text-base font-bold"
          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
          :title="item.title || String(item.value)"
        >
          {{ item.value }}
        </div>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2 font-mono text-[12px]">
        <span class="text-slate-400">
          <template v-if="nextThreshold">
            {{
              t('launchpad.points.team.toNextTier', {
                points: formatPoints(summary?.pointsToNextRewardTier),
                threshold: formatPoints(nextThreshold),
              })
            }}
          </template>
          <template v-else>{{ t('launchpad.points.team.maxTier') }}</template>
        </span>
        <span class="text-[#b8ff47]">{{ tierProgress.toFixed(1) }}%</span>
      </div>
      <div class="h-2 w-full overflow-hidden rounded-full bg-white/5">
        <div
          class="h-full rounded-full bg-gradient-to-r from-amber-400 to-[#b8ff47] transition-all duration-500"
          :style="{ width: `${tierProgress}%` }"
        />
      </div>
    </div>

    <div v-if="tiers.length" class="space-y-2">
      <div class="font-mono text-[12px] tracking-wide text-slate-400 uppercase">
        {{ t('launchpad.points.team.tierTableTitle') }}
      </div>
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <div
          v-for="tier in tiers"
          :key="tier.rewardRateBps"
          class="rounded-xl border p-3 font-mono transition-all duration-300"
          :class="
            tier.rewardRateBps === currentRateBps
              ? 'border-[#b8ff47]/40 bg-[#b8ff47]/10'
              : theme.isLight
                ? 'border-slate-200 bg-slate-100/50'
                : 'border-white/5 bg-[#070A08]'
          "
        >
          <div
            class="text-sm font-bold"
            :class="
              tier.rewardRateBps === currentRateBps
                ? 'text-[#b8ff47]'
                : theme.isLight
                  ? 'text-slate-900'
                  : 'text-white'
            "
          >
            {{ formatBpsPercent(tier.rewardRateBps) }}
          </div>
          <div class="mt-1 text-[12px] text-slate-500">
            ≥ {{ formatPoints(tier.minDownlineBasePoints) }}
          </div>
        </div>
      </div>
      <!-- <p v-if="timing" class="text-[12px] text-slate-500">{{ timing }}</p> -->
    </div>
  </div>
</template>

<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import { Crown, Loader2 } from 'lucide-vue-next';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import type { TeamPointsSummary, TeamRewardTier } from '@/types/api';
import { formatBpsPercent, formatPoints, teamTierProgressPercent } from '@/utils/points';

const props = defineProps<{
  summary: TeamPointsSummary | null;
  tiers?: TeamRewardTier[];
  timing?: string;
  loading?: boolean;
}>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();

const tiers = computed(() => props.tiers || []);
const isTeamLeader = computed(() => props.summary?.isTeamLeader === true);
const currentRateBps = computed(() => props.summary?.currentRewardRateBps ?? 0);
const nextThreshold = computed(() => {
  const value = props.summary?.nextRewardThreshold?.trim();
  return value && Number(value) > 0 ? value : '';
});

const tierProgress = computed(() =>
  teamTierProgressPercent(props.summary?.cumulativeBasePoints, nextThreshold.value),
);

const statItems = computed(() => {
  const leader = props.summary?.teamLeaderAddress?.trim();
  return [
    {
      label: t('launchpad.points.team.leaderAddress'),
      value: leader ? formatAddress(leader) : '-',
      title: leader || '',
    },
    {
      label: t('launchpad.points.team.downlineCount'),
      value: String(props.summary?.downlineCount ?? 0),
      title: '',
    },
    {
      label: t('launchpad.points.team.cumulativeBasePoints'),
      value: formatPoints(props.summary?.cumulativeBasePoints),
      title: '',
    },
    {
      label: t('launchpad.points.team.currentRate'),
      value: formatBpsPercent(currentRateBps.value),
      title: '',
    },
    {
      label: t('launchpad.points.team.rewardTotal'),
      value: formatPoints(props.summary?.teamOperationRewardTotal),
      title: '',
    },
  ];
});
</script>
