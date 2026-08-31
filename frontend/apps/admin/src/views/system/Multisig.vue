<template>
  <div class="space-y-3">
    <a-spin :spinning="loading">
      <a-card title="多签信息">
        <template #extra>
          <a-button type="primary" @click="loadData">刷新</a-button>
        </template>
        <JsonBlock :value="data" />
      </a-card>

      <a-card title="平台收益可领取（最多 32 项一批）" class="mt-3">
        <template #extra>
          <a-space>
            <a-button @click="loadRevenue" :loading="revenueLoading">刷新可领取</a-button>
            <a-button
              type="primary"
              :disabled="!selectedClaims.length"
              :loading="txLoading"
              @click="buildBatchClaim"
            >
              生成 batch_claim 提案（{{ selectedClaims.length }}/32）
            </a-button>
          </a-space>
        </template>
        <a-alert
          type="info"
          show-icon
          class="mb-3"
          message="聚合领取须经 Multisig self-call：后端会把 batchClaimPlatformRevenue 编码进 submit(multisig, 0, data)。不要让签名人 EOA 直接调用聚合入口。"
        />
        <a-table
          row-key="projectAddress"
          size="small"
          :loading="revenueLoading"
          :data-source="revenueItems"
          :pagination="false"
          :row-selection="rowSelection"
          :columns="revenueColumns"
        />
        <div class="mt-2 text-slate-500 text-xs">
          共 {{ revenueTotal }} 个项目；勾选后为每个项目默认领取 fees+taxes（可领取余额为 0 的项请勿勾选）。
        </div>
      </a-card>

      <a-card title="构建交易参数" class="mt-3">
        <a-form :model="txForm" layout="vertical" @finish="handleTxParams">
          <a-row :gutter="12">
            <a-col :span="8">
              <a-form-item label="Action">
                <a-select
                  v-model:value="txForm.action"
                  :options="actionOptions"
                  allow-clear
                  show-search
                />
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
import { computed, onMounted, reactive, ref } from 'vue';
import { message } from 'ant-design-vue';

import { fetchMultisig, fetchMultisigTxParams, fetchPlatformRevenueClaimables } from '../../api';
import JsonBlock from '../../components/JsonBlock.vue';
import type { PlatformRevenueClaimRequest, PlatformRevenueProjectItem } from '../../types/admin';
import { collectAllPages } from '../../utils';

const loading = ref(false);
const txLoading = ref(false);
const revenueLoading = ref(false);
const data = ref<unknown>(null);
const txResult = ref<unknown>(null);
const revenueItems = ref<PlatformRevenueProjectItem[]>([]);
const revenueTotal = ref(0);
const selectedKeys = ref<string[]>([]);

const txForm = reactive({
  action: '',
  target: '',
  value: '',
  calldata: '',
  transactionId: undefined as number | undefined,
});

const actionOptions = [
  { value: 'submit', label: 'submit' },
  { value: 'approve', label: 'approve' },
  { value: 'execute', label: 'execute' },
  { value: 'add_signer', label: 'add_signer' },
  { value: 'remove_signer', label: 'remove_signer' },
  { value: 'replace_signer', label: 'replace_signer' },
  { value: 'update_threshold', label: 'update_threshold' },
  { value: 'batch_claim_platform_revenue', label: 'batch_claim_platform_revenue' },
];

const revenueColumns = [
  { title: '项目', dataIndex: 'tokenSymbol', key: 'tokenSymbol' },
  { title: '状态', dataIndex: 'projectState', key: 'projectState' },
  { title: 'Fee', dataIndex: 'claimableFeeStable', key: 'claimableFeeStable' },
  { title: 'Tax', dataIndex: 'claimableTaxStable', key: 'claimableTaxStable' },
  { title: '合计', dataIndex: 'claimableTotalStable', key: 'claimableTotalStable' },
  {
    title: '地址',
    dataIndex: 'projectAddress',
    key: 'projectAddress',
    ellipsis: true,
  },
];

const selectedClaims = computed<PlatformRevenueClaimRequest[]>(() =>
  selectedKeys.value.map((project) => {
    const item = revenueItems.value.find((row) => row.projectAddress === project);
    const fee = Number(item?.claimableFeeStable || 0);
    const tax = Number(item?.claimableTaxStable || 0);
    return {
      project,
      claimFees: fee > 0,
      claimTaxes: tax > 0,
    };
  }),
);

const rowSelection = computed(() => ({
  selectedRowKeys: selectedKeys.value,
  onChange: (keys: (string | number)[]) => {
    const next = keys.map(String);
    if (next.length > 32) {
      message.warning('单批最多 32 个项目');
      selectedKeys.value = next.slice(0, 32);
      return;
    }
    selectedKeys.value = next;
  },
  getCheckboxProps: (record: PlatformRevenueProjectItem) => ({
    disabled: !(Number(record.claimableTotalStable || 0) > 0),
  }),
}));

const loadData = async () => {
  loading.value = true;
  try {
    data.value = await fetchMultisig();
  } finally {
    loading.value = false;
  }
};

const loadRevenue = async () => {
  revenueLoading.value = true;
  try {
    const items = await collectAllPages(
      (page, pageSize) => fetchPlatformRevenueClaimables({ page, pageSize }),
      200,
    );
    revenueItems.value = items;
    revenueTotal.value = items.length;
    selectedKeys.value = selectedKeys.value.filter((key) =>
      revenueItems.value.some((item) => item.projectAddress === key),
    );
  } finally {
    revenueLoading.value = false;
  }
};

const buildBatchClaim = async () => {
  if (!selectedClaims.value.length) {
    message.warning('请先勾选有可领取余额的项目');
    return;
  }
  if (selectedClaims.value.length > 32) {
    message.warning('单批最多 32 个项目');
    return;
  }
  // 刷新快照后再构造，避免余额已变导致后端拒绝零余额
  await loadRevenue();
  const claims = selectedClaims.value.filter((claim) => claim.claimFees || claim.claimTaxes);
  if (!claims.length) {
    message.warning('所选项目在最新快照下无可领取余额');
    return;
  }

  txLoading.value = true;
  try {
    txForm.action = 'batch_claim_platform_revenue';
    txResult.value = await fetchMultisigTxParams({
      action: 'batch_claim_platform_revenue',
      revenueClaims: claims,
    });
    message.success('已生成 Multisig submit 参数，请由签名人按多签流程审批执行');
  } catch (error: any) {
    message.error(error?.message || '生成 batch claim 参数失败');
  } finally {
    txLoading.value = false;
  }
};

const handleTxParams = async () => {
  txLoading.value = true;
  try {
    const payload =
      txForm.action === 'batch_claim_platform_revenue'
        ? {
            ...txForm,
            revenueClaims: selectedClaims.value,
          }
        : { ...txForm };
    txResult.value = await fetchMultisigTxParams(payload);
  } finally {
    txLoading.value = false;
  }
};

onMounted(async () => {
  await Promise.all([loadData(), loadRevenue()]);
});
</script>
