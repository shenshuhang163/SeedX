export type ProjectStatus = 'upcoming' | 'node_sale' | 'curve_trading' | 'graduated';

export interface Project {
  id: string;
  name: string;
  symbol: string;
  description: string;
  details: string;
  status: ProjectStatus;
  textColor: string;
  accentColor: string;
  borderColor: string;
  bgGradient: string;
  radialBg: string;
  currentPrice: number;
  floorPrice: number;
  supply: number;
  maxSupply: number;
  raisedAmount: number;
  targetAmount: number;
  nodePrice: number;
  totalNodes: number;
  soldNodes: number;
  pledgeApy: number;
  buyFeeRate?: number;
  minSingleBuyStable?: number;
  /** 建项时固化的单地址节点认购数量上限 */
  maxNodesPerAddress?: number;
  /** 项目固化节点 cliff 秒数 */
  nodeVestingCliffDuration?: number;
  /** 项目固化节点总释放秒数 */
  nodeVestingTotalDuration?: number;
  /** 单节点对应 Token 数量（lockNode 下限）；来自链上 nodeTokenUnit，不是 maxSupply/节点数 */
  nodeTokenUnit?: string;
  /** 档位 F_open，用于在缺少 nodeTokenUnit 时估算 Node_Token_Unit = nodePrice / F_open */
  fOpen?: number;
  /** 绝对曲线 flat 结束锚点 x1 */
  curveX1?: number;
  /** 绝对曲线 shoulder 锚点 x2，不是 2 * openingSupply，也不是 2 倍价格点 */
  curveX2?: number;
  /** 绝对曲线 S_ref 锚点（P(x3)=5×F_open），不是 10 * openingSupply */
  curveReferenceSupply?: number;
  totalPledged: number;
  lpSplits: {
    nodes: number;
    creator: number;
    platform: number;
  };
  creatorAddress: string;
  brandImage?: string;
  volume24h?: number;
  marketCap?: number;
  circulatingMarketCap?: number;
  lockedMarketCap?: number;
  totalMarketCap?: number;
  circulatingMarketCapPct?: number;
  lockedMarketCapPct?: number;
  holdersCount?: number;
  aboveFloor?: number;
  fdv?: number;
  nodeProgressPct?: number;
  updatedAt?: string;
  createdAt?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
  rankMultiplier?: string;
  ageString?: string;
  isVerified?: boolean;
  lifecycleState?: string;
  nodeSaleDeadline?: number;
  tradingStartedAt?: number;
  volume30d?: string;
  graduationAnnounceTime?: number;
  graduationExecuteAt?: number;
  graduationNotice?: number;
  graduatedPoolId?: string;
  graduationAdapter?: string;
  graduationHookOrLock?: string;
  graduatedAt?: number;
  graduationReserveThreshold?: string;
  graduationTradingDuration?: number;
  graduationAnnounceDelay?: number;
  graduationTurnoverThresholdBps?: number;
  /** 曲线净资金地板分配 BPS；canonical V2 为 3482 */
  floorAllocationBps?: number;
  /** 地板棘轮阈值 BPS；默认 200 */
  ratchetThresholdBps?: number;
  /** 全项目未偿还质押本金（稳定币可读数量） */
  totalPledgeDebtStable?: string;
  reserveCash?: string;
  altTokenAddress?: string;
  altTokenSymbol?: string;
  altTokenPerNode?: string;
  altTokenDecimals?: number;
}

export interface Proposal {
  id: string;
  projectId: string;
  projectSymbol: string;
  title: string;
  description: string;
  status: 'active' | 'pending_tally' | 'passed' | 'rejected' | 'executed';
  votesFor: number;
  votesAgainst: number;
  votesForDisplay?: string;
  votesAgainstDisplay?: string;
  /** 投票截止展示时间（ISO 或本地化字符串） */
  endTime: string;
  voteStartTime?: number;
  voteEndTime?: number;
  queuedTime?: number;
  snapshotNodeEpoch?: number;
  createdAt?: string;
  action?: string;
  proposer: string;
  category: 'parameter' | 'fee_split';
  paramId?: number;
  newValue?: string;
  oldValue?: string;
  splitNodes?: number;
  splitCreator?: number;
  splitPlatform?: number;
  /** true = 支持, false = 反对, null/undefined = 未投票 */
  userVoteSupport?: boolean | null;
}

export interface Message {
  id: string;
  category: 'platform' | 'project' | 'governance' | 'rewards' | 'risk';
  title: string;
  content: string;
  time: string;
  unread: boolean;
  projectSymbol?: string;
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  unlocked: boolean;
  unlockedAt?: string;
  icon: string;
}

export interface TxHistory {
  id: string;
  type: 'buy' | 'sell' | 'node_buy' | 'node' | 'pledge' | 'unpledge' | 'vote';
  projectSymbol: string;
  amount: string;
  valueUsd: string;
  userAddress: string;
  status: 'success' | 'pending';
  timestamp: string;
  txHash: string;
  price?: string;
  summary?: string;
  timeLabel?: string;
}

export interface AdminSystemStatus {
  mysqlHealthy: boolean;
  workerOnline: boolean;
  rpcSynced: boolean;
  smokePassed: boolean;
  multisigReady: boolean;
  blockHeight: number;
  lastSyncTime: string;
}

export interface AuditLog {
  id: string;
  module: string;
  message: string;
  status: 'info' | 'success' | 'warning' | 'error';
  timestamp: string;
}

export interface TimelineEvent {
  id: string;
  projId: string;
  type: string;
  name: string;
  msg: string;
  time: string;
  icon: string;
  txHash?: string;
  actorAddress?: string;
  amountStable?: string;
  amountToken?: string;
  price?: string;
}

export interface WalletBalance {
  usdt: number;
  avm: number;
}
