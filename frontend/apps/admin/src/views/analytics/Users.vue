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
  { title: '昵称', dataIndex: 'displayName', width: 140 },
  { title: '状态', dataIndex: 'status', width: 120, statusType: 'memberStatus' },
  { title: '项目数', dataIndex: 'projectCount', width: 100 },
  { title: '交易数', dataIndex: 'transactionCount', width: 100 },
  { title: '运营状态', dataIndex: 'adminStatus', width: 120, statusType: 'adminStatus' },
  { title: '风险等级', dataIndex: 'riskLevel', width: 120, statusType: 'riskLevel' },
  { title: '最后活跃', dataIndex: 'lastActiveAt', width: 180 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  rowKey: 'address',
  api: (params) => fetchAnalyticsUsers(params),
});
</script>
