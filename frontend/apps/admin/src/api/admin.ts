import type {
  AdminActionAuditLogItem,
  AdminRoleBindingItem,
  AdminRoleItem,
  ConfigAuditLogItem,
  DiagnosticsData,
  FeeIncomeLedgerItem,
  GraylistItem,
  MultisigData,
  MultisigTxParamsData,
  MultisigTxParamsPayload,
  OperationLedgerItem,
  PlatformConfigItem,
  PublishAnnouncementPayload,
  UpsertConfigPayload,
  UpsertGraylistPayload,
  UpsertRoleBindingPayload,
} from '../types/admin';
import type { ListQuery, PaginatedData, TimeRangeQuery } from '../types/api';
import { request } from '../utils';

export async function fetchConfigs() {
  const res = await request<PlatformConfigItem[]>({
    url: '/api/admin/configs',
    method: 'get',
  });
  return res.data;
}

export async function upsertConfig(payload: UpsertConfigPayload) {
  const res = await request<PlatformConfigItem>({
    url: '/api/admin/configs',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchDiagnostics() {
  const res = await request<DiagnosticsData>({
    url: '/api/admin/diagnostics',
    method: 'get',
  });
  return res.data;
}

export async function fetchMultisig() {
  const res = await request<MultisigData>({
    url: '/api/admin/multisig',
    method: 'get',
  });
  return res.data;
}

export async function fetchMultisigTxParams(payload: MultisigTxParamsPayload) {
  const res = await request<MultisigTxParamsData>({
    url: '/api/admin/multisig/tx-params',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchPlatformRevenueClaimables(params?: { page?: number; pageSize?: number }) {
  const res = await request<{
    items: import('../types/admin').PlatformRevenueProjectItem[];
    total: number;
    limit: number;
    offset: number;
    page?: number;
    pageSize?: number;
    totalPages?: number;
    hasPreviousPage?: boolean;
    hasNextPage?: boolean;
  }>({
    url: '/api/admin/multisig/platform-revenue',
    method: 'get',
    params,
  });
  return res.data;
}

export async function publishPlatformAnnouncement(payload: PublishAnnouncementPayload) {
  const res = await request<{ published: boolean; message: Record<string, unknown> }>({
    url: '/api/admin/platform-announcements',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchGraylist(params?: { level?: string } & ListQuery) {
  const res = await request<PaginatedData<GraylistItem>>({
    url: '/api/admin/graylist',
    method: 'get',
    params,
  });
  return res.data;
}

export async function upsertGraylist(payload: UpsertGraylistPayload) {
  const res = await request<{ status: string }>({
    url: '/api/admin/graylist',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function removeGraylist(address: string) {
  const res = await request<{ status: string }>({
    url: `/api/admin/graylist/${encodeURIComponent(address)}`,
    method: 'delete',
  });
  return res.data;
}

export async function fetchConfigAuditLogs(params?: { paramKey?: string } & ListQuery) {
  const res = await request<PaginatedData<ConfigAuditLogItem>>({
    url: '/api/admin/config-audit-logs',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchAuditLogs(params?: {
  actionType?: string;
  actor?: string;
} & ListQuery) {
  const res = await request<PaginatedData<AdminActionAuditLogItem>>({
    url: '/api/admin/audit-logs',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchAdminRoles(params?: ListQuery) {
  const res = await request<PaginatedData<AdminRoleItem>>({
    url: '/api/admin/rbac/roles',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchRoleBindings(params?: { address?: string } & ListQuery) {
  const res = await request<PaginatedData<AdminRoleBindingItem>>({
    url: '/api/admin/rbac/bindings',
    method: 'get',
    params,
  });
  return res.data;
}

export async function upsertRoleBinding(payload: UpsertRoleBindingPayload) {
  const res = await request<{ binding: AdminRoleBindingItem }>({
    url: '/api/admin/rbac/bindings',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function deleteRoleBinding(address: string, role: string) {
  const res = await request<{ deleted: boolean }>({
    url: `/api/admin/rbac/bindings/${encodeURIComponent(address)}/${encodeURIComponent(role)}`,
    method: 'delete',
  });
  return res.data;
}

export async function fetchOperationLedger(params?: {
  actorAddress?: string;
  projectAddress?: string;
  source?: string;
  action?: string;
} & ListQuery & TimeRangeQuery) {
  const res = await request<PaginatedData<OperationLedgerItem>>({
    url: '/api/admin/operation-ledger',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchFeeIncomeLedger(params?: {
  projectAddress?: string;
  recipientAddress?: string;
  incomeType?: string;
} & ListQuery & TimeRangeQuery) {
  const res = await request<PaginatedData<FeeIncomeLedgerItem>>({
    url: '/api/admin/fee-income-ledger',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchPublicGraylistRules() {
  const res = await request<{ rule: string; items: GraylistItem[] }>({
    url: '/api/admin/public/graylist-rules',
    method: 'get',
  });
  return res.data;
}

export async function fetchPublicMultisigMembers() {
  const res = await request<{
    contractAddress: string;
    signers: string[];
    threshold: number;
    snapshotBlock: number;
  }>({
    url: '/api/admin/public/multisig-members',
    method: 'get',
  });
  return res.data;
}

export async function fetchTierEconomicPolicyTxParams(payload: {
  scaleTier: string;
  buyFeeRatePpm: number;
  sellFeeRatePpm: number;
  profitTaxRatePpm: number;
}) {
  const res = await request<MultisigTxParamsData>({
    url: '/api/admin/platform/tier-economic-policy-tx-params',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchTierDistributionPolicyTxParams(payload: {
  scaleTier: string;
  floorBps: number;
  nodeBps: number;
  issuerBps: number;
  platformBps: number;
}) {
  const res = await request<MultisigTxParamsData>({
    url: '/api/admin/platform/tier-distribution-policy-tx-params',
    method: 'post',
    data: payload,
  });
  return res.data;
}
