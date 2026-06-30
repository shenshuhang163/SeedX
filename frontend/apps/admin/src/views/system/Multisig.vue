<template>
  <div class="space-y-3">
    <a-spin :spinning="loading">
      <a-card title="多签信息">
        <template #extra>
          <a-button type="primary" @click="loadData">刷新</a-button>
        </template>
        <JsonBlock :value="data" />
      </a-card>

      <a-card title="构建交易参数" class="mt-3">
        <a-form :model="txForm" layout="vertical" @finish="handleTxParams">
          <a-row :gutter="12">
            <a-col :span="8">
              <a-form-item label="Action">
                <a-input v-model:value="txForm.action" />
              </a-form-item>
            </a-col>
            <a-col :span="8">
              <a-form-item label="Target">
                <a-input v-model:value="txForm.target" />
              </a-form-item>
            </a-col>
            <a-col :span="8">
              <a-form-item label="Transaction ID">
                <a-input-number v-model:value="txForm.transactionId" class="w-full" />
              </a-form-item>
            </a-col>
          </a-row>
          <a-form-item label="Calldata">
            <a-textarea v-model:value="txForm.calldata" :rows="3" />
          </a-form-item>
          <a-form-item>
            <a-button type="primary" html-type="submit" :loading="txLoading">生成参数</a-button>
          </a-form-item>
        </a-form>
        <JsonBlock v-if="txResult" :value="txResult" />
      </a-card>
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';

import { fetchMultisig, fetchMultisigTxParams } from '../../api';
import JsonBlock from '../../components/JsonBlock.vue';

const loading = ref(false);
const txLoading = ref(false);
const data = ref<unknown>(null);
const txResult = ref<unknown>(null);
const txForm = reactive({
  action: '',
  target: '',
  value: '',
  calldata: '',
  transactionId: undefined as number | undefined,
});

const loadData = async () => {
  loading.value = true;

  try {
    data.value = await fetchMultisig();
  } finally {
    loading.value = false;
  }
};

const handleTxParams = async () => {
  txLoading.value = true;

  try {
    txResult.value = await fetchMultisigTxParams({ ...txForm });
  } finally {
    txLoading.value = false;
  }
};

onMounted(loadData);
</script>
