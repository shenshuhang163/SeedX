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
        <a-form-item>
          <a-button type="primary" html-type="submit" style="margin-right: 12px;">搜索</a-button>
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
import { fetchTreasuryIncomeRecords } from '../../api';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  // { title: 'Income ID', dataIndex: 'incomeId', width: 140 },
  { title: '项目', dataIndex: 'projectAddress', width: 200, isLongText: true },
  { title: '金额', dataIndex: 'amount', width: 120 },
  { title: '来源', dataIndex: 'source', width: 120, statusType: 'ledgerSource' },
  { title: '交易哈希', dataIndex: 'txHash', width: 200, isLongText: true },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  defaultPageSize: 50,
  api: (params) =>
    fetchTreasuryIncomeRecords(params as { projectAddress?: string; source?: string }),
});
</script>
