<template>
  <div class="animate-fade-in space-y-8 py-2 text-left">
    <div
      class="flex flex-col items-center justify-between gap-6 rounded-3xl border p-6 transition-all duration-300 sm:p-8 md:flex-row"
      :class="[theme.cardBg, theme.cardBorder]"
    >
      <div>
        <h2 class="font-mono text-sm tracking-widest text-slate-400 uppercase">
          {{ t('launchpad.portfolio.title') }}
        </h2>
        <div
          class="flex items-center gap-1.5 pt-1.5 font-mono text-3xl font-bold transition-colors sm:text-5xl"
          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
        >
          <DollarSign class="h-8 w-8 shrink-0 animate-pulse text-emerald-500 sm:h-12 sm:w-12" />
          <span>
            {{
              totalPortfolioValue.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
            }}
          </span>
          <span class="pl-2 font-sans text-xs font-normal text-slate-400 uppercase">
            {{ t('launchpad.portfolio.usdValuation') }}
          </span>
        </div>
        <p class="max-w-xl pt-2 text-xs text-slate-400">
          {{ t('launchpad.portfolio.desc') }}
        </p>
      </div>

      <button
        type="button"
        class="flex cursor-pointer items-center gap-1 rounded-xl px-5 py-3 font-mono text-xs transition-all duration-300"
        :class="[theme.activeBtnBg, theme.activeBtnText]"
        @click="handleRefill"
      >
        <Sparkles class="animate-spin-slow h-3.5 w-3.5" />
        <span>{{ t('launchpad.portfolio.refill') }}</span>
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
      <p class="font-mono text-sm text-slate-400">{{ t('launchpad.portfolio.connectWalletHint') }}</p>
      <button
        type="button"
        class="mt-4 cursor-pointer rounded-xl px-5 py-2.5 font-mono text-xs transition-all"
        :class="[theme.activeBtnBg, theme.activeBtnText]"
        :disabled="walletConnecting"
        @click="handleConnect"
      >
        {{ walletConnecting ? t('launchpad.portfolio.connecting') : t('launchpad.portfolio.connectWallet') }}
      </button>
    </div>

    <div v-else class="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
      <div class="space-y-6 lg:col-span-8">
        <template v-if="activeTab === 'overview'">
          <div
            class="space-y-4 rounded-2xl border p-6 transition-all duration-300"
            :class="[theme.cardBg, theme.cardBorder]"
          >
            <!-- <h3
              class="font-mono text-lg text-xs font-medium tracking-wider uppercase transition-colors"
              :class="theme.isLight ? 'text-slate-800' : 'text-white'"
            >
              {{ t('launchpad.portfolio.balances') }}
            </h3> -->
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div
                v-for="balance in balanceCards"
                :key="balance.label"
                class="flex items-center justify-between rounded-xl border p-4 font-mono transition-all duration-300"
                :class="
                  theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#030712]'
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
            </div>
          </div>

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
                  theme.isLight ? 'border-slate-200 bg-slate-100/60' : 'border-white/5 bg-[#030712]'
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
            class="space-y-4 rounded-2xl border p-6 text-left transition-all duration-300"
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
                  ${{ calcClaimable.toFixed(2) }} USDT
                </div>
              </div>
              <button
                type="button"
                :disabled="calcClaimable <= 0 || claiming || !walletConnected"
                class="flex cursor-pointer items-center gap-1 rounded-lg border-0 bg-gradient-to-r from-amber-550 to-yellow-550 px-4 py-2 font-mono text-xs font-bold leading-tight text-white shadow-sm transition-all hover:opacity-90 active:scale-95 disabled:scale-100 disabled:cursor-not-allowed disabled:opacity-40"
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

      <div class="space-y-6 lg:col-span-4">
        <div class="font-mono text-[12px] font-bold tracking-widest text-[#f7d794] uppercase">
          {{ t('launchpad.portfolio.badgesWall') }}
        </div>

        <div
          class="relative space-y-6 overflow-hidden rounded-2xl border p-6 text-left transition-all duration-300"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <div
            class="pointer-events-none absolute top-0 right-0 h-32 w-32 rounded-full bg-amber-500/5 blur-2xl"
          />

          <div class="space-y-1">
            <h4
              class="text-md flex items-center gap-1.5 font-sans font-bold transition-colors"
              :class="theme.isLight ? 'text-slate-900' : 'text-white'"
            >
              <Trophy class="h-5 w-5 text-amber-500" />
              <span>{{ t('launchpad.portfolio.pioneerWall') }}</span>
            </h4>
            <p
              class="text-[12px] leading-relaxed"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.portfolio.pioneerDesc') }}
            </p>
          </div>

          <div class="space-y-4">
            <div
              v-for="bdg in localizedBadges"
              :key="bdg.id"
              class="relative flex items-center gap-3.5 overflow-hidden rounded-xl border p-3.5 transition-all"
              :class="
                bdg.unlocked
                  ? 'border-amber-500/20 bg-amber-500/[0.03] shadow'
                  : theme.isLight
                    ? 'border-slate-200/80 bg-slate-100/70 opacity-70 hover:opacity-100'
                    : 'border-white/5 bg-white/[0.01] opacity-55 hover:opacity-75'
              "
            >
              <div
                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                :class="
                  bdg.unlocked
                    ? 'bg-amber-500/10 text-amber-500'
                    : theme.isLight
                      ? 'bg-slate-100 text-slate-400'
                      : 'bg-white/5 text-slate-500'
                "
              >
                <Shield
                  v-if="bdg.icon === 'Anchor' || bdg.icon === 'ShieldCheck'"
                  class="h-4 w-4"
                />
                <Award v-else-if="bdg.icon === 'Award'" class="h-4 w-4" />
                <Clock v-else-if="bdg.icon === 'Users'" class="h-4 w-4" />
                <Coins v-else-if="bdg.icon === 'Coins'" class="h-4 w-4" />
                <Flame v-else-if="bdg.icon === 'Flame'" class="h-4 w-4" />
              </div>

              <div class="space-y-0.5 text-left text-xs leading-snug">
                <div class="flex items-center gap-1.5 font-sans">
                  <span
                    class="font-bold transition-colors"
                    :class="theme.isLight ? 'text-slate-800' : 'text-white'"
                  >
                    {{ bdg.name }}
                  </span>
                  <span
                    v-if="bdg.unlocked"
                    class="rounded-sm bg-amber-500/10 px-1 font-mono text-[12px] font-bold text-amber-600"
                  >
                    {{ t('launchpad.portfolio.unlocked') }}
                  </span>
                </div>
                <p class="text-slate-450 text-[12px] leading-normal">{{ bdg.description }}</p>
                <div
                  v-if="bdg.unlocked && bdg.unlockedAt"
                  class="text-slate-550 font-mono text-[10px]"
                >
                  {{ t('launchpad.portfolio.claimedAt') }}{{ bdg.unlockedAt }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import {
  Award,
  Clock,
  Coins,
  DollarSign,
  Flame,
  Key,
  RefreshCw,
  Shield,
  Sparkles,
  Trophy,
} from 'lucide-vue-next';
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
const { isZh, localizeBadge } = useLaunchpadLocalize();
const store = useLaunchpadStore();
const {
  walletBalance,
  badges,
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
        mapPledgeHistoryItem(item, tokenSymbol, isZh.value ? 'zh' : 'en'),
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

const holdingAvmVal = computed(
  () => Number(portfolio.value?.totalBalance || walletBalance.value.avm) * 1,
);
const totalPortfolioValue = computed(() => walletBalance.value.usdt + holdingAvmVal.value);
const localizedBadges = computed(() => badges.value.map((b) => localizeBadge(b)));

const balanceCards = computed(() => [
  {
    label: t('launchpad.portfolio.usdtBalance'),
    value: `$${walletBalance.value.usdt.toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
    valueClass: theme.value.isLight ? 'text-slate-900' : 'text-white',
    iconClass: 'text-emerald-500',
    sub: null,
  },
  {
    label: t('launchpad.portfolio.avmBalance'),
    value: `${walletBalance.value.avm.toFixed(1)} AVM`,
    valueClass: 'text-sky-500',
    iconClass: 'text-sky-500',
    sub: `${t('launchpad.portfolio.marketValue')}~$${holdingAvmVal.value.toFixed(2)} USD`,
  },
]);

const nodeCards = computed(() =>
  (portfolio.value?.positions || [])
    .filter((position) => Number(position.nodeCount || 0) > 0)
    .map((position) => ({
      title: position.tokenSymbol || position.projectAddress.slice(0, 8),
      slots: isZh.value
        ? `${position.nodeCount} 个活跃节点`
        : `${position.nodeCount} active node slots`,
      status: isZh.value ? '节点持仓中' : 'Node holdings active',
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
    .map((tx) => mapUserTransactionItem(tx, store.walletAddress, lang))
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
});

const pledgeTxs = computed(() => {
  const lang = isZh.value ? 'zh' : 'en';
  const fromTransactions = userTransactions.value
    .filter((tx) => isPledgeTxType(tx.txType))
    .map((tx) => mapUserTransactionItem(tx, store.walletAddress, lang));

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

function handleRefill() {
  void store
    .refillFaucet()
    .then(() => {
      message.success(t('launchpad.portfolio.refillSuccess'));
    })
    .catch((error: any) => {
      message.error(error?.message || (isZh.value ? '领取失败' : 'Faucet failed'));
    });
}

async function handleConnect() {
  try {
    captureReferralFromLocation();
    await store.connectWallet();
  } catch (error: any) {
    message.error(error?.message || (isZh.value ? '连接失败' : 'Connect failed'));
  }
}

async function handleClaim() {
  if (calcClaimable.value <= 0 || !portfolio.value?.positions?.length) return;

  claiming.value = true;
  try {
    for (const position of portfolio.value.positions) {
      if (Number(position.claimableFeeStable || 0) > 0) {
        await store.executeProjectAction(position.projectAddress, 'claim_fees');
      }
      if (Number(position.claimableTaxStable || 0) > 0) {
        await store.executeProjectAction(position.projectAddress, 'claim_taxes');
      }
    }
    await loadPortfolioData();
    message.success(isZh.value ? '收益领取成功' : 'Rewards claimed successfully');
  } catch (error: any) {
    message.error(error?.message || (isZh.value ? '领取失败' : 'Claim failed'));
  } finally {
    claiming.value = false;
  }
}
</script>
