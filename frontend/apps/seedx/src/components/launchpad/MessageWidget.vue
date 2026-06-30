<template>
  <div class="fixed right-6 bottom-6 z-[45]">
    <button
      id="messages-floating-trigger"
      class="text-slate-350 relative flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-[#111827] shadow-xl transition-all hover:scale-105 hover:border-white/20 hover:text-white"
      @click="showMsgBox = !showMsgBox"
    >
      <MessageSquare class="h-5 w-5" />
      <span
        v-if="unreadCount > 0"
        class="absolute -top-1 -right-1 flex h-5 w-5 scale-90 items-center justify-center rounded-full bg-red-500 font-mono text-[12px] font-bold text-white"
      >
        {{ unreadCount }}
      </span>
    </button>

    <div
      v-if="showMsgBox"
      class="absolute right-0 bottom-16 w-80 space-y-4 rounded-2xl border border-white/10 bg-[#090d16]/95 p-5 text-left shadow-2xl backdrop-blur-md sm:w-96"
    >
      <div class="flex items-center justify-between border-b border-white/5 pb-2">
        <span class="font-mono text-xs font-bold tracking-wider text-sky-400 uppercase">
          {{ t('launchpad.notif.title') }}
        </span>
        <button
          class="rounded bg-white/5 p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          @click="showMsgBox = false"
        >
          <X class="h-3.5 w-3.5" />
        </button>
      </div>

      <div class="max-h-[280px] space-y-3 overflow-y-auto pr-1">
        <div
          v-for="msg in localizedMessages"
          :key="msg.id"
          class="cursor-pointer rounded-xl border p-3 text-left font-sans text-xs transition-all"
          :class="
            msg.unread
              ? 'border-sky-500/20 bg-sky-500/[0.03] shadow-md'
              : 'border-white/5 bg-white/[0.01] opacity-80'
          "
          @click="handleMarkRead(msg.id)"
        >
          <div class="mb-1 flex items-center justify-between font-mono text-[12px] text-slate-500">
            <span class="tracking-widest uppercase">
              {{
                msg.category === 'project'
                  ? t('launchpad.nav.projects')
                  : t('launchpad.nav.governance')
              }}
            </span>
            <span>{{ msg.time }}</span>
          </div>
          <h5 class="mb-0.5 font-bold text-white">{{ msg.title }}</h5>
          <p class="text-[12px] leading-relaxed text-slate-400">{{ msg.content }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { MessageSquare, X } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadStore } from '@/stores/launchpad';

const { t } = useI18n();
const { localizeMessage } = useLaunchpadLocalize();
const store = useLaunchpadStore();
const { messages } = storeToRefs(store);

const showMsgBox = ref(false);

const unreadCount = computed(() => messages.value.filter((m) => m.unread).length);

const localizedMessages = computed(() => messages.value.map((m) => localizeMessage(m)));

function handleMarkRead(id: string) {
  store.markMessageRead(id);
}
</script>
