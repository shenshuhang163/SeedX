<template>
  <div class="space-y-8 py-2 text-left">
    <div
      class="flex flex-col items-center justify-between gap-4 space-y-2 border-b pb-4 text-left md:flex-row md:items-center"
      :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
    >
      <div>
        <h2
          class="flex items-center gap-2 text-3xl font-semibold tracking-tight transition-colors"
          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
        >
          <Users
            class="h-8 w-8 shrink-0"
            :class="theme.isLight ? 'text-indigo-600' : 'text-sky-400'"
          />
          <span>{{ isZh ? '去中心化链上治理议事厅' : t('launchpad.governance.title') }}</span>
        </h2>
        <p class="text-slate-450 max-w-2xl text-sm">
          {{
            isZh
              ? '完整节点持有人可对买入/卖出费率、利润税及手续费分配等协议参数发起链上投票。'
              : t('launchpad.governance.desc')
          }}
        </p>
      </div>
      <button
        v-if="store.walletConnected"
        type="button"
        class="cursor-pointer rounded-xl border px-5 py-2.5 text-xs font-bold transition-all active:scale-98"
        :class="
          theme.isLight
            ? 'border-slate-250 bg-slate-100 text-slate-800 hover:bg-slate-200/80'
            : 'border-white bg-white !text-slate-900 hover:bg-slate-200'
        "
        @click="toggleCreateForm"
      >
        {{
          showCreateForm
            ? isZh
              ? '查看活跃表决提案'
              : 'View Active Proposals'
            : isZh
              ? '提交治理升级提案'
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
import { Users } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import GovernancePanel from '@/components/launchpad/GovernancePanel.vue';
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();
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
