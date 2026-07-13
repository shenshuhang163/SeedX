import type {
  AdminProjectItem,
  KlineHealthData,
  ProjectFullData,
  ProjectMarketCatalogData,
  ProjectReconcileData,
} from '../types/admin';
import type { ListQuery, PaginatedData } from '../types/api';
import { request } from '../utils';

export async function fetchAdminProjects(params?: {
  keyword?: string;
  status?: string;
} & ListQuery) {
  const res = await request<PaginatedData<AdminProjectItem>>({
    url: '/api/admin/projects',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchProjectMarketCatalog(params?: Record<string, unknown>) {
  const res = await request<ProjectMarketCatalogData>({
    url: '/api/admin/projects/market',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchProjectFull(address: string) {
  const res = await request<ProjectFullData>({
    url: `/api/admin/projects/${encodeURIComponent(address)}/full`,
    method: 'get',
  });
  return res.data;
}

export async function fetchProjectReconcile(address: string) {
  const res = await request<ProjectReconcileData>({
    url: `/api/admin/projects/${encodeURIComponent(address)}/reconcile`,
    method: 'get',
  });
  return res.data;
}

export async function fetchProjectKlineHealth(address: string) {
  const res = await request<KlineHealthData>({
    url: `/api/admin/projects/${encodeURIComponent(address)}/kline-health`,
    method: 'get',
  });
  return res.data;
}
