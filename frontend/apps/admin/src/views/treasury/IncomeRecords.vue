<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" @finish="handleSearch">
        <a-form-item label="项目">
          <a-input v-model:value="searchParams.projectAddress" allow-clear />
        </a-form-item>
        <a-form-item label="来源">
          <a-input v-model:value="searchParams.source" allow-clear />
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
import { fetchTreasuryIncomeRecords } from '../../api';
import { useListTable } from '../../hooks';

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: 'Income ID', dataIndex: 'incomeId', width: 140 },
  { title: '项目', dataIndex: 'projectAddress', width: 160 },
  { title: '金额', dataIndex: 'amount', width: 120 },
  { title: '来源', dataIndex: 'source', width: 120 },
  { title: 'TxHash', dataIndex: 'txHash', width: 180 },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const { tableProps, searchParams, handleSearch } = useListTable({
  columns,
  defaultSearchParams: { limit: 50 },
  api: async (params) =>
    fetchTreasuryIncomeRecords(
      params as { projectAddress?: string; source?: string; limit?: number },
    ),
});
</script>
