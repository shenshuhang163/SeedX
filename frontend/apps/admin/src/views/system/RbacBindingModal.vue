<template>
  <a-modal v-model:open="show" title="绑定角色" :confirm-loading="loading" @ok="handleOk">
    <a-form :model="form" layout="vertical">
      <a-form-item label="管理员地址">
        <a-input v-model:value="form.adminAddress" />
      </a-form-item>
      <a-form-item label="角色">
        <a-select v-model:value="form.roleKey" :options="roleOptions" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { computed, ref } from 'vue';

import { upsertRoleBinding } from '../../api';

const props = defineProps<{ roles?: Record<string, unknown>[] }>();
const emit = defineEmits(['success']);

const show = ref(false);
const loading = ref(false);
const form = ref({ adminAddress: '', roleKey: '' });

const roleOptions = computed(() =>
  (props.roles || []).map((item) => ({
    label: String(item.roleName || item.roleKey),
    value: String(item.roleKey),
  })),
);

const handleOk = async () => {
  loading.value = true;

  try {
    await upsertRoleBinding({ ...form.value });
    show.value = false;
    message.success('绑定成功');
    emit('success');
  } finally {
    loading.value = false;
  }
};

defineExpose({
  show: () => {
    form.value = { adminAddress: '', roleKey: '' };
    show.value = true;
  },
});
</script>
