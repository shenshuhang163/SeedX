<template>
  <div class="space-y-3">
    <a-spin :spinning="loading">
      <a-card title="系统诊断">
        <template #extra>
          <a-button type="primary" @click="loadData">刷新</a-button>
        </template>
        <JsonBlock :value="data" />
      </a-card>
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';

import { fetchDiagnostics } from '../../api';
import JsonBlock from '../../components/JsonBlock.vue';

const loading = ref(false);
const data = ref<unknown>(null);

const loadData = async () => {
  loading.value = true;

  try {
    data.value = await fetchDiagnostics();
  } finally {
    loading.value = false;
  }
};

onMounted(loadData);
</script>
