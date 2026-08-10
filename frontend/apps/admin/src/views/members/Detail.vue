<template>
  <div class="space-y-3">
    <a-card title="交易记录">
      <template #extra>
        <a-button type="primary" @click="loadData">刷新</a-button>
      </template>
      <a-table
        :loading="loading"
        :columns="transactionColumns"
        :data-source="data.transactions"
        :row-key="(record) => record.txHash"
        :pagination="tablePagination"
        :scroll="scroll1"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'txHash'">
            <a @click="copy(record.txHash)">{{ formatLongText(record.txHash) }}</a>
          </template>
          <template v-else-if="column.dataIndex === 'projectAddress'">
            <a v-if="record.projectAddress" @click="copy(record.projectAddress)">
              {{ formatLongText(record.projectAddress) }}
            </a>
            <span v-else>-</span>
          </template>
          <template v-else-if="column.dataIndex === 'tokenSymbol'">
            <a v-if="record.tokenSymbol" @click="copy(record.tokenSymbol)">
              {{ record.tokenSymbol }}
            </a>
            <span v-else>-</span>
          </template>
          <template v-else-if="column.dataIndex === 'txType'">
            <StatusTag :value="record.txType" category="txType" />
          </template>
          <template v-else-if="column.dataIndex === 'blockTime'">
            {{ formatTime(record.blockTime) }}
          </template>
          <template v-else-if="column.dataIndex === 'amountStable'">
            {{ formatAmount(record.amountStable) }}
          </template>
          <template v-else-if="column.dataIndex === 'amountToken'">
            {{ formatDecimal(record.amountToken) }}
          </template>
          <template v-else-if="column.dataIndex === 'price'">
            {{ formatAmount(record.price) }}
          </template>
        </template>
      </a-table>
    </a-card>

    <a-card v-if="data.supportConversations.length" title="客服会话">
      <a-table
        :columns="supportColumns"
        :data-source="data.supportConversations"
        :row-key="(record) => record.id"
        :pagination="tablePagination"
        :scroll="{ x: 1200 }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'status'">
            <StatusTag :value="record.status" category="supportStatus" />
          </template>
          <template v-else-if="column.dataIndex === 'priority'">
            <StatusTag :value="record.priority" category="supportPriority" />
          </template>
          <template v-else-if="['lastMessageAt', 'createdAt'].includes(column.dataIndex as string)">
            {{ formatTime(record[column.dataIndex as 'lastMessageAt' | 'createdAt']) }}
          </template>
        </template>
      </a-table>
    </a-card>

    <a-card v-if="data.activity.length" title="活动日志">
      <a-table
        :columns="activityColumns"
        :data-source="data.activity"
        :row-key="(record) => record.id"
        :pagination="tablePagination"
        :scroll="{ x: 1200 }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'createdAt'">
            {{ formatTime(record.createdAt) }}
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import dayjs from 'dayjs';
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { fetchMemberFull } from '../../api';
import StatusTag from '../../components/StatusTag.vue';
import { useClipboard } from '../../hooks';
import type { MemberFullData } from '../../types/admin';
import { formatAmount, formatDecimal } from '../../utils';

const route = useRoute();
const address = route.params.address as string;

const data = ref<MemberFullData>({
  transactions: [],
  supportConversations: [],
  activity: [],
});
const loading = ref(false);
const { copy } = useClipboard();

const tablePagination = {
  pageSize: 10,
  showTotal: (total: number) => `共 ${total} 条`,
};

const formatTime = (value?: string) => (value ? dayjs(value).format('YYYY-MM-DD HH:mm:ss') : '-');

const formatLongText = (text?: string) => {
  if (!text) return '-';
  if (text.length <= 20) return text;
  return `${text.slice(0, 8)}.....${text.slice(-8)}`;
};

const transactionColumns = [
  { title: '项目地址', dataIndex: 'projectAddress', width: 200, fixed: 'left' },
  { title: '代币', dataIndex: 'tokenSymbol', width: 150, fixed: 'left' },
  { title: '类型', dataIndex: 'txType', width: 150 },
  { title: '稳定币数量', dataIndex: 'amountStable', width: 150 },
  { title: '代币数量', dataIndex: 'amountToken', width: 150 },
  { title: '价格', dataIndex: 'price', width: 150 },
  { title: '摘要', dataIndex: 'summary', width: 300 },
  { title: '交易哈希', dataIndex: 'txHash', width: 200 },
  // { title: '区块', dataIndex: 'blockNumber', width: 90 },
  { title: '时间', dataIndex: 'blockTime', width: 200 },
];

const scroll1 = computed(() => {
  return { x: transactionColumns.reduce((acc, column) => acc + (column.width || 0), 0) };
});

const supportColumns = [
  { title: '会话号', dataIndex: 'conversationNo', width: 140 },
  { title: '主题', dataIndex: 'subject', width: 180, ellipsis: true },
  { title: '分类', dataIndex: 'category', width: 100 },
  { title: '状态', dataIndex: 'status', width: 100 },
  { title: '优先级', dataIndex: 'priority', width: 100 },
  { title: '最后消息', dataIndex: 'lastMessageAt', width: 170 },
  { title: '创建时间', dataIndex: 'createdAt', width: 170 },
];

const activityColumns = [
  { title: '类型', dataIndex: 'activityType', width: 120 },
  { title: '目标类型', dataIndex: 'targetType', width: 120 },
  { title: '目标 ID', dataIndex: 'targetId', width: 160, ellipsis: true },
  { title: '时间', dataIndex: 'createdAt', width: 170 },
];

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
