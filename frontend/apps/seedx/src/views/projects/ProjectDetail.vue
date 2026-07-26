<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import { applySlippage, applySlippageCeiling, config as web3Config } from '@packages/web3';
import { message } from 'ant-design-vue';
import {
  AlertCircle,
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
  Shield,
  UserCheck,
} from 'lucide-vue-next';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { fetchPledgeBuyRange, fetchTxStatus, previewPledge } from '@/api';
import GovernancePanel from '@/components/launchpad/GovernancePanel.vue';
import KLineChart from '@/components/launchpad/KLineChart.vue';
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useClipboard } from '@/hooks';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { PledgeBuyRangeResult, QuotePledgeResult } from '@/types/api';
import type { TxHistory } from '@/types/launchpad';
import {
  formatTradeUnitPrice,
  mapPledgeReasonCode,
  resolveNodeTokenUnitPrice,
  resolvePledgePreviewError,
  resolveTradeUnitPrice,
} from '@/utils/projectMapper';
import { getTxAmountSign } from '@/utils/txMapper';

type ActiveTab = 'swap' | 'node' | 'pledge' | 'capsule' | 'governance' | 'events';
type SwapInputAsset = 'cash' | 'token';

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
const swapInputAsset = ref<SwapInputAsset>('cash');
const swapAmount = ref(100);
const nodeInput = ref(1);
const swapLoading = ref(false);
const swapStatus = ref('');
const nodePurchaseLoading = ref(false);
const nodePurchaseStatus = ref('');
const nodeActionLoading = ref(false);
const nodeActionStatus = ref('');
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

const project = computed(() => store.getProjectById(route.params.id as string));
const projectPosition = computed(() => {
  const id = project.value?.id;
  return id ? store.getPositionByProject(id) : null;
});
const hasAltToken = computed(() => {
  const address = project.value?.altTokenAddress?.toLowerCase();
  return !!address && address !== '0x0000000000000000000000000000000000000000';
});
const altTokenPerNodeAmount = computed(() => Number(project.value?.altTokenPerNode || 0));
const nodeAltTokenRequired = computed(() => nodeInput.value * altTokenPerNodeAmount.value);
const claimableAltToken = computed(() => Number(projectPosition.value?.claimableAltToken || 0));
const projectPool = computed(() => {
  const id = project.value?.id;
  return id ? store.getPoolByProject(id) : undefined;
});
const infinityPosition = computed(
  () => projectPool.value?.uniswapV4Position || projectPool.value?.infinityPosition || null,
);
const poolAnnouncements = computed(() => projectPool.value?.recentAnnouncements || []);
const poolEvents = computed(() => projectPool.value?.recentPoolEvents || []);

onMounted(async () => {
  const projectId = route.params.id as string;
  if (!projectId) return;

  detailLoading.value = true;
  try {
    await store.loadProjectDetail(projectId);
    if (store.walletConnected) {
      await store.refreshTokenBalance(projectId);
    }
    if (canGovern.value) {
      await loadProjectGovernance();
    }
    const phase = project.value?.lifecycleState || project.value?.status;
    if (phase === 'graduating' || phase === 'graduated') {
      await loadProjectPool();
    }
  } catch (error: any) {
    message.error(error?.response?.data?.message || error?.message || 'Failed to load project');
  } finally {
    detailLoading.value = false;
  }
});

watch(
  () => project.value?.status,
  (status) => {
    if (!tabInitialized.value && status) {
      activeTab.value = status === 'node_sale' ? 'node' : 'swap';
      tabInitialized.value = true;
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
      swapInputAsset.value,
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
          const inputAsset = swapInputAsset.value;
          const quote =
            inputAsset === 'cash'
              ? await store.quoteBuy(p.id, amount)
              : await store.quoteBuyByToken(p.id, amount);
          if (requestId !== quoteRequestId) return;
          buyQuote.value =
            inputAsset === 'cash'
              ? { tokenOut: 'tokenOut' in quote ? quote.tokenOut : '', cashIn: amount }
              : {
                  tokenOut:
                    'tokenOut' in quote && quote.tokenOut ? String(quote.tokenOut) : amount,
                  cashIn: 'cashIn' in quote ? quote.cashIn : '',
                };
        } else if (canCurveSell.value && store.walletAddress) {
          const tokenBalance = freePledgeBalance.value;
          if (tokenBalance <= 0) {
            sellQuote.value = null;
            sellQuoteError.value =
              lang.value === 'zh'
                ? `当前没有可卖出的 ${p.symbol}。`
                : `No ${p.symbol} available to sell.`;
            return;
          }

          if (swapAmount.value <= 0) {
            sellQuote.value = null;
            sellQuoteError.value = '';
            return;
          }

          const inputAsset = swapInputAsset.value;
          if (inputAsset === 'token' && swapAmount.value > tokenBalance) {
            sellQuote.value = null;
            sellQuoteError.value =
              lang.value === 'zh'
                ? `卖出数量超过可用余额（${tokenBalance} ${p.symbol}）。`
                : `Sell amount exceeds available balance (${tokenBalance} ${p.symbol}).`;
            return;
          }

          const amount = String(swapAmount.value);
          const quote =
            inputAsset === 'token'
              ? await store.quoteSell(p.id, amount, undefined, { showError: false })
              : await store.quoteSellByCash(p.id, amount, undefined, { showError: false });
          if (requestId !== quoteRequestId) return;

          if (inputAsset === 'cash') {
            const tokenIn = Number('tokenIn' in quote ? quote.tokenIn : 0);
            if (Number.isFinite(tokenIn) && tokenIn > tokenBalance) {
              sellQuote.value = null;
              sellQuoteError.value =
                lang.value === 'zh'
                  ? `目标稳定币金额所需 Token 超过可用余额（${tokenBalance} ${p.symbol}）。`
                  : `Required tokens exceed available balance (${tokenBalance} ${p.symbol}).`;
              return;
            }
          }

          sellQuoteError.value = '';
          sellQuote.value =
            inputAsset === 'token'
              ? { cashOut: 'cashOut' in quote ? quote.cashOut : '', tokenIn: amount }
              : { cashOut: amount, tokenIn: 'tokenIn' in quote ? quote.tokenIn : '' };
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
          sellQuoteError.value =
            apiMessage ||
            (lang.value === 'zh' ? '卖出报价失败。' : 'Sell quote failed.');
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
            (lang.value === 'zh'
              ? '当前质押数量下没有合法买入区间，请减少质押数量。'
              : 'No valid buy range for this pledge amount; reduce pledgeToken.');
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

onUnmounted(() => {
  if (quoteTimer) clearTimeout(quoteTimer);
  if (pledgeQuoteTimer) clearTimeout(pledgeQuoteTimer);
  if (pledgeRangeTimer) clearTimeout(pledgeRangeTimer);
  quoteRequestId += 1;
  pledgeQuoteRequestId += 1;
  pledgeRangeRequestId += 1;
});

const DEFAULT_BUY_CASH = 100;

/** 按默认 100U 买入报价，得到对应 Token 数量作为 Token 输入默认值 */
async function resolveDefaultBuyTokenAmount(): Promise<number> {
  const p = project.value;
  const cashIn = String(DEFAULT_BUY_CASH);

  if (p?.id) {
    try {
      const quote = await store.quoteBuy(p.id, cashIn);
      const tokenOut = Number(quote.tokenOut);
      if (Number.isFinite(tokenOut) && tokenOut > 0) return tokenOut;
    } catch {
      // fallback below
    }
  }

  const price = Number(p?.currentPrice || p?.floorPrice || 0);
  if (price > 0) return Math.ceil(DEFAULT_BUY_CASH / price - 1e-9) || 1;
  return 1;
}

/** 稳定币默认 100；Token 默认按 100U 反算 */
async function applyBuyInputDefault() {
  if (swapType.value !== 'buy') return;
  if (!project.value?.id) return;

  if (swapInputAsset.value === 'cash') {
    swapAmount.value = DEFAULT_BUY_CASH;
    return;
  }

  swapAmount.value = await resolveDefaultBuyTokenAmount();
}

/** 切到卖出时优先按 Token 数量，并钳制到可用余额 */
function applySellInputDefault() {
  if (swapType.value !== 'sell') return;
  swapInputAsset.value = 'token';
  const bal = freePledgeBalance.value;
  if (bal <= 0) {
    swapAmount.value = 0;
    return;
  }
  if (!(swapAmount.value > 0) || swapAmount.value > bal) {
    swapAmount.value = bal;
  }
}

async function setSwapInputAsset(asset: SwapInputAsset) {
  if (swapInputAsset.value === asset) return;

  // 买入切换输入币种时，先落到按 100U 对齐的默认值再切换
  if (swapType.value === 'buy') {
    if (asset === 'cash') {
      swapAmount.value = DEFAULT_BUY_CASH;
      swapInputAsset.value = 'cash';
      return;
    }
    swapAmount.value = await resolveDefaultBuyTokenAmount();
    swapInputAsset.value = 'token';
    return;
  }

  swapInputAsset.value = asset;
  if (asset === 'token') {
    const bal = freePledgeBalance.value;
    if (bal <= 0) {
      swapAmount.value = 0;
    } else if (swapAmount.value > bal) {
      swapAmount.value = bal;
    }
  }
}

watch(
  () => swapType.value,
  (type) => {
    if (type === 'buy') {
      void applyBuyInputDefault();
    } else {
      applySellInputDefault();
    }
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

const pledgeTokenRangeHint = computed(() => {
  const max = pledgeTokenMax.value;
  if (lang.value === 'zh') {
    return max > 0
      ? `输入范围：大于 0，且 ≤ ${formatPledgeRangeNum(max)}（当前项目 Token 可用余额）`
      : '输入范围：大于 0，且不超过可用余额';
  }
  return max > 0
    ? `Range: > 0 and ≤ ${formatPledgeRangeNum(max)} (available project token balance)`
    : 'Range: > 0, and not exceeding available balance';
});

const buyTokenRangeHint = computed(() => {
  const range = pledgeBuyRange.value;
  if (pledgeRangeLoading.value) {
    return lang.value === 'zh' ? '正在计算可输入买入范围…' : 'Calculating buy range…';
  }
  if (!range) {
    return lang.value === 'zh'
      ? '请先输入质押数量并连接钱包，以获取链上精确买入范围。'
      : 'Enter pledge amount and connect wallet to load the on-chain buy range.';
  }
  if (!range.rangeAvailable) {
    return (
      pledgeRangeError.value ||
      (lang.value === 'zh'
        ? '当前质押数量下没有合法买入区间。'
        : 'No valid buy range for the current pledge amount.')
    );
  }
  const { min, max } = buyTokenRange.value;
  if (lang.value === 'zh') {
    return max != null
      ? `本次新增买入可输入范围：${formatPledgeRangeNum(min)} – ${formatPledgeRangeNum(max)}（协议上限 ${formatPledgeRangeNum(range.maxBuyToken)}，余额可支付 ${formatPledgeRangeNum(range.maxAffordableBuyToken)}）`
      : `本次新增买入可输入范围：≥ ${formatPledgeRangeNum(min)}`;
  }
  return max != null
    ? `Buy range: ${formatPledgeRangeNum(min)} – ${formatPledgeRangeNum(max)} (protocol max ${formatPledgeRangeNum(range.maxBuyToken)}, affordable ${formatPledgeRangeNum(range.maxAffordableBuyToken)})`
    : `Buy range: ≥ ${formatPledgeRangeNum(min)}`;
});

const timeline = computed(() => store.timeline);

const TX_EVENT_TYPES = new Set(['Buy', 'Sell', 'NodeSubscribed', 'PledgeCreated', 'Unpledged']);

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
  const p = project.value;
  if (!p) return [];

  return rawProjectEvents.value
    .map((item) => mapEventToTransaction(item))
    .filter((item): item is TxHistory => item !== null)
    .slice(0, 20);
});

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
    { id: 'swap', label: lang.value === 'zh' ? '兑换交易' : 'Swap' },
    { id: 'node', label: lang.value === 'zh' ? '节点认购' : 'Nodes' },
    { id: 'pledge', label: lang.value === 'zh' ? '质押加仓' : 'Pledge Buy' },
    { id: 'capsule', label: lang.value === 'zh' ? 'LP分税' : 'LP splits' },
  ];

  // if (project.value?.status === 'curve_trading' || project.value?.status === 'graduated') {
  //   items.push({ id: 'governance', label: lang.value === 'zh' ? '链上治理' : 'Governance' });
  // }

  // items.push({ id: 'events', label: lang.value === 'zh' ? '时下实况' : 'Timeline' });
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

const swapLockedReason = computed(() => {
  const state = project.value?.lifecycleState;
  if (state === 'node_sale' || state === 'launch_failed' || state === 'graduating' || state === 'graduated') {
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

const canTriggerGraduation = computed(
  () => graduationFeatureEnabled.value && graduationPhase.value === 'trading',
);
const canExecuteGraduation = computed(
  () => graduationFeatureEnabled.value && graduationPhase.value === 'graduating',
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
    return lang.value === 'zh'
      ? '请先刷新池状态以获取待收取预览。'
      : 'Refresh pool status to load collect preview.';
  }
  if (preview.unavailableReason) return preview.unavailableReason;
  if (preview.dataSource === 'unavailable') {
    return lang.value === 'zh' ? '待收取预览暂不可用。' : 'Collect preview unavailable.';
  }
  if (!preview.canCollect) {
    return lang.value === 'zh' ? '当前无待收取代币。' : 'No claimable fees right now.';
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

async function loadProjectGovernance() {
  const p = project.value;
  if (!p?.id || !canGovern.value) return;

  governanceLoading.value = true;
  try {
    await store.loadGovernanceSummary(p.id);
  } catch (error: any) {
    message.error(
      error?.response?.data?.message || error?.message || (lang.value === 'zh' ? '治理数据加载失败' : 'Failed to load governance'),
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
      error?.response?.data?.message || error?.message ||
        (lang.value === 'zh' ? '毕业池数据加载失败' : 'Failed to load graduation pool'),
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

async function handleGraduationAction(
  action: 'trigger_graduation' | 'execute_graduation' | 'collect_and_distribute',
) {
  const p = project.value;
  if (!p) return;

  if (!walletConnected.value) {
    message.warning(lang.value === 'zh' ? '请先连接钱包。' : 'Please connect your wallet first.');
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
        collectUnavailableReason.value ||
          (lang.value === 'zh' ? '当前无待收取代币。' : 'No claimable fees right now.'),
      );
      return;
    }
  }

  graduationLoading.value = true;
  graduationStatus.value = lang.value === 'zh' ? '等待钱包签名...' : 'Awaiting wallet signature...';

  try {
    const txHash = await store.executeProjectAction(p.id, action);
    if (action === 'collect_and_distribute') {
      await loadProjectPool();
      let distributed = false;
      try {
        const status = await fetchTxStatus(txHash);
        distributed = (status.events || []).some(
          (event) => event.eventName === 'LPFeeDistributed',
        );
      } catch {
        distributed = false;
      }
      if (distributed) {
        showSuccess(
          lang.value === 'zh'
            ? '外部池手续费已完成收取并分配。'
            : 'External pool fees collected and distributed.',
        );
      } else {
        message.warning(
          lang.value === 'zh'
            ? '交易已上链，但未检测到 LPFeeDistributed 事件，请刷新池状态确认，勿重复提示已完成分配。'
            : 'Tx confirmed but LPFeeDistributed was not detected. Refresh pool status; do not treat as distributed.',
        );
      }
      return;
    }

    const successMap = {
      trigger_graduation:
        lang.value === 'zh'
          ? '毕业公告已发起，公告等待期结束后可执行迁移。'
          : 'Graduation announcement submitted. Execute after the notice period.',
      execute_graduation:
        lang.value === 'zh'
          ? '毕业迁移已执行，外部池信息将随索引同步更新。'
          : 'Graduation migration executed. External pool details will sync shortly.',
    };
    showSuccess(successMap[action]);
  } catch (error: any) {
    const code = error?.code ?? error?.response?.data?.code;
    if (action === 'collect_and_distribute' && code === 20013) {
      await loadProjectPool();
      message.warning(
        lang.value === 'zh' ? '当前无待收取代币。' : 'No claimable fees right now.',
      );
      return;
    }
    message.error(
      error?.response?.data?.message || error?.message || (lang.value === 'zh' ? '毕业操作失败' : 'Graduation action failed'),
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
    message.warning(lang.value === 'zh' ? '请先连接钱包。' : 'Please connect your wallet first.');
    return;
  }

  if (swapAmount.value <= 0) {
    message.warning(
      lang.value === 'zh' ? '请输入有效的交易数量。' : 'Please enter a valid swap quantity.',
    );
    return;
  }

  if (swapType.value === 'buy' && !canCurveBuy.value) {
    message.warning(
      lang.value === 'zh'
        ? '当前项目状态不支持曲线买入。'
        : 'Curve buy is not available in the current project state.',
    );
    return;
  }

  if (swapType.value === 'sell' && !canCurveSell.value) {
    message.warning(
      lang.value === 'zh'
        ? '当前项目状态不支持曲线卖出。'
        : 'Curve sell is not available in the current project state.',
    );
    return;
  }

  if (swapType.value === 'sell') {
    const tokenBalance = freePledgeBalance.value;
    if (tokenBalance <= 0) {
      message.warning(
        lang.value === 'zh'
          ? `当前没有可卖出的 ${p.symbol}。`
          : `No ${p.symbol} available to sell.`,
      );
      return;
    }
    if (swapInputAsset.value === 'token' && swapAmount.value > tokenBalance) {
      message.warning(
        lang.value === 'zh'
          ? `卖出数量超过可用余额（${tokenBalance} ${p.symbol}）。`
          : `Sell amount exceeds available balance (${tokenBalance} ${p.symbol}).`,
      );
      return;
    }
  }

  swapLoading.value = true;
  swapStatus.value = lang.value === 'zh' ? '正在准备交易...' : 'Preparing transaction...';

  try {
    if (swapType.value === 'buy') {
      const amount = String(swapAmount.value);
      let quote = buyQuote.value;
      if (!quote) {
        if (swapInputAsset.value === 'cash') {
          quote = {
            cashIn: amount,
            tokenOut: (await store.quoteBuy(p.id, amount)).tokenOut,
          };
        } else {
          const byToken = await store.quoteBuyByToken(p.id, amount);
          quote = {
            cashIn: byToken.cashIn,
            tokenOut: byToken.tokenOut || amount,
          };
        }
      }
      const minTokenOut = applySlippage(quote.tokenOut, 100);

      swapStatus.value =
        lang.value === 'zh' ? '等待钱包签名交易...' : 'Awaiting wallet signature...';

      await store.executeProjectAction(p.id, 'buy', {
        cashIn: quote.cashIn,
        minTokenOut,
      });

      showSuccess(
        lang.value === 'zh'
          ? `买入成功，预计获得 ${quote.tokenOut} ${p.symbol}。`
          : `Buy submitted. Expected ${quote.tokenOut} ${p.symbol}.`,
      );
    } else {
      const amount = String(swapAmount.value);
      let quote = sellQuote.value;
      if (!quote) {
        quote =
          swapInputAsset.value === 'token'
            ? {
                cashOut: (
                  await store.quoteSell(p.id, amount, undefined, { showError: false })
                ).cashOut,
                tokenIn: amount,
              }
            : {
                cashOut: amount,
                tokenIn: (
                  await store.quoteSellByCash(p.id, amount, undefined, { showError: false })
                ).tokenIn,
              };
      }
      if (Number(quote.tokenIn) > freePledgeBalance.value) {
        message.warning(
          lang.value === 'zh'
            ? `卖出数量超过可用余额（${freePledgeBalance.value} ${p.symbol}）。`
            : `Sell amount exceeds available balance (${freePledgeBalance.value} ${p.symbol}).`,
        );
        return;
      }
      const minCashOut = applySlippage(quote.cashOut, 100);

      swapStatus.value =
        lang.value === 'zh' ? '等待钱包签名交易...' : 'Awaiting wallet signature...';

      await store.executeProjectAction(p.id, 'sell', {
        tokenIn: quote.tokenIn,
        minCashOut,
      });

      showSuccess(
        lang.value === 'zh'
          ? `卖出成功，预计获得 ${quote.cashOut} ${store.stableTokenSymbol}。`
          : `Sell submitted. Expected ${quote.cashOut} ${store.stableTokenSymbol}.`,
      );
    }
  } catch (error: any) {
    message.error(error?.response?.data?.message || error?.message || (lang.value === 'zh' ? '交易失败' : 'Transaction failed'));
  } finally {
    swapLoading.value = false;
  }
}

async function handleNodePurchase() {
  const p = project.value;
  if (!p) return;

  if (!walletConnected.value) {
    message.warning(lang.value === 'zh' ? '请先连接钱包。' : 'Please connect your wallet first.');
    return;
  }

  if (nodeInput.value <= 0 || !Number.isInteger(nodeInput.value) || nodeInput.value > 100) {
    message.warning(
      lang.value === 'zh'
        ? '单笔节点数量必须为 1–100 的整数。'
        : 'Node amount must be an integer between 1 and 100.',
    );
    return;
  }

  const avail = p.totalNodes - p.soldNodes;
  if (nodeInput.value > avail) {
    message.warning(
      lang.value === 'zh' ? `剩余节点额度仅 ${avail} 个。` : `Only ${avail} node licenses remain.`,
    );
    return;
  }

  const cost = nodeInput.value * p.nodePrice;
  if (!hasAltToken.value && walletBalance.value.usdt < cost) {
    message.warning(
      lang.value === 'zh'
        ? `${store.stableTokenSymbol} 余额不足，需要 ${cost}，当前 ${walletBalance.value.usdt}。`
        : `Insufficient ${store.stableTokenSymbol} balance. Need ${cost}, have ${walletBalance.value.usdt}.`,
    );
    return;
  }

  nodePurchaseLoading.value = true;
  nodePurchaseStatus.value =
    lang.value === 'zh' ? '正在准备认购交易...' : 'Preparing subscription transaction...';

  try {
    nodePurchaseStatus.value =
      lang.value === 'zh' ? '等待钱包签名认购交易...' : 'Awaiting wallet signature...';

    const prevSold = p.soldNodes;
    const purchased = nodeInput.value;

    await store.executeProjectAction(p.id, 'subscribe_node', {
      nodeAmount: purchased,
    });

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

    showSuccess(
      lang.value === 'zh'
        ? `已成功认购 ${purchased} 个节点。`
        : `Successfully subscribed to ${purchased} node(s).`,
    );
  } catch (error: any) {
    message.error(error?.response?.data?.message || error?.message || (lang.value === 'zh' ? '认购失败' : 'Subscription failed'));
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
    message.warning(lang.value === 'zh' ? '请先连接钱包。' : 'Please connect your wallet first.');
    return;
  }

  if (action === 'mark_launch_failed' && !canMarkLaunchFailed.value) {
    const p = project.value;
    if (p && p.lifecycleState === 'node_sale' && !isNodeSaleExpired.value) {
      message.warning(
        lang.value === 'zh'
          ? `节点认购尚未截止，截止后可标记失败${nodeSaleDeadlineText.value ? `（${nodeSaleDeadlineText.value}）` : ''}。`
          : `Node sale has not ended yet. Mark launch failed after the deadline${nodeSaleDeadlineText.value ? ` (${nodeSaleDeadlineText.value})` : ''}.`,
      );
      return;
    }
    if (p && p.soldNodes >= p.totalNodes) {
      message.warning(
        lang.value === 'zh'
          ? '节点已全部售罄，无法标记预售失败。'
          : 'All nodes are sold out. Launch cannot be marked as failed.',
      );
      return;
    }
    message.warning(
      lang.value === 'zh'
        ? '当前项目状态不支持标记预售失败。'
        : 'Mark launch failed is not available in the current project state.',
    );
    return;
  }

  nodeActionLoading.value = true;
  nodeActionStatus.value = lang.value === 'zh' ? '等待钱包签名...' : 'Awaiting wallet signature...';

  try {
    await store.executeProjectAction(p.id, action);
    const successMap = {
      mark_launch_failed:
        lang.value === 'zh' ? '已标记预售失败。' : 'Launch marked as failed.',
      claim_refund:
        lang.value === 'zh'
          ? `${store.stableTokenSymbol} 退款领取已提交。`
          : `${store.stableTokenSymbol} refund claim submitted.`,
      claim_alt_token:
        lang.value === 'zh' ? '附带资产领取已提交。' : 'Attached asset claim submitted.',
    };
    showSuccess(successMap[action]);
  } catch (error: any) {
    message.error(error?.response?.data?.message || error?.message || (lang.value === 'zh' ? '操作失败' : 'Action failed'));
  } finally {
    nodeActionLoading.value = false;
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
    message.warning(lang.value === 'zh' ? '请先连接钱包。' : 'Please connect your wallet first.');
    return;
  }

  if (pledgeInput.value <= 0 || buyTokenInput.value <= 0) {
    message.warning(
      lang.value === 'zh'
        ? '请同时输入质押数量与本次新增买入数量。'
        : 'Enter both pledgeToken and buyToken amounts.',
    );
    return;
  }

  if (!pledgeBuyRange.value?.rangeAvailable) {
    message.warning(
      pledgeRangeError.value ||
        (lang.value === 'zh'
          ? '当前质押数量下没有合法买入区间。'
          : 'No valid buy range for the current pledge amount.'),
    );
    return;
  }

  const min = Number(pledgeBuyRange.value.minBuyToken);
  const max = Number(
    pledgeBuyRange.value.effectiveMaxBuyToken || pledgeBuyRange.value.maxBuyToken,
  );
  if (buyTokenInput.value < min || buyTokenInput.value > max) {
    message.warning(
      lang.value === 'zh'
        ? `本次新增买入须在 ${formatPledgeRangeNum(min)} – ${formatPledgeRangeNum(max)} 范围内。`
        : `Buy amount must be within ${formatPledgeRangeNum(min)} – ${formatPledgeRangeNum(max)}.`,
    );
    return;
  }

  if (pledgeInput.value > buyTokenInput.value) {
    message.warning(
      lang.value === 'zh' ? '质押数量不能大于本次新增买入数量。' : 'pledgeToken must be <= buyToken.',
    );
    return;
  }

  if (!canPledge.value) {
    message.warning(
      lang.value === 'zh'
        ? '当前项目尚未进入曲线交易阶段，节点售罄后才可质押买入。'
        : 'Pledge buy is only available after the project enters trading. Complete node sale first.',
    );
    return;
  }

  pledgeLockLoading.value = true;
  pledgeLockStatus.value =
    lang.value === 'zh' ? '正在准备质押交易...' : 'Preparing pledge transaction...';

  try {
    pledgeLockStatus.value =
      lang.value === 'zh' ? '等待钱包签名质押交易...' : 'Awaiting wallet signature...';

    const pledgeToken = String(pledgeInput.value);
    const buyToken = String(buyTokenInput.value);
    const preview = await previewPledge(p.id, pledgeToken, buyToken, { showError: false });

    if (Number(preview.selfPayPct) < 20) {
      message.warning(
        lang.value === 'zh'
          ? `自付比例 ${preview.selfPayPct}% 低于 20%，请提高买入量或减少质押信用。`
          : `Self-pay ratio ${preview.selfPayPct}% is below 20%. Increase buyToken or reduce pledge.`,
      );
      return;
    }

    const maxUserPay = (
      applySlippageCeiling as (value: string, bps: number, decimals: number) => string
    )(
      preview.userPayStable,
      100,
      store.publicConfig?.stableTokenDecimals ?? 6,
    );

    await store.executeProjectAction(p.id, 'pledge_buy', {
      pledgeToken,
      buyToken,
      maxUserPay,
    });

    showSuccess(
      lang.value === 'zh'
        ? `质押加仓 ${pledgeInput.value} / 买入 ${buyTokenInput.value} ${p.symbol} 已提交。`
        : `Pledge-buy ${pledgeInput.value} / ${buyTokenInput.value} ${p.symbol} submitted.`,
    );
  } catch (error: any) {
    message.error(
      resolvePledgePreviewError(error, lang.value) ||
        error?.response?.data?.message ||
        error?.message ||
        (lang.value === 'zh' ? '质押失败' : 'Pledge failed'),
    );
  } finally {
    pledgeLockLoading.value = false;
  }
}

function statusLabel(status: string) {
  if (status === 'node_sale') return t('launchpad.detail.tag.nodesale');
  if (status === 'curve_trading') return t('launchpad.detail.tag.curve');
  if (status === 'graduated') return t('launchpad.detail.tag.graduated');
  if (status === 'upcoming') return t('launchpad.detail.tag.upcoming');
  return status.replace('_', ' ');
}

function txDirection(tx: TxHistory) {
  const isBuy = tx.type === 'buy';
  const isSell = tx.type === 'sell';
  const isNode = tx.type === 'node_buy' || tx.type === 'node';
  const isUnpledge = tx.type === 'unpledge';

  if (isBuy) {
    return {
      label: lang.value === 'zh' ? '买入 Buy' : 'BUY',
      class: theme.value.isLight
        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
        : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
    };
  }
  if (isSell) {
    return {
      label: lang.value === 'zh' ? '卖出 Sell' : 'SELL',
      class: theme.value.isLight
        ? 'bg-rose-50 border-rose-250 text-rose-800'
        : 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
    };
  }
  if (isNode) {
    return {
      label: lang.value === 'zh' ? '申购 Node' : 'NODE BUY',
      class: theme.value.isLight
        ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
        : 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
    };
  }
  if (isUnpledge) {
    return {
      label: lang.value === 'zh' ? '解押 Unpledge' : 'UNPLEDGE',
      class: theme.value.isLight
        ? 'bg-rose-50 border-rose-250 text-rose-800'
        : 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
    };
  }
  return {
    label: lang.value === 'zh' ? '质押 Pledge' : 'PLEDGE',
    class: theme.value.isLight
      ? 'bg-amber-50 border-amber-250 text-amber-805'
      : 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
  };
}

function txPrice(tx: TxHistory) {
  return tx.price || '-';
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
  if (type === 'ProjectCreated') {
    return lang.value === 'zh' ? '创建' : 'CREATE';
  }
  if (type === 'NodeSubscribed') {
    return lang.value === 'zh' ? '节点' : 'NODE';
  }
  if (type === 'Buy') {
    return lang.value === 'zh' ? '买入' : 'BUY';
  }
  if (type === 'Sell') {
    return lang.value === 'zh' ? '卖出' : 'SELL';
  }
  if (type === 'TradingStarted') {
    return lang.value === 'zh' ? '开盘' : 'OPEN';
  }
  if (type === 'GraduationAnnounced') {
    return lang.value === 'zh' ? '公告' : 'NOTICE';
  }
  if (type === 'GraduationExecuted') {
    return lang.value === 'zh' ? '毕业' : 'GRAD';
  }
  if (type === 'LPFeeDistributed') {
    return lang.value === 'zh' ? '分配' : 'FEES';
  }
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
    {{ lang === 'zh' ? '加载项目详情...' : 'Loading project details...' }}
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
      <span>{{ lang === 'zh' ? '返回项目大厅' : 'Return to Project Board' }}</span>
    </button>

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
              {{ lang === 'zh' ? '发起人地址' : 'Creator address' }}:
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
                class="flex flex-wrap items-center gap-x-3 gap-y-1 text-3xl font-semibold tracking-tight sm:text-5xl"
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
                <span>{{ lang === 'zh' ? 'Token 地址' : 'Token address' }}</span>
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
        </div>

        <div
          class="space-y-4 rounded-2xl border p-6 font-mono text-xs transition-all duration-300 lg:col-span-4"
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
              class="text-[12px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{
                project.status === 'node_sale'
                  ? lang === 'zh'
                    ? '单节点认购价格'
                    : 'Node License Price'
                  : lang === 'zh'
                    ? '当前资产价格估值'
                    : 'Current Asset Valuation'
              }}
            </span>
            <span
              class="text-lg font-bold"
              :class="theme.isLight ? 'text-slate-950' : 'text-white'"
            >
              ${{
                project.status === 'node_sale'
                  ? project.nodePrice.toFixed(2)
                  : project.currentPrice.toFixed(6)
              }}
            </span>
          </div>
          <div
            v-if="project.status === 'node_sale'"
            class="flex items-center justify-between border-b pb-2"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
          >
            <span
              class="flex items-center gap-1 text-[12px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              <Cpu class="h-3.5 w-3.5 text-amber-500" />
              <span>{{ lang === 'zh' ? '节点认购进度' : 'Node Sale Progress' }}</span>
            </span>
            <span
              :class="theme.isLight ? 'text-amber-700' : 'text-amber-300'"
              class="text-md font-bold"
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
              class="flex items-center gap-1 text-[12px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              <Shield class="h-3.5 w-3.5 text-emerald-500" />
              <span>{{ lang === 'zh' ? '刚性回购地板价保' : 'Protected Floor backing' }}</span>
            </span>
            <span
              :class="theme.isLight ? 'text-emerald-700' : 'text-emerald-400'"
              class="text-md font-bold"
            >
              ${{ project.floorPrice.toFixed(6) }}
            </span>
          </div>
          <div class="flex items-center justify-between">
            <span
              class="text-[12px] uppercase"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{
                project.status === 'node_sale'
                  ? lang === 'zh'
                    ? '节点募集总额 / 目标'
                    : 'Node Fundraise / Target'
                  : lang === 'zh'
                    ? '当前已筹集承兑金'
                    : 'Backing Collateral Raised'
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
          </div>
        </div>
      </div>
    </div>

    <div class="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
      <div class="flex h-full flex-col justify-between lg:col-span-7">
        <KLineChart :project="project" />

        <div
          class="mt-3 space-y-2 rounded-2xl border p-4 font-mono text-xs transition-all duration-300 select-none"
          :class="
            theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-[#030712]/15'
          "
        >
          <div class="flex items-center justify-between">
            <span :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'">
              {{
                project.status === 'node_sale'
                  ? lang === 'zh'
                    ? '节点认购进度条:'
                    : 'Node Sale Progress:'
                  : lang === 'zh'
                    ? '联合曲线流动进度条:'
                    : 'Curve Progress Index:'
              }}
            </span>
            <span class="font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
              {{ currentSupplyPercentage.toFixed(1) }}% {{ lang === 'zh' ? '已充填' : 'Full' }}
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
                {{ lang === 'zh' ? '已售节点:' : 'Nodes Sold:' }}
                {{ project.soldNodes }} / {{ project.totalNodes }}
              </span>
              <span>
                {{ lang === 'zh' ? '单节点价格:' : 'Price per Node:' }}
                {{ project.nodePrice.toLocaleString() }} {{ store.stableTokenSymbol }}
              </span>
            </template>
            <template v-else>
              <span>
                {{ lang === 'zh' ? '已发行供给:' : 'Supply Issued:' }}
                {{ project.supply.toLocaleString() }} {{ project.symbol }}
              </span>
              <span>
                {{ lang === 'zh' ? '毕业清算硬顶:' : 'Graduation Cap:' }}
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
              <div class="flex items-center justify-between font-mono">
                <span
                  class="text-xs"
                  :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'"
                >
                  {{ lang === 'zh' ? '联合曲线流动池柜' : 'Curve Trading Module' }}
                </span>
                <span
                  class="rounded border border-amber-400/20 bg-amber-500/5 px-1.5 py-0.5 font-mono text-[12px] text-amber-600 uppercase"
                >
                  {{ lang === 'zh' ? 'AVM 自动刚兑算法授信' : 'AVM mathematically guaranteed' }}
                </span>
              </div>

              <div
                v-if="!canCurveSwap"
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
                        ? lang === 'zh'
                          ? '毕业公告期内，曲线交易已暂停'
                          : 'Curve Trading Paused During Graduation Notice'
                        : swapLockedReason === 'graduated'
                          ? lang === 'zh'
                            ? '项目已毕业，曲线交易已结束'
                            : 'Curve Trading Ended After Graduation'
                          : swapLockedReason === 'launch_failed'
                            ? lang === 'zh'
                              ? '项目发射失败，曲线交易不可用'
                              : 'Curve Trading Unavailable After Launch Failure'
                            : lang === 'zh'
                              ? '曲线交易暂未解锁激活'
                              : 'Curve Trading Temporarily Locked'
                    }}
                  </span>
                </div>
                <p class="font-sans leading-relaxed">
                  {{
                    swapLockedReason === 'graduating'
                      ? lang === 'zh'
                        ? '毕业公告期内禁止买入和卖出，仅可解除质押赎回 Token。'
                        : 'Buy and sell are disabled during the graduation notice period. Only unpledge is allowed.'
                      : swapLockedReason === 'graduated'
                        ? lang === 'zh'
                          ? '该项目已完成毕业迁移，曲线买卖已关闭。'
                          : 'This project has graduated and curve swaps are no longer available.'
                        : swapLockedReason === 'launch_failed'
                          ? lang === 'zh'
                            ? '节点认购未达目标，项目已停止交易。'
                            : 'Node sale did not reach its target and trading has stopped.'
                          : lang === 'zh'
                            ? '该代币当前尚在进行"第一期验证节点"首发申购筹备。只要社区用户认购完许可证密钥额度，本二级价格交易轨会瞬间开放点亮。'
                            : 'This project is in its initial Nodes Offering phase. Trade curves unlock the moment community node licensing is fully sold out.'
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
                  {{ lang === 'zh' ? '现在前去认购许可证 →' : 'Navigate to Node Offering Tab →' }}
                </button>
              </div>

              <div v-else class="space-y-4">
                <div
                  class="grid grid-cols-2 rounded-xl border p-1 font-mono text-xs transition-colors"
                  :class="
                    theme.isLight ? 'border-slate-200 bg-slate-100' : 'border-white/5 bg-slate-950'
                  "
                >
                  <button
                    type="button"
                    class="cursor-pointer rounded-lg py-2 text-center transition-all"
                    :class="
                      swapType === 'buy'
                        ? theme.isLight
                          ? 'bg-indigo-600 font-bold text-white shadow-xs'
                          : 'bg-sky-400 font-bold text-slate-950 shadow-md shadow-sky-400/10'
                        : theme.isLight
                          ? 'text-slate-600 hover:text-slate-900'
                          : 'text-slate-400 hover:text-white'
                    "
                    @click="swapType = 'buy'"
                  >
                    {{ lang === 'zh' ? '买入' : 'Buy' }} {{ project.symbol }}
                  </button>
                  <button
                    type="button"
                    class="cursor-pointer rounded-lg py-2 text-center transition-all"
                    :class="
                      swapType === 'sell'
                        ? theme.isLight
                          ? 'bg-rose-600 font-bold text-white shadow-xs'
                          : 'bg-red-400 font-bold text-slate-950 shadow-md shadow-red-400/10'
                        : theme.isLight
                          ? 'text-slate-600 hover:text-slate-900'
                          : 'text-slate-400 hover:text-white'
                    "
                    @click="swapType = 'sell'"
                  >
                    {{ lang === 'zh' ? '卖出' : 'Sell' }} {{ project.symbol }}
                  </button>
                </div>

                <div
                  class="space-y-2 rounded-xl border p-4 transition-colors"
                  :class="
                    theme.isLight ? 'border-slate-200 bg-white' : 'border-white/5 bg-slate-950'
                  "
                >
                  <div class="flex items-center justify-between font-mono text-xs">
                    <span :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'">
                      {{
                        swapType === 'buy'
                          ? swapInputAsset === 'cash'
                            ? lang === 'zh'
                              ? '支付稳定币金额:'
                              : 'Cash in (stable):'
                            : lang === 'zh'
                              ? '目标买入 Token 数量:'
                              : 'Target token amount:'
                          : swapInputAsset === 'token'
                            ? lang === 'zh'
                              ? '卖出 Token 数量:'
                              : 'Token amount to sell:'
                            : lang === 'zh'
                              ? '目标收到稳定币金额:'
                              : 'Target stable amount:'
                      }}
                    </span>
                    <span
                      class="flex items-center gap-1.5"
                      :class="theme.isLight ? 'text-slate-800' : 'text-slate-500'"
                    >
                      {{ lang === 'zh' ? '可用余额: ' : 'Wallet: ' }}
                      {{
                        swapType === 'buy'
                          ? `${walletBalance.usdt.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${store.stableTokenSymbol}`
                          : `${freePledgeBalance.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${project.symbol}`
                      }}
                    </span>
                  </div>
                  <div class="flex items-center gap-2 font-mono">
                    <input
                      v-model.number="swapAmount"
                      type="number"
                      min="0"
                      step="any"
                      class="flex-grow bg-transparent text-xl font-bold focus:outline-none"
                      :class="theme.isLight ? 'text-slate-950' : 'text-white'"
                    />
                    <div
                      class="flex shrink-0 rounded-lg border p-0.5 text-[11px] font-bold"
                      :class="
                        theme.isLight
                          ? 'border-slate-200 bg-slate-100'
                          : 'border-white/10 bg-white/5'
                      "
                    >
                      <button
                        type="button"
                        class="cursor-pointer rounded-md px-2 py-1.5 transition-colors"
                        :class="
                          swapInputAsset === 'cash'
                            ? theme.isLight
                              ? 'bg-white text-indigo-700 shadow-xs'
                              : 'bg-slate-700 text-white'
                            : theme.isLight
                              ? 'text-slate-500'
                              : 'text-slate-400'
                        "
                        @click="setSwapInputAsset('cash')"
                      >
                        {{ store.stableTokenSymbol }}
                      </button>
                      <button
                        type="button"
                        class="cursor-pointer rounded-md px-2 py-1.5 transition-colors"
                        :class="
                          swapInputAsset === 'token'
                            ? theme.isLight
                              ? 'bg-white text-indigo-700 shadow-xs'
                              : 'bg-slate-700 text-white'
                            : theme.isLight
                              ? 'text-slate-500'
                              : 'text-slate-400'
                        "
                        @click="setSwapInputAsset('token')"
                      >
                        {{ project.symbol }}
                      </button>
                    </div>
                  </div>
                </div>

                <div
                  class="space-y-2 rounded-xl border p-3 font-mono text-xs transition-colors"
                  :class="
                    theme.isLight
                      ? 'border-slate-200 bg-slate-50'
                      : 'border-white/5 bg-white/[0.01]'
                  "
                >
                  <div class="flex justify-between">
                    <span :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'">
                      {{ lang === 'zh' ? '实时曲线自动估算单价' : 'Estimated swap rate' }}
                    </span>
                    <span
                      class="font-semibold"
                      :class="theme.isLight ? 'text-slate-950' : 'text-white'"
                    >
                      ${{ project.currentPrice.toFixed(6) }} USD
                    </span>
                  </div>
                  <div class="flex justify-between">
                    <span :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'">
                      {{
                        swapType === 'buy'
                          ? lang === 'zh'
                            ? '买入报价'
                            : 'Buy quote'
                          : lang === 'zh'
                            ? '卖出报价'
                            : 'Sell quote'
                      }}
                    </span>
                    <span
                      :class="
                        sellQuoteError
                          ? theme.isLight
                            ? 'text-rose-600'
                            : 'text-red-400'
                          : theme.isLight
                            ? 'text-emerald-700'
                            : 'text-emerald-400'
                      "
                      class="font-bold"
                    >
                      {{
                        swapType === 'buy'
                          ? `${buyQuote?.cashIn || '-'} ${store.stableTokenSymbol} → ${buyQuote?.tokenOut || '-'} ${project.symbol}`
                          : sellQuoteError
                            ? sellQuoteError
                            : `${sellQuote?.tokenIn || '-'} ${project.symbol} → ${sellQuote?.cashOut || '-'} ${store.stableTokenSymbol}`
                      }}
                    </span>
                  </div>
                  <div
                    class="flex justify-between border-t pt-1.5 text-[12px] text-slate-500"
                    :class="theme.isLight ? 'border-slate-200' : 'border-white/5'"
                  >
                    <span>{{ lang === 'zh' ? '滑点保护' : 'Slippage' }}</span>
                    <span>1%</span>
                  </div>
                </div>

                <button
                  type="button"
                  :disabled="swapLoading || !walletConnected"
                  class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-3.5 text-sm font-bold tracking-tight shadow-sm transition-all"
                  :class="
                    swapLoading || !walletConnected
                      ? swapType === 'buy'
                        ? theme.isLight
                          ? 'cursor-not-allowed bg-indigo-600/50 text-white/70 opacity-60'
                          : 'cursor-not-allowed bg-gradient-to-r from-sky-400/50 to-indigo-500/50 text-slate-950/50 opacity-60'
                        : theme.isLight
                          ? 'cursor-not-allowed bg-rose-600/50 text-white/70 opacity-60'
                          : 'cursor-not-allowed border border-red-500/20 bg-red-950/40 text-red-300/50 opacity-60'
                      : swapType === 'buy'
                        ? theme.isLight
                          ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                          : 'bg-gradient-to-r from-sky-400 to-indigo-500 text-slate-950'
                        : theme.isLight
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : 'border border-red-500/20 bg-red-950/40 text-red-300 hover:bg-red-900/40'
                  "
                  @click="handleSwap"
                >
                  <Loader2 v-if="swapLoading" class="h-4 w-4 shrink-0 animate-spin" />
                  {{
                    swapLoading
                      ? swapStatus
                      : lang === 'zh'
                        ? '申请签署对换事务密钥'
                        : 'Simulate Swapping Signature'
                  }}
                </button>
              </div>
            </div>
          </div>

          <!-- NODE TAB -->
          <div v-else-if="activeTab === 'node'" class="space-y-4">
            <div class="flex items-center justify-between font-mono text-xs">
              <span :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'">
                {{ lang === 'zh' ? '验证许可密钥首发认购额度' : 'Node Licenses Offering' }}
              </span>
              <span :class="theme.isLight ? 'text-amber-700' : 'text-amber-300'" class="font-bold">
                {{ project.totalNodes - project.soldNodes }}
                {{ lang === 'zh' ? '份剩余' : 'remaining' }}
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
                  {{ lang === 'zh' ? '单台验证许可证密钥售价:' : 'Single Key Node Cost:' }}
                </span>
                <span
                  class="font-semibold"
                  :class="theme.isLight ? 'text-slate-950' : 'text-white'"
                >
                  ${{ project.nodePrice }} USD
                </span>
              </div>
              <div class="flex justify-between">
                <span :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'">
                  {{ lang === 'zh' ? '买入手续费率:' : 'Buy fee rate:' }}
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
                  {{ lang === 'zh' ? '当前密钥公开募集成交量:' : 'Licenses Sold count:' }}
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
                  {{ lang === 'zh' ? '购买许可证密钥数量' : 'Licenses keys count' }}
                </label>
                <div class="flex items-center justify-between">
                  <input
                    v-model.number="nodeInput"
                    type="number"
                    min="1"
                    class="w-24 bg-transparent font-mono text-lg font-bold focus:outline-none"
                    :class="theme.isLight ? 'text-slate-950' : 'text-white'"
                  />
                  <span
                    class="font-mono text-xs"
                    :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'"
                  >
                    {{ lang === 'zh' ? '节点费用' : 'Node fee' }}: ${{
                      (nodeInput * project.nodePrice).toLocaleString()
                    }}
                    {{ store.stableTokenSymbol }}
                  </span>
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
                    {{
                      lang === 'zh'
                        ? '附带锁仓资产（每节点）'
                        : 'Attached asset per node'
                    }}: {{ altTokenPerNodeAmount }} × {{ nodeInput }} =
                    {{ nodeAltTokenRequired }}
                  </div>
                  <div class="mt-1 opacity-80">
                    {{
                      lang === 'zh'
                        ? `认购需同时授权 ${store.stableTokenSymbol} 与附带资产，余额不足时交易将被拦截。`
                        : `Subscription requires ${store.stableTokenSymbol} and attached asset approvals; insufficient balance will be blocked.`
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
                    : lang === 'zh'
                      ? `签署认购 ${nodeInput} 份验证许可证密钥`
                      : `Subscribe ${nodeInput} Node License Key(s)`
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
                  nodeActionLoading
                    ? nodeActionStatus
                    : lang === 'zh'
                      ? '标记预售失败'
                      : 'Mark launch failed'
                }}
              </button>
              <p
                v-else-if="graduationPhase === 'node_sale' && nodeSaleDeadlineText"
                class="!mt-4 rounded-xl border px-3 py-2 text-[11px] leading-relaxed"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-slate-50 text-slate-600'
                    : 'border-white/5 bg-white/[0.02] text-slate-400'
                "
              >
                {{
                  lang === 'zh'
                    ? `若截止后节点未售罄，可标记预售失败并领取退款。认购截止：${nodeSaleDeadlineText}`
                    : `If nodes are not fully sold after the deadline, anyone can mark launch failed and claim refunds. Deadline: ${nodeSaleDeadlineText}`
                }}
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
                {{ lang === 'zh' ? '预售已失败，可领取退款' : 'Launch failed — claim refund' }}
              </div>
              <p v-if="hasAltToken" class="text-[11px] opacity-80">
                {{
                  lang === 'zh'
                    ? `${store.stableTokenSymbol} 与附带锁仓资产需分别领取，互不影响。`
                    : `${store.stableTokenSymbol} and attached assets are claimed separately.`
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
                    : lang === 'zh'
                      ? `领取 ${store.stableTokenSymbol} 退款`
                      : `Claim ${store.stableTokenSymbol} refund`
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
                    : lang === 'zh'
                      ? `领取附带资产${claimableAltToken > 0 ? ` (${claimableAltToken})` : ''}`
                      : `Claim attached asset${claimableAltToken > 0 ? ` (${claimableAltToken})` : ''}`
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
                  {{
                    lang === 'zh'
                      ? '首批许可密钥已百分百募集点满！'
                      : 'Nodes offering Fully Subscribed'
                  }}
                </span>
              </div>
              <p
                class="font-sans text-[12px] leading-relaxed"
                :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-400'"
              >
                {{
                  lang === 'zh'
                    ? `规划 of ${project.totalNodes} 台二级计算许可证全部售罄划转。曲线交易已开启，可进行买卖与质押加仓。`
                    : `All ${project.totalNodes} licensing nodes are packed. Curve trading is live for swap and pledge-buy.`
                }}
              </p>
            </div>
          </div>

          <!-- PLEDGE TAB -->
          <div v-else-if="activeTab === 'pledge'" class="space-y-4 font-mono text-xs">
            <div class="flex items-center justify-between">
              <span :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'">
                {{ lang === 'zh' ? '抵押买入 / 质押加仓' : 'Collateral Pledge Buy' }}
              </span>
              <span :class="theme.isLight ? 'text-amber-700' : 'text-[#f7d794]'" class="font-bold">
                {{ lang === 'zh' ? '不计年息' : 'No APY' }}
              </span>
            </div>
            <p
              class="font-sans text-[11px] leading-relaxed"
              :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
            >
              {{
                lang === 'zh'
                  ? '锁定已有 Token 作为信用，同时加仓购买新 Token。解押需按比例偿还借款本金，合约不对普通质押仓位持续计息。'
                  : 'Lock existing tokens as credit while buying more. Unpledge repays proportional debt principal; ordinary pledge positions do not accrue APY.'
              }}
            </p>

            <div
              class="space-y-2.5 rounded-xl border p-4 transition-colors"
              :class="
                theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/5 bg-[#030712]'
              "
            >
              <div class="flex justify-between">
                <span :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'">
                  {{ lang === 'zh' ? '公募持有人累计锁仓总量:' : 'Total Tokens Staked:' }}
                </span>
                <span class="font-bold" :class="theme.isLight ? 'text-slate-950' : 'text-white'">
                  {{ project.totalPledged.toLocaleString() }} {{ project.symbol }}
                </span>
              </div>
              <div class="flex justify-between">
                <span :class="theme.isLight ? 'text-slate-500' : 'text-slate-400'">
                  {{ lang === 'zh' ? '毕业后手续费对分占比:' : 'Staker split weight:' }}
                </span>
                <span :class="theme.isLight ? 'text-slate-800' : 'text-slate-350'">
                  {{ project.lpSplits.nodes }}%
                  {{ lang === 'zh' ? '毕业池手续费分税' : 'of graduation fees' }}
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
                      ? lang === 'zh'
                        ? '毕业公告期内，质押买入已暂停'
                        : 'Pledge Buy Paused During Graduation Notice'
                      : swapLockedReason === 'graduated'
                        ? lang === 'zh'
                          ? '项目已毕业，质押买入已结束'
                          : 'Pledge Buy Ended After Graduation'
                        : swapLockedReason === 'launch_failed'
                          ? lang === 'zh'
                            ? '项目发射失败，质押买入不可用'
                            : 'Pledge Buy Unavailable After Launch Failure'
                          : lang === 'zh'
                            ? '质押买入暂未解锁'
                            : 'Pledge Buy Temporarily Locked'
                  }}
                </span>
              </div>
              <p class="font-sans leading-relaxed">
                {{
                  swapLockedReason === 'graduating'
                    ? lang === 'zh'
                      ? '毕业公告期内禁止质押买入，仅可解除质押赎回 Token。'
                      : 'Pledge buy is disabled during the graduation notice period. Only unpledge is allowed.'
                    : swapLockedReason === 'graduated'
                      ? lang === 'zh'
                        ? '该项目已完成毕业迁移，质押买入已关闭。'
                        : 'This project has graduated and pledge buy is no longer available.'
                      : swapLockedReason === 'launch_failed'
                        ? lang === 'zh'
                          ? '节点认购未达目标，项目已停止交易。'
                          : 'Node sale did not reach its target and trading has stopped.'
                        : lang === 'zh'
                          ? '质押买入需在节点全部售罄、曲线交易开启后才可使用。请先完成节点认购。'
                          : 'Pledge buy unlocks once all nodes are sold and curve trading starts. Complete node sale first.'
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
                {{ lang === 'zh' ? '现在前去认购许可证 →' : 'Navigate to Node Offering Tab →' }}
              </button>
            </div>

            <template v-else>
            <div class="space-y-2.5 font-sans">
              <div class="flex items-center justify-between gap-2">
                <label
                  class="block text-[12px] uppercase"
                  :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
                >
                  {{ lang === 'zh' ? '质押 Token 数量 (pledgeToken)' : 'Pledge token amount' }}
                </label>
                <span
                  class="font-mono text-[11px]"
                  :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
                >
                  {{
                    lang === 'zh'
                      ? `可用 ${freePledgeBalance.toLocaleString(undefined, { maximumFractionDigits: 4 })}`
                      : `Avail ${freePledgeBalance.toLocaleString(undefined, { maximumFractionDigits: 4 })}`
                  }}
                  {{ project.symbol }}
                </span>
              </div>
              <div
                class="flex items-center gap-3 rounded-xl border p-3 transition-colors"
                :class="theme.isLight ? 'border-slate-200 bg-white' : 'border-white/5 bg-slate-950'"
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
                class="font-mono text-[11px] leading-relaxed"
                :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
              >
                {{ pledgeTokenRangeHint }}
              </p>
              <label
                class="block text-[12px] uppercase"
                :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
              >
                {{ lang === 'zh' ? '本次新增买入数量 (buyToken)' : 'Additional buy amount' }}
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
                    class="rounded-lg border px-2 py-1 font-mono text-[10px]"
                    :class="
                      theme.isLight
                        ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        : 'border-white/10 text-slate-400 hover:bg-white/5'
                    "
                    :disabled="!pledgeBuyRange?.rangeAvailable"
                    @click="applyRecommendedBuyToken('min')"
                  >
                    {{ lang === 'zh' ? '最小可执行' : 'Min' }}
                  </button>
                  <button
                    type="button"
                    class="rounded-lg border px-2 py-1 font-mono text-[10px]"
                    :class="
                      theme.isLight
                        ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        : 'border-white/10 text-slate-400 hover:bg-white/5'
                    "
                    :disabled="!pledgeBuyRange?.rangeAvailable"
                    @click="applyRecommendedBuyToken('max')"
                  >
                    {{ lang === 'zh' ? '最大可执行' : 'Max' }}
                  </button>
                </div>
              </div>
              <p
                class="font-mono text-[11px] leading-relaxed"
                :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
              >
                {{ buyTokenRangeHint }}
              </p>
              <div
                v-if="pledgeRangeError"
                class="rounded-lg border px-3 py-2 text-[11px]"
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
                class="rounded-lg border px-3 py-2 text-[11px]"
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
                class="space-y-1 rounded-lg border px-3 py-2 text-[11px]"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-slate-50 text-slate-600'
                    : 'border-white/5 bg-slate-950 text-slate-400'
                "
              >
                <div class="flex justify-between">
                  <span>{{ lang === 'zh' ? '曲线成本' : 'Curve cost' }}</span>
                  <span>{{ pledgeQuote.curveCostStable }} {{ store.stableTokenSymbol }}</span>
                </div>
                <div class="flex justify-between">
                  <span>{{ lang === 'zh' ? '买入手续费' : 'Buy fee' }}</span>
                  <span>{{ pledgeQuote.feeStable }} {{ store.stableTokenSymbol }}</span>
                </div>
                <div class="flex justify-between">
                  <span>{{ lang === 'zh' ? '抵押信用 / 新增债务' : 'Borrowed credit' }}</span>
                  <span>{{ pledgeQuote.borrowedStable }} {{ store.stableTokenSymbol }}</span>
                </div>
                <div class="flex justify-between">
                  <span>{{ lang === 'zh' ? '预计自付 Stable' : 'Est. self-pay' }}</span>
                  <span class="font-bold" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ pledgeQuote.userPayStable }} {{ store.stableTokenSymbol }}
                  </span>
                </div>
                <div class="flex justify-between">
                  <span>{{ lang === 'zh' ? '自付占比' : 'Self-pay ratio' }}</span>
                  <span>{{ pledgeQuote.selfPayPct }}%</span>
                </div>
                <div class="flex justify-between">
                  <span>{{ lang === 'zh' ? '交易后质押比例' : 'Post pledge ratio' }}</span>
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
                pledgeLockLoading
                  ? pledgeLockStatus
                  : lang === 'zh'
                    ? '确认抵押买入'
                    : 'Confirm Pledge Buy'
              }}
            </button>
            </template>
          </div>

          <!-- CAPSULE TAB -->
          <div v-else-if="activeTab === 'capsule'" class="space-y-5 text-left font-mono text-xs">
            <div
              v-if="graduationFeatureEnabled"
              class="space-y-4 rounded-2xl border p-5 transition-colors"
              :class="
                theme.isLight
                  ? 'border-indigo-200 bg-indigo-50/50 text-slate-800'
                  : 'border-sky-500/20 bg-sky-500/[0.06] text-slate-200'
              "
            >
              <div class="flex items-start justify-between gap-3">
                <div class="space-y-1">
                  <span
                    class="font-bold"
                    :class="theme.isLight ? 'text-indigo-700' : 'text-sky-300'"
                  >
                    {{ lang === 'zh' ? '代币毕业控制台' : 'Token Graduation Console' }}
                  </span>
                  <p
                    class="font-sans text-[12px] leading-relaxed"
                    :class="theme.isLight ? 'text-slate-600' : 'text-slate-400'"
                  >
                    {{
                      lang === 'zh'
                        ? '达到合约毕业条件后，先发起公告，公告期结束后迁移储备金到外部池，毕业后可收取并分配外部池手续费。'
                        : 'When contract graduation conditions are met, announce first, migrate reserves after the notice period, then collect external pool fees.'
                    }}
                  </p>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    class="flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[11px] font-bold transition-all"
                    :class="
                      theme.isLight
                        ? 'border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50'
                        : 'border-sky-500/30 bg-slate-950/60 text-sky-300 hover:bg-sky-500/10'
                    "
                    :disabled="poolLoading"
                    @click="loadProjectPool"
                  >
                    <RefreshCw class="h-3 w-3" :class="poolLoading ? 'animate-spin' : ''" />
                    <span>{{ lang === 'zh' ? '查询池状态' : 'Refresh pool' }}</span>
                  </button>
                  <span
                    class="rounded border px-2 py-1 text-[11px] font-bold uppercase"
                    :class="
                      canCollectGraduationFees
                        ? 'border-sky-400/25 bg-sky-400/10 text-sky-500'
                        : canExecuteGraduation
                          ? 'border-amber-400/30 bg-amber-400/10 text-amber-500'
                          : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-500'
                    "
                  >
                    {{ graduationPhase || project.status }}
                  </span>
                </div>
              </div>

              <div
                class="grid gap-2 rounded-xl border p-3 text-[11px]"
                :class="
                  theme.isLight
                    ? 'border-indigo-100 bg-white/75 text-slate-600'
                    : 'border-white/5 bg-slate-950/50 text-slate-400'
                "
              >
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? '公告时间' : 'Announced at' }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{
                      project.graduationAnnounceTime
                        ? new Date(project.graduationAnnounceTime * 1000).toLocaleString()
                        : '-'
                    }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? '可执行时间' : 'Executable at' }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ graduationReadyAtText }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? '毕业完成时间' : 'Graduated at' }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{
                      project.graduatedAt
                        ? new Date(project.graduatedAt * 1000).toLocaleString()
                        : '-'
                    }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? '迁移储备金' : 'Migrating reserve' }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ project.reserveCash || '-' }} {{ store.stableTokenSymbol }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span class="shrink-0">{{ lang === 'zh' ? '毕业池 ID' : 'Graduated pool ID' }}</span>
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
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? 'Adapter' : 'Adapter' }}</span>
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
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? 'Hook / Lock' : 'Hook / Lock' }}</span>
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
                <div v-if="projectPool?.dataSource" class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? '数据来源' : 'Data source' }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ projectPool.dataSource }}
                  </span>
                </div>
              </div>

              <div
                v-if="infinityPosition"
                class="grid gap-2 rounded-xl border p-3 text-[11px]"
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
                  {{
                    lang === 'zh'
                      ? 'Uniswap v4 迁移仓位'
                      : 'Uniswap v4 migrated position'
                  }}
                </div>
                <div class="flex justify-between gap-3">
                  <span class="shrink-0">{{ lang === 'zh' ? '仓位 Pool ID' : 'Position pool ID' }}</span>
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
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? 'Token ID' : 'Token ID' }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ infinityPosition.tokenId || '-' }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? '迁移稳定币' : 'Stable migrated' }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ infinityPosition.stableAmount || infinityPosition.stableUsed || '-' }}
                    {{ store.stableTokenSymbol }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? 'Tick 区间' : 'Tick range' }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{
                      infinityPosition.tickLower != null && infinityPosition.tickUpper != null
                        ? `${infinityPosition.tickLower} ~ ${infinityPosition.tickUpper}`
                        : '-'
                    }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? '迁移交易' : 'Migration tx' }}</span>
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
                  <span>{{ lang === 'zh' ? '区块时间' : 'Block time' }}</span>
                  <span class="text-right" :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                    {{ formatPoolTime(infinityPosition.blockTime) }}
                  </span>
                </div>
              </div>

              <div
                v-else-if="canCollectGraduationFees || graduationPhase === 'graduated'"
                class="rounded-xl border px-3 py-2 text-[11px]"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-slate-50 text-slate-600'
                    : 'border-white/10 bg-slate-950/40 text-slate-400'
                "
              >
                {{
                  poolLoading
                    ? lang === 'zh'
                      ? '正在查询外部池迁移结果...'
                      : 'Loading external pool migration details...'
                    : lang === 'zh'
                      ? '暂未索引到 Uniswap v4 仓位，可点击「查询池状态」刷新。'
                      : 'Uniswap v4 position not indexed yet. Tap Refresh pool to retry.'
                }}
              </div>

              <div
                v-if="poolAnnouncements.length"
                class="space-y-2 rounded-xl border p-3 text-[11px]"
                :class="
                  theme.isLight
                    ? 'border-indigo-100 bg-white/75 text-slate-600'
                    : 'border-white/5 bg-slate-950/50 text-slate-400'
                "
              >
                <div class="font-bold" :class="theme.isLight ? 'text-indigo-700' : 'text-sky-300'">
                  {{ lang === 'zh' ? '毕业公告记录' : 'Graduation announcements' }}
                </div>
                <div
                  v-for="item in poolAnnouncements.slice(0, 3)"
                  :key="`${item.id}-${item.announceTxHash}`"
                  class="space-y-1 rounded-lg border px-2.5 py-2"
                  :class="
                    theme.isLight ? 'border-slate-100 bg-slate-50/80' : 'border-white/5 bg-black/20'
                  "
                >
                  <div class="flex justify-between gap-2">
                    <span class="uppercase">{{ item.status || '-' }}</span>
                    <span>{{ formatPoolTime(item.announceTime || item.createdAt) }}</span>
                  </div>
                  <div class="flex justify-between gap-2">
                    <span>{{ lang === 'zh' ? '毕业价' : 'Graduation price' }}</span>
                    <span :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                      {{ item.graduationPrice || '-' }}
                    </span>
                  </div>
                  <div class="flex justify-between gap-2">
                    <span>{{ lang === 'zh' ? '迁移储备' : 'Migrated reserve' }}</span>
                    <span :class="theme.isLight ? 'text-slate-900' : 'text-white'">
                      {{ item.rCashMigrated || '-' }}
                    </span>
                  </div>
                </div>
              </div>

              <div
                v-if="poolEvents.length"
                class="space-y-2 rounded-xl border p-3 text-[11px]"
                :class="
                  theme.isLight
                    ? 'border-indigo-100 bg-white/75 text-slate-600'
                    : 'border-white/5 bg-slate-950/50 text-slate-400'
                "
              >
                <div class="font-bold" :class="theme.isLight ? 'text-indigo-700' : 'text-sky-300'">
                  {{ lang === 'zh' ? '外部池事件' : 'External pool events' }}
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
                class="rounded-xl border px-3 py-2 text-[11px]"
                :class="
                  theme.isLight
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-amber-400/20 bg-amber-500/10 text-amber-200'
                "
              >
                {{
                  lang === 'zh'
                    ? '执行毕业无需价格/tick 参数；合约将按当前价格与储备金迁移至 Uniswap v4。'
                    : 'executeGraduation has no price/tick params; the contract migrates reserveCash to Uniswap v4.'
                }}
              </div>

              <div
                v-if="graduationPhase === 'graduated'"
                class="space-y-1 rounded-xl border px-3 py-2 text-[11px]"
                :class="
                  theme.isLight
                    ? 'border-sky-200 bg-sky-50 text-sky-900'
                    : 'border-sky-400/20 bg-sky-500/10 text-sky-100'
                "
              >
                <div class="font-bold">
                  {{ lang === 'zh' ? '待收取预览（链上模拟）' : 'Collect preview (on-chain)' }}
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? '待收取稳定币' : 'Stable fees' }}</span>
                  <span>
                    {{ collectPreview?.stableFees || '0' }}
                    {{ collectPreview?.stableTokenSymbol || store.stableTokenSymbol }}
                  </span>
                </div>
                <div class="flex justify-between gap-3">
                  <span>{{ lang === 'zh' ? '待收取项目币' : 'Project token fees' }}</span>
                  <span>
                    {{ collectPreview?.tokenFees || '0' }}
                    {{ collectPreview?.projectTokenSymbol || project.symbol }}
                  </span>
                </div>
                <div
                  v-if="collectUnavailableReason"
                  class="pt-1"
                  :class="theme.isLight ? 'text-amber-700' : 'text-amber-200'"
                >
                  {{ collectUnavailableReason }}
                </div>
              </div>

              <div class="grid gap-2 sm:grid-cols-3">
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
                  <span>{{ lang === 'zh' ? '发起公告' : 'Announce' }}</span>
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
                  <span>{{ lang === 'zh' ? '执行毕业' : 'Execute' }}</span>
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
                  <span>{{ lang === 'zh' ? '收取分配' : 'Collect' }}</span>
                </button>
              </div>
              <p v-if="graduationLoading" class="font-sans text-[11px] text-slate-500">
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
                (lang === 'zh'
                  ? '当前网络使用测试用 Uniswap v4 依赖，毕业和 LP 手续费领取功能未开放。'
                  : 'Graduation and LP collection are unavailable on this network.')
              }}
            </div>

            <div class="space-y-1">
              <span :class="theme.isLight ? 'text-indigo-700' : 'text-sky-400'" class="font-bold">
                {{
                  lang === 'zh'
                    ? '外部流动池手续费分配计划'
                    : 'External Pool Fee Split'
                }}
              </span>
              <div
                class="text-[12px]"
                :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-500'"
              >
                {{
                  lang === 'zh'
                    ? '生产网络开放毕业后，外部池 LP 手续费将按配置比例结算。'
                    : 'External-pool LP fees are distributed by the configured split after production graduation is enabled.'
                }}
              </div>
            </div>

            <div
              class="space-y-3.5 rounded-2xl border p-5 transition-colors"
              :class="
                theme.isLight ? 'border-slate-200 bg-slate-50/60' : 'border-white/15 bg-[#030712]'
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
                      {{
                        lang === 'zh' ? '验证计算许可证持有 stakers 分配占比' : 'Node Holders split'
                      }}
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
                      {{ lang === 'zh' ? '项目发起创始人研发保证金返税比' : 'Creator Vault' }}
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
                      {{ lang === 'zh' ? '协议自研防砸自动对换再投保险金' : 'Platform Insurance' }}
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
              class="space-y-1.5 rounded-xl border p-3 text-[12px] leading-relaxed transition-colors"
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
                <span>{{ lang === 'zh' ? '持续分税流释义:' : 'Collectable Fees:' }}</span>
              </span>
              <span class="font-sans">
                {{
                  lang === 'zh'
                    ? `资产溢顶毕业入驻外部池后，系统每日对产生的交易摩擦手续费进行拆拨，持有节点二级许可证的 stakers 随时在仪表盘即可一键承兑分红 ${store.stableTokenSymbol} 入钱包。`
                    : 'Dynamic volume on the graduated external pool generates consistent trading fees, automatically claimable by node keys holders relative to split ratios.'
                }}
              </span>
            </div>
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
                          class="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase"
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
                      class="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-mono text-[11px]"
                      :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
                    >
                      <span v-if="act.amountStable">
                        {{ lang === 'zh' ? '稳定币' : 'Stable' }}: {{ act.amountStable }}
                        {{ store.stableTokenSymbol }}
                      </span>
                      <span v-if="act.amountToken">
                        {{ lang === 'zh' ? '代币' : 'Token' }}: {{ act.amountToken }}
                        {{ project.symbol }}
                      </span>
                      <span v-if="act.actorAddress">
                        {{ lang === 'zh' ? '地址' : 'Actor' }}:
                        {{ formatAddress(act.actorAddress) }}
                      </span>
                    </div>
                    <button
                      v-if="act.txHash"
                      type="button"
                      class="inline-flex cursor-pointer items-center gap-0.5 pt-0.5 font-mono text-[11px] underline"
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
                {{
                  lang === 'zh'
                    ? '暂无链上事件记录。项目创建、节点申购、曲线交易等操作完成后将自动同步。'
                    : 'No indexed on-chain events yet. Activity will appear after project creation, node subscriptions, or curve trades.'
                }}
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
          : 'border-white/10 bg-[#030712]/45 text-white'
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
              {{ lang === 'zh' ? '链上实时交易流水监控 Desk' : 'ON-CHAIN SWAP TRANSACTION DESK' }}
            </h3>
            <p
              class="mt-0.5 font-mono text-[12px]"
              :class="theme.isLight ? 'font-medium text-slate-600' : 'text-slate-500'"
            >
              {{
                lang === 'zh'
                  ? '监控 SeedX AVM 刚性储备池与联合曲线秒级原子对换。'
                  : 'Atomic bonding curve state changes fully synchronized via RPC.'
              }}
            </p>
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
          <span>{{ lang === 'zh' ? '数据完全同步中' : 'FULLY SYNCED' }}</span>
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
              <th class="pt-1 pb-3 pl-2">{{ lang === 'zh' ? '时间' : 'TIME' }}</th>
              <th class="pt-1 pb-3">{{ lang === 'zh' ? '方向' : 'TYPE' }}</th>
              <th class="pt-1 pb-3 text-right">{{ lang === 'zh' ? '成交单价' : 'PRICE' }}</th>
              <th class="pt-1 pb-3 text-right">{{ lang === 'zh' ? '成交数量' : 'AMOUNT' }}</th>
              <th class="pt-1 pb-3 text-right">
                {{ lang === 'zh' ? '总价值 / 储备' : 'TOTAL VALUE' }}
              </th>
              <th class="pt-1 pb-3 text-center">{{ lang === 'zh' ? '交易者' : 'TRADER' }}</th>
              <th class="pt-1 pr-2 pb-3 text-right">{{ lang === 'zh' ? '交易 ID' : 'TX HASH' }}</th>
            </tr>
          </thead>
          <tbody
            class="divide-y"
            :class="theme.isLight ? 'divide-slate-200' : 'divide-white/[0.03]'"
          >
            <tr v-if="!projectTransactions.length">
              <td
                colspan="7"
                class="px-2 py-10 text-center font-sans text-xs"
                :class="theme.isLight ? 'text-slate-500' : 'text-slate-500'"
              >
                {{
                  lang === 'zh'
                    ? '暂无可展示的交易流水（节点申购、曲线买卖等）。'
                    : 'No trade records yet (node subscriptions, curve buys/sells, etc.).'
                }}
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
                    class="space-y-0.5 text-left text-[11px] leading-relaxed font-normal text-slate-500"
                  >
                    <div v-for="(line, index) in tx.summary.split('\n')" :key="index">
                      {{ line }}
                    </div>
                  </div>
                </template>
                <template v-else>
                  <span v-if="Number(tx.amount) > 0">{{ txTokenSign(tx) }}</span>{{ tx.amount }}
                  <span class="text-[12px] text-slate-500 uppercase">{{ project.symbol }}</span>
                </template>
              </td>
              <td
                class="py-3 text-right font-extrabold"
                :class="theme.isLight ? 'text-indigo-600' : 'text-[#f7d794]'"
              >
                <template v-if="isPledgeTxRow(tx) && tx.summary">-</template>
                <template v-else-if="Number(tx.valueUsd) > 0">
                  <span>{{ txStableSign(tx) }}</span>{{ tx.valueUsd }}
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
    </div>
  </div>

  <div v-else class="py-20 text-center font-mono text-slate-500">
    {{ lang === 'zh' ? '未找到该项目' : 'Project not found' }}
    <button type="button" class="mx-auto mt-4 block text-sky-500 underline" @click="goBack">
      {{ lang === 'zh' ? '返回项目大厅' : 'Return to Project Board' }}
    </button>
  </div>
</template>
