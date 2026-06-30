<template>
  <div class="flex h-screen items-center justify-center">
    <div class="fixed top-[16px] right-[16px]">
      <Settings />
    </div>

    <div>
      <div class="mb-[30px] flex items-center justify-center gap-3">
        <img src="/logo.svg" alt="logo" width="48" />
        <span class="text-xl font-bold">Seedx Admin</span>
      </div>

      <div class="w-[360px] text-center">
        <p class="mb-6 text-sm text-gray-500">
          {{ $t('login.description') }}
        </p>

        <a-button
          type="primary"
          block
          :loading="userStore.walletConnecting"
          @click="handleLogin"
        >
          <template #icon>
            <WalletIcon class="size-4" />
          </template>
          {{ $t('login.connectWallet') }}
        </a-button>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { WalletIcon } from 'lucide-vue-next';
import { useRouter } from 'vue-router';

import Settings from '../../layouts/Settings.vue';
import { useUserStore } from '../../stores';

const userStore = useUserStore();
const router = useRouter();

const handleLogin = async () => {
  try {
    await userStore.login();
    router.push('/');
  } catch {
    // 错误已由 request 拦截器或钱包抛出
  }
};
</script>
