import type {
  AdminProjectQueryItem,
  AdminTargetMetadata,
  AdminTransactionQueryItem,
  AdminUserQueryItem,
  AnalyticsOverviewData,
  TargetMetadataPayload,
} from '../types/admin';
import type { AnalyticsPaginatedData, AnalyticsQuery } from '../types/api';
import { request } from '../utils';

export async function fetchDashboard() {
  const res = await request<{
    overview: Record<string, unknown>;
    supportMetrics: Record<string, unknown>;
  }>({
    url: '/api/admin/dashboard',
    method: 'get',
  });
  return res.data;
}

export async function fetchAnalyticsOverview(params?: { window?: string }) {
  const res = await request<AnalyticsOverviewData>({
    url: '/api/admin/analytics/overview',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchAnalyticsProjects(params?: AnalyticsQuery) {
  const res = await request<AnalyticsPaginatedData<AdminProjectQueryItem>>({
    url: '/api/admin/analytics/projects',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchAnalyticsUsers(params?: AnalyticsQuery) {
  const res = await request<AnalyticsPaginatedData<AdminUserQueryItem>>({
    url: '/api/admin/analytics/users',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchAnalyticsTransactions(params?: AnalyticsQuery) {
  const res = await request<AnalyticsPaginatedData<AdminTransactionQueryItem>>({
    url: '/api/admin/analytics/transactions',
    method: 'get',
    params,
  });
  return res.data;
}

export async function upsertTargetMetadata(
  targetType: string,
  targetId: string,
  payload: TargetMetadataPayload,
) {
  const res = await request<AdminTargetMetadata>({
    url: `/api/admin/targets/${encodeURIComponent(targetType)}/${encodeURIComponent(targetId)}/metadata`,
    method: 'post',
    data: payload,
  });
  return res.data;
}
