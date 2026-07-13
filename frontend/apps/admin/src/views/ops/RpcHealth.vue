<template>
  <div class="space-y-3">
    <a-spin :spinning="loading">
      <StatCards v-if="data" :items="cards" :col-span="6" />
      <a-card title="RPC 详情" class="mt-3">
        <template #extra>
          <a-button type="primary" @click="loadData">刷新</a-button>
        </template>
        <JsonBlock :value="data" />
      </a-card>
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

import { fetchRpcHealth } from '../../api';
import JsonBlock from '../../components/JsonBlock.vue';
import StatCards from '../../components/StatCards.vue';

const loading = ref(false);
const data = ref<Record<string, unknown> | null>(null);

const cards = computed(() => {
  const d = data.value || {};
  return [
    { key: 'status', label: '状态', value: String(d.status ?? '-'), statusType: 'healthStatus' },
    { key: 'block', label: '最新区块', value: String(d.latestBlock ?? '-') },
    { key: 'latency', label: '延迟(ms)', value: String(d.latencyMs ?? '-') },
    { key: 'sampled', label: '采样时间', value: String(d.sampledAt ?? '-') },
  ];
});

const loadData = async () => {
  loading.value = true;

  try {
    data.value = (await fetchRpcHealth()) as unknown as Record<string, unknown>;
  } finally {
    loading.value = false;
  }
};

onMounted(loadData);
</script>
