<template>
  <div
    class="space-y-6 rounded-2xl border p-6 text-left transition-all duration-300"
    :class="[theme.cardBg, theme.cardBorder]"
  >
    <div class="flex items-start justify-between gap-4">
      <div>
        <h3
          class="flex items-center gap-2 font-mono text-sm font-semibold tracking-wider uppercase transition-colors"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          <BookOpen class="h-4 w-4 text-sky-400" />
          <span>{{ t('launchpad.points.rules.title') }}</span>
        </h3>
        <!-- <p class="mt-1 text-[12px] text-slate-400">{{ t('launchpad.points.rules.desc') }}</p> -->
      </div>
      <Loader2 v-if="loading" class="h-4 w-4 shrink-0 animate-spin text-slate-400" />
    </div>

    <!-- <div v-if="rules" class="grid grid-cols-2 gap-4 sm:grid-cols-4">
      <div v-for="item in metaItems" :key="item.label" class="min-w-0">
        <div class="font-mono text-[12px] text-slate-400 uppercase">{{ item.label }}</div>
        <div
          class="mt-1.5 truncate font-mono text-sm"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
          :title="item.value"
        >
          {{ item.value }}
        </div>
      </div>
    </div> -->

    <div class="space-y-2">
      <div class="font-mono text-[12px] tracking-wide text-slate-400 uppercase">
        {{ t('launchpad.points.rules.levelTable') }}
      </div>
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <div
          v-for="level in levels"
          :key="level.level"
          class="rounded-xl border p-3 font-mono transition-all duration-300"
          :class="
            level.level === currentLevel
              ? 'border-[#b8ff47]/40 bg-[#b8ff47]/10'
              : theme.isLight
                ? 'border-slate-200 bg-slate-100/50'
                : 'border-white/5 bg-[#070A08]'
          "
        >
          <div class="flex items-center gap-1.5">
            <span
              class="text-sm font-bold"
              :class="
                level.level === currentLevel
                  ? 'text-[#b8ff47]'
                  : theme.isLight
                    ? 'text-slate-900'
                    : 'text-white'
              "
            >
              {{ level.level }}
            </span>
            <span class="truncate text-[12px] text-slate-500">
              {{ levelName(level.level, level.nameZh, isZh) }}
            </span>
          </div>
          <div class="mt-1 text-[12px] text-slate-500">≥ {{ formatPoints(level.minPoints) }}</div>
        </div>
      </div>
    </div>

    <div class="space-y-2">
      <div class="font-mono text-[12px] tracking-wide text-slate-400 uppercase">
        {{ t('launchpad.points.rules.tierTable') }}
      </div>
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <div
          v-for="tier in tiers"
          :key="tier.rewardRateBps"
          class="rounded-xl border p-3 font-mono transition-all duration-300"
          :class="
            theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'
          "
        >
          <div class="text-sm font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
            {{ formatBpsPercent(tier.rewardRateBps) }}
          </div>
          <div class="mt-1 text-[12px] text-slate-500">
            ≥ {{ formatPoints(tier.minDownlineBasePoints) }}
          </div>
        </div>
      </div>
    </div>

    <ul class="space-y-1.5 text-[12px] leading-relaxed text-slate-400">
      <li>· {{ t('launchpad.points.rules.noteBase') }}</li>
      <li>
        ·
        {{
          t('launchpad.points.rules.noteReferral', {
            rate: formatBpsPercent(rules?.directReferralRateBps),
          })
        }}
      </li>
      <li>· {{ t('launchpad.points.rules.noteTeam') }}</li>
      <li>· {{ t('launchpad.points.rules.noteLevel') }}</li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { BookOpen, Loader2 } from 'lucide-vue-next';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import type { PointRules } from '@/types/api';
import { formatBpsPercent, formatPoints, levelName } from '@/utils/points';

const props = defineProps<{
  rules: PointRules | null;
  currentLevel?: string;
  loading?: boolean;
}>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();

const levels = computed(() => props.rules?.personalLevels || []);
const tiers = computed(() => props.rules?.teamRewardTiers || []);

const metaItems = computed(() => [
  {
    label: t('launchpad.points.rules.version'),
    value: props.rules?.version || '-',
  },
  {
    label: t('launchpad.points.rules.directRate'),
    value: formatBpsPercent(props.rules?.directReferralRateBps),
  },
  {
    label: t('launchpad.points.rules.precision'),
    value: String(props.rules?.precision ?? '-'),
  },
  {
    label: t('launchpad.points.rules.rounding'),
    value: props.rules?.rounding || '-',
  },
]);
</script>
