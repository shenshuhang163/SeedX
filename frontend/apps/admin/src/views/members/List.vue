<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" class="basic-table-form" @finish="handleSearch">
        <a-form-item label="关键词">
          <a-input v-model:value="searchParams.keyword" allow-clear />
        </a-form-item>
        <a-form-item label="状态">
          <a-input v-model:value="searchParams.status" allow-clear />
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit">搜索</a-button>
          <a-button class="ml-2" @click="handleReset">重置</a-button>
        </a-form-item>
      </a-form>
    </a-card>

    <a-card>
      <a-table v-bind="tableProps">
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'actions'">
            <a-button type="link" @click="goDetail(record.address)">详情</a-button>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';

import { fetchMembers } from '../../api';
import { useOffsetTable } from '../../hooks';

const router = useRouter();

const columns = [
  { title: '地址', dataIndex: 'address', width: 200 },
  { title: '状态', dataIndex: 'status', width: 120 },
  { title: '项目数', dataIndex: 'projectCount', width: 100 },
  { title: '更新时间', dataIndex: 'updatedAt', width: 180 },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 100 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  rowKey: 'address',
  api: async (params) => {
    const res = await fetchMembers(params);
    return { items: res.items, total: res.total };
  },
});

const goDetail = (address: string) => {
  router.push(`/members/detail/${address}`);
};
</script>
