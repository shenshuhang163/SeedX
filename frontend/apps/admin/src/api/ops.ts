import type { IndexerRunItem, RegisterSmokeRunPayload, RpcHealthData, SmokeRunItem } from '../types/admin';
import type { ListQuery, PaginatedData } from '../types/api';
import { request } from '../utils';

export async function fetchSmokeRuns(params?: ListQuery) {
  const res = await request<PaginatedData<SmokeRunItem>>({
    url: '/api/admin/smoke-runs',
    method: 'get',
    params,
  });
  return res.data;
}

export async function registerSmokeRun(payload: RegisterSmokeRunPayload) {
  const res = await request<{ status: string }>({
    url: '/api/admin/smoke-runs',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchIndexerRuns(params?: ListQuery) {
  const res = await request<PaginatedData<IndexerRunItem>>({
    url: '/api/admin/indexer/runs',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchRpcHealth() {
  const res = await request<RpcHealthData>({
    url: '/api/admin/rpc-health',
    method: 'get',
  });
  return res.data;
}
