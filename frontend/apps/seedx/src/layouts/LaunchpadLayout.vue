<template>
  <div
    class="relative min-h-screen overflow-x-hidden pb-16 font-sans transition-all duration-500"
    :class="[
      theme.bgColor,
      theme.textColor,
      theme.isLight
        ? 'selection:bg-indigo-200 selection:text-slate-900'
        : 'selection:bg-[#7cf7c3] selection:text-slate-900',
    ]"
  >
    <div
      class="pointer-events-none absolute top-0 right-1/4 -z-10 h-[500px] w-[500px] rounded-full blur-[140px] transition-all duration-1000"
      :class="theme.glow1"
    />
    <div
      class="pointer-events-none absolute bottom-1/4 left-10 -z-10 h-[600px] w-[600px] rounded-full blur-[140px] transition-all duration-1000"
      :class="theme.glow2"
    />

    <Navbar />

    <main
      class="relative z-10 mx-auto max-w-7xl px-4 pt-24 pb-12 transition-all duration-300 sm:px-6 lg:px-8"
    >
      <router-view />
    </main>

    <!-- <MessageWidget /> -->

    <footer
      class="mx-auto mt-24 max-w-7xl space-y-3 border-t pt-8 pb-12 text-center font-mono text-[12px]"
      :class="[theme.isLight ? 'border-slate-200' : 'border-white/5', theme.footerText]"
    >
      <div>
        {{
          isZh
            ? 'AVM 去中心化资产发射架构标准 • 概念展第三版'
            : 'AVM Decentered Launch Architecture Standard • Scheme 3 Showcase'
        }}
      </div>
      <div class="text-slate-500">
        {{
          isZh
            ? '动态强制执行准备金刚底承兑。模拟沙箱测试环境。'
            : 'Autonomous reserve parameters enforced dynamically. Simulated sandbox environment.'
        }}
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue';

import MessageWidget from '@/components/launchpad/MessageWidget.vue';
import Navbar from '@/components/launchpad/Navbar.vue';
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';

const { theme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();
const store = useLaunchpadStore();

onMounted(() => {
  store.init();
});
</script>
