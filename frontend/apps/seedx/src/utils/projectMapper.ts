import { formatAddress } from '@packages/utils';
import { FIXED_NODE_RAISE_TARGET, STANDARD_CURVE_X2 } from '@packages/web3';

import type {
  CurvePoint,
  GovernanceProposalItem,
  GraduationAnnouncement,
  ProjectDetail,
  ProjectFees,
  ProjectListItem,
  ProjectMetrics,
  ProjectPoolResponse,
  ProjectState,
  RuntimeEvent,
} from '@/types/api';
import type { Project, ProjectStatus, Proposal, TimelineEvent } from '@/types/launchpad';
import {
  formatParamValue,
  getParamOption,
  isUnknownGovernanceAction,
  mapProposalStatus,
  normalizeGovernanceProposal,
  parseGovernanceAmount,
} from '@/utils/governance';

export { FIXED_NODE_RAISE_TARGET };

const THEME_PALETTES = [
  {
    textColor: 'text-sky-300',
    accentColor: '#38bdf8',
    borderColor: 'border-sky-500/20',
    bgGradient: 'from-sky-950/30',
    radialBg: 'radial-gradient(circle at 50% 50%, rgba(56,189,248,0.15) 0%, transparent 70%)',
  },
  {
    textColor: 'text-emerald-300',
    accentColor: '#34d399',
    borderColor: 'border-emerald-500/20',
    bgGradient: 'from-emerald-950/30',
    radialBg: 'radial-gradient(circle at 50% 50%, rgba(52,211,153,0.15) 0%, transparent 70%)',
  },
  {
    textColor: 'text-violet-300',
    accentColor: '#a78bfa',
    borderColor: 'border-violet-500/20',
    bgGradient: 'from-violet-950/30',
    radialBg: 'radial-gradient(circle at 50% 50%, rgba(167,139,250,0.15) 0%, transparent 70%)',
  },
  {
    textColor: 'text-amber-300',
    accentColor: '#fbbf24',
    borderColor: 'border-amber-500/20',
    bgGradient: 'from-amber-950/30',
    radialBg: 'radial-gradient(circle at 50% 50%, rgba(251,191,36,0.15) 0%, transparent 70%)',
  },
  {
    textColor: 'text-rose-300',
    accentColor: '#fb7185',
    borderColor: 'border-rose-500/20',
    bgGradient: 'from-rose-950/30',
    radialBg: 'radial-gradient(circle at 50% 50%, rgba(251,113,133,0.15) 0%, transparent 70%)',
  },
];

function hashString(input: string) {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function pickTheme(symbol: string) {
  return THEME_PALETTES[hashString(symbol) % THEME_PALETTES.length];
}

function toNumber(value?: string | number | null, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function formatRelativeTime(isoDate: string, lang: 'zh' | 'en' = 'en') {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';

  const diffMin = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (diffMin < 1) return lang === 'zh' ? '刚刚' : 'Just now';
  if (diffMin < 60) return lang === 'zh' ? `${diffMin}分钟前` : `${diffMin}m ago`;

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return lang === 'zh' ? `${diffHour}小时前` : `${diffHour}h ago`;

  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return lang === 'zh' ? `${diffDay}天前` : `${diffDay}d ago`;

  const diffWeek = Math.floor(diffDay / 7);
  if (diffWeek < 5) return lang === 'zh' ? `${diffWeek}周前` : `${diffWeek}w ago`;

  const diffMonth = Math.floor(diffDay / 30);
  return lang === 'zh' ? `${Math.max(diffMonth, 1)}个月前` : `${Math.max(diffMonth, 1)}mo ago`;
}

export function mapProjectState(state?: ProjectState | string): ProjectStatus {
  const normalized = String(state || '').toLowerCase();
  if (normalized === 'node_sale' || normalized === 'launch_failed') return 'node_sale';
  if (normalized === 'trading' || normalized === 'graduating') return 'curve_trading';
  if (normalized === 'graduated') return 'graduated';
  return 'upcoming';
}

function toUnixSeconds(value?: string | number | null) {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.floor(num);
}

function resolveNodeCount(item: ProjectListItem | ProjectDetail) {
  if (
    'onChainState' in item &&
    item.onChainState?.nodeCount != null &&
    item.onChainState.nodeCount > 0
  ) {
    return Number(item.onChainState.nodeCount);
  }
  if ('nodeCount' in item && item.nodeCount != null && item.nodeCount > 0) {
    return item.nodeCount;
  }
  if ('metrics' in item && item.metrics?.nodeCount != null && item.metrics.nodeCount > 0) {
    return item.metrics.nodeCount;
  }
  if ('curveNodeCount' in item && item.curveNodeCount && item.curveNodeCount > 0) {
    return item.curveNodeCount;
  }
  return 100;
}

function resolveNodePrice(item: ProjectListItem | ProjectDetail) {
  if ('nodePriceStable' in item) {
    const price = toNumber(item.nodePriceStable);
    if (price > 0) return price;
  }
  if (
    'onChainState' in item &&
    item.onChainState?.nodePriceStable != null &&
    item.onChainState.nodePriceStable !== ''
  ) {
    const price = toNumber(item.onChainState.nodePriceStable);
    if (price > 0) return price;
  }
  if ('scaleTierSnapshot' in item && item.scaleTierSnapshot?.defaultNodePrice) {
    const price = toNumber(item.scaleTierSnapshot.defaultNodePrice);
    if (price > 0) return price;
  }
  return 100;
}

/** Raw sold count without deriving from progress %, to avoid circular fallback. */
function resolveSoldNodesRaw(item: ProjectListItem | ProjectDetail): number | null {
  const candidates: number[] = [];

  // nodeSold only increases — take the max across sources so a stale/zero
  // onChainState value cannot wipe a correct indexed count (and vice versa).
  if (
    'onChainState' in item &&
    item.onChainState?.nodeSold != null &&
    item.onChainState.nodeSold >= 0
  ) {
    candidates.push(Number(item.onChainState.nodeSold));
  }
  if ('nodeSold' in item && item.nodeSold != null && item.nodeSold >= 0) {
    candidates.push(Number(item.nodeSold));
  }
  if ('metrics' in item && item.metrics?.nodeSold != null && item.metrics.nodeSold >= 0) {
    candidates.push(Number(item.metrics.nodeSold));
  }

  if (candidates.length === 0) return null;
  return Math.max(...candidates);
}

function resolveSoldNodes(item: ProjectListItem | ProjectDetail) {
  const sold = resolveSoldNodesRaw(item);
  if (sold != null) return sold;

  const totalNodes = resolveNodeCount(item);
  if (totalNodes <= 0) return 0;

  const explicitPct = resolveExplicitNodeProgressPct(item);
  if (explicitPct == null) return 0;
  return Math.round((explicitPct / 100) * totalNodes);
}

function resolveExplicitNodeProgressPct(item: ProjectListItem | ProjectDetail): number | null {
  if (
    'onChainState' in item &&
    item.onChainState?.nodeProgressPct != null &&
    item.onChainState.nodeProgressPct !== ''
  ) {
    return toNumber(item.onChainState.nodeProgressPct);
  }
  if ('nodeProgressPct' in item && item.nodeProgressPct) {
    return toNumber(item.nodeProgressPct);
  }
  if ('metrics' in item && item.metrics?.nodeProgressPct) {
    return toNumber(item.metrics.nodeProgressPct);
  }
  return null;
}

function resolveNodeProgressPct(item: ProjectListItem | ProjectDetail, totalNodes?: number) {
  const total = totalNodes ?? resolveNodeCount(item);
  const sold = resolveSoldNodesRaw(item);

  // Prefer deriving from sold/total so progress stays consistent with soldNodes
  // (metrics.nodeProgressPct can lag behind nodeSold after a subscribe tx).
  if (sold != null && total > 0) {
    return (sold / total) * 100;
  }

  const explicitPct = resolveExplicitNodeProgressPct(item);
  if (explicitPct != null) return explicitPct;

  return 0;
}

function resolveUpdatedAt(item: ProjectListItem | ProjectDetail) {
  if ('updatedAt' in item && item.updatedAt) return item.updatedAt;
  if ('createdAt' in item && item.createdAt) return item.createdAt;
  if ('metrics' in item && item.metrics?.lastUpdatedAt) return item.metrics.lastUpdatedAt;
  return '';
}

function resolveCreatedAt(item: ProjectListItem | ProjectDetail) {
  if ('createdAt' in item && item.createdAt) return item.createdAt;
  return '';
}

function resolveRaisedAmount(item: ProjectListItem | ProjectDetail, metrics?: ProjectMetrics) {
  const reserveCash = toNumber(metrics?.reserveCash, 0);
  if (reserveCash > 0) return reserveCash;

  if ('nodeFundraiseStable' in item) {
    const fundraise = toNumber(item.nodeFundraiseStable);
    if (fundraise > 0) return fundraise;
  }

  return resolveSoldNodes(item) * resolveNodePrice(item);
}

function resolveSupplyTotal(
  detail: ProjectDetail | ProjectListItem,
  metrics?: ProjectMetrics,
): number {
  if ('onChainState' in detail && detail.onChainState?.supplyTotal != null) {
    const onChain = toNumber(detail.onChainState.supplyTotal);
    if (onChain > 0) return onChain;
  }
  if (metrics?.supplyTotal != null) {
    const fromMetrics = toNumber(metrics.supplyTotal);
    if (fromMetrics > 0) return fromMetrics;
  }
  if ('currentSupply' in detail && detail.currentSupply != null) {
    return toNumber(detail.currentSupply);
  }
  if ('curveCurrentSupply' in detail && detail.curveCurrentSupply != null) {
    return toNumber(detail.curveCurrentSupply);
  }
  if ('onChainState' in detail && detail.onChainState?.supplyNode != null) {
    return toNumber(detail.onChainState.supplyNode);
  }
  if (metrics?.supplyNode != null) {
    return toNumber(metrics.supplyNode);
  }
  return 0;
}

/** 进度条分母默认用固定 shoulder 锚点 x2，不是毕业硬顶，也不是 2 * openingSupply */
const DEFAULT_CURVE_X2 = STANDARD_CURVE_X2;

/** 曲线表第一个非零供给点（生产表通常为 x1=30M）；仅作锚点兜底，不是毕业硬顶 */
export function resolveCurveFirstKnee(points?: CurvePoint[] | null): number | null {
  if (!points?.length) return null;
  for (const point of points) {
    const supply = normalizeTokenAmount(point.supply);
    if (supply > 0) return supply;
  }
  return null;
}

/** API 可能返回可读数量或 18 位 wei 整数字符串 */
function normalizeTokenAmount(value?: string | number | null): number {
  if (value === undefined || value === null || value === '') return 0;
  if (typeof value === 'string' && /^\d{19,}$/.test(value.trim())) {
    // 避免 Number 精度丢失：截掉末尾 18 位小数
    const trimmed = value.trim().replace(/^0+/, '') || '0';
    if (trimmed.length <= 18) return Number(`0.${trimmed.padStart(18, '0')}`);
    const whole = trimmed.slice(0, -18);
    const frac = trimmed.slice(-18);
    return Number(`${whole}.${frac}`);
  }
  const num = toNumber(value);
  // 启发式：极大数按 1e18 wei 处理
  if (num >= 1e15) return num / 1e18;
  return num;
}

function resolveCurveAnchorSupply(
  item: ProjectListItem | ProjectDetail,
  options?: { curveFirstKnee?: number | null },
) {
  if ('scaleTierSnapshot' in item) {
    const snapshot = item.scaleTierSnapshot;
    const x2 = normalizeTokenAmount(snapshot?.curveX2 || snapshot?.x2);
    if (x2 > 0) return x2;
  }

  if (options?.curveFirstKnee != null && options.curveFirstKnee > 0) {
    return options.curveFirstKnee;
  }

  return DEFAULT_CURVE_X2;
}

function resolveFOpen(item: ProjectListItem | ProjectDetail): number | undefined {
  if (!('scaleTierSnapshot' in item) || !item.scaleTierSnapshot?.fOpen) return undefined;
  const fOpen = toNumber(item.scaleTierSnapshot.fOpen);
  return fOpen > 0 ? fOpen : undefined;
}

function resolveCurveX1(item: ProjectListItem | ProjectDetail): number | undefined {
  if (!('scaleTierSnapshot' in item)) return undefined;
  const x1 = normalizeTokenAmount(item.scaleTierSnapshot?.curveX1);
  return x1 > 0 ? x1 : undefined;
}

function resolveCurveReferenceSupply(item: ProjectListItem | ProjectDetail): number | undefined {
  if (!('scaleTierSnapshot' in item)) return undefined;
  const sRef = normalizeTokenAmount(item.scaleTierSnapshot?.curveReferenceSupply);
  return sRef > 0 ? sRef : undefined;
}

function resolveMetricPrice(
  item: ProjectListItem | ProjectDetail,
  metrics: ProjectMetrics | undefined,
  field: 'currentPrice' | 'floorPrice',
  fallback = 0,
) {
  const metricValue = metrics?.[field];

  if (field === 'currentPrice') {
    const marketPrice =
      metrics?.marketPrice || ('marketPrice' in item ? item.marketPrice : undefined);
    const currentPrice =
      metricValue ||
      ('currentPrice' in item ? item.currentPrice : undefined) ||
      ('curveCurrentPrice' in item ? item.curveCurrentPrice : undefined);
    const lifecycleState = String(
      ('onChainState' in item ? item.onChainState?.projectState : undefined) || item.state || '',
    ).toLowerCase();
    const marketPriceSource =
      metrics?.marketPriceSource ||
      ('marketPriceSource' in item ? item.marketPriceSource : undefined);
    const shouldPreferMarket =
      lifecycleState === 'graduated' && marketPriceSource === 'uniswap_v4_slot0';

    if (shouldPreferMarket && marketPrice) return toNumber(marketPrice, fallback);
    if (currentPrice) return toNumber(currentPrice, fallback);
    return toNumber(marketPrice, fallback);
  }

  if (metricValue) return toNumber(metricValue, fallback);
  return toNumber('floorPrice' in item ? item.floorPrice : undefined, fallback);
}

type MarketCapSource = {
  circulatingMarketCap?: string;
  lockedMarketCap?: string;
  totalMarketCap?: string;
  marketCap?: string;
  circulatingMarketCapPct?: string;
  lockedMarketCapPct?: string;
  supplyTotal?: string;
  supplyUserTotal?: string;
  supplyNode?: string;
  supplyPledged?: string;
  lockedSupply?: string;
  currentPrice?: string;
  marketPrice?: string;
};

function resolveMarketCapFields(source?: MarketCapSource | null) {
  const price = toNumber(source?.marketPrice || source?.currentPrice);
  const supplyTotal = toNumber(source?.supplyTotal);
  const supplyUserTotal = toNumber(source?.supplyUserTotal);
  const lockedSupply = toNumber(
    source?.lockedSupply,
    toNumber(source?.supplyNode) + toNumber(source?.supplyPledged),
  );

  const circulatingMarketCap = toNumber(source?.circulatingMarketCap, price * supplyUserTotal);
  const lockedMarketCap = toNumber(source?.lockedMarketCap, price * lockedSupply);
  const totalMarketCap = toNumber(
    source?.totalMarketCap || source?.marketCap,
    circulatingMarketCap + lockedMarketCap || price * supplyTotal,
  );

  let circulatingMarketCapPct = toNumber(source?.circulatingMarketCapPct, Number.NaN);
  let lockedMarketCapPct = toNumber(source?.lockedMarketCapPct, Number.NaN);
  if (!Number.isFinite(circulatingMarketCapPct) && supplyTotal > 0) {
    circulatingMarketCapPct = (supplyUserTotal / supplyTotal) * 100;
  }
  if (!Number.isFinite(lockedMarketCapPct) && supplyTotal > 0) {
    lockedMarketCapPct = (lockedSupply / supplyTotal) * 100;
  }

  return {
    circulatingMarketCap,
    lockedMarketCap,
    totalMarketCap,
    circulatingMarketCapPct: Number.isFinite(circulatingMarketCapPct) ? circulatingMarketCapPct : 0,
    lockedMarketCapPct: Number.isFinite(lockedMarketCapPct) ? lockedMarketCapPct : 0,
  };
}

function resolveLpSplits(fees?: ProjectFees, pool?: ProjectPoolResponse) {
  if (pool?.lpNodeBps != null || pool?.lpCreatorBps != null || pool?.lpPlatformBps != null) {
    const nodes = toNumber(pool.lpNodeBps);
    const creator = toNumber(pool.lpCreatorBps);
    const platform = toNumber(pool.lpPlatformBps);
    const total = nodes + creator + platform || 10000;
    return {
      nodes: Math.round((nodes / total) * 100),
      creator: Math.round((creator / total) * 100),
      platform: Math.round((platform / total) * 100),
    };
  }

  if (!fees) {
    return { nodes: 50, creator: 25, platform: 25 };
  }

  const total = fees.lpFeeNodeBps + fees.lpFeeCreatorBps + fees.lpFeePlatformBps || 10000;

  return {
    nodes: Math.round((fees.lpFeeNodeBps / total) * 100),
    creator: Math.round((fees.lpFeeCreatorBps / total) * 100),
    platform: Math.round((fees.lpFeePlatformBps / total) * 100),
  };
}

export function mapProjectListItem(item: ProjectListItem, fees?: ProjectFees): Project {
  const lifecycleState = String(item.state || '').toLowerCase();
  const theme = pickTheme(item.tokenSymbol);
  const totalNodes = resolveNodeCount(item);
  const soldNodes = resolveSoldNodes(item);
  const nodeProgress = resolveNodeProgressPct(item, totalNodes);
  const currentPrice = resolveMetricPrice(item, undefined, 'currentPrice');
  const floorPrice = resolveMetricPrice(item, undefined, 'floorPrice');
  const supply = toNumber(item.currentSupply || item.curveCurrentSupply);
  const maxSupply = resolveCurveAnchorSupply(item);
  const updatedAt = resolveUpdatedAt(item);
  const createdAt = resolveCreatedAt(item);
  const marketCaps = resolveMarketCapFields(item);

  return {
    id: item.projectAddress.toLowerCase(),
    name: item.tokenName,
    symbol: item.tokenSymbol,
    description: '',
    details: '',
    status: mapProjectState(lifecycleState),
    textColor: theme.textColor,
    accentColor: theme.accentColor,
    borderColor: theme.borderColor,
    bgGradient: theme.bgGradient,
    radialBg: theme.radialBg,
    currentPrice,
    floorPrice,
    supply,
    maxSupply,
    raisedAmount: resolveRaisedAmount(item),
    targetAmount: totalNodes * resolveNodePrice(item),
    nodePrice: resolveNodePrice(item),
    totalNodes,
    soldNodes,
    pledgeApy: 0,
    fOpen: resolveFOpen(item),
    curveX1: resolveCurveX1(item),
    curveX2: maxSupply,
    curveReferenceSupply: resolveCurveReferenceSupply(item),
    totalPledged: 0,
    lpSplits: resolveLpSplits(fees),
    creatorAddress: item.issuerAddress,
    brandImage: item.logoUrl || undefined,
    volume24h: 0,
    marketCap: marketCaps.circulatingMarketCap,
    circulatingMarketCap: marketCaps.circulatingMarketCap,
    lockedMarketCap: marketCaps.lockedMarketCap,
    totalMarketCap: marketCaps.totalMarketCap,
    circulatingMarketCapPct: marketCaps.circulatingMarketCapPct,
    lockedMarketCapPct: marketCaps.lockedMarketCapPct,
    fdv: toNumber(item.fdv),
    nodeProgressPct: nodeProgress,
    updatedAt,
    createdAt,
    website: item.website || undefined,
    twitter: item.twitter || undefined,
    telegram: item.telegram || undefined,
    holdersCount: 0,
    aboveFloor:
      floorPrice > 0
        ? Math.max(0, Math.round(((currentPrice - floorPrice) / floorPrice) * 100))
        : 0,
    ageString: formatRelativeTime(updatedAt),
    isVerified: true,
    lifecycleState,
  };
}

export function mapProjectDetail(
  detail: ProjectDetail,
  fees?: ProjectFees,
  pool?: ProjectPoolResponse,
  options?: { curvePoints?: CurvePoint[] | null },
): Project {
  const metrics = detail.metrics;
  const onChainState = detail.onChainState;
  const lifecycleState = String(onChainState?.projectState || detail.state || '').toLowerCase();
  const theme = pickTheme(detail.tokenSymbol);
  const totalNodes = resolveNodeCount(detail);
  const soldNodes = resolveSoldNodes(detail);
  const nodeProgress = resolveNodeProgressPct(detail, totalNodes);
  const nodePrice = resolveNodePrice(detail);
  const currentPrice = resolveMetricPrice(detail, metrics, 'currentPrice');
  const floorPrice = resolveMetricPrice(detail, metrics, 'floorPrice');
  const buyFeeRate = toNumber(detail.buyFeeRate);
  const updatedAt = resolveUpdatedAt(detail);
  const createdAt = resolveCreatedAt(detail);
  const curveFirstKnee = resolveCurveFirstKnee(options?.curvePoints);
  const marketCaps = resolveMarketCapFields({
    ...metrics,
    currentPrice: metrics?.currentPrice || metrics?.marketPrice,
    marketPrice: metrics?.marketPrice,
    supplyTotal: metrics?.supplyTotal || onChainState?.supplyTotal,
    supplyUserTotal: metrics?.supplyUserTotal || onChainState?.supplyUserTotal,
    supplyNode: metrics?.supplyNode || onChainState?.supplyNode,
    supplyPledged: metrics?.supplyPledged || onChainState?.supplyPledged,
    lockedSupply: metrics?.lockedSupply,
  });

  return {
    id: detail.projectAddress.toLowerCase(),
    name: detail.tokenName,
    symbol: detail.tokenSymbol,
    description: detail.description || '',
    details: detail.description || '',
    status: mapProjectState(lifecycleState),
    textColor: theme.textColor,
    accentColor: theme.accentColor,
    borderColor: theme.borderColor,
    bgGradient: theme.bgGradient,
    radialBg: theme.radialBg,
    currentPrice,
    floorPrice: resolveMetricPrice(detail, metrics, 'floorPrice'),
    supply: resolveSupplyTotal(detail, metrics),
    maxSupply: resolveCurveAnchorSupply(detail, { curveFirstKnee }),
    raisedAmount: resolveRaisedAmount(detail, metrics),
    targetAmount: totalNodes * nodePrice,
    nodePrice,
    totalNodes,
    soldNodes,
    // 合约普通质押仓位不计年息；勿再用 buyFeeRate 伪装 APY
    pledgeApy: 0,
    buyFeeRate,
    minSingleBuyStable: toNumber(detail.minSingleBuyStable),
    maxNodesPerAddress:
      onChainState?.maxNodesPerAddress != null
        ? Number(onChainState.maxNodesPerAddress)
        : detail.maxNodesPerAddress != null
          ? Number(detail.maxNodesPerAddress)
          : undefined,
    nodeVestingCliffDuration:
      onChainState?.nodeVestingCliffDuration != null
        ? Number(onChainState.nodeVestingCliffDuration)
        : detail.scaleTierSnapshot?.nodeVestingCliffDuration != null
          ? Number(detail.scaleTierSnapshot.nodeVestingCliffDuration)
          : undefined,
    nodeVestingTotalDuration:
      onChainState?.nodeVestingTotalDuration != null
        ? Number(onChainState.nodeVestingTotalDuration)
        : detail.scaleTierSnapshot?.nodeVestingTotalDuration != null
          ? Number(detail.scaleTierSnapshot.nodeVestingTotalDuration)
          : undefined,
    nodeTokenUnit: onChainState?.nodeTokenUnit || undefined,
    fOpen: resolveFOpen(detail),
    curveX1: resolveCurveX1(detail),
    curveX2: resolveCurveAnchorSupply(detail, { curveFirstKnee }),
    curveReferenceSupply: resolveCurveReferenceSupply(detail),
    totalPledged: toNumber(metrics?.supplyPledged),
    lpSplits: resolveLpSplits(fees, pool),
    creatorAddress: detail.issuerAddress,
    brandImage: detail.logoUrl || undefined,
    volume24h: 0,
    marketCap: marketCaps.circulatingMarketCap,
    circulatingMarketCap: marketCaps.circulatingMarketCap,
    lockedMarketCap: marketCaps.lockedMarketCap,
    totalMarketCap: marketCaps.totalMarketCap,
    circulatingMarketCapPct: marketCaps.circulatingMarketCapPct,
    lockedMarketCapPct: marketCaps.lockedMarketCapPct,
    fdv: toNumber(metrics?.fdv),
    nodeProgressPct: nodeProgress,
    updatedAt,
    createdAt,
    website: detail.website || undefined,
    twitter: detail.twitter || undefined,
    telegram: detail.telegram || undefined,
    holdersCount: 0,
    aboveFloor:
      floorPrice > 0
        ? Math.max(0, Math.round(((currentPrice - floorPrice) / floorPrice) * 100))
        : 0,
    ageString: formatRelativeTime(updatedAt),
    isVerified: true,
    lifecycleState,
    nodeSaleDeadline: toUnixSeconds(onChainState?.nodeSaleDeadline),
    tradingStartedAt: toUnixSeconds(onChainState?.tradingStartedAt),
    volume30d: onChainState?.volume30d,
    graduationAnnounceTime: toUnixSeconds(
      pool?.graduationAnnounceTime ?? onChainState?.graduationAnnounceTime,
    ),
    graduationExecuteAt: toUnixSeconds(
      pool?.graduationExecuteAt ?? onChainState?.graduationExecuteAt,
    ),
    graduationNotice: toUnixSeconds(pool?.graduationNotice ?? onChainState?.graduationNotice),
    graduatedPoolId: pool?.graduatedPoolId || onChainState?.graduatedPoolId || undefined,
    graduationAdapter: pool?.graduationAdapter || onChainState?.graduationAdapter || undefined,
    graduationHookOrLock:
      pool?.graduationHookOrLock || onChainState?.graduationHookOrLock || undefined,
    graduatedAt: toUnixSeconds(pool?.graduatedAt ?? onChainState?.graduatedAt),
    graduationReserveThreshold: onChainState?.graduationReserveThreshold || undefined,
    graduationTradingDuration: toUnixSeconds(onChainState?.graduationTradingDuration),
    graduationAnnounceDelay: toUnixSeconds(onChainState?.graduationAnnounceDelay),
    graduationTurnoverThresholdBps:
      onChainState?.graduationTurnoverThresholdBps != null
        ? toNumber(onChainState.graduationTurnoverThresholdBps)
        : undefined,
    reserveCash: onChainState?.reserveCash || metrics?.reserveCash,
    floorAllocationBps:
      onChainState?.floorAllocationBps != null && String(onChainState.floorAllocationBps) !== ''
        ? toNumber(onChainState.floorAllocationBps)
        : undefined,
    ratchetThresholdBps:
      onChainState?.ratchetThresholdBps != null || onChainState?.ratchetThreshold != null
        ? toNumber(onChainState?.ratchetThresholdBps || onChainState?.ratchetThreshold)
        : undefined,
    totalPledgeDebtStable: onChainState?.totalPledgeDebtStable || undefined,
    altTokenAddress: detail.altTokenAddress || undefined,
    altTokenSymbol: detail.altTokenSymbol || undefined,
    altTokenPerNode: detail.altTokenPerNode || undefined,
    altTokenDecimals: detail.altTokenDecimals,
  };
}

const EVENT_LABELS: Record<string, string> = {
  ProjectCreated: 'Project Created',
  NodeSubscribed: 'Node Subscription',
  TradingStarted: 'Trading Started',
  Buy: 'Curve Buy',
  Sell: 'Curve Sell',
  FloorRatchet: 'Floor Ratchet',
  FloorRatchetSkipped: 'Floor Ratchet Skipped',
  FloorPoolReconciled: 'Floor Pool Reconciled',
  RatchetThresholdUpdated: 'Ratchet Threshold Updated',
  PledgeCreated: 'Pledge Created',
  Unpledged: 'Unpledged',
  FeePolicyUpdated: 'Fee Policy Updated',
  TaxPolicyUpdated: 'Tax Policy Updated',
  GraduationAnnounced: 'Graduation Announced',
  GraduationCancelled: 'Graduation Cancelled',
  GraduationExecuted: 'Pool Graduation',
  LPFeeDistributed: 'LP Fee Distributed',
  LaunchFailed: 'Launch Failed',
  VoteCast: 'Governance Vote',
  ProposalCreated: 'Proposal Created',
  ProposalExecuted: 'Proposal Executed',
};

const EVENT_ICONS: Record<string, string> = {
  ProjectCreated: 'Sparkles',
  NodeSubscribed: 'Cpu',
  TradingStarted: 'TrendingUp',
  Buy: 'TrendingUp',
  Sell: 'TrendingDown',
  FloorRatchet: 'TrendingUp',
  FloorRatchetSkipped: 'Activity',
  FloorPoolReconciled: 'RefreshCw',
  RatchetThresholdUpdated: 'Settings',
  PledgeCreated: 'Lock',
  Unpledged: 'Unlock',
  FeePolicyUpdated: 'Settings',
  TaxPolicyUpdated: 'Settings',
  GraduationAnnounced: 'Megaphone',
  GraduationCancelled: 'XCircle',
  GraduationExecuted: 'Award',
  LPFeeDistributed: 'Coins',
  LaunchFailed: 'AlertCircle',
  VoteCast: 'FileText',
  ProposalCreated: 'FileText',
  ProposalExecuted: 'CheckCircle2',
};

export function resolveTradeUnitPrice(input: {
  price?: string;
  amountStable?: string;
  amountToken?: string;
  fallback?: number;
}): number | null {
  const apiPrice = input.price ? Number(input.price) : Number.NaN;
  if (Number.isFinite(apiPrice) && apiPrice > 0) return apiPrice;

  const stable = Number(input.amountStable);
  const token = Number(input.amountToken);
  if (Number.isFinite(stable) && Number.isFinite(token) && stable > 0 && token > 0) {
    return stable / token;
  }

  if (input.fallback != null && input.fallback > 0) return input.fallback;
  return null;
}

export function formatTradeUnitPrice(value: number | null, stableSymbol: string): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return '-';
  if (value < 0.000001) return `${value.toExponential(2)} ${stableSymbol}`;
  return `${value.toFixed(6)} ${stableSymbol}`;
}

/**
 * 稳定币计价价格：接口可能返回人类可读小数（如 "0.001001"），
 * 也可能返回链上最小单位整数（如 "1001" = 0.001001，stableDecimals=6）。
 */
export function normalizeStablePrice(
  value?: string | number | null,
  options?: { stableDecimals?: number; referencePrice?: number | null },
): number | null {
  if (value === undefined || value === null || value === '') return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;

  const decimals = options?.stableDecimals ?? 6;
  const scale = 10 ** decimals;
  const reference = options?.referencePrice;
  if (reference != null && reference > 0) {
    const ratio = num / reference;
    if (Math.abs(ratio - scale) / scale < 1e-8) return num / scale;
  }

  // 已含小数或科学计数 → 视为可读价
  if (/[eE.]/.test(raw)) return num;
  // 纯整数字符串按稳定币最小单位缩放（毕业价常见 1000/1001/1775）
  if (/^\d+$/.test(raw)) return num / scale;
  return num;
}

export function formatStablePriceDisplay(
  value?: string | number | null,
  stableSymbol = '',
  options?: { stableDecimals?: number; referencePrice?: number | null },
): string {
  const normalized = normalizeStablePrice(value, options);
  if (normalized == null) return '-';
  return formatTradeUnitPrice(normalized, stableSymbol);
}

/** Node_Token_Unit = floor(nodePrice / F_open)；禁止用 maxSupply / 节点数反推 */
export function resolveNodeTokenUnit(
  project: Pick<Project, 'nodePrice' | 'nodeTokenUnit' | 'fOpen'>,
): number {
  const fromChain = Number(project.nodeTokenUnit || 0);
  if (Number.isFinite(fromChain) && fromChain > 0) return fromChain;
  const fOpen = Number(project.fOpen || 0);
  if (project.nodePrice > 0 && fOpen > 0) {
    return Math.floor(project.nodePrice / fOpen);
  }
  return 0;
}

export function resolveNodeTokenUnitPrice(
  project: Pick<Project, 'nodePrice' | 'nodeTokenUnit' | 'fOpen' | 'currentPrice'>,
): number {
  const tokensPerNode = resolveNodeTokenUnit(project);
  if (tokensPerNode > 0 && project.nodePrice > 0) {
    return project.nodePrice / tokensPerNode;
  }
  return project.currentPrice || 0;
}

function minBuyTokenForSingleBuy(
  minSingleBuy: number,
  buyFeeRate: number,
  floorPrice: number,
): number {
  const minCurveCost = minSingleBuy / (1 + buyFeeRate);
  let buyToken = Math.max(1, Math.ceil(minCurveCost / floorPrice - 1e-9));
  while (buyToken * floorPrice * (1 + buyFeeRate) < minSingleBuy - 1e-9) {
    buyToken += 1;
  }
  return buyToken;
}

export function suggestPledgeBuyToken(
  pledgeToken: number,
  project?: Pick<Project, 'floorPrice' | 'buyFeeRate' | 'minSingleBuyStable'>,
): number {
  if (pledgeToken <= 0) return 0;

  const floorPrice = project?.floorPrice ?? 0;
  const buyFeeRate = project?.buyFeeRate ?? 0.02;
  const minSingleBuy = project?.minSingleBuyStable ?? 1;

  let suggested = Math.max(Math.ceil(pledgeToken), 1);

  if (floorPrice > 0) {
    const minCurveForSelfPay = (pledgeToken * floorPrice) / (0.8 + buyFeeRate);
    const minBuyForSelfPay = Math.ceil(minCurveForSelfPay / floorPrice - 1e-9);
    suggested = Math.max(suggested, minBuyForSelfPay);

    if (minSingleBuy > 0) {
      suggested = Math.max(
        suggested,
        minBuyTokenForSingleBuy(minSingleBuy, buyFeeRate, floorPrice),
      );
    }
  }

  return suggested;
}

/** 质押量上限：可用余额与目标买入量取较小值（buyToken 未填时仅看余额） */
export function resolvePledgeTokenMax(freeBalance: number, buyToken: number): number {
  const balanceCap = Math.max(0, freeBalance);
  if (!(buyToken > 0)) return balanceCap;
  return Math.max(0, Math.min(balanceCap, buyToken));
}

/**
 * 目标买入量下限：满足 C≤N、自付≥20%、单笔最小买入的推荐值。
 * 0818 协议已删除单笔最大买入与供应量比例上限；上限由后端 range/quote 约束返回。
 */
export function resolveBuyTokenRange(
  pledgeToken: number,
  project?: Pick<Project, 'floorPrice' | 'buyFeeRate' | 'minSingleBuyStable' | 'supply'>,
): { min: number; max: number | null } {
  const min =
    suggestPledgeBuyToken(pledgeToken, project) ||
    (pledgeToken > 0 ? Math.max(1, Math.ceil(pledgeToken)) : 1);
  return { min, max: null };
}

const PLEDGE_REASON_MESSAGES: Record<string, { zh: string; en: string }> = {
  PROJECT_STATE_TRADING: {
    zh: '项目须处于交易中状态，节点售罄后才可质押买入。',
    en: 'Project must be in trading state before pledge buy.',
  },
  PROJECT_NOT_TRADING: {
    zh: '项目须处于交易中状态，节点售罄后才可质押买入。',
    en: 'Project must be in trading state before pledge buy.',
  },
  PROJECT_TOKEN_BALANCE: {
    zh: '质押 Token 不足，请减少质押数量或先买入 Token。',
    en: 'Insufficient project token balance for the pledge amount.',
  },
  PLEDGE_NOT_GREATER_THAN_BUY: {
    zh: '本次新增买入数量至少须等于质押数量。',
    en: 'Buy amount must be greater than or equal to pledge amount.',
  },
  PLEDGE_EXCEEDS_BUY: {
    zh: '本次新增买入数量至少须等于质押数量。',
    en: 'Buy amount must be greater than or equal to pledge amount.',
  },
  MIN_SINGLE_BUY: {
    zh: '买入金额低于项目单笔最小限额，请增大本次新增买入数量。',
    en: 'Below project min single-buy; increase the buy amount.',
  },
  SELF_PAY_MIN_20_PCT: {
    zh: '自付至少须为曲线成本的 20%，请增大买入数量或减少质押信用。',
    en: 'Self-pay must be at least 20% of curve cost; increase buy or reduce pledge.',
  },
  POST_PLEDGE_RATIO_LIMIT: {
    zh: '交易后全局质押率将超过 70%，请增大买入数量或减少质押数量。',
    en: 'Post-trade pledge ratio would exceed 70%; increase buy or reduce pledge.',
  },
  STABLE_BALANCE: {
    zh: 'Stable 余额不足，请减少买入数量或补充稳定币。',
    en: 'Insufficient Stable balance; decrease buy amount or top up Stable.',
  },
  INVALID_PLEDGE_TOKEN: {
    zh: '质押数量无效，请重新输入。',
    en: 'Invalid pledge amount. Please re-enter.',
  },
  INVALID_BUY_TOKEN: {
    zh: '买入数量无效，请重新输入。',
    en: 'Invalid buy amount. Please re-enter.',
  },
};

export function mapPledgeReasonCode(
  reasonCode: string | undefined,
  lang: 'zh' | 'en',
  boundBuyToken?: string,
): string | null {
  if (!reasonCode) return null;
  const mapped = PLEDGE_REASON_MESSAGES[reasonCode];
  if (!mapped) return null;
  const base = mapped[lang];
  if (boundBuyToken && boundBuyToken !== '0') {
    return lang === 'zh'
      ? `${base}（边界约 ${boundBuyToken}）`
      : `${base} (bound ≈ ${boundBuyToken})`;
  }
  return base;
}

function extractPledgeErrorData(error: unknown): {
  code?: number;
  message?: string;
  reasonCode?: string;
  direction?: string;
  boundBuyToken?: string;
} {
  if (!error || typeof error !== 'object') return {};
  const err = error as Record<string, unknown>;
  const responseData = (err.response as { data?: Record<string, unknown> } | undefined)?.data;
  const nested = (err.data as Record<string, unknown> | null | undefined) || responseData?.data;
  const dataObj =
    nested && typeof nested === 'object' && !Array.isArray(nested)
      ? (nested as Record<string, unknown>)
      : undefined;

  return {
    code:
      typeof err.code === 'number'
        ? err.code
        : typeof responseData?.code === 'number'
          ? responseData.code
          : undefined,
    message: String(err.message || responseData?.message || ''),
    reasonCode: dataObj?.reasonCode != null ? String(dataObj.reasonCode) : undefined,
    direction: dataObj?.direction != null ? String(dataObj.direction) : undefined,
    boundBuyToken: dataObj?.boundBuyToken != null ? String(dataObj.boundBuyToken) : undefined,
  };
}

export function resolvePledgePreviewError(error: unknown, lang: 'zh' | 'en'): string {
  const extracted = extractPledgeErrorData(error);
  const byReason = mapPledgeReasonCode(extracted.reasonCode, lang, extracted.boundBuyToken);
  if (byReason) return byReason;

  // 30008 / 20013 在无 reasonCode 时不应再一律提示“买入过小”
  if (extracted.code === 30008 || extracted.code === 20013) {
    return lang === 'zh'
      ? '当前质押/买入参数不满足合约约束，请先查看可输入范围后调整。'
      : 'Pledge/buy parameters violate contract constraints. Adjust using the valid range.';
  }

  return extracted.message || (lang === 'zh' ? '质押报价失败' : 'Pledge quote failed');
}

function buildEventMessage(event: RuntimeEvent) {
  if (event.eventType === 'NodeSubscribed' && event.amountStable && event.amountToken) {
    const actor = event.actorAddress ? formatAddress(event.actorAddress) : 'User';
    return `${actor} subscribed with ${event.amountStable} stable for ${event.amountToken} tokens. ${event.summary}`;
  }

  if (
    (event.eventType === 'Buy' || event.eventType === 'Sell') &&
    event.amountStable &&
    event.amountToken
  ) {
    const actor = event.actorAddress ? formatAddress(event.actorAddress) : 'User';
    const verb = event.eventType === 'Buy' ? 'bought' : 'sold';
    return `${actor} ${verb} ${event.amountToken} tokens for ${event.amountStable} stable.`;
  }

  if (event.eventType === 'PledgeCreated' || event.eventType === 'Unpledged') {
    return event.summary;
  }

  return event.summary;
}

export function mapRuntimeEvents(events: RuntimeEvent[], projectId: string): TimelineEvent[] {
  return events.map((event, index) => ({
    id: `${event.txHash}-${index}`,
    projId: projectId,
    type: event.eventType,
    name: EVENT_LABELS[event.eventType] || event.eventType.replace(/([A-Z])/g, ' $1').trim(),
    msg: buildEventMessage(event),
    time: event.blockTime,
    icon: EVENT_ICONS[event.eventType] || 'Activity',
    txHash: event.txHash,
    actorAddress: event.actorAddress,
    amountStable: event.amountStable,
    amountToken: event.amountToken,
    price: event.price,
  }));
}

export function mapGraduationAnnouncements(
  announcements: GraduationAnnouncement[],
  projectId: string,
  options?: { stableDecimals?: number; referencePrice?: number | null },
): TimelineEvent[] {
  return announcements.map((announcement) => {
    const price = normalizeStablePrice(announcement.graduationPrice, options);
    return {
      id: `graduation-announcement-${announcement.id}-${announcement.announceTxHash}`,
      projId: projectId,
      type: 'GraduationAnnounced' as const,
      name: EVENT_LABELS.GraduationAnnounced,
      msg:
        announcement.status === 'executed'
          ? announcement.rCashMigrated
            ? `Graduation executed; migrated ${announcement.rCashMigrated} reserve cash.`
            : 'Graduation announcement executed.'
          : 'Graduation announced; waiting for notice period before execution.',
      time: announcement.announceTime || announcement.createdAt,
      icon: EVENT_ICONS.GraduationAnnounced,
      txHash: announcement.executeTxHash || announcement.announceTxHash,
      actorAddress: '',
      amountStable: announcement.rCashMigrated || undefined,
      price: price != null ? String(price) : announcement.graduationPrice || undefined,
    };
  });
}

function resolveUserVoteSupport(
  votes: GovernanceProposalItem['votes'],
  walletAddress?: string,
): boolean | null {
  if (!walletAddress || !votes?.length) return null;
  const address = walletAddress.toLowerCase();
  const vote = votes.find((item) => item.voterAddress?.toLowerCase() === address);
  return vote ? vote.support : null;
}

function formatUnixSeconds(value?: number | null): string {
  if (value == null || !Number.isFinite(Number(value)) || Number(value) <= 0) return '';
  return new Date(Number(value) * 1000).toISOString();
}

export function mapGovernanceProposal(
  proposal: GovernanceProposalItem | Record<string, unknown>,
  project: Pick<Project, 'id' | 'symbol'>,
  lang: 'zh' | 'en' = 'en',
  walletAddress?: string,
): Proposal {
  const normalized = normalizeGovernanceProposal(proposal);
  const paramOption = getParamOption(normalized.paramId);
  const unknownAction = isUnknownGovernanceAction(normalized.action);
  const paramLabel =
    normalized.paramLabel ||
    normalized.title ||
    (paramOption
      ? lang === 'zh'
        ? paramOption.labelZh
        : paramOption.labelEn
      : unknownAction
        ? lang === 'zh'
          ? `治理提案 #${normalized.proposalId}`
          : `Governance Proposal #${normalized.proposalId}`
        : normalized.action || (lang === 'zh' ? '协议参数' : 'Parameter Update'));
  const formattedNewValue =
    normalized.newValueDisplay || formatParamValue(normalized.paramId, normalized.newValue, lang);
  const formattedOldValue =
    normalized.oldValueDisplay || formatParamValue(normalized.paramId, normalized.oldValue, lang);
  const hasValueChange =
    !!(normalized.newValueDisplay || normalized.newValue) && formattedNewValue !== '-';

  const voteEndTime = normalized.voteEndTime != null ? Number(normalized.voteEndTime) : undefined;
  const voteStartTime =
    normalized.voteStartTime != null ? Number(normalized.voteStartTime) : undefined;
  const queuedTime = normalized.queuedTime != null ? Number(normalized.queuedTime) : undefined;

  return {
    id: String(normalized.proposalId),
    projectId: project.id,
    projectSymbol: project.symbol,
    title: paramLabel,
    description:
      normalized.changeSummary ||
      normalized.description ||
      (hasValueChange
        ? lang === 'zh'
          ? `将 ${paramLabel} 从 ${formattedOldValue} 调整为 ${formattedNewValue}`
          : `Adjust ${paramLabel} from ${formattedOldValue} to ${formattedNewValue}`
        : unknownAction
          ? lang === 'zh'
            ? `链上治理提案 #${normalized.proposalId}，参数详情待索引同步。`
            : `On-chain proposal #${normalized.proposalId}; parameter details pending indexer sync.`
          : lang === 'zh'
            ? `调整 ${paramLabel}`
            : `Adjust ${paramLabel}`),
    status: mapProposalStatus(normalized.status),
    votesFor: parseGovernanceAmount(normalized.forVotes),
    votesAgainst: parseGovernanceAmount(normalized.againstVotes),
    votesForDisplay: normalized.forVotesDisplay,
    votesAgainstDisplay: normalized.againstVotesDisplay,
    // 0714：以 voteEndTime 作为投票截止；兼容旧 endTime 字段
    endTime: formatUnixSeconds(voteEndTime) || normalized.endTime || normalized.executedAt || '',
    voteStartTime,
    voteEndTime,
    queuedTime,
    snapshotNodeEpoch:
      normalized.snapshotNodeEpoch != null ? Number(normalized.snapshotNodeEpoch) : undefined,
    createdAt: normalized.createdAt || formatUnixSeconds(voteStartTime) || '',
    action: normalized.action,
    proposer: normalized.proposerAddress || '',
    category: paramOption?.category === 'fee_split' ? 'fee_split' : 'parameter',
    paramId: normalized.paramId,
    newValue: normalized.newValue,
    oldValue: normalized.oldValue,
    userVoteSupport: resolveUserVoteSupport(normalized.votes, walletAddress),
  };
}
