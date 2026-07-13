<template>
  <div class="space-y-3">
    <a-card>
      <a-button type="primary" @click="fetchList">刷新</a-button>
    </a-card>

    <a-card>
      <a-table v-bind="tableProps" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { fetchIndexerRuns } from '../../api';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: 'Run ID', dataIndex: 'runId', width: 140 },
  { title: 'Worker', dataIndex: 'workerName', width: 140 },
  { title: '状态', dataIndex: 'status', width: 100, statusType: 'runStatus' },
  { title: 'Block Lag', dataIndex: 'blockLag', width: 100 },
  { title: 'Events', dataIndex: 'eventsIndexed', width: 100 },
  { title: '最后运行', dataIndex: 'lastRunAt', width: 180 },
  { title: '错误', dataIndex: 'errorMessage', width: 200 },
];

const { tableProps, fetchList } = useOffsetTable({
  columns,
  rowKey: 'runId',
  defaultPageSize: 30,
  api: (params) => fetchIndexerRuns(params),
});
</script>
