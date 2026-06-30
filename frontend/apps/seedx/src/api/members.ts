import { request } from '../utils';

import type { MemberProfile } from '@/types/api';

export async function fetchMemberMe() {
  const res = await request<MemberProfile>({
    url: '/api/members/me',
    method: 'get',
  });
  return res.data;
}
