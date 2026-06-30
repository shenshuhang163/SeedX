<template>
  <div class="space-y-3">
    <a-spin :spinning="loading">
      <a-card title="成员详情">
        <template #extra>
          <a-button type="primary" @click="loadData">刷新</a-button>
        </template>
        <JsonBlock :value="data" />
      </a-card>
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { fetchMemberFull } from '../../api';
import JsonBlock from '../../components/JsonBlock.vue';

const route = useRoute();
const address = route.params.address as string;
const loading = ref(false);
const data = ref<unknown>(null);

const loadData = async () => {
  loading.value = true;

  try {
    data.value = await fetchMemberFull(address);
  } finally {
    loading.value = false;
  }
};

onMounted(loadData);
</script>
