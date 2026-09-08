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
          <div class="mt-5 flex flex-nowrap items-center gap-4">
            <a
              v-for="item in socialLinks"
              :key="item.labelKey"
              :href="item.href"
              :target="item.external ? '_blank' : undefined"
              :rel="item.external ? 'noopener noreferrer' : undefined"
              class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#b8ff47]/40 bg-[#b8ff47]/10 text-[#b8ff47] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#b8ff47] hover:bg-[#b8ff47] hover:text-[#070a08] hover:shadow-[0_8px_20px_rgba(184,255,71,0.25)]"
              :aria-label="t(item.labelKey)"
            >
              <component :is="item.icon" class="h-4 w-4" />
            </a>
          </div>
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
import { BookOpen, Mail } from 'lucide-vue-next';
import { type FunctionalComponent, h, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';

import Navbar from '@/components/launchpad/Navbar.vue';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';

const TelegramIcon: FunctionalComponent = () =>
  h('svg', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' }, [
    h('path', {
      d: 'M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z',
    }),
  ]);

const XIcon: FunctionalComponent = () =>
  h('svg', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' }, [
    h('path', {
      d: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.727-8.835L1.254 2.25H8.08l4.253 5.622L18.244 2.25zm-1.161 17.52h1.833L7.084 4.126H5.117z',
    }),
  ]);

const socialLinks = [
  {
    href: 'https://t.me/SeedXHQ',
    icon: TelegramIcon,
    labelKey: 'launchpad.footer.telegram',
    external: true,
  },
  {
    href: 'https://x.com/SeedXHQ',
    icon: XIcon,
    labelKey: 'launchpad.footer.twitter',
    external: true,
  },
  {
    href: 'https://docs.seedx.cc/',
    icon: BookOpen,
    labelKey: 'launchpad.footer.whitepaper',
    external: true,
  },
  {
    href: 'mailto:Support@seedx.cc',
    icon: Mail,
    labelKey: 'launchpad.footer.email',
    external: false,
  },
];

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const store = useLaunchpadStore();

onMounted(() => {
  store.init();
});
</script>
