<template>
  <div
    class="space-y-4 rounded-2xl border p-6 text-left transition-all duration-300"
    :class="[theme.cardBg, theme.cardBorder]"
  >
    <div class="flex items-start justify-between gap-4">
      <div>
        <h3
          class="flex items-center gap-2 font-mono text-sm font-semibold tracking-wider uppercase transition-colors"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          <Users class="h-4 w-4 text-sky-400" />
          <span>{{ t('launchpad.portfolio.referralTitle') }}</span>
        </h3>
        <!-- <p class="mt-1 text-[12px] text-slate-400">
          {{ t('launchpad.portfolio.referralDesc') }}
        </p> -->
      </div>
      <Loader2 v-if="memberInfoLoading" class="h-4 w-4 shrink-0 animate-spin text-slate-400" />
    </div>

    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div
        v-for="item in infoItems"
        :key="item.label"
        class="rounded-xl border p-4 transition-all duration-300"
        :class="theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'"
      >
        <div class="mb-2 flex items-center gap-2 text-[12px] text-slate-400 uppercase">
          <component :is="item.icon" class="h-3.5 w-3.5 shrink-0" />
          <span>{{ item.label }}</span>
        </div>
        <div
          class="text-sm font-medium break-all transition-colors"
          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
        >
          {{ item.value }}
        </div>
      </div>
    </div>

    <div
      class="rounded-xl border p-4 transition-all duration-300"
      :class="theme.isLight ? 'border-slate-200 bg-slate-100/50' : 'border-white/5 bg-[#070A08]'"
    >
      <!-- <div class="mb-2 text-sm text-slate-400 uppercase">
        {{ t('launchpad.portfolio.shareLink') }}
      </div> -->
      <div class="flex items-center gap-2">
        <div
          class="min-w-0 flex-1 break-all font-mono text-xs leading-relaxed"
          :class="theme.isLight ? 'text-slate-700' : 'text-slate-300'"
        >
          {{ shareLink }}
        </div>
        <button
          type="button"
          class="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-3 py-2 font-mono text-xs transition-all"
          :class="[theme.activeBtnBg, theme.activeBtnText]"
          @click="handleCopyShareLink"
        >
          <Check v-if="shareLinkCopied" class="h-3.5 w-3.5" />
          <Link2 v-else class="h-3.5 w-3.5" />
          <span>{{ shareLinkCopied ? t('common.copied') : t('launchpad.portfolio.copyShareLink') }}</span>
        </button>
      </div>
    </div>

    <div
      v-if="showBindForm"
      class="space-y-3 rounded-xl border p-4 transition-all duration-300"
      :class="theme.isLight ? 'border-sky-200 bg-sky-50/60' : 'border-sky-500/20 bg-sky-500/5'"
    >
      <div>
        <div
          class="font-mono text-sm font-semibold tracking-wide uppercase"
          :class="theme.isLight ? 'text-slate-800' : 'text-white'"
        >
          {{ t('launchpad.portfolio.bindReferrerTitle') }}
        </div>
        <p class="!mt-2 text-[13px] text-slate-400">
          {{ bindHint }}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <input
          v-model="bindInput"
          type="text"
          class="min-w-0 flex-1 rounded-xl border px-4 py-3 font-mono text-sm outline-none transition-all"
          :class="
            theme.isLight
              ? 'border-slate-200 bg-white text-slate-800 placeholder:text-slate-400 focus:border-sky-400'
              : 'border-white/10 bg-[#070A08] text-white placeholder:text-slate-500 focus:border-sky-500/40'
          "
          :placeholder="t('launchpad.portfolio.bindReferrerPlaceholder')"
          :disabled="binding"
        />
        <button
          type="button"
          class="flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 font-mono text-xs transition-all disabled:cursor-not-allowed disabled:opacity-50"
          :class="[theme.activeBtnBg, theme.activeBtnText]"
          :disabled="binding || !bindInput.trim()"
          @click="handleBindReferrer"
        >
          <Loader2 v-if="binding" class="h-3.5 w-3.5 animate-spin" />
          <UserPlus v-else class="h-3.5 w-3.5" />
          <span>{{ binding ? t('launchpad.portfolio.binding') : t('launchpad.portfolio.bindReferrer') }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import { message } from 'ant-design-vue';
import {
  Check,
  Gift,
  Link2,
  Loader2,
  Ticket,
  UserPlus,
  Users,
} from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useClipboard } from '@/hooks';
import { useLaunchpadStore } from '@/stores/launchpad';
import { formatPoints } from '@/utils/points';
import { buildInviteShareLink, loadPendingReferral } from '@/utils/referral';

const emit = defineEmits<{ bound: [] }>();

const { t } = useI18n();
const { theme } = useLaunchpadTheme();
const { isZh } = useLaunchpadLocalize();
const store = useLaunchpadStore();
const { memberInfoLoading } = storeToRefs(store);
const { copy } = useClipboard();

const emptyValueLabel = '-';
const bindInput = ref('');
const binding = ref(false);
const shareLinkCopied = ref(false);

const inviteCodeValue = computed(
  () => store.memberProfile?.inviteCode || store.userPoints?.inviteCode || '',
);
const inviteCodeDisplay = computed(
  () => inviteCodeValue.value || emptyValueLabel,
);
const referrerAddressDisplay = computed(() => {
  const address = store.userPoints?.referrerAddress?.trim();
  if (!address) return emptyValueLabel;
  return formatAddress(address);
});
const hasReferrer = computed(() => !!store.userPoints?.referrerAddress?.trim());
const showBindForm = computed(() => !hasReferrer.value);
const shareLink = computed(() =>
  buildInviteShareLink(inviteCodeValue.value, store.walletAddress || undefined),
);

const bindHint = computed(() => {
  const pending = loadPendingReferral();
  if (pending?.inviteCode) {
    return isZh.value
      ? `检测到邀请参数，可确认绑定邀请码 ${pending.inviteCode}`
      : `Invite detected. You can bind invite code ${pending.inviteCode}.`;
  }
  if (pending?.referrerAddress) {
    return isZh.value
      ? `检测到推荐地址，可确认绑定 ${formatAddress(pending.referrerAddress)}`
      : `Referrer detected. You can bind ${formatAddress(pending.referrerAddress)}.`;
  }
  return t('launchpad.portfolio.bindReferrerHint');
});

const infoItems = computed(() => [
  {
    label: t('launchpad.wallet.inviteCode'),
    value: inviteCodeDisplay.value,
    icon: Ticket,
  },
  {
    label: t('launchpad.wallet.referrerAddress'),
    value: referrerAddressDisplay.value,
    icon: Users,
  },
  {
    label: t('launchpad.points.summary.directCount'),
    value: String(store.userPoints?.directReferralCount ?? 0),
    icon: UserPlus,
  },
  {
    label: t('launchpad.points.summary.referralReward'),
    value: formatPoints(
      store.userPoints?.directReferralRewardTotal ?? store.userPoints?.referralRewardTotal,
    ),
    icon: Gift,
  },
]);

function prefillBindInput() {
  const pending = loadPendingReferral();
  if (pending?.inviteCode) {
    bindInput.value = pending.inviteCode;
    return;
  }
  if (pending?.referrerAddress) {
    bindInput.value = pending.referrerAddress;
  }
}

async function handleCopyShareLink() {
  if (!inviteCodeValue.value && !store.walletAddress) {
    message.warning(
      isZh.value ? '邀请信息尚未加载完成' : 'Invite info is not ready yet',
    );
    return;
  }

  await copy(shareLink.value);
  shareLinkCopied.value = true;
  message.success(t('common.copied'));
  setTimeout(() => {
    shareLinkCopied.value = false;
  }, 2000);
}

async function handleBindReferrer() {
  const raw = bindInput.value.trim();
  if (!raw) return;

  const payload = raw.startsWith('0x')
    ? { referrerAddress: raw }
    : { inviteCode: raw };

  binding.value = true;
  try {
    await store.bindReferrer(payload);
    bindInput.value = '';
    message.success(t('launchpad.portfolio.bindReferrerSuccess'));
    emit('bound');
  } catch (error: any) {
    message.error(error?.message || t('launchpad.portfolio.bindReferrerFailed'));
  } finally {
    binding.value = false;
  }
}

onMounted(async () => {
  prefillBindInput();
  if (store.walletConnected) {
    await store.fetchMemberInfo();
  }
});

watch(
  () => store.walletConnected,
  async (connected) => {
    if (connected) {
      prefillBindInput();
      await store.fetchMemberInfo();
    }
  },
);
</script>
