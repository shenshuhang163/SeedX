import type { TreasuryIncomeRecord } from '../types/admin';
import { request } from '../utils';

export async function fetchTreasuryIncomeRecords(params?: {
  projectAddress?: string;
  source?: string;
  limit?: number;
}) {
  const res = await request<TreasuryIncomeRecord[]>({
    url: '/api/admin/treasury/income-records',
    method: 'get',
    params,
  });
  return res.data;
}
