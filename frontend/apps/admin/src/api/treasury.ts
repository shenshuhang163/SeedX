import type { TreasuryIncomeRecord } from '../types/admin';
import type { ListQuery, PaginatedData } from '../types/api';
import { request } from '../utils';

export async function fetchTreasuryIncomeRecords(params?: {
  projectAddress?: string;
  source?: string;
} & ListQuery) {
  const res = await request<PaginatedData<TreasuryIncomeRecord>>({
    url: '/api/admin/treasury/income-records',
    method: 'get',
    params,
  });
  return res.data;
}
