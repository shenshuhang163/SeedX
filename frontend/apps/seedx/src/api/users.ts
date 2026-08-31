import type {
  BindReferrerPayload,
  BindReferrerResult,
  FetchUserTransactionsParams,
  UserPointsSummary,
  UserPortfolio,
  UserTransactionHistoryResponse,
} from '@/types/api';

import { request } from '../utils';


export async function fetchUserPoints(address: string) {
  const res = await request<UserPointsSummary>({
    url: `/api/users/${address}/points`,
    method: 'get',
    withCredentials: true,
  });
  return res.data;
}

export async function bindReferrer(address: string, payload: BindReferrerPayload) {
  const res = await request<BindReferrerResult>({
    url: `/api/users/${address}/referrer`,
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchUserPortfolio(address: string) {
  const res = await request<UserPortfolio>({
    url: `/api/users/${address}/portfolio`,
    method: 'get',
  });
  return res.data;
}

export async function fetchUserTransactions(
  address: string,
  params: FetchUserTransactionsParams = {},
) {
  const res = await request<UserTransactionHistoryResponse>({
    url: `/api/users/${address}/transactions`,
    method: 'get',
    params,
  });
  return res.data;
}
