import type { AdminMemberListItem, MemberFullData } from '../types/admin';
import type { ListQuery, PaginatedData } from '../types/api';
import { request } from '../utils';

export async function fetchMembers(params?: {
  keyword?: string;
  status?: string;
} & ListQuery) {
  const res = await request<PaginatedData<AdminMemberListItem>>({
    url: '/api/admin/members',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchMemberFull(address: string) {
  const res = await request<MemberFullData>({
    url: `/api/admin/members/${encodeURIComponent(address)}/full`,
    method: 'get',
  });
  return res.data;
}
