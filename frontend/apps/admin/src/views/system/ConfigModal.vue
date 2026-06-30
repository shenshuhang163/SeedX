<template>
  <a-modal v-model:open="show" title="平台配置" :confirm-loading="loading" @ok="handleOk">
    <a-form :model="form" layout="vertical">
      <a-form-item label="Config Key">
        <a-input v-model:value="form.configKey" :disabled="!!props.record" />
      </a-form-item>
      <a-form-item label="Config Value JSON">
        <a-textarea v-model:value="form.configValueJson" :rows="8" />
      </a-form-item>
      <a-form-item label="生效时间">
        <a-input v-model:value="form.effectiveAt" placeholder="RFC3339" />
      </a-form-item>
      <a-form-item label="创建人">
        <a-input v-model:value="form.createdBy" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { ref } from 'vue';

import { upsertConfig } from '../../api';
import { useUserStore } from '../../stores';

const props = defineProps<{ record?: Record<string, unknown> }>();
const emit = defineEmits(['success']);

const userStore = useUserStore();
const show = ref(false);
const loading = ref(false);
const form = ref({
  configKey: '',
  configValueJson: '{}',
  effectiveAt: '',
  createdBy: '',
});

const resetForm = () => {
  form.value = {
    configKey: (props.record?.configKey as string) || '',
    configValueJson: (props.record?.configValueJson as string) || '{}',
    effectiveAt: (props.record?.effectiveAt as string) || '',
    createdBy: (props.record?.createdBy as string) || userStore.address,
  };
};

const handleOk = async () => {
  loading.value = true;

  try {
    await upsertConfig({ ...form.value });
    show.value = false;
    message.success('保存成功');
    emit('success');
  } finally {
    loading.value = false;
  }
};

defineExpose({
  show: () => {
    resetForm();
    show.value = true;
  },
});
</script>
