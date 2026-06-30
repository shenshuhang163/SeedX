<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="filters" @finish="loadData">
        <a-form-item label="时间窗口">
          <a-input v-model:value="filters.window" allow-clear placeholder="如 24h / 7d" />
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit" :loading="loading">查询</a-button>
        </a-form-item>
      </a-form>
    </a-card>

    <a-spin :spinning="loading">
      <a-row :gutter="12">
        <a-col :span="12">
          <a-card title="Overview">
            <JsonBlock :value="data?.overview" />
          </a-card>
        </a-col>
        <a-col :span="12">
          <a-card title="Capital">
            <JsonBlock :value="data?.capital" />
          </a-card>
        </a-col>
        <a-col :span="12" class="mt-3">
          <a-card title="Operations">
            <JsonBlock :value="data?.operations" />
          </a-card>
        </a-col>
        <a-col :span="12" class="mt-3">
          <a-card title="Indexer">
            <JsonBlock :value="data?.indexer" />
          </a-card>
        </a-col>
        <a-col :span="24" class="mt-3">
          <a-card title="Support">
            <JsonBlock :value="data?.support" />
          </a-card>
        </a-col>
      </a-row>
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';

import { fetchAnalyticsOverview } from '../../api';
import JsonBlock from '../../components/JsonBlock.vue';

const loading = ref(false);
const data = ref<Record<string, unknown> | null>(null);
const filters = reactive({ window: '' });

const loadData = async () => {
  loading.value = true;

  try {
    data.value = (await fetchAnalyticsOverview(
      filters.window ? { window: filters.window } : undefined,
    )) as unknown as Record<string, unknown>;
  } finally {
    loading.value = false;
  }
};

onMounted(loadData);
</script>
