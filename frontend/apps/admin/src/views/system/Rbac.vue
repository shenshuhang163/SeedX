<template>
  <div class="space-y-3">
        <!-- <a-card title="角色列表">
          <a-table :data-source="roles" :columns="roleColumns" :pagination="false" :loading="loading" row-key="roleKey" />
        </a-card> -->
        <a-card title="角色绑定">
          <template #extra>
            <a-button type="primary" size="small" @click="openModal">绑定角色</a-button>
          </template>
          <a-table :data-source="bindings" :columns="bindingColumns" :loading="loading" row-key="adminAddress">
            <template #bodyCell="{ column, record }">
              <template v-if="column.dataIndex === 'actions'">
                <a-popconfirm
                  title="确认删除绑定？"
                  @confirm="handleDelete(record.adminAddress, record.roleKey)"
                >
                  <a-button type="link" danger>删除</a-button>
                </a-popconfirm>
              </template>
            </template>
          </a-table>
        </a-card>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { onMounted, ref } from 'vue';

import { deleteRoleBinding, fetchAdminRoles, fetchRoleBindings } from '../../api';
import { useModal } from '../../hooks';
import type { AdminRoleBindingItem, AdminRoleItem } from '../../types/admin';
import { collectAllPages } from '../../utils';

import RbacBindingModal from './RbacBindingModal.vue';

const { showModal } = useModal();
const loading = ref(false);
const roles = ref<AdminRoleItem[]>([]);
const bindings = ref<AdminRoleBindingItem[]>([]);

const roleColumns = [
  { title: 'Key', dataIndex: 'roleKey' },
  { title: '名称', dataIndex: 'roleName' },
  { title: '描述', dataIndex: 'description' },
];

const bindingColumns = [
  { title: '管理员', dataIndex: 'adminAddress' },
  { title: '角色', dataIndex: 'roleName' },
  { title: '授权人', dataIndex: 'grantedBy' },
  { title: '操作', dataIndex: 'actions', width: 100 },
];

const loadData = async () => {
  loading.value = true;

  try {
    const [roleRes, bindingItems] = await Promise.all([
      collectAllPages((page, pageSize) => fetchAdminRoles({ page, pageSize })),
      collectAllPages((page, pageSize) => fetchRoleBindings({ page, pageSize }), 200),
    ]);
    roles.value = roleRes;
    bindings.value = bindingItems;
  } finally {
    loading.value = false;
  }
};

const openModal = () => {
  showModal(RbacBindingModal, { roles: roles.value, onSuccess: loadData });
};

const handleDelete = async (address: string, role: string) => {
  await deleteRoleBinding(address, role);
  message.success('已删除');
  loadData();
};

onMounted(loadData);
</script>
