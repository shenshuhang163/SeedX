<template>
  <div class="space-y-3">
    <a-card title="发布平台公告">
      <a-form :model="form" layout="vertical" @finish="handleSubmit">
        <a-form-item label="标题" name="title" :rules="[{ required: true, message: '请输入标题' }]">
          <a-input v-model:value="form.title" />
        </a-form-item>
        <a-form-item label="内容" name="body" :rules="[{ required: true, message: '请输入内容' }]">
          <a-textarea v-model:value="form.body" :rows="6" />
        </a-form-item>
        <a-form-item label="发布人">
          <a-input v-model:value="form.publishedBy" />
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit" :loading="loading">发布</a-button>
        </a-form-item>
      </a-form>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { reactive, ref } from 'vue';

import { publishPlatformAnnouncement } from '../../api';
import { useUserStore } from '../../stores';

const userStore = useUserStore();
const loading = ref(false);
const form = reactive({
  title: '',
  body: '',
  publishedBy: userStore.address,
});

const handleSubmit = async () => {
  loading.value = true;

  try {
    await publishPlatformAnnouncement({ ...form });
    message.success('发布成功');
    form.title = '';
    form.body = '';
  } finally {
    loading.value = false;
  }
};
</script>
