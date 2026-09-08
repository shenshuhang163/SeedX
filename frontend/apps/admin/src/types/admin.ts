export interface AuthNonceData {
  address: string;
  nonce: string;
  message: string;
  issuedAt: string;
  expiresAt: string;
}

export interface AuthLoginData {
  address: string;
  /** 浏览器不得读取或持久化；仅非浏览器兼容字段 */
  token?: string;
  expiresAt: string;
}

export interface WalletLoginPayload {
  address: string;
  message: string;
  signature: string;
  referrerAddress?: string;
}

export interface AuthSessionData {
  authenticated: boolean;
  address?: string;
  token?: string;
}

export interface PlatformConfigItem {
  configKey: string;
  configValueJson: string;
  version: number;
  effectiveAt: string;
  createdBy: string;
  createdAt: string;
}

export interface UpsertConfigPayload {
  configKey: string;
  configValueJson: string;
  effectiveAt?: string;
  createdBy?: string;
}

export interface DiagnosticsData {
  storage: string;
  runtimeChecks: Record<string, unknown>[];
  indexerCheckpoints: Record<string, unknown>[];
  workerStatusRows: Record<string, unknown>[];
  latestEventBlock: number;
  latestSnapshotBlock: number;
  industrialGate: Record<string, unknown>;
  latestWorkerRun: Record<string, unknown>;
  latestSmokeRun: Record<string, unknown>;
  latestRpcHealth: Record<string, unknown>;
}

export interface MultisigPolicy {
  contractAddress: string;
  revenueRecipient: string;
  signers: string[];
  threshold: number;
  configVersion: number;
}

export interface PlatformRevenueSummary {
  creationFeeStable: string;
  forwardedFeeStable: string;
  forwardedTaxStable: string;
  forwardedRevenueStable: string;
  totalPlatformIncomeStable: string;
  stableTokenAddress: string;
  stableTokenSymbol: string;
  stableTokenDecimals: number;
}

export interface MultisigTransactionItem {
  id: number;
  target: string;
  value: string;
  calldata: string;
  approvalCount: number;
  configVersion: number;
  createdAt: number | string;
  executed: boolean;
  stale: boolean;
  approvedBy: string[];
}

export interface MultisigData {
  policy: MultisigPolicy;
  revenue: PlatformRevenueSummary;
  items: MultisigTransactionItem[];
  total: number;
  limit: number;
  offset: number;
  snapshotBlock: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
}

export interface LPFeeCollectPreview {
  canCollect: boolean;
  stableFees: string;
  stableFeesWei: string;
  tokenFees: string;
  tokenFeesWei: string;
  stableTokenAddress: string;
  stableTokenSymbol: string;
  stableTokenDecimals: number;
  projectTokenAddress: string;
  projectTokenSymbol: string;
  projectTokenDecimals: number;
  snapshotBlock: number;
  dataSource: string;
  unavailableReason?: string;
}

export interface LPRevenueCollectionItem {
  projectAddress: string;
  tokenName: string;
  tokenSymbol: string;
  projectState: string;
  collectPreview?: LPFeeCollectPreview;
}

export interface PlatformRevenueHistoryItem {
  id: number;
  recordType: string;
  multisigAddress: string;
  claimIndex?: number;
  projectAddress: string;
  tokenAddress: string;
  recipientAddress: string;
  revenueType: string;
  revenueTypeCode?: number;
  amountStable: string;
  amountRaw: string;
  success?: boolean | null;
  resultData?: string;
  requestedClaims?: number;
  successfulClaims?: number;
  failedClaims?: number;
  txHash: string;
  logIndex?: number;
  blockNumber?: number;
  blockTime: string;
  createdAt: string;
}

export interface MultisigTxParamsPayload {
  action: string;
  target?: string;
  value?: string;
  calldata?: string;
  transactionId?: number;
  signer?: string;
  oldSigner?: string;
  newSigner?: string;
  newThreshold?: number;
  revenueClaims?: PlatformRevenueClaimRequest[];
}

export interface PlatformRevenueClaimRequest {
  project: string;
  claimFees: boolean;
  claimTaxes: boolean;
}

export interface PlatformRevenueProjectItem {
  projectAddress: string;
  tokenName: string;
  tokenSymbol: string;
  projectState: string;
  claimableFeeStable: string;
  claimableTaxStable: string;
  claimableTotalStable: string;
}

export interface PublishAnnouncementPayload {
  title: string;
  body: string;
  publishedBy?: string;
}

export interface GraylistItem {
  id: number;
  projectAddress: string;
  level: string;
  reason: string;
  judgmentRule: string;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertGraylistPayload {
  projectAddress: string;
  level: string;
  reason?: string;
  judgmentRule?: string;
}

export interface ConfigAuditLogItem {
  id: number;
  paramKey: string;
  oldValue: string;
  newValue: string;
  operatorAddress: string;
  createdAt: string;
}

export interface AdminActionAuditLogItem {
  id: number;
  actorAddress: string;
  actionType: string;
  targetType: string;
  targetId: string;
  txHash: string;
  beforeJson: string;
  afterJson: string;
  reason: string;
  requestId: string;
  metadataJson: string;
  createdAt: string;
}

export interface AdminRoleItem {
  roleKey: string;
  roleName: string;
  description: string;
  permissions: Record<string, unknown>[];
  createdAt: string;
}

export interface AdminRoleBindingItem {
  adminAddress: string;
  roleKey: string;
  roleName: string;
  grantedBy: string;
  createdAt: string;
}

export interface UpsertRoleBindingPayload {
  adminAddress: string;
  roleKey: string;
}

export interface OperationLedgerItem {
  id: number;
  actorAddress: string;
  actorRole: string;
  source: string;
  action: string;
  targetType: string;
  targetId: string;
  projectAddress: string;
  txHash: string;
  requestId: string;
  amount: string;
  tokenAddress: string;
  tokenSymbol: string;
  status: string;
  chainId: number;
  blockNumber: number;
  blockTime: string;
  metadataJson: string;
  createdAt: string;
}

export interface FeeIncomeLedgerItem {
  id: number;
  projectAddress: string;
  recipientAddress: string;
  incomeType: string;
  tokenAddress: string;
  tokenSymbol: string;
  amount: string;
  source: string;
  sourceTxHash: string;
  sourceEvent: string;
  chainId: number;
  blockNumber: number;
  blockTime: string;
  metadataJson: string;
  createdAt: string;
}

export interface DashboardData {
  overview: Record<string, unknown>;
  supportMetrics: Record<string, unknown>;
}

export interface AnalyticsOverviewData {
  window: string;
  dataSource: string;
  generatedAt: string;
  overview: Record<string, unknown>;
  capital: Record<string, unknown>;
  operations: Record<string, unknown>;
  indexer: Record<string, unknown>;
  support: Record<string, unknown>;
}

export interface AdminProjectItem {
  projectAddress: string;
  tokenName: string;
  tokenSymbol: string;
  issuerAddress: string;
  scaleTier: string;
  state: string;
  currentPrice: string;
  floorPrice: string;
  currentSupply: string;
  nodeFundraiseStable: string;
  circulatingMarketCap: string;
  fdv: string;
  nodeSold?: number;
  nodeCount?: number;
  nodeProgressPct: string;
  updatedAt: string;
  curveNodeCount?: number;
  curveCurrentSupply?: string;
  curveCurrentPrice?: string;
  logoUrl?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
}

export interface ProjectMarketCatalogData {
  query: Record<string, unknown>;
  summary: Record<string, unknown>;
  facets: Record<string, unknown>;
  items: Record<string, unknown>[];
  total: number;
  limit: number;
  offset: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
  generatedAt: string;
}

export interface ProjectFullData {
  runtime: Record<string, unknown>;
  klineHealth: Record<string, unknown>;
  reconcile: Record<string, unknown>;
  fees: Record<string, unknown>;
  feeIncomeLedger: FeeIncomeLedgerItem[];
  operationLedger: OperationLedgerItem[];
  incomeRecords: Record<string, unknown>[];
  auditLogs: AdminActionAuditLogItem[];
  operationalFlags: string[];
}

export interface ProjectReconcileData {
  projectAddress: string;
  status: string;
  dataSource: string;
  differences: Record<string, unknown>[];
  chainState: Record<string, string>;
  indexedState: Record<string, string>;
  recommendedAction: string;
}

export interface KlineHealthData {
  projectAddress: string;
  status: string;
  dataSource: string;
  tradeEvents: number;
  candleCount: number;
  duplicateEvents: number;
  lastTradeAt: string;
  lastCandleAt: string;
  lastTradeBlock: number;
  workerBlockLag: number;
  needsRebuild: boolean;
  recommendedAction: string;
}

export interface MemberProfile {
  address: string;
  inviteCode?: string;
  displayName?: string;
  avatarUrl?: string;
  memberLevel?: string;
  status?: string;
  riskFlagsJson?: string;
  lastActiveAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminMemberListItem {
  profile: MemberProfile;
  pointBalance: string;
  supportOpenCount: number;
  lastSupportAt: string;
}

export interface MemberPreferences {
  address?: string;
  language?: string;
  notificationChannelsJson?: string;
  displaySettingsJson?: string;
  updatedAt?: string;
}

export interface MemberActivityLog {
  id: number;
  address?: string;
  activityType?: string;
  targetType?: string;
  targetId?: string;
  metadataJson?: string;
  createdAt?: string;
}

export interface UserTransactionItem {
  txHash: string;
  txType?: string;
  projectAddress?: string;
  tokenSymbol?: string;
  amountStable?: string;
  amountToken?: string;
  price?: string;
  priceSource?: string;
  counterparty?: string;
  blockNumber?: number;
  blockTime?: string;
  summary?: string;
}

export interface MemberSummary {
  profile: MemberProfile;
  preferences?: MemberPreferences;
  pointBalance?: string;
  badgeCount?: number;
  projectCount?: number;
  transactionCount?: number;
  unreadSupport?: number;
  recentActivity?: MemberActivityLog[];
}

export interface MemberFullData {
  summary?: MemberSummary;
  supportConversations: SupportConversation[];
  activity: MemberActivityLog[];
  transactions: UserTransactionItem[];
}

export interface SupportConversation {
  id: number;
  conversationNo?: string;
  userAddress?: string;
  category?: string;
  priority?: string;
  status?: string;
  subject?: string;
  assignedAdmin?: string;
  lastMessageAt?: string;
  closedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  unreadCount?: number;
}

export interface SupportMessage {
  id: number;
  conversationId: number;
  senderType: string;
  senderAddress: string;
  body: string;
  attachmentsJson?: string;
  createdAt: string;
}

export interface SupportMetricsData {
  openCount: number;
  pendingCount: number;
  resolvedCount: number;
  closedCount: number;
  unassignedCount: number;
  avgFirstReplyMinutes: number;
}

export interface CannedReplyItem {
  id: number;
  title: string;
  body: string;
  category: string;
  isActive: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertCannedReplyPayload {
  id?: number;
  title: string;
  body: string;
  category?: string;
  isActive?: boolean;
}

export interface TreasuryIncomeRecord {
  id: number;
  incomeId: string;
  projectAddress: string;
  tokenAddress: string;
  amount: string;
  source: string;
  incomeReference: string;
  txHash: string;
  blockNumber: number;
  blockTime: string;
  createdAt: string;
}

export interface SmokeRunItem {
  runId: string;
  status: string;
  currentStage: string;
  projectAddress: string;
  projectSymbol: string;
  startedAt: string;
  finishedAt: string;
  reportPath: string;
  summaryJson: string;
}

export interface RegisterSmokeRunPayload {
  runId: string;
  network?: string;
  chainId?: number;
  deploymentProfile?: string;
  platformAddress?: string;
  projectAddress?: string;
  projectSymbol?: string;
  status?: string;
  currentStage?: string;
  startedAt?: string;
  finishedAt?: string;
  summaryJson?: string;
  reportPath?: string;
}

export interface IndexerRunItem {
  runId: string;
  status: string;
  workerName: string;
  lastRunAt: string;
  latestSeenBlock: number;
  lastScannedBlock: number;
  blockLag: number;
  eventLag: number;
  eventsIndexed: number;
  confirmationWindow: number;
  lastSuccessAt: string;
  lastErrorAt: string;
  errorMessage: string;
}

export interface RpcHealthData {
  status: string;
  rpcUrl: string;
  latestBlock: number;
  latencyMs: number;
  sampledAt: string;
  errorMessage: string;
}

export interface TargetMetadataPayload {
  tags?: string[];
  note?: string;
  status?: string;
  riskLevel?: string;
  reason?: string;
}

export interface AdminTargetMetadata {
  targetType: string;
  targetId: string;
  tags: string[];
  tagsJson: string;
  note: string;
  status: string;
  riskLevel: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminProjectQueryItem {
  projectAddress: string;
  tokenName: string;
  tokenSymbol: string;
  issuerAddress: string;
  state: string;
  scaleTier: string;
  currentPrice: string;
  fdv: string;
  volumeStable: string;
  transactionCount: number;
  holderCount: number;
  riskLevel: string;
  tagsJson: string;
  adminStatus: string;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserQueryItem {
  address: string;
  displayName: string;
  memberLevel: string;
  status: string;
  pointBalance: string;
  projectCount: number;
  transactionCount: number;
  supportOpenCount: number;
  riskLevel: string;
  tagsJson: string;
  adminStatus: string;
  adminNote: string;
  lastActiveAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminTransactionQueryItem {
  id: number;
  address: string;
  projectAddress: string;
  txHash: string;
  txType: string;
  amountStable: string;
  amountToken: string;
  counterparty: string;
  blockNumber: number;
  blockTime: string;
  createdAt: string;
}

export interface MultisigTxParamsData {
  target: string;
  method: string;
  calldata: string;
  value: string;
  chainId: number;
  args: Record<string, string>;
  requiredApprovals: Record<string, unknown>[];
  balanceChecks: Record<string, unknown>[];
  warnings: string[];
  snapshotBlock: number;
}

export interface AdminProjectPointMultiplierItem {
  projectAddress: string;
  tokenName: string;
  tokenSymbol: string;
  state: string;
  scaleTier: string;
  effectiveMultiplier: string;
  effectiveSource: string;
  projectMultiplier: string;
  scaleTierMultiplier: string;
  defaultMultiplier: string;
  hasProjectOverride: boolean;
  canModify: boolean;
  currentVersion: number;
  effectiveAt: string;
  updatedBy: string;
  scheduledMultiplier: string;
  scheduledVersion: number;
  scheduledEffectiveAt: string;
  createdAt: string;
}

export interface AdminProjectPointMultiplierListResponse {
  items: AdminProjectPointMultiplierItem[];
  total: number;
  limit: number;
  offset: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
  defaultMultiplier: string;
}

export interface UpsertProjectPointMultiplierPayload {
  multiplier: string;
  effectiveAt?: string;
}

export interface AdminProjectPointMultiplierActionResponse {
  executed: boolean;
  config: PlatformConfigItem | null;
  project: AdminProjectPointMultiplierItem;
}
