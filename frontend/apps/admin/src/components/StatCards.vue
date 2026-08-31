<template>
  <a-row :gutter="[12, 12]">
    <a-col v-for="item in items" :key="item.key" :xs="24" :sm="12" :lg="colSpan">
      <a-card hoverable>
        <div class="text-sm text-[var(--colorTextSecondary)]">{{ item.label }}</div>
        <div class="mt-2 text-xl font-semibold">
          <StatusTag
            v-if="item.statusType"
            :value="item.value"
            :category="item.statusType"
          />
          <template v-else>{{ item.value }}</template>
        </div>
        <div v-if="item.hint" class="mt-1 text-xs text-[var(--colorTextTertiary)]">
          {{ item.hint }}
        </div>
      </a-card>
    </a-col>
  </a-row>
</template>

<script setup lang="ts">
import type { StatusCategory } from '../enums/statusLabels';

import StatusTag from './StatusTag.vue';

defineProps<{
  items: Array<{
    key: string;
    label: string;
    value: string | number | boolean;
    hint?: string;
    statusType?: StatusCategory | string;
  }>;
  colSpan?: number;
}>();
</script>
