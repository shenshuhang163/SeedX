<template>
  <pre class="json-block">{{ formatted }}</pre>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  value: unknown;
}>();

const formatted = computed(() => {
  if (props.value == null) {
    return '-';
  }

  if (typeof props.value === 'string') {
    try {
      return JSON.stringify(JSON.parse(props.value), null, 2);
    } catch {
      return props.value;
    }
  }

  return JSON.stringify(props.value, null, 2);
});
</script>

<style scoped>
.json-block {
  max-height: 480px;
  overflow: auto;
  border-radius: 8px;
  background: var(--colorFillQuaternary);
  padding: 12px;
  font-size: 12px;
  line-height: 1.4;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
