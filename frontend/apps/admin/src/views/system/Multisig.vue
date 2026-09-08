<template>
  <div class="!space-y-3">
    <a-spin :spinning="overviewLoading">
      <a-card title="平台收益概览">
        <template #extra>
          <a-button type="primary" @click="loadOverview">刷新</a-button>
        </template>
        <!-- <a-alert
          type="info"
          show-icon
          class="mb-3"
          message="本页仅处理平台收入：毕业项目 LP 归集、已记账手续费/盈利税多签领取，以及创建费自动到账审计。不含项目方或节点用户提现。"
        /> -->
        <a-descriptions bordered size="small" :column="3">
          <a-descriptions-item label="当前收款人">
            {{ policy?.revenueRecipient || '-' }}
          </a-descriptions-item>
          <a-descriptions-item label="多签合约">
            {{ policy?.contractAddress || '-' }}
          </a-descriptions-item>
          <a-descriptions-item label="阈值">
            {{ policy ? `${policy.threshold}/${policy.signers?.length || 0}` : '-' }}
          </a-descriptions-item>
          <a-descriptions-item label="配置版本">
            {{ policy?.configVersion ?? '-' }}
          </a-descriptions-item>
          <a-descriptions-item label="快照块">
            {{ snapshotBlock || '-' }}
          </a-descriptions-item>
          <a-descriptions-item label="稳定币">
            {{ revenue?.stableTokenSymbol || 'USDG' }}
          </a-descriptions-item>
          <a-descriptions-item label="历史创建费">
            {{ formatAmount(revenue?.creationFeeStable) }}
          </a-descriptions-item>
          <a-descriptions-item label="已转发手续费">
            {{ formatAmount(revenue?.forwardedFeeStable) }}
          </a-descriptions-item>
          <a-descriptions-item label="已转发盈利税">
            {{ formatAmount(revenue?.forwardedTaxStable) }}
          </a-descriptions-item>
          <a-descriptions-item label="平台收入合计" :span="3">
            {{ formatAmount(revenue?.totalPlatformIncomeStable) }}
          </a-descriptions-item>
          <a-descriptions-item label="签名人" :span="3">
            {{ policy?.signers?.join('、') || '-' }}
          </a-descriptions-item>
        </a-descriptions>
      </a-card>
    </a-spin>

    <a-card title="待归集 LP 收益">
      <template #extra>
        <a-space>
          <a-input
            v-model:value="lpSearchParams.keyword"
            allow-clear
            placeholder="Token / 项目地址"
            style="width: 220px"
            @pressEnter="handleLpSearch"
          />
          <a-button @click="handleLpSearch">搜索</a-button>
        </a-space>
      </template>
      <!-- <a-alert
        type="warning"
        show-icon
        class="mb-3"
        message="collectAndDistribute() 为 permissionless，由运营钱包直接调用，不经过 Platform Multisig。执行前会重新请求无缓存预检，不可把列表快照当作签名参数。"
      /> -->
      <a-table v-bind="lpTableProps">
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'actions'">
            <a-button
              type="link"
              :disabled="!record.canCollect"
              :loading="collectingAddress === record.projectAddress"
              @click="collectLp(record)"
            >
              归集分配
            </a-button>
          </template>
        </template>
      </a-table>
    </a-card>

    <a-card title="已记账平台收益">
      <template #extra>
        <a-space>
          <a-button :loading="revenueLoading" @click="loadRevenue">刷新可领取</a-button>
          <a-button
            type="primary"
            :disabled="!selectedClaims.length"
            :loading="txLoading"
            @click="submitBatchClaim"
          >
            生成并提交 batch_claim（{{ selectedClaims.length }}/{{ MAX_BATCH_CLAIMS }}）
          </a-button>
        </a-space>
      </template>
      <!-- <a-alert
        type="info"
        show-icon
        class="mb-3"
        :message="`展示 claimableFees / claimableTaxes(PlatformMultisig)。聚合领取须经 Multisig self-call：后端把 batchClaimPlatformRevenue 编码进 submit。单批最多 ${MAX_BATCH_CLAIMS} 个项目。`"
      /> -->
      <a-table
        row-key="projectAddress"
        size="small"
        :loading="revenueLoading"
        :data-source="revenueItems"
        :pagination="false"
        :row-selection="rowSelection"
        :columns="revenueColumns"
        :scroll="{ x: 960 }"
      />
      <div class="mt-2 text-slate-500 text-xs">
        共 {{ revenueTotal }} 个项目；勾选后为每个项目默认领取 fees+taxes（余额为 0 的项不可勾选）。
      </div>
    </a-card>

    <a-card title="多签审批">
      <template #extra>
        <a-button :loading="overviewLoading" @click="loadOverview">刷新提案</a-button>
      </template>
      <!-- <a-alert
        type="info"
        show-icon
        class="mb-3"
        message="第二签名人调用 approve(transactionId)。达到阈值后合约自动执行领取并转入当前 revenueRecipient。过期交易（stale）不可审批。"
      /> -->
      <a-table
        row-key="id"
        size="small"
        :loading="overviewLoading"
        :data-source="pendingTxs"
        :pagination="false"
        :columns="pendingColumns"
        :scroll="{ x: 1100 }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'actions'">
            <a-button
              type="link"
              :disabled="!canApprove(record)"
              :loading="approvingId === record.id"
              @click="approveTx(record)"
            >
              审批
            </a-button>
          </template>
        </template>
      </a-table>
    </a-card>

    <a-card title="执行结果">
      <a-form
        layout="inline"
        class="basic-table-form mb-3"
        :model="historySearchParams"
        @finish="handleHistorySearch"
      >
        <a-form-item label="记录类型">
          <a-select
            v-model:value="historySearchParams.recordType"
            :options="recordTypeOptions"
            class="min-w-28"
            allow-clear
          />
        </a-form-item>
        <a-form-item label="收入类型">
          <a-select
            v-model:value="historySearchParams.revenueType"
            :options="revenueTypeOptions"
            class="min-w-28"
            allow-clear
          />
        </a-form-item>
        <a-form-item label="成功状态">
          <a-select
            v-model:value="historySearchParams.success"
            :options="successOptions"
            class="min-w-28"
            allow-clear
          />
        </a-form-item>
        <a-form-item label="项目">
          <a-input v-model:value="historySearchParams.projectAddress" allow-clear />
        </a-form-item>
        <a-form-item label="收款人">
          <a-input v-model:value="historySearchParams.recipientAddress" allow-clear />
        </a-form-item>
        <a-form-item label="交易哈希">
          <a-input v-model:value="historySearchParams.txHash" allow-clear />
        </a-form-item>
        <a-form-item label="时间">
          <a-range-picker
            :value="historyDateRange"
            show-time
            allow-clear
            @update:value="onHistoryDateRangeChange"
          />
        </a-form-item>
        <a-form-item label="排序">
          <a-select
            v-model:value="historySearchParams.sortOrder"
            :options="sortOptions"
            class="min-w-28"
          />
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit">搜索</a-button>
          <a-button class="ml-2" @click="handleHistoryReset">重置</a-button>
          <a-button class="ml-2" :loading="retryLoading" @click="retryFailedClaims">
            重试失败项
          </a-button>
        </a-form-item>
      </a-form>
      <!-- <a-alert
        type="warning"
        show-icon
        class="mb-3"
        message="外层 TransactionExecuted 成功不代表每个 Fee/Tax 都成功。单项以 claim.success 为准；实际 USDG 到账看同一 txHash 的 forward.amountStable。重试会按项目+收入类型去重后重新读取链上待领取值，不能重放旧 calldata。"
      /> -->
      <a-table class="!mt-4" v-bind="historyTableProps" />
    </a-card>

    <a-card title="自动收入审计（创建费）">
      <!-- <a-alert
        type="info"
        show-icon
        class="mb-3"
        message="创建费无需人工领取，到账后由索引写入。下表为 project_creation_fee 记录；合计见上方历史创建费。"
      /> -->
      <a-table v-bind="creationFeeTableProps" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { message, Modal } from 'ant-design-vue';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { computed, onMounted, ref } from 'vue';

import {
  fetchLpRevenue,
  fetchMultisig,
  fetchMultisigTxParams,
  fetchPlatformRevenueClaimables,
  fetchPlatformRevenueHistory,
  fetchProjectActionTxParams,
  fetchTreasuryIncomeRecords,
} from '../../api';
import { useOffsetTable } from '../../hooks';
import { useUserStore } from '../../stores';
import type {
  LPRevenueCollectionItem,
  MultisigPolicy,
  MultisigTransactionItem,
  PlatformRevenueClaimRequest,
  PlatformRevenueHistoryItem,
  PlatformRevenueProjectItem,
  PlatformRevenueSummary,
} from '../../types/admin';
import {
  collectAllPages,
  executeProjectActionTx,
  formatAmount,
  sendPreparedContractTx,
} from '../../utils';

const MAX_BATCH_CLAIMS = 32;

const userStore = useUserStore();
const overviewLoading = ref(false);
const txLoading = ref(false);
const revenueLoading = ref(false);
const retryLoading = ref(false);
const collectingAddress = ref('');
const approvingId = ref<number | null>(null);
const policy = ref<MultisigPolicy | null>(null);
const revenue = ref<PlatformRevenueSummary | null>(null);
const snapshotBlock = ref<number>(0);
type PendingTxRow = MultisigTransactionItem & {
  approvedByText: string;
  statusText: string;
};

const pendingTxs = ref<PendingTxRow[]>([]);
const revenueItems = ref<PlatformRevenueProjectItem[]>([]);
const revenueTotal = ref(0);
const selectedKeys = ref<string[]>([]);

const recordTypeOptions = [
  { label: '全部', value: 'all' },
  { label: '单项领取', value: 'claim' },
  { label: '批次汇总', value: 'batch' },
  { label: '实际到账', value: 'forward' },
];
const revenueTypeOptions = [
  { label: '全部', value: 'all' },
  { label: '手续费', value: 'fees' },
  { label: '盈利税', value: 'taxes' },
];
const successOptions = [
  { label: '全部', value: 'all' },
  { label: '成功', value: 'true' },
  { label: '失败', value: 'false' },
];
const sortOptions = [
  { label: '最新优先', value: 'desc' },
  { label: '最早优先', value: 'asc' },
];

const lpColumns = [
  { title: '项目', dataIndex: 'tokenSymbol', width: 120 },
  { title: '名称', dataIndex: 'tokenName', width: 140 },
  { title: '状态', dataIndex: 'projectState', width: 100, statusType: 'projectState' },
  { title: '待归集 USDG', dataIndex: 'stableFees', width: 140 },
  { title: '待归集 Token', dataIndex: 'tokenFees', width: 140 },
  { title: '可归集', dataIndex: 'canCollectLabel', width: 90 },
  { title: '原因', dataIndex: 'unavailableReason', width: 180 },
  { title: '地址', dataIndex: 'projectAddress', width: 180, isLongText: true },
  { title: '操作', dataIndex: 'actions', width: 120, fixed: 'right' },
];

const {
  tableProps: lpTableProps,
  searchParams: lpSearchParams,
  handleSearch: handleLpSearch,
  fetchList: reloadLp,
} = useOffsetTable({
  columns: lpColumns,
  rowKey: 'projectAddress',
  defaultSearchParams: { keyword: undefined },
  api: (params) => fetchLpRevenue(params as { keyword?: string }),
  formatter: (item) => {
    const row = item as LPRevenueCollectionItem;
    return {
      ...row,
      canCollect: Boolean(row.collectPreview?.canCollect),
      canCollectLabel: row.collectPreview?.canCollect ? '是' : '否',
      stableFees: row.collectPreview?.stableFees || '0',
      tokenFees: row.collectPreview?.tokenFees || '0',
      unavailableReason: row.collectPreview?.unavailableReason || '',
    };
  },
});

const historyColumns = [
  { title: '类型', dataIndex: 'recordType', width: 110, statusType: 'revenueRecordType' },
  { title: '项目', dataIndex: 'projectAddress', width: 160, isLongText: true },
  { title: '收入类型', dataIndex: 'revenueType', width: 100, statusType: 'incomeType' },
  { title: '成功', dataIndex: 'successLabel', width: 80 },
  { title: '金额', dataIndex: 'amountStable', width: 120, isMoney: true },
  { title: '成功/失败', dataIndex: 'batchCounts', width: 120 },
  { title: '收款人', dataIndex: 'recipientAddress', width: 160, isLongText: true },
  { title: '交易哈希', dataIndex: 'txHash', width: 180, isLongText: true },
  { title: '时间', dataIndex: 'blockTime', width: 180 },
];

const {
  tableProps: historyTableProps,
  searchParams: historySearchParams,
  handleSearch: handleHistorySearch,
  handleReset: handleHistoryReset,
  fetchList: reloadHistory,
} = useOffsetTable({
  columns: historyColumns,
  defaultPageSize: 50,
  defaultSearchParams: {
    recordType: undefined,
    projectAddress: undefined,
    revenueType: undefined,
    success: undefined,
    recipientAddress: undefined,
    txHash: undefined,
    from: undefined,
    to: undefined,
    sortOrder: 'desc',
  },
  api: (params) => fetchPlatformRevenueHistory(params),
  formatter: (item) => {
    const row = item as PlatformRevenueHistoryItem;
    const successLabel =
      row.recordType !== 'claim' || row.success == null ? '-' : row.success ? '成功' : '失败';
    const batchCounts =
      row.recordType === 'batch'
        ? `${row.successfulClaims ?? 0}/${row.failedClaims ?? 0}（${row.requestedClaims ?? 0}）`
        : '-';
    return { ...row, successLabel, batchCounts };
  },
});

const creationFeeColumns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '项目', dataIndex: 'projectAddress', width: 180, isLongText: true },
  { title: '金额', dataIndex: 'amount', width: 120, isMoney: true },
  { title: '来源', dataIndex: 'source', width: 140, statusType: 'incomeType' },
  { title: '交易哈希', dataIndex: 'txHash', width: 180, isLongText: true },
  { title: '时间', dataIndex: 'blockTime', width: 180 },
];

const { tableProps: creationFeeTableProps } = useOffsetTable({
  columns: creationFeeColumns,
  defaultPageSize: 20,
  defaultSearchParams: { source: 'project_creation_fee' },
  api: (params) =>
    fetchTreasuryIncomeRecords(params as { projectAddress?: string; source?: string }),
});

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

const pendingColumns = [
  { title: 'TxID', dataIndex: 'id', width: 80 },
  { title: '目标', dataIndex: 'target', width: 180, ellipsis: true },
  { title: '金额', dataIndex: 'value', width: 100 },
  { title: '已批准', dataIndex: 'approvalCount', width: 90 },
  { title: '已签地址', dataIndex: 'approvedByText', width: 220, ellipsis: true },
  { title: '版本', dataIndex: 'configVersion', width: 80 },
  { title: '状态', dataIndex: 'statusText', width: 90 },
  { title: '操作', dataIndex: 'actions', width: 100, fixed: 'right' },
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
    if (next.length > MAX_BATCH_CLAIMS) {
      message.warning(`单批最多 ${MAX_BATCH_CLAIMS} 个项目`);
      selectedKeys.value = next.slice(0, MAX_BATCH_CLAIMS);
      return;
    }
    selectedKeys.value = next;
  },
  getCheckboxProps: (record: PlatformRevenueProjectItem) => ({
    disabled: !(Number(record.claimableTotalStable || 0) > 0),
  }),
}));

const toRfc3339 = (value: Dayjs) => value.format('YYYY-MM-DDTHH:mm:ss+08:00');

const historyDateRange = computed(() => {
  const from = historySearchParams.value.from as string | undefined;
  const to = historySearchParams.value.to as string | undefined;
  if (!from || !to) return undefined;
  return [dayjs(from), dayjs(to)] as [Dayjs, Dayjs];
});

function onHistoryDateRangeChange(value: [Dayjs, Dayjs] | null) {
  if (!value) {
    historySearchParams.value.from = undefined;
    historySearchParams.value.to = undefined;
    return;
  }
  historySearchParams.value.from = toRfc3339(value[0]);
  historySearchParams.value.to = toRfc3339(value[1]);
}

const currentAddress = computed(() => String(userStore.address || '').toLowerCase());

function canApprove(record: MultisigTransactionItem) {
  if (record.executed || record.stale) return false;
  const signers = (policy.value?.signers || []).map((item) => item.toLowerCase());
  if (!currentAddress.value || !signers.includes(currentAddress.value)) return false;
  return !(record.approvedBy || []).some((item) => item.toLowerCase() === currentAddress.value);
}

function txErrorMessage(error: unknown, fallback: string) {
  const err = error as { message?: string; response?: { data?: { message?: string } } };
  return err?.response?.data?.message || err?.message || fallback;
}

const loadOverview = async () => {
  overviewLoading.value = true;
  try {
    const data = await fetchMultisig({ page: 1, pageSize: 200 });
    policy.value = data.policy;
    revenue.value = data.revenue;
    snapshotBlock.value = data.snapshotBlock;
    pendingTxs.value = (data.items || [])
      .filter((item) => !item.executed)
      .map((item) => ({
        ...item,
        approvedByText: (item.approvedBy || []).join(', ') || '-',
        statusText: item.stale ? '已过期' : '待审批',
      }));
  } finally {
    overviewLoading.value = false;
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

async function collectLp(record: { projectAddress: string; canCollect: boolean; unavailableReason?: string }) {
  if (!record.canCollect) {
    message.warning(record.unavailableReason || '当前无可归集费用');
    return;
  }
  collectingAddress.value = record.projectAddress;
  try {
    await executeProjectActionTx(
      () => fetchProjectActionTxParams(record.projectAddress, 'collect_and_distribute'),
      userStore.address,
    );
    message.success('LP 归集交易已提交');
    await reloadLp();
  } catch (error) {
    message.error(txErrorMessage(error, 'LP 归集失败'));
  } finally {
    collectingAddress.value = '';
  }
}

const submitBatchClaim = async () => {
  if (!selectedClaims.value.length) {
    message.warning('请先勾选有可领取余额的项目');
    return;
  }
  if (selectedClaims.value.length > MAX_BATCH_CLAIMS) {
    message.warning(`单批最多 ${MAX_BATCH_CLAIMS} 个项目`);
    return;
  }
  await loadRevenue();
  const claims = selectedClaims.value.filter((claim) => claim.claimFees || claim.claimTaxes);
  if (!claims.length) {
    message.warning('所选项目在最新快照下无可领取余额');
    return;
  }

  txLoading.value = true;
  try {
    const params = await fetchMultisigTxParams({
      action: 'batch_claim_platform_revenue',
      revenueClaims: claims,
    });
    await sendPreparedContractTx(params, userStore.address);
    message.success('已提交多签提案，请由其他签名人审批');
    selectedKeys.value = [];
    await Promise.all([loadOverview(), loadRevenue()]);
  } catch (error) {
    message.error(txErrorMessage(error, '提交 batch claim 失败'));
  } finally {
    txLoading.value = false;
  }
};

const approveTx = async (record: MultisigTransactionItem) => {
  approvingId.value = record.id;
  try {
    const params = await fetchMultisigTxParams({
      action: 'approve',
      transactionId: record.id,
    });
    await sendPreparedContractTx(params, userStore.address);
    message.success('审批交易已提交；达到阈值后将自动执行');
    await Promise.all([loadOverview(), reloadHistory()]);
  } catch (error) {
    message.error(txErrorMessage(error, '审批失败'));
  } finally {
    approvingId.value = null;
  }
};

function mergeFailedClaims(items: PlatformRevenueHistoryItem[]) {
  const map = new Map<string, PlatformRevenueClaimRequest>();
  for (const item of items) {
    if (!item.projectAddress) continue;
    const current = map.get(item.projectAddress.toLowerCase()) || {
      project: item.projectAddress,
      claimFees: false,
      claimTaxes: false,
    };
    if (item.revenueType === 'fees') current.claimFees = true;
    if (item.revenueType === 'taxes') current.claimTaxes = true;
    map.set(item.projectAddress.toLowerCase(), current);
  }
  return [...map.values()].filter((item) => item.claimFees || item.claimTaxes);
}

const retryFailedClaims = async () => {
  retryLoading.value = true;
  try {
    const failed = await collectAllPages(
      (page, pageSize) =>
        fetchPlatformRevenueHistory({
          recordType: 'claim',
          success: 'false',
          page,
          pageSize,
        }),
      200,
    );
    const claims = mergeFailedClaims(failed).slice(0, MAX_BATCH_CLAIMS);
    if (!claims.length) {
      message.info('没有可重试的失败领取项');
      return;
    }

    Modal.confirm({
      title: `将重试 ${claims.length} 个项目的失败领取`,
      content: '后端会在新快照重新读取待领取值，不会重放旧 calldata。',
      onOk: async () => {
        try {
          const params = await fetchMultisigTxParams({
            action: 'batch_claim_platform_revenue',
            revenueClaims: claims,
          });
          await sendPreparedContractTx(params, userStore.address);
          message.success('失败项重试提案已提交');
          await Promise.all([loadOverview(), reloadHistory()]);
        } catch (error) {
          message.error(txErrorMessage(error, '提交重试提案失败'));
          return Promise.reject(error);
        }
      },
    });
  } catch (error) {
    message.error(txErrorMessage(error, '加载失败项失败'));
  } finally {
    retryLoading.value = false;
  }
};

onMounted(async () => {
  await Promise.all([loadOverview(), loadRevenue()]);
});
</script>
