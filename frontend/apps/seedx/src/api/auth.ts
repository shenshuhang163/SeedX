import { request } from '../utils';

export interface AuthNonceData {
  address: string;
  nonce: string;
  message: string;
  issuedAt: string;
  expiresAt: string;
}

/** Cookie 会话下登录 JSON 只保证 address/expiresAt；token 为兼容字段，浏览器不得依赖 */
export interface AuthLoginData {
  address: string;
  expiresAt: string;
  token?: string;
}

export interface AuthSessionData {
  authenticated: boolean;
  address?: string;
  expiresAt?: string;
  /** @deprecated 兼容旧后端；浏览器 Cookie 会话不应依赖此字段 */
  token?: string;
}

export interface WalletLoginPayload {
  address: string;
  message: string;
  signature: string;
  referrerAddress?: string;
  inviteCode?: string;
}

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
  });
  return res.data;
}

export async function logoutAuth() {
  const res = await request<{ loggedOut: boolean }>({
    url: '/api/auth/logout',
    method: 'post',
  });
  return res.data;
}
