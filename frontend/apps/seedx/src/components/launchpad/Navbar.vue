<template>
  <nav
    class="animate-fade-in fixed top-0 right-0 left-0 z-50 border-b border-[#1b291e] bg-[#070a08]/95 backdrop-blur-md transition-all duration-300"
    :class="[theme.navBg, theme.cardBorder]"
  >
    <!-- <div
      class="hidden h-7 items-center justify-between border-b border-[#111a13] px-8 font-mono text-[12px] tracking-wide text-[#a8b0aa] uppercase sm:flex"
    >
      <div class="flex items-center gap-8">
        <span class="flex items-center gap-2">
          <span class="h-1.5 w-1.5 rounded-full bg-[#53d39b]" />
          AVM NETWORK
        </span>
        <span>$2.84M</span>
        <span>24H VOLUME</span>
      </div>
      <span class="text-[#53d39b]">● ALL SYSTEMS OPERATIONAL</span>
    </div> -->
    <div class="seedx-shell">
      <div class="flex h-14 items-center justify-between gap-2 sm:h-[60px] sm:gap-4">
        <router-link to="/home" class="flex shrink-0 cursor-pointer items-center gap-3">
          <!-- <div
            class="relative flex items-center justify-center w-9 h-9 rounded-lg overflow-hidden border shadow-lg transition-all duration-300"
            :class="theme.isLight ? 'border-slate-200' : 'border-white/10'"
          >
            <img
              src="@/assets/images/avm_logo_1781490849236.jpg"
              alt="Logo"
              class="w-full h-full object-cover"
              referrerpolicy="no-referrer"
            />
          </div> -->
          <!-- <span class="grid h-7 w-7 rotate-45 grid-cols-2 gap-1">
            <span class="rounded-[1px] bg-[#b8ff47]" />
            <span class="rounded-[1px] bg-[#b8ff47]" />
            <span class="rounded-[1px] bg-[#b8ff47]" />
            <span class="rounded-[1px] bg-[#b8ff47]" />
          </span> -->
          <img src="/logo.png" alt="Logo" class="h-7 w-7" />
          <div class="flex items-center gap-4">
            <span
              class="text-lg font-semibold tracking-tight transition-colors sm:text-[25px]"
              :class="theme.isLight ? 'text-slate-900' : 'text-white'"
            >
              <span
                class="font-['Space_Grotesk'] font-semibold text-[#f5f7f2] transition-all duration-300"
              >
                SeedX
              </span>
            </span>
            <div
              class="hidden border-l border-[#2a3b2d] pl-4 font-mono text-[12px] tracking-widest text-[#667066] uppercase transition-colors duration-300 lg:block"
            >
            SeedX LAUNCHPAD
            </div>
          </div>
        </router-link>

        <div class="hidden h-full flex-1 items-center justify-center gap-9 md:flex">
          <router-link
            v-for="item in navItems"
            :id="`nav-${item.id}`"
            :key="item.path"
            :to="item.path"
            class="relative flex h-full items-center truncate border-0 px-0 text-[13px] font-semibold transition-all duration-300"
            :class="navLinkClass(item)"
          >
            {{ item.label }}
          </router-link>
        </div>

        <div class="flex shrink-0 items-center gap-1 font-mono sm:gap-3">
          <!-- <button
            type="button"
            class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[1px] p-0 text-[#92998f] transition-all hover:bg-[#101811] hover:text-[#b8ff47]"
            :class="
              theme.isLight
                ? 'text-slate-700 hover:bg-slate-100'
                : 'text-slate-400 hover:bg-white/5 hover:text-white'
            "
            :title="theme.isLight ? t('launchpad.theme.midnight') : t('launchpad.theme.daylight')"
            @click="handleToggleTheme"
          >
            <Moon v-if="theme.isLight" class="h-4 w-4" />
            <Sun v-else class="h-4 w-4" />
          </button> -->
          <button
            type="button"
            class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-[1px] px-0 text-[12px] font-medium text-[#92998f] transition-all hover:bg-[#101811] hover:text-[#b8ff47] sm:w-auto sm:px-2"
            :class="
              theme.isLight
                ? 'text-slate-700 hover:bg-slate-100'
                : 'text-slate-400 hover:bg-white/5 hover:text-white'
            "
            :title="isZh ? t('launchpad.locale.switchToEn') : t('launchpad.locale.switchToZh')"
            @click="toggleLocale"
          >
            <Languages class="h-4 w-4" />
            <span class="hidden sm:inline">{{ isZh ? t('launchpad.locale.enShort') : t('launchpad.locale.zhShort') }}</span>
          </button>

          <a-dropdown
            v-if="walletConnected"
            v-model:open="settingsOpen"
            placement="bottomRight"
            :trigger="['click']"
          >
            <template #overlay>
              <div
                class="w-[min(340px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border shadow-2xl sm:w-[380px]"
                :class="
                  theme.isLight
                    ? 'border-slate-200 bg-white'
                    : 'border-[#1b291e] bg-[#0b110d]'
                "
              >
                <div
                  class="border-b px-6 py-4"
                  :class="theme.isLight ? 'border-slate-100 bg-slate-50/80' : 'border-white/5'"
                >
                  <div class="mb-2 text-sm tracking-wide text-slate-400 uppercase">
                    {{ t('launchpad.wallet.connectedTitle') }}
                  </div>
                  <div class="flex items-start gap-2">
                    <div
                      class="min-w-0 flex-1 font-mono text-sm font-semibold break-all"
                      :class="theme.isLight ? 'text-slate-800' : 'text-slate-100'"
                    >
                      {{ store.formattedWallet }}
                    </div>
                    <button
                      type="button"
                      class="group shrink-0 rounded-md p-1 transition-colors"
                      :class="
                        theme.isLight
                          ? 'text-slate-400 hover:bg-slate-100 hover:text-slate-600'
                          : 'text-slate-500 hover:bg-white/5 hover:text-slate-300'
                      "
                      :title="t('launchpad.wallet.copyAddress')"
                      @click="handleCopyWallet"
                    >
                      <Check v-if="walletCopied" class="h-4 w-4 text-emerald-500" />
                      <Copy
                        v-else
                        class="h-4 w-4"
                        :class="
                          theme.isLight
                            ? 'text-slate-400 group-hover:text-slate-600'
                            : 'text-slate-500 group-hover:text-slate-300'
                        "
                      />
                    </button>
                  </div>
                </div>

                <div class="px-6 py-5 pb-4">
                  <div
                    class="min-w-0 rounded-xl border px-4 py-4"
                    :class="
                      theme.isLight
                        ? 'border-slate-100 bg-slate-50'
                        : 'border-white/5 bg-white/[0.03]'
                    "
                  >
                    <div class="mb-2 text-sm font-medium text-slate-400">
                      {{ store.stableTokenSymbol }}
                    </div>
                    <div
                      class="truncate font-mono text-base font-bold"
                      :class="theme.isLight ? 'text-emerald-600' : 'text-emerald-400'"
                      :title="`$${formattedUsdtBalance}`"
                    >
                      ${{ formattedUsdtBalance }}
                    </div>
                  </div>
                </div>

                <div class="space-y-1 px-3 pb-3">
                  <div
                    class="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-sm transition-colors"
                    :class="settingsRowClass"
                  >
                    <Award class="h-4 w-4 shrink-0" />
                    <span class="shrink-0">{{ t('launchpad.wallet.memberLevel') }}</span>
                    <span class="ml-auto min-w-0 truncate text-right text-sm">
                      <Loader2 v-if="memberInfoLoading" class="inline h-4 w-4 animate-spin" />
                      <template v-else>{{ memberLevelDisplay }}</template>
                    </span>
                  </div>
                  <div
                    class="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-sm transition-colors"
                    :class="settingsRowClass"
                  >
                    <Ticket class="h-4 w-4 shrink-0" />
                    <span class="shrink-0">{{ t('launchpad.wallet.inviteCode') }}</span>
                    <div class="ml-auto flex min-w-0 items-center justify-end gap-1.5">
                      <span class="text-right text-sm">
                        <Loader2 v-if="memberInfoLoading" class="inline h-4 w-4 animate-spin" />
                        <template v-else>{{ inviteCodeDisplay }}</template>
                      </span>
                      <button
                        v-if="!memberInfoLoading && inviteCodeValue"
                        type="button"
                        class="group shrink-0 rounded-md p-1 transition-colors"
                        :class="settingsRowClass"
                        :title="t('launchpad.wallet.copyInviteCode')"
                        @click.stop="handleCopyInviteCode"
                      >
                        <Check v-if="inviteCodeCopied" class="h-4 w-4 text-emerald-500" />
                        <Copy v-else class="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div
                    class="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-sm transition-colors"
                    :class="settingsRowClass"
                  >
                    <Users class="h-4 w-4 shrink-0" />
                    <span class="shrink-0">{{ t('launchpad.wallet.referrerAddress') }}</span>
                    <span class="ml-auto min-w-0 truncate text-right text-sm">
                      <Loader2 v-if="memberInfoLoading" class="inline h-4 w-4 animate-spin" />
                      <template v-else>{{ referrerAddressDisplay }}</template>
                    </span>
                  </div>
                  <div
                    class="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left text-sm transition-colors"
                    :class="settingsRowClass"
                  >
                    <Sparkles class="h-4 w-4 shrink-0" />
                    <span class="shrink-0">{{ t('launchpad.wallet.points') }}</span>
                    <span
                      class="ml-auto min-w-0 truncate text-right text-sm"
                      :title="effectivePointsExact"
                    >
                      <Loader2 v-if="memberInfoLoading" class="inline h-4 w-4 animate-spin" />
                      <template v-else>{{ effectivePointsDisplay }}</template>
                    </span>
                  </div>
                  <router-link
                    to="/rewards"
                    class="flex w-full cursor-pointer items-center gap-3 rounded-xl px-4 py-3.5 text-left text-sm transition-colors"
                    :class="settingsRowClass"
                    @click="settingsOpen = false"
                  >
                    <Trophy class="h-4 w-4 shrink-0" />
                    <span>{{ t('launchpad.wallet.viewRewards') }}</span>
                  </router-link>
                  <button
                    type="button"
                    class="flex w-full cursor-pointer items-center gap-3 rounded-xl px-4 py-3.5 text-left text-sm transition-colors"
                    :class="settingsRowClass"
                    @click="handleDisconnect"
                  >
                    <LogOut class="h-4 w-4 shrink-0" />
                    <span>{{ t('launchpad.wallet.disconnect') }}</span>
                  </button>
                </div>
              </div>
            </template>
            <div
              id="wallet-settings-trigger"
              class="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[1px] border border-[#b8ff47]/40 bg-[#f5f7f2] px-2 py-1.5 text-[#070a08] transition-all active:scale-[0.98] sm:gap-2 sm:px-4"
              :class="
                settingsOpen
                  ? theme.isLight
                    ? 'border-indigo-200 bg-indigo-50'
                    : 'border-sky-500/30 bg-sky-500/10'
                  : theme.isLight
                    ? 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/20 hover:bg-white/10'
              "
            >
              <Wallet class="h-4 w-4 shrink-0 opacity-70" />
              <span class="hidden max-w-[200px] truncate font-mono text-sm sm:inline">
                {{ store.formattedWallet }}
              </span>
              <Settings class="h-4 w-4 shrink-0 opacity-60" />
            </div>
          </a-dropdown>

          <button
            v-else
            id="wallet-trigger-connect"
            type="button"
            :disabled="walletConnecting"
            class="flex h-8 shrink-0 cursor-pointer items-center justify-center gap-3 rounded-[1px] border border-[#f5f7f2] bg-[#f5f7f2] px-2.5 py-1.5 text-xs font-semibold !text-[#070a08] transition-all hover:border-[#b8ff47] hover:bg-[#b8ff47] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:min-w-[180px] sm:px-5"
            @click="handleConnect"
          >
            <Loader2 v-if="walletConnecting" class="h-4 w-4 animate-spin" />
            <Wallet v-else class="h-4 w-4 !text-[#070a08]" />
            <span class="hidden !text-[#070a08] sm:inline">
              {{ t('launchpad.wallet.connect') }}
            </span>
          </button>

          <button
            type="button"
            class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg p-0 transition-all md:hidden"
            :class="
              theme.isLight
                ? 'text-slate-700 hover:bg-slate-100'
                : 'text-slate-400 hover:bg-white/5 hover:text-white'
            "
            @click="mobileMenuOpen = !mobileMenuOpen"
          >
            <X v-if="mobileMenuOpen" class="h-5 w-5" />
            <Menu v-else class="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="mobileMenuOpen"
      class="space-y-2 border-b px-4 pt-2 pb-4 transition-colors duration-300 md:hidden"
      :class="theme.isLight ? 'border-slate-200 bg-white' : 'border-white/10 bg-[#070A08]'"
    >
      <router-link
        v-for="item in navItems"
        :key="item.path"
        :to="item.path"
        class="block w-full rounded-lg px-4 py-2.5 text-left text-sm font-medium transition-all"
        :class="mobileNavClass(item)"
        @click="mobileMenuOpen = false"
      >
        {{ item.label }}
      </router-link>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import {
  Award,
  Check,
  Copy,
  Languages,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sparkles,
  Sun,
  Ticket,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';

import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useClipboard } from '@/hooks';
import { changeLocale } from '@/locales';
import { useLaunchpadStore } from '@/stores/launchpad';
import { formatPoints, levelName, normalizePointString } from '@/utils/points';
import { captureReferralFromLocation } from '@/utils/referral';

const { t, locale } = useI18n();
const route = useRoute();
const { theme, toggleTheme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();
const store = useLaunchpadStore();
const { walletConnected, walletBalance, walletConnecting, memberInfoLoading } = storeToRefs(store);

const settingsRowClass = computed(() =>
  theme.value.isLight ? 'text-slate-800 hover:bg-slate-100' : 'text-white hover:bg-white/5',
);

const emptyValueLabel = '-';

const memberLevelDisplay = computed(() => {
  const points = store.userPoints;
  if (points?.personalLevel) {
    return `${points.personalLevel} · ${levelName(points.personalLevel, points.personalLevelName, isZh.value)}`;
  }
  return store.memberProfile?.memberLevel || emptyValueLabel;
});
const effectivePointsDisplay = computed(() => {
  const points = store.userPoints;
  if (!points) return emptyValueLabel;
  return formatPoints(points.personalEffectivePoints ?? points.totalPoints);
});
const effectivePointsExact = computed(() => {
  const points = store.userPoints;
  if (!points) return '';
  return normalizePointString(points.personalEffectivePoints ?? points.totalPoints);
});
const inviteCodeValue = computed(
  () => store.memberProfile?.inviteCode || store.userPoints?.inviteCode || '',
);
const inviteCodeDisplay = computed(() => inviteCodeValue.value || emptyValueLabel);
const referrerAddressDisplay = computed(() => {
  const address = store.userPoints?.referrerAddress?.trim();
  if (!address) return emptyValueLabel;
  return formatAddress(address);
});

const formattedUsdtBalance = computed(() =>
  walletBalance.value.usdt.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }),
);

const mobileMenuOpen = ref(false);
const settingsOpen = ref(false);
const walletCopied = ref(false);
const inviteCodeCopied = ref(false);
const { copy } = useClipboard();

watch(settingsOpen, (open) => {
  if (open && walletConnected.value) {
    store.fetchMemberInfo();
  }
});

async function handleCopyWallet() {
  if (!store.walletAddress) return;
  await copy(store.walletAddress);
  walletCopied.value = true;
  setTimeout(() => {
    walletCopied.value = false;
  }, 2000);
}

async function handleCopyInviteCode() {
  if (!inviteCodeValue.value) return;
  await copy(inviteCodeValue.value);
  inviteCodeCopied.value = true;
  setTimeout(() => {
    inviteCodeCopied.value = false;
  }, 2000);
}

async function handleConnect() {
  try {
    captureReferralFromLocation();
    await store.connectWallet();
  } catch {
    // 错误已由 request 拦截器或钱包抛出
  }
}

function handleDisconnect() {
  store.disconnectWallet();
  settingsOpen.value = false;
}

function handleToggleTheme() {
  toggleTheme();
}

const navItems = computed(() => {
  const items = [
    { id: 'home', path: '/home', label: t('launchpad.nav.protocol') },
    { id: 'projects', path: '/projects', label: t('launchpad.nav.projects') },
    { id: 'create', path: '/create', label: t('launchpad.nav.launch') },
    { id: 'governance', path: '/governance', label: t('launchpad.nav.governance') },
    { id: 'dashboard', path: '/portfolio', label: t('launchpad.nav.dashboard') },
    { id: 'rewards', path: '/rewards', label: t('launchpad.nav.rewards') },
    // { id: 'admin', path: '/operations', label: t('launchpad.nav.operations') },
  ];

  if (store.publicConfig?.bridgeEnabled === true) {
    items.splice(5, 0, {
      id: 'bridge',
      path: '/bridge',
      label: t('launchpad.nav.bridge'),
    });
  }
  return items;
});

function isActive(item: { path: string; id: string }) {
  if (item.id === 'projects') {
    return route.path === '/projects' || route.path.startsWith('/project/');
  }
  return route.path === item.path || route.path.startsWith(`${item.path}/`);
}

function navLinkClass(item: { path: string; id: string }) {
  const active = isActive(item);
  if (active) {
    return 'text-[#f5f7f2] after:absolute after:right-0 after:bottom-0 after:left-0 after:h-[2px] after:bg-[#b8ff47]';
  }
  return 'text-[#92998f] hover:text-[#f5f7f2]';
}

function mobileNavClass(item: { path: string; id: string }) {
  const active = isActive(item);
  if (active) {
    return [
      theme.value.accentText,
      theme.value.isLight
        ? 'bg-indigo-50 border border-indigo-200'
        : 'bg-white/5 border border-white/10',
    ];
  }
  return theme.value.isLight
    ? 'text-slate-500 hover:text-slate-800'
    : 'text-slate-400 hover:text-white';
}

function toggleLocale() {
  changeLocale(locale.value.startsWith('zh') ? 'en-US' : 'zh-CN');
}
</script>
