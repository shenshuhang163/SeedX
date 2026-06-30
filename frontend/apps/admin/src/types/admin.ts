export interface AuthNonceData {
  address: string;
  nonce: string;
  message: string;
  issuedAt: string;
  expiresAt: string;
}

export interface AuthLoginData {
  address: string;
  token: string;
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

export interface MultisigData {
  policy: Record<string, unknown>;
  transactions: Record<string, unknown>[];
  snapshotBlock: number;
}

export interface MultisigTxParamsPayload {
  action: string;
  target?: string;
  value?: string;
  calldata?: string;
  transactionId?: number;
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

export interface AdminMemberItem {
  address: string;
  [key: string]: unknown;
}

export interface MemberFullData {
  summary: Record<string, unknown>;
  supportConversations: Record<string, unknown>[];
  activity: Record<string, unknown>[];
  transactions: Record<string, unknown>[];
}

export interface SupportConversation {
  id: number;
  userAddress?: string;
  status?: string;
  category?: string;
  priority?: string;
  assignedAdmin?: string;
  subject?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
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
