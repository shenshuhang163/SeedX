import type { PublicConfig } from '@/types/api';

import { request } from '../utils';


export async function fetchPublicConfig() {
  const res = await request<PublicConfig>({
    url: '/api/config/public',
    method: 'get',
  });
  return res.data;
}
