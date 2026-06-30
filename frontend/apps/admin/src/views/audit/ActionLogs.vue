<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" @finish="handleSearch">
        <a-form-item label="Action Type">
          <a-input v-model:value="searchParams.actionType" allow-clear />
        </a-form-item>
        <a-form-item label="Actor">
          <a-input v-model:value="searchParams.actor" allow-clear />
        </a-form-item>
        <a-form-item label="Limit">
          <a-input-number v-model:value="searchParams.limit" :min="1" :max="200" />
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit">搜索</a-button>
        </a-form-item>
      </a-form>
    </a-card>

    <a-card>
      <a-table v-bind="tableProps" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { fetchAuditLogs } from '../../api';
import { useListTable } from '../../hooks';

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '操作人', dataIndex: 'actorAddress', width: 160 },
  { title: '类型', dataIndex: 'actionType', width: 140 },
  { title: '目标类型', dataIndex: 'targetType', width: 120 },
  { title: '目标ID', dataIndex: 'targetId', width: 160 },
  { title: 'TxHash', dataIndex: 'txHash', width: 180 },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const { tableProps, searchParams, handleSearch } = useListTable({
  columns,
  defaultSearchParams: { limit: 50 },
  api: async (params) =>
    fetchAuditLogs(params as { actionType?: string; actor?: string; limit?: number }),
});
</script>
