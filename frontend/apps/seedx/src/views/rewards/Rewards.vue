<template>
  <div class="rewards-page animate-fade-in space-y-8 py-2 text-left">
    <header>
      <div class="seedx-page-kicker">{{ t('launchpad.page.kicker.rewards') }}</div>
      <h1 class="seedx-page-title">{{ t('launchpad.points.title') }}</h1>
      <p class="seedx-page-description">{{ t('launchpad.points.desc') }}</p>
    </header>

    <PointsSummaryPanel v-if="walletConnected" :summary="summary" :levels="personalLevels" />

    <div
      v-else
      class="rounded-2xl border border-dashed py-16 text-center"
      :class="[theme.cardBg, theme.cardBorder]"
    >
      <p class="font-mono text-sm text-slate-400">{{ t('launchpad.points.connectHint') }}</p>
      <button
        type="button"
        class="mt-4 cursor-pointer rounded-xl px-5 py-2.5 font-mono text-xs transition-all disabled:cursor-not-allowed disabled:opacity-50"
        :class="[theme.activeBtnBg, theme.activeBtnText]"
        :disabled="walletConnecting"
        @click="handleConnect"
      >
        {{
          walletConnecting
            ? t('launchpad.portfolio.connecting')
            : t('launchpad.portfolio.connectWallet')
        }}
      </button>
    </div>

    <div
      class="flex flex-wrap gap-2 rounded-2xl border p-2"
      :class="[theme.cardBg, theme.cardBorder]"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        :aria-selected="activeTab === tab.id"
        class="cursor-pointer rounded-xl px-4 py-2 font-mono text-xs font-semibold tracking-wide uppercase transition-all"
        :class="
          activeTab === tab.id
            ? [theme.activeBtnBg, theme.activeBtnText]
            : theme.isLight
              ? 'text-[#667066] hover:bg-slate-100 hover:text-[#101510]'
              : 'text-[#92998f] hover:bg-white/5 hover:text-[#f5f7f2]'
        "
        @click="activeTab = tab.id"
      >
        {{ tab.label }}
      </button>
    </div>

    <PointsRulesPanel
      v-if="activeTab === 'rules'"
      :rules="rules"
      :current-level="summary?.personalLevel"
      :loading="rulesLoading"
    />

    <div
      v-else-if="!walletConnected"
      class="rounded-2xl border border-dashed py-16 text-center"
      :class="[theme.cardBg, theme.cardBorder]"
    >
      <p class="font-mono text-sm text-slate-400">{{ t('launchpad.points.connectHint') }}</p>
    </div>

    <div v-else class="space-y-6">
      <template v-if="activeTab === 'overview'">
        <!-- 暂时隐藏：推荐网络分布、近期积分活动
        <PointsNetworkPanel
          :network="summary?.networkSummary"
          :activity="summary?.recentActivity"
          :show-team-reward="isTeamLeader"
        />
        -->
        <MemberReferralPanel @bound="handleReferrerBound" />
      </template>

      <section
        v-else-if="activeTab === 'ledger'"
        class="space-y-4 rounded-2xl border p-6 transition-all duration-300"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <div>
          <h3
            class="font-mono text-sm font-semibold tracking-wider uppercase"
            :class="theme.isLight ? 'text-slate-800' : 'text-white'"
          >
            {{ t('launchpad.points.ledger.title') }}
          </h3>
          <!-- <p class="mt-1 text-[12px] text-slate-400">{{ t('launchpad.points.ledger.desc') }}</p> -->
        </div>

        <div
          class="grid grid-cols-1 gap-3 rounded-xl border p-4 sm:grid-cols-3"
          :class="
            theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'
          "
        >
          <label class="space-y-1.5">
            <span class="block font-mono text-[12px] text-slate-400 uppercase">
              {{ t('launchpad.points.ledger.source') }}
            </span>
            <select
              v-model="ledgerForm.sourceType"
              class="w-full cursor-pointer rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
              :class="inputClass"
            >
              <option value="">{{ t('launchpad.points.ledger.allTypes') }}</option>
              <option v-for="type in sourceTypes" :key="type" :value="type">
                {{ t(`launchpad.points.sourceType.${type}`) }}
              </option>
            </select>
          </label>

          <label class="space-y-1.5">
            <span class="block font-mono text-[12px] text-slate-400 uppercase">
              {{ t('launchpad.points.ledger.project') }}
            </span>
            <input
              v-model="ledgerForm.projectAddress"
              type="text"
              class="w-full rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
              :class="inputClass"
              placeholder="0x..."
              @keyup.enter="applyLedgerFilters"
            />
          </label>

          <label class="space-y-1.5">
            <span class="block font-mono text-[12px] text-slate-400 uppercase">
              {{ t('launchpad.points.ledger.txHash') }}
            </span>
            <input
              v-model="ledgerForm.txHash"
              type="text"
              class="w-full rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
              :class="inputClass"
              placeholder="0x..."
              @keyup.enter="applyLedgerFilters"
            />
          </label>

          <div class="flex items-end gap-2 sm:col-span-3">
            <button
              type="button"
              class="cursor-pointer rounded-lg px-4 py-2 font-mono text-xs transition-all disabled:cursor-not-allowed disabled:opacity-50"
              :class="[theme.activeBtnBg, theme.activeBtnText]"
              :disabled="ledger.loading"
              @click="applyLedgerFilters"
            >
              {{ t('launchpad.points.team.filters.search') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-lg border px-4 py-2 font-mono text-xs transition-all"
              :class="inputClass"
              :disabled="ledger.loading"
              @click="resetLedgerFilters"
            >
              {{ t('launchpad.points.team.filters.reset') }}
            </button>
          </div>
        </div>

        <PointsLedgerList
          :items="ledger.items"
          :total="ledger.total"
          :page="ledger.page"
          :page-size="ledger.pageSize"
          :total-pages="ledger.totalPages"
          :has-previous-page="ledger.hasPreviousPage"
          :has-next-page="ledger.hasNextPage"
          :loading="ledger.loading"
          :empty-text="t('launchpad.points.ledger.empty')"
          @page="(page) => pointsStore.fetchLedgerPage(page)"
        />
      </section>

      <section
        v-else-if="activeTab === 'referrals'"
        class="space-y-4 rounded-2xl border p-6 transition-all duration-300"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <div>
          <h3
            class="font-mono text-sm font-semibold tracking-wider uppercase"
            :class="theme.isLight ? 'text-slate-800' : 'text-white'"
          >
            {{ t('launchpad.points.referrals.title') }}
          </h3>
          <p class="mt-1 text-[12px] text-slate-400">{{ t('launchpad.points.referrals.desc') }}</p>
        </div>

        <DirectReferralList
          :items="referrals.items"
          :total="referrals.total"
          :page="referrals.page"
          :page-size="referrals.pageSize"
          :total-pages="referrals.totalPages"
          :has-previous-page="referrals.hasPreviousPage"
          :has-next-page="referrals.hasNextPage"
          :loading="referrals.loading"
          :empty-text="t('launchpad.points.referrals.empty')"
          @page="(page) => pointsStore.fetchReferralsPage(page)"
        />
      </section>

      <template v-else-if="activeTab === 'team'">
        <TeamRewardPanel
          :summary="teamSummary"
          :tiers="teamRewardTiers"
          :timing="rules?.teamRewardTiming"
          :loading="teamSummaryLoading"
        />

        <section
          class="space-y-4 rounded-2xl border p-6 transition-all duration-300"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <div>
            <h3
              class="font-mono text-sm font-semibold tracking-wider uppercase"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
            >
              {{ t('launchpad.points.team.membersTitle') }}
            </h3>
            <p class="mt-1 text-[12px] text-slate-400">
              {{ t('launchpad.points.team.membersDesc') }}
            </p>
          </div>

          <TeamMemberList
            :items="teamMembers.items"
            :total="teamMembers.total"
            :page="teamMembers.page"
            :page-size="teamMembers.pageSize"
            :total-pages="teamMembers.totalPages"
            :has-previous-page="teamMembers.hasPreviousPage"
            :has-next-page="teamMembers.hasNextPage"
            :loading="teamMembers.loading"
            :empty-text="t('launchpad.points.team.empty')"
            @page="(page) => pointsStore.fetchTeamMembersPage(page)"
            @search="(filters) => pointsStore.fetchTeamMembersPage(1, filters)"
          />
        </section>
      </template>

      <section
        v-else-if="activeTab === 'contributions'"
        class="space-y-4 rounded-2xl border p-6 transition-all duration-300"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <div>
          <h3
            class="font-mono text-sm font-semibold tracking-wider uppercase"
            :class="theme.isLight ? 'text-slate-800' : 'text-white'"
          >
            {{ t('launchpad.points.contributions.title') }}
          </h3>
          <!-- <p class="mt-1 text-[12px] text-slate-400">
            {{ t('launchpad.points.contributions.desc') }}
          </p> -->
        </div>

        <div
          class="grid grid-cols-1 gap-3 rounded-xl border p-4 sm:grid-cols-2"
          :class="
            theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'
          "
        >
          <label class="space-y-1.5">
            <span class="block font-mono text-[12px] text-slate-400 uppercase">
              {{ t('launchpad.points.contributions.sourceUser') }}
            </span>
            <input
              v-model="contributionForm.sourceUserAddress"
              type="text"
              class="w-full rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
              :class="inputClass"
              placeholder="0x..."
              @keyup.enter="applyContributionFilters"
            />
          </label>

          <label class="space-y-1.5">
            <span class="block font-mono text-[12px] text-slate-400 uppercase">
              {{ t('launchpad.points.ledger.project') }}
            </span>
            <input
              v-model="contributionForm.projectAddress"
              type="text"
              class="w-full rounded-lg border px-3 py-2 font-mono text-xs transition-all outline-none"
              :class="inputClass"
              placeholder="0x..."
              @keyup.enter="applyContributionFilters"
            />
          </label>

          <div class="flex items-end gap-2 sm:col-span-2">
            <button
              type="button"
              class="cursor-pointer rounded-lg px-4 py-2 font-mono text-xs transition-all disabled:cursor-not-allowed disabled:opacity-50"
              :class="[theme.activeBtnBg, theme.activeBtnText]"
              :disabled="contributions.loading"
              @click="applyContributionFilters"
            >
              {{ t('launchpad.points.team.filters.search') }}
            </button>
            <button
              type="button"
              class="cursor-pointer rounded-lg border px-4 py-2 font-mono text-xs transition-all"
              :class="inputClass"
              :disabled="contributions.loading"
              @click="resetContributionFilters"
            >
              {{ t('launchpad.points.team.filters.reset') }}
            </button>
          </div>
        </div>

        <PointsLedgerList
          :items="contributions.items"
          :total="contributions.total"
          :page="contributions.page"
          :page-size="contributions.pageSize"
          :total-pages="contributions.totalPages"
          :has-previous-page="contributions.hasPreviousPage"
          :has-next-page="contributions.hasNextPage"
          :loading="contributions.loading"
          :empty-text="t('launchpad.points.contributions.empty')"
          show-source-user
          @page="(page) => pointsStore.fetchContributionsPage(page)"
        />
      </section>

      <section
        v-else-if="activeTab === 'levels'"
        class="space-y-4 rounded-2xl border p-6 transition-all duration-300"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <div>
          <h3
            class="font-mono text-sm font-semibold tracking-wider uppercase"
            :class="theme.isLight ? 'text-slate-800' : 'text-white'"
          >
            {{ t('launchpad.points.levelHistory.title') }}
          </h3>
          <p class="mt-1 text-[12px] text-slate-400">
            {{ t('launchpad.points.levelHistory.desc') }}
          </p>
        </div>

        <PointsLevelHistoryList
          :items="levelHistory.items"
          :total="levelHistory.total"
          :page="levelHistory.page"
          :page-size="levelHistory.pageSize"
          :total-pages="levelHistory.totalPages"
          :has-previous-page="levelHistory.hasPreviousPage"
          :has-next-page="levelHistory.hasNextPage"
          :loading="levelHistory.loading"
          :empty-text="t('launchpad.points.levelHistory.empty')"
          @page="(page) => pointsStore.fetchLevelHistoryPage(page)"
        />
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { storeToRefs } from 'pinia';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import MemberReferralPanel from '@/components/launchpad/MemberReferralPanel.vue';
import DirectReferralList from '@/components/launchpad/points/DirectReferralList.vue';
import PointsLedgerList from '@/components/launchpad/points/PointsLedgerList.vue';
import PointsLevelHistoryList from '@/components/launchpad/points/PointsLevelHistoryList.vue';
// import PointsNetworkPanel from '@/components/launchpad/points/PointsNetworkPanel.vue';
import PointsRulesPanel from '@/components/launchpad/points/PointsRulesPanel.vue';
import PointsSummaryPanel from '@/components/launchpad/points/PointsSummaryPanel.vue';
import TeamMemberList from '@/components/launchpad/points/TeamMemberList.vue';
import TeamRewardPanel from '@/components/launchpad/points/TeamRewardPanel.vue';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';
import { usePointsStore } from '@/stores/points';
import { captureReferralFromLocation } from '@/utils/referral';

type RewardsTab =
  | 'overview'
  | 'ledger'
  | 'referrals'
  | 'team'
  | 'contributions'
  | 'levels'
  | 'rules';

const SOURCE_TYPES = [
  'base_buy',
  'base_pledge',
  'direct_referral_reward',
  'team_operation_reward',
] as const;

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const store = useLaunchpadStore();
const pointsStore = usePointsStore();

const { walletConnected, walletConnecting } = storeToRefs(store);
const {
  rules,
  rulesLoading,
  summary,
  teamSummary,
  teamSummaryLoading,
  ledger,
  levelHistory,
  referrals,
  teamMembers,
  contributions,
} = storeToRefs(pointsStore);

const personalLevels = computed(() => pointsStore.personalLevels);
const teamRewardTiers = computed(() => pointsStore.teamRewardTiers);
const isTeamLeader = computed(() => pointsStore.isTeamLeader);

const activeTab = ref<RewardsTab>('overview');
const loadedTabs = new Set<RewardsTab>();

const ledgerForm = reactive({ sourceType: '', projectAddress: '', txHash: '' });
const contributionForm = reactive({ sourceUserAddress: '', projectAddress: '' });

const inputClass = computed(() =>
  theme.value.isLight
    ? 'border-slate-200 bg-white text-slate-800 placeholder:text-slate-400 focus:border-sky-400'
    : 'border-white/10 bg-[#070A08] text-white placeholder:text-slate-500 focus:border-[#b8ff47]/40',
);

const tabs = computed(() => {
  const allTabs: { id: RewardsTab; label: string }[] = [
    { id: 'overview', label: t('launchpad.points.tabs.overview') },
    { id: 'ledger', label: t('launchpad.points.tabs.ledger') },
    { id: 'referrals', label: t('launchpad.points.tabs.referrals') },
    { id: 'team', label: t('launchpad.points.tabs.team') },
    { id: 'contributions', label: t('launchpad.points.tabs.contributions') },
    // { id: 'levels', label: t('launchpad.points.tabs.levels') },
    { id: 'rules', label: t('launchpad.points.tabs.rules') },
  ];
  if (isTeamLeader.value) return allTabs;
  return allTabs.filter((tab) => tab.id !== 'team' && tab.id !== 'contributions');
});

const sourceTypes = computed(() =>
  isTeamLeader.value
    ? SOURCE_TYPES
    : SOURCE_TYPES.filter((type) => type !== 'team_operation_reward'),
);

onMounted(async () => {
  await loadAll();
});

watch(walletConnected, async (connected) => {
  if (connected) {
    loadedTabs.clear();
    await loadAll();
    return;
  }
  pointsStore.resetUserData();
  loadedTabs.clear();
});

watch(activeTab, async (tab) => {
  await loadTab(tab);
});

watch(isTeamLeader, (leader) => {
  if (!leader && (activeTab.value === 'team' || activeTab.value === 'contributions')) {
    activeTab.value = 'overview';
  }
});

async function loadAll() {
  try {
    await pointsStore.fetchRules();
    if (walletConnected.value) {
      await Promise.all([pointsStore.fetchSummary(), pointsStore.fetchTeam()]);
      if (
        !pointsStore.isTeamLeader &&
        (activeTab.value === 'team' || activeTab.value === 'contributions')
      ) {
        activeTab.value = 'overview';
      }
      await loadTab(activeTab.value);
    }
  } catch {
    // 请求拦截器已提示错误
  }
}

async function loadTab(tab: RewardsTab) {
  if (!walletConnected.value || loadedTabs.has(tab)) return;
  if (
    !pointsStore.isTeamLeader &&
    (tab === 'team' || tab === 'contributions')
  ) {
    return;
  }

  try {
    if (tab === 'ledger') await pointsStore.fetchLedgerPage(1);
    else if (tab === 'referrals') await pointsStore.fetchReferralsPage(1);
    else if (tab === 'team') await pointsStore.fetchTeamMembersPage(1);
    else if (tab === 'contributions') await pointsStore.fetchContributionsPage(1);
    else if (tab === 'levels') await pointsStore.fetchLevelHistoryPage(1);
    loadedTabs.add(tab);
  } catch {
    // 请求拦截器已提示错误
  }
}

async function applyLedgerFilters() {
  await pointsStore.fetchLedgerPage(1, {
    sourceType: ledgerForm.sourceType || undefined,
    projectAddress: ledgerForm.projectAddress.trim() || undefined,
    txHash: ledgerForm.txHash.trim() || undefined,
  });
  loadedTabs.add('ledger');
}

async function resetLedgerFilters() {
  ledgerForm.sourceType = '';
  ledgerForm.projectAddress = '';
  ledgerForm.txHash = '';
  await pointsStore.fetchLedgerPage(1, {});
}

async function applyContributionFilters() {
  await pointsStore.fetchContributionsPage(1, {
    sourceUserAddress: contributionForm.sourceUserAddress.trim() || undefined,
    projectAddress: contributionForm.projectAddress.trim() || undefined,
  });
  loadedTabs.add('contributions');
}

async function resetContributionFilters() {
  contributionForm.sourceUserAddress = '';
  contributionForm.projectAddress = '';
  await pointsStore.fetchContributionsPage(1, {});
}

async function handleReferrerBound() {
  loadedTabs.clear();
  await Promise.all([pointsStore.fetchSummary(), pointsStore.fetchTeam()]);
  await loadTab(activeTab.value);
}

async function handleConnect() {
  try {
    captureReferralFromLocation();
    await store.connectWallet();
  } catch (error: any) {
    message.error(error?.message || t('launchpad.portfolio.connectFailed'));
  }
}
</script>
