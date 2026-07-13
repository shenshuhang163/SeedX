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
        <a-form-item label="项目地址">
          <a-input v-model:value="searchParams.projectAddress" allow-clear />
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
import { fetchAnalyticsProjects } from '../../api';
import { useOffsetTable } from '../../hooks';

const columns = [
  { title: '项目地址', dataIndex: 'projectAddress', width: 180 },
  { title: '名称', dataIndex: 'tokenName', width: 140 },
  { title: '符号', dataIndex: 'tokenSymbol', width: 100 },
  { title: '状态', dataIndex: 'state', width: 120, statusType: 'projectState' },
  { title: 'FDV', dataIndex: 'fdv', width: 140 },
  { title: '成交量', dataIndex: 'volumeStable', width: 140 },
  { title: '运营状态', dataIndex: 'adminStatus', width: 120, statusType: 'adminStatus' },
  { title: '风险等级', dataIndex: 'riskLevel', width: 120, statusType: 'riskLevel' },
  { title: '更新时间', dataIndex: 'updatedAt', width: 180 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  rowKey: 'projectAddress',
  api: (params) => fetchAnalyticsProjects(params),
});
</script>
