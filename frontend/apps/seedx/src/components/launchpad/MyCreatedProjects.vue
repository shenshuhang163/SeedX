<template>
  <div class="space-y-3">
    <div v-if="loading" class="py-10 text-center font-mono text-xs text-slate-400">
      {{ t('common.loading') }}
    </div>

    <div
      v-else-if="!projects.length"
      class="rounded-xl border border-dashed py-12 text-center"
      :class="theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.02]'"
    >
      <p class="font-mono text-xs text-slate-400">{{ emptyText }}</p>
      <button
        type="button"
        class="mt-4 cursor-pointer rounded-lg px-4 py-2 font-mono text-xs transition-all"
        :class="[theme.activeBtnBg, theme.activeBtnText]"
        @click="router.push('/create')"
      >
        {{ t('launchpad.portfolio.createToken') }}
      </button>
    </div>

    <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <button
        v-for="project in projects"
        :key="project.id"
        type="button"
        class="flex cursor-pointer items-center gap-4 rounded-xl border p-4 text-left transition-all duration-300 hover:opacity-90"
        :class="
          theme.isLight ? 'border-slate-200 bg-slate-100/60' : 'border-white/5 bg-[#070A08]'
        "
        @click="router.push(`/project/${project.id}`)"
      >
        <div
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-mono text-sm font-bold"
          :style="{ background: project.radialBg, color: project.accentColor }"
        >
          {{ project.symbol.slice(0, 2) }}
        </div>
        <div class="min-w-0 flex-1">
          <div
            class="truncate font-mono text-sm font-bold uppercase"
            :class="theme.isLight ? 'text-slate-900' : 'text-white'"
          >
            {{ project.symbol }}
          </div>
          <div class="truncate text-xs text-slate-400">{{ project.name }}</div>
          <div class="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500">
            <span>{{ statusLabel(project.status) }}</span>
            <span>${{ project.currentPrice.toFixed(4) }}</span>
            <!-- <span v-if="project.updatedAt">{{ project.ageString }}</span> -->
          </div>
        </div>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import type { Project, ProjectStatus } from '@/types/launchpad';

defineProps<{
  projects: Project[];
  loading?: boolean;
  emptyText: string;
}>();

const router = useRouter();
const { t } = useI18n();
const { theme } = useLaunchpadTheme();

function statusLabel(status: ProjectStatus) {
  const map: Record<ProjectStatus, string> = {
    node_sale: t('launchpad.list.status.nodeSale'),
    curve_trading: t('launchpad.list.status.curve'),
    graduated: t('launchpad.list.status.graduated'),
    upcoming: t('launchpad.list.status.upcoming'),
  };
  return map[status] || status;
}
</script>
