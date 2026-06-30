<template>
  <a-modal v-model:open="show" title="灰名单" :confirm-loading="loading" @ok="handleOk">
    <a-form :model="form" layout="vertical">
      <a-form-item label="项目地址">
        <a-input v-model:value="form.projectAddress" />
      </a-form-item>
      <a-form-item label="等级">
        <a-select v-model:value="form.level">
          <a-select-option value="gray">gray</a-select-option>
          <a-select-option value="black">black</a-select-option>
        </a-select>
      </a-form-item>
      <a-form-item label="原因">
        <a-input v-model:value="form.reason" />
      </a-form-item>
      <a-form-item label="判定规则">
        <a-input v-model:value="form.judgmentRule" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { ref } from 'vue';

import { upsertGraylist } from '../../api';

const emit = defineEmits(['success']);

const show = ref(false);
const loading = ref(false);
const form = ref({
  projectAddress: '',
  level: 'gray',
  reason: '',
  judgmentRule: '',
});

const handleOk = async () => {
  loading.value = true;

  try {
    await upsertGraylist({ ...form.value });
    show.value = false;
    message.success('保存成功');
    emit('success');
  } finally {
    loading.value = false;
  }
};

defineExpose({
  show: () => {
    form.value = { projectAddress: '', level: 'gray', reason: '', judgmentRule: '' };
    show.value = true;
  },
});
</script>
