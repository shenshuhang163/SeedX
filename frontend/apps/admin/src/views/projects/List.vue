<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" @finish="handleSearch">
        <a-form-item label="Limit">
          <a-input-number v-model:value="searchParams.limit" :min="1" :max="200" />
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit">刷新</a-button>
        </a-form-item>
      </a-form>
    </a-card>

    <a-card>
      <a-table v-bind="tableProps">
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'actions'">
            <a-button type="link" @click="goDetail(record.projectAddress)">详情</a-button>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';

import { fetchAdminProjects } from '../../api';
import { useListTable } from '../../hooks';

const router = useRouter();

const columns = [
  { title: '项目地址', dataIndex: 'projectAddress', width: 180 },
  { title: '名称', dataIndex: 'tokenName', width: 140 },
  { title: '符号', dataIndex: 'tokenSymbol', width: 100 },
  { title: '状态', dataIndex: 'state', width: 120 },
  { title: '当前价格', dataIndex: 'currentPrice', width: 120 },
  { title: '节点进度', dataIndex: 'nodeProgressPct', width: 120 },
  { title: '更新时间', dataIndex: 'updatedAt', width: 180 },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 100 },
];

const { tableProps, searchParams, handleSearch } = useListTable({
  columns,
  rowKey: 'projectAddress',
  defaultSearchParams: { limit: 50 },
  api: async (params) => fetchAdminProjects(params as { limit?: number }),
});

const goDetail = (address: string) => {
  router.push(`/projects/detail/${address}`);
};
</script>
