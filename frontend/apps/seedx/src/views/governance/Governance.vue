<template>
  <div class="space-y-9 py-2 text-left">
    <header>
      <div class="seedx-page-kicker">{{ t('launchpad.page.kicker.governance') }}</div>
      <h1 class="seedx-page-title">{{ t('launchpad.governance.title') }}</h1>
      <!-- <p class="seedx-page-description">
        {{ t('launchpad.governance.desc') }}
      </p> -->
      <div class="seedx-page-rule" />
    </header>

    <section class="grid gap-4 md:grid-cols-3">
      <div class="seedx-panel p-7">
        <div class="font-mono text-[12px] text-[#667066]">{{ t('launchpad.governance.statsVotingPower') }}</div>
        <div class="mt-5 flex items-end justify-between">
          <span class="font-mono text-2xl">
            {{ store.governanceStats.totalVotingPower.toLocaleString() }}
          </span>
          <span class="font-mono text-[12px] text-[#74f3a0]">
            {{ store.governanceStats.quorumLabel }}
          </span>
        </div>
      </div>
      <div class="seedx-panel p-7">
        <div class="font-mono text-[12px] text-[#667066]">{{ t('launchpad.governance.statsActiveProposals') }}</div>
        <div class="mt-5 flex items-end justify-between">
          <span class="font-mono text-2xl">
            {{ String(store.governanceStats.activeCount).padStart(2, '0') }}
          </span>
          <span class="font-mono text-[12px] text-[#74f3a0]">
            {{ t('launchpad.governance.statsTotal', { count: store.governanceStats.proposalCount }) }}
          </span>
        </div>
      </div>
      <div class="seedx-panel p-7">
        <div class="font-mono text-[12px] text-[#667066]">{{ t('launchpad.governance.statsExecutedProposals') }}</div>
        <div class="mt-5 flex items-end justify-between">
          <span class="font-mono text-2xl">
            {{ String(store.governanceStats.executedCount).padStart(2, '0') }}
          </span>
          <span class="font-mono text-[12px] text-[#74f3a0]">{{ t('launchpad.governance.statsOnChain') }}</span>
        </div>
      </div>
    </section>

    <div class="flex flex-col items-start justify-between gap-5 md:flex-row md:items-end">
      <div>
        <h2 class="text-3xl text-[#f5f7f2]">{{ t('launchpad.governance.proposalsTitle') }}</h2>
        <p class="mt-2 max-w-2xl text-sm text-[#667066]">
          {{ t('launchpad.governance.proposalsSubtitle') }}
        </p>
      </div>
      <button
        v-if="store.walletConnected"
        type="button"
        class="seedx-primary-action cursor-pointer px-5 py-2.5 text-xs font-bold transition-all active:scale-98"
        :class="
          theme.isLight
            ? 'border-slate-250 bg-slate-100 text-slate-800 hover:bg-slate-200/80'
            : 'border-white bg-white !text-slate-900 hover:bg-slate-200'
        "
        @click="toggleCreateForm"
      >
        {{
          showCreateForm
            ? t('launchpad.governance.viewProposals')
            : t('launchpad.governance.btn.open')
        }}
      </button>
    </div>

    <GovernancePanel
      :show-create-form="showCreateForm"
      switchable-views
      :loading="governanceLoading"
    />
  </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import GovernancePanel from '@/components/launchpad/GovernancePanel.vue';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const store = useLaunchpadStore();
const { governanceLoading } = storeToRefs(store);

const showCreateForm = ref(false);

function toggleCreateForm() {
  showCreateForm.value = !showCreateForm.value;
}

onMounted(async () => {
  if (!store.initialized) {
    await store.init();
  }
  await store.loadAllGovernance();
});

watch(
  () => store.walletAddress,
  () => {
    void store.loadAllGovernance();
  },
);
</script>
