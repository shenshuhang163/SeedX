<template>
  <div class="animate-fade-in space-y-8 py-2 text-left font-sans">
    <div class="space-y-2 border-b border-white/5 pb-4 text-left">
      <h2 class="flex items-center gap-2 text-3xl font-semibold tracking-tight text-white">
        <Activity class="h-8 w-8 text-[#7cf7c3]" />
        <span>{{ t('launchpad.operations.title') }}</span>
      </h2>
      <p class="max-w-2xl text-sm text-slate-400">
        {{ t('launchpad.operations.desc') }}
      </p>
    </div>

    <div class="grid grid-cols-2 gap-4 md:grid-cols-5">
      <div
        v-for="stamp in healthStamps"
        :key="stamp.label"
        class="space-y-1 rounded-xl border border-emerald-500/20 bg-slate-950/40 p-4 text-center"
        :class="stamp.colSpan"
      >
        <CheckCircle2 class="mx-auto h-5 w-5 text-emerald-400" />
        <div class="font-mono text-[12px] tracking-wider text-slate-400 uppercase">
          {{ stamp.label }}
        </div>
        <div class="font-mono text-xs font-bold" :class="stamp.valueClass">{{ stamp.value }}</div>
      </div>
    </div>

    <div class="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
      <div class="space-y-6 lg:col-span-7">
        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div class="space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-6">
            <div class="flex items-center gap-2 text-white">
              <Server class="h-5 w-5 text-sky-400" />
              <h3 class="font-mono text-sm font-semibold tracking-wider uppercase">
                {{ t('launchpad.operations.guardTitle') }}
              </h3>
            </div>
            <p class="text-[12px] leading-relaxed text-slate-400">
              {{ t('launchpad.operations.guardDesc') }}
            </p>
            <div class="border-t border-white/5 pt-2">
              <label
                class="flex cursor-pointer items-center gap-2.5 font-mono text-xs text-slate-300 select-none"
              >
                <input
                  v-model="skipGraylist"
                  type="checkbox"
                  class="checked:bg-sky-450 h-4 w-4 cursor-pointer rounded border border-white/15 bg-slate-950 text-sky-400 focus:ring-0"
                />
                <span>{{ t('launchpad.operations.skipGraylist') }}</span>
              </label>
            </div>
          </div>

          <div
            class="flex flex-col justify-between space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-6"
          >
            <div>
              <div class="flex items-center gap-2 text-white">
                <Radio class="h-5 w-5 animate-pulse text-emerald-400" />
                <h3 class="font-mono text-sm font-semibold tracking-wider uppercase">
                  {{ t('launchpad.operations.rpcTitle') }}
                </h3>
              </div>
              <p class="mt-2 text-[12px] leading-relaxed text-slate-400">
                {{ t('launchpad.operations.rpcDesc') }}
              </p>
            </div>
            <div
              class="flex items-center justify-between border-t border-white/5 pt-3 font-mono text-xs"
            >
              <div>
                <span class="text-[12px] text-slate-500 uppercase">
                  {{ t('launchpad.operations.pingLatency') }}
                </span>
                <div class="text-lg font-bold text-emerald-300">{{ pingSpeed }} ms</div>
              </div>
              <button
                type="button"
                :disabled="measuringPing"
                class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3.5 py-2 font-mono text-xs font-bold text-emerald-400 transition-all hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                @click="executePingAction"
              >
                <RefreshCw v-if="measuringPing" class="h-3.5 w-3.5 animate-spin" />
                <Play v-else class="h-3 w-3" />
                <span>{{ t('launchpad.operations.probe') }}</span>
              </button>
            </div>
          </div>

          <div
            class="flex flex-col justify-between space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-6"
          >
            <div>
              <div class="flex items-center gap-2 text-white">
                <Cpu class="h-5 w-5 text-amber-300" />
                <h3 class="font-mono text-sm font-semibold tracking-wider uppercase">
                  {{ t('launchpad.operations.indexTitle') }}
                </h3>
              </div>
              <p class="mt-2 text-[12px] leading-relaxed text-slate-400">
                {{ t('launchpad.operations.indexDesc') }}
              </p>
            </div>
            <div
              class="flex items-center justify-between border-t border-white/5 pt-3 font-mono text-xs"
            >
              <div>
                <span class="text-[12px] text-slate-500 uppercase">
                  {{ t('launchpad.operations.indexHeight') }}
                </span>
                <div class="text-sm font-bold text-white">
                  {{ systemStatus.blockHeight.toLocaleString() }}
                </div>
              </div>
              <button
                type="button"
                :disabled="rebuildingIndex"
                class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-550/10 px-3.5 py-2 font-mono text-xs font-bold text-amber-300 transition-all hover:bg-amber-550/20 disabled:cursor-not-allowed disabled:opacity-50"
                @click="executeIndexAction"
              >
                <RefreshCw v-if="rebuildingIndex" class="h-3.5 w-3.5 animate-spin" />
                <Play v-else class="h-3 w-3" />
                <span>{{ t('launchpad.operations.sweep') }}</span>
              </button>
            </div>
          </div>

          <div
            class="flex flex-col justify-between space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-6"
          >
            <div>
              <div class="flex items-center gap-2 text-white">
                <ShieldAlert class="h-5 w-5 text-red-400" />
                <h3 class="font-mono text-sm font-semibold tracking-wider uppercase">
                  {{ t('launchpad.operations.smokeTitle') }}
                </h3>
              </div>
              <p class="text-slate-450 mt-2 text-[12px] leading-relaxed">
                {{ t('launchpad.operations.smokeDesc') }}
              </p>
            </div>
            <div
              class="flex items-center justify-between border-t border-white/5 pt-3 font-mono text-xs"
            >
              <div>
                <span class="text-[12px] text-slate-500 uppercase">
                  {{ t('launchpad.operations.smokeStatus') }}
                </span>
                <div class="text-sm font-bold text-white">
                  {{ t('launchpad.operations.gasOptimistic') }}
                </div>
              </div>
              <button
                type="button"
                :disabled="runningSmoke"
                class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-500/20 bg-red-950/40 px-3.5 py-2 font-mono text-xs font-bold text-red-300 transition-all hover:bg-red-900/40 disabled:cursor-not-allowed disabled:opacity-50"
                @click="executeSmokeAction"
              >
                <RefreshCw v-if="runningSmoke" class="h-3.5 w-3.5 animate-spin" />
                <Play v-else class="h-3 w-3" />
                <span>{{ t('launchpad.operations.benchmark') }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-6">
          <div class="flex items-center gap-2 border-b border-white/5 pb-3 text-white">
            <KeyRound class="h-5 w-5 text-indigo-400" />
            <h3 class="font-mono text-sm font-semibold tracking-wider uppercase">
              {{ t('launchpad.operations.multisigTitle') }}
            </h3>
          </div>

          <div class="space-y-3.5">
            <div
              class="flex flex-col items-start justify-between gap-3.5 rounded-xl border border-white/5 bg-[#070A08] p-4 font-mono text-xs sm:flex-row sm:items-center"
            >
              <div class="space-y-1 text-left">
                <span
                  class="rounded border border-indigo-500/20 bg-indigo-500/10 px-2 py-0.5 text-[12px] font-bold text-indigo-400 uppercase"
                >
                  {{ t('launchpad.operations.queueIndex') }}
                </span>
                <h4 class="text-sm font-bold text-white uppercase">
                  {{ t('launchpad.operations.bridgeTitle') }}
                </h4>
                <p class="text-slate-450 font-sans text-[12px] leading-normal font-normal">
                  {{ t('launchpad.operations.bridgeDesc') }}
                </p>
              </div>
              <button
                id="sign-multisig-trigger"
                type="button"
                class="flex cursor-pointer items-center gap-1 rounded-lg bg-indigo-600 px-4 py-2 font-mono text-xs font-bold whitespace-nowrap text-white transition-all hover:bg-indigo-500"
                @click="handleMultisigSign"
              >
                {{ t('launchpad.operations.authorizeSign') }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div
        class="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02] text-left font-mono text-xs lg:col-span-5"
      >
        <div
          class="text-slate-350 flex items-center gap-1.5 border-b border-white/10 bg-white/[0.01] px-4 py-3"
        >
          <Terminal class="h-4 w-4 text-sky-400" />
          <span>{{ t('launchpad.operations.logTitle') }}</span>
        </div>

        <div
          class="flex max-h-[420px] flex-grow flex-col justify-between space-y-4 overflow-y-auto p-4 font-mono text-[12px] leading-relaxed text-slate-300"
        >
          <div class="space-y-3.5">
            <div v-for="log in localizedLogs" :key="log.id" class="space-y-0.5">
              <div class="flex justify-between font-mono text-[12px] text-slate-500">
                <span class="font-bold" :class="logStatusClass(log.status)">
                  [{{ log.module }}]
                </span>
                <span>{{ log.timestamp }}</span>
              </div>
              <p class="border-l border-white/10 pl-2 font-sans text-slate-300">
                {{ log.message }}
              </p>
            </div>
          </div>

          <div class="border-t border-white/5 pt-4 text-[12px] text-slate-500 italic">
            {{ t('launchpad.operations.logSub') }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue';
import {
  Activity,
  CheckCircle2,
  Cpu,
  KeyRound,
  Play,
  Radio,
  RefreshCw,
  Server,
  ShieldAlert,
  Terminal,
} from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { AuditLog } from '@/types/launchpad';

const { t } = useI18n();
const { localizeAuditLog } = useLaunchpadLocalize();
const store = useLaunchpadStore();
const { systemStatus, auditLogs } = storeToRefs(store);

const skipGraylist = ref(true);
const pingSpeed = ref(14);
const runningSmoke = ref(false);
const rebuildingIndex = ref(false);
const measuringPing = ref(false);

const localizedLogs = computed(() => auditLogs.value.map((log) => localizeAuditLog(log)));

const healthStamps = computed(() => [
  {
    label: t('launchpad.operations.mysql'),
    value: t('launchpad.operations.healthy'),
    valueClass: 'text-white',
    colSpan: '',
  },
  {
    label: t('launchpad.operations.indexer'),
    value: t('launchpad.operations.online'),
    valueClass: 'text-white',
    colSpan: '',
  },
  {
    label: t('launchpad.operations.rpc'),
    value: t('launchpad.operations.synced'),
    valueClass: 'text-emerald-400',
    colSpan: '',
  },
  {
    label: t('launchpad.operations.smoke'),
    value: t('launchpad.operations.passed'),
    valueClass: 'text-white',
    colSpan: '',
  },
  {
    label: t('launchpad.operations.multisig'),
    value: t('launchpad.operations.active'),
    valueClass: 'text-white',
    colSpan: 'col-span-2 md:col-span-1',
  },
]);

function logStatusClass(status: AuditLog['status']) {
  const map = {
    success: 'text-emerald-450',
    warning: 'text-amber-450',
    error: 'text-red-405',
    info: 'text-sky-450',
  };
  return map[status] || map.info;
}

function executePingAction() {
  measuringPing.value = true;
  setTimeout(() => {
    store.triggerRpcPing();
    pingSpeed.value = Math.floor(Math.random() * 25) + 8;
    measuringPing.value = false;
  }, 800);
}

function executeIndexAction() {
  rebuildingIndex.value = true;
  setTimeout(() => {
    store.triggerIndexRebuild();
    rebuildingIndex.value = false;
  }, 1200);
}

function executeSmokeAction() {
  runningSmoke.value = true;
  setTimeout(() => {
    store.triggerSmokeRun();
    runningSmoke.value = false;
  }, 1500);
}

function handleMultisigSign() {
  store.triggerMultisigSign('multisig-19');
  message.success(t('launchpad.operations.multisigSuccess'));
}
</script>
