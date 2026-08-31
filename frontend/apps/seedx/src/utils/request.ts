import { message } from 'ant-design-vue';
import axios, { type InternalAxiosRequestConfig } from 'axios';

import { HttpCode } from '../enums';
import { useLaunchpadStore } from '../stores';

/** 与页面同源；开发环境走 Vite `/api` 代理，保证 Cookie SameSite=Strict 可携带 */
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
    // 浏览器端仅使用 HttpOnly Cookie 会话，禁止读取或附加持久化 Bearer token。
    stripAuthHeaders(config);

    const method = (config.method || 'get').toLowerCase();
    if (['post', 'patch', 'put', 'delete'].includes(method)) {
      config.headers['X-SeedX-Client'] = 'web';
    }

    // 浏览器会话是 HttpOnly Cookie；跨域/代理场景必须 credentials include，否则隐私字段会被清空。
    config.withCredentials = true;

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
    if (status === 401) {
      const launchpadStore = useLaunchpadStore();
      // 会话失效：清理本地登录态，由 UI 引导重新 SIWE；403 不自动重签
      if (launchpadStore.walletAddress) {
        void launchpadStore.clearLocalSession('session_expired');
      }
    }

    if (err.config?.showError !== false) {
      message.error(err.response?.data?.message || err.message);
    }

    return Promise.reject(err);
  },
);
