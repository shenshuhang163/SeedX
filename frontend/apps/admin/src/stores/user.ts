import { connectWallet, onWalletChange, personalSign } from '@packages/web3';
import { defineStore } from 'pinia';

import * as api from '../api';
import { RoleName } from '../enums';
import { useStorage } from '../hooks';
import { router } from '../router';
import { storage } from '../utils/storage';

let walletGuardBound = false;

function bindWalletSessionGuard() {
  if (walletGuardBound) return;
  walletGuardBound = true;

  onWalletChange(({ accounts, reason }) => {
    const store = useUserStore();
    if (!store.authenticated) return;

    const next = accounts[0]?.toLowerCase() || '';
    const current = String(store.address || '').toLowerCase();
    if (reason === 'accountsChanged' || reason === 'disconnect') {
      if (!next || next !== current) {
        void store.logout();
      }
    }
  });
}

export const useUserStore = defineStore('user', {
  state: () => {
    return {
      /** Cookie 会话标志；禁止把登录 token 写入 localStorage */
      authenticated: false,
      sessionChecked: false,
      address: useStorage('adminAddress', ''),
      expiresAt: '',
      walletConnecting: false,
    };
  },
  getters: {
    userInfo(state) {
      return {
        address: state.address,
        name: state.address || 'Admin',
      };
    },
  },
  actions: {
    clearLocalSession() {
      this.authenticated = false;
      this.address = '';
      this.expiresAt = '';
      storage.remove('token');
    },
    expireSession() {
      this.clearLocalSession();
      this.sessionChecked = true;
      if (router.currentRoute.value.path !== '/auth/login') {
        router.push('/auth/login');
      }
    },
    async restoreSession() {
      if (this.sessionChecked) {
        return this.authenticated;
      }

      this.sessionChecked = true;
      storage.remove('token');

      try {
        const session = await api.fetchAuthSession();
        if (session.authenticated && session.address) {
          this.authenticated = true;
          this.address = session.address;
          bindWalletSessionGuard();
          return true;
        }
      } catch {
        // Cookie 无效或未登录
      }

      this.authenticated = false;
      return false;
    },
    async fetchUserInfo() {
      await this.restoreSession();
    },
    async login() {
      if (this.walletConnecting) return;

      this.walletConnecting = true;
      try {
        const address = await connectWallet();
        const { address: normalizedAddress, message: signMessage } =
          await api.fetchAuthNonce(address);
        const signature = await personalSign(signMessage, normalizedAddress);
        const loginData = await api.walletLogin({
          address: normalizedAddress,
          message: signMessage,
          signature,
        });

        this.authenticated = true;
        this.sessionChecked = true;
        this.address = loginData.address;
        this.expiresAt = loginData.expiresAt;
        storage.remove('token');
        bindWalletSessionGuard();
      } finally {
        this.walletConnecting = false;
      }
    },
    async logout() {
      try {
        await api.logoutAuth();
      } finally {
        this.clearLocalSession();
        this.sessionChecked = true;
        if (router.currentRoute.value.path !== '/auth/login') {
          router.push('/auth/login');
        }
      }
    },
    hasRole(_roles: RoleName[] = []) {
      return this.authenticated;
    },
  },
});
