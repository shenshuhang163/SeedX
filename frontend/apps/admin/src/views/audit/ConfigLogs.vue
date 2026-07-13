<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" @finish="handleSearch">
        <a-form-item label="Param Key">
          <a-input v-model:value="searchParams.paramKey" allow-clear />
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
import { fetchConfigAuditLogs } from '../../api';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: 'Key', dataIndex: 'paramKey', width: 160 },
  { title: '旧值', dataIndex: 'oldValue', width: 200 },
  { title: '新值', dataIndex: 'newValue', width: 200 },
  { title: '操作人', dataIndex: 'operatorAddress', width: 160 },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  api: (params) => fetchConfigAuditLogs(params as { paramKey?: string }),
});
</script>
