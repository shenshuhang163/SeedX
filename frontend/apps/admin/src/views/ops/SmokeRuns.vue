<template>
  <div class="space-y-3">
    <a-card>
      <a-space>
        <a-button type="primary" @click="openModal">注册 Smoke Run</a-button>
        <a-input-number v-model:value="limit" :min="1" :max="200" />
        <a-button @click="fetchList">刷新</a-button>
      </a-space>
    </a-card>

    <a-card>
      <a-table v-bind="tableProps" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';

import { fetchSmokeRuns } from '../../api';
import { useListTable, useModal } from '../../hooks';

import SmokeRunModal from './SmokeRunModal.vue';

const { showModal } = useModal();
const limit = ref(20);

const columns = [
  { title: 'Run ID', dataIndex: 'runId', width: 160 },
  { title: '状态', dataIndex: 'status', width: 120 },
  { title: '阶段', dataIndex: 'currentStage', width: 140 },
  { title: '项目', dataIndex: 'projectAddress', width: 160 },
  { title: '符号', dataIndex: 'projectSymbol', width: 100 },
  { title: '开始', dataIndex: 'startedAt', width: 180 },
  { title: '结束', dataIndex: 'finishedAt', width: 180 },
];

const { tableProps, fetchList } = useListTable({
  columns,
  rowKey: 'runId',
  api: async () => fetchSmokeRuns({ limit: limit.value }),
});

const openModal = () => {
  showModal(SmokeRunModal, { onSuccess: fetchList });
};
</script>
