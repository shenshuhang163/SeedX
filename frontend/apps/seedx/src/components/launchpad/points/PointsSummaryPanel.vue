<template>
  <section class="seedx-panel relative overflow-hidden border-[#2a421d] p-7 lg:p-9">
    <div
      class="absolute inset-0 bg-[radial-gradient(circle_at_85%_50%,rgba(184,255,71,0.12),transparent_40%)]"
    />

    <div class="relative space-y-7">
      <div class="min-w-0">
        <div class="font-mono text-[12px] text-[#667066]">
          {{ t('launchpad.points.summary.effectivePoints') }}
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-3">
          <span class="font-mono text-3xl text-[#f5f7f2]" :title="normalizePointString(effectivePoints)">
            {{ formatPoints(effectivePoints) }}
          </span>
          <span
            class="rounded-full border px-3 py-1 font-mono text-[12px] tracking-wide uppercase"
            :class="levelBadgeClass(summary?.personalLevel)"
          >
            {{ summary?.personalLevel || 'L0' }} ·
            {{ levelName(summary?.personalLevel, summary?.personalLevelName, isZh) }}
          </span>
        </div>
        <p class="mt-2 font-mono text-[12px] text-[#667066]">
          {{ t('launchpad.points.summary.effectivePointsHint') }}
        </p>
      </div>

      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2 font-mono text-[12px]">
          <span class="text-[#667066]">
            <template v-if="summary?.nextPersonalLevel">
              {{
                t('launchpad.points.summary.toNextLevel', {
                  level: summary.nextPersonalLevel,
                  points: formatPoints(summary?.pointsToNextPersonalLevel),
                })
              }}
            </template>
            <template v-else>{{ t('launchpad.points.summary.maxLevel') }}</template>
          </span>
          <span class="text-[#b8ff47]">{{ progress.toFixed(1) }}%</span>
        </div>
        <div class="h-2 w-full overflow-hidden rounded-full bg-white/5">
          <div
            class="h-full rounded-full bg-gradient-to-r from-[#b8ff47] to-[#74f3a0] transition-all duration-500"
            :style="{ width: `${progress}%` }"
          />
        </div>
      </div>

      <div
        class="grid grid-cols-1 gap-4"
        :class="componentCards.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'"
      >
        <div
          v-for="item in componentCards"
          :key="item.label"
          class="rounded-xl border p-4 transition-all duration-300"
          :class="
            theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'
          "
        >
          <div class="mb-2 flex items-center gap-2 font-mono text-[12px] text-slate-400 uppercase">
            <component :is="item.icon" class="h-3.5 w-3.5 shrink-0" />
            <span>{{ item.label }}</span>
          </div>
          <div
            class="font-mono text-lg font-bold"
            :class="theme.isLight ? 'text-slate-900' : 'text-white'"
            :title="item.title"
          >
            {{ item.value }}
          </div>
          <p class="mt-1 text-[12px] text-slate-500">{{ item.hint }}</p>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div v-for="item in miniStats" :key="item.label" class="min-w-0">
          <div class="font-mono text-[12px] text-[#667066] uppercase">{{ item.label }}</div>
          <div class="mt-1.5 truncate font-mono text-sm text-[#f5f7f2]" :title="item.title">
            {{ item.value }}
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import { Coins, Gift, Users } from 'lucide-vue-next';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import type { PointLevelRule, UserPointsSummary } from '@/types/api';
import { formatPoints, levelBadgeClass, levelName, levelProgressPercent, normalizePointString } from '@/utils/points';

const props = defineProps<{
  summary: UserPointsSummary | null;
  levels?: PointLevelRule[];
}>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();

const emptyValueLabel = '-';

const effectivePoints = computed(
  () => props.summary?.personalEffectivePoints ?? props.summary?.totalPoints ?? '0',
);

const progress = computed(() =>
  levelProgressPercent(effectivePoints.value, props.summary?.personalLevel, props.levels || []),
);

const isTeamLeader = computed(() => props.summary?.isTeamLeader === true);

const componentCards = computed(() => {
  const cards = [
    {
      label: t('launchpad.points.summary.basePoints'),
      hint: t('launchpad.points.summary.basePointsHint'),
      value: formatPoints(props.summary?.basePointsTotal),
      title: normalizePointString(props.summary?.basePointsTotal),
      icon: Coins,
    },
    {
      label: t('launchpad.points.summary.referralReward'),
      hint: t('launchpad.points.summary.referralRewardHint'),
      value: formatPoints(
        props.summary?.directReferralRewardTotal ?? props.summary?.referralRewardTotal,
      ),
      title: normalizePointString(
        props.summary?.directReferralRewardTotal ?? props.summary?.referralRewardTotal,
      ),
      icon: Gift,
    },
  ];
  if (isTeamLeader.value) {
    cards.push({
      label: t('launchpad.points.summary.teamReward'),
      hint: t('launchpad.points.summary.teamRewardHint'),
      value: formatPoints(props.summary?.teamOperationRewardTotal),
      title: normalizePointString(props.summary?.teamOperationRewardTotal),
      icon: Users,
    });
  }
  return cards;
});

const miniStats = computed(() => {
  const leader = props.summary?.teamLeaderAddress?.trim();
  return [
    {
      label: t('launchpad.points.summary.directCount'),
      value: String(props.summary?.directReferralCount ?? 0),
      title: '',
    },
    {
      label: t('launchpad.points.summary.downlinePoints'),
      value: formatPoints(props.summary?.downlinePoints),
      title: normalizePointString(props.summary?.downlinePoints),
    },
    {
      label: t('launchpad.points.summary.teamRole'),
      value: props.summary?.isTeamLeader
        ? t('launchpad.points.team.leaderBadge')
        : t('launchpad.points.team.memberBadge'),
      title: '',
    },
    {
      label: t('launchpad.points.summary.teamLeader'),
      value: leader ? formatAddress(leader) : emptyValueLabel,
      title: leader || '',
    },
  ];
});
</script>
