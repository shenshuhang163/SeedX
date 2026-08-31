import type {
  CreateProjectTxParams,
  FetchKlinesParams,
  FetchPledgeHistoryParams,
  FetchProjectHistoryParams,
  KlineQueryResponse,
  PaginatedResponse,
  PledgeHistoryItem,
  ProjectAction,
  ProjectCurveResponse,
  ProjectDetail,
  ProjectGovernance,
  ProjectGovernanceListResponse,
  ProjectListItem,
  ProjectPoolResponse,
  ProjectPreviewPayload,
  ProjectPreviewResult,
  ProjectRuntime,
  RuntimeEvent,
  TxParamsPayload,
  UserPosition,
} from '@/types/api';

import { request } from '../utils';


export interface FetchProjectsParams {
  keyword?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}

export async function fetchProjects(params: FetchProjectsParams = {}) {
  const res = await request<PaginatedResponse<ProjectListItem>>({
    url: '/api/projects',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchProjectDetail(address: string) {
  const res = await request<ProjectDetail>({
    url: `/api/projects/${address}`,
    method: 'get',
  });
  return res.data;
}

export async function fetchProjectRuntime(address: string, userAddress?: string) {
  const res = await request<ProjectRuntime>({
    url: `/api/projects/${address}/runtime`,
    method: 'get',
    params: userAddress ? { userAddress } : undefined,
    withCredentials: true,
  });
  return res.data;
}

export async function fetchUserPosition(
  projectAddress: string,
  walletAddress: string,
  options?: { showError?: boolean },
) {
  const res = await request<UserPosition>({
    url: `/api/projects/${projectAddress}/user-position`,
    method: 'get',
    params: { address: walletAddress },
    withCredentials: true,
    showError: options?.showError,
  });
  return res.data;
}

export async function fetchProjectPool(address: string) {
  const res = await request<ProjectPoolResponse>({
    url: `/api/projects/${address}/pool`,
    method: 'get',
  });
  return res.data;
}

export async function fetchProjectMetrics(address: string) {
  const res = await request<Record<string, unknown>>({
    url: `/api/projects/${address}/metrics`,
    method: 'get',
  });
  return res.data;
}

export async function fetchProjectKlines(address: string, params: FetchKlinesParams) {
  const res = await request<KlineQueryResponse>({
    url: `/api/projects/${address}/klines`,
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchProjectCurve(address: string) {
  const res = await request<ProjectCurveResponse>({
    url: `/api/projects/${address}/curve`,
    method: 'get',
  });
  return res.data;
}

export async function previewProject(payload: ProjectPreviewPayload) {
  const res = await request<ProjectPreviewResult>({
    url: '/api/projects/preview',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchCreateProjectTxParams(payload: ProjectPreviewPayload) {
  const res = await request<CreateProjectTxParams>({
    url: '/api/projects/create-tx-params',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchActionTxParams(
  projectAddress: string,
  action: ProjectAction,
  params: Record<string, string | number | boolean> = {},
) {
  const res = await request<TxParamsPayload>({
    url: `/api/projects/${projectAddress}/action-tx-params`,
    method: 'post',
    data: { action, ...params },
  });
  return res.data;
}

export async function fetchPledgeHistory(
  projectAddress: string,
  params: FetchPledgeHistoryParams = {},
) {
  const res = await request<PaginatedResponse<PledgeHistoryItem>>({
    url: `/api/projects/${projectAddress}/pledge-history`,
    method: 'get',
    params,
  });
  return res.data;
}

/** 完整项目原始事件账本；筛选须走 query.type 等服务端条件，禁止先取一页再本地过滤 */
export async function fetchProjectHistory(
  projectAddress: string,
  params: FetchProjectHistoryParams = {},
) {
  const res = await request<PaginatedResponse<RuntimeEvent>>({
    url: `/api/projects/${projectAddress}/history`,
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchProjectGovernanceSummary(
  projectAddress: string,
  userAddress?: string,
) {
  const res = await request<ProjectGovernance>({
    url: `/api/projects/${projectAddress}/governance/summary`,
    method: 'get',
    params: userAddress ? { userAddress } : undefined,
  });
  return res.data;
}

export async function fetchProjectGovernance(
  projectAddress: string,
  params: { page?: number; pageSize?: number } = {},
) {
  const res = await request<ProjectGovernanceListResponse>({
    url: `/api/projects/${projectAddress}/governance`,
    method: 'get',
    params,
  });
  return res.data;
}
