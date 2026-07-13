<template>
  <div class="space-y-3">
    <a-card>
      <a-form layout="inline" :model="searchParams" @finish="handleSearch">
        <a-form-item label="等级">
          <a-select v-model:value="searchParams.level" allow-clear style="width: 140px">
            <a-select-option value="gray">灰名单</a-select-option>
            <a-select-option value="black">黑名单</a-select-option>
            <a-select-option value="empty">无记录</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item>
          <a-button type="primary" @click="openModal()">新增</a-button>
          <a-button class="ml-2" html-type="submit">搜索</a-button>
        </a-form-item>
      </a-form>
    </a-card>

    <a-card>
      <a-table v-bind="tableProps">
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'actions'">
            <a-popconfirm title="确认移除？" @confirm="handleRemove(record.projectAddress)">
              <a-button type="link" danger>移除</a-button>
            </a-popconfirm>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';

import { fetchGraylist, removeGraylist } from '../../api';
import { useModal, useOffsetTable } from '../../hooks';

import GraylistModal from './GraylistModal.vue';

const { showModal } = useModal();

const columns = [
  { title: '项目地址', dataIndex: 'projectAddress', width: 180 },
  { title: '等级', dataIndex: 'level', width: 100, statusType: 'graylistLevel' },
  { title: '原因', dataIndex: 'reason', width: 200 },
  { title: '规则', dataIndex: 'judgmentRule', width: 160 },
  { title: '添加人', dataIndex: 'addedBy', width: 160 },
  { title: '创建时间', dataIndex: 'createdAt', width: 180 },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 100 },
];

const { tableProps, searchParams, handleSearch, fetchList } = useOffsetTable({
  columns,
  rowKey: 'id',
  api: (params) => fetchGraylist(params as { level?: string }),
});

const openModal = () => {
  showModal(GraylistModal, { onSuccess: fetchList });
};

const handleRemove = async (address: string) => {
  await removeGraylist(address);
  message.success('已移除');
  fetchList();
};
</script>
