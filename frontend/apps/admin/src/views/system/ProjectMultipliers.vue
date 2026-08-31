<template>
  <div class="space-y-3">
    <a-card class="!mb-3">
      <a-form class="basic-table-form" layout="inline" :model="searchParams" @finish="handleSearch">
        <a-form-item label="关键词">
          <a-input
            v-model:value="searchParams.keyword"
            allow-clear
            placeholder="地址 / 名称 / 符号"
          />
        </a-form-item>
        <a-form-item label="项目地址">
          <a-input
            v-model:value="searchParams.projectAddress"
            allow-clear
            placeholder="精确地址"
          />
        </a-form-item>
        <a-form-item label="状态">
          <a-select
            v-model:value="searchParams.state"
            allow-clear
            placeholder="全部"
          >
            <a-select-option v-for="item in projectStateOptions" :key="item.value" :value="item.value">
              {{ item.label }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <!-- <a-form-item label="档位">
          <a-input
            v-model:value="searchParams.scaleTier"
            allow-clear
            placeholder="bytes32 tier id"
            style="width: 180px"
          />
        </a-form-item> -->
        <a-form-item label="单独配置">
          <a-select
            v-model:value="searchParams.configuredOnly"
            allow-clear
            placeholder="全部"
          >
            <a-select-option :value="true">仅已配置</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit">搜索</a-button>
          <a-button class="ml-2" @click="handleReset">重置</a-button>
        </a-form-item>
      </a-form>
    </a-card>

    <a-card title="项目积分倍率">
      <template #extra>
        <span class="text-gray-500">默认倍率 ×{{ defaultMultiplier }}</span>
      </template>
      <a-alert
        class="!mb-3"
        type="info"
        show-icon
        message="生效优先级：项目倍率 > Scale Tier 倍率 > 默认 1。修改只影响生效时间之后的新积分。"
      />
      <a-table v-bind="tableProps">
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'scheduledMultiplier'">
            <template v-if="record.scheduledMultiplier">
              ×{{ record.scheduledMultiplier }}
              <div v-if="record.scheduledEffectiveAt" class="text-xs text-gray-400">
                {{ formatTime(record.scheduledEffectiveAt) }}
              </div>
            </template>
            <span v-else>-</span>
          </template>
          <template v-else-if="column.dataIndex === 'effectiveMultiplier'">
            ×{{ record.effectiveMultiplier || '-' }}
          </template>
          <template v-else-if="column.dataIndex === 'projectMultiplier'">
            {{ record.projectMultiplier || '-' }}
          </template>
          <template v-else-if="column.dataIndex === 'scaleTierMultiplier'">
            {{ record.scaleTierMultiplier || '-' }}
          </template>
          <template v-else-if="column.dataIndex === 'actions'">
            <a-button type="link" :disabled="!record.canModify" @click="openModal(record)">
              修改
            </a-button>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import dayjs from 'dayjs';
import { ref } from 'vue';

import { fetchProjectMultipliers } from '../../api';
import { useModal, useOffsetTable } from '../../hooks';
import type { AdminProjectPointMultiplierItem } from '../../types/admin';

import ProjectMultiplierModal from './ProjectMultiplierModal.vue';

const { showModal } = useModal();
const defaultMultiplier = ref('1');

const projectStateOptions = [
  { value: 'upcoming', label: '未开始' },
  { value: 'node_sale', label: '节点销售' },
  { value: 'trading', label: '曲线交易' },
  { value: 'curve_trading', label: '曲线交易' },
  { value: 'graduating', label: '毕业中' },
  { value: 'graduated', label: '已毕业' },
  { value: 'launch_failed', label: '发售失败' },
];

const columns = [
  { title: '项目地址', dataIndex: 'projectAddress', width: 200, isLongText: true, fixed: 'left' },
  { title: '项目名称', dataIndex: 'tokenName', width: 200 },
  { title: '项目简称', dataIndex: 'tokenSymbol', width: 120 },
  { title: '状态', dataIndex: 'state', width: 110, statusType: 'projectState' },
  // { title: '档位', dataIndex: 'scaleTier', width: 160, isLongText: true },
  { title: '有效倍率', dataIndex: 'effectiveMultiplier', width: 100 },
  { title: '来源', dataIndex: 'effectiveSource', width: 120, statusType: 'effectiveSource' },
  { title: '项目倍率', dataIndex: 'projectMultiplier', width: 100 },
  { title: '档位倍率', dataIndex: 'scaleTierMultiplier', width: 100 },
  { title: '待生效', dataIndex: 'scheduledMultiplier', width: 160 },
  { title: '当前版本', dataIndex: 'currentVersion', width: 90 },
  { title: '生效时间', dataIndex: 'effectiveAt', width: 170 },
  { title: '更新人', dataIndex: 'updatedBy', width: 200, isLongText: true },
  { title: '操作', dataIndex: 'actions', fixed: 'right', width: 90 },
];

const { tableProps, searchParams, handleSearch, handleReset, fetchList } = useOffsetTable({
  columns,
  rowKey: 'projectAddress',
  defaultPageSize: 30,
  defaultSearchParams: {
    keyword: undefined,
    projectAddress: undefined,
    state: undefined,
    scaleTier: undefined,
    configuredOnly: undefined as boolean | undefined,
  },
  api: async (params) => {
    const res = await fetchProjectMultipliers(
      params as {
        keyword?: string;
        projectAddress?: string;
        state?: string;
        scaleTier?: string;
        configuredOnly?: boolean;
        page?: number;
        pageSize?: number;
      },
    );
    defaultMultiplier.value = res.defaultMultiplier || '1';
    return res;
  },
});

const formatTime = (value: string) => dayjs(value).format('YYYY-MM-DD HH:mm:ss');

const openModal = (record: AdminProjectPointMultiplierItem) => {
  showModal(ProjectMultiplierModal, {
    projectAddress: record.projectAddress,
    onSuccess: fetchList,
  });
};
</script>
