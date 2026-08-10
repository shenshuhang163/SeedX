<template>
  <div class="space-y-3">
    <a-card class="!mb-3">
      <a-form class="basic-table-form" layout="inline" :model="searchParams" @finish="handleSearch">
        <a-form-item label="关键词">
          <a-input v-model:value="searchParams.keyword" allow-clear />
        </a-form-item>
        <!-- <a-form-item label="状态">
          <a-input v-model:value="searchParams.status" allow-clear />
        </a-form-item> -->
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
            <a-button type="link" @click="goDetail(record.projectAddress)">项目详情</a-button>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';

import { fetchAdminProjects } from '../../api';
import { useOffsetTable } from '../../hooks';

const router = useRouter();

const columns = [
  { title: '项目地址', dataIndex: 'projectAddress', width: 200, isLongText: true, fixed: 'left' },
  { title: '项目名称', dataIndex: 'tokenName', width: 200 },
  { title: '项目简称', dataIndex: 'tokenSymbol', width: 120, isLink: true },
  { title: '发起人地址', dataIndex: 'issuerAddress', width: 200, isLongText: true },
  // { title: '规模档位', dataIndex: 'scaleTier', width: 200, isLongText: true },
  { title: '状态', dataIndex: 'state', width: 120, statusType: 'projectState' },
  { title: '当前价格', dataIndex: 'currentPrice', width: 150, isDecimal: true },
  { title: '底价', dataIndex: 'floorPrice', width: 150, isDecimal: true },
  { title: '当前供应量', dataIndex: 'currentSupply', width: 150, isDecimal: true },
  // { title: '节点募资', dataIndex: 'nodeFundraiseStable', width: 150, isDecimal: true },
  { title: '流通市值', dataIndex: 'circulatingMarketCap', width: 150, isDecimal: true },
  // { title: 'FDV', dataIndex: 'fdv', width: 120, isDecimal: true },
  { title: '已售节点', dataIndex: 'nodeSold', width: 100 },
  { title: '节点总数', dataIndex: 'nodeCount', width: 100 },
  // { title: '节点进度', dataIndex: 'nodeProgressPct', width: 120, isDecimal: true },
  { title: '曲线节点数', dataIndex: 'curveNodeCount', width: 110 },
  // { title: '曲线供应量', dataIndex: 'curveCurrentSupply', width: 150, isDecimal: true },
  // { title: '曲线价格', dataIndex: 'curveCurrentPrice', width: 120, isDecimal: true },
  { title: '更新时间', dataIndex: 'updatedAt', width: 200 },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 100 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  rowKey: 'projectAddress',
  api: (params) => fetchAdminProjects(params as { keyword?: string; status?: string }),
});

const goDetail = (address: string) => {
  router.push(`/projects/detail/${address}`);
};
</script>
