import { request } from '../utils';

import type { PublicConfig } from '@/types/api';

export async function fetchPublicConfig() {
  const res = await request<PublicConfig>({
    url: '/api/config/public',
    method: 'get',
  });
  return res.data;
}
