<template>
  <div class="space-y-3">
    <a-card title="平台配置">
      <!-- <template #extra>
        <a-button type="primary" @click="openModal()">新增配置</a-button>
      </template> -->
      <a-table v-bind="tableProps">
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'actions'">
            <a-button type="link" @click="openModal(record)">编辑</a-button>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { fetchConfigs } from '../../api';
import { useListTable, useModal } from '../../hooks';

import ConfigModal from './ConfigModal.vue';

const { showModal } = useModal();

const columns = [
  { title: 'Key', dataIndex: 'configKey', width: 180 },
  { title: 'Version', dataIndex: 'version', width: 80 },
  { title: '生效时间', dataIndex: 'effectiveAt', width: 180 },
  { title: '创建人', dataIndex: 'createdBy', width: 160 },
  { title: '创建时间', dataIndex: 'createdAt', width: 180 },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 100 },
];

const { tableProps, fetchList } = useListTable({
  columns,
  rowKey: 'configKey',
  api: async () => fetchConfigs(),
});

const openModal = (record?: Record<string, unknown>) => {
  showModal(ConfigModal, { record, onSuccess: fetchList });
};
</script>
