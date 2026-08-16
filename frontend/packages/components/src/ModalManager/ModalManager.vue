<template>
  <Teleport to="body">
    <component
      :is="item.component"
      v-for="item in modals"
      :key="item.name"
      v-bind="item.props"
      :ref="(el) => setModalRef(el)"
    />
  </Teleport>
</template>

<script setup lang="ts">
import { markRaw, nextTick, ref } from 'vue';

const modals = ref([]);

const setModalRef = (el) => {
  if (!el) {
    return;
  }

  nextTick(() => {
    if (typeof el.show === 'function') {
      el.show();
    } else {
      el.show = true;
    }
  });
};

const showModal = (component, props = {}) => {
  const componentName = component.__name;

  modals.value.push({
    name: componentName,
    component: markRaw(component),
    props: {
      ...props,
      // Ant Design Vue
      afterClose: () => {
        modals.value = modals.value.filter(({ name }) => name !== componentName);
      },
      // Vant
      onClosed: () => {
        modals.value = modals.value.filter(({ name }) => name !== componentName);
      },
    },
  });
};

defineExpose({ showModal });
</script>
