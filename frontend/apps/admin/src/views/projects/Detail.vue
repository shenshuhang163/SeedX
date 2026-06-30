<template>
  <div class="space-y-3">
    <a-spin :spinning="loading">
      <a-card title="项目完整信息">
        <template #extra>
          <a-space>
            <a-button @click="loadReconcile">对账</a-button>
            <a-button @click="loadKlineHealth">K线健康</a-button>
            <a-button type="primary" @click="loadData">刷新</a-button>
          </a-space>
        </template>
        <JsonBlock :value="data" />
      </a-card>

      <a-row v-if="reconcile" :gutter="12" class="mt-3">
        <a-col :span="24">
          <a-card title="对账结果">
            <JsonBlock :value="reconcile" />
          </a-card>
        </a-col>
      </a-row>

      <a-row v-if="klineHealth" :gutter="12" class="mt-3">
        <a-col :span="24">
          <a-card title="K线健康">
            <JsonBlock :value="klineHealth" />
          </a-card>
        </a-col>
      </a-row>
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { fetchProjectFull, fetchProjectKlineHealth, fetchProjectReconcile } from '../../api';
import JsonBlock from '../../components/JsonBlock.vue';

const route = useRoute();
const address = route.params.address as string;

const loading = ref(false);
const data = ref<unknown>(null);
const reconcile = ref<unknown>(null);
const klineHealth = ref<unknown>(null);

const loadData = async () => {
  loading.value = true;

  try {
    data.value = await fetchProjectFull(address);
  } finally {
    loading.value = false;
  }
};

const loadReconcile = async () => {
  reconcile.value = await fetchProjectReconcile(address);
};

const loadKlineHealth = async () => {
  klineHealth.value = await fetchProjectKlineHealth(address);
};

onMounted(loadData);
</script>
