import type {
  DirectReferralItem,
  FetchPaginationParams,
  FetchPointLedgerParams,
  FetchTeamContributionsParams,
  FetchTeamMembersParams,
  PaginatedResponse,
  PointLedgerItem,
  PointLevelHistoryItem,
  PointRules,
  TeamMemberItem,
  TeamPointsSummary,
} from '@/types/api';

import { request } from '../utils';

export async function fetchPointRules() {
  const res = await request<PointRules>({
    url: '/api/points/rules',
    method: 'get',
  });
  return res.data;
}

export async function fetchPointLedger(address: string, params: FetchPointLedgerParams = {}) {
  const res = await request<PaginatedResponse<PointLedgerItem>>({
    url: `/api/users/${address}/points/ledger`,
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchPointLevelHistory(address: string, params: FetchPaginationParams = {}) {
  const res = await request<PaginatedResponse<PointLevelHistoryItem>>({
    url: `/api/users/${address}/points/level-history`,
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchDirectReferrals(address: string, params: FetchPaginationParams = {}) {
  const res = await request<PaginatedResponse<DirectReferralItem>>({
    url: `/api/users/${address}/referrals/direct`,
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchTeamSummary(address: string) {
  const res = await request<TeamPointsSummary>({
    url: `/api/users/${address}/team/summary`,
    method: 'get',
  });
  return res.data;
}

export async function fetchTeamMembers(address: string, params: FetchTeamMembersParams = {}) {
  const res = await request<PaginatedResponse<TeamMemberItem>>({
    url: `/api/users/${address}/team/members`,
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchTeamContributions(
  address: string,
  params: FetchTeamContributionsParams = {},
) {
  const res = await request<PaginatedResponse<PointLedgerItem>>({
    url: `/api/users/${address}/team/contributions`,
    method: 'get',
    params,
  });
  return res.data;
}
