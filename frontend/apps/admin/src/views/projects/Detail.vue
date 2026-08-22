<template>
  <div class="space-y-3">
    <a-spin :spinning="loading">
      <!-- <a-card title="项目详情">
        <template #extra>
          <a-button type="primary" @click="loadData">刷新</a-button>
        </template>

        <a-card v-if="operationalFlags.length" class="!mb-3" size="small" title="运营标记">
          <a-space wrap>
            <a-tag v-for="flag in operationalFlags" :key="flag" color="orange">{{ flag }}</a-tag>
          </a-space>
        </a-card>

        <a-card class="!mb-3" size="small" title="基本信息">
          <a-table
            :columns="kvColumns"
            :data-source="projectRows"
            :pagination="false"
            row-key="key"
            size="small"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.dataIndex === 'value'">
                <StatusTag v-if="record.statusType" :value="record.rawValue" :category="record.statusType" />
                <a v-else-if="record.isLink" @click="copy(record.rawValue)">{{ record.value }}</a>
                <span v-else>{{ record.value }}</span>
              </template>
            </template>
          </a-table>
        </a-card>

        <a-card v-if="metricsRows.length" class="!mb-3" size="small" title="项目指标">
          <a-table
            :columns="kvColumns"
            :data-source="metricsRows"
            :pagination="false"
            row-key="key"
            size="small"
          />
        </a-card>

        <a-card v-if="onChainRows.length" class="!mb-3" size="small" title="链上状态">
          <a-table
            :columns="kvColumns"
            :data-source="onChainRows"
            :pagination="false"
            row-key="key"
            size="small"
          />
        </a-card>

        <a-card v-if="indexingRows.length" class="!mb-3" size="small" title="索引状态">
          <a-table
            :columns="kvColumns"
            :data-source="indexingRows"
            :pagination="false"
            row-key="key"
            size="small"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.dataIndex === 'value'">
                <StatusTag v-if="record.statusType" :value="record.rawValue" :category="record.statusType" />
                <span v-else>{{ record.value }}</span>
              </template>
            </template>
          </a-table>
        </a-card>

        <a-card v-if="poolRows.length" class="!mb-3" size="small" title="池子信息">
          <a-table
            :columns="kvColumns"
            :data-source="poolRows"
            :pagination="false"
            row-key="key"
            size="small"
          />
        </a-card>

        <a-card v-if="governanceRows.length" class="!mb-3" size="small" title="治理概览">
          <a-table
            :columns="kvColumns"
            :data-source="governanceRows"
            :pagination="false"
            row-key="key"
            size="small"
          />
        </a-card>

        <a-card v-if="incomeSummaryRows.length" class="!mb-3" size="small" title="收入摘要">
          <a-table
            :columns="kvColumns"
            :data-source="incomeSummaryRows"
            :pagination="false"
            row-key="key"
            size="small"
          />
        </a-card>

        <a-card v-if="operationStatsRows.length" class="!mb-3" size="small" title="操作统计">
          <a-table
            :columns="kvColumns"
            :data-source="operationStatsRows"
            :pagination="false"
            row-key="key"
            size="small"
          />
        </a-card>

        <a-card v-if="feesRows.length" class="!mb-3" size="small" title="手续费配置">
          <a-table
            :columns="kvColumns"
            :data-source="feesRows"
            :pagination="false"
            row-key="key"
            size="small"
          />
        </a-card>
      </a-card> -->

      <a-card v-if="operationActionRows.length" class="!mt-3" title="操作分布">
        <a-table
          :columns="operationActionColumns"
          :data-source="operationActionRows"
          :pagination="tablePagination"
          row-key="action"
          :scroll="{ x: 600 }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'action'">
              <StatusTag :value="record.action" category="operationLedgerAction" />
            </template>
          </template>
        </a-table>
      </a-card>

      <a-card v-if="recentEvents.length" class="!mt-3" title="最近事件">
        <a-table
          :columns="eventColumns"
          :data-source="recentEvents"
          :pagination="tablePagination"
          :row-key="(record, index) => `${record.txHash}-${index}`"
          :scroll="{ x: 1400 }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'eventType'">
              <StatusTag :value="record.eventType" category="txType" />
            </template>
            <template v-else-if="column.dataIndex === 'priceSource'">
              <StatusTag :value="record.priceSource" category="priceSource" />
            </template>
            <template v-else-if="column.dataIndex === 'txHash'">
              <a @click="copy(record.txHash)">{{ formatLongText(record.txHash) }}</a>
            </template>
            <template v-else-if="column.dataIndex === 'actorAddress'">
              <a v-if="record.actorAddress" @click="copy(record.actorAddress)">
                {{ formatLongText(record.actorAddress) }}
              </a>
              <span v-else>-</span>
            </template>
            <template v-else-if="column.dataIndex === 'blockTime'">
              {{ formatTime(record.blockTime) }}
            </template>
            <template v-else-if="['amountStable', 'price'].includes(column.dataIndex as string)">
              {{ formatAmount(record[column.dataIndex as 'amountStable' | 'price']) }}
            </template>
            <template v-else-if="column.dataIndex === 'amountToken'">
              {{ formatDecimal(record.amountToken) }}
            </template>
          </template>
        </a-table>
      </a-card>

      <a-card v-if="governanceProposals.length" class="!mt-3" title="治理提案">
        <a-table
          :columns="proposalColumns"
          :data-source="governanceProposals"
          :pagination="tablePagination"
          :row-key="(record) => String(record.proposalId)"
          :scroll="{ x: 1600 }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'status'">
              <StatusTag :value="record.status" category="proposalStatus" />
            </template>
            <template v-else-if="column.dataIndex === 'proposerAddress'">
              <a @click="copy(record.proposerAddress)">
                {{ formatLongText(record.proposerAddress) }}
              </a>
            </template>
            <template v-else-if="column.dataIndex === 'createdAt'">
              {{ formatTime(record.createdAt) }}
            </template>
          </template>
        </a-table>
      </a-card>

      <a-card v-if="poolAnnouncements.length" class="!mt-3" title="毕业公告">
        <a-table
          :columns="announcementColumns"
          :data-source="poolAnnouncements"
          :pagination="tablePagination"
          :row-key="(record) => String(record.id)"
          :scroll="{ x: 1400 }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'status'">
              <StatusTag :value="record.status" category="graduationStatus" />
            </template>
            <template
              v-else-if="
                ['announceTime', 'executeTime', 'createdAt'].includes(column.dataIndex as string)
              "
            >
              {{
                formatTime(record[column.dataIndex as 'announceTime' | 'executeTime' | 'createdAt'])
              }}
            </template>
            <template v-else-if="['graduationPrice', 'rCashMigrated'].includes(column.dataIndex as string)">
              {{ formatAmount(record[column.dataIndex as 'graduationPrice' | 'rCashMigrated']) }}
            </template>
          </template>
        </a-table>
      </a-card>

      <!-- <a-card v-if="poolEvents.length" class="!mt-3" title="池子事件">
        <a-table
          :columns="eventColumns"
          :data-source="poolEvents"
          :pagination="tablePagination"
          :row-key="(record, index) => `pool-${record.txHash}-${index}`"
          :scroll="{ x: 1400 }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'eventType'">
              <StatusTag :value="record.eventType" category="txType" />
            </template>
            <template v-else-if="column.dataIndex === 'priceSource'">
              <StatusTag :value="record.priceSource" category="priceSource" />
            </template>
            <template v-else-if="column.dataIndex === 'txHash'">
              <a @click="copy(record.txHash)">{{ formatLongText(record.txHash) }}</a>
            </template>
            <template v-else-if="column.dataIndex === 'actorAddress'">
              <a v-if="record.actorAddress" @click="copy(record.actorAddress)">
                {{ formatLongText(record.actorAddress) }}
              </a>
              <span v-else>-</span>
            </template>
            <template v-else-if="column.dataIndex === 'blockTime'">
              {{ formatTime(record.blockTime) }}
            </template>
            <template v-else-if="['amountStable', 'price'].includes(column.dataIndex as string)">
              {{ formatAmount(record[column.dataIndex as 'amountStable' | 'price']) }}
            </template>
            <template v-else-if="column.dataIndex === 'amountToken'">
              {{ formatDecimal(record.amountToken) }}
            </template>
          </template>
        </a-table>
      </a-card> -->

      <a-card v-if="data.feeIncomeLedger.length" class="!mt-3" title="费用收入账本">
        <a-table
          :columns="feeIncomeColumns"
          :data-source="data.feeIncomeLedger"
          :pagination="tablePagination"
          :row-key="(record) => String(record.id)"
          :scroll="{ x: 1600 }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'incomeType'">
              <StatusTag :value="record.incomeType" category="incomeType" />
            </template>
            <template v-else-if="column.dataIndex === 'source'">
              <StatusTag :value="record.source" category="ledgerSource" />
            </template>
            <template v-else-if="column.dataIndex === 'projectAddress'">
              <a @click="copy(record.projectAddress)">
                {{ formatLongText(record.projectAddress) }}
              </a>
            </template>
            <template v-else-if="column.dataIndex === 'recipientAddress'">
              <a @click="copy(record.recipientAddress)">
                {{ formatLongText(record.recipientAddress) }}
              </a>
            </template>
            <template v-else-if="column.dataIndex === 'amount'">
              {{ formatAmount(record.amount) }}
            </template>
            <template v-else-if="['blockTime', 'createdAt'].includes(column.dataIndex as string)">
              {{ formatTime(record[column.dataIndex as 'blockTime' | 'createdAt']) }}
            </template>
          </template>
        </a-table>
      </a-card>

      <a-card v-if="data.operationLedger.length" class="!mt-3" title="操作账本">
        <a-table
          :columns="operationLedgerColumns"
          :data-source="data.operationLedger"
          :pagination="tablePagination"
          :row-key="(record) => String(record.id)"
          :scroll="{ x: 1800 }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'status'">
              <StatusTag :value="record.status" category="ledgerStatus" />
            </template>
            <template v-else-if="column.dataIndex === 'action'">
              <StatusTag :value="record.action" category="operationLedgerAction" />
            </template>
            <template v-else-if="column.dataIndex === 'actorRole'">
              <StatusTag :value="record.actorRole" category="actorRole" />
            </template>
            <template v-else-if="column.dataIndex === 'source'">
              <StatusTag :value="record.source" category="ledgerSource" />
            </template>
            <template v-else-if="column.dataIndex === 'actorAddress'">
              <a @click="copy(record.actorAddress)">{{ formatLongText(record.actorAddress) }}</a>
            </template>
            <template v-else-if="column.dataIndex === 'projectAddress'">
              <a @click="copy(record.projectAddress)">
                {{ formatLongText(record.projectAddress) }}
              </a>
            </template>
            <template v-else-if="column.dataIndex === 'amount'">
              {{ formatAmount(record.amount) }}
            </template>
            <template v-else-if="['blockTime', 'createdAt'].includes(column.dataIndex as string)">
              {{ formatTime(record[column.dataIndex as 'blockTime' | 'createdAt']) }}
            </template>
          </template>
        </a-table>
      </a-card>

      <a-card v-if="incomeRecords.length" class="!mt-3" title="收入记录">
        <a-table
          :columns="incomeRecordColumns"
          :data-source="incomeRecords"
          :pagination="tablePagination"
          :row-key="(record) => String(record.id ?? record.incomeId)"
          :scroll="{ x: 1400 }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'source'">
              <StatusTag :value="record.source" category="ledgerSource" />
            </template>
            <template v-else-if="column.dataIndex === 'incomeId'">
              <a v-if="record.incomeId" @click="copy(record.incomeId)">
                {{ formatLongText(record.incomeId) }}
              </a>
              <span v-else>-</span>
            </template>
            <template v-else-if="column.dataIndex === 'projectAddress'">
              <a @click="copy(record.projectAddress)">
                {{ formatLongText(record.projectAddress) }}
              </a>
            </template>
            <template v-else-if="column.dataIndex === 'txHash'">
              <a v-if="record.txHash" @click="copy(record.txHash)">
                {{ formatLongText(record.txHash) }}
              </a>
              <span v-else>-</span>
            </template>
            <template v-else-if="column.dataIndex === 'amount'">
              {{ formatAmount(record.amount) }}
            </template>
            <template v-else-if="['blockTime', 'createdAt'].includes(column.dataIndex as string)">
              {{ formatTime(record[column.dataIndex as 'blockTime' | 'createdAt']) }}
            </template>
          </template>
        </a-table>
      </a-card>

      <!-- <a-card v-if="data.auditLogs.length" class="!mt-3" title="审计日志">
        <a-table
          :columns="auditColumns"
          :data-source="data.auditLogs"
          :pagination="tablePagination"
          :row-key="(record) => String(record.id)"
          :scroll="{ x: 1600 }"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'actionType'">
              <StatusTag :value="record.actionType" category="adminActionType" />
            </template>
            <template v-else-if="column.dataIndex === 'targetType'">
              <StatusTag :value="record.targetType" category="targetType" />
            </template>
            <template v-else-if="column.dataIndex === 'actorAddress'">
              <a @click="copy(record.actorAddress)">{{ formatLongText(record.actorAddress) }}</a>
            </template>
            <template v-else-if="column.dataIndex === 'txHash'">
              <a v-if="record.txHash" @click="copy(record.txHash)">
                {{ formatLongText(record.txHash) }}
              </a>
              <span v-else>-</span>
            </template>
            <template v-else-if="column.dataIndex === 'createdAt'">
              {{ formatTime(record.createdAt) }}
            </template>
          </template>
        </a-table>
      </a-card> -->
    </a-spin>
  </div>
</template>

<script setup lang="ts">
import dayjs from 'dayjs';
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { fetchProjectFull } from '../../api';
import StatusTag from '../../components/StatusTag.vue';
import { useClipboard } from '../../hooks';
import type { ProjectFullData } from '../../types/admin';
import { formatAmount, formatDecimal, MONEY_DATA_INDEXES } from '../../utils';

type KvRow = {
  key: string;
  label: string;
  value: string;
  rawValue?: unknown;
  statusType?: string;
  isLink?: boolean;
};

type RuntimeData = {
  project?: Record<string, unknown>;
  indexing?: Record<string, unknown>;
  pool?: Record<string, unknown>;
  governance?: Record<string, unknown>;
  incomeSummary?: Record<string, unknown>;
  operationStats?: Record<string, unknown>;
  recentEvents?: Record<string, unknown>[];
};

const route = useRoute();
const address = route.params.address as string;

const emptyData = (): ProjectFullData => ({
  runtime: {},
  klineHealth: {},
  reconcile: {},
  fees: {},
  feeIncomeLedger: [],
  operationLedger: [],
  incomeRecords: [],
  auditLogs: [],
  operationalFlags: [],
});

const data = ref<ProjectFullData>(emptyData());
const loading = ref(false);
const { copy } = useClipboard();

const tablePagination = {
  pageSize: 10,
  showTotal: (total: number) => `共 ${total} 条`,
};

const kvColumns = [
  { title: '字段', dataIndex: 'label', width: 220 },
  { title: '值', dataIndex: 'value' },
];

const eventColumns = [
  { title: '事件类型', dataIndex: 'eventType', width: 140 },
  { title: '摘要', dataIndex: 'summary', width: 240, ellipsis: true },
  { title: '稳定币数量', dataIndex: 'amountStable', width: 140 },
  { title: '代币数量', dataIndex: 'amountToken', width: 140 },
  { title: '价格', dataIndex: 'price', width: 120 },
  // { title: '价格来源', dataIndex: 'priceSource', width: 120 },
  { title: '操作人', dataIndex: 'actorAddress', width: 180 },
  { title: '交易哈希', dataIndex: 'txHash', width: 180 },
  // { title: '区块', dataIndex: 'blockNumber', width: 120 },
  { title: '时间', dataIndex: 'blockTime', width: 180 },
];

const proposalColumns = [
  { title: '提案 ID', dataIndex: 'proposalId', width: 100 },
  { title: '提案人', dataIndex: 'proposerAddress', width: 180 },
  { title: '参数', dataIndex: 'paramLabel', width: 160, ellipsis: true },
  { title: '变更摘要', dataIndex: 'changeSummary', width: 220, ellipsis: true },
  { title: '旧值', dataIndex: 'oldValueDisplay', width: 140 },
  { title: '新值', dataIndex: 'newValueDisplay', width: 140 },
  { title: '赞成票', dataIndex: 'forVotesDisplay', width: 120 },
  { title: '反对票', dataIndex: 'againstVotesDisplay', width: 120 },
  { title: '状态', dataIndex: 'status', width: 120 },
  { title: '创建时间', dataIndex: 'createdAt', width: 180 },
];

const announcementColumns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '状态', dataIndex: 'status', width: 120 },
  { title: '公告时间', dataIndex: 'announceTime', width: 180 },
  { title: '执行时间', dataIndex: 'executeTime', width: 180 },
  { title: '毕业价格', dataIndex: 'graduationPrice', width: 140 },
  { title: '迁移现金', dataIndex: 'rCashMigrated', width: 140 },
  { title: '公告交易哈希', dataIndex: 'announceTxHash', width: 180, ellipsis: true },
  { title: '执行交易哈希', dataIndex: 'executeTxHash', width: 180, ellipsis: true },
];

const operationActionColumns = [
  { title: '操作类型', dataIndex: 'action', width: 240 },
  { title: '次数', dataIndex: 'count', width: 120 },
];

const feeIncomeColumns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '项目', dataIndex: 'projectAddress', width: 180 },
  { title: '收款人', dataIndex: 'recipientAddress', width: 180 },
  { title: '类型', dataIndex: 'incomeType', width: 120 },
  { title: '代币', dataIndex: 'tokenSymbol', width: 100 },
  { title: '金额', dataIndex: 'amount', width: 140 },
  { title: '来源', dataIndex: 'source', width: 120 },
  { title: '来源交易哈希', dataIndex: 'sourceTxHash', width: 180, ellipsis: true },
  // { title: '区块时间', dataIndex: 'blockTime', width: 180 },
  { title: '创建时间', dataIndex: 'createdAt', width: 180 },
];

const operationLedgerColumns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '操作人', dataIndex: 'actorAddress', width: 180 },
  // { title: '角色', dataIndex: 'actorRole', width: 120 },
  { title: '操作类型', dataIndex: 'action', width: 140 },
  { title: '项目', dataIndex: 'projectAddress', width: 180 },
  { title: '金额', dataIndex: 'amount', width: 140 },
  { title: '代币', dataIndex: 'tokenSymbol', width: 100 },
  { title: '状态', dataIndex: 'status', width: 100 },
  { title: '来源', dataIndex: 'source', width: 120 },
  // { title: '区块时间', dataIndex: 'blockTime', width: 180 },
  { title: '创建时间', dataIndex: 'createdAt', width: 180 },
];

const incomeRecordColumns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  // { title: 'Income ID', dataIndex: 'incomeId', width: 180 },
  { title: '项目', dataIndex: 'projectAddress', width: 180 },
  { title: '金额', dataIndex: 'amount', width: 140 },
  { title: '来源', dataIndex: 'source', width: 120 },
  { title: '交易哈希', dataIndex: 'txHash', width: 180 },
  // { title: '区块时间', dataIndex: 'blockTime', width: 180 },
  { title: '创建时间', dataIndex: 'createdAt', width: 180 },
];

const auditColumns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '操作人', dataIndex: 'actorAddress', width: 180 },
  { title: '类型', dataIndex: 'actionType', width: 140 },
  { title: '目标类型', dataIndex: 'targetType', width: 120 },
  { title: '目标 ID', dataIndex: 'targetId', width: 160, ellipsis: true },
  // { title: '原因', dataIndex: 'reason', width: 180, ellipsis: true },
  { title: '交易哈希', dataIndex: 'txHash', width: 180, isLongText: true },
  { title: '时间', dataIndex: 'createdAt', width: 180 },
];

const FIELD_LABELS: Record<string, string> = {
  projectAddress: '项目地址',
  tokenName: 'Token 名称',
  tokenSymbol: 'Token 符号',
  issuerAddress: '发行方地址',
  scaleTier: '规模档位',
  state: '状态',
  description: '描述',
  platformPayoutAddr: '平台收款地址',
  platformPayout: '平台收款地址',
  altTokenAddress: '替代 Token 地址',
  altTokenPerNode: '每节点替代 Token',
  nodeCount: '节点总数',
  nodeSold: '已售节点',
  nodePriceStable: '节点价格',
  maxNodesPerAddress: '单地址节点上限',
  buyFeeRate: '买入费率',
  sellFeeRate: '卖出费率',
  profitTaxRate: '利润税率',
  minSingleBuyStable: '最小单笔买入',
  nodeVestingCliffDuration: '节点释放 Cliff(秒)',
  nodeVestingTotalDuration: '节点释放总周期(秒)',
  nodeRaiseTarget: '固定节点募集目标',
  curveFinalized: '曲线已 finalize',
  curvePointCount: '曲线点数',
  curveProductionTable: '生产曲线表',
  curveX1: '曲线 x1 锚点',
  curveX2: '曲线 x2 shoulder 锚点',
  curveReferenceSupply: '曲线 S_ref（5×F_open）',
  curveReferencePrice: 'S_ref 价格',
  shoulderTotalSupply: 'shoulder 锚点供给 x2',
  shoulderAdditionalStable: '到 x2 所需新增资金',
  referenceTotalSupply: 'S_ref 锚点供给',
  referenceAdditionalStable: '到 S_ref 所需新增资金',
  twoXTotalSupply: '兼容旧字段：shoulder 供给',
  twoXAdditionalStable: '兼容旧字段：到 x2 所需资金',
  tenXTotalSupply: '兼容旧字段：S_ref 供给',
  tenXAdditionalStable: '兼容旧字段：到 S_ref 所需资金',
  openingTotalSupply: '开盘总供给',
  stableTokenDecimals: '稳定币精度',
  nodeTargetStable: '节点募资目标',
  nodeTokenUnit: '单节点 Token 数量',
  createdAt: '创建时间',
  logoUrl: 'Logo',
  website: '网站',
  twitter: 'Twitter',
  telegram: 'Telegram',
  currentPrice: '当前价格',
  floorPrice: '底价',
  supplyTotal: '总供应量',
  supplyUserTotal: '用户供应量',
  supplyNode: '节点供应量',
  supplyPledged: '质押供应量',
  floorPool: '底价池',
  marketPool: '市场池',
  reserveCash: '储备现金',
  circulatingMarketCap: '流通市值',
  fdv: 'FDV',
  nodeProgressPct: '节点进度',
  availableReserve: '可用储备',
  redeemableValue: '可赎回价值',
  floorCoverageRatio: '底价覆盖率',
  maxSafeFloor: '最大安全底价',
  isFloorSolvent: '底价偿付',
  lastUpdatedAt: '指标更新时间',
  chainId: 'Chain ID',
  status: '状态',
  blockNumber: '区块高度',
  projectState: '项目状态',
  curveSupply: '曲线供应量',
  ratchetThreshold: '棘轮阈值',
  tradingStartedAt: '交易开始时间',
  volume30d: '30 日成交量',
  graduationAnnounceTime: '毕业公告时间',
  graduatedPoolId: '毕业池 ID',
  graduationAdapter: '毕业适配器',
  graduationHookOrLock: '毕业 Hook/Lock',
  graduationExecuteAt: '毕业执行时间',
  graduationNotice: '毕业通知',
  lpNodeBps: 'LP 节点 BPS',
  lpCreatorBps: 'LP 创建者 BPS',
  lpPlatformBps: 'LP 平台 BPS',
  graduatedAt: '毕业时间',
  dataSource: '数据来源',
  lastEventBlock: '最后事件区块',
  lastEventAt: '最后事件时间',
  lastSnapshotBlock: '最后快照区块',
  lastSnapshotAt: '最后快照时间',
  metricsBlock: '指标区块',
  metricsUpdatedAt: '指标更新时间',
  projectCheckpoint: '项目检查点',
  platformCheckpoint: '平台检查点',
  eventsIndexed: '已索引事件数',
  unappliedEventLag: '未应用事件延迟',
  snapshotLag: '快照延迟',
  checkpointLag: '检查点延迟',
  needsReconcile: '需要对账',
  recommendedAction: '建议操作',
  proposalCount: '提案总数',
  activeCount: '活跃提案',
  executedCount: '已执行提案',
  currentUser: '当前用户',
  currentUserCanPropose: '可发起提案',
  currentUserVotingPower: '当前投票权',
  currentUserVotingPowerDisplay: '当前投票权（展示）',
  totalVotingPower: '总投票权',
  totalVotingPowerDisplay: '总投票权（展示）',
  nextProposalId: '下一提案 ID',
  canProposeReason: '不可提案原因',
  actorAddress: '操作人',
  totalFeePaid: '总手续费',
  totalTaxPaid: '总税费',
  totalClaimedFees: '已领取手续费',
  totalClaimedTaxes: '已领取税费',
  totalPlatformIncome: '平台总收入',
  totalOperations: '总操作数',
  latestAt: '最近操作时间',
  buyFeeRatePpm: '买入费率 PPM',
  sellFeeRatePpm: '卖出费率 PPM',
  profitTaxRatePpm: '利润税率 PPM',
  feeFloorBps: '手续费 Floor BPS',
  feeNodeBps: '手续费 Node BPS',
  feeIssuerBps: '手续费 Issuer BPS',
  feePlatformBps: '手续费 Platform BPS',
  taxFloorBps: '税费 Floor BPS',
  taxNodeBps: '税费 Node BPS',
  taxIssuerBps: '税费 Issuer BPS',
  taxPlatformBps: '税费 Platform BPS',
  lpFeeNodeBps: 'LP 手续费 Node BPS',
  lpFeeCreatorBps: 'LP 手续费 Creator BPS',
  lpFeePlatformBps: 'LP 手续费 Platform BPS',
  snapshotBlock: '快照区块',
};

const TIME_FIELDS = new Set([
  'createdAt',
  'updatedAt',
  'lastActiveAt',
  'blockTime',
  'lastEventAt',
  'lastSnapshotAt',
  'metricsUpdatedAt',
  'latestAt',
  'lastUpdatedAt',
  'executedAt',
  'announceTime',
  'executeTime',
  'graduatedAt',
  'tradingStartedAt',
  'graduationAnnounceTime',
  'graduationExecuteAt',
]);

const AMOUNT_FIELDS = new Set([
  'currentPrice',
  'floorPrice',
  'supplyTotal',
  'supplyUserTotal',
  'supplyNode',
  'supplyPledged',
  'floorPool',
  'marketPool',
  'reserveCash',
  'circulatingMarketCap',
  'fdv',
  'nodeProgressPct',
  'availableReserve',
  'redeemableValue',
  'floorCoverageRatio',
  'maxSafeFloor',
  'nodePriceStable',
  'buyFeeRate',
  'sellFeeRate',
  'profitTaxRate',
  'minSingleBuyStable',
  'curveSupply',
  'ratchetThreshold',
  'volume30d',
  'totalFeePaid',
  'totalTaxPaid',
  'totalClaimedFees',
  'totalClaimedTaxes',
  'totalPlatformIncome',
  'currentUserVotingPower',
  'totalVotingPower',
]);

const ADDRESS_FIELDS = new Set([
  'projectAddress',
  'issuerAddress',
  'platformPayoutAddr',
  'platformPayout',
  'altTokenAddress',
  'currentUser',
  'actorAddress',
  'graduatedPoolId',
  'graduationAdapter',
  'graduationHookOrLock',
]);

const STATUS_FIELDS: Record<string, string> = {
  state: 'projectState',
  status: 'generic',
  projectState: 'projectState',
};

const formatTime = (value?: string) => (value ? dayjs(value).format('YYYY-MM-DD HH:mm:ss') : '-');

const formatLongText = (text?: string) => {
  if (!text) return '-';
  if (text.length <= 20) return text;
  return `${text.slice(0, 8)}.....${text.slice(-8)}`;
};

const formatFieldValue = (key: string, value: unknown): string => {
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (TIME_FIELDS.has(key) && typeof value === 'string') return formatTime(value);
  if (MONEY_DATA_INDEXES.has(key)) return formatAmount(value as string);
  if (AMOUNT_FIELDS.has(key)) return formatDecimal(value as string);
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return String(value);
};

const toKvRows = (source?: Record<string, unknown> | null, excludeKeys: string[] = []): KvRow[] => {
  if (!source) return [];

  return Object.entries(source)
    .filter(
      ([key, value]) => !excludeKeys.includes(key) && value !== null && typeof value !== 'object',
    )
    .map(([key, value]) => ({
      key,
      label: FIELD_LABELS[key] ?? key,
      value: formatFieldValue(key, value),
      rawValue: value,
      statusType: STATUS_FIELDS[key],
      isLink: ADDRESS_FIELDS.has(key) && typeof value === 'string' && value.length > 20,
    }));
};

const runtime = computed(() => data.value.runtime as RuntimeData);
const operationalFlags = computed(() => data.value.operationalFlags ?? []);
const incomeRecords = computed(() => data.value.incomeRecords ?? []);

const projectRows = computed(() =>
  toKvRows(runtime.value.project, ['metrics', 'onChainState', 'userPosition', 'scaleTierSnapshot']),
);
const metricsRows = computed(() =>
  toKvRows(runtime.value.project?.metrics as Record<string, unknown> | undefined),
);
const onChainRows = computed(() =>
  toKvRows(runtime.value.project?.onChainState as Record<string, unknown> | undefined),
);
const indexingRows = computed(() => toKvRows(runtime.value.indexing));
const poolRows = computed(() =>
  toKvRows(runtime.value.pool, ['recentAnnouncements', 'recentPoolEvents']),
);
const governanceRows = computed(() => toKvRows(runtime.value.governance, ['proposals']));
const incomeSummaryRows = computed(() => toKvRows(runtime.value.incomeSummary));
const operationStatsRows = computed(() => toKvRows(runtime.value.operationStats, ['byAction']));
const feesRows = computed(() => toKvRows(data.value.fees));

const recentEvents = computed(() => runtime.value.recentEvents ?? []);
const governanceProposals = computed(
  () => (runtime.value.governance?.proposals as Record<string, unknown>[] | undefined) ?? [],
);
const poolAnnouncements = computed(
  () => (runtime.value.pool?.recentAnnouncements as Record<string, unknown>[] | undefined) ?? [],
);
const poolEvents = computed(
  () => (runtime.value.pool?.recentPoolEvents as Record<string, unknown>[] | undefined) ?? [],
);
const operationActionRows = computed(() => {
  const byAction = runtime.value.operationStats?.byAction as Record<string, number> | undefined;
  if (!byAction) return [];

  return Object.entries(byAction).map(([action, count]) => ({ action, count }));
});

const loadData = async () => {
  loading.value = true;

  try {
    data.value = await fetchProjectFull(address);
  } finally {
    loading.value = false;
  }
};

onMounted(loadData);
</script>
