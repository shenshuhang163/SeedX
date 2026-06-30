<template>
  <div class="space-y-3">
    <a-spin :spinning="loading">
      <a-card title="会话信息">
        <JsonBlock :value="detail?.conversation" />
      </a-card>

      <a-card title="消息记录" class="mt-3">
        <a-list :data-source="detail?.messages || []" item-layout="vertical">
          <template #renderItem="{ item }">
            <a-list-item>
              <div class="text-xs text-[var(--colorTextTertiary)]">
                {{ item.senderType }} · {{ item.senderAddress }} · {{ item.createdAt }}
              </div>
              <div class="mt-1 whitespace-pre-wrap">{{ item.body }}</div>
            </a-list-item>
          </template>
        </a-list>
      </a-card>

      <a-card title="回复" class="mt-3">
        <a-form :model="replyForm" layout="vertical" @finish="handleReply">
          <a-form-item label="内容" name="body" :rules="[{ required: true, message: '请输入回复' }]">
            <a-textarea v-model:value="replyForm.body" :rows="4" />
          </a-form-item>
          <a-form-item>
            <a-space>
              <a-button type="primary" html-type="submit" :loading="submitting">发送</a-button>
              <a-input v-model:value="assignAdmin" placeholder="分配管理员地址" style="width: 280px" />
              <a-button @click="handleAssign">分配</a-button>
              <a-select v-model:value="statusForm.status" placeholder="状态" style="width: 140px">
                <a-select-option value="open">open</a-select-option>
                <a-select-option value="pending">pending</a-select-option>
                <a-select-option value="resolved">resolved</a-select-option>
                <a-select-option value="closed">closed</a-select-option>
              </a-select>
              <a-button @click="handleStatus">更新状态</a-button>
            </a-space>
          </a-form-item>
        </a-form>
      </a-card>
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import { onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';

import {
  assignSupportConversation,
  fetchSupportConversationDetail,
  replySupportConversation,
  updateSupportConversationStatus,
} from '../../api';
import JsonBlock from '../../components/JsonBlock.vue';

const route = useRoute();
const id = route.params.id as string;

const loading = ref(false);
const submitting = ref(false);
const detail = ref<{ conversation: unknown; messages: unknown[] } | null>(null);
const assignAdmin = ref('');
const replyForm = reactive({ body: '' });
const statusForm = reactive({ status: 'resolved', reason: '' });

const loadData = async () => {
  loading.value = true;

  try {
    detail.value = await fetchSupportConversationDetail(id);
  } finally {
    loading.value = false;
  }
};

const handleReply = async () => {
  submitting.value = true;

  try {
    await replySupportConversation(id, { body: replyForm.body });
    replyForm.body = '';
    message.success('回复成功');
    await loadData();
  } finally {
    submitting.value = false;
  }
};

const handleAssign = async () => {
  if (!assignAdmin.value) {
    return;
  }

  await assignSupportConversation(id, assignAdmin.value);
  message.success('分配成功');
  await loadData();
};

const handleStatus = async () => {
  await updateSupportConversationStatus(id, {
    status: statusForm.status,
    reason: statusForm.reason,
  });
  message.success('状态已更新');
  await loadData();
};

onMounted(loadData);
</script>
