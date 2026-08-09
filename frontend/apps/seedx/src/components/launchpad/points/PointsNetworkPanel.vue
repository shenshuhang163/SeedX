<template>
  <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
    <div
      class="space-y-4 rounded-2xl border p-6 text-left transition-all duration-300"
      :class="[theme.cardBg, theme.cardBorder]"
    >
      <h3
        class="flex items-center gap-2 font-mono text-sm font-semibold tracking-wider uppercase"
        :class="theme.isLight ? 'text-slate-800' : 'text-white'"
      >
        <Network class="h-4 w-4 text-sky-400" />
        <span>{{ t('launchpad.points.network.title') }}</span>
      </h3>

      <div class="space-y-2">
        <div
          v-for="row in networkRows"
          :key="row.label"
          class="flex items-center justify-between rounded-xl border px-4 py-3 font-mono text-xs transition-all duration-300"
          :class="
            theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'
          "
        >
          <span class="text-slate-400">{{ row.label }}</span>
          <span class="flex items-center gap-4">
            <span class="text-slate-500">
              {{ t('launchpad.points.network.members', { count: row.count }) }}
            </span>
            <span class="font-bold" :class="theme.isLight ? 'text-slate-800' : 'text-white'">
              {{ row.points }}
            </span>
          </span>
        </div>
      </div>
    </div>

    <div
      class="space-y-4 rounded-2xl border p-6 text-left transition-all duration-300"
      :class="[theme.cardBg, theme.cardBorder]"
    >
      <div>
        <h3
          class="flex items-center gap-2 font-mono text-sm font-semibold tracking-wider uppercase"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          <Activity class="h-4 w-4 text-[#b8ff47]" />
          <span>{{ t('launchpad.points.activity.title') }}</span>
        </h3>
        <p v-if="activityWindow" class="mt-1 font-mono text-[12px] text-slate-500">
          {{ activityWindow }}
        </p>
      </div>

      <div
        class="grid grid-cols-1 gap-2"
        :class="activityCards.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'"
      >
        <div
          v-for="item in activityCards"
          :key="item.label"
          class="rounded-xl border p-4 font-mono transition-all duration-300"
          :class="
            theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'
          "
        >
          <div class="text-[12px] text-slate-400 uppercase">{{ item.label }}</div>
          <div
            class="mt-1.5 text-base font-bold"
            :class="theme.isLight ? 'text-slate-900' : 'text-white'"
          >
            {{ item.value }}
          </div>
          <div class="mt-0.5 text-[12px] text-slate-500">
            {{ t('launchpad.points.activity.events', { count: item.events }) }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Activity, Network } from 'lucide-vue-next';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import type { PointActivitySummary, PointNetworkSummary } from '@/types/api';
import { formatPoints, formatPointTime } from '@/utils/points';

const props = defineProps<{
  network?: PointNetworkSummary | null;
  activity?: PointActivitySummary | null;
  showTeamReward?: boolean;
}>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();

const networkRows = computed(() => [
  {
    label: t('launchpad.points.network.depth1'),
    count: props.network?.depth1Count ?? 0,
    points: formatPoints(props.network?.depth1Points),
  },
  {
    label: t('launchpad.points.network.depth2'),
    count: props.network?.depth2Count ?? 0,
    points: formatPoints(props.network?.depth2Points),
  },
  {
    label: t('launchpad.points.network.depth3'),
    count: props.network?.depth3Count ?? 0,
    points: formatPoints(props.network?.depth3Points),
  },
  {
    label: t('launchpad.points.network.total'),
    count: props.network?.totalCount ?? 0,
    points: formatPoints(props.network?.totalPoints),
  },
]);

const activityWindow = computed(() => {
  const start = props.activity?.windowStart;
  const end = props.activity?.windowEnd;
  if (!start && !end) return '';
  return `${formatPointTime(start)} ~ ${formatPointTime(end)}`;
});

const activityCards = computed(() => {
  const cards = [
    {
      label: t('launchpad.points.activity.tradePoints'),
      value: formatPoints(props.activity?.tradePoints),
      events: props.activity?.tradeEvents ?? 0,
    },
    {
      label: t('launchpad.points.activity.referralPoints'),
      value: formatPoints(props.activity?.referralPoints ?? props.activity?.referralRewardPoints),
      events: props.activity?.referralEvents ?? 0,
    },
  ];
  if (props.showTeamReward !== false) {
    cards.push({
      label: t('launchpad.points.activity.teamRewardPoints'),
      value: formatPoints(props.activity?.teamRewardPoints),
      events: props.activity?.teamRewardEvents ?? 0,
    });
  }
  return cards;
});
</script>
