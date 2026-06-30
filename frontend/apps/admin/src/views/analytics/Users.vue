<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" class="basic-table-form" @finish="handleSearch">
        <a-form-item label="关键词">
          <a-input v-model:value="searchParams.keyword" allow-clear />
        </a-form-item>
        <a-form-item label="用户地址">
          <a-input v-model:value="searchParams.userAddress" allow-clear />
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
import { fetchAnalyticsUsers } from '../../api';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: '地址', dataIndex: 'address', width: 200 },
  { title: '状态', dataIndex: 'status', width: 120 },
  { title: '项目数', dataIndex: 'projectCount', width: 100 },
  { title: '交易数', dataIndex: 'tradeCount', width: 100 },
  { title: '更新时间', dataIndex: 'updatedAt', width: 180 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  rowKey: 'address',
  api: async (params) => {
    const res = await fetchAnalyticsUsers(params);
    return { items: res.items, total: res.total };
  },
});
</script>
