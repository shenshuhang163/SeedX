<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" class="basic-table-form" @finish="handleSearch">
        <a-form-item label="操作人">
          <a-input v-model:value="searchParams.actorAddress" allow-clear />
        </a-form-item>
        <a-form-item label="项目">
          <a-input v-model:value="searchParams.projectAddress" allow-clear />
        </a-form-item>
        <a-form-item label="操作类型">
          <a-input v-model:value="searchParams.action" allow-clear />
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
import { fetchOperationLedger } from '../../api';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '操作人', dataIndex: 'actorAddress', width: 160, isLongText: true },
  { title: '操作类型', dataIndex: 'action', width: 120, statusType: 'operationLedgerAction' },
  { title: '项目', dataIndex: 'projectAddress', width: 160, isLongText: true },
  { title: '金额', dataIndex: 'amount', width: 120, isDecimal: true },
  { title: '状态', dataIndex: 'status', width: 100, statusType: 'ledgerStatus' },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  api: (params) => fetchOperationLedger(params),
});
</script>
