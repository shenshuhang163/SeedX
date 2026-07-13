<template>
  <a-modal
    v-model:open="show"
    :title="isEdit ? '编辑配置' : '新增配置'"
    :confirm-loading="loading"
    @ok="handleOk"
  >
    <a-form ref="formRef" :model="form" :rules="rules" layout="vertical">
      <a-form-item label="配置 Key" name="configKey">
        <a-input
          v-model:value="form.configKey"
          :disabled="isEdit"
          placeholder="例如 points.scale_tier_multiplier.<scaleTierId>"
        />
      </a-form-item>
      <a-form-item label="配置值 (JSON)" name="configValueJson">
        <a-textarea
          v-model:value="form.configValueJson"
          :rows="8"
          placeholder='例如 {"multiplier":"1.5"}'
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
  </a-modal>
</template>

<script setup lang="ts">
import type { FormInstance, Rule } from 'ant-design-vue';
import { message } from 'ant-design-vue';
import dayjs, { type Dayjs } from 'dayjs';
import { computed, ref, useTemplateRef } from 'vue';

import { upsertConfig } from '../../api';
import { useUserStore } from '../../stores';

const props = defineProps<{ record?: Record<string, unknown> }>();
const emit = defineEmits(['success']);

const userStore = useUserStore();
const show = ref(false);
const loading = ref(false);
const formRef = useTemplateRef<FormInstance>('formRef');
const isEdit = computed(() => !!props.record?.configKey);

const form = ref({
  configKey: '',
  configValueJson: '{\n  \n}',
  effectiveAt: undefined as Dayjs | undefined,
});

const rules: Record<string, Rule[]> = {
  configKey: [{ required: true, message: '请输入配置 Key' }],
  configValueJson: [
    { required: true, message: '请输入配置值' },
    {
      validator: async (_rule, value: string) => {
        try {
          JSON.parse(value);
          return Promise.resolve();
        } catch {
          return Promise.reject('请输入合法的 JSON');
        }
      },
    },
  ],
};

const toConfigValueJson = (value: unknown) => {
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value || '{\n  \n}';
    }
  }

  if (value != null) {
    return JSON.stringify(value, null, 2);
  }

  return '{\n  \n}';
};

const resetForm = () => {
  form.value = {
    configKey: (props.record?.configKey as string) || '',
    configValueJson: toConfigValueJson(props.record?.configValueJson),
    effectiveAt: props.record?.effectiveAt ? dayjs(props.record.effectiveAt as string) : undefined,
  };
  formRef.value?.clearValidate();
};

const handleOk = async () => {
  try {
    await formRef.value?.validate();
  } catch {
    return;
  }

  loading.value = true;

  try {
    await upsertConfig({
      configKey: form.value.configKey.trim(),
      configValueJson: JSON.stringify(JSON.parse(form.value.configValueJson)),
      effectiveAt: form.value.effectiveAt?.toISOString(),
      createdBy: userStore.address,
    });
    show.value = false;
    message.success('保存成功');
    emit('success');
  } finally {
    loading.value = false;
  }
};

defineExpose({
  show: () => {
    resetForm();
    show.value = true;
  },
});
</script>
