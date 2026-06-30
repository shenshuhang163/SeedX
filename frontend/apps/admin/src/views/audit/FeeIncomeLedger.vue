<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" class="basic-table-form" @finish="handleSearch">
        <a-form-item label="项目">
          <a-input v-model:value="searchParams.projectAddress" allow-clear />
        </a-form-item>
        <a-form-item label="收款人">
          <a-input v-model:value="searchParams.recipientAddress" allow-clear />
        </a-form-item>
        <a-form-item label="类型">
          <a-input v-model:value="searchParams.incomeType" allow-clear />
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
import { fetchFeeIncomeLedger } from '../../api';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '项目', dataIndex: 'projectAddress', width: 160 },
  { title: '收款人', dataIndex: 'recipientAddress', width: 160 },
  { title: '类型', dataIndex: 'incomeType', width: 120 },
  { title: '金额', dataIndex: 'amount', width: 120 },
  { title: '来源', dataIndex: 'source', width: 120 },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  api: async (params) => {
    const list = await fetchFeeIncomeLedger(params);
    return { items: list, total: list.length };
  },
});
</script>
