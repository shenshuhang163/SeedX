<template>
  <div class="portfolio-page animate-fade-in space-y-8 py-2 text-left">
    <header>
      <div class="seedx-page-kicker">{{ t('launchpad.page.kicker.portfolio') }}</div>
      <h1 class="seedx-page-title">{{ t('launchpad.nav.dashboard') }}</h1>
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
          <div class="font-mono text-[12px] text-[#667066]">
            {{ t('launchpad.portfolio.connectedWallet') }}
          </div>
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
          <div class="mt-2 font-mono text-[12px] text-[#74f3a0]">
            {{ t('launchpad.portfolio.claimable', { amount: `$${calcClaimable.toFixed(2)}` }) }}
          </div>
        </div>
        <div class="font-mono text-[12px] text-[#b8ff47]">
          {{ t('launchpad.portfolio.liveOnChain') }}
        </div>
      </div>
    </section>

    <!-- <div class="flex justify-end gap-2">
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
    </div> -->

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

    <div
      v-if="!walletConnected"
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
        <div
          class="space-y-4 rounded-2xl border p-6 text-left transition-all duration-300"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <!-- <h3
            class="font-mono text-sm font-semibold tracking-wider uppercase transition-colors"
            :class="theme.isLight ? 'text-slate-800' : 'text-white'"
          >
            {{ t('launchpad.portfolio.tabs.overview') }}
          </h3> -->
          <div v-if="nodeCards.length" class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div
              v-for="node in nodeCards"
              :key="node.projectAddress"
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
              <div class="min-w-0 flex-1">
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
                <div
                  v-if="node.hasAltAsset"
                  class="mt-2 space-y-0.5 border-t pt-2 font-mono text-[11px]"
                  :class="
                    theme.isLight
                      ? 'border-slate-200 text-slate-500'
                      : 'border-white/10 text-slate-400'
                  "
                >
                  <div>
                    {{ t('launchpad.portfolio.altLocked') }}:
                    <span :class="theme.isLight ? 'text-slate-700' : 'text-slate-200'">
                      {{ formatPortfolioAmount(node.altLocked) }} {{ node.altSymbol }}
                    </span>
                  </div>
                  <div>
                    {{ t('launchpad.portfolio.altClaimed') }}:
                    <span :class="theme.isLight ? 'text-slate-700' : 'text-slate-200'">
                      {{ formatPortfolioAmount(node.altClaimed) }} {{ node.altSymbol }}
                    </span>
                  </div>
                  <div>
                    {{ t('launchpad.portfolio.altClaimable') }}:
                    <span class="font-semibold text-amber-500">
                      {{ formatPortfolioAmount(node.altClaimable) }} {{ node.altSymbol }}
                    </span>
                  </div>
                </div>
                <RouterLink
                  v-if="node.hasClaimable"
                  class="mt-3 inline-flex rounded border border-[#b8ff47]/40 px-3 py-1.5 font-mono text-[11px] font-semibold text-[#b8ff47] transition-colors hover:bg-[#b8ff47]/10"
                  :to="{ path: `/project/${node.projectAddress}`, query: { tab: 'earnings' } }"
                >
                  {{ t('launchpad.portfolio.viewEarnings') }}
                </RouterLink>
              </div>
            </div>
          </div>
          <p v-else class="font-mono text-sm text-slate-400">
            {{ t('launchpad.portfolio.empty.nodes') }}
          </p>
        </div>
      </template>

      <div
        v-else-if="activeTab === 'created'"
        class="rounded-2xl border p-6 transition-all duration-300"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <!-- <h3
          class="mb-4 font-mono text-sm font-semibold tracking-wider uppercase"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          {{ t('launchpad.portfolio.tabs.created') }}
        </h3> -->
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
        <!-- <h3
          class="mb-4 font-mono text-sm font-semibold tracking-wider uppercase"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          {{ t('launchpad.portfolio.tabs.trades') }}
        </h3> -->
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
        <!-- <h3
          class="mb-4 font-mono text-sm font-semibold tracking-wider uppercase"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          {{ t('launchpad.portfolio.tabs.pledge') }}
        </h3> -->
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
import { Fuel, Key, Sparkles } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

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

  await Promise.all([store.fetchPortfolio(), store.fetchProjects(), store.fetchUserTransactions()]);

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

function formatPortfolioAmount(value: number) {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

/** 活跃节点数用 votingPower；GMT3 领完但 GMT1 尚未领完时仍保留仓位卡片。 */
function resolveActiveNodeSlots(position: { votingPower?: string; unreleasedNodeToken?: string }) {
  const votingPower = Number(position.votingPower);
  if (Number.isFinite(votingPower) && votingPower >= 0) {
    return Math.floor(votingPower);
  }
  return 0;
}

const nodeCards = computed(() =>
  (portfolio.value?.positions || [])
    .filter((position) => {
      const hasNodeToken = Number(position.unreleasedNodeToken || 0) > 0;
      const hasUnclaimedAlt =
        Number(position.claimableAltToken || 0) > 0 ||
        Number(position.altTokenLocked || 0) > Number(position.altTokenClaimed || 0);
      const hasClaimable =
        Number(position.claimableFeeStable || 0) > 0 ||
        Number(position.claimableTaxStable || 0) > 0 ||
        Number(position.claimableUnlockedToken || 0) > 0 ||
        Number(position.claimableAltToken || 0) > 0;
      return hasNodeToken || hasUnclaimedAlt || hasClaimable;
    })
    .map((position) => {
      const altLocked = Number(position.altTokenLocked || 0);
      const altClaimed = Number(position.altTokenClaimed || 0);
      const altClaimable = Number(position.claimableAltToken || 0);

      return {
        projectAddress: position.projectAddress,
        title: position.tokenSymbol || position.projectAddress.slice(0, 8),
        slots: t('launchpad.portfolio.activeNodeSlots', {
          count: resolveActiveNodeSlots(position),
        }),
        status: t('launchpad.portfolio.nodeHoldingsActive'),
        altLocked,
        altClaimed,
        altClaimable,
        altSymbol: position.altTokenSymbol || t('launchpad.portfolio.attachedAsset'),
        hasAltAsset: altLocked > 0 || altClaimed > 0 || altClaimable > 0,
        hasClaimable:
          Number(position.claimableFeeStable || 0) > 0 ||
          Number(position.claimableTaxStable || 0) > 0 ||
          Number(position.claimableUnlockedToken || 0) > 0 ||
          altClaimable > 0,
        iconBg: 'bg-amber-500/10',
        iconColor: 'text-amber-500',
      };
    }),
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
</script>

<style scoped>
.portfolio-page :deep(button) {
  color: #000 !important;
}

.portfolio-page :deep(button[aria-selected='false']) {
  color: #fff !important;
}
</style>
