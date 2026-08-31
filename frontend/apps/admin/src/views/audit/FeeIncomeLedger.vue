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
          <a-input v-model:value="searchParams.incomeType" allow-clear placeholder="逗号分隔多选" />
        </a-form-item>
        <a-form-item label="时间">
          <a-range-picker
            :value="dateRange"
            show-time
            allow-clear
            @update:value="onDateRangeChange"
          />
        </a-form-item>
        <a-form-item label="排序">
          <a-select v-model:value="searchParams.sortOrder" :options="sortOptions" class="min-w-28" />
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
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { computed } from 'vue';

import { fetchFeeIncomeLedger } from '../../api';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '项目', dataIndex: 'projectAddress', width: 160, isLongText: true },
  { title: '收款人', dataIndex: 'recipientAddress', width: 160, isLongText: true },
  { title: '类型', dataIndex: 'incomeType', width: 120, statusType: 'incomeType' },
  { title: '金额', dataIndex: 'amount', width: 120, isDecimal: true },
  { title: '来源', dataIndex: 'source', width: 120 },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const sortOptions = [
  { label: '最新优先', value: 'desc' },
  { label: '最早优先', value: 'asc' },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  defaultSearchParams: {
    projectAddress: undefined,
    recipientAddress: undefined,
    incomeType: undefined,
    from: undefined,
    to: undefined,
    sortOrder: 'desc',
  },
  api: (params) => fetchFeeIncomeLedger(params),
});

const toRfc3339 = (value: Dayjs) => value.format('YYYY-MM-DDTHH:mm:ss+08:00');

const dateRange = computed(() => {
  const from = searchParams.value.from as string | undefined;
  const to = searchParams.value.to as string | undefined;
  if (!from || !to) return undefined;
  return [dayjs(from), dayjs(to)] as [Dayjs, Dayjs];
});

function onDateRangeChange(value: [Dayjs, Dayjs] | null) {
  if (!value) {
    searchParams.value.from = undefined;
    searchParams.value.to = undefined;
    return;
  }
  searchParams.value.from = toRfc3339(value[0]);
  searchParams.value.to = toRfc3339(value[1]);
}
</script>
