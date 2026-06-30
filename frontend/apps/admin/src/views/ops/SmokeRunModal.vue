<template>
  <a-modal v-model:open="show" title="注册 Smoke Run" :confirm-loading="loading" @ok="handleOk">
    <a-form :model="form" layout="vertical">
      <a-form-item label="Run ID">
        <a-input v-model:value="form.runId" />
      </a-form-item>
      <a-form-item label="Network">
        <a-input v-model:value="form.network" />
      </a-form-item>
      <a-form-item label="Chain ID">
        <a-input-number v-model:value="form.chainId" class="w-full" />
      </a-form-item>
      <a-form-item label="Project Address">
        <a-input v-model:value="form.projectAddress" />
      </a-form-item>
      <a-form-item label="Status">
        <a-input v-model:value="form.status" />
      </a-form-item>
      <a-form-item label="Summary JSON">
        <a-textarea v-model:value="form.summaryJson" :rows="4" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { ref } from 'vue';

import { registerSmokeRun } from '../../api';

const emit = defineEmits(['success']);

const show = ref(false);
const loading = ref(false);
const form = ref({
  runId: '',
  network: '',
  chainId: undefined as number | undefined,
  projectAddress: '',
  projectSymbol: '',
  status: '',
  currentStage: '',
  summaryJson: '',
  reportPath: '',
});

const handleOk = async () => {
  loading.value = true;

  try {
    await registerSmokeRun({ ...form.value });
    show.value = false;
    message.success('注册成功');
    emit('success');
  } finally {
    loading.value = false;
  }
};

defineExpose({
  show: () => {
    form.value = {
      runId: '',
      network: '',
      chainId: undefined,
      projectAddress: '',
      projectSymbol: '',
      status: '',
      currentStage: '',
      summaryJson: '',
      reportPath: '',
    };
    show.value = true;
  },
});
</script>
