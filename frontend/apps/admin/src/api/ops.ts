import type { IndexerRunItem, RegisterSmokeRunPayload, RpcHealthData, SmokeRunItem } from '../types/admin';
import { request } from '../utils';

export async function fetchSmokeRuns(params?: { limit?: number }) {
  const res = await request<SmokeRunItem[]>({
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

export async function fetchIndexerRuns(params?: { limit?: number }) {
  const res = await request<IndexerRunItem[]>({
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
