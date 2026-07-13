<template>
  <div class="space-y-3">
    <StatCards v-if="metrics" :items="metricCards" :col-span="4" />

    <a-card>
      <a-form layout="inline" :model="searchParams" class="basic-table-form" @finish="handleSearch">
        <a-form-item label="状态">
          <a-select v-model:value="searchParams.status" allow-clear placeholder="全部" style="width: 140px">
            <a-select-option
              v-for="option in supportStatusOptions"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="分类">
          <a-input v-model:value="searchParams.category" allow-clear />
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
      <a-table v-bind="tableProps">
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'actions'">
            <a-button type="link" @click="goDetail(record.id)">处理</a-button>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { fetchSupportConversations, fetchSupportMetrics } from '../../api';
import StatCards from '../../components/StatCards.vue';
import { getStatusOptions } from '../../enums/statusLabels';
import { useOffsetTable } from '../../hooks';

const router = useRouter();
const metrics = ref<Record<string, unknown> | null>(null);
const supportStatusOptions = getStatusOptions('supportStatus');

const metricCards = computed(() => {
  const m = metrics.value || {};
  return [
    { key: 'open', label: '待处理', value: String(m.openCount ?? 0) },
    { key: 'pending', label: '处理中', value: String(m.pendingCount ?? 0) },
    { key: 'resolved', label: '已解决', value: String(m.resolvedCount ?? 0) },
    { key: 'unassigned', label: '未分配', value: String(m.unassignedCount ?? 0) },
    { key: 'closed', label: '已关闭', value: String(m.closedCount ?? 0) },
    { key: 'avgReply', label: '平均首响(分)', value: String(m.avgFirstReplyMinutes ?? 0) },
  ];
});

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '用户', dataIndex: 'userAddress', width: 180 },
  { title: '主题', dataIndex: 'subject', width: 200 },
  { title: '状态', dataIndex: 'status', width: 100, statusType: 'supportStatus' },
  { title: '优先级', dataIndex: 'priority', width: 100, statusType: 'supportPriority' },
  { title: '负责人', dataIndex: 'assignedAdmin', width: 160 },
  { title: '创建时间', dataIndex: 'createdAt', width: 180 },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 100 },
];

const { tableProps, searchParams, handleSearch, handleReset } = useOffsetTable({
  columns,
  api: (params) => fetchSupportConversations(params),
});

const goDetail = (id: number) => {
  router.push(`/support/conversations/${id}`);
};

onMounted(async () => {
  metrics.value = (await fetchSupportMetrics()) as unknown as Record<string, unknown>;
});
</script>
