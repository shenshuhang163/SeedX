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
        <a-form-item>
          <a-button type="primary" html-type="submit">搜索</a-button>
          <a-button class="ml-2" @click="handleReset">重置</a-button>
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
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '操作人', dataIndex: 'actorAddress', width: 160 },
  { title: '类型', dataIndex: 'actionType', width: 140, statusType: 'adminActionType' },
  { title: '目标类型', dataIndex: 'targetType', width: 120, statusType: 'targetType' },
  { title: '目标ID', dataIndex: 'targetId', width: 160 },
  { title: 'TxHash', dataIndex: 'txHash', width: 180 },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  api: (params) => fetchAuditLogs(params as { actionType?: string; actor?: string }),
});
</script>
