<template>
  <div class="space-y-3">
    <a-card>
      <a-space>
        <a-input-number v-model:value="limit" :min="1" :max="200" />
        <a-button type="primary" @click="fetchList">刷新</a-button>
      </a-space>
    </a-card>

    <a-card>
      <a-table v-bind="tableProps" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';

import { fetchIndexerRuns } from '../../api';
import { useListTable } from '../../hooks';

const limit = ref(30);

const columns = [
  { title: 'Run ID', dataIndex: 'runId', width: 140 },
  { title: 'Worker', dataIndex: 'workerName', width: 140 },
  { title: '状态', dataIndex: 'status', width: 100 },
  { title: 'Block Lag', dataIndex: 'blockLag', width: 100 },
  { title: 'Events', dataIndex: 'eventsIndexed', width: 100 },
  { title: '最后运行', dataIndex: 'lastRunAt', width: 180 },
  { title: '错误', dataIndex: 'errorMessage', width: 200 },
];

const { tableProps, fetchList } = useListTable({
  columns,
  rowKey: 'runId',
  api: async () => fetchIndexerRuns({ limit: limit.value }),
});
</script>
