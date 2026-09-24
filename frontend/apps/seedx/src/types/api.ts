export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
}

export interface PublicConfigScaleTier {
  scaleTier: string;
  tierName?: string;
  version?: number;
  curveTableAddress: string;
  graduationAdapter: string;
  fOpen: string;
  minNodeCount?: string;
  defaultNodeCount: string;
  maxNodeCount?: string;
  minNodePrice?: string;
  defaultNodePrice: string;
  maxNodePrice?: string;
  nodeSaleDuration?: number;
  /** 节点释放 cliff 秒数；创建时从 Tier 固化 */
  nodeVestingCliffDuration?: number;
  /** 节点释放总周期秒数（须 > cliff）；创建时从 Tier 固化 */
  nodeVestingTotalDuration?: number;
  governanceVotingPeriod: number;
  governanceTimelock: number;
  graduationMinTradingDuration: number;
  graduationNotice: number;
  graduationVolumeWindow?: number;
  graduationTurnoverThresholdBps?: number;
  curveParamsHash: string;
  curvePointsHash?: string;
  curveCodeHash?: string;
  curveRuntimeCodeHash?: string;
  curveFactoryCreated?: boolean;
  curveRegistered?: boolean;
  curveProductionTable?: boolean;
  curveFinalized?: boolean;
  curveModel?: string;
  curvePointCount?: number;
  curveX1?: string;
  curveX2?: string;
  curveReferenceSupply?: string;
  curveReferencePrice?: string;
  buyFeeRatePpm?: number;
  sellFeeRatePpm?: number;
  profitTaxRatePpm?: number;
  feeFloorBps?: number;
  feeNodeBps?: number;
  feeIssuerBps?: number;
  feePlatformBps?: number;
  taxFloorBps?: number;
  taxNodeBps?: number;
  taxIssuerBps?: number;
  taxPlatformBps?: number;
  economicRatesMutable?: boolean;
  economicPolicyMutable?: boolean;
  economicPolicyScope?: string;
  distributionPolicyMutable?: boolean;
  distributionPolicyScope?: string;
  allowedGovernanceParamIds?: number[];
  dependencyIntegrityVerified?: boolean;
  integritySnapshotBlock?: number;
  enabled: boolean;
}

export interface AdapterDependencyIntegritySnapshot {
  verified: boolean;
  positionManagerCodeHash: string;
  positionManagerRuntimeCodeHash: string;
  poolManagerCodeHash: string;
  poolManagerRuntimeCodeHash: string;
  permit2CodeHash: string;
  permit2RuntimeCodeHash: string;
}

export interface DependencyIntegritySnapshot {
  verified: boolean;
  snapshotBlock: number;
  platformCodeHash: string;
  platformRuntimeCodeHash: string;
  hookAddress: string;
  hookCodeHash: string;
  hookRuntimeCodeHash: string;
  curveRegistry: string;
  trustedGraduationAdapter: string;
  trustedGraduationAdapterCodeHash: string;
  trustedGraduationAdapterRuntimeCodeHash: string;
  adapterDependencies: AdapterDependencyIntegritySnapshot;
}

export interface CallerPolicyConfig {
  /** 链上是否按 EOA、EIP-7702 或合约账户类型限制调用者；当前发布应为 false */
  chainCallerTypeRestriction: boolean;
  acceptedCallers: Array<'eoa' | 'eip7702' | 'contract' | string>;
  /** 当前链上身份与记账归属口径为精确 msg.sender */
  identityBasis: string;
  /** Safe/ERC-1271 等应用层会话签名支持状态 */
  contractSignatureSupport: string;
}

export interface PublicConfig {
  protocolVersion: string;
  releaseType: string;
  deploymentComplete: boolean;
  graduationsComplete: boolean;
  releaseLive: boolean;
  releaseNote: string;
  chainId: number;
  chainName: string;
  rpcUrl: string;
  explorerUrl?: string;
  stableTokenSymbol: string;
  stableTokenAddress: string;
  stableTokenDecimals: number;
  platformAddress: string;
  platformMultisig: string;
  platformPayout?: string;
  platformAdmin?: string;
  creationFeeAdmin?: string;
  curveTableRegistry: string;
  projectImplementation: string;
  projectRules?: string;
  graduationAdapter?: string;
  graduationEnabled: boolean;
  graduationDisabledReason?: string;
  bridgeEnabled: boolean;
  bridgeDisabledReason?: string;
  uniswapV4Hook?: string;
  uniswapV4PositionManager?: string;
  uniswapV4PoolManager?: string;
  uniswapV4Permit2?: string;
  creationFee: string;
  /** 平台固定节点募集目标（人类可读稳定币数量）；建项须 nodeCount * nodePrice 严格等于该值 */
  nodeRaiseTarget?: string;
  sourceBundleHash?: string;
  deploymentStartBlock: number;
  scaleTiers: PublicConfigScaleTier[];
  dependencyIntegrity?: DependencyIntegritySnapshot;
  callerPolicy?: CallerPolicyConfig;
  walletConnect?: {
    projectId: string;
    relayUrl: string;
    enabled: boolean;
    appUniversalLink: string;
  };
}

export interface ScaleTierSnapshot {
  scaleTier: string;
  tierName?: string;
  version?: number;
  curveTableAddress?: string;
  graduationAdapter?: string;
  fOpen: string;
  minNodeCount?: string;
  defaultNodeCount?: string;
  maxNodeCount?: string;
  minNodePrice?: string;
  defaultNodePrice?: string;
  maxNodePrice?: string;
  nodeSaleDuration?: number;
  nodeVestingCliffDuration?: number;
  nodeVestingTotalDuration?: number;
  governanceVotingPeriod?: number;
  governanceTimelock?: number;
  graduationMinTradingDuration?: number;
  graduationNotice?: number;
  graduationVolumeWindow?: number;
  graduationTurnoverThresholdBps?: number;
  curveParamsHash?: string;
  curvePointsHash?: string;
  curveCodeHash?: string;
  curveRuntimeCodeHash?: string;
  curveFactoryCreated?: boolean;
  curveRegistered?: boolean;
  curveProductionTable?: boolean;
  curveFinalized?: boolean;
  curveModel?: string;
  curvePointCount?: number;
  curveX1?: string;
  curveX2?: string;
  curveReferenceSupply?: string;
  curveReferencePrice?: string;
  buyFeeRatePpm?: number;
  sellFeeRatePpm?: number;
  profitTaxRatePpm?: number;
  feeFloorBps?: number;
  feeNodeBps?: number;
  feeIssuerBps?: number;
  feePlatformBps?: number;
  taxFloorBps?: number;
  taxNodeBps?: number;
  taxIssuerBps?: number;
  taxPlatformBps?: number;
  economicRatesMutable?: boolean;
  economicPolicyMutable?: boolean;
  economicPolicyScope?: string;
  distributionPolicyMutable?: boolean;
  distributionPolicyScope?: string;
  allowedGovernanceParamIds?: number[];
  dependencyIntegrityVerified?: boolean;
  integritySnapshotBlock?: number;
  enabled?: boolean;
  m1?: string;
  m2?: string;
  /** @deprecated 优先用 curveX2 */
  x2?: string;
  b2?: string;
}

export interface ProjectFees {
  projectAddress?: string;
  platformPayout: string;
  buyFeeRatePpm: number;
  sellFeeRatePpm: number;
  profitTaxRatePpm: number;
  feeFloorBps: number;
  feeNodeBps: number;
  feeIssuerBps: number;
  feePlatformBps: number;
  taxFloorBps?: number;
  taxNodeBps?: number;
  taxIssuerBps?: number;
  taxPlatformBps?: number;
  lpFeeNodeBps: number;
  lpFeeCreatorBps: number;
  lpFeePlatformBps: number;
  snapshotBlock?: number;
}

export interface ProjectListItem {
  projectAddress: string;
  tokenName: string;
  tokenSymbol: string;
  issuerAddress: string;
  scaleTier: string;
  state: ProjectState;
  currentPrice?: string;
  marketPrice?: string;
  marketPriceSource?: string;
  marketPriceLive?: boolean;
  marketPriceSnapshotBlock?: number;
  floorPrice?: string;
  currentSupply?: string;
  lockedSupply?: string;
  nodeFundraiseStable?: string;
  circulatingMarketCap?: string;
  lockedMarketCap?: string;
  totalMarketCap?: string;
  marketCap?: string;
  circulatingMarketCapPct?: string;
  lockedMarketCapPct?: string;
  fdv?: string;
  nodeSold?: number;
  nodeCount?: number;
  nodeProgressPct?: string;
  updatedAt?: string;
  createdAt?: string;
  curveNodeCount?: number;
  curveCurrentSupply?: string;
  curveCurrentPrice?: string;
  logoUrl?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
}

export type ProjectState = 'node_sale' | 'launch_failed' | 'trading' | 'graduating' | 'graduated';

export interface ProjectMetrics {
  projectAddress: string;
  currentPrice: string;
  marketPrice?: string;
  marketPriceSource?: string;
  marketPriceLive?: boolean;
  marketPriceSnapshotBlock?: number;
  floorPrice: string;
  supplyTotal: string;
  supplyUserTotal: string;
  supplyNode: string;
  supplyPledged: string;
  lockedSupply?: string;
  floorPool: string;
  marketPool: string;
  reserveCash: string;
  circulatingMarketCap: string;
  lockedMarketCap?: string;
  totalMarketCap?: string;
  marketCap?: string;
  circulatingMarketCapPct?: string;
  lockedMarketCapPct?: string;
  fdv: string;
  nodeSold?: number;
  nodeCount?: number;
  nodeProgressPct: string;
  availableReserve?: string;
  redeemableValue?: string;
  floorCoverageRatio?: string;
  maxSafeFloor?: string;
  isFloorSolvent?: boolean;
  lastUpdatedAt?: string;
}

export interface OnChainProjectState {
  projectAddress: string;
  chainId?: number;
  blockNumber?: number;
  projectState?: ProjectState | string;
  issuer?: string;
  platformPayout?: string;
  stableToken?: string;
  /** 稳定币真实精度；勿写死 6/18 */
  stableTokenDecimals?: number;
  curveTable?: string;
  curveParamsHash?: string;
  altToken?: string;
  altTokenDecimals?: number;
  altTokenPerNode?: string;
  altTokenPerNodeWei?: string;
  currentPrice?: string;
  marketPrice?: string;
  marketPriceSource?: string;
  marketPriceLive?: boolean;
  marketPriceSnapshotBlock?: number;
  floorPrice?: string;
  supplyTotal?: string;
  supplyUserTotal?: string;
  supplyNode?: string;
  supplyPledged?: string;
  /** 项目未偿还质押本金，稳定币可读数量 */
  totalPledgeDebtStable?: string;
  curveSupply?: string;
  floorPool?: string;
  marketPool?: string;
  reserveCash?: string;
  /** 曲线净资金地板分配 BPS；canonical V2 为 3482 */
  floorAllocationBps?: string;
  ratchetThresholdBps?: string;
  ratchetThreshold?: string;
  buyFeeRate?: string;
  sellFeeRate?: string;
  profitTaxRate?: string;
  minSingleBuyStable?: string;
  nodeSold?: number;
  nodeCount?: number;
  nodePriceStable?: string;
  nodeTargetStable?: string;
  nodeTokenUnit?: string;
  nodeProgressPct?: string;
  nodeSaleDeadline?: number;
  tradingStartedAt?: number;
  volume30d?: string;
  graduationWindowVolume?: string;
  /** 建项时固化的单地址节点认购数量上限 */
  maxNodesPerAddress?: number;
  /** 项目创建时固化的节点 cliff 秒数（亦可通过 vestingConfig 读取） */
  nodeVestingCliffDuration?: number;
  /** 项目创建时固化的节点总释放秒数 */
  nodeVestingTotalDuration?: number;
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
  graduationVolumeWindow?: number;
  graduationTurnoverThresholdBps?: number;
  votingPeriodDuration?: number;
  timelockDelayDuration?: number;
  nodeVotingEpoch?: number;
  feeFloorBps?: string;
  feeNodeBps?: string;
  feeIssuerBps?: string;
  feePlatformBps?: string;
  taxFloorBps?: string;
  taxNodeBps?: string;
  taxIssuerBps?: string;
  taxPlatformBps?: string;
  lpFeeNodeBps?: string;
  lpFeeCreatorBps?: string;
  lpFeePlatformBps?: string;
  nextProposalId?: number;
  totalVotingPower?: string;
  lastSyncedAt?: string;
  dataSource?: string;
}

export interface ProjectDetail {
  projectAddress: string;
  tokenName: string;
  tokenSymbol: string;
  issuerAddress: string;
  scaleTier: string;
  state: ProjectState;
  description?: string;
  platformPayoutAddr?: string;
  altTokenAddress?: string;
  altTokenSymbol?: string;
  altTokenPerNode?: string;
  altTokenDecimals?: number;
  nodeCount: number;
  nodeSold: number;
  nodePriceStable: string;
  /** 建项时固化的单地址节点认购数量上限 */
  maxNodesPerAddress?: number;
  buyFeeRate: string;
  sellFeeRate: string;
  profitTaxRate: string;
  minSingleBuyStable: string;
  createdAt?: string;
  logoUrl?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
  metrics?: ProjectMetrics;
  onChainState?: OnChainProjectState;
  scaleTierSnapshot?: ScaleTierSnapshot;
  userPosition?: Record<string, unknown>;
}

export interface ProjectRuntime {
  project: ProjectDetail;
  indexing?: Record<string, unknown>;
  pool?: ProjectPoolResponse;
  governance?: ProjectGovernance;
  fees?: ProjectFees;
  incomeSummary?: Record<string, unknown>;
  operationStats?: Record<string, unknown>;
  userPosition?: UserPosition | null;
  recentEvents?: RuntimeEvent[];
}

export interface GraduationAnnouncement {
  id: number;
  projectAddress: string;
  announceTxHash: string;
  announceTime: string;
  executableAt?: string | null;
  rollingVolume?: string;
  turnoverRateBps?: number;
  executeTxHash?: string | null;
  executeTime?: string | null;
  graduationPrice?: string | null;
  rCashMigrated?: string | null;
  graduatedPoolId?: string | null;
  pledgedBurned?: string;
  status: string;
  createdAt: string;
}

export interface ExternalPoolPosition {
  projectAddress: string;
  adapterAddress?: string;
  poolId?: string;
  tokenId?: string;
  stableAmount?: string;
  stableUsed?: string;
  sqrtPriceX96?: string;
  tickLower?: number;
  tickUpper?: number;
  txHash?: string;
  blockNumber?: number;
  blockTime?: string;
}

export interface LPFeeCollectPreview {
  canCollect: boolean;
  stableFees: string;
  stableFeesWei: string;
  tokenFees: string;
  tokenFeesWei: string;
  stableTokenAddress?: string;
  stableTokenSymbol?: string;
  stableTokenDecimals?: number;
  projectTokenAddress?: string;
  projectTokenSymbol?: string;
  projectTokenDecimals?: number;
  snapshotBlock?: number;
  dataSource?: 'chain_state' | 'chain_eth_call' | 'unavailable' | string;
  unavailableReason?: string;
}

export interface ProjectPoolResponse {
  projectAddress: string;
  graduatedPoolId?: string;
  graduationAdapter?: string;
  graduationHookOrLock?: string;
  graduationAnnounceTime?: number;
  graduationExecuteAt?: number;
  graduationNotice?: number;
  lpNodeBps?: string;
  lpCreatorBps?: string;
  lpPlatformBps?: string;
  graduatedAt?: number;
  blockNumber?: number;
  dataSource?: string;
  recentAnnouncements?: GraduationAnnouncement[];
  recentPoolEvents?: RuntimeEvent[];
  /** Robinhood / Uniswap v4 外部池仓位 */
  uniswapV4Position?: ExternalPoolPosition | null;
  /** @deprecated 兼容旧字段名，优先读 uniswapV4Position */
  infinityPosition?: ExternalPoolPosition | null;
  collectPreview?: LPFeeCollectPreview | null;
}

export interface RuntimeEvent {
  eventType: string;
  txHash: string;
  blockNumber: number;
  blockTime: string;
  actorAddress: string;
  summary: string;
  amountStable?: string;
  amountToken?: string;
  price?: string;
  priceSource?: string;
}

export interface ProjectGovernance {
  projectAddress: string;
  proposalCount: number;
  activeCount?: number;
  executedCount?: number;
  currentUser?: string;
  currentUserCanPropose?: boolean;
  currentUserVotingPower?: string;
  currentUserVotingPowerDisplay?: string;
  totalVotingPower?: string;
  totalVotingPowerDisplay?: string;
  nextProposalId?: number;
  proposals: GovernanceProposalItem[] | null;
}

export interface ProjectGovernanceListResponse extends PaginatedResponse<GovernanceProposalItem> {
  projectAddress: string;
  proposalCount: number;
  nodeTokenUnit?: string;
  allowedParamIds?: number[];
  recommendedParamIds?: number[];
  unavailableParamIds?: number[];
}

export interface GovernanceVoteItem {
  proposalId: number;
  projectAddress: string;
  voterAddress: string;
  support: boolean;
  weight: string;
  weightDisplay?: string;
  txHash: string;
  blockNumber: number;
  blockTime: string;
}

export interface GovernanceProposalItem {
  proposalId: number;
  projectAddress: string;
  proposerAddress: string;
  action: string;
  paramKey?: string;
  paramLabel?: string;
  valueUnit?: string;
  metadataUri?: string;
  /** @deprecated 0714 基线改用 voteStartTime / voteEndTime */
  startBlock?: number;
  /** @deprecated 0714 基线改用 voteStartTime / voteEndTime */
  endBlock?: number;
  voteStartTime?: number;
  voteEndTime?: number;
  queuedTime?: number;
  snapshotTotalVotingPower?: string;
  snapshotNodeEpoch?: number;
  forVotes: string;
  forVotesDisplay?: string;
  againstVotes: string;
  againstVotesDisplay?: string;
  status: string;
  createdTxHash?: string;
  executedTxHash?: string;
  createdAt?: string;
  executedAt?: string;
  votes?: GovernanceVoteItem[] | null;
  paramId?: number;
  newValue?: string;
  oldValue?: string;
  oldValueDisplay?: string;
  newValueDisplay?: string;
  changeSummary?: string;
  title?: string;
  description?: string;
  endTime?: string;
}

export type GovernanceProposal = GovernanceProposalItem & {
  votesFor?: string;
  votesAgainst?: string;
  proposer?: string;
};

export interface ProjectPreviewPayload {
  tokenName: string;
  tokenSymbol: string;
  scaleTier: string;
  nodeCount: number;
  nodePrice: string;
  /** 建项时固化的单地址节点认购数量上限；须在 1..nodeCount */
  maxNodesPerAddress: number;
  minSingleBuy: string;
  /** 手续费节点 BPS；与 feeIssuerBps 同为 0 表示采用当前 Tier 默认，否则两者必须合计 3000 */
  feeNodeBps?: number;
  feeIssuerBps?: number;
  /** 盈利税节点 BPS；与 taxIssuerBps 同为 0 表示采用当前 Tier 默认，否则两者必须合计 3000 */
  taxNodeBps?: number;
  taxIssuerBps?: number;
  altTokenAddress?: string;
  altTokenPerNode?: string;
  logoUrl?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
  description?: string;
}

export interface AltTokenConfigSnapshot {
  enabled: boolean;
  address: string;
  symbol: string;
  decimals: number;
  amountPerNode: string;
  amountPerNodeWei: string;
}

export interface NormalizedProjectConfig {
  tokenName: string;
  tokenSymbol: string;
  scaleTier: string;
  nodeCount: number;
  nodePrice: string;
  maxNodesPerAddress: number;
  buyFeeRatePpm: number;
  sellFeeRatePpm: number;
  profitTaxRatePpm: number;
  minSingleBuy: string;
  feeFloorBps: number;
  feeNodeBps: number;
  feeIssuerBps: number;
  feePlatformBps: number;
  taxFloorBps: number;
  taxNodeBps: number;
  taxIssuerBps: number;
  taxPlatformBps: number;
  economicRatesMutable?: boolean;
  economicPolicyMutable?: boolean;
  economicPolicyScope?: string;
  floorShareMutable?: boolean;
  platformShareMutable?: boolean;
  distributionPolicyMutable?: boolean;
  distributionPolicyScope?: string;
  allowedGovernanceParamIds?: number[];
  altToken: AltTokenConfigSnapshot;
}

/** 创建预览派生摘要；x2 是固定 shoulder，S_ref 是 5×F_open 锚点，不是 openingSupply 的倍数 */
export interface ProjectionSummary {
  nodeCount?: string;
  nodePrice?: string;
  nodeTargetStable?: string;
  openingTotalSupply?: string;
  shoulderMarketPrice?: string;
  shoulderTotalSupply?: string;
  shoulderAdditionalStable?: string;
  referenceMarketPrice?: string;
  referenceTotalSupply?: string;
  referenceMarketCap?: string;
  referenceAdditionalStable?: string;
  referenceFloorPrice?: string;
  referenceFloorPool?: string;
  referenceMarketPool?: string;
  referenceFloorToPriceRatio?: string;
  referenceExternalStableWithPledge?: string;
  nodeTokenUnit?: string;
  nodeSupply?: string;
  floorPrice?: string;
  minSingleBuy?: string;
  nodeSaleDuration?: number;
  nodeVestingCliffDuration?: number;
  nodeVestingTotalDuration?: number;
  maxNodesPerAddress?: string | number;
  curveSnapshotBlock?: number;
  curveTableVerified?: boolean;
  /** derived_endpoint_normalized_tanh_v2：从实际开盘供给积分到固定 x2 / S_ref */
  projectionModel?: string;
  /** @deprecated 兼容旧字段，优先用 shoulder* */
  twoXMarketPrice?: string;
  twoXTotalSupply?: string;
  twoXAdditionalStable?: string;
  /** @deprecated 兼容旧字段，优先用 reference* */
  tenXMarketPrice?: string;
  tenXTotalSupply?: string;
  tenXMarketCap?: string;
  tenXAdditionalStable?: string;
  tenXFloorPrice?: string;
  tenXFloorPool?: string;
  tenXMarketPool?: string;
  tenXFloorToPriceRatio?: string;
  tenXExternalStableWithPledge?: string;
  /** @deprecated 兼容旧字段，优先用 nodeTargetStable */
  nodeFundraiseStable?: string;
  /** @deprecated 兼容旧字段，优先用 openingTotalSupply */
  estimatedOpenSupply?: string;
  /** @deprecated 兼容旧字段，优先用 referenceFloorPrice / floorPrice */
  estimatedOpenFloor?: string;
  /** @deprecated 兼容旧字段，优先用 referenceFloorPool */
  estimatedFloorPool?: string;
  /** @deprecated 兼容旧字段，优先用 referenceMarketPool */
  estimatedMarketPool?: string;
}

export interface ProjectPreviewResult {
  valid: boolean;
  symbolAvailable: boolean;
  warnings: string[];
  normalizedConfig?: NormalizedProjectConfig;
  scaleTierSnapshot: ScaleTierSnapshot;
  creationFee?: string;
  projection: ProjectionSummary;
  snapshotBlock?: number;
}

export interface TxApproval {
  token: string;
  spender: string;
  amount: string;
  tokenSymbol?: string;
  required?: boolean;
}

export interface ApiTxApproval {
  tokenAddress: string;
  tokenSymbol?: string;
  tokenDecimals?: number;
  /** Must equal the same tx-params response target; compared locally before approve. */
  spender: string;
  amount: string;
  amountWei: string;
  currentAllowanceWei?: string;
  reason?: string;
  required?: boolean;
  approvalRequired?: boolean;
}

export interface TxPreflight {
  readyToSubmit?: boolean;
  /** 仅用于展示；caller-neutral 合约不应据此阻止交易 */
  walletType?: 'unknown' | 'eoa' | 'eip7702' | 'contract' | string;
  approvalsComplete?: boolean;
  simulationStatus?: string;
  reasonCode?: string;
  reason?: string;
  nextAction?: string;
  estimatedGas?: string;
  nativeBalanceWei?: string;
  estimatedGasCostWei?: string;
  nativeBalanceSufficient?: boolean;
}

export interface TxParamsPayload {
  target: string;
  method?: string;
  calldata: string;
  value?: string;
  chainId?: number;
  args?: Record<string, string>;
  requiredApprovals?: ApiTxApproval[];
  balanceChecks?: Array<{
    tokenAddress: string;
    tokenSymbol?: string;
    tokenDecimals?: number;
    owner: string;
    amount: string;
    amountWei?: string;
    currentBalanceWei?: string;
    sufficient?: boolean;
    shortfallWei?: string;
    reason?: string;
  }>;
  checks?: Record<string, unknown>;
  quote?: Record<string, unknown>;
  creationFee?: string;
  scaleTierSnapshot?: ScaleTierSnapshot | Record<string, string | number | boolean>;
  warnings?: string[];
  snapshotBlock?: number;
  preflight?: TxPreflight;
}

export interface CreateProjectTxParams extends TxParamsPayload {
  /** 用户本次签名接受的最高建项费（可读 Stable） */
  maxCreationFee?: string;
  /** 编码进 createProject.maxCreationFee 的原始 uint256 */
  maxCreationFeeWei?: string;
  /** 编码进 createProject.expectedTierVersion */
  expectedTierVersion?: number;
  /** Unix 秒；后端为快照时间 +30 分钟 */
  deadline?: number;
  /** 后端归一化后的最终建项配置；确认页必须以此为准 */
  normalizedConfig?: NormalizedProjectConfig;
  nativeFee?: {
    required: boolean;
    tokenSymbol: string;
    recipient: string;
    amount: string;
    amountWei: string;
    description?: string;
  };
}

export type ProjectAction =
  | 'subscribe_node'
  | 'mark_launch_failed'
  | 'claim_refund'
  | 'claim_alt_token'
  | 'buy'
  | 'sell'
  | 'pledge_buy'
  | 'unpledge'
  | 'lock_node'
  | 'claim_unlocked'
  | 'claim_fees'
  | 'claim_taxes'
  | 'create_proposal'
  | 'vote'
  | 'tally_votes'
  | 'execute_proposal'
  | 'trigger_graduation'
  | 'cancel_graduation'
  | 'execute_graduation'
  | 'collect_and_distribute';

export interface QuoteBuyResult {
  tokenOut: string;
  feeStable: string;
  netCash: string;
  currentPrice: string;
  newPrice: string;
  averagePrice: string;
  priceImpactPct: string;
  snapshotBlock?: number;
}

export interface QuoteBuyByTokenResult {
  cashIn: string;
  tokenOut?: string;
  feeStable?: string;
  netCash?: string;
  currentPrice?: string;
  newPrice?: string;
  averagePrice?: string;
  priceImpactPct?: string;
  snapshotBlock?: number;
}

export interface QuoteSellResult {
  grossStable: string;
  feeStable: string;
  profitStable: string;
  profitTaxStable: string;
  cashOut: string;
  currentPrice: string;
  newPrice: string;
  averagePrice: string;
  priceImpactPct: string;
  snapshotBlock?: number;
}

export interface QuoteSellByCashResult {
  tokenIn: string;
}

export interface QuotePledgeResult {
  curveCostStable: string;
  borrowedStable: string;
  feeStable: string;
  userPayStable: string;
  selfPayPct: string;
  postPledgeRatioPct: string;
  snapshotBlock?: number;
}

export type PledgeReasonCode =
  | 'PROJECT_STATE_TRADING'
  | 'PROJECT_NOT_TRADING'
  | 'PROJECT_TOKEN_BALANCE'
  | 'PLEDGE_NOT_GREATER_THAN_BUY'
  | 'PLEDGE_EXCEEDS_BUY'
  | 'MIN_SINGLE_BUY'
  | 'SELF_PAY_MIN_20_PCT'
  | 'POST_PLEDGE_RATIO_LIMIT'
  | 'STABLE_BALANCE'
  | 'INVALID_PLEDGE_TOKEN'
  | 'INVALID_BUY_TOKEN'
  | string;

export type PledgeConstraintDirection =
  | 'eligibility'
  | 'min'
  | 'max'
  | 'affordability'
  | 'input'
  | string;

export interface PledgeQuoteErrorData {
  reasonCode: PledgeReasonCode;
  direction?: PledgeConstraintDirection;
  boundBuyToken?: string;
  suggestedAction?: string;
  snapshotBlock?: number;
}

export interface PledgeBuyConstraint {
  reasonCode: PledgeReasonCode;
  direction: PledgeConstraintDirection;
  boundBuyToken?: string;
  boundStable?: string;
  currentValue?: string;
  satisfied?: boolean;
}

export interface PledgeBuyRangeResult {
  projectAddress: string;
  userAddress: string;
  pledgeToken: string;
  rangeAvailable: boolean;
  protocolRangeAvailable?: boolean;
  collateralSufficient?: boolean;
  minBuyToken: string;
  maxBuyToken: string;
  maxAffordableBuyToken: string;
  effectiveMaxBuyToken: string;
  recommendedBuyToken: string;
  projectTokenBalance?: string;
  stableBalance?: string;
  stableTokenAddress?: string;
  stableTokenSymbol?: string;
  stableTokenDecimals?: number;
  snapshotBlock?: number;
  constraints?: PledgeBuyConstraint[];
}

export interface QuoteUnpledgeResult {
  pledgedAmount: string;
  pledgeDebtStable: string;
  unlockCostStable: string;
  snapshotBlock?: number;
}

export interface TxStatusResult {
  txHash: string;
  chainId: number;
  status:
    | 'unknown'
    | 'pending'
    | 'confirmed'
    | 'confirmed_no_indexed_events'
    | 'indexed'
    | 'reverted'
    | 'failed'
    | string;
  receiptFound: boolean;
  receiptStatus?: string;
  failureReason?: string;
  confirmations?: number;
  indexed: boolean;
  blockNumber?: number;
  latestBlock?: number;
  indexedBlockNumber?: number;
  indexedAt?: string;
  checkpointBlock?: number;
  checkpointLag?: number;
  projectAddress?: string;
  error?: string;
  dataSource?: string;
  events?: Array<{
    eventName: string;
    projectAddress?: string;
    userAddress?: string;
    blockNumber: number;
    blockTime: string;
  }>;
}

export interface MemberProfile {
  address: string;
  inviteCode: string;
  displayName?: string;
  avatarUrl?: string;
  memberLevel: string;
  status?: string;
  riskFlagsJson?: string;
  lastActiveAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type PersonalPointLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5';

export type PointEntryType =
  | 'base_buy'
  | 'base_pledge'
  | 'direct_referral_reward'
  | 'team_operation_reward';

export interface PointLevelRule {
  level: string;
  nameZh: string;
  minPoints: string;
  nextLevel?: string;
  nextMinimum?: string;
}

export interface TeamRewardTier {
  minDownlineBasePoints: string;
  rewardRateBps: number;
  rewardRate: string;
}

export interface PointRules {
  version: string;
  precision: number;
  rounding: string;
  directReferralRateBps: number;
  basePointSources: string[];
  effectivePointComponents: string[];
  personalLevels: PointLevelRule[];
  teamRewardTiers: TeamRewardTier[];
  teamRewardTiming: string;
}

export interface PointNetworkSummary {
  depth1Count: number;
  depth2Count: number;
  depth3Count: number;
  totalCount: number;
  depth1Points: string;
  depth2Points: string;
  depth3Points: string;
  totalPoints: string;
}

export interface PointActivitySummary {
  windowStart?: string;
  windowEnd?: string;
  tradePoints?: string;
  referralPoints?: string;
  teamRewardPoints?: string;
  tradeRewardPoints?: string;
  referralRewardPoints?: string;
  tradeEvents?: number;
  referralEvents?: number;
  teamRewardEvents?: number;
}

export interface PointLedgerItem {
  id: number;
  address: string;
  projectAddress?: string;
  sourceType: string;
  sourceTxHash?: string;
  sourceLogIndex?: number;
  sourceBlockNumber?: number;
  sourceUserAddress?: string;
  teamLeaderAddress?: string;
  netCurveAmount?: string;
  pointMultiplier?: string;
  basePoints?: string;
  rewardRateBps?: number;
  points: string;
  referrerPoints?: string;
  blockTime?: string;
  createdAt?: string;
}

export interface PointLevelHistoryItem {
  id: number;
  address: string;
  oldLevel: string;
  newLevel: string;
  effectivePoints: string;
  sourceTxHash?: string;
  sourceLogIndex?: number;
  achievedAt?: string;
}

export interface DirectReferralItem {
  address: string;
  inviteCode?: string;
  personalEffectivePoints?: string;
  personalLevel?: string;
  basePoints?: string;
  referralReward?: string;
  joinedAt?: string;
  points?: string;
}

export interface TeamPointsSummary {
  address: string;
  teamLeaderAddress?: string;
  isTeamLeader: boolean;
  downlineCount: number;
  cumulativeBasePoints: string;
  currentRewardRateBps: number;
  nextRewardThreshold?: string;
  pointsToNextRewardTier?: string;
  teamOperationRewardTotal: string;
}

export interface TeamMemberItem {
  address: string;
  directReferrerAddress?: string;
  depth: number;
  joinedAt?: string;
  personalEffectivePoints?: string;
  personalLevel?: string;
  basePoints?: string;
}

export interface UserPointsSummary {
  address: string;
  inviteCode: string;
  totalPoints?: string;
  personalEffectivePoints?: string;
  personalLevel?: string;
  personalLevelName?: string;
  nextPersonalLevel?: string;
  pointsToNextPersonalLevel?: string;
  basePointsTotal?: string;
  directReferralRewardTotal?: string;
  teamOperationRewardTotal?: string;
  referrerAddress?: string;
  referrerInviteCode?: string;
  referralRewardTotal?: string;
  directReferralCount?: number;
  networkSummary?: PointNetworkSummary | null;
  recentActivity?: PointActivitySummary | null;
  downlinePoints?: string;
  teamLeaderAddress?: string;
  isTeamLeader?: boolean;
  teamDownlineBasePoints?: string;
  teamRewardRateBps?: number;
  nextTeamRewardThreshold?: string;
  directReferrals?: DirectReferralItem[] | null;
  ledger?: PointLedgerItem[] | null;
}

export interface FetchPointLedgerParams {
  projectAddress?: string;
  sourceType?: string;
  txHash?: string;
  startTime?: string;
  endTime?: string;
  page?: number;
  pageSize?: number;
}

export interface FetchTeamMembersParams {
  keyword?: string;
  personalLevel?: string;
  depth?: number;
  minBasePoints?: string;
  maxBasePoints?: string;
  page?: number;
  pageSize?: number;
}

export interface FetchTeamContributionsParams {
  sourceUserAddress?: string;
  projectAddress?: string;
  startTime?: string;
  endTime?: string;
  page?: number;
  pageSize?: number;
}

export interface FetchPaginationParams {
  page?: number;
  pageSize?: number;
}

export interface BindReferrerPayload {
  referrerAddress?: string;
  inviteCode?: string;
}

export interface BindReferrerResult {
  address: string;
  inviteCode: string;
  referrerAddress: string;
  referrerInviteCode: string;
  teamLeaderAddress?: string;
  bound: boolean;
  status: string;
}

export interface UserPortfolio {
  address: string;
  projectCount: number;
  totalBalance: string;
  totalCostBasis: string;
  totalNodeCount: number;
  totalVotingPower: string;
  totalPledged: string;
  totalDebtStable: string;
  totalPledgeCostBasisStable?: string;
  totalClaimableStable: string;
  totalClaimableFeesStable: string;
  totalClaimableTaxesStable: string;
  totalClaimableUnlockedToken: string;
  totalAltClaimable: string;
  positions: UserPosition[] | null;
}

export interface UserPosition {
  projectAddress: string;
  tokenSymbol?: string;
  tokenName?: string;
  state?: ProjectState | string;
  updatedAt?: string;
  tokenBalance: string;
  /** 成本基数为 0 的自由余额（转账所得）；卖出时按合约利润税规则处理 */
  zeroCostBalance?: string;
  costBasisStable: string;
  nodeTokenAmount?: string;
  nodeLockedTotal?: string;
  /** 合约节点仓位中尚未领取的数量（含已释放未领），不可用来推导释放进度或标成「未释放」 */
  unreleasedNodeToken?: string;
  /** 节点释放进度百分比 0-100，前端直接展示，勿自行计算 */
  nodeReleaseProgressPct?: string;
  /** 节点锁仓开始时间，RFC3339 */
  nodeStartedAt?: string;
  votingPower?: string;
  isFullNode?: boolean;
  nodeCount?: number;
  /** 来自链上 pledgePosition(user).amount */
  pledgedAmount?: string;
  /** 来自链上 pledgePosition(user).debt */
  pledgeDebtStable?: string;
  /** 来自链上 pledgePosition(user).costBasis */
  pledgeCostBasisStable?: string;
  /** 完整可领手续费（已含 lazy 节点收益），勿二次累加 */
  claimableFeeStable?: string;
  /** 完整可领盈利税（已含 lazy 节点收益），勿二次累加 */
  claimableTaxStable?: string;
  claimableUnlockedToken?: string;
  claimableAltToken?: string;
  altTokenLocked?: string;
  altTokenClaimed?: string;
  altTokenSymbol?: string;
  nodeCostBasisTotal?: string;
  nodeCostBasisClaimed?: string;
  /** 链下积分；仅当前 Cookie 会话钱包与查询地址一致时有值，否则为空字符串，不可当作索引延迟 */
  points?: string;
  /** 已绑定直属推荐人；隐私策略与 points 相同，空字符串表示未授权或未绑定，不是索引延迟 */
  referrerAddress?: string;
}

export interface UserTransactionItem {
  txHash: string;
  txType: string;
  projectAddress: string;
  tokenSymbol: string;
  amountStable: string;
  amountToken: string;
  counterparty: string;
  blockNumber: number;
  blockTime: string;
  summary: string;
}

export type UserTransactionHistoryResponse = PaginatedResponse<UserTransactionItem>;

export type ListSortOrder = 'asc' | 'desc';

export interface ListTimeQuery {
  from?: string;
  to?: string;
  sortOrder?: ListSortOrder;
}

export interface FetchUserTransactionsParams extends ListTimeQuery {
  projectAddress?: string;
  txType?: string;
  counterparty?: string;
  startBlock?: number;
  endBlock?: number;
  page?: number;
  pageSize?: number;
}

export interface PledgeHistoryItem {
  eventType: string;
  txHash: string;
  blockNumber: number;
  blockTime: string;
  address: string;
  tokenAmount: string;
  boughtToken?: string;
  floorPrice?: string;
  borrowedStable: string;
  userPayStable: string;
  unlockCostStable: string;
  summary: string;
}

export interface FetchPledgeHistoryParams extends ListTimeQuery {
  address?: string;
  eventType?: string;
  startBlock?: number;
  endBlock?: number;
  page?: number;
  pageSize?: number;
}

export interface FetchProjectHistoryParams extends ListTimeQuery {
  type?: string;
  actorAddress?: string;
  page?: number;
  pageSize?: number;
}

export type KlineInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d' | '1w' | '1mo';
export type KlineFillPolicy = 'carry' | 'none';
export type KlinePriceBasis = 'curve_spot';

export interface KlineBar {
  time: number;
  closeTime: number;
  open: string;
  high: string;
  low: string;
  close: string;
  /** 该 bar 收盘时刻的链上地板价 */
  floorPrice?: string;
  volumeStable: string;
  volumeToken: string;
  tradeCount: number;
  synthetic: boolean;
  confirmed: boolean;
  /** @deprecated 兼容旧字段 */
  id?: number;
  projectAddress?: string;
  intervalType?: KlineInterval;
  openTime?: string | number;
}

export type KlineFloorSource =
  | 'floor_ratchet_event'
  | 'floor_ratchet_carry'
  | 'floor_ratchet_initial_backfill'
  | 'project_onchain_snapshot'
  | 'snapshot_carry'
  | 'earliest_snapshot_backfill'
  | 'current_snapshot_fallback';

/** 地板价阶梯序列点，必须以 step-after 渲染 */
export interface KlineFloorPoint {
  time: number;
  at?: string;
  floorPrice: string;
  blockNumber?: number;
  synthetic?: boolean;
  source?: KlineFloorSource;
}

export interface KlineSummary {
  tokenName?: string;
  tokenSymbol?: string;
  logoUrl?: string;
  currentPrice?: string;
  floorPrice?: string;
  open24h?: string;
  high24h?: string;
  low24h?: string;
  close24h?: string;
  change24h?: string;
  change24hPct?: string;
  volume24hStable?: string;
  volume24hToken?: string;
  trades24h?: number;
  lastTradeAt?: string;
  snapshotBlock?: number;
}

/** @deprecated 使用 KlineBar */
export type KlineCandle = KlineBar;

export interface KlineQuality {
  realBars: number;
  syntheticBars: number;
  missingBuckets: number;
  lastRealBarTime: number | null;
}

export interface KlineQueryResponse {
  projectAddress: string;
  interval: KlineInterval;
  bars: KlineBar[];
  /** 与 bars 相同，兼容旧代码 */
  candles?: KlineBar[];
  floorSeries?: KlineFloorPoint[];
  summary?: KlineSummary;
  calendarAligned?: boolean;
  intervalMs?: number;
  timeUnit?: string;
  timezone?: string;
  priceBasis?: KlinePriceBasis;
  priceScale?: number;
  fillPolicy?: KlineFillPolicy;
  hasMore?: boolean;
  nextBefore?: number | null;
  quality?: KlineQuality;
  lastUpdate?: string;
  status?: string;
  dataSource?: string;
  recommendedAction?: string;
}

export interface FetchKlinesParams {
  interval: KlineInterval;
  limit?: number;
  from?: number;
  to?: number;
  /** @deprecated 使用 from */
  startTime?: number;
  /** @deprecated 使用 to */
  endTime?: number;
  fill?: KlineFillPolicy;
  priceBasis?: KlinePriceBasis;
}

export interface CurvePoint {
  index?: number;
  supply: string;
  rawPrice?: string;
  effectivePrice?: string;
}

export interface ProjectCurveResponse {
  projectAddress: string;
  curveTableAddress?: string;
  curveParamsHash?: string;
  curvePointsHash?: string;
  currentSupply?: string;
  floorPrice?: string;
  currentPrice?: string;
  points: CurvePoint[];
  snapshotBlock?: number;
}
