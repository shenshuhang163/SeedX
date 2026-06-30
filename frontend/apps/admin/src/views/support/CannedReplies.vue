<template>
  <div class="space-y-3">
    <a-card>
      <a-space>
        <a-button type="primary" @click="openModal()">新增/编辑</a-button>
        <a-checkbox v-model:checked="includeInactive" @change="fetchList">包含停用</a-checkbox>
      </a-space>
    </a-card>

    <a-card>
      <a-table v-bind="tableProps">
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'isActive'">
            <a-tag :color="record.isActive ? 'green' : 'default'">
              {{ record.isActive ? '启用' : '停用' }}
            </a-tag>
          </template>
          <template v-if="column.dataIndex === 'actions'">
            <a-button type="link" @click="openModal(record)">编辑</a-button>
            <a-popconfirm title="确认停用？" @confirm="handleDelete(record.id)">
              <a-button type="link" danger>停用</a-button>
            </a-popconfirm>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { ref } from 'vue';

import { deleteCannedReply, fetchCannedReplies } from '../../api';
import { useListTable, useModal } from '../../hooks';

import CannedReplyModal from './CannedReplyModal.vue';

const includeInactive = ref(false);
const { showModal } = useModal();

const columns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '标题', dataIndex: 'title', width: 180 },
  { title: '分类', dataIndex: 'category', width: 120 },
  { title: '状态', dataIndex: 'isActive', width: 100 },
  { title: '更新时间', dataIndex: 'updatedAt', width: 180 },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 160 },
];

const { tableProps, fetchList } = useListTable({
  columns,
  api: async () =>
    fetchCannedReplies({
      includeInactive: includeInactive.value ? 'true' : 'false',
    }),
});

const openModal = (record?: Record<string, unknown>) => {
  showModal(CannedReplyModal, {
    record,
    onSuccess: fetchList,
  });
};

const handleDelete = async (id: number) => {
  await deleteCannedReply(id);
  message.success('已停用');
  fetchList();
};
</script>
