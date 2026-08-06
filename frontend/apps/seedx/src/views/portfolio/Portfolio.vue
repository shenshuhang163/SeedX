<template>
  <div class="portfolio-page animate-fade-in space-y-8 py-2 text-left">
    <header>
      <div class="seedx-page-kicker">{{ t('launchpad.page.kicker.portfolio') }}</div>
      <h1 class="seedx-page-title">{{ t('launchpad.portfolio.title') }}</h1>
      <p class="seedx-page-description">
        {{ t('launchpad.portfolio.desc') }}
      </p>
    </header>

    <section
      v-if="walletConnected"
      class="seedx-panel relative overflow-hidden border-[#2a421d] p-7 lg:p-9"
    >
      <div
        class="absolute inset-0 bg-[radial-gradient(circle_at_85%_50%,rgba(184,255,71,0.12),transparent_40%)]"
      />
      <div class="relative grid items-start gap-8 md:grid-cols-[1fr_1.2fr_auto]">
        <div>
          <div class="font-mono text-[12px] text-[#667066]">{{ t('launchpad.portfolio.connectedWallet') }}</div>
          <div class="mt-3 font-mono text-sm text-[#f5f7f2]">{{ store.formattedWallet }}</div>
          <!-- <div class="mt-2 font-mono text-[12px] text-[#667066]">{{ t('launchpad.portfolio.mainnetVerified') }}</div> -->
        </div>
        <div>
          <div class="font-mono text-[12px] text-[#667066]">{{ store.stableTokenSymbol }}</div>
          <div class="mt-3 font-mono text-3xl text-[#f5f7f2]">
            ${{
              Number(store.walletBalance.usdt || 0).toLocaleString(undefined, {
                maximumFractionDigits: 2,
              })
            }}
          </div>
          <div class="mt-2 font-mono text-[12px] text-[#74f3a0] !hidden">
            {{ t('launchpad.portfolio.claimable', { amount: `$${calcClaimable.toFixed(2)}` }) }}
          </div>
        </div>
        <div class="font-mono text-[12px] text-[#b8ff47]">{{ t('launchpad.portfolio.liveOnChain') }}</div>
      </div>
    </section>

    <div class="flex justify-end gap-2">
      <button
        type="button"
        class="flex cursor-pointer items-center gap-1 rounded-[1px] px-5 py-3 font-mono text-xs transition-all duration-300"
        :class="[theme.activeBtnBg, theme.activeBtnText]"
        :disabled="refilling || !walletConnected"
        @click="handleRefill"
      >
        <Sparkles class="animate-spin-slow h-3.5 w-3.5" />
        <span>{{ t('launchpad.portfolio.refill') }}</span>
      </button>
      <button
        type="button"
        class="flex cursor-pointer items-center gap-1 rounded-[1px] px-5 py-3 font-mono text-xs transition-all duration-300"
        :class="[theme.activeBtnBg, theme.activeBtnText]"
        :disabled="!walletConnected"
        @click="handleClaimGas"
      >
        <Fuel class="h-3.5 w-3.5" />
        <span>{{ t('launchpad.portfolio.claimGas') }}</span>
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
              ? 'text-slate-500 hover:bg-slate-100'
              : 'text-slate-400 hover:bg-white/5'
        "
        @click="activeTab = tab.id"
      >
        {{ tab.label }}
      </button>
    </div>

    <div
      v-if="!walletConnected && activeTab !== 'overview'"
      class="rounded-2xl border border-dashed py-16 text-center"
      :class="[theme.cardBg, theme.cardBorder]"
    >
      <p class="font-mono text-sm text-slate-400">
        {{ t('launchpad.portfolio.connectWalletHint') }}
      </p>
      <button
        type="button"
        class="mt-4 cursor-pointer rounded-xl px-5 py-2.5 font-mono text-xs transition-all"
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

    <div v-else class="space-y-6">
      <template v-if="activeTab === 'overview'">
        <!-- <div
            class="space-y-4 rounded-2xl border p-6 transition-all duration-300"
            :class="[theme.cardBg, theme.cardBorder]"
          > -->
        <!-- <h3
              class="font-mono text-lg text-xs font-medium tracking-wider uppercase transition-colors"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
            >
              {{ t('launchpad.portfolio.balances') }}
            </h3> -->
        <!-- <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div
                v-for="balance in balanceCards"
                :key="balance.label"
                class="flex items-center justify-between rounded-xl border p-4 font-mono transition-all duration-300"
                :class="
                  theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'
                "
              >
                <div>
                  <div class="text-[12px] text-slate-500 uppercase">{{ balance.label }}</div>
                  <div
                    class="text-lg font-bold transition-colors sm:text-xl"
                    :class="balance.valueClass"
                  >
                    {{ balance.value }}
                  </div>
                  <p v-if="balance.sub" class="text-[12px] text-slate-500">{{ balance.sub }}</p>
                </div>
                <Coins class="h-8 w-8 opacity-60" :class="balance.iconClass" />
              </div>
            </div> -->
        <!-- </div> -->

        <MemberReferralPanel v-if="walletConnected" />

        <div
          v-if="nodeCards.length"
          class="space-y-4 rounded-2xl border p-6 text-left transition-all duration-300"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <h3
            class="font-mono text-sm font-semibold tracking-wider uppercase transition-colors"
            :class="theme.isLight ? 'text-slate-800' : 'text-white'"
          >
            {{ t('launchpad.portfolio.nodesTitle') }}
          </h3>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div
              v-for="node in nodeCards"
              :key="node.title"
              class="flex items-center gap-4 rounded-xl border p-4 transition-all duration-300"
              :class="
                theme.isLight ? 'border-slate-200 bg-slate-100/60' : 'border-white/5 bg-[#070A08]'
              "
            >
              <div
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
                :class="node.iconBg"
              >
                <Key class="h-5 w-5" :class="node.iconColor" />
              </div>
              <div>
                <div
                  class="font-mono text-xs font-bold uppercase transition-colors"
                  :class="theme.isLight ? 'text-slate-900' : 'text-white'"
                >
                  {{ node.title }}
                </div>
                <div class="text-[12px] text-slate-400">{{ node.slots }}</div>
                <div class="font-mono text-[12px] font-semibold text-emerald-500">
                  {{ node.status }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div
          class="hidden space-y-4 rounded-2xl border p-6 text-left transition-all duration-300"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <div
            class="flex items-center justify-between rounded-xl border p-4 font-mono text-xs transition-all duration-300"
            :class="
              theme.isLight
                ? 'border-amber-500/25 bg-amber-500/[0.04]'
                : 'border-amber-400/10 bg-amber-500/5'
            "
          >
            <div>
              <div class="text-[12px] text-slate-400 uppercase">
                {{ t('launchpad.portfolio.unclaimedFees') }}
              </div>
              <div class="text-lg font-bold text-amber-600">
                {{ calcClaimable.toFixed(2) }} {{ store.stableTokenSymbol }}
              </div>
            </div>
            <button
              type="button"
              :disabled="!hasAnyClaimable || claiming || !walletConnected"
              class="from-amber-550 to-yellow-550 flex cursor-pointer items-center gap-1 rounded-lg border-0 bg-gradient-to-r px-4 py-2 font-mono text-xs leading-tight font-bold text-white shadow-sm transition-all hover:opacity-90 active:scale-95 disabled:scale-100 disabled:cursor-not-allowed disabled:opacity-40"
              @click="handleClaim"
            >
              <span v-if="claiming" class="flex items-center gap-1">
                <RefreshCw class="h-3 w-3 animate-spin" />
                {{ t('launchpad.portfolio.claiming') }}
              </span>
              <span v-else>{{ t('launchpad.portfolio.claimBtn') }}</span>
            </button>
          </div>
        </div>
      </template>

      <div
        v-else-if="activeTab === 'created'"
        class="rounded-2xl border p-6 transition-all duration-300"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <h3
          class="mb-4 font-mono text-sm font-semibold tracking-wider uppercase"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          {{ t('launchpad.portfolio.tabs.created') }}
        </h3>
        <MyCreatedProjects
          :projects="myCreatedProjects"
          :loading="loadingProjects"
          :empty-text="t('launchpad.portfolio.empty.created')"
        />
      </div>

      <div
        v-else-if="activeTab === 'trades'"
        class="rounded-2xl border p-6 transition-all duration-300"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <h3
          class="mb-4 font-mono text-sm font-semibold tracking-wider uppercase"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          {{ t('launchpad.portfolio.tabs.trades') }}
        </h3>
        <TxHistoryList
          :items="tradeTxs"
          :loading="userTransactionsLoading"
          :empty-text="t('launchpad.portfolio.empty.trades')"
        />
      </div>

      <div
        v-else-if="activeTab === 'pledge'"
        class="rounded-2xl border p-6 transition-all duration-300"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <h3
          class="mb-4 font-mono text-sm font-semibold tracking-wider uppercase"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          {{ t('launchpad.portfolio.tabs.pledge') }}
        </h3>
        <PledgeList
          :positions="pledgePositions"
          :history="pledgeTxs"
          :loading="pledgeHistoryLoading || userTransactionsLoading"
          @unpledged="handleUnpledged"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { Fuel, Key, RefreshCw, Sparkles } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import MemberReferralPanel from '@/components/launchpad/MemberReferralPanel.vue';
import MyCreatedProjects from '@/components/launchpad/MyCreatedProjects.vue';
import PledgeList from '@/components/launchpad/PledgeList.vue';
import TxHistoryList from '@/components/launchpad/TxHistoryList.vue';
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { TxHistory } from '@/types/launchpad';
import { captureReferralFromLocation } from '@/utils/referral';
import {
  isPledgeTxType,
  isTradeTxType,
  mapPledgeHistoryItem,
  mapUserTransactionItem,
} from '@/utils/txMapper';

type PortfolioTab = 'overview' | 'created' | 'trades' | 'pledge';

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();
const store = useLaunchpadStore();
const {
  portfolio,
  walletConnected,
  walletConnecting,
  loadingProjects,
  myCreatedProjects,
  userTransactions,
  userTransactionsLoading,
} = storeToRefs(store);

const activeTab = ref<PortfolioTab>('overview');
const claiming = ref(false);
const refilling = ref(false);
const pledgeHistoryLoading = ref(false);
const pledgeHistoryItems = ref<TxHistory[]>([]);

const tabs = computed(() => [
  { id: 'overview' as const, label: t('launchpad.portfolio.tabs.overview') },
  { id: 'created' as const, label: t('launchpad.portfolio.tabs.created') },
  { id: 'trades' as const, label: t('launchpad.portfolio.tabs.trades') },
  { id: 'pledge' as const, label: t('launchpad.portfolio.tabs.pledge') },
]);

onMounted(async () => {
  await loadPortfolioData();
});

watch(walletConnected, async (connected) => {
  if (connected) {
    await loadPortfolioData();
  }
});

watch(activeTab, async (tab) => {
  if (!walletConnected.value || tab === 'overview') return;
  if (tab === 'pledge' && !pledgeHistoryItems.value.length) {
    await loadPledgeHistory();
  }
});

async function loadPortfolioData() {
  if (!store.walletConnected) return;

  await Promise.all([
    store.fetchPortfolio(),
    store.fetchProjects(),
    store.fetchUserTransactions(),
    store.fetchMemberInfo(),
  ]);

  if (activeTab.value === 'pledge') {
    await loadPledgeHistory();
  }
}

async function loadPledgeHistory() {
  if (!store.walletConnected) return;

  pledgeHistoryLoading.value = true;
  try {
    const rows = await store.fetchPledgeHistoryForWallet();
    pledgeHistoryItems.value = rows
      .map(({ item, tokenSymbol }) =>
        mapPledgeHistoryItem(item, tokenSymbol, isZh.value ? 'zh' : 'en', store.stableTokenSymbol),
      )
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  } finally {
    pledgeHistoryLoading.value = false;
  }
}

async function handleUnpledged() {
  await loadPortfolioData();
}

const calcClaimable = computed(() => {
  const fees = Number(portfolio.value?.totalClaimableFeesStable || 0);
  const taxes = Number(portfolio.value?.totalClaimableTaxesStable || 0);
  return fees + taxes;
});

const hasAnyClaimable = computed(
  () =>
    calcClaimable.value > 0 ||
    Number(portfolio.value?.totalClaimableUnlockedToken || 0) > 0 ||
    Number(portfolio.value?.totalAltClaimable || 0) > 0,
);

const nodeCards = computed(() =>
  (portfolio.value?.positions || [])
    .filter((position) => Number(position.nodeCount || 0) > 0)
    .map((position) => ({
      title: position.tokenSymbol || position.projectAddress.slice(0, 8),
      slots: t('launchpad.portfolio.activeNodeSlots', { count: position.nodeCount }),
      status: t('launchpad.portfolio.nodeHoldingsActive'),
      iconBg: 'bg-amber-500/10',
      iconColor: 'text-amber-500',
    })),
);

const pledgePositions = computed(() =>
  (portfolio.value?.positions || []).filter((position) => Number(position.pledgedAmount || 0) > 0),
);

const tradeTxs = computed(() => {
  const lang = isZh.value ? 'zh' : 'en';
  return userTransactions.value
    .filter((tx) => isTradeTxType(tx.txType))
    .map((tx) => mapUserTransactionItem(tx, store.walletAddress, lang, store.stableTokenSymbol))
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
});

const pledgeTxs = computed(() => {
  const lang = isZh.value ? 'zh' : 'en';
  const pledgeHistoryTxHashes = new Set(
    pledgeHistoryItems.value
      .map((tx) => tx.txHash?.toLowerCase())
      .filter((hash): hash is string => Boolean(hash)),
  );

  const fromTransactions = userTransactions.value
    .filter((tx) => isPledgeTxType(tx.txType))
    .filter((tx) => !pledgeHistoryTxHashes.has(tx.txHash?.toLowerCase() || ''))
    .map((tx) => mapUserTransactionItem(tx, store.walletAddress, lang, store.stableTokenSymbol));

  const merged = [...pledgeHistoryItems.value, ...fromTransactions];
  const seen = new Set<string>();

  return merged
    .filter((tx) => {
      if (seen.has(tx.id)) return false;
      seen.add(tx.id);
      return true;
    })
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
});

async function handleRefill() {
  if (!walletConnected.value || refilling.value) return;

  refilling.value = true;
  try {
    await store.refillFaucet();
    message.success(
      t('launchpad.portfolio.refillSuccess', {
        symbol: store.stableTokenSymbol,
      }),
    );
  } catch (error: any) {
    message.error(error?.message || t('launchpad.portfolio.faucetFailed'));
  } finally {
    refilling.value = false;
  }
}

function handleClaimGas() {
  void store
    .claimGasFaucet()
    .then(() => {
      message.success(t('launchpad.portfolio.gasFaucetOpened'));
    })
    .catch((error: any) => {
      message.error(error?.message || t('launchpad.portfolio.gasFaucetFailed'));
    });
}

async function handleConnect() {
  try {
    captureReferralFromLocation();
    await store.connectWallet();
  } catch (error: any) {
    message.error(error?.message || t('launchpad.portfolio.connectFailed'));
  }
}

async function handleClaim() {
  if (!hasAnyClaimable.value || !portfolio.value?.positions?.length) return;

  claiming.value = true;
  try {
    for (const position of portfolio.value.positions) {
      if (Number(position.claimableFeeStable || 0) > 0) {
        await store.executeProjectAction(position.projectAddress, 'claim_fees');
      }
      if (Number(position.claimableTaxStable || 0) > 0) {
        await store.executeProjectAction(position.projectAddress, 'claim_taxes');
      }
      if (Number(position.claimableUnlockedToken || 0) > 0) {
        await store.executeProjectAction(position.projectAddress, 'claim_unlocked');
      }
      if (Number(position.claimableAltToken || 0) > 0) {
        await store.executeProjectAction(position.projectAddress, 'claim_alt_token');
      }
    }
    await loadPortfolioData();
    message.success(t('launchpad.portfolio.rewardsClaimSuccess'));
  } catch (error: any) {
    message.error(error?.message || t('launchpad.portfolio.claimFailed'));
  } finally {
    claiming.value = false;
  }
}
</script>

<style scoped>
.portfolio-page :deep(button) {
  color: #000 !important;
}

.portfolio-page :deep(button[aria-selected='false']) {
  color: #fff !important;
}
</style>
