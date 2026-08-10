import { connectWallet, personalSign } from '@packages/web3';
import { defineStore } from 'pinia';

import * as api from '../api';
import { RoleName } from '../enums';
import { useStorage } from '../hooks';
import { router } from '../router';

export const useUserStore = defineStore('user', {
  state: () => {
    return {
      token: useStorage('token', ''),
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
    async fetchUserInfo() {
      const session = await api.fetchAuthSession();

      if (session.authenticated && session.address) {
        this.address = session.address;
      }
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

        this.token = loginData.token || 'token';
        this.address = loginData.address;
        this.expiresAt = loginData.expiresAt;
      } finally {
        this.walletConnecting = false;
      }
    },
    async logout() {
      try {
        await api.logoutAuth();
      } finally {
        this.token = '';
        this.address = '';
        this.expiresAt = '';
        router.push('/auth/login');
      }
    },
    hasRole(_roles: RoleName[] = []) {
      return !!this.token;
    },
  },
});
