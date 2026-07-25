import { message } from 'ant-design-vue';
import axios, { type InternalAxiosRequestConfig } from 'axios';

import { HttpCode } from '../enums';
import { useUserStore } from '../stores';

const TRUSTED_API_BASE_URL =
  (typeof window !== 'undefined' && window.location.origin) ||
  import.meta.env.ENV_API_URL ||
  '';

let trustedApiOrigin = '';
try {
  trustedApiOrigin = new URL(TRUSTED_API_BASE_URL || 'http://localhost').origin;
} catch {
  trustedApiOrigin = '';
}

export const request = axios.create({
  baseURL: TRUSTED_API_BASE_URL || undefined,
  withCredentials: true,
  timeout: 30000,
  headers: { 'X-SeedX-Client': 'web' },
});

function stripAuthHeaders(config: InternalAxiosRequestConfig) {
  if (!config.headers) return;
  const headers = config.headers as Record<string, unknown>;
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === 'authorization') {
      delete headers[key];
    }
  }
}

function assertTrustedApiRequest(config: InternalAxiosRequestConfig) {
  const rawUrl = config.url || '';
  if (rawUrl.includes('/mock')) {
    config.baseURL = '';
    return;
  }

  let finalUrl: URL;
  try {
    finalUrl = new URL(rawUrl, TRUSTED_API_BASE_URL || window.location.origin);
  } catch {
    stripAuthHeaders(config);
    config.withCredentials = false;
    throw new Error('Invalid API request URL');
  }

  const path = finalUrl.pathname;
  const allowedPath = path === '/api' || path.startsWith('/api/');
  if (finalUrl.origin !== trustedApiOrigin || !allowedPath) {
    stripAuthHeaders(config);
    config.withCredentials = false;
    throw new Error(`Blocked untrusted API request: ${finalUrl.href}`);
  }
}

request.interceptors.request.use(
  (config) => {
    assertTrustedApiRequest(config);

    const userStore = useUserStore();
    // Cookie 会话优先；过渡期仍兼容旧 Bearer token（勿再新增 localStorage 依赖）
    if (userStore.token) {
      config.headers['Authorization'] = `Bearer ${userStore.token}`;
    }

    const method = (config.method || 'get').toLowerCase();
    if (['post', 'patch', 'put', 'delete'].includes(method)) {
      config.headers['X-SeedX-Client'] = 'web';
    }

    return config;
  },
  (err) => Promise.reject(err),
);

request.interceptors.response.use(
  (res) => {
    const { data, config } = res;

    if (data.code === HttpCode.Success || data.code === HttpCode.LegacySuccess) {
      return Promise.resolve(data);
    }

    if (config.showError !== false) {
      message.error(data.message);
    }

    return Promise.reject(data);
  },
  (err) => {
    const status = err.response?.status;

    if (err.config?.showError !== false) {
      message.error(err.response?.data?.message || err.message);
    }

    // 401：会话失效需重新 SIWE；403：权限不足，不自动重签
    if (status === 401) {
      useUserStore().logout();
    }

    return Promise.reject(err);
  },
);
