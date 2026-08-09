<template>
  <div
    class="launchpad-layout relative min-h-screen overflow-x-hidden font-sans transition-all duration-500"
    :class="[
      theme.bgColor,
      theme.textColor,
      theme.isLight
        ? 'selection:bg-indigo-200 selection:text-slate-900'
        : 'selection:bg-[#7cf7c3] selection:text-slate-900',
    ]"
  >
    <Navbar />

    <main class="seedx-shell relative z-10 pt-[108px] pb-20 transition-all duration-300">
      <router-view />
    </main>

    <!-- <MessageWidget /> -->

    <footer class="mt-20 border-t border-[#1b291e] pt-14 pb-8" :class="theme.footerText">
      <div class="seedx-shell grid gap-12 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div>
          <router-link to="/home" class="inline-flex items-center gap-3 text-[#f5f7f2]">
            <!-- <span
              class="flex h-7 w-7 items-center justify-center rounded-full bg-[#b8ff47] font-mono text-[12px] font-bold text-[#070a08]"
            >
              SX
            </span> -->
            <img src="/logo.png" alt="SeedX" class="h-8 w-8" />
            <span class="font-['Space_Grotesk'] text-xl font-semibold">SeedX</span>
          </router-link>
          <!-- <p class="mt-5 max-w-sm text-xs leading-6 text-[#667066]">
            {{ t('launchpad.footer.tagline') }}
          </p> -->
        </div>
        <div class="space-y-3 text-[13px]">
          <router-link
            class="block font-mono text-[12px] text-[#92998f] uppercase hover:text-[#b8ff47]"
            to="/home"
          >
            {{ t('launchpad.footer.protocol') }}
          </router-link>
          <router-link class="block hover:text-[#b8ff47]" to="/projects">
            {{ t('launchpad.nav.projects') }}
          </router-link>
          <router-link class="block hover:text-[#b8ff47]" to="/create">
            {{ t('launchpad.nav.launch') }}
          </router-link>
        </div>
        <div class="space-y-3 text-xs">
          <router-link
            class="block font-mono text-[12px] text-[#92998f] uppercase hover:text-[#b8ff47]"
            to="/bridge"
          >
            {{ t('launchpad.footer.ecosystem') }}
          </router-link>
          <router-link class="block hover:text-[#b8ff47]" to="/governance">
            {{ t('launchpad.nav.governance') }}
          </router-link>
          <router-link class="block hover:text-[#b8ff47]" to="/portfolio">
            {{ t('launchpad.nav.dashboard') }}
          </router-link>
        </div>
        <!-- <div class="space-y-3 text-xs">
          <div class="font-mono text-[12px] text-[#92998f] uppercase">
            {{ t('launchpad.footer.support') }}
          </div>
          <span class="block">{{ t('launchpad.footer.riskDisclosure') }}</span>
          <span class="block">{{ t('launchpad.footer.securityCenter') }}</span>
        </div> -->
      </div>
      <!-- <div
        class="seedx-shell mt-12 flex flex-col gap-2 border-t border-[#111a13] pt-6 font-mono text-[12px] uppercase md:flex-row md:justify-between"
      >
        <span>{{ t('launchpad.footer.copyright') }}</span>
        <span>{{ t('launchpad.footer.builtOn') }}</span>
      </div> -->
    </footer>
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue';
import { useI18n } from 'vue-i18n';

import MessageWidget from '@/components/launchpad/MessageWidget.vue';
import Navbar from '@/components/launchpad/Navbar.vue';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const store = useLaunchpadStore();

onMounted(() => {
  store.init();
});
</script>
