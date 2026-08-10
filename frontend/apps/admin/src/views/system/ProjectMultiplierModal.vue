<template>
  <a-modal
    v-model:open="show"
    title="修改项目积分倍率"
    :confirm-loading="loading"
    :ok-button-props="{ disabled: detailLoading || (detail && !detail.canModify) }"
    @ok="handleOk"
  >
    <a-spin :spinning="detailLoading">
      <!-- <a-alert
        class="!mb-4"
        type="info"
        show-icon
        message="仅影响生效时间之后新产生的 Buy / PledgeCreated 积分，不会重算历史流水、等级和团队奖励。"
      /> -->

      <a-descriptions v-if="detail" :column="1" size="small" class="!mb-4" bordered>
        <a-descriptions-item label="项目">
          {{ detail.tokenName || '-' }} ({{ detail.tokenSymbol || '-' }})
        </a-descriptions-item>
        <a-descriptions-item label="项目地址">
          {{ detail.projectAddress }}
        </a-descriptions-item>
        <a-descriptions-item label="当前有效倍率">
          ×{{ detail.effectiveMultiplier || '-' }}
          <StatusTag class="!ml-2" :value="detail.effectiveSource" category="effectiveSource" />
        </a-descriptions-item>
        <a-descriptions-item label="项目倍率">
          {{ detail.projectMultiplier || '未配置' }}
        </a-descriptions-item>
        <a-descriptions-item label="档位倍率">
          {{ detail.scaleTierMultiplier || '-' }}
        </a-descriptions-item>
        <a-descriptions-item label="默认倍率">
          {{ detail.defaultMultiplier || '1' }}
        </a-descriptions-item>
        <a-descriptions-item v-if="detail.scheduledMultiplier" label="待生效">
          ×{{ detail.scheduledMultiplier }}
          <span v-if="detail.scheduledEffectiveAt" class="ml-2 text-gray-500">
            {{ formatTime(detail.scheduledEffectiveAt) }}
          </span>
        </a-descriptions-item>
      </a-descriptions>

      <a-form ref="formRef" :model="form" :rules="rules" layout="vertical">
        <a-form-item label="新倍率" name="multiplier">
          <a-input
            v-model:value="form.multiplier"
            placeholder="例如 1.5，须大于 0"
            allow-clear
          />
        </a-form-item>
        <a-form-item label="生效时间" name="effectiveAt">
          <a-date-picker
            v-model:value="form.effectiveAt"
            show-time
            allow-clear
            class="w-full"
            placeholder="不填则立即生效"
          />
        </a-form-item>
      </a-form>
    </a-spin>
  </a-modal>
</template>

<script setup lang="ts">
import type { FormInstance } from 'ant-design-vue';
import { message } from 'ant-design-vue';
import dayjs, { type Dayjs } from 'dayjs';
import { ref, useTemplateRef } from 'vue';

import { fetchProjectMultiplier, upsertProjectMultiplier } from '../../api';
import StatusTag from '../../components/StatusTag.vue';
import type { AdminProjectPointMultiplierItem } from '../../types/admin';

const props = defineProps<{
  projectAddress: string;
}>();
const emit = defineEmits(['success']);

const show = ref(false);
const loading = ref(false);
const detailLoading = ref(false);
const detail = ref<AdminProjectPointMultiplierItem | null>(null);
const formRef = useTemplateRef<FormInstance>('formRef');

const form = ref({
  multiplier: '',
  effectiveAt: undefined as Dayjs | undefined,
});

const rules = {
  multiplier: [
    { required: true, message: '请输入倍率' },
    {
      validator: async (_rule: unknown, value: string) => {
        const trimmed = String(value || '').trim();
        if (!trimmed) {
          return Promise.reject('请输入倍率');
        }
        if (!/^\d+(\.\d{1,18})?$/.test(trimmed)) {
          return Promise.reject('倍率须为大于 0 的数字，最多 18 位小数');
        }
        if (Number(trimmed) <= 0) {
          return Promise.reject('倍率必须大于 0');
        }
        return Promise.resolve();
      },
    },
  ],
};

const formatTime = (value: string) => dayjs(value).format('YYYY-MM-DD HH:mm:ss');

const loadDetail = async () => {
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await fetchProjectMultiplier(props.projectAddress);
    form.value = {
      multiplier: detail.value.projectMultiplier || detail.value.effectiveMultiplier || '',
      effectiveAt: undefined,
    };
  } finally {
    detailLoading.value = false;
  }
};

const handleOk = async () => {
  if (detail.value && !detail.value.canModify) {
    message.warning('当前项目不允许修改倍率');
    return;
  }

  try {
    await formRef.value?.validate();
  } catch {
    return;
  }

  loading.value = true;
  try {
    await upsertProjectMultiplier(props.projectAddress, {
      multiplier: form.value.multiplier.trim(),
      effectiveAt: form.value.effectiveAt?.toISOString(),
    });
    show.value = false;
    message.success('保存成功');
    emit('success');
  } finally {
    loading.value = false;
  }
};

defineExpose({
  show: async () => {
    form.value = { multiplier: '', effectiveAt: undefined };
    formRef.value?.clearValidate();
    show.value = true;
    await loadDetail();
  },
});
</script>
