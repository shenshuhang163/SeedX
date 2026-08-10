<template>
  <div class="space-y-3">
    <a-card class="!mb-3">
      <a-form layout="inline" :model="searchParams" class="basic-table-form" @finish="handleSearch">
        <a-form-item label="关键词">
          <a-input v-model:value="searchParams.keyword" allow-clear />
        </a-form-item>
        <!-- <a-form-item label="状态">
          <a-input v-model:value="searchParams.status" allow-clear />
        </a-form-item> -->
        <a-form-item>
          <a-button type="primary" html-type="submit">搜索</a-button>
          <a-button @click="handleReset">重置</a-button>
        </a-form-item>
      </a-form>
    </a-card>

    <a-card>
      <a-table v-bind="tableProps">
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'avatarUrl'">
            <a-avatar v-if="record.avatarUrl" :src="record.avatarUrl" />
            <span v-else>-</span>
          </template>
          <template v-else-if="column.dataIndex === 'actions'">
            <a-button type="link" @click="openDetail(record.address)">操作记录</a-button>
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
import type { AdminMemberListItem } from '../../types/admin';

const router = useRouter();

const columns = [
  { title: '地址', dataIndex: 'address', width: 200, isLongText: true, fixed: 'left' },
  { title: '邀请码', dataIndex: 'inviteCode', width: 150, isLink: true },
  // { title: '余额', dataIndex: 'pointBalance', width: 150 },
  // { title: '昵称', dataIndex: 'displayName', width: 140 },
  // { title: '头像', dataIndex: 'avatarUrl', width: 80 },
  // { title: '等级', dataIndex: 'memberLevel', width: 150 },
  { title: '状态', dataIndex: 'status', width: 150, statusType: 'memberStatus' },
  // { title: '风险标记', dataIndex: 'riskFlagsJson', width: 160 },
  { title: '最后活跃', dataIndex: 'lastActiveAt', width: 200 },
  { title: '创建时间', dataIndex: 'createdAt', width: 200 },
  { title: '更新时间', dataIndex: 'updatedAt', width: 200 },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 120 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  rowKey: 'address',
  formatter: (item) => {
    const member = item as AdminMemberListItem;
    const profile = member.profile;
    return {
      pointBalance: member.pointBalance,
      address: profile?.address,
      inviteCode: profile?.inviteCode,
      displayName: profile?.displayName,
      avatarUrl: profile?.avatarUrl,
      memberLevel: profile?.memberLevel,
      status: profile?.status,
      riskFlagsJson: profile?.riskFlagsJson,
      lastActiveAt: profile?.lastActiveAt,
      createdAt: profile?.createdAt,
      updatedAt: profile?.updatedAt,
    };
  },
  api: (params) => fetchMembers(params as { keyword?: string; status?: string }),
});

const openDetail = (address: string) => {
  router.push(`/members/detail/${address}`);
};
</script>
