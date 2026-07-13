<template>
  <a-layout-header
    :style="{
      background: token.colorBgContainer,
      borderBottom: `1px solid ${token.colorBorderSecondary}`,
    }"
  >
    <div class="flex items-center gap-2">
      <a-button type="text" shape="circle" @click="props.handleCollapse">
        <template #icon>
          <component
            :is="props.collapsed ? ArrowRightToLineIcon : ArrowLeftToLineIcon"
            class="mt-[2px] size-[18px]"
          />
        </template>
      </a-button>

      <a-breadcrumb>
        <a-breadcrumb-item
          v-for="(breadcrumb, index) in breadcrumbs"
          :key="index"
          :style="{ cursor: breadcrumb.clickable ? 'pointer' : null }"
          @click="breadcrumb.clickable && navigateTo(breadcrumb)"
        >
          <!-- <component :is="breadcrumb.icon" v-if="breadcrumb.icon" /> -->
          <span>{{ breadcrumb.name }}</span>
        </a-breadcrumb-item>
      </a-breadcrumb>
    </div>

    <Settings />
  </a-layout-header>
</template>

<script setup lang="ts">
import { theme } from 'ant-design-vue';
import { ArrowLeftToLineIcon, ArrowRightToLineIcon } from 'lucide-vue-next';
import { computed } from 'vue';
import {
  type RouteRecordNormalized,
  type RouteRecordRaw,
  useRoute,
  useRouter,
} from 'vue-router';

import Settings from './Settings.vue';

interface BreadcrumbItem {
  name: string;
  record: RouteRecordNormalized;
  clickable: boolean;
  visibleChildren: RouteRecordRaw[];
}

const { useToken } = theme;

const props = defineProps({
  handleCollapse: {
    type: Function,
    required: true,
  },
  collapsed: {
    type: Boolean,
    required: true,
  },
});

const route = useRoute();
const router = useRouter();
const { token } = useToken();

const breadcrumbs = computed((): BreadcrumbItem[] => {
  const matched = route.matched.filter((record) => record.meta?.title);

  return matched.map((record, index) => {
    const isLastItem = index === matched.length - 1;
    const visibleChildren = (record.children ?? []).filter(
      (child) => child.path && !child.meta?.hideInMenu,
    );

    return {
      name: record.meta.title as string,
      record,
      clickable: !isLastItem,
      visibleChildren,
    };
  });
});

const navigateTo = (breadcrumb: BreadcrumbItem) => {
  const { record, visibleChildren } = breadcrumb;

  if (visibleChildren.length > 0) {
    router.push(visibleChildren[0].path!);
    return;
  }

  if (record.name) {
    router.push({ name: record.name, params: route.params, query: route.query });
    return;
  }

  router.push(record.path);
};
</script>

<style scoped>
.ant-layout-header {
  @apply flex items-center justify-between px-[16px];
}
</style>
