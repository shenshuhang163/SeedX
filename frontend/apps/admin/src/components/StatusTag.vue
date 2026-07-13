<template>
  <a-tag v-if="meta.label !== '-'" :color="meta.color">{{ meta.label }}</a-tag>
  <span v-else>-</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { resolveStatusMeta, type StatusCategory } from '../enums/statusLabels';

const props = defineProps<{
  value: unknown;
  category?: StatusCategory | string;
}>();

const meta = computed(() => resolveStatusMeta(props.value, props.category as StatusCategory));
</script>
