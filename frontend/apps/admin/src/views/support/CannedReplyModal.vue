<template>
  <a-modal
    v-model:open="show"
    :title="form.id ? '编辑快捷回复' : '新增快捷回复'"
    :confirm-loading="loading"
    @ok="handleOk"
  >
    <a-form :model="form" layout="vertical">
      <a-form-item label="标题">
        <a-input v-model:value="form.title" />
      </a-form-item>
      <a-form-item label="分类">
        <a-input v-model:value="form.category" />
      </a-form-item>
      <a-form-item label="内容">
        <a-textarea v-model:value="form.body" :rows="5" />
      </a-form-item>
      <a-form-item label="启用">
        <a-switch v-model:checked="form.isActive" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { ref } from 'vue';

import { upsertCannedReply } from '../../api';

const props = defineProps<{ record?: Record<string, unknown> }>();
const emit = defineEmits(['success']);

const show = ref(false);
const loading = ref(false);
const form = ref({
  id: undefined as number | undefined,
  title: '',
  body: '',
  category: '',
  isActive: true,
});

const resetForm = () => {
  form.value = {
    id: props.record?.id as number | undefined,
    title: (props.record?.title as string) || '',
    body: (props.record?.body as string) || '',
    category: (props.record?.category as string) || '',
    isActive: props.record?.isActive !== false,
  };
};

const handleOk = async () => {
  loading.value = true;

  try {
    await upsertCannedReply({ ...form.value });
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
