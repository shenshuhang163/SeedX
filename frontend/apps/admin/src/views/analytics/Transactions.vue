<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" class="basic-table-form" @finish="handleSearch">
        <a-form-item label="关键词">
          <a-input v-model:value="searchParams.keyword" allow-clear />
        </a-form-item>
        <a-form-item label="项目地址">
          <a-input v-model:value="searchParams.projectAddress" allow-clear />
        </a-form-item>
        <a-form-item label="用户地址">
          <a-input v-model:value="searchParams.userAddress" allow-clear />
        </a-form-item>
        <a-form-item label="操作类型">
          <a-input v-model:value="searchParams.actionType" allow-clear />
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
import { fetchAnalyticsTransactions } from '../../api';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: 'TxHash', dataIndex: 'txHash', width: 180 },
  { title: '项目', dataIndex: 'projectAddress', width: 160 },
  { title: '用户', dataIndex: 'userAddress', width: 160 },
  { title: '操作', dataIndex: 'actionType', width: 120 },
  { title: '状态', dataIndex: 'status', width: 100 },
  { title: '金额', dataIndex: 'amount', width: 120 },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  rowKey: 'txHash',
  api: async (params) => {
    const res = await fetchAnalyticsTransactions(params);
    return { items: res.items, total: res.total };
  },
});
</script>
