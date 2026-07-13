<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" class="basic-table-form" @finish="handleSearch">
        <a-form-item label="关键词">
          <a-input v-model:value="searchParams.keyword" allow-clear />
        </a-form-item>
        <a-form-item label="状态">
          <a-input v-model:value="searchParams.state" allow-clear />
        </a-form-item>
        <a-form-item label="规模">
          <a-input v-model:value="searchParams.scaleTier" allow-clear />
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit">搜索</a-button>
          <a-button class="ml-2" @click="handleReset">重置</a-button>
        </a-form-item>
      </a-form>
    </a-card>

    <a-card v-if="summary">
      <StatCards :items="summaryCards" :col-span="6" />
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
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';

import { fetchProjectMarketCatalog } from '../../api';
import StatCards from '../../components/StatCards.vue';
import { useOffsetTable } from '../../hooks';

const router = useRouter();
const summary = ref<Record<string, unknown> | null>(null);

const summaryCards = computed(() => {
  const s = summary.value || {};
  return [
    { key: 'total', label: '总数', value: String(s.total ?? '-') },
    { key: 'trading', label: '交易中', value: String(s.tradingCount ?? '-') },
    { key: 'nodeSale', label: '节点销售', value: String(s.nodeSaleCount ?? '-') },
    { key: 'graduated', label: '已毕业', value: String(s.graduatedCount ?? '-') },
  ];
});

const columns = [
  { title: '项目地址', dataIndex: 'projectAddress', width: 180 },
  { title: '符号', dataIndex: 'tokenSymbol', width: 100 },
  { title: '状态', dataIndex: 'state', width: 120, statusType: 'projectState' },
  { title: '市值', dataIndex: 'circulatingMarketCap', width: 140 },
  { title: '24h 成交量', dataIndex: 'volume24h', width: 140 },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 100 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  rowKey: 'projectAddress',
  api: async (params) => {
    const res = await fetchProjectMarketCatalog(params);
    summary.value = res.summary as Record<string, unknown>;
    return { items: res.items, total: res.total };
  },
});

const goDetail = (address: string) => {
  router.push(`/projects/detail/${address}`);
};
</script>
