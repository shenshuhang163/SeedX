import type {
  AdminProjectPointMultiplierActionResponse,
  AdminProjectPointMultiplierItem,
  AdminProjectPointMultiplierListResponse,
  UpsertProjectPointMultiplierPayload,
} from '../types/admin';
import type { ListQuery } from '../types/api';
import { request } from '../utils';

export type ProjectMultiplierListQuery = {
  keyword?: string;
  projectAddress?: string;
  state?: string;
  scaleTier?: string;
  configuredOnly?: boolean;
} & ListQuery;

export async function fetchProjectMultipliers(params?: ProjectMultiplierListQuery) {
  const query: Record<string, unknown> = { ...params };
  if (query.configuredOnly !== true) {
    delete query.configuredOnly;
  }

  const res = await request<AdminProjectPointMultiplierListResponse>({
    url: '/api/admin/points/project-multipliers',
    method: 'get',
    params: query,
  });
  return res.data;
}

export async function fetchProjectMultiplier(address: string) {
  const res = await request<AdminProjectPointMultiplierItem>({
    url: `/api/admin/points/projects/${encodeURIComponent(address)}/multiplier`,
    method: 'get',
  });
  return res.data;
}

export async function upsertProjectMultiplier(
  address: string,
  payload: UpsertProjectPointMultiplierPayload,
) {
  const res = await request<AdminProjectPointMultiplierActionResponse>({
    url: `/api/admin/points/projects/${encodeURIComponent(address)}/multiplier`,
    method: 'post',
    data: payload,
  });
  return res.data;
}
