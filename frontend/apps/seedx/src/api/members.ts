import type { MemberProfile } from '@/types/api';

import { request } from '../utils';


export async function fetchMemberMe() {
  const res = await request<MemberProfile>({
    url: '/api/members/me',
    method: 'get',
  });
  return res.data;
}
