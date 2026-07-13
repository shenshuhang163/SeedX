import { formatAddress } from '@packages/utils';

import type {
  GraduationAnnouncement,
  GovernanceProposalItem,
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

export function formatRelativeTime(isoDate: string, lang: 'zh' | 'en' = 'zh') {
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
  if ('scaleTierSnapshot' in item && item.scaleTierSnapshot?.defaultNodePrice) {
    const price = toNumber(item.scaleTierSnapshot.defaultNodePrice);
    if (price > 0) return price;
  }
  return 100;
}

function resolveSoldNodes(item: ProjectListItem | ProjectDetail) {
  if ('nodeSold' in item && item.nodeSold != null && item.nodeSold >= 0) {
    return Number(item.nodeSold);
  }
  if ('metrics' in item && item.metrics?.nodeSold != null && item.metrics.nodeSold >= 0) {
    return Number(item.metrics.nodeSold);
  }

  const totalNodes = resolveNodeCount(item);
  const nodeProgress = resolveNodeProgressPct(item, totalNodes);
  return Math.round((nodeProgress / 100) * totalNodes);
}

function resolveNodeProgressPct(item: ProjectListItem | ProjectDetail, totalNodes?: number) {
  if ('nodeProgressPct' in item && item.nodeProgressPct) {
    return toNumber(item.nodeProgressPct);
  }
  if ('metrics' in item && item.metrics?.nodeProgressPct) {
    return toNumber(item.metrics.nodeProgressPct);
  }

  const total = totalNodes ?? resolveNodeCount(item);
  if (total <= 0) return 0;

  const sold =
    'nodeSold' in item && item.nodeSold != null
      ? Number(item.nodeSold)
      : 'metrics' in item && item.metrics?.nodeSold != null
        ? Number(item.metrics.nodeSold)
        : 0;
  return (sold / total) * 100;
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

function resolveMaxSupply(_item: ProjectListItem | ProjectDetail) {
  return 10_000_000;
}

function resolveMetricPrice(
  item: ProjectListItem | ProjectDetail,
  metrics: ProjectMetrics | undefined,
  field: 'currentPrice' | 'floorPrice',
  fallback = 0,
) {
  const metricValue = metrics?.[field];
  if (metricValue) return toNumber(metricValue, fallback);

  if (field === 'currentPrice') {
    return toNumber(
      ('currentPrice' in item ? item.currentPrice : undefined) ||
        ('curveCurrentPrice' in item ? item.curveCurrentPrice : undefined),
      fallback,
    );
  }

  return toNumber('floorPrice' in item ? item.floorPrice : undefined, fallback);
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
  const maxSupply = resolveMaxSupply(item);
  const updatedAt = resolveUpdatedAt(item);
  const createdAt = resolveCreatedAt(item);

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
    totalPledged: 0,
    lpSplits: resolveLpSplits(fees),
    creatorAddress: item.issuerAddress,
    brandImage: item.logoUrl || undefined,
    volume24h: 0,
    marketCap: toNumber(item.circulatingMarketCap),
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
    supply: toNumber(metrics?.supplyTotal),
    maxSupply: resolveMaxSupply(detail),
    raisedAmount: resolveRaisedAmount(detail, metrics),
    targetAmount: totalNodes * nodePrice,
    nodePrice,
    totalNodes,
    soldNodes,
    pledgeApy: buyFeeRate > 0 ? buyFeeRate * 100 : 0,
    buyFeeRate,
    minSingleBuyStable: toNumber(detail.minSingleBuyStable),
    maxSingleBuyStable: toNumber(detail.maxSingleBuyStable),
    totalPledged: toNumber(metrics?.supplyPledged),
    lpSplits: resolveLpSplits(fees, pool),
    creatorAddress: detail.issuerAddress,
    brandImage: detail.logoUrl || undefined,
    volume24h: 0,
    marketCap: toNumber(metrics?.circulatingMarketCap),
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
    reserveCash: onChainState?.reserveCash || metrics?.reserveCash,
    altTokenAddress: detail.altTokenAddress || undefined,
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
  PledgeCreated: 'Pledge Created',
  Unpledged: 'Unpledged',
  GraduationAnnounced: 'Graduation Announced',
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
  PledgeCreated: 'Lock',
  Unpledged: 'Unlock',
  GraduationAnnounced: 'Megaphone',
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

export function resolveNodeTokenUnitPrice(
  project: Pick<Project, 'nodePrice' | 'maxSupply' | 'totalNodes' | 'currentPrice'>,
): number {
  const tokensPerNode = project.totalNodes > 0 ? project.maxSupply / project.totalNodes : 0;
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

export function resolvePledgePreviewError(
  error: { code?: number; message?: string },
  lang: 'zh' | 'en',
): string {
  if (error.code === 30008) {
    return lang === 'zh'
      ? '目标买入量过小：曲线成本 + 手续费需落在项目单笔买入限额内，请提高 buyToken。'
      : 'Target buy amount is too small: curve cost + fee must stay within the project single-buy limits. Increase buyToken.';
  }

  return error.message || (lang === 'zh' ? '质押报价失败' : 'Pledge quote failed');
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
): TimelineEvent[] {
  return announcements.map((announcement) => ({
    id: `graduation-announcement-${announcement.id}-${announcement.announceTxHash}`,
    projId: projectId,
    type: 'GraduationAnnounced',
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
    price: announcement.graduationPrice || undefined,
  }));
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
    endTime: normalized.endTime || normalized.executedAt || '',
    createdAt: normalized.createdAt || '',
    action: normalized.action,
    proposer: normalized.proposerAddress || '',
    category: paramOption?.category === 'fee_split' ? 'fee_split' : 'parameter',
    paramId: normalized.paramId,
    newValue: normalized.newValue,
    oldValue: normalized.oldValue,
    userVoteSupport: resolveUserVoteSupport(normalized.votes, walletAddress),
  };
}
