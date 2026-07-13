<template>
  <div class="space-y-3">
    <a-card class="!mb-3">
      <a-form layout="inline" :model="searchParams" class="basic-table-form" @finish="handleSearch">
        <!-- <a-form-item label="关键词">
          <a-input v-model:value="searchParams.keyword" allow-clear />
        </a-form-item> -->
        <a-form-item label="项目地址">
          <a-input v-model:value="searchParams.projectAddress" allow-clear />
        </a-form-item>
        <a-form-item label="用户地址">
          <a-input v-model:value="searchParams.userAddress" allow-clear />
        </a-form-item>
        <a-form-item label="操作类型">
          <a-select
            v-model:value="searchParams.actionType"
            allow-clear
            :options="txTypeOptions"
            class="min-w-32"
          />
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
import { getStatusOptions } from '../../enums/statusLabels';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: '项目', dataIndex: 'projectAddress', width: 160, isLongText: true },
  { title: '用户', dataIndex: 'address', width: 160, isLongText: true },
  { title: '类型', dataIndex: 'txType', width: 120, statusType: 'txType' },
  { title: '稳定币金额', dataIndex: 'amountStable', width: 120 },
  { title: 'Token 金额', dataIndex: 'amountToken', width: 120 },
  { title: '区块', dataIndex: 'blockNumber', width: 150 },
  { title: 'TxHash', dataIndex: 'txHash', width: 180, isLongText: true },
  { title: '时间', dataIndex: 'blockTime', width: 200 },
];

const txTypeOptions = getStatusOptions('txType');

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  rowKey: 'id',
  api: (params) => fetchAnalyticsTransactions(params),
});
</script>
