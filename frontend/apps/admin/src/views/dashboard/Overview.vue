<template>
  <div class="space-y-3">
    <a-spin :spinning="loading">
      <StatCards :items="statItems" />

      <a-row :gutter="12" class="mt-3">
        <a-col :span="12">
          <a-card title="平台概览">
            <JsonBlock :value="dashboard?.overview" />
          </a-card>
        </a-col>
        <a-col :span="12">
          <a-card title="客服指标">
            <JsonBlock :value="dashboard?.supportMetrics" />
          </a-card>
        </a-col>
      </a-row>
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

import { fetchAnalyticsOverview, fetchDashboard } from '../../api';
import JsonBlock from '../../components/JsonBlock.vue';
import StatCards from '../../components/StatCards.vue';

const loading = ref(false);
const dashboard = ref<Record<string, unknown> | null>(null);
const analytics = ref<Record<string, unknown> | null>(null);

const statItems = computed(() => {
  const overview = (analytics.value?.overview || {}) as Record<string, unknown>;
  const support = (analytics.value?.support || {}) as Record<string, unknown>;

  return [
    { key: 'projects', label: '项目总数', value: String(overview.totalProjects ?? '-') },
    { key: 'users', label: '用户总数', value: String(overview.totalUsers ?? '-') },
    { key: 'trades', label: '交易总数', value: String(overview.totalTrades ?? '-') },
    { key: 'support', label: '待处理工单', value: String(support.openCount ?? '-') },
  ];
});

onMounted(async () => {
  loading.value = true;

  try {
    const [dash, analyticsData] = await Promise.all([
      fetchDashboard(),
      fetchAnalyticsOverview(),
    ]);
    dashboard.value = dash;
    analytics.value = analyticsData as unknown as Record<string, unknown>;
  } finally {
    loading.value = false;
  }
});
</script>
