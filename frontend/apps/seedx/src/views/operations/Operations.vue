<template>
  <div class="animate-fade-in space-y-8 py-2 text-left font-sans">
    <div class="space-y-2 border-b border-white/5 pb-4 text-left">
      <h2 class="flex items-center gap-2 text-3xl font-semibold tracking-tight text-white">
        <Activity class="h-8 w-8 text-[#7cf7c3]" />
        <span>{{ isZh ? '多签共识智脑与自动化运维终端' : t('launchpad.operations.title') }}</span>
      </h2>
      <p class="max-w-2xl text-sm text-slate-400">
        {{
          isZh
            ? '在此观测主网区块哈希同步高程，执行高并发防砸重入压测，或对多签智能授权池进行联署验证投票。'
            : t('launchpad.operations.desc')
        }}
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
                {{ isZh ? '智能防砸防御机制开关' : t('launchpad.operations.settings.title') }}
              </h3>
            </div>
            <p class="text-[12px] leading-relaxed text-slate-400">
              {{
                isZh
                  ? '修改哈希沙盒内执行合约的 Gas 最大消耗上限与可信认证白名单防刷。'
                  : t('launchpad.operations.settings.desc')
              }}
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
                <span>
                  {{
                    isZh ? '跳过哈希沙盒风控预审查白名单' : t('launchpad.operations.settings.skip')
                  }}
                </span>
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
                  {{ isZh ? '心跳转播延迟检测' : t('launchpad.operations.rpc.title') }}
                </h3>
              </div>
              <p class="mt-2 text-[12px] leading-relaxed text-slate-400">
                {{
                  isZh
                    ? '测试多签验证人节点在低延迟测试网络内的心跳回执往返耗时。'
                    : t('launchpad.operations.rpc.desc')
                }}
              </p>
            </div>
            <div
              class="flex items-center justify-between border-t border-white/5 pt-3 font-mono text-xs"
            >
              <div>
                <span class="text-[12px] text-slate-500 uppercase">
                  {{ isZh ? '测速往返' : 'PING LATENCY' }}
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
                <span>{{ isZh ? '即抽测脉搏' : t('launchpad.operations.rpc.btn') }}</span>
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
                  {{ isZh ? '区块时序漏记重拉轮巡' : t('launchpad.operations.index.title') }}
                </h3>
              </div>
              <p class="mt-2 text-[12px] leading-relaxed text-slate-400">
                {{
                  isZh
                    ? '强制对底层归档存储进行快速心跳扫描，重建遗漏的二级对换历史记录。'
                    : t('launchpad.operations.index.desc')
                }}
              </p>
            </div>
            <div
              class="flex items-center justify-between border-t border-white/5 pt-3 font-mono text-xs"
            >
              <div>
                <span class="text-[12px] text-slate-500 uppercase">
                  {{ isZh ? '当前区块高度' : t('launchpad.operations.index.h') }}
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
                <span>{{ isZh ? '全高重建' : t('launchpad.operations.index.btn') }}</span>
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
                  {{ isZh ? '高并发防砸防侵压测' : t('launchpad.operations.smoke.title') }}
                </h3>
              </div>
              <p class="text-slate-450 mt-2 text-[12px] leading-relaxed">
                {{
                  isZh
                    ? '对锚定金库进行模拟 10,000 TPS 循环高并发转账，侦测防砸与套利漏洞。'
                    : t('launchpad.operations.smoke.desc')
                }}
              </p>
            </div>
            <div
              class="flex items-center justify-between border-t border-white/5 pt-3 font-mono text-xs"
            >
              <div>
                <span class="text-[12px] text-slate-500 uppercase">
                  {{ isZh ? '安全测试回执' : 'SMOKE LOG STATUS' }}
                </span>
                <div class="text-sm font-bold text-white">
                  {{ isZh ? '防重入安全' : 'Gas Optimistic' }}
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
                <span>{{ isZh ? '执行暴力压测' : t('launchpad.operations.smoke.btn') }}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-6">
          <div class="flex items-center gap-2 border-b border-white/5 pb-3 text-white">
            <KeyRound class="h-5 w-5 text-indigo-400" />
            <h3 class="font-mono text-sm font-semibold tracking-wider uppercase">
              {{ isZh ? '多签共识升级授权队列' : t('launchpad.operations.multisig.title') }}
            </h3>
          </div>

          <div class="space-y-3.5">
            <div
              class="flex flex-col items-start justify-between gap-3.5 rounded-xl border border-white/5 bg-[#030712] p-4 font-mono text-xs sm:flex-row sm:items-center"
            >
              <div class="space-y-1 text-left">
                <span
                  class="rounded border border-indigo-500/20 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-400 uppercase"
                >
                  {{ isZh ? '多签审查序号 #19' : t('launchpad.operations.multisig.tag') }}
                </span>
                <h4 class="text-sm font-bold text-white uppercase">
                  {{
                    isZh
                      ? '白名单多链桥接核心路由: Layerzero'
                      : 'Whitelist bridge router: Layerzero'
                  }}
                </h4>
                <p class="text-slate-450 font-sans text-[12px] leading-normal font-normal">
                  {{
                    isZh
                      ? '允许已毕业的通证通过全链跨链胶囊。当前联署达成进度 2/3。'
                      : 'Enable cross-chain message buffers on graduated liquidity positions. Awaiting 2 / 3 consensus confirmations.'
                  }}
                </p>
              </div>
              <button
                id="sign-multisig-trigger"
                type="button"
                class="flex cursor-pointer items-center gap-1 rounded-lg bg-indigo-600 px-4 py-2 font-mono text-xs font-bold whitespace-nowrap text-white transition-all hover:bg-indigo-500"
                @click="handleMultisigSign"
              >
                {{ isZh ? '签署多控同意' : t('launchpad.operations.multisig.btn') }}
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
          <span>
            {{
              isZh
                ? '后台高程结算沙盒运行时实况运维日志轮巡终端'
                : t('launchpad.operations.log.title')
            }}
          </span>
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
            {{
              isZh
                ? '正在监听主网交易纪元结转状态... 轮巡缓存缓冲就绪'
                : t('launchpad.operations.log.sub')
            }}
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
const { isZh, localizeAuditLog } = useLaunchpadLocalize();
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
    label: isZh.value ? 'MySQL 数据库后端' : 'MySQL BACKEND',
    value: isZh.value ? '服务运行健康' : 'HEALTHY',
    valueClass: 'text-white',
    colSpan: '',
  },
  {
    label: isZh.value ? '守护索引服务端' : 'INDEXER WORKER',
    value: isZh.value ? '高程解析在线' : 'ONLINE',
    valueClass: 'text-white',
    colSpan: '',
  },
  {
    label: isZh.value ? 'RPC 共识网络账目' : 'RPC NETWORK',
    value: isZh.value ? '账本完全同步' : 'SYNCED',
    valueClass: 'text-emerald-400',
    colSpan: '',
  },
  {
    label: isZh.value ? '防砸重入燃气压测' : 'SMOKE GAS TEST',
    value: isZh.value ? '测试用例通过' : 'PASSED',
    valueClass: 'text-white',
    colSpan: '',
  },
  {
    label: isZh.value ? '多签白名单共识池' : 'MULTISIG ROUTER',
    value: isZh.value ? '三签白名单就绪' : 'ACTIVE',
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
  message.success(
    isZh.value
      ? '通过自治签名收集器捕获了多签协调人签名！本合规跨链提案现已 100% 成功批准生效！'
      : 'Consensus signature collected from 0xDemoWallet coordinators! Whitelist proposal has successfully passed.',
  );
}
</script>
