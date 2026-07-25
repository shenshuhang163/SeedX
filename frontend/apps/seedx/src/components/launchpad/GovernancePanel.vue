<template>
  <div class="space-y-6 text-left">
    <div v-if="showMetrics" class="grid grid-cols-2 gap-4 font-mono text-xs lg:grid-cols-4">
      <div
        v-for="metric in metrics"
        :key="metric.label"
        class="space-y-1 rounded-2xl border p-4 transition-all duration-300"
        :class="[theme.cardBg, theme.cardBorder]"
      >
        <div class="text-[12px] text-slate-500 uppercase">{{ metric.label }}</div>
        <div class="text-lg font-bold transition-colors" :class="metric.valueClass">
          {{ metric.value }}
        </div>
        <p class="text-[12px] leading-none text-slate-400">{{ metric.desc }}</p>
      </div>
    </div>

    <div
      v-if="showCreateForm && canShowCreate"
      class="space-y-5 rounded-2xl border p-5 transition-all duration-300 sm:p-6"
      :class="
        theme.isLight
          ? 'border-slate-200/70 bg-slate-50/50 text-slate-950'
          : 'border-white/10 bg-white/[0.02] text-white'
      "
    >
      <div class="space-y-1">
        <h3
          class="text-base font-semibold"
          :class="theme.isLight ? 'text-slate-900' : 'text-white'"
        >
          {{ isZh ? '提交链上治理提案' : 'Submit On-chain Proposal' }}
        </h3>
        <p class="text-xs text-slate-500">
          {{
            isZh
              ? '仅完整节点持有人可发起提案。单次调整幅度不超过当前值的 20%。'
              : 'Only full node holders can propose. Each change is capped at 20% of the current value.'
          }}
        </p>
      </div>

      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div v-if="!projectId" class="space-y-2">
          <label class="text-xs text-slate-500">{{ isZh ? '目标项目' : 'Target Project' }}</label>
          <a-select v-model:value="form.projectId" class="w-full">
            <a-select-option
              v-for="proj in addressProposalEligibleProjects"
              :key="proj.id"
              :value="proj.id"
            >
              {{ proj.name }} ({{ proj.symbol }})
            </a-select-option>
          </a-select>
        </div>

        <div class="space-y-2">
          <label class="text-xs text-slate-500">{{ isZh ? '调整参数' : 'Parameter' }}</label>
          <a-select v-model:value="form.paramId" class="w-full">
            <a-select-option
              v-for="param in availableParamOptions"
              :key="param.id"
              :value="param.id"
            >
              {{ isZh ? param.labelZh : param.labelEn }}
            </a-select-option>
          </a-select>
        </div>

        <div class="space-y-2 md:col-span-2">
          <label class="text-xs text-slate-500">{{ isZh ? '新参数值' : 'New Value' }}</label>
          <a-input
            v-model:value="form.newValue"
            :placeholder="selectedParam ? (isZh ? selectedParam.hintZh : selectedParam.hintEn) : ''"
          />
          <p v-if="paramAdjustmentHint" class="text-[11px] leading-relaxed text-slate-500">
            {{ paramAdjustmentHint }}
          </p>
        </div>
      </div>

      <div class="flex justify-end">
        <button
          type="button"
          class="flex cursor-pointer items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition-all active:scale-98 disabled:cursor-not-allowed disabled:opacity-50"
          :class="[theme.activeBtnBg, theme.activeBtnText]"
          :disabled="creatingProposal || !canCreateProposal"
          @click="handleCreateProposal"
        >
          <Loader2 v-if="creatingProposal" class="h-3.5 w-3.5 shrink-0 animate-spin" />
          {{
            creatingProposal
              ? isZh
                ? '提交中...'
                : 'Submitting...'
              : isZh
                ? '广播提案'
                : 'Broadcast Proposal'
          }}
        </button>
      </div>
    </div>

    <div
      v-else-if="showCreateForm && switchableViews && !canShowCreate"
      class="rounded-2xl border border-dashed p-8 text-center text-sm text-slate-500"
      :class="theme.cardBorder"
    >
      {{
        isZh
          ? '当前钱包暂不符合发起治理提案的条件（需持有完整节点，且项目处于 Trading 或 Graduated）。'
          : 'Your wallet is not eligible to submit governance proposals (full node required; project must be trading or graduated).'
      }}
    </div>

    <template v-if="!switchableViews || !showCreateForm || !canShowCreate">
      <div v-if="loading" class="py-10 text-center text-sm text-slate-500">
        {{ isZh ? '加载治理数据中...' : 'Loading governance data...' }}
      </div>

      <div
        v-else-if="displayProposals.length === 0"
        class="rounded-2xl border border-dashed p-8 text-center text-sm text-slate-500"
        :class="theme.cardBorder"
      >
        {{ isZh ? '暂无治理提案' : 'No governance proposals yet' }}
      </div>

      <div v-else class="grid grid-cols-1 gap-4" :class="compact ? '' : 'md:grid-cols-2'">
        <div
          v-for="prop in displayProposals"
          :key="`${prop.projectId}-${prop.id}`"
          class="flex flex-col justify-between space-y-4 rounded-2xl border p-5 transition-all duration-300"
          :class="[theme.cardBg, theme.cardBorder]"
        >
          <div class="space-y-3">
            <div class="flex items-center justify-between font-mono text-[12px]">
              <div class="flex items-center gap-1.5">
                <span
                  class="rounded border px-2 py-0.5 text-[12px] font-bold uppercase"
                  :class="
                    theme.isLight
                      ? 'border-indigo-150 bg-indigo-50 text-indigo-700'
                      : 'border-sky-450/20 bg-sky-500/10 text-sky-400'
                  "
                >
                  {{
                    prop.category === 'fee_split'
                      ? isZh
                        ? '手续费分配'
                        : 'Fee Split'
                      : isZh
                        ? '协议参数'
                        : 'Parameter'
                  }}
                </span>
                <span v-if="!projectId" class="text-slate-450 font-bold">
                  {{ prop.projectSymbol }}
                </span>
              </div>
              <span
                class="rounded px-2 py-0.5 text-[12px] font-bold uppercase"
                :class="statusClass(prop.status)"
              >
                {{ statusLabel(prop.status) }}
              </span>
            </div>

            <div class="space-y-1.5">
              <h4
                class="text-sm font-bold sm:text-base"
                :class="theme.isLight ? 'text-slate-900' : 'text-white'"
              >
                {{ prop.title }}
              </h4>
              <p class="text-slate-450 text-xs leading-relaxed sm:text-sm">
                {{ prop.description }}
              </p>
              <p v-if="prop.proposer" class="font-mono text-[11px] text-slate-500">
                {{ isZh ? '提案人: ' : 'Proposer: ' }}{{ formatAddress(prop.proposer) }}
              </p>
            </div>
          </div>

          <div class="space-y-1.5 font-mono text-[12px]">
            <div class="text-slate-450 flex justify-between">
              <span>
                {{ isZh ? '赞成' : 'For' }}:
                {{ formatProposalVotes(prop.votesForDisplay, prop.votesFor) }}
              </span>
              <span>
                {{ isZh ? '反对' : 'Against' }}:
                {{ formatProposalVotes(prop.votesAgainstDisplay, prop.votesAgainst) }}
              </span>
            </div>
            <div
              class="flex h-2 w-full overflow-hidden rounded-full"
              :class="theme.isLight ? 'bg-slate-200' : 'bg-red-950/40'"
            >
              <div
                class="h-full rounded-l bg-emerald-500"
                :style="{ width: `${votePct(prop).for}%` }"
              />
              <div
                class="h-full rounded-r bg-red-400"
                :style="{ width: `${votePct(prop).against}%` }"
              />
            </div>
            <div class="flex justify-between text-[12px] text-slate-500">
              <span>{{ isZh ? '赞同率' : 'Approval' }}: {{ votePct(prop).for.toFixed(1) }}%</span>
              <span v-if="prop.endTime">
                {{ isZh ? '截止 ' : 'Ends ' }}{{ formatEndTime(prop.endTime) }}
              </span>
              <span v-else-if="prop.createdAt">
                {{ isZh ? '发起于 ' : 'Created ' }}{{ formatEndTime(prop.createdAt) }}
              </span>
            </div>
            <div
              v-if="prop.status === 'passed' && executableAtText(prop)"
              class="text-[11px] text-slate-500"
            >
              {{ isZh ? '可执行参考时间 ' : 'Executable after ' }}{{ executableAtText(prop) }}
            </div>
          </div>

          <div v-if="prop.status === 'active'">
            <div
              v-if="hasUserVoted(prop)"
              class="rounded-xl border py-2 text-center text-xs font-bold"
              :class="
                prop.userVoteSupport
                  ? theme.isLight
                    ? 'border-emerald-300 bg-emerald-500/10 text-emerald-700'
                    : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400'
                  : theme.isLight
                    ? 'border-red-300 bg-red-500/10 text-red-700'
                    : 'border-red-500/20 bg-red-500/10 text-red-400'
              "
            >
              {{
                prop.userVoteSupport
                  ? isZh
                    ? '已投票：支持'
                    : 'Voted: For'
                  : isZh
                    ? '已投票：反对'
                    : 'Voted: Against'
              }}
            </div>
            <div v-else class="grid grid-cols-2 gap-2">
              <button
                type="button"
                class="cursor-pointer rounded-xl border bg-emerald-500/10 py-2 text-xs font-bold transition-all hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                :class="
                  theme.isLight
                    ? 'border-emerald-300 text-emerald-700'
                    : 'border-emerald-500/20 text-emerald-400'
                "
                :disabled="actionLoading"
                @click="handleVote(prop, true)"
              >
                {{ isZh ? '支持' : 'For' }}
              </button>
              <button
                type="button"
                class="cursor-pointer rounded-xl border bg-red-500/10 py-2 text-xs font-bold transition-all hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                :class="
                  theme.isLight ? 'border-red-300 text-red-700' : 'border-red-500/20 text-red-400'
                "
                :disabled="actionLoading"
                @click="handleVote(prop, false)"
              >
                {{ isZh ? '反对' : 'Against' }}
              </button>
            </div>
          </div>

          <div v-else-if="prop.status === 'pending_tally'">
            <button
              type="button"
              class="w-full cursor-pointer rounded-xl border bg-amber-500/10 py-2 text-xs font-bold transition-all hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-50"
              :class="
                theme.isLight
                  ? 'border-amber-300 text-amber-700'
                  : 'border-amber-500/20 text-amber-400'
              "
              :disabled="actionLoading"
              @click="handleTally(prop)"
            >
              {{ isZh ? '计票' : 'Tally Votes' }}
            </button>
          </div>

          <div v-else-if="prop.status === 'passed'">
            <button
              type="button"
              class="w-full cursor-pointer rounded-xl border bg-sky-500/10 py-2 text-xs font-bold transition-all hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-50"
              :class="
                theme.isLight ? 'border-sky-300 text-sky-700' : 'border-sky-500/20 text-sky-400'
              "
              :disabled="actionLoading"
              @click="handleExecute(prop)"
            >
              {{ isZh ? '执行提案' : 'Execute' }}
            </button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { formatAddress } from '@packages/utils';
import { message } from 'ant-design-vue';
import { Loader2 } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, reactive, ref, watch } from 'vue';

import { fetchProjectDetail, fetchProjectRuntime } from '@/api';
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadTheme } from '@/composables/useLaunchpadTheme';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { ProjectDetail, ProjectFees } from '@/types/api';
import type { Proposal } from '@/types/launchpad';
import {
  formatGovernancePassThreshold,
  formatGovernanceVotesDisplay,
  formatParamValue,
  formatVotingPowerDisplay,
  getCurrentParamValue,
  getMaxAdjustmentDelta,
  getMinChangeUnit,
  GOVERNANCE_PARAMS,
  parseGovernanceAmount,
  validateGovernanceProposalInput,
} from '@/utils/governance';
import { mapGovernanceProposal } from '@/utils/projectMapper';

const props = withDefaults(
  defineProps<{
    projectId?: string;
    compact?: boolean;
    showMetrics?: boolean;
    showCreateForm?: boolean;
    switchableViews?: boolean;
    loading?: boolean;
  }>(),
  {
    compact: false,
    showMetrics: false,
    showCreateForm: false,
    switchableViews: false,
    loading: false,
  },
);

const { theme } = useLaunchpadTheme();
const { isZh, localizeProposal } = useLaunchpadLocalize();
const store = useLaunchpadStore();
const { proposals, governableProjects, proposalEligibleProjects, walletConnected, actionLoading } =
  storeToRefs(store);

const paramOptions = GOVERNANCE_PARAMS;
const creatingProposal = ref(false);
const addressProposalEligibleProjects = computed(() => {
  if (!walletConnected.value || !store.walletAddress) return [];

  return proposalEligibleProjects.value.filter(
    (project) => store.getGovernanceByProject(project.id)?.currentUserCanPropose === true,
  );
});

const form = reactive({
  projectId: props.projectId || addressProposalEligibleProjects.value[0]?.id || '',
  paramId: 1,
  newValue: '',
});

const projectFeeContext = ref<{
  detail?: ProjectDetail;
  fees?: ProjectFees;
}>({});

async function loadProjectFeeContext(projectId: string) {
  if (!projectId) {
    projectFeeContext.value = {};
    return;
  }

  try {
    const address = projectId.toLowerCase();
    const [detail, runtime] = await Promise.all([
      fetchProjectDetail(address),
      fetchProjectRuntime(address, store.walletAddress || undefined),
    ]);
    projectFeeContext.value = { detail, fees: runtime.fees };
    if (runtime.governance) {
      const project = store.projects.find((item) => item.id === address);
      store.applyGovernanceSummary(address, runtime.governance, project);
    }
  } catch (error) {
    console.error('Failed to load project fee context', error);
    projectFeeContext.value = {};
  }
}

watch(
  () => form.projectId,
  (projectId) => {
    void loadProjectFeeContext(projectId);
  },
  { immediate: true },
);

watch(
  () => store.walletAddress,
  () => {
    if (form.projectId) void loadProjectFeeContext(form.projectId);
  },
);

watch(
  () => props.projectId,
  (value) => {
    if (value) form.projectId = value;
  },
  { immediate: true },
);

watch(
  addressProposalEligibleProjects,
  (items) => {
    if (props.projectId) return;

    const canKeepSelected = items.some((item) => item.id === form.projectId);
    if (!canKeepSelected) {
      form.projectId = items[0]?.id || '';
    }
  },
  { immediate: true },
);

const selectedProject = computed(() =>
  form.projectId ? store.getProjectById(form.projectId) : undefined,
);
const selectedGovernance = computed(() =>
  form.projectId ? store.getGovernanceByProject(form.projectId) : undefined,
);
const canSelectedProjectPropose = computed(() => {
  const state = selectedProject.value?.lifecycleState;
  return state === 'trading' || state === 'graduated';
});

const availableParamOptions = computed(() => {
  const state = selectedProject.value?.lifecycleState;
  if (state === 'graduated') {
    // 毕业后 UI 优先展示 LP 参数；合约也允许 1-9，但曲线交易已结束
    return paramOptions.filter((item) => item.id === 10 || item.id === 11);
  }
  return paramOptions.filter((item) => item.id >= 1 && item.id <= 9);
});

const selectedParam = computed(() =>
  availableParamOptions.value.find((item) => item.id === form.paramId),
);

const currentParamValue = computed(() => {
  const { detail, fees } = projectFeeContext.value;
  if (!detail) return undefined;
  return getCurrentParamValue(detail, fees, form.paramId);
});

const paramAdjustmentHint = computed(() => {
  const current = currentParamValue.value;
  if (current === undefined) return '';

  const lang = isZh.value ? 'zh' : 'en';
  const currentLabel = formatParamValue(form.paramId, String(current), lang === 'zh' ? 'zh' : 'en');
  const maxDelta = getMaxAdjustmentDelta(form.paramId, current);
  const minValue = Math.max(0, current - maxDelta);
  const maxValue = current + maxDelta;
  const minChange = getMinChangeUnit(form.paramId);

  if (isZh.value) {
    return `当前值 ${currentLabel}；单次可调范围 ${minValue}–${maxValue}（±${maxDelta}，最多 20%）；最小改动 ${minChange}`;
  }
  return `Current ${currentLabel}; allowed range ${minValue}–${maxValue} (±${maxDelta}, max 20%); min step ${minChange}`;
});
const currentGovernance = computed(() =>
  props.projectId ? store.getGovernanceByProject(props.projectId) : undefined,
);
watch(availableParamOptions, (options) => {
  if (!options.some((item) => item.id === form.paramId)) {
    form.paramId = options[0]?.id || 1;
  }
});

const hasUnfinishedSameParamProposal = computed(() => {
  const projectId = form.projectId;
  if (!projectId) return false;
  const summary = store.getGovernanceByProject(projectId);
  return (summary?.proposals || []).some(
    (proposal) =>
      Number(proposal.paramId) === form.paramId &&
      ['active', 'pending_tally', 'passed'].includes(proposal.status.toLowerCase()),
  );
});

const canCreateProposal = computed(() => {
  if (!walletConnected.value) return false;
  if (!canSelectedProjectPropose.value) return false;
  if (hasUnfinishedSameParamProposal.value) return false;
  if (selectedGovernance.value?.currentUserCanPropose === false) return false;
  return !!form.projectId && !!form.newValue.trim();
});

const canShowCreate = computed(() => {
  if (props.projectId && currentGovernance.value?.currentUserCanPropose === false) {
    return false;
  }
  if (props.projectId) return canSelectedProjectPropose.value;
  return addressProposalEligibleProjects.value.length > 0;
});

const displayProposals = computed(() => {
  const lang = isZh.value ? 'zh' : 'en';

  const mapProjectProposals = (projectId: string): Proposal[] => {
    const summary = store.getGovernanceByProject(projectId);
    const project = store.getProjectById(projectId) || {
      id: projectId,
      symbol: projectId.slice(0, 6).toUpperCase(),
    };

    if (summary?.proposals?.length) {
      return summary.proposals.map((item) =>
        mapGovernanceProposal(item, project, lang, store.walletAddress || undefined),
      );
    }

    const source = proposals.value.filter((item) => item.projectId === projectId);
    return source.map((item) => localizeProposal(item));
  };

  if (props.projectId) {
    return mapProjectProposals(props.projectId);
  }

  return governableProjects.value.flatMap((project) => mapProjectProposals(project.id));
});

const activeCount = computed(
  () => displayProposals.value.filter((item) => item.status === 'active').length,
);

const votingPower = computed(() => {
  if (props.projectId) {
    return parseGovernanceAmount(
      currentGovernance.value?.currentUserVotingPower || store.userVotingPower || 0,
    );
  }

  const summaries = Object.values(store.governanceByProject);
  if (summaries.length) {
    return summaries.reduce(
      (sum, item) => sum + parseGovernanceAmount(item.currentUserVotingPower),
      0,
    );
  }
  return store.userVotingPower;
});

const votingPowerDisplay = computed(() => {
  const lang = isZh.value ? 'zh' : 'en';

  if (props.projectId) {
    return formatVotingPowerDisplay(
      currentGovernance.value?.currentUserVotingPowerDisplay,
      currentGovernance.value?.currentUserVotingPower || store.userVotingPower || 0,
      lang,
    );
  }

  const summaries = Object.values(store.governanceByProject);
  const displayValues = summaries
    .map((item) => item.currentUserVotingPowerDisplay?.trim())
    .filter((item): item is string => !!item);
  if (displayValues.length) {
    return displayValues.join(isZh.value ? ' + ' : ' + ');
  }

  return formatVotingPowerDisplay(undefined, votingPower.value, lang);
});

const metrics = computed(() => {
  const stats = store.governanceStats;

  return [
    {
      label: isZh.value ? '我的投票权' : 'Your Voting Power',
      value: votingPowerDisplay.value,
      valueClass: theme.value.isLight ? 'text-indigo-600' : 'text-sky-300',
      desc: isZh.value ? '来自未释放节点配额' : 'From unreleased node allocation',
    },
    {
      label: isZh.value ? '活跃提案' : 'Active Proposals',
      value: String(props.projectId ? activeCount.value : stats.activeCount),
      valueClass: theme.value.isLight ? 'text-slate-800' : 'text-white',
      desc: isZh.value ? '投票期内的提案' : 'Proposals currently open for voting',
    },
    {
      label: isZh.value ? '通过门槛' : 'Quorum Threshold',
      value: formatGovernancePassThreshold(),
      valueClass: 'text-emerald-500',
      desc: isZh.value ? '赞成票占快照总票权比例' : 'Required yes-vote share of snapshot power',
    },
    {
      label: isZh.value ? '已执行提案' : 'Executed Proposals',
      value: String(
        props.projectId ? currentGovernance.value?.executedCount || 0 : stats.executedCount,
      ),
      valueClass: 'text-amber-500',
      desc: isZh.value ? '历史已上链生效' : 'Successfully executed on-chain',
    },
  ];
});

function formatProposalVotes(display: string | undefined, raw: number) {
  return formatGovernanceVotesDisplay(display, raw, isZh.value ? 'zh' : 'en');
}

function votePct(prop: Proposal) {
  const total = prop.votesFor + prop.votesAgainst;
  const pctFor = total > 0 ? (prop.votesFor / total) * 100 : 50;
  return { for: pctFor, against: total > 0 ? (prop.votesAgainst / total) * 100 : 50 };
}

function statusClass(status: Proposal['status']) {
  const map = {
    executed: 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20',
    active: 'bg-sky-500/10 text-sky-400 border border-sky-400/20',
    pending_tally: 'bg-amber-500/10 text-amber-500 border border-amber-450/20',
    passed: 'bg-indigo-500/10 text-indigo-500 border border-indigo-500/20',
    rejected: 'bg-slate-300 text-slate-500 border border-slate-700/20',
  };
  return map[status] || map.rejected;
}

function statusLabel(status: Proposal['status']) {
  if (status === 'active') return isZh.value ? '投票中' : 'Active';
  if (status === 'pending_tally') return isZh.value ? '待计票' : 'Pending Tally';
  if (status === 'passed') return isZh.value ? '已通过' : 'Passed';
  if (status === 'executed') return isZh.value ? '已执行' : 'Executed';
  return isZh.value ? '未通过' : 'Rejected';
}

function formatEndTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(isZh.value ? 'zh-CN' : 'en-GB', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function executableAtText(prop: Proposal) {
  if (prop.queuedTime == null || prop.queuedTime <= 0) return '';
  // 0714：可执行参考时间 = queuedTime + governanceTimelock
  const timelock =
    Number(store.publicConfig?.scaleTiers?.find((tier) => tier.enabled)?.governanceTimelock) || 0;
  return formatEndTime(new Date((prop.queuedTime + timelock) * 1000).toISOString());
}

function ensureWallet() {
  if (!walletConnected.value) {
    message.warning(isZh.value ? '请先连接钱包。' : 'Please connect your wallet first.');
    return false;
  }
  return true;
}

function hasUserVoted(prop: Proposal) {
  return prop.userVoteSupport === true || prop.userVoteSupport === false;
}

function handleVote(prop: Proposal, support: boolean) {
  if (!ensureWallet()) return;
  if (hasUserVoted(prop)) {
    message.warning(
      isZh.value ? '您已对该提案投票，无法重复投票。' : 'You have already voted on this proposal.',
    );
    return;
  }

  void store
    .voteProposal(prop.projectId, prop.id, support)
    .then(() => message.success(isZh.value ? '投票已提交' : 'Vote submitted'))
    .catch((error: Error) =>
      message.error(error?.message || (isZh.value ? '投票失败' : 'Vote failed')),
    );
}

function handleTally(prop: Proposal) {
  if (!ensureWallet()) return;

  void store
    .tallyProposal(prop.projectId, prop.id)
    .then(() => message.success(isZh.value ? '计票已提交' : 'Tally submitted'))
    .catch((error: Error) =>
      message.error(error?.message || (isZh.value ? '计票失败' : 'Tally failed')),
    );
}

function handleExecute(prop: Proposal) {
  if (!ensureWallet()) return;

  void store
    .executeProposal(prop.projectId, prop.id)
    .then(() => message.success(isZh.value ? '提案已执行' : 'Proposal executed'))
    .catch((error: Error) =>
      message.error(error?.message || (isZh.value ? '执行失败' : 'Execution failed')),
    );
}

async function handleCreateProposal() {
  if (!ensureWallet()) return;
  if (!canSelectedProjectPropose.value) {
    message.warning(
      isZh.value
        ? '只有交易中或已毕业的项目可发起治理提案。'
        : 'Only trading or graduated projects can create governance proposals.',
    );
    return;
  }
  if (hasUnfinishedSameParamProposal.value) {
    message.warning(
      isZh.value
        ? '该参数已有未结束提案，请等待前一个提案结束后再创建。'
        : 'This parameter already has an unfinished proposal. Please wait until it ends.',
    );
    return;
  }
  if (!form.projectId || !form.newValue.trim()) {
    message.warning(isZh.value ? '请填写完整提案参数。' : 'Please complete all proposal fields.');
    return;
  }

  const { detail, fees } = projectFeeContext.value;
  if (detail) {
    const validation = validateGovernanceProposalInput(
      form.paramId,
      form.newValue.trim(),
      detail,
      fees,
    );
    if (!validation.ok) {
      message.warning(
        (isZh.value ? validation.messageZh : validation.messageEn) ||
          (isZh.value ? '提案参数无效' : 'Invalid proposal parameters'),
      );
      return;
    }
  }

  creatingProposal.value = true;
  try {
    await store.createOnChainProposal(form.projectId, form.paramId, form.newValue.trim());
    form.newValue = '';
    message.success(isZh.value ? '提案已广播' : 'Proposal broadcasted');
  } catch (error) {
    message.error(
      error?.response?.data?.message ||
        (error as Error)?.message ||
        (isZh.value ? '提案创建失败' : 'Proposal creation failed'),
    );
  } finally {
    creatingProposal.value = false;
  }
}
</script>
