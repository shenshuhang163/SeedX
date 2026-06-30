<template>
  <a-card>
    <a-descriptions bordered :column="1">
      <a-descriptions-item label="管理员地址">
        <span class="text-primary font-bold">{{ userStore.address || '-' }}</span>
      </a-descriptions-item>
      <a-descriptions-item label="Token 过期时间">
        {{ userStore.expiresAt || '-' }}
      </a-descriptions-item>
    </a-descriptions>

    <div class="mt-4">
      <a-button danger @click="handleLogout">退出登录</a-button>
    </div>
  </a-card>
</template>

<script setup lang="ts">
import { useUserStore } from '../../stores';

const userStore = useUserStore();

const handleLogout = () => {
  userStore.logout();
};
</script>
