import type { AuthLoginData, AuthNonceData, AuthSessionData, WalletLoginPayload } from '../types/admin';
import { request } from '../utils';

export async function fetchAuthNonce(address: string) {
  const res = await request<AuthNonceData>({
    url: '/api/auth/nonce',
    method: 'get',
    params: { address },
  });
  return res.data;
}

export async function walletLogin(payload: WalletLoginPayload) {
  const res = await request<AuthLoginData>({
    url: '/api/auth/login',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchAuthSession() {
  const res = await request<AuthSessionData>({
    url: '/api/auth/session',
    method: 'get',
    showError: false,
  });
  return res.data;
}

export async function logoutAuth() {
  const res = await request<{ loggedOut: boolean; token?: string }>({
    url: '/api/auth/logout',
    method: 'post',
  });
  return res.data;
}
