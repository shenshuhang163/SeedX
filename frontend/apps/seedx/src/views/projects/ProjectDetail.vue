<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import { applySlippage, applySlippageCeiling, config as web3Config } from '@packages/web3';
import { message } from 'ant-design-vue';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Cpu,
  Info,
  Loader2,
  RefreshCw,
  Settings,
  Shield,
  UserCheck,
} from 'lucide-vue-next';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchPledgeBuyRange, fetchProjectHistory, fetchTxStatus, previewPledge } from '@/api';
import GovernancePanel from '@/components/launchpad/GovernancePanel.vue';
import GraduatedSwapPanel from '@/components/launchpad/GraduatedSwapPanel.vue';
import KLineChart from '@/components/launchpad/KLineChart.vue';
import PointsPagination from '@/components/launchpad/points/PointsPagination.vue';
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useClipboard } from '@/hooks';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { PledgeBuyRangeResult, QuotePledgeResult, RuntimeEvent } from '@/types/api';
import type { TxHistory } from '@/types/launchpad';
import { normalizePageMeta } from '@/utils/pagination';
import {
  formatStablePriceDisplay,
  formatTradeUnitPrice,
  mapPledgeReasonCode,
  resolveNodeTokenUnit,
  resolveNodeTokenUnitPrice,
  resolvePledgePreviewError,
  resolveTradeUnitPrice,
} from '@/utils/projectMapper';
import { getTxAmountSign } from '@/utils/txMapper';

type ActiveTab = 'swap' | 'node' | 'pledge' | 'capsule' | 'earnings' | 'governance' | 'events';
type NodeEarningsAction = 'claim_fees' | 'claim_taxes' | 'claim_unlocked' | 'claim_alt_token';

const route = useRoute();
const router = useRouter();
const store = useLaunchpadStore();
const { t } = useI18n();
const { lang, localizeTimelineItem } = useLaunchpadLocalize();
const { theme } = useLaunchpadTheme();
const { copy } = useClipboard();

const detailLoading = ref(false);
const buyQuote = ref<{ tokenOut: string; cashIn: string } | null>(null);
const sellQuote = ref<{ cashOut: string; tokenIn: string } | null>(null);
const sellQuoteError = ref('');

const activeTab = ref<ActiveTab>('swap');
const tabInitialized = ref(false);
const copiedId = ref<string | null>(null);
const swapType = ref<'buy' | 'sell'>('buy');
/** 买入只输入稳定币，卖出只输入代币数量 */
const swapAmount = ref(0);
const nodeInput = ref(1);
const swapLoading = ref(false);
const swapStatus = ref('');
const nodePurchaseLoading = ref(false);
const nodePurchaseStatus = ref('');
const nodeActionLoading = ref(false);
const nodeActionStatus = ref('');
const earningsActionLoading = ref<NodeEarningsAction | null>(null);
const earningsActionStatus = ref('');
const lockNodeInput = ref(0);
const lockNodeLoading = ref(false);
const lockNodeStatus = ref('');
const pledgeLockLoading = ref(false);
const pledgeLockStatus = ref('');
/** 默认质押量；买入范围由 /api/quotes/pledge-buy-range 精确计算 */
const DEFAULT_PLEDGE_TOKEN = 500;
const pledgeInput = ref(DEFAULT_PLEDGE_TOKEN);
const buyTokenInput = ref(0);
const pledgeQuote = ref<QuotePledgeResult | null>(null);
const pledgeQuoteError = ref('');
const pledgeBuyRange = ref<PledgeBuyRangeResult | null>(null);
const pledgeRangeError = ref('');
const pledgeRangeLoading = ref(false);
const successMsg = ref('');
const governanceLoading = ref(false);
const graduationLoading = ref(false);
const graduationStatus = ref('');
const poolLoading = ref(false);
/** 成交流水：包含普通买卖和节点申购，由服务端筛选分页 */
const projectTradeEvents = ref<RuntimeEvent[]>([]);
const projectTradeHistoryLoading = ref(false);
const projectTradeHistoryLoaded = ref(false);
const HISTORY_PAGE_SIZE = 10;
const projectTradePagination = ref({
  page: 1,
  pageSize: HISTORY_PAGE_SIZE,
  total: 0,
  totalPages: 0,
  hasPreviousPage: false,
  hasNextPage: false,
});

const projectIdParam = computed(() => {
  const id = route.params.id;
  return typeof id === 'string' && id ? id : '';
});
const project = computed(() =>
  projectIdParam.value ? store.getProjectById(projectIdParam.value) : undefined,
);
const projectPosition = computed(() => {
  const id = project.value?.id;
  return id ? store.getPositionByProject(id) : null;
});
const hasAltToken = computed(() => {
  const address = project.value?.altTokenAddress?.toLowerCase();
  return !!address && address !== '0x0000000000000000000000000000000000000000';
});
const altTokenDisplaySymbol = computed(
  () => project.value?.altTokenSymbol || t('launchpad.detail.earnings.attachedAsset'),
);
const altTokenPerNodeAmount = computed(() => Number(project.value?.altTokenPerNode || 0));
const nodeAltTokenRequired = computed(() => nodeInput.value * altTokenPerNodeAmount.value);
const claimableAltToken = computed(() => Number(projectPosition.value?.claimableAltToken || 0));
const claimableFeeStable = computed(() => Number(projectPosition.value?.claimableFeeStable || 0));
const claimableTaxStable = computed(() => Number(projectPosition.value?.claimableTaxStable || 0));
const claimableUnlockedToken = computed(() =>
  Number(projectPosition.value?.claimableUnlockedToken || 0),
);
const nodeReleaseProgressPct = computed(() =>
  Number(projectPosition.value?.nodeReleaseProgressPct || 0),
);
const displayNodeReleaseProgressPct = computed(() => {
  const pct = nodeReleaseProgressPct.value;
  if (!Number.isFinite(pct)) return 0;
  return pct;
});
const nodeReleaseBarWidthPct = computed(() =>
  Math.min(100, Math.max(0, displayNodeReleaseProgressPct.value)),
);
const unreleasedNodeToken = computed(() => Number(projectPosition.value?.unreleasedNodeToken || 0));
const nodeTokenUnitAmount = computed(() =>
  project.value ? resolveNodeTokenUnit(project.value) : 0,
);
const hasActiveNodeIdentity = computed(
  () => unreleasedNodeToken.value > 0 || projectPosition.value?.isFullNode === true,
);
/** 当前仍有节点仓位：以 unreleasedNodeToken > 0 为准（含已释放未领）；claimUnlocked 归零后移出 */
const hasNodePosition = computed(() => unreleasedNodeToken.value > 0);
const isNodeReleasing = computed(
  () => hasNodePosition.value && displayNodeReleaseProgressPct.value < 100,
);
const maxNodesPerAddress = computed(() => {
  const fromProject = Number(project.value?.maxNodesPerAddress);
  if (Number.isFinite(fromProject) && fromProject > 0) return Math.floor(fromProject);
  // 旧索引缺字段时，回退为项目总节点数（不得再硬编码 100）
  const total = Number(project.value?.totalNodes);
  return Number.isFinite(total) && total > 0 ? Math.floor(total) : 1;
});
const ownedNodesByAddress = computed(() => {
  const owned = Number(projectPosition.value?.nodeCount);
  return Number.isFinite(owned) && owned > 0 ? Math.floor(owned) : 0;
});
const remainingNodesGlobal = computed(() => {
  const p = project.value;
  if (!p) return 0;
  return Math.max(0, p.totalNodes - p.soldNodes);
});
const remainingNodesPerAddress = computed(() =>
  Math.max(0, maxNodesPerAddress.value - ownedNodesByAddress.value),
);
const maxNodePurchaseAmount = computed(() =>
  Math.max(0, Math.min(remainingNodesGlobal.value, remainingNodesPerAddress.value)),
);
const needsClaimAltBeforeLock = computed(
  () => !hasActiveNodeIdentity.value && hasAltToken.value && claimableAltToken.value > 0,
);
const nodeVestingCliffLabel = computed(() =>
  formatVestingDuration(Number(project.value?.nodeVestingCliffDuration || 0)),
);
const nodeVestingTotalLabel = computed(() =>
  formatVestingDuration(Number(project.value?.nodeVestingTotalDuration || 0)),
);

function formatVestingDuration(seconds: number): string {
  if (!(seconds > 0) || !Number.isFinite(seconds)) return '-';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(seconds % 3600 === 0 ? 0 : 1)}h`;
  return `${(seconds / 86400).toFixed(seconds % 86400 === 0 ? 0 : 1)}d`;
}

const projectPool = computed(() => {
  const id = project.value?.id;
  return id ? store.getPoolByProject(id) : undefined;
});
const infinityPosition = computed(
  () => projectPool.value?.uniswapV4Position || projectPool.value?.infinityPosition || null,
);
const poolAnnouncements = computed(() => projectPool.value?.recentAnnouncements || []);
const poolEvents = computed(() => projectPool.value?.recentPoolEvents || []);

let detailAlive = true;

onMounted(async () => {
  const projectId = projectIdParam.value;
  if (!projectId) return;

  detailLoading.value = true;
  try {
    await store.loadProjectDetail(projectId);
    if (!detailAlive) return;
    void loadProjectTradeHistory(projectId);
    if (store.walletConnected) {
      await store.refreshTokenBalance(projectId);
    }
    if (!detailAlive) return;
    if (canGovern.value) {
      await loadProjectGovernance();
    }
    if (!detailAlive) return;
    const phase = project.value?.lifecycleState || project.value?.status;
    if (phase === 'graduating' || phase === 'graduated') {
      await loadProjectPool();
    }
  } catch (error: any) {
    if (!detailAlive) return;
    message.error(
      error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.messages.loadProjectFailed'),
    );
  } finally {
    if (detailAlive) {
      detailLoading.value = false;
    }
  }
});

watch(
  () => projectIdParam.value,
  (projectId, prev) => {
    if (!projectId || projectId === prev) return;
    projectTradeHistoryLoaded.value = false;
    resetProjectTradePagination();
    void loadProjectTradeHistory(projectId, 1);
  },
);

watch(
  () => project.value?.status,
  (status) => {
    if (!tabInitialized.value && status) {
      const requestedTab = Array.isArray(route.query.tab) ? route.query.tab[0] : route.query.tab;
      const canOpenEarnings = status !== 'node_sale';
      activeTab.value =
        requestedTab === 'earnings' && canOpenEarnings
          ? 'earnings'
          : status === 'node_sale'
            ? 'node'
            : 'swap';
      tabInitialized.value = true;
    }
  },
  { immediate: true },
);

watch(
  nodeTokenUnitAmount,
  (min) => {
    if (min > 0 && (!(lockNodeInput.value > 0) || lockNodeInput.value < min)) {
      lockNodeInput.value = min;
    }
  },
  { immediate: true },
);

watch(
  () => activeTab.value,
  (tab) => {
    if (tab === 'governance') {
      void loadProjectGovernance();
    }
    if (tab === 'capsule') {
      void loadProjectPool();
    }
    if (tab === 'earnings' && store.walletConnected && project.value?.id) {
      void store.loadProjectDetail(project.value.id);
      void store.refreshUserPosition(project.value.id, { showError: false });
    }
    if (tab === 'pledge' && store.walletConnected && project.value?.id) {
      void store.refreshTokenBalance(project.value.id);
    }
  },
);

watch(
  () => store.walletConnected,
  (connected) => {
    if (connected && canGovern.value) {
      void loadProjectGovernance();
    }
  },
);

let quoteTimer: ReturnType<typeof setTimeout> | null = null;
let quoteRequestId = 0;

watch(
  () =>
    [
      activeTab.value,
      swapType.value,
      swapAmount.value,
      project.value?.id,
      project.value?.lifecycleState,
      store.walletAddress,
      projectPosition.value?.tokenBalance,
      store.walletBalance.avm,
    ] as const,
  () => {
    if (quoteTimer) clearTimeout(quoteTimer);
    const requestId = ++quoteRequestId;
    buyQuote.value = null;
    sellQuote.value = null;
    sellQuoteError.value = '';
    if (activeTab.value !== 'swap') return;

    quoteTimer = setTimeout(async () => {
      if (activeTab.value !== 'swap') return;

      const p = project.value;
      if (!p?.id) {
        buyQuote.value = null;
        sellQuote.value = null;
        sellQuoteError.value = '';
        return;
      }

      if (!canCurveSwap.value) {
        buyQuote.value = null;
        sellQuote.value = null;
        sellQuoteError.value = '';
        return;
      }

      try {
        if (swapType.value === 'buy') {
          sellQuoteError.value = '';
          if (!canCurveBuy.value || swapAmount.value <= 0) {
            buyQuote.value = null;
            return;
          }
          const amount = String(swapAmount.value);
          const quote = await store.quoteBuy(p.id, amount);
          if (requestId !== quoteRequestId) return;
          buyQuote.value = {
            tokenOut: 'tokenOut' in quote ? quote.tokenOut : '',
            cashIn: amount,
          };
        } else if (canCurveSell.value && store.walletAddress) {
          const tokenBalance = freePledgeBalance.value;
          if (tokenBalance <= 0) {
            sellQuote.value = null;
            sellQuoteError.value = t('launchpad.detail.swap.messages.noTokenToSell', {
              symbol: p.symbol,
            });
            return;
          }

          if (swapAmount.value <= 0) {
            sellQuote.value = null;
            sellQuoteError.value = '';
            return;
          }

          if (swapAmount.value > tokenBalance) {
            sellQuote.value = null;
            sellQuoteError.value = t('launchpad.detail.swap.messages.sellExceedsBalance', {
              balance: tokenBalance,
              symbol: p.symbol,
            });
            return;
          }

          const amount = String(swapAmount.value);
          const quote = await store.quoteSell(p.id, amount, undefined, { showError: false });
          if (requestId !== quoteRequestId) return;

          sellQuoteError.value = '';
          sellQuote.value = {
            cashOut: 'cashOut' in quote ? quote.cashOut : '',
            tokenIn: amount,
          };
        } else {
          sellQuote.value = null;
          sellQuoteError.value = '';
        }
      } catch (error) {
        if (requestId !== quoteRequestId) return;
        buyQuote.value = null;
        sellQuote.value = null;
        if (swapType.value === 'sell') {
          const apiMessage =
            error &&
            typeof error === 'object' &&
            'message' in error &&
            typeof (error as { message: unknown }).message === 'string'
              ? (error as { message: string }).message
              : '';
          sellQuoteError.value = apiMessage || t('launchpad.detail.swap.sellQuoteFailed');
        } else {
          sellQuoteError.value = '';
        }
      }
    }, 300);
  },
);

let pledgeQuoteTimer: ReturnType<typeof setTimeout> | null = null;
let pledgeQuoteRequestId = 0;
let pledgeRangeTimer: ReturnType<typeof setTimeout> | null = null;
let pledgeRangeRequestId = 0;

watch(
  () =>
    [
      activeTab.value,
      pledgeInput.value,
      project.value?.id,
      project.value?.lifecycleState,
      store.walletAddress,
    ] as const,
  () => {
    if (pledgeRangeTimer) clearTimeout(pledgeRangeTimer);
    if (activeTab.value !== 'pledge') return;

    pledgeRangeTimer = setTimeout(async () => {
      if (activeTab.value !== 'pledge') return;
      const requestId = ++pledgeRangeRequestId;
      const p = project.value;
      if (!p?.id || !store.walletAddress || pledgeInput.value <= 0 || !canPledge.value) {
        pledgeBuyRange.value = null;
        pledgeRangeError.value = '';
        return;
      }

      pledgeRangeLoading.value = true;
      try {
        const range = await fetchPledgeBuyRange(
          p.id,
          store.walletAddress,
          String(pledgeInput.value),
          { showError: false },
        );
        if (requestId !== pledgeRangeRequestId) return;
        pledgeBuyRange.value = range;
        pledgeRangeError.value = '';

        if (range.rangeAvailable) {
          const min = Number(range.minBuyToken);
          const max = Number(range.effectiveMaxBuyToken || range.maxBuyToken);
          const current = buyTokenInput.value;
          if (!(current >= min && current <= max)) {
            buyTokenInput.value = Number(range.recommendedBuyToken || range.minBuyToken) || min;
          }
        } else {
          const blocking = (range.constraints || []).find((c) => c.satisfied === false);
          pledgeRangeError.value =
            mapPledgeReasonCode(blocking?.reasonCode, lang.value, blocking?.boundBuyToken) ||
            t('launchpad.detail.pledge.messages.noValidRangeReduce');
          buyTokenInput.value = 0;
          pledgeQuote.value = null;
        }
      } catch (error: any) {
        if (requestId !== pledgeRangeRequestId) return;
        pledgeBuyRange.value = null;
        pledgeRangeError.value = resolvePledgePreviewError(error, lang.value);
      } finally {
        if (requestId === pledgeRangeRequestId) {
          pledgeRangeLoading.value = false;
        }
      }
    }, 300);
  },
);

watch(
  () =>
    [
      activeTab.value,
      pledgeInput.value,
      buyTokenInput.value,
      project.value?.id,
      project.value?.lifecycleState,
      pledgeBuyRange.value?.rangeAvailable,
      pledgeBuyRange.value?.snapshotBlock,
    ] as const,
  () => {
    if (pledgeQuoteTimer) clearTimeout(pledgeQuoteTimer);
    if (activeTab.value !== 'pledge') return;

    pledgeQuoteTimer = setTimeout(async () => {
      if (activeTab.value !== 'pledge') return;

      const requestId = ++pledgeQuoteRequestId;
      const p = project.value;
      if (
        !p?.id ||
        pledgeInput.value <= 0 ||
        buyTokenInput.value <= 0 ||
        !pledgeBuyRange.value?.rangeAvailable
      ) {
        pledgeQuote.value = null;
        pledgeQuoteError.value = '';
        return;
      }

      if (!canPledge.value) {
        pledgeQuote.value = null;
        pledgeQuoteError.value = '';
        return;
      }

      try {
        const pledgeToken = String(pledgeInput.value);
        const buyToken = String(buyTokenInput.value);
        const quote = await previewPledge(p.id, pledgeToken, buyToken, { showError: false });
        if (requestId !== pledgeQuoteRequestId) return;
        pledgeQuote.value = quote;
        pledgeQuoteError.value = '';
      } catch (error: any) {
        if (requestId !== pledgeQuoteRequestId) return;
        pledgeQuote.value = null;
        pledgeQuoteError.value = resolvePledgePreviewError(error, lang.value);
      }
    }, 300);
  },
);

const NODE_POSITION_POLL_MS = 15_000;
let nodePositionPollTimer: ReturnType<typeof setInterval> | null = null;

function stopNodePositionPolling() {
  if (nodePositionPollTimer) {
    clearInterval(nodePositionPollTimer);
    nodePositionPollTimer = null;
  }
}

async function refreshNodeUserPosition() {
  const projectId = project.value?.id;
  if (!detailAlive || !projectId || !store.walletAddress) return;
  try {
    await store.refreshUserPosition(projectId, { showError: false });
  } catch (error) {
    console.error('Failed to poll user position', error);
  }
}

function startNodePositionPolling() {
  stopNodePositionPolling();
  if (!detailAlive || !isNodeReleasing.value || !store.walletAddress || !project.value?.id) {
    return;
  }
  nodePositionPollTimer = setInterval(() => {
    void refreshNodeUserPosition();
  }, NODE_POSITION_POLL_MS);
}

watch(
  () =>
    [isNodeReleasing.value, store.walletAddress, store.walletConnected, project.value?.id] as const,
  ([releasing, walletAddress, connected, projectId]) => {
    if (releasing && connected && walletAddress && projectId) {
      void refreshNodeUserPosition();
      startNodePositionPolling();
      return;
    }
    stopNodePositionPolling();
  },
  { immediate: true },
);

onUnmounted(() => {
  detailAlive = false;
  stopNodePositionPolling();
  if (quoteTimer) clearTimeout(quoteTimer);
  if (pledgeQuoteTimer) clearTimeout(pledgeQuoteTimer);
  if (pledgeRangeTimer) clearTimeout(pledgeRangeTimer);
  quoteRequestId += 1;
  pledgeQuoteRequestId += 1;
  pledgeRangeRequestId += 1;
});

watch(
  () => swapType.value,
  () => {
    swapAmount.value = 0;
    buyQuote.value = null;
    sellQuote.value = null;
    sellQuoteError.value = '';
  },
);

const walletConnected = computed(() => store.walletConnected);
const walletBalance = computed(() => store.walletBalance);
/** 当前项目可质押的自由 Token：优先仓位余额，其次钱包刷新余额 */
const freePledgeBalance = computed(() => {
  const posBal = projectPosition.value?.tokenBalance;
  if (posBal != null && posBal !== '') {
    const n = Number(posBal);
    if (Number.isFinite(n)) return Math.max(0, n);
  }
  return Math.max(0, walletBalance.value.avm || 0);
});

const swapPayBalance = computed(() =>
  swapType.value === 'buy' ? Math.max(0, walletBalance.value.usdt || 0) : freePledgeBalance.value,
);

const swapReceiveBalance = computed(() =>
  swapType.value === 'buy' ? freePledgeBalance.value : Math.max(0, walletBalance.value.usdt || 0),
);

const swapPaySymbol = computed(() =>
  swapType.value === 'buy' ? store.stableTokenSymbol : project.value?.symbol || '',
);

const swapReceiveSymbol = computed(() =>
  swapType.value === 'buy' ? project.value?.symbol || '' : store.stableTokenSymbol,
);

const swapReceiveAmount = computed(() => {
  if (swapType.value === 'buy') return formatSwapQuoteNum(buyQuote.value?.tokenOut);
  if (sellQuoteError.value) return '-';
  return formatSwapQuoteNum(sellQuote.value?.cashOut);
});

const swapReceiveUsdText = computed(() => {
  if (swapType.value === 'buy') {
    const cash = Number(buyQuote.value?.cashIn || swapAmount.value || 0);
    if (!(cash > 0)) return '≈ $0.00';
    return `≈ $${cash.toLocaleString(undefined, { maximumFractionDigits: 2 })} USD`;
  }
  const cashOut = Number(sellQuote.value?.cashOut || 0);
  if (!(cashOut > 0)) return '≈ $0.00';
  return `≈ $${cashOut.toLocaleString(undefined, { maximumFractionDigits: 2 })} USD`;
});

const swapActionLabel = computed(() => {
  if (swapLoading.value) return swapStatus.value;
  if (!walletConnected.value) return t('launchpad.detail.swap.messages.connectWallet');
  if (!(swapAmount.value > 0)) return t('launchpad.detail.swap.enterAmount');
  if (sellQuoteError.value && swapType.value === 'sell') return sellQuoteError.value;
  return swapType.value === 'buy'
    ? t('launchpad.detail.swap.submitBuy')
    : t('launchpad.detail.swap.submitSell');
});

function formatBalanceDisplay(value: number, digits = 4) {
  if (!Number.isFinite(value) || value <= 0) return (0).toFixed(digits);
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function setSwapQuickAmount(kind: 'half' | 'max') {
  const bal = swapPayBalance.value;
  if (kind === 'half') {
    swapAmount.value = bal > 0 ? Number((bal / 2).toFixed(6)) : 0;
    return;
  }
  swapAmount.value = bal > 0 ? Number(bal.toFixed(6)) : 0;
}

function toggleSwapDirection() {
  swapType.value = swapType.value === 'buy' ? 'sell' : 'buy';
}

const pledgeTokenMax = computed(() => Math.max(0, freePledgeBalance.value));

const buyTokenRange = computed(() => {
  const range = pledgeBuyRange.value;
  if (!range?.rangeAvailable) return { min: 0, max: null as number | null };
  return {
    min: Number(range.minBuyToken) || 0,
    max: Number(range.effectiveMaxBuyToken || range.maxBuyToken) || null,
  };
});

function formatPledgeRangeNum(value: number | string): string {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return String(value);
  return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function formatSwapQuoteNum(value?: string | number | null): string {
  if (value == null || value === '') return '-';
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return '-';
  return n.toFixed(4);
}

function formatClaimAmount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  return value.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

function formatUsdAmount(value: number) {
  if (!value) return t('launchpad.list.dash');
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

function formatMarketCapPct(value?: number) {
  if (value == null || !Number.isFinite(value)) return t('launchpad.list.dash');
  return `${value.toFixed(2)}%`;
}

const pledgeTokenRangeHint = computed(() => {
  const max = pledgeTokenMax.value;
  if (max > 0) {
    return t('launchpad.detail.pledge.range.withMax', { max: formatPledgeRangeNum(max) });
  }
  return t('launchpad.detail.pledge.range.generic');
});

const buyTokenRangeHint = computed(() => {
  const range = pledgeBuyRange.value;
  if (pledgeRangeLoading.value) {
    return t('launchpad.detail.pledge.range.calculating');
  }
  if (!range) {
    return t('launchpad.detail.pledge.range.enterPledge');
  }
  if (!range.rangeAvailable) {
    return pledgeRangeError.value || t('launchpad.detail.pledge.range.noValidRange');
  }
  const { min, max } = buyTokenRange.value;
  if (max != null) {
    return t('launchpad.detail.pledge.range.buyRangeWithMax', {
      min: formatPledgeRangeNum(min),
      max: formatPledgeRangeNum(max),
      protocolMax: formatPledgeRangeNum(range.maxBuyToken),
      affordable: formatPledgeRangeNum(range.maxAffordableBuyToken),
    });
  }
  return t('launchpad.detail.pledge.range.buyRangeMinOnly', { min: formatPledgeRangeNum(min) });
});

const timeline = computed(() => store.timeline);

const TX_EVENT_TYPES = new Set(['Buy', 'Sell', 'NodeSubscribed', 'PledgeCreated', 'Unpledged']);
/** 成交记录包含普通买卖与节点申购。 */
const TRADE_DESK_EVENT_TYPES = new Set(['Buy', 'Sell', 'NodeSubscribed']);

const rawProjectEvents = computed(() => {
  const p = project.value;
  if (!p) return [];

  return timeline.value
    .filter((item) => item.projId === p.id)
    .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
});

const projectEvents = computed(() =>
  rawProjectEvents.value.map((item) => localizeTimelineItem(item)),
);

function mapHistoryEventToTransaction(event: RuntimeEvent): TxHistory | null {
  const p = project.value;
  if (!p || !TRADE_DESK_EVENT_TYPES.has(event.eventType)) return null;

  const txType =
    event.eventType === 'Sell' ? 'sell' : event.eventType === 'NodeSubscribed' ? 'node_buy' : 'buy';
  const stableSymbol = store.stableTokenSymbol;
  const fallbackUnitPrice =
    event.eventType === 'NodeSubscribed' ? resolveNodeTokenUnitPrice(p) : p.currentPrice || 0;
  const price = formatTradeUnitPrice(
    resolveTradeUnitPrice({
      price: event.price,
      amountStable: event.amountStable,
      amountToken: event.amountToken,
      fallback: fallbackUnitPrice,
    }),
    stableSymbol,
  );

  const timeDate = new Date(event.blockTime);
  const timestamp = Number.isNaN(timeDate.getTime())
    ? event.blockTime
    : timeDate.toLocaleString(lang.value === 'zh' ? 'zh-CN' : 'en-GB', {
        month: lang.value === 'zh' ? '2-digit' : 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });

  return {
    id: `${event.txHash}-${event.eventType}-${event.blockNumber}`,
    type: txType,
    projectSymbol: p.symbol,
    amount: event.amountToken || '0',
    valueUsd: event.amountStable || '0',
    userAddress: event.actorAddress ? formatAddress(event.actorAddress) : '-',
    status: 'success',
    timestamp,
    txHash: event.txHash || '',
    price,
  };
}

function mapEventToTransaction(event: (typeof rawProjectEvents.value)[number]): TxHistory | null {
  const p = project.value;
  if (!p || !TX_EVENT_TYPES.has(event.type)) return null;

  const typeMap: Record<string, TxHistory['type']> = {
    Buy: 'buy',
    Sell: 'sell',
    NodeSubscribed: 'node_buy',
    PledgeCreated: 'pledge',
    Unpledged: 'unpledge',
  };
  const txType = typeMap[event.type];
  if (!txType) return null;

  const stableSymbol = store.stableTokenSymbol;
  const localized = localizeTimelineItem(event);
  const isPledgeEvent = txType === 'pledge' || txType === 'unpledge';

  let amount = event.amountToken || '0';
  let valueUsd = event.amountStable || '0';

  const fallbackUnitPrice =
    event.type === 'NodeSubscribed' ? resolveNodeTokenUnitPrice(p) : p.currentPrice || 0;
  const price = isPledgeEvent
    ? '-'
    : formatTradeUnitPrice(
        resolveTradeUnitPrice({
          price: event.price,
          amountStable: event.amountStable,
          amountToken: event.amountToken,
          fallback: fallbackUnitPrice,
        }),
        stableSymbol,
      );

  return {
    id: event.id,
    type: txType,
    projectSymbol: p.symbol,
    amount,
    valueUsd,
    userAddress: event.actorAddress ? formatAddress(event.actorAddress) : '-',
    status: 'success',
    timestamp: localized.time,
    txHash: event.txHash || event.id.split('-')[0] || '',
    price,
    summary: isPledgeEvent ? localized.msg || event.msg : undefined,
  };
}

const projectTransactions = computed(() => {
  if (!project.value) return [];

  if (projectTradeHistoryLoaded.value || projectTradeHistoryLoading.value) {
    return projectTradeEvents.value
      .map((item) => mapHistoryEventToTransaction(item))
      .filter((item): item is TxHistory => item !== null);
  }

  // history 尚未返回时，短暂回退 runtime recentEvents
  return rawProjectEvents.value
    .map((item) => mapEventToTransaction(item))
    .filter(
      (item): item is TxHistory =>
        item !== null && (item.type === 'buy' || item.type === 'sell' || item.type === 'node_buy'),
    );
});

function resetProjectTradePagination() {
  projectTradePagination.value = {
    page: 1,
    pageSize: HISTORY_PAGE_SIZE,
    total: 0,
    totalPages: 0,
    hasPreviousPage: false,
    hasNextPage: false,
  };
}

async function loadProjectTradeHistory(projectAddress: string, page = 1) {
  if (!projectAddress) {
    projectTradeEvents.value = [];
    projectTradeHistoryLoaded.value = false;
    resetProjectTradePagination();
    return;
  }

  projectTradeHistoryLoading.value = true;
  try {
    const res = await fetchProjectHistory(projectAddress, {
      page,
      pageSize: HISTORY_PAGE_SIZE,
      type: 'Buy,Sell,NodeSubscribed',
    });
    const meta = normalizePageMeta(res, page, HISTORY_PAGE_SIZE);

    projectTradeEvents.value = res.items || [];
    projectTradePagination.value = {
      page: meta.page,
      pageSize: meta.pageSize,
      total: meta.total,
      totalPages: meta.totalPages,
      hasPreviousPage: meta.hasPreviousPage,
      hasNextPage: meta.hasNextPage,
    };
    projectTradeHistoryLoaded.value = true;
  } catch (error) {
    console.error('Failed to load project trade history', error);
    projectTradeEvents.value = [];
    projectTradeHistoryLoaded.value = true;
    resetProjectTradePagination();
  } finally {
    projectTradeHistoryLoading.value = false;
  }
}

function handleProjectTradePageChange(nextPage: number) {
  const projectId = project.value?.id;
  if (!projectId || nextPage === projectTradePagination.value.page) return;
  void loadProjectTradeHistory(projectId, nextPage);
}

const currentSupplyPercentage = computed(() => {
  const p = project.value;
  if (!p) return 0;

  const nodesFullySold = p.totalNodes > 0 && p.soldNodes >= p.totalNodes;

  if (p.status === 'node_sale') {
    if (p.totalNodes > 0) {
      return Math.min(100, (p.soldNodes / p.totalNodes) * 100);
    }
    return p.nodeProgressPct ?? 0;
  }

  // 售罄后同一笔交易会 finalize 进入 trading；metrics.supply 可能短暂仍为 0。
  // 此时若节点已全部认购，进度应保持 100%，避免突然掉回 0%。
  if (nodesFullySold && (!p.supply || p.supply <= 0)) {
    return 100;
  }

  return p.maxSupply > 0 ? Math.min(100, (p.supply / p.maxSupply) * 100) : 0;
});

const tabs = computed(() => {
  const items: Array<{ id: ActiveTab; label: string }> = [
    { id: 'swap', label: t('launchpad.detail.tabs.swap') },
    { id: 'node', label: t('launchpad.detail.tabs.node') },
    { id: 'pledge', label: t('launchpad.detail.tabs.pledge') },
    { id: 'capsule', label: t('launchpad.detail.tabs.lp') },
    { id: 'earnings', label: t('launchpad.detail.tabs.earnings') },
  ];

  // if (project.value?.status === 'curve_trading' || project.value?.status === 'graduated') {
  //   items.push({ id: 'governance', label: t('launchpad.detail.tabs.governance') });
  // }

  // items.push({ id: 'events', label: t('launchpad.detail.tabs.events') });
  return items;
});

const canGovern = computed(
  () =>
    project.value?.lifecycleState === 'trading' || project.value?.lifecycleState === 'graduated',
);

const graduationPhase = computed(
  () => project.value?.lifecycleState || project.value?.status || '',
);
const graduationFeatureEnabled = computed(() => store.graduationEnabled);

const canCurveSwap = computed(() => project.value?.lifecycleState === 'trading');
const canCurveBuy = canCurveSwap;
const canCurveSell = canCurveSwap;
const canPledge = canCurveSwap;
const canClaimNodeEarnings = computed(() => {
  const lifecycle = project.value?.lifecycleState;
  const status = project.value?.status;
  if (lifecycle === 'node_sale' || status === 'node_sale') return false;
  if (lifecycle === 'launch_failed') return false;
  return true;
});

const swapLockedReason = computed(() => {
  const state = project.value?.lifecycleState;
  if (
    state === 'node_sale' ||
    state === 'launch_failed' ||
    state === 'graduating' ||
    state === 'graduated'
  ) {
    return state;
  }
  return '';
});

const graduationReadyAt = computed(() => {
  const p = project.value;
  if (p?.graduationExecuteAt) return p.graduationExecuteAt;
  if (!p?.graduationAnnounceTime) return null;
  return p.graduationAnnounceTime + (p.graduationNotice || p.graduationAnnounceDelay || 0);
});

const graduationReadyAtText = computed(() => {
  if (!graduationReadyAt.value) return '-';
  return new Date(graduationReadyAt.value * 1000).toLocaleString();
});

const isProjectIssuer = computed(() => {
  const issuer = project.value?.creatorAddress;
  const wallet = store.walletAddress;
  if (!issuer || !wallet) return false;
  return issuer.toLowerCase() === wallet.toLowerCase();
});
const canTriggerGraduation = computed(
  () =>
    graduationFeatureEnabled.value && graduationPhase.value === 'trading' && isProjectIssuer.value,
);
const canExecuteGraduation = computed(
  () => graduationFeatureEnabled.value && graduationPhase.value === 'graduating',
);
const canCancelGraduation = computed(
  () =>
    graduationFeatureEnabled.value &&
    graduationPhase.value === 'graduating' &&
    isProjectIssuer.value,
);
const collectPreview = computed(() => projectPool.value?.collectPreview || null);
const canCollectGraduationFees = computed(() => {
  if (!graduationFeatureEnabled.value) return false;
  if (graduationPhase.value !== 'graduated') return false;
  const preview = collectPreview.value;
  if (!preview) return false;
  return preview.dataSource === 'chain_eth_call' && preview.canCollect === true;
});
const collectUnavailableReason = computed(() => {
  if (graduationPhase.value !== 'graduated') return '';
  const preview = collectPreview.value;
  if (!preview) {
    return t('launchpad.detail.graduation.messages.refreshForPreview');
  }
  if (preview.unavailableReason) return preview.unavailableReason;
  if (preview.dataSource === 'unavailable') {
    return t('launchpad.detail.graduation.messages.previewUnavailable');
  }
  if (!preview.canCollect) {
    return t('launchpad.detail.graduation.messages.noClaimableFees');
  }
  return '';
});
const isNodeSaleExpired = computed(() => {
  const deadline = project.value?.nodeSaleDeadline;
  if (!deadline || deadline <= 0) return false;
  return Math.floor(Date.now() / 1000) > deadline;
});
const canMarkLaunchFailed = computed(() => {
  const p = project.value;
  if (!p || p.lifecycleState !== 'node_sale') return false;
  if (!isNodeSaleExpired.value) return false;
  return p.soldNodes < p.totalNodes;
});
const nodeSaleDeadlineText = computed(() => {
  const deadline = project.value?.nodeSaleDeadline;
  if (!deadline || deadline <= 0) return '';
  return new Date(deadline * 1000).toLocaleString();
});
const canClaimRefund = computed(() => graduationPhase.value === 'launch_failed');

/** app.uniswap.org/explore/pools 使用链名 slug，而非 chainId */
const UNISWAP_POOL_CHAIN_SLUGS: Record<number, string> = {
  1: 'ethereum',
  10: 'optimism',
  56: 'bnb',
  137: 'polygon',
  8453: 'base',
  42161: 'arbitrum',
  11155111: 'ethereum_sepolia',
};

const graduatedSwapPoolId = computed(
  () => project.value?.graduatedPoolId || infinityPosition.value?.poolId || '',
);
const graduatedSwapHook = computed(
  () =>
    project.value?.graduationHookOrLock ||
    projectPool.value?.graduationHookOrLock ||
    store.publicConfig?.uniswapV4Hook ||
    '',
);

const uniswapTradeUrl = computed(() => {
  const poolId = graduatedSwapPoolId.value;
  if (!poolId) return '';

  const chainId = store.publicConfig?.chainId ?? web3Config.chainId;
  const chainSlug = UNISWAP_POOL_CHAIN_SLUGS[chainId];
  if (!chainSlug) return '';

  return `https://app.uniswap.org/explore/pools/${chainSlug}/${poolId}`;
});

const showUniswapTradeLink = computed(
  () => graduationPhase.value === 'graduated' && !!uniswapTradeUrl.value,
);

async function handleGraduatedSwapComplete() {
  const projectId = project.value?.id;
  if (!projectId) return;
  // 毕业后 DEX 成交以链上余额为准；refreshTokenBalance 会同步 position 缓存
  await Promise.all([store.refreshWalletBalances(), store.refreshTokenBalance(projectId)]);
}

async function loadProjectGovernance() {
  const p = project.value;
  if (!p?.id || !canGovern.value) return;

  governanceLoading.value = true;
  try {
    await store.loadGovernanceSummary(p.id);
  } catch (error: any) {
    message.error(
      error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.graduation.messages.loadGovernanceFailed'),
    );
  } finally {
    governanceLoading.value = false;
  }
}

async function loadProjectPool() {
  const p = project.value;
  if (!p?.id) return;

  poolLoading.value = true;
  try {
    await store.loadProjectPool(p.id);
  } catch (error: any) {
    message.error(
      error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.graduation.messages.loadPoolFailed'),
    );
  } finally {
    poolLoading.value = false;
  }
}

function formatPoolTime(value?: string | number | null) {
  if (value === undefined || value === null || value === '') return '-';
  const asNumber = Number(value);
  if (Number.isFinite(asNumber) && asNumber > 0) {
    const ms = asNumber < 1e12 ? asNumber * 1000 : asNumber;
    return new Date(ms).toLocaleString();
  }
  const parsed = Date.parse(String(value));
  if (Number.isFinite(parsed)) return new Date(parsed).toLocaleString();
  return String(value);
}

/** 毕业公告价可能是链上最小单位整数（如 1001），需与头部价统一为可读小数 */
function formatAnnouncementGraduationPrice(raw?: string | null) {
  return formatStablePriceDisplay(raw, store.stableTokenSymbol, {
    stableDecimals: store.publicConfig?.stableTokenDecimals ?? 6,
    referencePrice: project.value?.currentPrice,
  });
}

async function handleGraduationAction(
  action:
    | 'trigger_graduation'
    | 'cancel_graduation'
    | 'execute_graduation'
    | 'collect_and_distribute',
) {
  const p = project.value;
  if (!p) return;

  if (!walletConnected.value) {
    message.warning(t('launchpad.detail.swap.messages.connectWallet'));
    return;
  }

  if (
    (action === 'trigger_graduation' || action === 'cancel_graduation') &&
    !isProjectIssuer.value
  ) {
    message.warning(t('launchpad.detail.graduation.issuerOnly'));
    return;
  }

  if (action === 'collect_and_distribute') {
    try {
      await loadProjectPool();
    } catch {
      // loadProjectPool 内部已提示
    }
    if (!canCollectGraduationFees.value) {
      message.warning(
        collectUnavailableReason.value || t('launchpad.detail.graduation.messages.noClaimableFees'),
      );
      return;
    }
  }

  graduationLoading.value = true;
  graduationStatus.value = t('launchpad.detail.graduation.messages.awaitingSignature');

  try {
    const txHash = await store.executeProjectAction(p.id, action);
    if (action === 'collect_and_distribute') {
      await loadProjectPool();
      let distributed = false;
      try {
        const status = await fetchTxStatus(txHash);
        distributed = (status.events || []).some((event) => event.eventName === 'LPFeeDistributed');
      } catch {
        distributed = false;
      }
      if (distributed) {
        showSuccess(t('launchpad.detail.graduation.messages.feesDistributed'));
      } else {
        message.warning(t('launchpad.detail.graduation.messages.noDistributeEvent'));
      }
      return;
    }

    const successMap = {
      trigger_graduation: t('launchpad.detail.graduation.messages.announceSuccess'),
      cancel_graduation: t('launchpad.detail.graduation.messages.cancelSuccess'),
      execute_graduation: t('launchpad.detail.graduation.messages.executeSuccess'),
    };
    showSuccess(successMap[action]);
  } catch (error: any) {
    const code = error?.code ?? error?.response?.data?.code;
    if (action === 'collect_and_distribute' && code === 20013) {
      await loadProjectPool();
      message.warning(t('launchpad.detail.graduation.messages.noClaimableFees'));
      return;
    }
    message.error(
      error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.graduation.messages.actionFailed'),
    );
  } finally {
    graduationLoading.value = false;
  }
}

function goBack() {
  router.back();
}

async function handleCopy(id: string, text: string) {
  await copy(text);
  copiedId.value = id;
  setTimeout(() => {
    copiedId.value = null;
  }, 2000);
}

function txExplorerUrl(txHash?: string) {
  if (!txHash) return '';

  const explorerUrl = store.publicConfig?.explorerUrl || web3Config.explorerUrl;
  return `${explorerUrl.replace(/\/$/, '')}/tx/${txHash}`;
}

function openTxExplorer(txHash?: string) {
  const url = txExplorerUrl(txHash);
  if (!url) return;

  window.open(url, '_blank', 'noopener,noreferrer');
}

function showSuccess(msg: string) {
  successMsg.value = msg;
  setTimeout(() => {
    successMsg.value = '';
  }, 5000);
}

async function handleSwap() {
  const p = project.value;
  if (!p) return;

  if (!walletConnected.value) {
    message.warning(t('launchpad.detail.swap.messages.connectWallet'));
    return;
  }

  if (swapAmount.value <= 0) {
    message.warning(t('launchpad.detail.swap.messages.invalidQuantity'));
    return;
  }

  if (swapType.value === 'buy' && !canCurveBuy.value) {
    message.warning(t('launchpad.detail.swap.messages.curveBuyUnavailable'));
    return;
  }

  if (swapType.value === 'sell' && !canCurveSell.value) {
    message.warning(t('launchpad.detail.swap.messages.curveSellUnavailable'));
    return;
  }

  if (swapType.value === 'sell') {
    const tokenBalance = freePledgeBalance.value;
    if (tokenBalance <= 0) {
      message.warning(t('launchpad.detail.swap.messages.noTokenToSell', { symbol: p.symbol }));
      return;
    }
    if (swapAmount.value > tokenBalance) {
      message.warning(
        t('launchpad.detail.swap.messages.sellExceedsBalance', {
          balance: tokenBalance,
          symbol: p.symbol,
        }),
      );
      return;
    }
  }

  swapLoading.value = true;
  swapStatus.value = t('launchpad.detail.swap.messages.preparing');

  try {
    if (swapType.value === 'buy') {
      const amount = String(swapAmount.value);
      let quote = buyQuote.value;
      if (!quote) {
        quote = {
          cashIn: amount,
          tokenOut: (await store.quoteBuy(p.id, amount)).tokenOut,
        };
      }
      const minTokenOut = applySlippage(quote.tokenOut, 100);

      swapStatus.value = t('launchpad.detail.swap.messages.awaitingSignature');

      await store.executeProjectAction(p.id, 'buy', {
        cashIn: quote.cashIn,
        minTokenOut,
      });

      showSuccess(
        t('launchpad.detail.swap.messages.buySuccess', {
          tokenOut: quote.tokenOut,
          symbol: p.symbol,
        }),
      );
      void loadProjectTradeHistory(p.id, 1);
    } else {
      const amount = String(swapAmount.value);
      let quote = sellQuote.value;
      if (!quote) {
        quote = {
          cashOut: (await store.quoteSell(p.id, amount, undefined, { showError: false })).cashOut,
          tokenIn: amount,
        };
      }
      if (Number(quote.tokenIn) > freePledgeBalance.value) {
        message.warning(
          t('launchpad.detail.swap.messages.sellExceedsBalance', {
            balance: freePledgeBalance.value,
            symbol: p.symbol,
          }),
        );
        return;
      }
      const minCashOut = applySlippage(quote.cashOut, 100);

      swapStatus.value = t('launchpad.detail.swap.messages.awaitingSignature');

      await store.executeProjectAction(p.id, 'sell', {
        tokenIn: quote.tokenIn,
        minCashOut,
      });

      showSuccess(
        t('launchpad.detail.swap.messages.sellSuccess', {
          cashOut: quote.cashOut,
          stableSymbol: store.stableTokenSymbol,
        }),
      );
      void loadProjectTradeHistory(p.id, 1);
    }
  } catch (error: any) {
    message.error(
      error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.swap.messages.transactionFailed'),
    );
  } finally {
    swapLoading.value = false;
  }
}

async function handleNodePurchase() {
  const p = project.value;
  if (!p) return;

  if (!walletConnected.value) {
    message.warning(t('launchpad.detail.swap.messages.connectWallet'));
    return;
  }

  if (
    nodeInput.value <= 0 ||
    !Number.isInteger(nodeInput.value) ||
    nodeInput.value > maxNodePurchaseAmount.value
  ) {
    message.warning(t('launchpad.detail.node.messages.invalidNodeAmount'));
    return;
  }

  const avail = remainingNodesGlobal.value;
  if (nodeInput.value > avail) {
    message.warning(t('launchpad.detail.node.messages.nodesRemain', { avail }));
    return;
  }

  if (nodeInput.value > remainingNodesPerAddress.value) {
    message.warning(
      t('launchpad.detail.node.messages.perAddressRemain', {
        remain: remainingNodesPerAddress.value,
        cap: maxNodesPerAddress.value,
        owned: ownedNodesByAddress.value,
      }),
    );
    return;
  }

  const cost = nodeInput.value * p.nodePrice;
  if (!hasAltToken.value && walletBalance.value.usdt < cost) {
    message.warning(
      t('launchpad.detail.node.messages.insufficientStable', {
        stableSymbol: store.stableTokenSymbol,
        cost,
        balance: walletBalance.value.usdt,
      }),
    );
    return;
  }

  nodePurchaseLoading.value = true;
  nodePurchaseStatus.value = t('launchpad.detail.node.messages.preparing');

  try {
    nodePurchaseStatus.value = t('launchpad.detail.node.messages.purchaseAwaitingSignature');

    const prevSold = p.soldNodes;
    const purchased = nodeInput.value;

    await store.executeProjectAction(p.id, 'subscribe_node', {
      nodeAmount: purchased,
    });
    await loadProjectTradeHistory(p.id, 1);

    // Indexer / metrics may lag after the tx is confirmed — keep UI in sync.
    const refreshed = store.getProjectById(p.id);
    if (refreshed) {
      const soldNodes = Math.min(
        refreshed.totalNodes,
        Math.max(refreshed.soldNodes, prevSold + purchased),
      );
      if (soldNodes !== refreshed.soldNodes) {
        store.updateProject({
          ...refreshed,
          soldNodes,
          nodeProgressPct:
            refreshed.totalNodes > 0
              ? (soldNodes / refreshed.totalNodes) * 100
              : refreshed.nodeProgressPct,
        });
      }
    }

    showSuccess(t('launchpad.detail.node.messages.subscribeSuccess', { count: purchased }));
  } catch (error: any) {
    message.error(
      error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.node.messages.subscribeFailed'),
    );
  } finally {
    nodePurchaseLoading.value = false;
  }
}

async function handleNodeLifecycleAction(
  action: 'mark_launch_failed' | 'claim_refund' | 'claim_alt_token',
) {
  const p = project.value;
  if (!p) return;

  if (!walletConnected.value) {
    message.warning(t('launchpad.detail.swap.messages.connectWallet'));
    return;
  }

  if (action === 'mark_launch_failed' && !canMarkLaunchFailed.value) {
    const p = project.value;
    if (p && p.lifecycleState === 'node_sale' && !isNodeSaleExpired.value) {
      message.warning(
        t('launchpad.detail.node.messages.saleNotEnded', {
          deadlineSuffix: nodeSaleDeadlineText.value ? ` (${nodeSaleDeadlineText.value})` : '',
        }),
      );
      return;
    }
    if (p && p.soldNodes >= p.totalNodes) {
      message.warning(t('launchpad.detail.node.messages.allNodesSold'));
      return;
    }
    message.warning(t('launchpad.detail.node.messages.markFailedUnavailable'));
    return;
  }

  nodeActionLoading.value = true;
  nodeActionStatus.value = t('launchpad.detail.node.messages.actionAwaitingSignature');

  try {
    await store.executeProjectAction(p.id, action);
    const successMap = {
      mark_launch_failed: t('launchpad.detail.node.messages.launchMarkedFailed'),
      claim_refund: t('launchpad.detail.node.messages.stableRefundSubmitted', {
        stableSymbol: store.stableTokenSymbol,
      }),
      claim_alt_token: t('launchpad.detail.node.messages.attachedAssetSubmitted'),
    };
    showSuccess(successMap[action]);
  } catch (error: any) {
    message.error(
      error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.node.messages.actionFailed'),
    );
  } finally {
    nodeActionLoading.value = false;
  }
}

async function handleNodeEarningsClaim(action: NodeEarningsAction) {
  const p = project.value;
  if (!p) return;

  if (!walletConnected.value) {
    message.warning(t('launchpad.detail.swap.messages.connectWallet'));
    return;
  }

  if (!canClaimNodeEarnings.value) {
    message.warning(t('launchpad.detail.earnings.locked.default.title'));
    return;
  }

  const claimableMap: Record<NodeEarningsAction, number> = {
    claim_fees: claimableFeeStable.value,
    claim_taxes: claimableTaxStable.value,
    claim_unlocked: claimableUnlockedToken.value,
    claim_alt_token: claimableAltToken.value,
  };
  if (claimableMap[action] <= 0) {
    message.warning(t('launchpad.detail.earnings.messages.nothingToClaim'));
    return;
  }

  earningsActionLoading.value = action;
  earningsActionStatus.value = t('launchpad.detail.earnings.messages.awaitingSignature');

  try {
    await store.executeProjectAction(p.id, action);
    const successMap: Record<NodeEarningsAction, string> = {
      claim_fees: t('launchpad.detail.earnings.messages.feesClaimed', {
        stableSymbol: store.stableTokenSymbol,
      }),
      claim_taxes: t('launchpad.detail.earnings.messages.taxesClaimed', {
        stableSymbol: store.stableTokenSymbol,
      }),
      claim_unlocked: t('launchpad.detail.earnings.messages.unlockedClaimed', {
        symbol: p.symbol,
      }),
      claim_alt_token: t('launchpad.detail.earnings.messages.altTokenClaimed'),
    };
    showSuccess(successMap[action]);
  } catch (error: any) {
    message.error(
      error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.earnings.messages.actionFailed'),
    );
  } finally {
    earningsActionLoading.value = null;
    earningsActionStatus.value = '';
  }
}

function applyLockNodeAmount(kind: 'min' | 'max') {
  if (kind === 'min') {
    lockNodeInput.value = nodeTokenUnitAmount.value || 0;
    return;
  }
  lockNodeInput.value = freePledgeBalance.value || 0;
}

async function handleLockNode() {
  const p = project.value;
  if (!p) return;

  if (!walletConnected.value) {
    message.warning(t('launchpad.detail.swap.messages.connectWallet'));
    return;
  }

  if (!canClaimNodeEarnings.value) {
    message.warning(t('launchpad.detail.earnings.locked.default.title'));
    return;
  }

  if (hasActiveNodeIdentity.value) {
    message.warning(t('launchpad.detail.earnings.lockNode.activeDesc'));
    return;
  }

  if (needsClaimAltBeforeLock.value) {
    message.warning(t('launchpad.detail.earnings.lockNode.claimAltFirst'));
    return;
  }

  const min = nodeTokenUnitAmount.value;
  const amount = Number(lockNodeInput.value);
  const balance = freePledgeBalance.value;
  if (!(min > 0) || !(amount >= min) || amount > balance) {
    message.warning(
      t('launchpad.detail.earnings.messages.invalidLockAmount', {
        min: formatClaimAmount(min),
        symbol: p.symbol,
      }),
    );
    return;
  }

  lockNodeLoading.value = true;
  lockNodeStatus.value = t('launchpad.detail.earnings.messages.lockAwaitingSignature');

  try {
    await store.executeProjectAction(p.id, 'lock_node', {
      tokenAmount: String(amount),
    });
    showSuccess(
      t('launchpad.detail.earnings.messages.lockSuccess', {
        amount: formatClaimAmount(amount),
        symbol: p.symbol,
      }),
    );
  } catch (error: any) {
    message.error(
      error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.earnings.messages.lockFailed'),
    );
  } finally {
    lockNodeLoading.value = false;
    lockNodeStatus.value = '';
  }
}

function applyRecommendedBuyToken(kind: 'min' | 'max') {
  const range = pledgeBuyRange.value;
  if (!range?.rangeAvailable) return;
  if (kind === 'min') {
    buyTokenInput.value = Number(range.recommendedBuyToken || range.minBuyToken) || 0;
    return;
  }
  buyTokenInput.value = Number(range.effectiveMaxBuyToken || range.maxBuyToken) || 0;
}

async function handlePledgeLock() {
  const p = project.value;
  if (!p) return;

  if (!walletConnected.value) {
    message.warning(t('launchpad.detail.swap.messages.connectWallet'));
    return;
  }

  if (pledgeInput.value <= 0 || buyTokenInput.value <= 0) {
    message.warning(t('launchpad.detail.pledge.messages.enterBothAmounts'));
    return;
  }

  if (!pledgeBuyRange.value?.rangeAvailable) {
    message.warning(pledgeRangeError.value || t('launchpad.detail.pledge.messages.noValidRange'));
    return;
  }

  const min = Number(pledgeBuyRange.value.minBuyToken);
  const max = Number(pledgeBuyRange.value.effectiveMaxBuyToken || pledgeBuyRange.value.maxBuyToken);
  if (buyTokenInput.value < min || buyTokenInput.value > max) {
    message.warning(
      t('launchpad.detail.pledge.messages.buyAmountOutOfRange', {
        min: formatPledgeRangeNum(min),
        max: formatPledgeRangeNum(max),
      }),
    );
    return;
  }

  if (pledgeInput.value > buyTokenInput.value) {
    message.warning(t('launchpad.detail.pledge.messages.pledgeExceedsBuy'));
    return;
  }

  if (!canPledge.value) {
    message.warning(t('launchpad.detail.pledge.messages.tradingNotStarted'));
    return;
  }

  pledgeLockLoading.value = true;
  pledgeLockStatus.value = t('launchpad.detail.pledge.messages.preparing');

  try {
    pledgeLockStatus.value = t('launchpad.detail.pledge.messages.awaitingSignature');

    const pledgeToken = String(pledgeInput.value);
    const buyToken = String(buyTokenInput.value);
    const preview = await previewPledge(p.id, pledgeToken, buyToken, { showError: false });

    if (Number(preview.selfPayPct) < 20) {
      message.warning(
        t('launchpad.detail.pledge.messages.selfPayTooLow', { ratio: preview.selfPayPct }),
      );
      return;
    }

    const maxUserPay = (
      applySlippageCeiling as (value: string, bps: number, decimals: number) => string
    )(preview.userPayStable, 100, store.publicConfig?.stableTokenDecimals ?? 6);

    await store.executeProjectAction(p.id, 'pledge_buy', {
      pledgeToken,
      buyToken,
      maxUserPay,
    });

    showSuccess(
      t('launchpad.detail.pledge.messages.submitSuccess', {
        pledge: pledgeInput.value,
        buy: buyTokenInput.value,
        symbol: p.symbol,
      }),
    );
  } catch (error: any) {
    message.error(
      resolvePledgePreviewError(error, lang.value) ||
        error?.response?.data?.message ||
        error?.message ||
        t('launchpad.detail.pledge.messages.pledgeFailed'),
    );
  } finally {
    pledgeLockLoading.value = false;
  }
}

function statusLabel(status: string) {
  if (status === 'node_sale') return t('launchpad.list.status.nodeSale');
  if (status === 'curve_trading' || status === 'trading') return t('launchpad.list.status.curve');
  if (status === 'graduating') return t('launchpad.list.status.graduating');
  if (status === 'graduated') return t('launchpad.list.status.graduated');
  if (status === 'launch_failed') return t('launchpad.list.status.launchFailed');
  if (status === 'upcoming') return t('launchpad.list.status.upcoming');
  return status.replace(/_/g, ' ');
}

function txDirection(tx: TxHistory) {
  const isBuy = tx.type === 'buy';
  const isSell = tx.type === 'sell';
  const isNode = tx.type === 'node_buy' || tx.type === 'node';
  const isUnpledge = tx.type === 'unpledge';

  if (isBuy) {
    return {
      label: t('launchpad.detail.txDesk.directions.buy'),
      class: theme.value.isLight
        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
        : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
    };
  }
  if (isSell) {
    return {
      label: t('launchpad.detail.txDesk.directions.sell'),
      class: theme.value.isLight
        ? 'bg-rose-50 border-rose-250 text-rose-800'
        : 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
    };
  }
  if (isNode) {
    return {
      label: t('launchpad.detail.txDesk.directions.nodeBuy'),
      class: theme.value.isLight
        ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
        : 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
    };
  }
  if (isUnpledge) {
    return {
      label: t('launchpad.detail.txDesk.directions.unpledge'),
      class: theme.value.isLight
        ? 'bg-rose-50 border-rose-250 text-rose-800'
        : 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
    };
  }
  return {
    label: t('launchpad.detail.txDesk.directions.pledge'),
    class: theme.value.isLight
      ? 'bg-amber-50 border-amber-250 text-amber-805'
      : 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
  };
}

function txPrice(tx: TxHistory) {
  return tx.price || '-';
}

function formatTxAmount(value: string | number) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toFixed(4);
}

function txTokenSign(tx: TxHistory) {
  return getTxAmountSign(tx.type, 'token');
}

function txStableSign(tx: TxHistory) {
  return getTxAmountSign(tx.type, 'stable');
}

function isPledgeTxRow(tx: TxHistory) {
  return tx.type === 'pledge' || tx.type === 'unpledge';
}

function eventTypeBadge(type: string) {
  const badgeMap: Record<string, string> = {
    ProjectCreated: 'launchpad.detail.events.badges.create',
    NodeSubscribed: 'launchpad.detail.events.badges.node',
    Buy: 'launchpad.detail.events.badges.buy',
    Sell: 'launchpad.detail.events.badges.sell',
    TradingStarted: 'launchpad.detail.events.badges.open',
    GraduationAnnounced: 'launchpad.detail.events.badges.notice',
    GraduationExecuted: 'launchpad.detail.events.badges.grad',
    LPFeeDistributed: 'launchpad.detail.events.badges.fees',
  };
  if (badgeMap[type]) return t(badgeMap[type]);
  return type
    .replace(/([A-Z])/g, ' $1')
    .trim()
    .slice(0, 8)
    .toUpperCase();
}
</script>

<template>
  <div v-if="detailLoading" class="py-20 text-center font-mono text-slate-500">
    <Loader2 class="mx-auto mb-3 h-6 w-6 animate-spin" />
    {{ t('launchpad.detail.loading') }}
  </div>

  <div v-else-if="project" class="animate-fade-in space-y-8 py-0 text-left">
    <button
      type="button"
      class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-4 py-2 font-mono text-xs transition-all"
      :class="
        theme.isLight
          ? 'border-slate-205 bg-slate-100 text-slate-700 shadow-xs hover:bg-slate-200 hover:text-slate-900'
          : 'text-slate-350 border-white/5 bg-white/5 hover:bg-white/10 hover:text-white'
      "
      @click="goBack"
    >
      <ArrowLeft class="h-3.5 w-3.5" />
      <span>{{ t('launchpad.detail.backToBoard') }}</span>
    </button>

    <div
      v-if="store.protocolMismatch"
      class="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 font-mono text-sm text-red-400"
      role="alert"
    >
      {{ store.protocolMismatchReason || t('launchpad.create.messages.protocolMismatch') }}
    </div>

    <div
      class="relative mt-4 overflow-hidden rounded-3xl border bg-gradient-to-b p-6 transition-all duration-300 sm:p-10"
      :class="
        theme.isLight
          ? 'border-slate-200/90 from-slate-50 to-white text-slate-950 shadow-xs'
          : 'border-white/10 from-white/[0.03] to-transparent text-white'
      "
    >
      <div
        class="pointer-events-none absolute inset-0 opacity-40"
        :style="{ background: project.radialBg }"
      />

      <div class="relative z-10 grid grid-cols-1 items-center gap-8 font-sans lg:grid-cols-12">
        <div class="space-y-4 lg:col-span-8">
          <div class="flex flex-wrap items-center gap-3">
            <span
              class="rounded px-2.5 py-1 font-mono text-[12px] font-bold uppercase"
              :class="{
                'border-sky-450/20 border bg-sky-500/10 text-sky-400':
                  project.status === 'graduated',
                'border-emerald-450/20 border bg-emerald-500/10 text-emerald-400':
                  project.status === 'curve_trading',
                'border-amber-450/20 border bg-amber-500/10 text-amber-400':
                  project.status === 'node_sale',
                'bg-slate-800 text-slate-400': ![
                  'graduated',
                  'curve_trading',
                  'node_sale',
                ].includes(project.status),
              }"
            >
              {{ statusLabel(project.status) }}
            </span>
            <span
              class="font-mono text-xs"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.detail.overview.creatorAddress') }}:
              {{ formatAddress(project.creatorAddress) }}
            </span>
          </div>

          <div class="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <img
              v-if="project.brandImage"
              :src="project.brandImage"
              :alt="`${project.name} Logo`"
              referrerpolicy="no-referrer"
              class="h-16 w-16 shrink-0 rounded-2xl border object-cover shadow-lg sm:h-20 sm:w-20"
              :class="theme.isLight ? 'border-slate-200' : 'border-white/15'"
            />
            <div
              v-else
              class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border font-mono text-2xl font-bold sm:h-20 sm:w-20"
              :class="[
                theme.isLight ? 'border-slate-200 bg-slate-100' : 'border-white/10 bg-white/5',
                project.textColor,
              ]"
            >
              {{ project.symbol.slice(0, 2).toUpperCase() }}
            </div>
            <div class="space-y-1">
              <h2
                class="!mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xl font-semibold tracking-tight sm:text-4xl"
                :class="theme.isLight ? 'font-extrabold text-slate-900' : 'text-white'"
              >
                <span>{{ project.name }}</span>
                <span class="font-mono text-xl sm:text-3xl" :class="project.textColor">
                  ({{ project.symbol }})
                </span>
              </h2>
              <button
                type="button"
                class="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 font-mono text-xs transition-all"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-white/80 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                "
                :title="project.id"
                @click="handleCopy('token-address', project.id)"
              >
                <span>{{ t('launchpad.detail.overview.tokenAddress') }}</span>
                <span class="select-all">{{ formatAddress(project.id) }}</span>
                <Check v-if="copiedId === 'token-address'" class="h-3.5 w-3.5 text-emerald-500" />
                <Copy v-else class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <p
            class="max-w-3xl text-sm leading-relaxed"
            :class="theme.isLight ? 'text-slate-705 font-medium' : 'text-slate-300'"
          >
            {{ project.details }}
          </p>

          <div v-if="project.twitter || project.telegram" class="flex flex-wrap items-center gap-3">
            <a
              v-if="project.twitter"
              :href="project.twitter"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
              :class="
                theme.isLight
                  ? 'text-slate-600 hover:text-sky-600'
                  : 'text-slate-400 hover:text-sky-300'
              "
            >
              <ArrowUpRight class="h-3.5 w-3.5" />
              {{ t('launchpad.detail.overview.twitter') }}
            </a>
            <a
              v-if="project.telegram"
              :href="project.telegram"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 font-mono text-xs transition-colors"
              :class="
                theme.isLight
                  ? 'text-slate-600 hover:text-sky-600'
                  : 'text-slate-400 hover:text-sky-300'
              "
            >
              <ArrowUpRight class="h-3.5 w-3.5" />
              {{ t('launchpad.detail.overview.telegram') }}
            </a>
          </div>
        </div>

        <div
          class="space-y-3 rounded-2xl border p-4 font-mono text-xs transition-all duration-300 lg:col-span-4"
          :class="
            theme.isLight
              ? 'border-slate-200 bg-slate-50 text-slate-800'
              : 'border-white/5 bg-slate-950/40'
          "
        >
          <div
            class="flex items-center justify-between border-b pb-2"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
          >
            <span
              class="text-[13px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{
                project.status === 'node_sale'
                  ? t('launchpad.detail.overview.nodeLicensePrice')
                  : t('launchpad.detail.overview.totalMarketCap')
              }}
            </span>
            <span
              class="text-[14px] font-bold"
              :class="theme.isLight ? 'text-slate-950' : 'text-white'"
            >
              <template v-if="project.status === 'node_sale'">
                ${{ project.nodePrice.toFixed(2) }}
              </template>
              <template v-else>
                {{ formatUsdAmount(project.totalMarketCap || 0) }}
              </template>
            </span>
          </div>
          <template v-if="project.status !== 'node_sale'">
            <div
              class="flex items-center justify-between border-b pb-2"
              :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
            >
              <span
                class="text-[13px] uppercase"
                :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
              >
                {{ t('launchpad.detail.overview.circulatingMarketCap') }}
              </span>
              <span
                class="text-[14px] font-bold"
                :class="theme.isLight ? 'text-slate-950' : 'text-white'"
              >
                {{ formatUsdAmount(project.circulatingMarketCap || 0) }}
              </span>
            </div>
            <div
              class="flex items-center justify-between border-b pb-2"
              :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
            >
              <span
                class="text-[13px] uppercase"
                :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
              >
                {{ t('launchpad.detail.overview.lockedMarketCap') }}
              </span>
              <span
                class="text-[14px] font-bold"
                :class="theme.isLight ? 'text-slate-950' : 'text-white'"
              >
                {{ formatUsdAmount(project.lockedMarketCap || 0) }}
              </span>
            </div>
            <div
              class="flex items-center justify-between border-b pb-2"
              :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
            >
              <span
                class="text-[13px] uppercase"
                :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
              >
                {{ t('launchpad.detail.overview.circulatingMarketCapPct') }}
              </span>
              <span
                class="text-[14px] font-bold"
                :class="theme.isLight ? 'text-slate-950' : 'text-white'"
              >
                {{ formatMarketCapPct(project.circulatingMarketCapPct) }}
              </span>
            </div>
            <div
              class="flex items-center justify-between border-b pb-2"
              :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
            >
              <span
                class="text-[13px] uppercase"
                :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
              >
                {{ t('launchpad.detail.overview.lockedMarketCapPct') }}
              </span>
              <span
                class="text-[14px] font-bold"
                :class="theme.isLight ? 'text-slate-950' : 'text-white'"
              >
                {{ formatMarketCapPct(project.lockedMarketCapPct) }}
              </span>
            </div>
          </template>
          <div
            v-if="project.status === 'node_sale'"
            class="flex items-center justify-between border-b pb-2"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
          >
            <span
              class="flex items-center gap-1 text-[13px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              <!-- <Cpu class="h-3.5 w-3.5 text-amber-500" /> -->
              <span>{{ t('launchpad.detail.overview.nodeSaleProgress') }}</span>
            </span>
            <span
              :class="theme.isLight ? 'text-amber-700' : 'text-amber-300'"
              class="text-[14px] font-bold"
            >
              {{ project.soldNodes }} / {{ project.totalNodes }} ({{
                currentSupplyPercentage.toFixed(1)
              }}%)
            </span>
          </div>
          <div
            v-else
            class="flex items-center justify-between border-b pb-2"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
          >
            <span
              class="flex items-center gap-1 text-[13px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              <!-- <Shield class="h-3.5 w-3.5 text-emerald-500" /> -->
              <span>{{ t('launchpad.detail.overview.protectedFloorBacking') }}</span>
            </span>
            <span
              :class="theme.isLight ? 'text-emerald-700' : 'text-emerald-400'"
              class="text-[14px] font-bold"
            >
              ${{ project.floorPrice.toFixed(6) }}
            </span>
          </div>
          <div
            v-if="project.floorAllocationBps"
            class="flex items-center justify-between border-b pb-2"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
          >
            <span
              class="text-[13px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.detail.overview.floorAllocation') }}
            </span>
            <span
              class="text-[14px] font-bold"
              :class="theme.isLight ? 'text-slate-950' : 'text-white'"
            >
              {{ (project.floorAllocationBps / 100).toFixed(2) }}%
            </span>
          </div>
          <div
            v-if="project.ratchetThresholdBps"
            class="flex items-center justify-between border-b pb-2"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
          >
            <span
              class="text-[13px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.detail.overview.ratchetThreshold') }}
            </span>
            <span
              class="text-[14px] font-bold"
              :class="theme.isLight ? 'text-slate-950' : 'text-white'"
            >
              {{ (project.ratchetThresholdBps / 100).toFixed(2) }}%
            </span>
          </div>
          <div
            v-if="project.totalPledgeDebtStable"
            class="flex items-center justify-between border-b pb-2"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
          >
            <span
              class="text-[13px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.detail.overview.totalPledgeDebt') }}
            </span>
            <span
              class="text-[14px] font-bold"
              :class="theme.isLight ? 'text-slate-950' : 'text-white'"
            >
              {{ project.totalPledgeDebtStable }} {{ store.stableTokenSymbol }}
            </span>
          </div>
          <!-- <div class="flex items-center justify-between">
            <span
              class="text-[12px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{
                project.status === 'node_sale'
                  ? t('launchpad.detail.overview.nodeFundraiseTarget')
                  : t('launchpad.detail.overview.backingCollateralRaised')
              }}
            </span>
            <span
              :class="theme.isLight ? 'text-indigo-600' : 'text-[#f7d794]'"
              class="text-md font-bold"
            >
              ${{ project.raisedAmount.toLocaleString() }}
              <template v-if="project.status === 'node_sale'">
                / ${{ project.targetAmount.toLocaleString() }}
              </template>
            </span>
          </div> -->
        </div>
      </div>
    </div>

    <div class="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
      <div class="flex h-full flex-col justify-between lg:col-span-7">
        <KLineChart :project="project" />

        <div
          class="mt-3 hidden space-y-2 rounded-2xl border p-4 font-mono text-xs transition-all duration-300 select-none"
          :class="
            theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-[#070A08]/15'
          "
        >
          <div class="flex items-center justify-between">
            <span :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'">
              {{
                project.status === 'node_sale'
                  ? t('launchpad.detail.overview.progressBarNode')
                  : t('launchpad.detail.overview.progressBarCurve')
              }}
            </span>
            <span class="font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
              {{ currentSupplyPercentage.toFixed(1) }}%
              {{ t('launchpad.detail.overview.progressFull') }}
            </span>
          </div>
          <div
            class="h-1.5 w-full overflow-hidden rounded-full"
            :class="theme.isLight ? 'bg-slate-200' : 'bg-slate-950'"
          >
            <div
              class="h-full rounded-full transition-all duration-500"
              :class="
                project.status === 'node_sale'
                  ? 'bg-gradient-to-r from-amber-500 to-orange-400'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-400'
              "
              :style="{ width: `${currentSupplyPercentage}%` }"
            />
          </div>
          <div class="flex justify-between text-[12px] text-slate-500">
            <template v-if="project.status === 'node_sale'">
              <span>
                {{ t('launchpad.detail.overview.nodesSold') }}
                {{ project.soldNodes }} / {{ project.totalNodes }}
              </span>
              <span>
                {{ t('launchpad.detail.overview.pricePerNode') }}
                {{ project.nodePrice.toLocaleString() }} {{ store.stableTokenSymbol }}
              </span>
            </template>
            <template v-else>
              <span>
                {{ t('launchpad.detail.overview.supplyIssued') }}
                {{ project.supply.toLocaleString() }} {{ project.symbol }}
              </span>
              <span>
                {{ t('launchpad.detail.overview.curveX2Anchor') }}
                {{ project.maxSupply.toLocaleString() }} {{ project.symbol }}
              </span>
            </template>
          </div>
        </div>
      </div>

      <div
        class="flex flex-col overflow-hidden rounded-2xl border text-left transition-all duration-300 lg:col-span-5"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <div
          class="grid grid-cols-5 border-b font-mono text-[12px] transition-colors sm:text-xs"
          :class="
            theme.isLight
              ? 'border-slate-200 bg-slate-100/30 text-slate-600'
              : 'border-white/10 bg-white/[0.01] text-slate-400'
          "
        >
          <button
            v-for="tabObj in tabs"
            :key="tabObj.id"
            type="button"
            class="cursor-pointer py-3.5 text-center font-bold transition-all"
            :class="
              activeTab === tabObj.id
                ? theme.isLight
                  ? 'border-b-2 border-indigo-600 bg-indigo-50/40 text-indigo-600'
                  : 'text-sky-450 border-b-2 border-sky-400 bg-white/5'
                : theme.isLight
                  ? 'text-slate-500 hover:bg-slate-100/40 hover:text-slate-900'
                  : 'text-slate-400 hover:bg-white/5 hover:text-white'
            "
            @click="activeTab = tabObj.id"
          >
            {{ tabObj.label }}
          </button>
        </div>

        <div class="relative flex flex-grow flex-col justify-between space-y-6 p-6">
          <div
            v-if="successMsg"
            class="flex items-center gap-2 rounded-xl border p-3 font-mono text-xs transition-all"
            :class="
              theme.isLight
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-emerald-500/20 bg-emerald-950/60 text-emerald-300'
            "
          >
            <CheckCircle2 class="h-4 w-4 animate-bounce text-emerald-500" />
            <span>{{ successMsg }}</span>
          </div>

          <!-- SWAP TAB -->
          <div
            v-if="activeTab === 'swap'"
            class="flex flex-grow flex-col justify-between space-y-4"
          >
            <div class="space-y-4 font-sans">
              <GraduatedSwapPanel
                v-if="graduationPhase === 'graduated' && graduatedSwapPoolId && graduatedSwapHook"
                :project-address="project.id"
                :project-symbol="project.symbol"
                :stable-address="store.publicConfig?.stableTokenAddress || web3Config.UsdtAddress"
                :stable-symbol="store.stableTokenSymbol"
                :stable-decimals="
                  store.publicConfig?.stableTokenDecimals ?? web3Config.UsdtDecimals
                "
                :pool-id="graduatedSwapPoolId"
                :hook-address="graduatedSwapHook"
                :chain-id="store.publicConfig?.chainId ?? web3Config.chainId"
                :chain-name="store.publicConfig?.chainName || web3Config.chainName"
                :wallet-address="store.walletAddress"
                :wallet-chain-id="store.walletChainId"
                :wallet-connected="walletConnected"
                :stable-balance="Math.max(0, walletBalance.usdt || 0)"
                :token-balance="Math.max(0, walletBalance.avm || 0)"
                @swapped="handleGraduatedSwapComplete"
              />
              <div
                v-else-if="!canCurveSwap"
                class="flex flex-col gap-2.5 rounded-xl border p-4 text-xs transition-colors"
                :class="
                  theme.isLight
                    ? 'border-amber-200 bg-amber-50/50 text-slate-700'
                    : 'border-amber-500/20 bg-amber-500/5 text-slate-300'
                "
              >
                <div class="flex items-center gap-2 font-bold text-amber-600">
                  <AlertCircle class="h-4 w-4 shrink-0" />
                  <span>
                    {{
                      swapLockedReason === 'graduating'
                        ? t('launchpad.detail.swap.locked.graduating.title')
                        : swapLockedReason === 'graduated'
                          ? t('launchpad.detail.swap.locked.graduated.title')
                          : swapLockedReason === 'launch_failed'
                            ? t('launchpad.detail.swap.locked.launch_failed.title')
                            : t('launchpad.detail.swap.locked.default.title')
                    }}
                  </span>
                </div>
                <p class="font-sans leading-relaxed">
                  {{
                    swapLockedReason === 'graduating'
                      ? t('launchpad.detail.swap.locked.graduating.desc')
                      : swapLockedReason === 'graduated'
                        ? t('launchpad.detail.swap.locked.graduated.desc')
                        : swapLockedReason === 'launch_failed'
                          ? t('launchpad.detail.swap.locked.launch_failed.desc')
                          : t('launchpad.detail.swap.locked.default.desc')
                  }}
                </p>
                <button
                  v-if="swapLockedReason === 'node_sale'"
                  type="button"
                  class="mt-1.5 w-full cursor-pointer rounded-lg border py-2 text-center font-mono font-bold tracking-tight transition-all"
                  :class="
                    theme.isLight
                      ? 'border-amber-300 bg-amber-100/70 text-amber-800 hover:bg-amber-100'
                      : 'border-amber-500/20 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                  "
                  @click="activeTab = 'node'"
                >
                  {{ t('launchpad.detail.swap.navigateToNode') }}
                </button>
                <a
                  v-if="showUniswapTradeLink"
                  :href="uniswapTradeUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg border py-2 text-center font-mono font-bold tracking-tight transition-all"
                  :class="
                    theme.isLight
                      ? 'border-pink-300 bg-pink-50 text-pink-700 hover:bg-pink-100'
                      : 'border-pink-400/20 bg-pink-500/10 text-pink-300 hover:bg-pink-500/20'
                  "
                >
                  <span>{{ t('launchpad.detail.swap.tradeOnUniswap') }}</span>
                  <ArrowUpRight class="h-3.5 w-3.5" />
                </a>
              </div>

              <div v-else class="space-y-4">
                <div
                  class="flex gap-4 overflow-x-auto border-b pb-0 font-sans text-sm"
                  :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
                >
                  <button
                    type="button"
                    class="relative cursor-pointer pb-2.5 whitespace-nowrap transition-colors"
                    :class="
                      swapType === 'buy'
                        ? theme.isLight
                          ? 'font-medium text-slate-900'
                          : 'font-medium text-white'
                        : theme.isLight
                          ? 'text-slate-500 hover:text-slate-800'
                          : 'text-slate-500 hover:text-slate-200'
                    "
                    @click="swapType = 'buy'"
                  >
                    {{ t('launchpad.detail.swap.buy') }}
                    <span
                      v-if="swapType === 'buy'"
                      class="absolute inset-x-0 -bottom-px h-0.5 rounded-full"
                      :class="theme.isLight ? 'bg-slate-900' : 'bg-white'"
                    />
                  </button>
                  <button
                    type="button"
                    class="relative cursor-pointer pb-2.5 whitespace-nowrap transition-colors"
                    :class="
                      swapType === 'sell'
                        ? theme.isLight
                          ? 'font-medium text-slate-900'
                          : 'font-medium text-white'
                        : theme.isLight
                          ? 'text-slate-500 hover:text-slate-800'
                          : 'text-slate-500 hover:text-slate-200'
                    "
                    @click="swapType = 'sell'"
                  >
                    {{ t('launchpad.detail.swap.sell') }}
                    <span
                      v-if="swapType === 'sell'"
                      class="absolute inset-x-0 -bottom-px h-0.5 rounded-full"
                      :class="theme.isLight ? 'bg-slate-900' : 'bg-white'"
                    />
                  </button>
                </div>

                <!-- Pay card -->
                <div
                  class="relative space-y-3 rounded-2xl border p-4 transition-colors"
                  :class="
                    theme.isLight
                      ? 'border-slate-200 bg-slate-50'
                      : 'border-white/10 bg-slate-950/80'
                  "
                >
                  <div
                    class="flex items-center justify-between text-xs"
                    :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                  >
                    <span>{{ t('launchpad.detail.swap.pay') }}</span>
                    <span>
                      {{ t('launchpad.detail.swap.balance') }}:
                      {{ formatBalanceDisplay(swapPayBalance) }}
                    </span>
                  </div>

                  <div class="flex items-center gap-3">
                    <div class="flex min-w-0 items-center gap-2">
                      <template v-if="swapType === 'buy'">
                        <div
                          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] font-bold"
                          :class="
                            theme.isLight
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          "
                        >
                          $
                        </div>
                        <span
                          class="truncate text-sm font-semibold"
                          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
                        >
                          {{ swapPaySymbol }}
                        </span>
                      </template>
                      <template v-else>
                        <img
                          v-if="project.brandImage"
                          :src="project.brandImage"
                          :alt="project.symbol"
                          referrerpolicy="no-referrer"
                          class="h-8 w-8 shrink-0 rounded-full border object-cover"
                          :class="theme.isLight ? 'border-slate-200' : 'border-white/15'"
                        />
                        <div
                          v-else
                          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] font-bold"
                          :class="[
                            theme.isLight
                              ? 'border-slate-200 bg-slate-100'
                              : 'border-white/10 bg-white/5',
                            project.textColor,
                          ]"
                        >
                          {{ project.symbol.slice(0, 2).toUpperCase() }}
                        </div>
                        <span
                          class="truncate text-sm font-semibold"
                          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
                        >
                          {{ swapPaySymbol }}
                        </span>
                      </template>
                    </div>

                    <input
                      v-model.number="swapAmount"
                      type="number"
                      min="0"
                      step="any"
                      placeholder="0.0"
                      class="min-w-0 flex-1 bg-transparent text-right !text-4xl leading-none font-bold tracking-tight focus:outline-none"
                      :class="theme.isLight ? 'text-slate-950' : 'text-white'"
                    />
                  </div>

                  <div class="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      class="cursor-pointer transition-colors"
                      :class="
                        theme.isLight
                          ? 'text-slate-500 hover:text-slate-800'
                          : 'text-slate-500 hover:text-slate-200'
                      "
                      @click="setSwapQuickAmount('half')"
                    >
                      {{ t('launchpad.detail.swap.half') }}
                    </button>
                    <button
                      type="button"
                      class="cursor-pointer transition-colors"
                      :class="
                        theme.isLight
                          ? 'text-slate-500 hover:text-slate-800'
                          : 'text-slate-500 hover:text-slate-200'
                      "
                      @click="setSwapQuickAmount('max')"
                    >
                      {{ t('launchpad.detail.swap.max') }}
                    </button>
                  </div>
                </div>

                <div class="relative z-10 -my-2 flex justify-center">
                  <button
                    type="button"
                    class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border shadow-sm transition-colors"
                    :class="
                      theme.isLight
                        ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        : 'border-white/15 bg-slate-900 text-white hover:bg-slate-800'
                    "
                    :title="t('launchpad.detail.swap.flip')"
                    @click="toggleSwapDirection"
                  >
                    <ArrowDown class="h-4 w-4" />
                  </button>
                </div>

                <!-- Receive card -->
                <div
                  class="space-y-3 rounded-2xl border p-4 transition-colors"
                  :class="
                    theme.isLight
                      ? 'border-slate-200 bg-slate-50'
                      : 'border-white/10 bg-slate-950/80'
                  "
                >
                  <div
                    class="flex items-center justify-between text-xs"
                    :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                  >
                    <span>{{ t('launchpad.detail.swap.receive') }}</span>
                    <span>
                      {{ t('launchpad.detail.swap.balance') }}:
                      {{ formatBalanceDisplay(swapReceiveBalance) }}
                    </span>
                  </div>

                  <div class="flex items-center gap-3">
                    <div class="flex min-w-0 items-center gap-2">
                      <template v-if="swapType === 'sell'">
                        <div
                          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] font-bold"
                          :class="
                            theme.isLight
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          "
                        >
                          $
                        </div>
                        <span
                          class="truncate text-sm font-semibold"
                          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
                        >
                          {{ swapReceiveSymbol }}
                        </span>
                      </template>
                      <template v-else>
                        <img
                          v-if="project.brandImage"
                          :src="project.brandImage"
                          :alt="project.symbol"
                          referrerpolicy="no-referrer"
                          class="h-8 w-8 shrink-0 rounded-full border object-cover"
                          :class="theme.isLight ? 'border-slate-200' : 'border-white/15'"
                        />
                        <div
                          v-else
                          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] font-bold"
                          :class="[
                            theme.isLight
                              ? 'border-slate-200 bg-slate-100'
                              : 'border-white/10 bg-white/5',
                            project.textColor,
                          ]"
                        >
                          {{ project.symbol.slice(0, 2).toUpperCase() }}
                        </div>
                        <span
                          class="truncate text-sm font-semibold"
                          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
                        >
                          {{ swapReceiveSymbol }}
                        </span>
                      </template>
                    </div>

                    <div
                      class="min-w-0 flex-1 text-right text-4xl leading-none font-bold tracking-tight"
                      :class="
                        sellQuoteError && swapType === 'sell'
                          ? theme.isLight
                            ? 'text-rose-600'
                            : 'text-red-400'
                          : theme.isLight
                            ? 'text-slate-950'
                            : 'text-white'
                      "
                    >
                      {{
                        sellQuoteError && swapType === 'sell'
                          ? '-'
                          : swapAmount > 0
                            ? swapReceiveAmount
                            : '0.0'
                      }}
                    </div>
                  </div>

                  <!-- <div
                    class="text-xs"
                    :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
                  >
                    {{
                      sellQuoteError && swapType === 'sell' ? sellQuoteError : swapReceiveUsdText
                    }}
                  </div> -->
                </div>

                <button
                  type="button"
                  :disabled="
                    swapLoading ||
                    !walletConnected ||
                    !(swapAmount > 0) ||
                    (!!sellQuoteError && swapType === 'sell')
                  "
                  class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-3.5 text-sm font-semibold tracking-tight transition-all"
                  :class="
                    swapLoading ||
                    !walletConnected ||
                    !(swapAmount > 0) ||
                    (!!sellQuoteError && swapType === 'sell')
                      ? theme.isLight
                        ? 'cursor-not-allowed border-emerald-300/60 bg-transparent text-emerald-600/50'
                        : 'cursor-not-allowed border-emerald-500/30 bg-transparent text-emerald-400/40'
                      : theme.isLight
                        ? 'border-emerald-600 bg-transparent text-emerald-700 hover:bg-emerald-50 active:scale-[0.99]'
                        : 'border-emerald-500/60 bg-transparent text-emerald-400 hover:bg-emerald-500/10 active:scale-[0.99]'
                  "
                  @click="handleSwap"
                >
                  <Loader2 v-if="swapLoading" class="h-4 w-4 shrink-0 animate-spin" />
                  {{ swapActionLabel }}
                </button>
              </div>
            </div>
          </div>

          <!-- NODE TAB -->
          <div v-else-if="activeTab === 'node'" class="space-y-4">
            <div class="flex items-center justify-between font-mono text-xs">
              <span :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'">
                {{ t('launchpad.detail.node.offeringTitle') }}
              </span>
              <span :class="theme.isLight ? 'text-amber-700' : 'text-amber-300'" class="font-bold">
                {{ project.totalNodes - project.soldNodes }}
                {{ t('launchpad.detail.node.remaining') }}
              </span>
            </div>

            <div
              class="space-y-3 rounded-xl border p-4 font-mono text-xs transition-colors"
              :class="
                theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/5 bg-slate-950'
              "
            >
              <div class="flex justify-between">
                <span :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'">
                  {{ t('launchpad.detail.node.singleKeyCost') }}
                </span>
                <span
                  class="font-semibold"
                  :class="theme.isLight ? 'text-slate-950' : 'text-white'"
                >
                  ${{ project.nodePrice }}
                </span>
              </div>
              <div class="flex justify-between">
                <span :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'">
                  {{ t('launchpad.detail.node.buyFeeRate') }}
                </span>
                <span :class="theme.isLight ? 'font-bold text-amber-700' : 'text-[#f7d794]'">
                  {{ ((project.buyFeeRate || 0) * 100).toFixed(2) }}%
                </span>
              </div>
              <div
                class="flex justify-between border-t pt-2"
                :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
              >
                <span :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'">
                  {{ t('launchpad.detail.node.licensesSold') }}
                </span>
                <span class="font-bold text-emerald-500">
                  {{ project.soldNodes }} / {{ project.totalNodes }}
                </span>
              </div>
            </div>

            <div v-if="graduationPhase === 'node_sale'" class="space-y-4 font-sans">
              <div
                class="space-y-2 rounded-xl border p-4 transition-all"
                :class="
                  theme.isLight ? 'border-slate-200 bg-white' : 'border-white/5 bg-white/[0.01]'
                "
              >
                <label class="block font-mono text-[12px] text-slate-500 uppercase">
                  {{ t('launchpad.detail.node.licenseCountLabel') }}
                </label>
                <div class="flex items-center justify-between">
                  <input
                    v-model.number="nodeInput"
                    type="number"
                    min="1"
                    :max="Math.max(1, maxNodePurchaseAmount)"
                    class="w-24 bg-transparent font-mono text-lg font-bold focus:outline-none"
                    :class="theme.isLight ? 'text-slate-950' : 'text-white'"
                  />
                  <span
                    class="font-mono text-xs"
                    :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                  >
                    {{ t('launchpad.detail.node.nodeFee') }}:
                    {{ (nodeInput * project.nodePrice).toLocaleString() }}
                    {{ store.stableTokenSymbol }}
                  </span>
                </div>
                <div
                  class="font-mono text-[11px]"
                  :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
                >
                  {{
                    t('launchpad.detail.node.messages.perAddressRemain', {
                      remain: remainingNodesPerAddress,
                      cap: maxNodesPerAddress,
                      owned: ownedNodesByAddress,
                    })
                  }}
                </div>
                <div
                  v-if="hasAltToken"
                  class="rounded-lg border px-3 py-2 font-mono text-xs"
                  :class="
                    theme.isLight
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-amber-400/20 bg-amber-500/5 text-amber-200'
                  "
                >
                  <div>
                    {{ t('launchpad.detail.node.attachedAssetPerNode') }}:
                    {{ altTokenPerNodeAmount }} × {{ nodeInput }} =
                    {{ nodeAltTokenRequired }}
                  </div>
                  <div class="mt-1 opacity-80">
                    {{
                      t('launchpad.detail.node.attachedAssetApproval', {
                        stableSymbol: store.stableTokenSymbol,
                      })
                    }}
                  </div>
                </div>
              </div>
              <button
                type="button"
                :disabled="nodePurchaseLoading || !walletConnected"
                class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-3.5 font-mono text-xs font-bold tracking-tight shadow-sm transition-all sm:text-sm"
                :class="
                  nodePurchaseLoading || !walletConnected
                    ? 'cursor-not-allowed bg-amber-400/50 text-slate-950/50 opacity-60'
                    : 'bg-amber-400 text-slate-950 hover:bg-amber-500'
                "
                @click="handleNodePurchase"
              >
                <Loader2 v-if="nodePurchaseLoading" class="h-4 w-4 shrink-0 animate-spin" />
                {{
                  nodePurchaseLoading
                    ? nodePurchaseStatus
                    : t('launchpad.detail.node.subscribeButton', { count: nodeInput })
                }}
              </button>
              <button
                v-if="canMarkLaunchFailed"
                type="button"
                :disabled="nodeActionLoading || !walletConnected"
                class="!mt-4 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-3 font-mono text-xs font-bold transition-all"
                :class="
                  nodeActionLoading || !walletConnected
                    ? 'cursor-not-allowed border-rose-400/20 text-rose-300/50 opacity-60'
                    : theme.isLight
                      ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      : 'border-rose-400/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                "
                @click="handleNodeLifecycleAction('mark_launch_failed')"
              >
                <Loader2 v-if="nodeActionLoading" class="h-4 w-4 shrink-0 animate-spin" />
                {{
                  nodeActionLoading ? nodeActionStatus : t('launchpad.detail.node.markLaunchFailed')
                }}
              </button>
              <p
                v-else-if="graduationPhase === 'node_sale' && nodeSaleDeadlineText"
                class="!mt-4 rounded-xl border px-3 py-2 text-[12px] leading-relaxed"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-slate-50 text-slate-600'
                    : 'border-white/5 bg-white/[0.02] text-slate-400'
                "
              >
                {{ t('launchpad.detail.node.deadlineHint', { deadline: nodeSaleDeadlineText }) }}
              </p>
            </div>

            <div
              v-else-if="canClaimRefund"
              class="space-y-3 rounded-xl border p-4 font-sans text-xs"
              :class="
                theme.isLight
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-amber-400/20 bg-amber-500/5 text-amber-200'
              "
            >
              <div class="font-bold">
                {{ t('launchpad.detail.node.launchFailedClaim') }}
              </div>
              <p v-if="hasAltToken" class="text-[12px] opacity-80">
                {{
                  t('launchpad.detail.node.claimSeparateHint', {
                    stableSymbol: store.stableTokenSymbol,
                  })
                }}
              </p>
              <button
                type="button"
                :disabled="nodeActionLoading || !walletConnected"
                class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-amber-400 py-3 font-mono text-xs font-bold text-slate-950 transition-all hover:bg-amber-500 disabled:opacity-60"
                @click="handleNodeLifecycleAction('claim_refund')"
              >
                <Loader2 v-if="nodeActionLoading" class="h-4 w-4 shrink-0 animate-spin" />
                {{
                  nodeActionLoading
                    ? nodeActionStatus
                    : t('launchpad.detail.node.claimStableRefund', {
                        stableSymbol: store.stableTokenSymbol,
                      })
                }}
              </button>
              <button
                v-if="hasAltToken"
                type="button"
                :disabled="nodeActionLoading || !walletConnected || claimableAltToken <= 0"
                class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-3 font-mono text-xs font-bold transition-all disabled:opacity-60"
                :class="
                  theme.isLight
                    ? 'border-amber-300 bg-white text-amber-800 hover:bg-amber-50'
                    : 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                "
                @click="handleNodeLifecycleAction('claim_alt_token')"
              >
                <Loader2 v-if="nodeActionLoading" class="h-4 w-4 shrink-0 animate-spin" />
                {{
                  nodeActionLoading
                    ? nodeActionStatus
                    : t('launchpad.detail.node.claimAttachedAsset', {
                        amount: claimableAltToken > 0 ? ` (${claimableAltToken})` : '',
                      })
                }}
              </button>
            </div>

            <div
              v-else
              class="flex flex-col gap-2 rounded-xl border p-4 font-mono text-xs transition-all"
              :class="
                theme.isLight
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-emerald-500/20 bg-emerald-500/5 text-emerald-400'
              "
            >
              <div class="flex items-center gap-1.5 font-bold">
                <CheckCircle2 class="h-4 w-4 text-emerald-500" />
                <span>
                  {{ t('launchpad.detail.node.fullySubscribed') }}
                </span>
              </div>
              <!-- <p
                class="font-sans text-[12px] leading-relaxed"
                :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'"
              >
                {{
                  t('launchpad.detail.node.fullySubscribedDesc', { totalNodes: project.totalNodes })
                }}
              </p> -->
            </div>
          </div>

          <!-- PLEDGE TAB -->
          <div v-else-if="activeTab === 'pledge'" class="space-y-4 font-mono text-xs">
            <div class="flex items-center justify-between">
              <span :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'">
                {{ t('launchpad.detail.pledge.title') }}
              </span>
              <!-- <span :class="theme.isLight ? 'text-amber-700' : 'text-[#f7d794]'" class="font-bold">
                {{ t('launchpad.detail.pledge.noApy') }}
              </span> -->
            </div>
            <!-- <p
              class="font-sans text-[12px] leading-relaxed"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{ t('launchpad.detail.pledge.desc') }}
            </p> -->

            <div
              class="space-y-2.5 rounded-xl border p-4 transition-colors"
              :class="
                theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/5 bg-[#070A08]'
              "
            >
              <div class="flex justify-between">
                <span :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'">
                  {{ t('launchpad.detail.pledge.totalStaked') }}
                </span>
                <span class="font-bold" :class="theme.isLight ? 'text-slate-950' : 'text-white'">
                  {{ project.totalPledged.toLocaleString() }} {{ project.symbol }}
                </span>
              </div>
              <div class="flex justify-between">
                <span :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'">
                  {{ t('launchpad.detail.pledge.stakerSplit') }}
                </span>
                <span :class="theme.isLight ? 'text-slate-800' : 'text-slate-350'">
                  {{ project.lpSplits.nodes }}%
                  <!-- {{ t('launchpad.detail.pledge.graduationFeeSplit') }} -->
                </span>
              </div>
            </div>

            <div
              v-if="!canPledge"
              class="flex flex-col gap-2.5 rounded-xl border p-4 text-xs transition-colors"
              :class="
                theme.isLight
                  ? 'border-amber-200 bg-amber-50/50 text-slate-700'
                  : 'border-amber-500/20 bg-amber-500/5 text-slate-300'
              "
            >
              <div class="flex items-center gap-2 font-bold text-amber-600">
                <AlertCircle class="h-4 w-4 shrink-0" />
                <span>
                  {{
                    swapLockedReason === 'graduating'
                      ? t('launchpad.detail.pledge.locked.graduating.title')
                      : swapLockedReason === 'graduated'
                        ? t('launchpad.detail.pledge.locked.graduated.title')
                        : swapLockedReason === 'launch_failed'
                          ? t('launchpad.detail.pledge.locked.launch_failed.title')
                          : t('launchpad.detail.pledge.locked.default.title')
                  }}
                </span>
              </div>
              <p class="font-sans leading-relaxed">
                {{
                  swapLockedReason === 'graduating'
                    ? t('launchpad.detail.pledge.locked.graduating.desc')
                    : swapLockedReason === 'graduated'
                      ? t('launchpad.detail.pledge.locked.graduated.desc')
                      : swapLockedReason === 'launch_failed'
                        ? t('launchpad.detail.pledge.locked.launch_failed.desc')
                        : t('launchpad.detail.pledge.locked.default.desc')
                }}
              </p>
              <button
                v-if="swapLockedReason === 'node_sale'"
                type="button"
                class="mt-1.5 w-full cursor-pointer rounded-lg border py-2 text-center font-mono font-bold tracking-tight transition-all"
                :class="
                  theme.isLight
                    ? 'border-amber-300 bg-amber-100/70 text-amber-800 hover:bg-amber-100'
                    : 'border-amber-500/20 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                "
                @click="activeTab = 'node'"
              >
                {{ t('launchpad.detail.swap.navigateToNode') }}
              </button>
            </div>

            <template v-else>
              <div class="space-y-2.5 font-sans">
                <div class="flex items-center justify-between gap-2">
                  <label
                    class="block text-[12px] uppercase"
                    :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
                  >
                    {{ t('launchpad.detail.pledge.pledgeTokenLabel') }}
                  </label>
                  <span
                    class="font-mono text-[12px]"
                    :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
                  >
                    {{
                      t('launchpad.detail.pledge.availBalance', {
                        balance: freePledgeBalance.toLocaleString(undefined, {
                          maximumFractionDigits: 4,
                        }),
                      })
                    }}
                    {{ project.symbol }}
                  </span>
                </div>
                <div
                  class="flex items-center gap-3 rounded-xl border p-3 transition-colors"
                  :class="
                    theme.isLight ? 'border-slate-200 bg-white' : 'border-white/5 bg-slate-950'
                  "
                >
                  <input
                    v-model.number="pledgeInput"
                    type="number"
                    min="0"
                    :max="pledgeTokenMax > 0 ? pledgeTokenMax : undefined"
                    class="flex-grow bg-transparent text-base font-bold focus:outline-none"
                    :class="theme.isLight ? 'text-slate-950' : 'text-white'"
                  />
                  <span class="font-mono text-slate-500 uppercase">{{ project.symbol }}</span>
                </div>
                <p
                  class="font-mono text-[12px] leading-relaxed"
                  :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
                >
                  {{ pledgeTokenRangeHint }}
                </p>
                <label
                  class="block text-[12px] uppercase"
                  :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
                >
                  {{ t('launchpad.detail.pledge.buyTokenLabel') }}
                </label>
                <div
                  class="flex items-center gap-3 rounded-xl border p-3 transition-colors"
                  :class="
                    !pledgeBuyRange?.rangeAvailable
                      ? theme.isLight
                        ? 'border-slate-200 bg-slate-100 opacity-70'
                        : 'border-white/5 bg-slate-950 opacity-60'
                      : theme.isLight
                        ? 'border-slate-200 bg-white'
                        : 'border-white/5 bg-slate-950'
                  "
                >
                  <input
                    v-model.number="buyTokenInput"
                    type="number"
                    :min="buyTokenRange.min"
                    :max="buyTokenRange.max ?? undefined"
                    :disabled="!pledgeBuyRange?.rangeAvailable"
                    class="flex-grow bg-transparent text-base font-bold focus:outline-none disabled:cursor-not-allowed"
                    :class="theme.isLight ? 'text-slate-950' : 'text-white'"
                  />
                  <div class="flex shrink-0 gap-1">
                    <button
                      type="button"
                      class="rounded-lg border px-2 py-1 font-mono text-[12px]"
                      :class="
                        theme.isLight
                          ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          : 'border-white/10 text-slate-400 hover:bg-white/5'
                      "
                      :disabled="!pledgeBuyRange?.rangeAvailable"
                      @click="applyRecommendedBuyToken('min')"
                    >
                      {{ t('launchpad.detail.pledge.minExecutable') }}
                    </button>
                    <button
                      type="button"
                      class="rounded-lg border px-2 py-1 font-mono text-[12px]"
                      :class="
                        theme.isLight
                          ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          : 'border-white/10 text-slate-400 hover:bg-white/5'
                      "
                      :disabled="!pledgeBuyRange?.rangeAvailable"
                      @click="applyRecommendedBuyToken('max')"
                    >
                      {{ t('launchpad.detail.pledge.maxExecutable') }}
                    </button>
                  </div>
                </div>
                <p
                  class="font-mono text-[12px] leading-relaxed"
                  :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
                >
                  {{ buyTokenRangeHint }}
                </p>
                <div
                  v-if="pledgeRangeError"
                  class="rounded-lg border px-3 py-2 text-[12px]"
                  :class="
                    theme.isLight
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-amber-500/20 bg-amber-500/10 text-amber-200'
                  "
                >
                  {{ pledgeRangeError }}
                </div>
                <div
                  v-if="pledgeQuoteError"
                  class="rounded-lg border px-3 py-2 text-[12px]"
                  :class="
                    theme.isLight
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-amber-500/20 bg-amber-500/10 text-amber-200'
                  "
                >
                  {{ pledgeQuoteError }}
                </div>
                <div
                  v-if="pledgeQuote"
                  class="space-y-1 rounded-lg border px-3 py-2 text-[12px]"
                  :class="
                    theme.isLight
                      ? 'border-slate-200 bg-slate-50 text-slate-600'
                      : 'border-white/5 bg-slate-950 text-slate-400'
                  "
                >
                  <div class="flex justify-between">
                    <span>{{ t('launchpad.detail.pledge.curveCost') }}</span>
                    <span>{{ pledgeQuote.curveCostStable }} {{ store.stableTokenSymbol }}</span>
                  </div>
                  <div class="flex justify-between">
                    <span>{{ t('launchpad.detail.pledge.buyFee') }}</span>
                    <span>{{ pledgeQuote.feeStable }} {{ store.stableTokenSymbol }}</span>
                  </div>
                  <div class="flex justify-between">
                    <span>{{ t('launchpad.detail.pledge.borrowedCredit') }}</span>
                    <span>{{ pledgeQuote.borrowedStable }} {{ store.stableTokenSymbol }}</span>
                  </div>
                  <div class="flex justify-between">
                    <span>{{ t('launchpad.detail.pledge.estSelfPay') }}</span>
                    <span
                      class="font-bold"
                      :class="theme.isLight ? 'text-slate-900' : 'text-white'"
                    >
                      {{ pledgeQuote.userPayStable }} {{ store.stableTokenSymbol }}
                    </span>
                  </div>
                  <div class="flex justify-between">
                    <span>{{ t('launchpad.detail.pledge.selfPayRatio') }}</span>
                    <span>{{ pledgeQuote.selfPayPct }}%</span>
                  </div>
                  <div class="flex justify-between">
                    <span>{{ t('launchpad.detail.pledge.postPledgeRatio') }}</span>
                    <span>{{ pledgeQuote.postPledgeRatioPct }}%</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                :disabled="
                  pledgeLockLoading ||
                  !walletConnected ||
                  !pledgeBuyRange?.rangeAvailable ||
                  !pledgeQuote ||
                  !!pledgeQuoteError
                "
                class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-3 font-mono text-xs font-bold transition-all"
                :class="
                  pledgeLockLoading ||
                  !walletConnected ||
                  !pledgeBuyRange?.rangeAvailable ||
                  !pledgeQuote ||
                  !!pledgeQuoteError
                    ? theme.isLight
                      ? 'cursor-not-allowed border-indigo-200/50 bg-indigo-50/50 text-indigo-700/50 opacity-60'
                      : 'cursor-not-allowed border-amber-500/10 bg-amber-500/5 text-[#f7d794]/50 opacity-60'
                    : theme.isLight
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700 shadow-xs hover:bg-indigo-100/80'
                      : 'border border-amber-500/20 bg-amber-500/10 text-[#f7d794] hover:bg-amber-500/20'
                "
                @click="handlePledgeLock"
              >
                <Loader2 v-if="pledgeLockLoading" class="h-4 w-4 shrink-0 animate-spin" />
                {{
                  pledgeLockLoading ? pledgeLockStatus : t('launchpad.detail.pledge.confirmButton')
                }}
              </button>
            </template>
          </div>

          <!-- CAPSULE TAB -->
          <div v-else-if="activeTab === 'capsule'" class="space-y-5 text-left font-mono text-xs">
            <div
              v-if="graduationFeatureEnabled"
              class="flex flex-wrap items-center justify-end gap-2"
            >
              <button
                type="button"
                class="flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[12px] font-bold transition-all"
                :class="
                  theme.isLight
                    ? 'border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50'
                    : 'border-sky-500/30 bg-slate-950/60 text-sky-300 hover:bg-sky-500/10'
                "
                :disabled="poolLoading"
                @click="loadProjectPool"
              >
                <RefreshCw class="h-3 w-3" :class="poolLoading ? 'animate-spin' : ''" />
                <span>{{ t('launchpad.detail.graduation.refreshPool') }}</span>
              </button>
              <span
                class="rounded border px-2 py-1 text-[12px] font-bold uppercase"
                :class="
                  canCollectGraduationFees
                    ? 'border-sky-400/25 bg-sky-400/10 text-sky-500'
                    : canExecuteGraduation
                      ? 'border-amber-400/30 bg-amber-400/10 text-amber-500'
                      : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-500'
                "
              >
                {{ statusLabel(graduationPhase || project.status) }}
              </span>
            </div>

            <div
              v-if="graduationFeatureEnabled"
              class="space-y-4 rounded-2xl border p-5 transition-colors"
              :class="
                theme.isLight
                  ? 'border-indigo-200 bg-indigo-50/50 text-slate-800'
                  : 'border-sky-500/20 bg-sky-500/[0.06] text-slate-200'
              "
            >
              <div class="space-y-2">
                <!-- <div
                  class="font-bold mb-2"
                  :class="theme.isLight ? 'text-indigo-700' : 'text-sky-300'"
                >
                  {{ t('launchpad.detail.graduation.consoleTitle') }}
                </div> -->
                <p
                  class="font-sans text-[13px] leading-relaxed"
                  :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
                >
                  {{ t('launchpad.detail.graduation.consoleDesc') }}
                </p>
              </div>

              <div
                class="grid gap-2 rounded-xl border p-3 text-[12px]"
                :class="
                  theme.isLight
                    ? 'border-indigo-100 bg-white/75 text-slate-600'
                    : 'border-white/5 bg-slate-950/50 text-slate-400'
                "
              >
                <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.announcedAt') }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{
                      project.graduationAnnounceTime
                        ? new Date(project.graduationAnnounceTime * 1000).toLocaleString()
                        : '-'
                    }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.executableAt') }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ graduationReadyAtText }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.graduatedAt') }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{
                      project.graduatedAt
                        ? new Date(project.graduatedAt * 1000).toLocaleString()
                        : '-'
                    }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.migratingReserve') }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ project.reserveCash || '-' }} {{ store.stableTokenSymbol }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span class="shrink-0">
                    {{ t('launchpad.detail.graduation.graduatedPoolId') }}
                  </span>
                  <button
                    v-if="project.graduatedPoolId"
                    type="button"
                    class="min-w-0 cursor-pointer truncate text-right underline"
                    :title="project.graduatedPoolId"
                    :class="theme.isLight ? 'text-indigo-600' : 'text-sky-300'"
                    @click="handleCopy('graduated-pool-id', project.graduatedPoolId || '')"
                  >
                    {{ formatAddress(project.graduatedPoolId) }}
                    <Check
                      v-if="copiedId === 'graduated-pool-id'"
                      class="inline h-3 w-3 shrink-0 text-emerald-500"
                    />
                  </button>
                  <span
                    v-else
                    class="text-right"
                    :class="theme.isLight ? 'text-slate-900' : 'text-white'"
                  >
                    -
                  </span>
                </div>
                <div class="!hidden flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.adapter') }}</span>
                  <button
                    v-if="project.graduationAdapter"
                    type="button"
                    class="cursor-pointer text-right underline"
                    :class="theme.isLight ? 'text-indigo-600' : 'text-sky-300'"
                    @click="handleCopy('graduation-adapter', project.graduationAdapter || '')"
                  >
                    {{ formatAddress(project.graduationAdapter) }}
                    <Check
                      v-if="copiedId === 'graduation-adapter'"
                      class="inline h-3 w-3 text-emerald-500"
                    />
                  </button>
                  <span v-else>-</span>
                </div>
                <div class="!hidden flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.hookLock') }}</span>
                  <button
                    v-if="project.graduationHookOrLock"
                    type="button"
                    class="cursor-pointer text-right underline"
                    :class="theme.isLight ? 'text-indigo-600' : 'text-sky-300'"
                    @click="handleCopy('graduation-hook', project.graduationHookOrLock || '')"
                  >
                    {{ formatAddress(project.graduationHookOrLock) }}
                    <Check
                      v-if="copiedId === 'graduation-hook'"
                      class="inline h-3 w-3 text-emerald-500"
                    />
                  </button>
                  <span v-else>-</span>
                </div>
                <!-- <div v-if="projectPool?.dataSource" class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.dataSource') }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ projectPool.dataSource }}
                  </span>
                </div> -->
              </div>

              <div
                v-if="infinityPosition"
                class="grid gap-2 rounded-xl border p-3 text-[12px]"
                :class="
                  theme.isLight
                    ? 'border-emerald-100 bg-emerald-50/60 text-slate-600'
                    : 'border-emerald-400/20 bg-emerald-500/5 text-slate-400'
                "
              >
                <div
                  class="mb-1 font-bold"
                  :class="theme.isLight ? 'text-emerald-700' : 'text-emerald-300'"
                >
                  {{ t('launchpad.detail.graduation.uniswapPosition') }}
                </div>
                <div class="flex justify-between gap-3">
                  <span class="shrink-0">
                    {{ t('launchpad.detail.graduation.positionPoolId') }}
                  </span>
                  <button
                    v-if="infinityPosition.poolId"
                    type="button"
                    class="min-w-0 cursor-pointer truncate text-right underline"
                    :title="infinityPosition.poolId"
                    :class="theme.isLight ? 'text-indigo-600' : 'text-sky-300'"
                    @click="handleCopy('infinity-pool-id', infinityPosition.poolId || '')"
                  >
                    {{ formatAddress(infinityPosition.poolId) }}
                    <Check
                      v-if="copiedId === 'infinity-pool-id'"
                      class="inline h-3 w-3 shrink-0 text-emerald-500"
                    />
                  </button>
                  <span v-else>-</span>
                </div>
                <!-- <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.tokenId') }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ infinityPosition.tokenId || '-' }}
                  </span>
                </div> -->
                <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.stableMigrated') }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{
                      formatSwapQuoteNum(
                        infinityPosition.stableAmount || infinityPosition.stableUsed,
                      )
                    }}
                    {{ store.stableTokenSymbol }}
                  </span>
                </div>
                <!-- <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.tickRange') }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{
                      infinityPosition.tickLower != null && infinityPosition.tickUpper != null
                        ? `${infinityPosition.tickLower} ~ ${infinityPosition.tickUpper}`
                        : '-'
                    }}
                  </span>
                </div> -->
                <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.migrationTx') }}</span>
                  <button
                    v-if="infinityPosition.txHash"
                    type="button"
                    class="cursor-pointer text-right underline"
                    :class="theme.isLight ? 'text-indigo-600' : 'text-sky-300'"
                    @click="handleCopy('infinity-tx', infinityPosition.txHash || '')"
                  >
                    {{ formatAddress(infinityPosition.txHash) }}
                    <Check
                      v-if="copiedId === 'infinity-tx'"
                      class="inline h-3 w-3 text-emerald-500"
                    />
                  </button>
                  <span v-else>-</span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.blockTime') }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ formatPoolTime(infinityPosition.blockTime) }}
                  </span>
                </div>
                <a
                  v-if="showUniswapTradeLink"
                  :href="uniswapTradeUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="mt-1 flex items-center justify-center gap-1.5 rounded-lg border py-2 font-bold transition-all"
                  :class="
                    theme.isLight
                      ? 'border-pink-300 bg-pink-50 text-pink-700 hover:bg-pink-100'
                      : 'border-pink-400/20 bg-pink-500/10 text-pink-300 hover:bg-pink-500/20'
                  "
                >
                  <span>{{ t('launchpad.detail.swap.tradeOnUniswap') }}</span>
                  <ArrowUpRight class="h-3.5 w-3.5" />
                </a>
              </div>

              <div
                v-else-if="canCollectGraduationFees || graduationPhase === 'graduated'"
                class="rounded-xl border px-3 py-2 text-[12px]"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-slate-50 text-slate-600'
                    : 'border-white/10 bg-slate-950/40 text-slate-400'
                "
              >
                {{
                  poolLoading
                    ? t('launchpad.detail.graduation.loadingMigration')
                    : t('launchpad.detail.graduation.positionNotIndexed')
                }}
              </div>

              <div
                v-if="poolAnnouncements.length"
                class="space-y-2 rounded-xl border p-3 text-[12px]"
                :class="
                  theme.isLight
                    ? 'border-indigo-100 bg-white/75 text-slate-600'
                    : 'border-white/5 bg-slate-950/50 text-slate-400'
                "
              >
                <div class="font-bold" :class="theme.isLight ? 'text-indigo-700' : 'text-sky-300'">
                  {{ t('launchpad.detail.graduation.announcements') }}
                </div>
                <div
                  v-for="item in poolAnnouncements.slice(0, 3)"
                  :key="`${item.id}-${item.announceTxHash}`"
                  class="space-y-2 rounded-lg border px-2.5 py-2"
                  :class="
                    theme.isLight ? 'border-slate-100 bg-slate-50/80' : 'border-white/5 bg-black/20'
                  "
                >
                  <div class="flex justify-between gap-2">
                    <span class="uppercase">{{ item.status || '-' }}</span>
                    <span>{{ formatPoolTime(item.announceTime || item.createdAt) }}</span>
                  </div>
                  <div class="flex justify-between gap-2">
                    <span>{{ t('launchpad.detail.graduation.graduationPrice') }}</span>
                    <span :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                      {{ formatAnnouncementGraduationPrice(item.graduationPrice) }}
                    </span>
                  </div>
                  <div class="flex justify-between gap-2">
                    <span>{{ t('launchpad.detail.graduation.migratedReserve') }}</span>
                    <span :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                      {{ item.rCashMigrated || '-' }}
                    </span>
                  </div>
                </div>
              </div>

              <div
                v-if="poolEvents.length"
                class="hidden space-y-2 rounded-xl border p-3 text-[12px]"
                :class="
                  theme.isLight
                    ? 'border-indigo-100 bg-white/75 text-slate-600'
                    : 'border-white/5 bg-slate-950/50 text-slate-400'
                "
              >
                <div class="font-bold" :class="theme.isLight ? 'text-indigo-700' : 'text-sky-300'">
                  {{ t('launchpad.detail.graduation.externalPoolEvents') }}
                </div>
                <div
                  v-for="(item, index) in poolEvents.slice(0, 5)"
                  :key="`${item.txHash}-${index}`"
                  class="flex items-start justify-between gap-3"
                >
                  <div class="min-w-0">
                    <div :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                      {{ item.eventType || item.summary || '-' }}
                    </div>
                    <div class="truncate">{{ item.summary }}</div>
                  </div>
                  <span class="shrink-0">{{ formatPoolTime(item.blockTime) }}</span>
                </div>
              </div>

              <div
                v-if="canExecuteGraduation"
                class="rounded-xl border px-3 py-2 text-[12px]"
                :class="
                  theme.isLight
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-amber-400/20 bg-amber-500/10 text-amber-200'
                "
              >
                {{ t('launchpad.detail.graduation.executeHint') }}
              </div>

              <div
                v-if="graduationPhase === 'graduated'"
                class="space-y-2 rounded-xl border px-3 py-2 text-[12px]"
                :class="
                  theme.isLight
                    ? 'border-sky-200 bg-sky-50 text-sky-900'
                    : 'border-sky-400/20 bg-sky-500/10 text-sky-100'
                "
              >
                <div class="font-bold">
                  {{ t('launchpad.detail.graduation.collectPreviewTitle') }}
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.stableFees') }}</span>
                  <span>
                    {{ collectPreview?.stableFees || '0' }}
                    {{ collectPreview?.stableTokenSymbol || store.stableTokenSymbol }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ t('launchpad.detail.graduation.tokenFees') }}</span>
                  <span>
                    {{ collectPreview?.tokenFees || '0' }}
                    {{ collectPreview?.projectTokenSymbol || project.symbol }}
                  </span>
                </div>
                <!-- <div
                  v-if="collectUnavailableReason"
                  class="pt-1"
                  :class="theme.isLight ? 'text-amber-700' : 'text-amber-200'"
                >
                  {{ collectUnavailableReason }}
                </div> -->
              </div>

              <div class="grid gap-2 sm:grid-cols-4">
                <button
                  type="button"
                  :disabled="graduationLoading || !walletConnected || !canTriggerGraduation"
                  class="flex cursor-pointer items-center justify-center gap-1 rounded-xl border px-3 py-2.5 font-bold transition-all"
                  :class="
                    graduationLoading || !walletConnected || !canTriggerGraduation
                      ? 'cursor-not-allowed border-slate-400/15 bg-slate-400/10 text-slate-400 opacity-60'
                      : theme.isLight
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/20'
                  "
                  @click="handleGraduationAction('trigger_graduation')"
                >
                  <Loader2
                    v-if="graduationLoading && canTriggerGraduation"
                    class="h-3.5 w-3.5 animate-spin"
                  />
                  <span>{{ t('launchpad.detail.graduation.announce') }}</span>
                </button>
                <button
                  type="button"
                  :disabled="graduationLoading || !walletConnected || !canExecuteGraduation"
                  class="flex cursor-pointer items-center justify-center gap-1 rounded-xl border px-3 py-2.5 font-bold transition-all"
                  :class="
                    graduationLoading || !walletConnected || !canExecuteGraduation
                      ? 'cursor-not-allowed border-slate-400/15 bg-slate-400/10 text-slate-400 opacity-60'
                      : theme.isLight
                        ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-amber-400/20 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20'
                  "
                  @click="handleGraduationAction('execute_graduation')"
                >
                  <Loader2
                    v-if="graduationLoading && canExecuteGraduation"
                    class="h-3.5 w-3.5 animate-spin"
                  />
                  <span>{{ t('launchpad.detail.graduation.execute') }}</span>
                </button>
                <button
                  type="button"
                  :disabled="graduationLoading || !walletConnected || !canCollectGraduationFees"
                  class="flex cursor-pointer items-center justify-center gap-1 rounded-xl border px-3 py-2.5 font-bold transition-all"
                  :class="
                    graduationLoading || !walletConnected || !canCollectGraduationFees
                      ? 'cursor-not-allowed border-slate-400/15 bg-slate-400/10 text-slate-400 opacity-60'
                      : theme.isLight
                        ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100'
                        : 'border-sky-400/20 bg-sky-400/10 text-sky-300 hover:bg-sky-400/20'
                  "
                  @click="handleGraduationAction('collect_and_distribute')"
                >
                  <Loader2
                    v-if="graduationLoading && canCollectGraduationFees"
                    class="h-3.5 w-3.5 animate-spin"
                  />
                  <span>{{ t('launchpad.detail.graduation.collect') }}</span>
                </button>
                <button
                  type="button"
                  :disabled="graduationLoading || !walletConnected || !canCancelGraduation"
                  class="flex cursor-pointer items-center justify-center gap-1 rounded-xl border px-3 py-2.5 font-bold transition-all"
                  :class="
                    graduationLoading || !walletConnected || !canCancelGraduation
                      ? 'cursor-not-allowed border-slate-400/15 bg-slate-400/10 text-slate-400 opacity-60'
                      : theme.isLight
                        ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                        : 'border-rose-400/20 bg-rose-400/10 text-rose-300 hover:bg-rose-400/20'
                  "
                  @click="handleGraduationAction('cancel_graduation')"
                >
                  <Loader2
                    v-if="graduationLoading && canCancelGraduation"
                    class="h-3.5 w-3.5 animate-spin"
                  />
                  <span>{{ t('launchpad.detail.graduation.cancel') }}</span>
                </button>
              </div>
              <p v-if="graduationLoading" class="font-sans text-[12px] text-slate-500">
                {{ graduationStatus }}
              </p>
            </div>
            <div
              v-else
              class="rounded-2xl border p-5 text-sm"
              :class="
                theme.isLight
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-amber-400/20 bg-amber-400/10 text-amber-200'
              "
            >
              {{
                store.publicConfig?.graduationDisabledReason ||
                t('launchpad.detail.graduation.disabledDefault')
              }}
            </div>

            <div class="space-y-1">
              <span :class="theme.isLight ? 'text-indigo-700' : 'text-sky-400'" class="font-bold">
                {{ t('launchpad.detail.graduation.feeSplitTitle') }}
              </span>
              <!-- <div
                class="text-[12px]"
                :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-500'"
              >
                {{ t('launchpad.detail.graduation.feeSplitDesc') }}
              </div> -->
            </div>

            <div
              class="space-y-3.5 rounded-2xl border p-5 transition-colors"
              :class="
                theme.isLight ? 'border-slate-200 bg-slate-50/60' : 'border-white/15 bg-[#070A08]'
              "
            >
              <div class="space-y-1.5 font-sans">
                <div class="flex justify-between font-mono text-[12px]">
                  <span
                    :class="theme.isLight ? 'text-amber-800' : 'text-amber-300'"
                    class="flex items-center gap-1"
                  >
                    <Cpu class="h-3.5 w-3.5" />
                    <span>
                      {{ t('launchpad.detail.graduation.splitNodes') }}
                    </span>
                  </span>
                  <span class="font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ project.lpSplits.nodes }}%
                  </span>
                </div>
                <div
                  class="h-1.5 w-full overflow-hidden rounded-full"
                  :class="theme.isLight ? 'bg-slate-200' : 'bg-slate-950'"
                >
                  <div
                    class="h-full rounded-full bg-amber-400"
                    :style="{ width: `${project.lpSplits.nodes}%` }"
                  />
                </div>
              </div>

              <div class="space-y-1.5 font-sans">
                <div class="flex justify-between font-mono text-[12px]">
                  <span class="flex items-center gap-1 text-[#8b5cf6]">
                    <UserCheck class="h-3.5 w-3.5" />
                    <span>
                      {{ t('launchpad.detail.graduation.splitCreator') }}
                    </span>
                  </span>
                  <span class="font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ project.lpSplits.creator }}%
                  </span>
                </div>
                <div
                  class="h-1.5 w-full overflow-hidden rounded-full"
                  :class="theme.isLight ? 'bg-slate-200' : 'bg-slate-950'"
                >
                  <div
                    class="h-full rounded-full bg-[#a78bfa]"
                    :style="{ width: `${project.lpSplits.creator}%` }"
                  />
                </div>
              </div>

              <div class="space-y-1.5 font-sans">
                <div class="flex justify-between font-mono text-[12px]">
                  <span
                    :class="theme.isLight ? 'text-sky-700' : 'text-[#9be7ff]'"
                    class="flex items-center gap-1"
                  >
                    <Coins class="h-3.5 w-3.5" />
                    <span>
                      {{ t('launchpad.detail.graduation.splitPlatform') }}
                    </span>
                  </span>
                  <span class="font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ project.lpSplits.platform }}%
                  </span>
                </div>
                <div
                  class="h-1.5 w-full overflow-hidden rounded-full"
                  :class="theme.isLight ? 'bg-slate-200' : 'bg-slate-950'"
                >
                  <div
                    class="h-full rounded-full bg-sky-300"
                    :style="{ width: `${project.lpSplits.platform}%` }"
                  />
                </div>
              </div>
            </div>

            <div
              class="hidden space-y-1.5 rounded-xl border p-3 text-[12px] leading-relaxed transition-colors"
              :class="
                theme.isLight
                  ? 'border-amber-200/65 bg-amber-50/40 text-slate-700'
                  : 'border-white/5 bg-white/[0.01] text-slate-400'
              "
            >
              <span
                class="flex items-center gap-1 font-bold"
                :class="theme.isLight ? 'text-slate-800' : 'text-slate-300'"
              >
                <Info class="h-3.5 w-3.5 text-sky-500" />
                <span>{{ t('launchpad.detail.graduation.collectableFeesTitle') }}</span>
              </span>
              <span class="font-sans">
                {{
                  t('launchpad.detail.graduation.collectableFeesDesc', {
                    stableSymbol: store.stableTokenSymbol,
                  })
                }}
              </span>
            </div>
          </div>

          <!-- NODE EARNINGS TAB -->
          <div v-else-if="activeTab === 'earnings'" class="space-y-4 text-left font-sans">
            <div
              v-if="!canClaimNodeEarnings"
              class="flex flex-col gap-2.5 rounded-xl border p-4 text-xs transition-colors"
              :class="
                theme.isLight
                  ? 'border-amber-200 bg-amber-50/50 text-slate-700'
                  : 'border-amber-500/20 bg-amber-500/5 text-slate-300'
              "
            >
              <div class="flex items-center gap-2 font-bold text-amber-600">
                <AlertCircle class="h-4 w-4 shrink-0" />
                <span>
                  {{
                    swapLockedReason === 'launch_failed'
                      ? t('launchpad.detail.earnings.locked.launch_failed.title')
                      : t('launchpad.detail.earnings.locked.default.title')
                  }}
                </span>
              </div>
              <p
                class="leading-relaxed"
                :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
              >
                {{
                  swapLockedReason === 'launch_failed'
                    ? t('launchpad.detail.earnings.locked.launch_failed.desc')
                    : t('launchpad.detail.earnings.locked.default.desc')
                }}
              </p>
              <button
                v-if="swapLockedReason === 'node_sale' || project.status === 'node_sale'"
                type="button"
                class="mt-1.5 w-full cursor-pointer rounded-lg border py-2 text-center font-mono font-bold tracking-tight transition-all"
                :class="
                  theme.isLight
                    ? 'border-amber-300 bg-amber-100/70 text-amber-800 hover:bg-amber-100'
                    : 'border-amber-500/20 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                "
                @click="activeTab = 'node'"
              >
                {{ t('launchpad.detail.swap.navigateToNode') }}
              </button>
            </div>

            <template v-else>
              <div class="space-y-1">
                <!-- <div
                class="font-mono text-xs font-bold"
                :class="theme.isLight ? 'text-indigo-700' : 'text-sky-300'"
              >
                {{ t('launchpad.detail.earnings.title') }}
              </div> -->
                <p
                  class="text-[12px] leading-relaxed"
                  :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
                >
                  {{
                    t('launchpad.detail.earnings.desc', {
                      stableSymbol: store.stableTokenSymbol,
                      symbol: project.symbol,
                    })
                  }}
                </p>
                <p
                  v-if="nodeVestingCliffLabel !== '-' && nodeVestingTotalLabel !== '-'"
                  class="mt-1 font-mono text-[11px] text-slate-500"
                >
                  {{
                    t('launchpad.detail.earnings.vestingSchedule', {
                      cliff: nodeVestingCliffLabel,
                      total: nodeVestingTotalLabel,
                    })
                  }}
                </p>
              </div>

              <div
                v-if="!walletConnected"
                class="rounded-xl border px-3 py-3 text-[12px]"
                :class="
                  theme.isLight
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-amber-400/20 bg-amber-500/5 text-amber-200'
                "
              >
                {{ t('launchpad.detail.earnings.connectHint') }}
              </div>

              <div
                v-if="walletConnected && hasNodePosition"
                class="rounded-xl border px-3 py-3 text-[12px]"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-slate-50 text-slate-700'
                    : 'border-white/10 bg-white/[0.02] text-slate-300'
                "
              >
                <div class="flex justify-between gap-3 font-mono">
                  <span>{{ t('launchpad.detail.earnings.releaseProgress') }}</span>
                  <span class="font-bold">{{ displayNodeReleaseProgressPct.toFixed(2) }}%</span>
                </div>
                <div
                  class="mt-2 h-1.5 w-full overflow-hidden rounded-full"
                  :class="theme.isLight ? 'bg-slate-200' : 'bg-slate-950'"
                >
                  <div
                    class="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                    :style="{ width: `${nodeReleaseBarWidthPct}%` }"
                  />
                </div>
              </div>

              <div class="space-y-3">
                <div
                  class="space-y-3 rounded-xl border p-4"
                  :class="
                    theme.isLight
                      ? 'border-slate-200 bg-white/80 text-slate-800'
                      : 'border-white/10 bg-white/[0.02] text-slate-200'
                  "
                >
                  <div class="flex items-start justify-between gap-6">
                    <div class="space-y-1">
                      <div class="text-[13px] font-bold">
                        {{ t('launchpad.detail.earnings.claimFees') }}
                      </div>
                      <!-- <p
                      class="text-[12px]"
                      :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                    >
                      {{
                        t('launchpad.detail.earnings.rewardStable', {
                          stableSymbol: store.stableTokenSymbol,
                        })
                      }}
                    </p> -->
                    </div>
                    <div class="text-right font-mono text-xs font-bold">
                      {{ formatClaimAmount(claimableFeeStable) }}
                      <span class="ml-1 opacity-70">{{ store.stableTokenSymbol }}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    :disabled="
                      !!earningsActionLoading || !walletConnected || claimableFeeStable <= 0
                    "
                    class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-[10px] !text-[13px] transition-all disabled:cursor-not-allowed disabled:opacity-60"
                    :class="
                      theme.isLight
                        ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                        : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                    "
                    @click="handleNodeEarningsClaim('claim_fees')"
                  >
                    <Loader2
                      v-if="earningsActionLoading === 'claim_fees'"
                      class="h-4 w-4 shrink-0 animate-spin"
                    />
                    {{
                      earningsActionLoading === 'claim_fees'
                        ? earningsActionStatus
                        : t('launchpad.detail.earnings.claimFees')
                    }}
                  </button>
                </div>

                <div
                  class="space-y-3 rounded-xl border p-6"
                  :class="
                    theme.isLight
                      ? 'border-slate-200 bg-white/80 text-slate-800'
                      : 'border-white/10 bg-white/[0.02] text-slate-200'
                  "
                >
                  <div class="flex items-start justify-between gap-4">
                    <div class="space-y-1">
                      <div class="text-[13px] font-bold">
                        {{ t('launchpad.detail.earnings.claimTaxes') }}
                      </div>
                      <!-- <p
                      class="text-[12px]"
                      :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                    >
                      {{
                        t('launchpad.detail.earnings.rewardStable', {
                          stableSymbol: store.stableTokenSymbol,
                        })
                      }}
                    </p> -->
                    </div>
                    <div class="text-right font-mono text-xs font-bold">
                      {{ formatClaimAmount(claimableTaxStable) }}
                      <span class="ml-1 opacity-70">{{ store.stableTokenSymbol }}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    :disabled="
                      !!earningsActionLoading || !walletConnected || claimableTaxStable <= 0
                    "
                    class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-[10px] !text-[13px] transition-all disabled:cursor-not-allowed disabled:opacity-60"
                    :class="
                      theme.isLight
                        ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                        : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                    "
                    @click="handleNodeEarningsClaim('claim_taxes')"
                  >
                    <Loader2
                      v-if="earningsActionLoading === 'claim_taxes'"
                      class="h-4 w-4 shrink-0 animate-spin"
                    />
                    {{
                      earningsActionLoading === 'claim_taxes'
                        ? earningsActionStatus
                        : t('launchpad.detail.earnings.claimTaxes')
                    }}
                  </button>
                </div>

                <div
                  class="space-y-3 rounded-xl border p-4"
                  :class="
                    theme.isLight
                      ? 'border-slate-200 bg-white/80 text-slate-800'
                      : 'border-white/10 bg-white/[0.02] text-slate-200'
                  "
                >
                  <div class="flex items-start justify-between gap-6">
                    <div class="space-y-1">
                      <div class="text-[13px] font-bold">
                        {{ t('launchpad.detail.earnings.claimUnlocked') }}
                      </div>
                      <!-- <p
                      class="text-[12px]"
                      :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                    >
                      {{
                        t('launchpad.detail.earnings.rewardToken', {
                          symbol: project.symbol,
                        })
                      }}
                    </p> -->
                    </div>
                    <div class="text-right font-mono text-xs font-bold">
                      {{ formatClaimAmount(claimableUnlockedToken) }}
                      <span class="ml-1 opacity-70">{{ project.symbol }}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    :disabled="
                      !!earningsActionLoading || !walletConnected || claimableUnlockedToken <= 0
                    "
                    class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 !text-[13px] transition-all disabled:cursor-not-allowed disabled:opacity-60"
                    :class="
                      theme.isLight
                        ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                        : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                    "
                    @click="handleNodeEarningsClaim('claim_unlocked')"
                  >
                    <Loader2
                      v-if="earningsActionLoading === 'claim_unlocked'"
                      class="h-4 w-4 shrink-0 animate-spin"
                    />
                    {{
                      earningsActionLoading === 'claim_unlocked'
                        ? earningsActionStatus
                        : t('launchpad.detail.earnings.claimUnlocked')
                    }}
                  </button>
                </div>

                <!-- v-if="hasAltToken" -->
                <div
                  class="space-y-3 rounded-xl border p-4"
                  :class="
                    theme.isLight
                      ? 'border-amber-200 bg-amber-50/70 text-slate-800'
                      : 'border-amber-400/20 bg-amber-500/[0.04] text-slate-200'
                  "
                >
                  <div class="flex items-start justify-between gap-4">
                    <div class="space-y-1">
                      <div class="text-[13px] font-bold">
                        {{ t('launchpad.detail.earnings.claimAltToken') }}
                      </div>
                      <p
                        class="text-[12px]"
                        :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                      >
                        {{ t('launchpad.detail.earnings.altTokenHint') }}
                      </p>
                    </div>
                    <div class="flex-shrink-0 text-right font-mono text-xs font-bold">
                      {{ formatClaimAmount(claimableAltToken) }}
                      <span class="ml-1 opacity-70">
                        {{ altTokenDisplaySymbol }}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    :disabled="
                      !!earningsActionLoading || !walletConnected || claimableAltToken <= 0
                    "
                    class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 !text-[13px] transition-all disabled:cursor-not-allowed disabled:opacity-60"
                    :class="
                      theme.isLight
                        ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                        : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    "
                    @click="handleNodeEarningsClaim('claim_alt_token')"
                  >
                    <Loader2
                      v-if="earningsActionLoading === 'claim_alt_token'"
                      class="h-4 w-4 shrink-0 animate-spin"
                    />
                    {{
                      earningsActionLoading === 'claim_alt_token'
                        ? earningsActionStatus
                        : t('launchpad.detail.earnings.claimAltToken')
                    }}
                  </button>
                </div>
              </div>

              <div
                class="space-y-3 rounded-xl border p-4"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-white/80 text-slate-800'
                    : 'border-white/10 bg-white/[0.02] text-slate-200'
                "
              >
                <div class="space-y-1">
                  <div class="text-[13px] font-bold">
                    {{ t('launchpad.detail.earnings.lockNode.title') }}
                  </div>
                  <p
                    class="text-[12px] leading-relaxed"
                    :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                  >
                    {{ t('launchpad.detail.earnings.lockNode.desc') }}
                  </p>
                </div>

                <div
                  v-if="hasActiveNodeIdentity"
                  class="rounded-lg border px-3 py-2 text-[12px]"
                  :class="
                    theme.isLight
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-amber-400/20 bg-amber-500/5 text-amber-200'
                  "
                >
                  <div class="font-bold">
                    {{ t('launchpad.detail.earnings.lockNode.activeTitle') }}
                  </div>
                  <p class="mt-1 opacity-90">
                    {{ t('launchpad.detail.earnings.lockNode.activeDesc') }}
                  </p>
                </div>

                <div
                  v-else-if="needsClaimAltBeforeLock"
                  class="rounded-lg border px-3 py-2 text-[12px]"
                  :class="
                    theme.isLight
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-amber-400/20 bg-amber-500/5 text-amber-200'
                  "
                >
                  {{ t('launchpad.detail.earnings.lockNode.claimAltFirst') }}
                </div>

                <template v-else>
                  <div class="flex items-center justify-between gap-2 text-[12px]">
                    <span :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'">
                      {{ t('launchpad.detail.earnings.lockNode.amountLabel') }}
                    </span>
                    <span class="font-mono">
                      {{
                        t('launchpad.detail.earnings.lockNode.balance', {
                          balance: formatClaimAmount(freePledgeBalance),
                          symbol: project.symbol,
                        })
                      }}
                    </span>
                  </div>
                  <div class="flex items-center gap-2">
                    <input
                      v-model.number="lockNodeInput"
                      type="number"
                      min="0"
                      step="any"
                      class="w-full rounded-xl border px-3 py-2.5 font-mono text-xs transition-colors outline-none"
                      :class="
                        theme.isLight
                          ? 'border-slate-200 bg-white text-slate-900 focus:border-indigo-400'
                          : 'border-white/10 bg-slate-950/60 text-white focus:border-sky-400/50'
                      "
                    />
                    <button
                      type="button"
                      class="shrink-0 cursor-pointer rounded-lg border px-2 py-2 font-mono text-[11px] font-bold transition-all"
                      :class="
                        theme.isLight
                          ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          : 'border-white/10 text-slate-300 hover:bg-white/5'
                      "
                      @click="applyLockNodeAmount('min')"
                    >
                      {{ t('launchpad.detail.earnings.lockNode.useMin') }}
                    </button>
                    <button
                      type="button"
                      class="shrink-0 cursor-pointer rounded-lg border px-2 py-2 font-mono text-[11px] font-bold transition-all"
                      :class="
                        theme.isLight
                          ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          : 'border-white/10 text-slate-300 hover:bg-white/5'
                      "
                      @click="applyLockNodeAmount('max')"
                    >
                      {{ t('launchpad.detail.earnings.lockNode.useMax') }}
                    </button>
                  </div>
                  <p
                    class="font-mono text-[11px]"
                    :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                  >
                    {{
                      t('launchpad.detail.earnings.lockNode.minHint', {
                        min: formatClaimAmount(nodeTokenUnitAmount),
                        symbol: project.symbol,
                      })
                    }}
                  </p>
                  <p
                    v-if="
                      walletConnected &&
                      nodeTokenUnitAmount > 0 &&
                      freePledgeBalance < nodeTokenUnitAmount
                    "
                    class="text-[12px] text-amber-500"
                  >
                    {{
                      t('launchpad.detail.earnings.lockNode.insufficientBalance', {
                        min: formatClaimAmount(nodeTokenUnitAmount),
                        symbol: project.symbol,
                      })
                    }}
                  </p>
                  <button
                    type="button"
                    :disabled="
                      lockNodeLoading ||
                      !!earningsActionLoading ||
                      !walletConnected ||
                      nodeTokenUnitAmount <= 0 ||
                      freePledgeBalance < nodeTokenUnitAmount ||
                      lockNodeInput < nodeTokenUnitAmount ||
                      lockNodeInput > freePledgeBalance
                    "
                    class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-[10px] font-mono !text-[13px] transition-all disabled:cursor-not-allowed disabled:opacity-60"
                    :class="
                      theme.isLight
                        ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                        : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                    "
                    @click="handleLockNode"
                  >
                    <Loader2 v-if="lockNodeLoading" class="h-4 w-4 shrink-0 animate-spin" />
                    {{
                      lockNodeLoading
                        ? lockNodeStatus
                        : t('launchpad.detail.earnings.lockNode.submit')
                    }}
                  </button>
                </template>
              </div>
            </template>
          </div>

          <!-- GOVERNANCE TAB -->
          <div v-else-if="activeTab === 'governance'" class="space-y-4">
            <GovernancePanel
              :project-id="project.id"
              compact
              :show-create-form="true"
              :loading="governanceLoading"
            />
          </div>

          <!-- EVENTS TAB -->
          <div
            v-else-if="activeTab === 'events'"
            class="flex flex-grow flex-col justify-between font-mono text-xs"
          >
            <div class="max-h-[300px] space-y-3.5 overflow-y-auto pr-1">
              <template v-if="projectEvents.length">
                <div
                  v-for="act in projectEvents"
                  :key="act.id"
                  class="relative border-l pb-4 pl-5 text-left last:pb-0"
                  :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
                >
                  <div
                    class="absolute top-0.5 left-0 h-2.5 w-2.5 -translate-x-[4.5px] rounded-full shadow-md"
                    :class="
                      theme.isLight
                        ? 'bg-indigo-600 shadow-indigo-600/30'
                        : 'bg-sky-400 shadow-sky-400/50'
                    "
                  />
                  <div class="space-y-0.5">
                    <div class="flex items-center justify-between gap-2 text-[12px]">
                      <div class="flex min-w-0 items-center gap-2">
                        <span
                          class="shrink-0 rounded border px-1.5 py-0.5 text-[12px] font-bold tracking-wide uppercase"
                          :class="
                            theme.isLight
                              ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                              : 'border-sky-500/20 bg-sky-500/10 text-sky-400'
                          "
                        >
                          {{ eventTypeBadge(act.type) }}
                        </span>
                        <span
                          class="truncate font-bold"
                          :class="theme.isLight ? 'text-slate-800' : 'text-slate-200'"
                        >
                          {{ act.name }}
                        </span>
                      </div>
                      <span
                        class="shrink-0"
                        :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                      >
                        {{ act.time }}
                      </span>
                    </div>
                    <p
                      class="font-sans text-[12px] leading-relaxed"
                      :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-450'"
                    >
                      {{ act.msg }}
                    </p>
                    <div
                      v-if="act.amountStable || act.amountToken || act.actorAddress"
                      class="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-mono text-[12px]"
                      :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
                    >
                      <span v-if="act.amountStable">
                        {{ t('launchpad.detail.events.stable') }}: {{ act.amountStable }}
                        {{ store.stableTokenSymbol }}
                      </span>
                      <span v-if="act.amountToken">
                        {{ t('launchpad.detail.events.token') }}: {{ act.amountToken }}
                        {{ project.symbol }}
                      </span>
                      <span v-if="act.actorAddress">
                        {{ t('launchpad.detail.events.actor') }}:
                        {{ formatAddress(act.actorAddress) }}
                      </span>
                    </div>
                    <button
                      v-if="act.txHash"
                      type="button"
                      class="inline-flex cursor-pointer items-center gap-0.5 pt-0.5 font-mono text-[12px] underline"
                      :class="
                        theme.isLight
                          ? 'text-indigo-600 hover:text-indigo-800'
                          : 'text-sky-400 hover:text-sky-300'
                      "
                      :title="txExplorerUrl(act.txHash)"
                      @click="openTxExplorer(act.txHash)"
                    >
                      {{ act.txHash.slice(0, 10) }}...{{ act.txHash.slice(-6) }}
                      <ArrowUpRight class="inline h-3 w-3 opacity-60" />
                    </button>
                  </div>
                </div>
              </template>
              <div v-else class="py-8 text-center text-slate-500">
                {{ t('launchpad.detail.events.empty') }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- TRANSACTION TABLE -->
    <div
      id="project-transaction-records-desk"
      class="animate-fade-in space-y-4 rounded-2xl border p-6 text-left transition-all duration-300"
      :class="
        theme.isLight
          ? 'border-slate-200 bg-white text-slate-900 shadow-xs'
          : 'border-white/10 bg-[#070A08]/45 text-white'
      "
    >
      <div
        class="flex items-center justify-between border-b pb-4"
        :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
      >
        <div class="flex items-center gap-2">
          <div
            class="flex h-8 w-8 items-center justify-center rounded-lg"
            :class="
              theme.isLight
                ? 'bg-emerald-50 text-emerald-600'
                : 'bg-emerald-500/10 text-emerald-400'
            "
          >
            <RefreshCw class="animate-spin-slow h-4.5 w-4.5" />
          </div>
          <div>
            <h3
              class="font-sans text-sm font-extrabold tracking-wider uppercase"
              :class="theme.isLight ? 'font-black text-slate-950' : 'text-white'"
            >
              {{ t('launchpad.detail.txDesk.title') }}
            </h3>
            <!-- <p
              class="mt-0.5 font-mono text-[12px]"
              :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-500'"
            >
              {{ t('launchpad.detail.txDesk.desc') }}
            </p> -->
          </div>
        </div>
        <span
          class="flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[12px] font-bold select-none"
          :class="
            theme.isLight
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
              : 'border-[#10b981]/25 bg-[#10b981]/15 text-emerald-400'
          "
        >
          <span class="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-500" />
          <span>{{ t('launchpad.detail.txDesk.synced') }}</span>
        </span>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full min-w-[760px] border-collapse text-left font-mono text-xs">
          <thead>
            <tr
              class="border-b text-[12px] tracking-wider uppercase"
              :class="
                theme.isLight
                  ? 'border-slate-200 font-bold text-slate-500'
                  : 'border-white/5 text-slate-500'
              "
            >
              <th class="pt-1 pb-3 pl-2">{{ t('launchpad.detail.txDesk.columns.time') }}</th>
              <th class="pt-1 pb-3">{{ t('launchpad.detail.txDesk.columns.type') }}</th>
              <th class="pt-1 pb-3 text-right">{{ t('launchpad.detail.txDesk.columns.price') }}</th>
              <th class="pt-1 pb-3 text-right">
                {{ t('launchpad.detail.txDesk.columns.amount') }}
              </th>
              <th class="pt-1 pb-3 text-right">
                {{ t('launchpad.detail.txDesk.columns.totalValue') }}
              </th>
              <th class="pt-1 pb-3 text-center">
                {{ t('launchpad.detail.txDesk.columns.trader') }}
              </th>
              <th class="pt-1 pr-2 pb-3 text-right">
                {{ t('launchpad.detail.txDesk.columns.txHash') }}
              </th>
            </tr>
          </thead>
          <tbody
            class="divide-y"
            :class="theme.isLight ? 'divide-slate-200' : 'divide-white/[0.03]'"
          >
            <tr v-if="projectTradeHistoryLoading && !projectTransactions.length">
              <td
                colspan="7"
                class="px-2 py-10 text-center font-sans text-xs"
                :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
              >
                {{ t('launchpad.detail.txDesk.loading') }}
              </td>
            </tr>
            <tr v-else-if="!projectTransactions.length">
              <td
                colspan="7"
                class="px-2 py-10 text-center font-sans text-xs"
                :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
              >
                {{ t('launchpad.detail.txDesk.empty') }}
              </td>
            </tr>
            <tr
              v-for="tx in projectTransactions"
              :key="tx.id"
              class="transition-colors"
              :class="theme.isLight ? 'hover:bg-slate-50' : 'hover:bg-white/[0.02]'"
            >
              <td
                class="px-2 py-3 font-sans"
                :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'"
              >
                {{ tx.timestamp }}
              </td>
              <td class="py-3">
                <span
                  class="inline-block rounded border px-2 py-0.5 text-[12px] font-bold tracking-wide"
                  :class="txDirection(tx).class"
                >
                  {{ txDirection(tx).label }}
                </span>
              </td>
              <td
                class="py-3 text-right font-bold"
                :class="theme.isLight ? 'font-extrabold text-slate-900' : 'text-slate-200'"
              >
                {{ txPrice(tx) }}
              </td>
              <td
                class="py-3 text-right font-semibold"
                :class="theme.isLight ? 'text-slate-900' : 'text-white'"
              >
                <template v-if="isPledgeTxRow(tx) && tx.summary">
                  <div
                    class="space-y-0.5 text-left text-[12px] leading-relaxed font-normal text-slate-500"
                  >
                    <div v-for="(line, index) in tx.summary.split('\n')" :key="index">
                      {{ line }}
                    </div>
                  </div>
                </template>
                <template v-else>
                  <span v-if="Number(tx.amount) > 0">{{ txTokenSign(tx) }}</span>
                  {{ formatTxAmount(tx.amount) }}
                  <span class="text-[12px] text-slate-500 uppercase">{{ project.symbol }}</span>
                </template>
              </td>
              <td
                class="py-3 text-right font-extrabold"
                :class="theme.isLight ? 'text-indigo-600' : 'text-[#f7d794]'"
              >
                <template v-if="isPledgeTxRow(tx) && tx.summary">-</template>
                <template v-else-if="Number(tx.valueUsd) > 0">
                  <span>{{ txStableSign(tx) }}</span>
                  {{ tx.valueUsd }}
                  <span class="text-[12px] font-normal text-slate-500 uppercase">
                    {{ store.stableTokenSymbol }}
                  </span>
                </template>
                <template v-else>-</template>
              </td>
              <td class="py-3 text-center">
                <button
                  type="button"
                  class="group inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 transition-all"
                  :class="
                    theme.isLight
                      ? 'border-slate-200 bg-slate-50 text-slate-700 shadow-2xs hover:bg-slate-100 hover:text-slate-950'
                      : 'border-white/5 bg-white/[0.02] text-slate-300 hover:bg-white/10 hover:text-white'
                  "
                  @click="handleCopy(`addr-${tx.id}`, tx.userAddress)"
                >
                  <span class="font-mono text-[12px] select-all">{{ tx.userAddress }}</span>
                  <Check v-if="copiedId === `addr-${tx.id}`" class="h-3 w-3 text-emerald-500" />
                  <Copy
                    v-else
                    class="h-3 w-3"
                    :class="
                      theme.isLight
                        ? 'text-slate-400 group-hover:text-slate-600'
                        : 'text-slate-500 group-hover:text-slate-300'
                    "
                  />
                </button>
              </td>
              <td class="py-3 pr-2 text-right">
                <button
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-0.5 font-mono text-[12px] underline"
                  :class="
                    theme.isLight
                      ? 'text-indigo-600 hover:text-indigo-800'
                      : 'text-sky-400 hover:text-sky-300'
                  "
                  :disabled="!tx.txHash"
                  :title="txExplorerUrl(tx.txHash)"
                  @click="openTxExplorer(tx.txHash)"
                >
                  <span>
                    {{ tx.txHash ? `${tx.txHash.slice(0, 6)}...${tx.txHash.slice(-4)}` : '0xDemo' }}
                  </span>
                  <ArrowUpRight
                    class="inline h-3 w-3 opacity-60"
                    :class="theme.isLight ? 'text-indigo-500' : 'text-sky-400'"
                  />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <PointsPagination
        class="mt-4 px-2"
        :total="projectTradePagination.total"
        :page="projectTradePagination.page"
        :page-size="projectTradePagination.pageSize"
        :total-pages="projectTradePagination.totalPages"
        :has-previous-page="projectTradePagination.hasPreviousPage"
        :has-next-page="projectTradePagination.hasNextPage"
        :item-count="projectTransactions.length"
        :loading="projectTradeHistoryLoading"
        @change="handleProjectTradePageChange"
      />
    </div>
  </div>

  <div v-else class="py-20 text-center font-mono text-slate-500">
    {{ t('launchpad.detail.notFound') }}
    <button type="button" class="mx-auto mt-4 block text-sky-500 underline" @click="goBack">
      {{ t('launchpad.detail.backToBoard') }}
    </button>
  </div>
</template>
