import { formatAddress } from '@packages/utils';
import {
  applyPublicWeb3Config,
  assertPreflightReadyOrThrow,
  connectWallet,
  disconnectWallet,
  ensureCorrectChain,
  ensureWalletProvider,
  executeTxFlow,
  EXPECTED_PROTOCOL_VERSION,
  EXPECTED_SOURCE_BUNDLE_HASH,
  getActiveAccount,
  getChainId,
  getTokenBalance,
  getUsdtBalance,
  isApprovalRequiredPreflight,
  isCreateProjectRefreshError,
  mintTestUsdt,
  onWalletChange,
  personalSign,
  submitRequiredApprovals,
  TESTNET_FAUCET_URL,
} from '@packages/web3';
import { message } from 'ant-design-vue';
import { defineStore } from 'pinia';

import {
  bindReferrer as bindReferrerApi,
  fetchActionTxParams,
  fetchAuthNonce,
  fetchAuthSession,
  fetchCreateProjectTxParams,
  fetchMemberMe,
  fetchPledgeHistory,
  fetchProjectCurve,
  fetchProjectDetail,
  fetchProjectGovernance,
  fetchProjectGovernanceSummary,
  fetchProjectPool,
  fetchProjectRuntime,
  fetchProjects,
  fetchPublicConfig,
  fetchTxStatus,
  fetchUserPoints,
  fetchUserPortfolio,
  fetchUserPosition,
  fetchUserTransactions,
  logoutAuth,
  previewBuy,
  previewBuyByToken,
  previewProject,
  previewSell,
  previewSellByCash,
  previewUnpledge,
  waitForTxIndexed,
  walletLogin,
} from '@/api';
import { initialAdminStatus, mockAuditLogs, mockBadges, mockMessages } from '@/data/launchpad';
import type {
  BindReferrerPayload,
  CreateProjectTxParams,
  MemberProfile,
  ProjectAction,
  ProjectGovernance,
  ProjectPoolResponse,
  ProjectPreviewPayload,
  PublicConfig,
  QuoteBuyByTokenResult,
  QuoteBuyResult,
  QuoteSellByCashResult,
  QuoteSellResult,
  QuoteUnpledgeResult,
  UserPointsSummary,
  UserPortfolio,
  UserPosition,
  UserTransactionItem,
} from '@/types/api';
import type {
  AuditLog,
  Badge,
  Message,
  Project,
  Proposal,
  TimelineEvent,
  WalletBalance,
} from '@/types/launchpad';
import { isProductionCurveReady } from '@/utils/curve';
import { formatGovernancePassThreshold, validateGovernanceProposalInput } from '@/utils/governance';
import { collectAllPages } from '@/utils/pagination';
import {
  mapGovernanceProposal,
  mapGraduationAnnouncements,
  mapProjectDetail,
  mapProjectListItem,
  mapRuntimeEvents,
} from '@/utils/projectMapper';
import {
  captureReferralFromLocation,
  clearPendingReferral,
  loadPendingReferral,
  type PendingReferral,
  resolveReferralForConnect,
} from '@/utils/referral';

const UNFINISHED_PROPOSAL_STATUSES = new Set(['active', 'pending_tally', 'passed']);
let emptyAccountsVerificationTimer: ReturnType<typeof setTimeout> | null = null;

export const useLaunchpadStore = defineStore('launchpad', {
  state: () => ({
    publicConfig: null as PublicConfig | null,
    projects: [] as Project[],
    proposals: [] as Proposal[],
    governanceByProject: {} as Record<string, ProjectGovernance>,
    poolByProject: {} as Record<string, ProjectPoolResponse>,
    positionByProject: {} as Record<string, UserPosition | null>,
    governanceLoading: false,
    timeline: [] as TimelineEvent[],
    portfolio: null as UserPortfolio | null,
    memberProfile: null as MemberProfile | null,
    userPoints: null as UserPointsSummary | null,
    memberInfoLoading: false,
    userTransactions: [] as UserTransactionItem[],
    userTransactionsLoading: false,
    badges: [...mockBadges] as Badge[],
    messages: [...mockMessages] as Message[],
    systemStatus: { ...initialAdminStatus },
    auditLogs: [...mockAuditLogs] as AuditLog[],
    /** Cookie 会话为主；token 仅作过渡兼容，不落盘 */
    authToken: '',
    sessionAuthenticated: false,
    walletAddress: '',
    walletChainId: '',
    walletBalance: { usdt: 0, avm: 0 } as WalletBalance,
    projectFilter: 'all' as 'all' | 'node' | 'curve' | 'graduated',
    initialized: false,
    walletListenersBound: false,
    loadingProjects: false,
    walletConnecting: false,
    actionLoading: false,
    protocolMismatch: false,
    protocolMismatchReason: '',
  }),

  getters: {
    getProjectById: (state) => (id?: string | null) =>
      id ? state.projects.find((p) => p.id === id.toLowerCase()) : undefined,
    userVotingPower: (state) => Number(state.portfolio?.totalVotingPower || 0),
    governableProjects: (state) =>
      state.projects.filter(
        (project) => project.status === 'curve_trading' || project.status === 'graduated',
      ),
    proposalEligibleProjects: (state) =>
      state.projects.filter(
        (project) => project.lifecycleState === 'trading' || project.lifecycleState === 'graduated',
      ),
    governanceStats: (state) => {
      const summaries = Object.values(state.governanceByProject);
      const activeCount = summaries.reduce((sum, item) => sum + (item.activeCount || 0), 0);
      const executedCount = summaries.reduce((sum, item) => sum + (item.executedCount || 0), 0);
      const proposalCount = summaries.reduce((sum, item) => sum + (item.proposalCount || 0), 0);
      const totalVotingPower = summaries.reduce(
        (sum, item) => sum + Number(item.totalVotingPower || 0),
        0,
      );

      return {
        activeCount,
        executedCount,
        proposalCount,
        quorumLabel: formatGovernancePassThreshold(),
        totalVotingPower,
      };
    },
    getGovernanceByProject: (state) => (projectId?: string | null) =>
      projectId ? state.governanceByProject[projectId.toLowerCase()] : undefined,
    getPoolByProject: (state) => (projectId?: string | null) =>
      projectId ? state.poolByProject[projectId.toLowerCase()] : undefined,
    getPositionByProject: (state) => (projectId?: string | null) =>
      projectId ? (state.positionByProject[projectId.toLowerCase()] ?? null) : null,
    walletConnected: (state) => state.sessionAuthenticated && !!state.walletAddress,
    /** SIWE Cookie 会话钱包；runtime / user-position 的 query 地址必须与此完全一致才会返回积分和推荐人 */
    siweWalletAddress: (state) =>
      state.sessionAuthenticated && state.walletAddress ? state.walletAddress : '',
    activeCreatorAddress: (state) => state.walletAddress || '',
    formattedWallet: (state) => formatAddress(state.walletAddress),
    unreadMessageCount: (state) => state.messages.filter((m) => m.unread).length,
    stableTokenSymbol: (state) => state.publicConfig?.stableTokenSymbol || 'USDGTest',
    graduationEnabled: (state) => state.publicConfig?.graduationEnabled === true,
    bridgeEnabled: (state) => state.publicConfig?.bridgeEnabled === true,
    filteredProjects: (state) => {
      return state.projects.filter((p) => {
        if (state.projectFilter === 'all') return true;
        if (state.projectFilter === 'node') return p.status === 'node_sale';
        if (state.projectFilter === 'curve') return p.status === 'curve_trading';
        if (state.projectFilter === 'graduated') return p.status === 'graduated';
        return true;
      });
    },
    myCreatedProjects: (state) => {
      if (!state.walletAddress) return [];
      const address = state.walletAddress.toLowerCase();
      return state.projects.filter(
        (project) => (project.creatorAddress || '').toLowerCase() === address,
      );
    },
  },

  actions: {
    async init() {
      if (this.initialized) return;

      captureReferralFromLocation();
      this.bindWalletListeners();

      try {
        this.publicConfig = await fetchPublicConfig();
        this.applyPublicConfig(this.publicConfig);
      } catch (error) {
        console.error('Failed to load public config', error);
      }

      try {
        const session = await fetchAuthSession();
        if (session.authenticated && session.address) {
          this.sessionAuthenticated = true;
          this.walletAddress = session.address;
          // 过渡兼容：旧后端仍可能回显 token，但不依赖它作为会话来源
          this.authToken = session.token || '';
          try {
            await ensureWalletProvider(session.address);
            this.walletChainId = await getChainId();
          } catch {
            // 钱包扩展未授权或未解锁时，会话仍有效但链上操作需重新连接
          }
          await this.refreshWalletBalances();
          await this.fetchPortfolio();
          await this.fetchMemberInfo();
          await this.tryBindReferrer();
        }
      } catch {
        // 未登录时忽略
      }

      await this.fetchProjects();
      this.initialized = true;
    },

    bindWalletListeners() {
      if (this.walletListenersBound) return;
      this.walletListenersBound = true;
      onWalletChange(({ accounts, chainId, reason }) => {
        const next = accounts[0]?.toLowerCase() || '';
        const current = this.walletAddress.toLowerCase();
        if (reason === 'accountsChanged') {
          if (emptyAccountsVerificationTimer) {
            clearTimeout(emptyAccountsVerificationTimer);
            emptyAccountsVerificationTimer = null;
          }
          if (next && next !== current) {
            void this.clearLocalSession(reason);
            message.warning('钱包账户已切换，请重新连接并签名登录');
          } else if (!next && current) {
            // 部分钱包在签名或提交交易后会短暂发出空账户，复核后再清会话。
            emptyAccountsVerificationTimer = setTimeout(() => {
              emptyAccountsVerificationTimer = null;
              void getActiveAccount()
                .then((active) => {
                  if (!active || active.toLowerCase() !== this.walletAddress.toLowerCase()) {
                    return this.clearLocalSession(reason);
                  }
                })
                .catch(() => this.clearLocalSession(reason));
            }, 1500);
          }
        }
        if (reason === 'disconnect') {
          if (emptyAccountsVerificationTimer) {
            clearTimeout(emptyAccountsVerificationTimer);
            emptyAccountsVerificationTimer = null;
          }
          void this.clearLocalSession(reason);
        }
        if (reason === 'chainChanged') {
          // 跨链桥需在源链与 Robinhood 间切换；SIWE 按钱包地址，不清会话。
          // SeedX 写操作仍由 ensureCorrectChain / assertWalletMatchesSession 强制回目标链。
          this.walletChainId = chainId || '';
        }
      });
    },

    async clearLocalSession(_reason?: string) {
      this.authToken = '';
      this.sessionAuthenticated = false;
      this.walletAddress = '';
      this.walletChainId = '';
      this.portfolio = null;
      this.memberProfile = null;
      this.userPoints = null;
      this.userTransactions = [];
      this.walletBalance = { usdt: 0, avm: 0 };
      this.positionByProject = {};
    },

    applyPublicConfig(config: PublicConfig) {
      applyPublicWeb3Config({
        chainId: config.chainId,
        chainName: config.chainName,
        rpcUrl: config.rpcUrl,
        explorerUrl: config.explorerUrl,
        stableTokenAddress: config.stableTokenAddress,
        stableTokenDecimals: config.stableTokenDecimals,
        platformAddress: config.platformAddress,
      });

      const mismatches: string[] = [];
      if (config.protocolVersion && config.protocolVersion !== EXPECTED_PROTOCOL_VERSION) {
        mismatches.push(
          `协议版本不匹配：后端 ${config.protocolVersion}，前端期望 ${EXPECTED_PROTOCOL_VERSION}`,
        );
      }
      if (!config.stableTokenAddress || !config.platformAddress) {
        mismatches.push('公共配置缺少 stableTokenAddress 或 platformAddress');
      }
      if (config.sourceBundleHash) {
        const normalized = config.sourceBundleHash.replace(/^0x/i, '').toLowerCase();
        if (normalized !== EXPECTED_SOURCE_BUNDLE_HASH) {
          mismatches.push(
            `sourceBundleHash 不匹配：后端 ${config.sourceBundleHash}，前端期望 0x${EXPECTED_SOURCE_BUNDLE_HASH}`,
          );
        }
      } else {
        mismatches.push('公共配置缺少 sourceBundleHash');
      }
      if (!config.dependencyIntegrity) {
        mismatches.push('公共配置缺少 dependencyIntegrity');
      } else if (!config.dependencyIntegrity.verified) {
        mismatches.push('合约依赖完整性校验未通过');
      }
      if (config.callerPolicy?.chainCallerTypeRestriction) {
        mismatches.push('当前协议配置仍限制调用者账户类型，与 caller-neutral 发布基线不一致');
      }
      if (config.chainId === 46630 && config.graduationEnabled) {
        mismatches.push('Robinhood 测试网不得启用毕业功能');
      }
      // releaseLive=true 与 graduationsComplete=false 不冲突：前者表示版本已上线，
      // 后者仅表示发布包毕业验收尚未最终签收，不得据此拦截协议。
      const enabledTiers = (config.scaleTiers || []).filter((tier) => tier.enabled);
      if (enabledTiers.length && !enabledTiers.some((tier) => isProductionCurveReady(tier))) {
        mismatches.push(
          '启用档位未通过生产曲线校验（须 finalized、513 点、productionTable 且 paramsHash/pointsHash 匹配）',
        );
      }

      this.protocolMismatch = mismatches.length > 0;
      this.protocolMismatchReason = mismatches.join('；');
      if (this.protocolMismatch) {
        console.warn('[SeedX] protocol gate:', this.protocolMismatchReason);
      }
    },

    assertWritableProtocol() {
      if (this.protocolMismatch) {
        throw new Error(
          this.protocolMismatchReason || '协议版本或合约地址与当前前端不兼容，请刷新页面或联系平台',
        );
      }
    },

    async fetchProjects() {
      this.loadingProjects = true;
      try {
        const items = await collectAllPages((page, pageSize) => fetchProjects({ page, pageSize }));
        this.projects = items.map((item) => mapProjectListItem(item));
      } finally {
        this.loadingProjects = false;
      }
    },

    async loadProjectDetail(projectId: string) {
      const address = projectId.toLowerCase();
      const [detail, runtime, curve] = await Promise.all([
        fetchProjectDetail(address),
        fetchProjectRuntime(address, this.siweWalletAddress || undefined),
        fetchProjectCurve(address).catch(() => null),
      ]);

      const mapped = mapProjectDetail(detail, runtime.fees, runtime.pool, {
        curvePoints: curve?.points,
      });
      this.updateProject(mapped);

      const runtimeEvents = [
        ...(runtime.recentEvents || []),
        ...(runtime.pool?.recentPoolEvents || []),
      ];
      const graduationAnnouncements = runtime.pool?.recentAnnouncements || [];
      if (runtimeEvents.length || graduationAnnouncements.length) {
        const eventMap = new Map<string, TimelineEvent>();
        mapRuntimeEvents(runtimeEvents, address).forEach((event) => {
          eventMap.set(`${event.type}-${event.txHash}-${event.time}`, event);
        });
        mapGraduationAnnouncements(graduationAnnouncements, address, {
          stableDecimals: this.publicConfig?.stableTokenDecimals ?? 6,
          referencePrice: mapped.currentPrice,
        }).forEach((event) => {
          eventMap.set(`${event.type}-${event.txHash}-${event.time}`, event);
        });
        const events = [...eventMap.values()];
        const other = this.timeline.filter((item) => item.projId !== address);
        this.timeline = [...events, ...other];
      }

      if (runtime.pool) {
        this.poolByProject[address] = {
          ...runtime.pool,
          projectAddress: address,
          recentAnnouncements: runtime.pool.recentAnnouncements ?? [],
          recentPoolEvents: runtime.pool.recentPoolEvents ?? [],
        };
      }

      if (runtime.governance) {
        this.applyGovernanceSummary(address, runtime.governance, mapped);
      }

      // runtime 与 user-position 共用同一隐私策略：points/referrerAddress 仅在 Cookie 会话钱包与 userAddress 完全一致时返回；空字符串是脱敏结果，不是索引延迟。
      this.positionByProject[address] = runtime.userPosition ?? null;
      if (runtime.userPosition?.tokenBalance != null && runtime.userPosition.tokenBalance !== '') {
        const tokenBal = Number(runtime.userPosition.tokenBalance);
        if (Number.isFinite(tokenBal)) {
          this.walletBalance = {
            ...this.walletBalance,
            avm: tokenBal,
          };
        }
      }

      return { detail, runtime };
    },

    async refreshUserPosition(projectAddress: string, options?: { showError?: boolean }) {
      const wallet = this.siweWalletAddress;
      if (!wallet) return null;

      const address = projectAddress.toLowerCase();
      const position = await fetchUserPosition(address, wallet, options);
      const next: UserPosition = {
        ...(this.positionByProject[address] || {}),
        ...position,
        projectAddress: address,
      };
      this.positionByProject[address] = next;

      if (next.tokenBalance != null && next.tokenBalance !== '') {
        const tokenBal = Number(next.tokenBalance);
        if (Number.isFinite(tokenBal)) {
          this.walletBalance = {
            ...this.walletBalance,
            avm: tokenBal,
          };
        }
      }

      return next;
    },

    applyProjectPool(projectAddress: string, pool: ProjectPoolResponse, project?: Project) {
      const address = projectAddress.toLowerCase();
      this.poolByProject[address] = {
        ...pool,
        projectAddress: address,
        recentAnnouncements: pool.recentAnnouncements ?? [],
        recentPoolEvents: pool.recentPoolEvents ?? [],
      };

      const current = project || this.projects.find((item) => item.id === address);
      if (current) {
        const hasLpSplits =
          pool.lpNodeBps != null || pool.lpCreatorBps != null || pool.lpPlatformBps != null;
        const nodeBps = Number(pool.lpNodeBps) || 0;
        const creatorBps = Number(pool.lpCreatorBps) || 0;
        const platformBps = Number(pool.lpPlatformBps) || 0;
        const lpTotal = nodeBps + creatorBps + platformBps || 10000;

        this.updateProject({
          ...current,
          graduationAnnounceTime:
            pool.graduationAnnounceTime != null
              ? Number(pool.graduationAnnounceTime)
              : current.graduationAnnounceTime,
          graduationExecuteAt:
            pool.graduationExecuteAt != null
              ? Number(pool.graduationExecuteAt)
              : current.graduationExecuteAt,
          graduationNotice:
            pool.graduationNotice != null
              ? Number(pool.graduationNotice)
              : current.graduationNotice,
          graduatedPoolId: pool.graduatedPoolId || current.graduatedPoolId,
          graduationAdapter: pool.graduationAdapter || current.graduationAdapter,
          graduationHookOrLock: pool.graduationHookOrLock || current.graduationHookOrLock,
          graduatedAt: pool.graduatedAt != null ? Number(pool.graduatedAt) : current.graduatedAt,
          lpSplits: hasLpSplits
            ? {
                nodes: Math.round((nodeBps / lpTotal) * 100),
                creator: Math.round((creatorBps / lpTotal) * 100),
                platform: Math.round((platformBps / lpTotal) * 100),
              }
            : current.lpSplits,
        });
      }

      const eventMap = new Map<string, TimelineEvent>();
      this.timeline
        .filter((item) => item.projId === address)
        .forEach((event) => {
          eventMap.set(`${event.type}-${event.txHash}-${event.time}`, event);
        });
      mapRuntimeEvents(pool.recentPoolEvents || [], address).forEach((event) => {
        eventMap.set(`${event.type}-${event.txHash}-${event.time}`, event);
      });
      mapGraduationAnnouncements(pool.recentAnnouncements || [], address, {
        stableDecimals: this.publicConfig?.stableTokenDecimals ?? 6,
        referencePrice: this.projects.find((item) => item.id === address)?.currentPrice,
      }).forEach((event) => {
        eventMap.set(`${event.type}-${event.txHash}-${event.time}`, event);
      });
      if (eventMap.size) {
        const events = [...eventMap.values()];
        const other = this.timeline.filter((item) => item.projId !== address);
        this.timeline = [...events, ...other];
      }

      return this.poolByProject[address];
    },

    async loadProjectPool(projectAddress: string) {
      const address = projectAddress.toLowerCase();
      const pool = await fetchProjectPool(address);
      this.applyProjectPool(address, pool);
      return pool;
    },

    applyGovernanceSummary(projectAddress: string, summary: ProjectGovernance, project?: Project) {
      const address = projectAddress.toLowerCase();
      this.governanceByProject[address] = {
        ...summary,
        projectAddress: address,
        proposals: summary.proposals ?? [],
      };

      const mappedProject = project ||
        this.projects.find((item) => item.id === address) || {
          id: address,
          symbol: summary.projectAddress?.slice(0, 6).toUpperCase() || 'TOKEN',
        };

      const mappedProposals = (this.governanceByProject[address].proposals || []).map((item) =>
        mapGovernanceProposal(item, mappedProject, 'en', this.walletAddress || undefined),
      );
      const others = this.proposals.filter((item) => item.projectId !== address);
      this.proposals = [...mappedProposals, ...others];
    },

    async loadGovernanceSummary(projectAddress: string) {
      const address = projectAddress.toLowerCase();
      const [summary, proposals] = await Promise.all([
        fetchProjectGovernanceSummary(address, this.walletAddress || undefined),
        collectAllPages(
          (page, pageSize) => fetchProjectGovernance(address, { page, pageSize }),
          100,
        ),
      ]);
      const project = this.projects.find((item) => item.id === address);
      this.applyGovernanceSummary(address, { ...summary, proposals }, project);
      return { ...summary, proposals };
    },

    async loadAllGovernance() {
      const targets = this.governableProjects;
      if (!targets.length) {
        this.proposals = [];
        this.governanceByProject = {};
        return;
      }

      this.governanceLoading = true;
      try {
        const summaries = await Promise.all(
          targets.map(async (project) => {
            try {
              return await this.loadGovernanceSummary(project.id);
            } catch (error) {
              console.error(`Failed to load governance for ${project.id}`, error);
              return null;
            }
          }),
        );

        const loadedIds = new Set(
          summaries
            .filter((item): item is ProjectGovernance => !!item)
            .map((item) => item.projectAddress.toLowerCase()),
        );
        this.proposals = this.proposals.filter((item) => loadedIds.has(item.projectId));
      } finally {
        this.governanceLoading = false;
      }
    },

    async refreshWalletBalances() {
      if (!this.walletAddress) return;

      try {
        const usdt = await getUsdtBalance(this.walletAddress);
        this.walletBalance = {
          ...this.walletBalance,
          usdt: Number(usdt),
        };
      } catch (error) {
        console.error('Failed to refresh USDT balance', error);
      }
    },

    async refreshTokenBalance(projectAddress: string) {
      if (!this.walletAddress) return 0;

      try {
        const balance = await getTokenBalance(projectAddress, this.walletAddress);
        const tokenBal = Number(balance);
        this.walletBalance = {
          ...this.walletBalance,
          avm: tokenBal,
        };
        // 同步仓位缓存，避免 UI 优先读 projectPosition.tokenBalance 时仍显示旧值
        const address = projectAddress.toLowerCase();
        const existing = this.positionByProject[address];
        if (existing && Number.isFinite(tokenBal)) {
          this.positionByProject[address] = {
            ...existing,
            tokenBalance: String(tokenBal),
          };
        }
        return tokenBal;
      } catch (error) {
        console.error('Failed to refresh token balance', error);
        return 0;
      }
    },

    async fetchPortfolio() {
      if (!this.walletAddress) {
        this.portfolio = null;
        return;
      }

      this.portfolio = await fetchUserPortfolio(this.walletAddress);
      await this.refreshWalletBalances();

      const firstPosition = this.portfolio.positions?.[0];
      if (firstPosition?.tokenBalance) {
        this.walletBalance = {
          ...this.walletBalance,
          avm: Number(firstPosition.tokenBalance),
        };
      }
    },

    async fetchMemberInfo() {
      const wallet = this.siweWalletAddress;
      if (!wallet) {
        this.memberProfile = null;
        this.userPoints = null;
        return;
      }

      this.memberInfoLoading = true;
      try {
        const [member, points] = await Promise.all([fetchMemberMe(), fetchUserPoints(wallet)]);
        this.memberProfile = member;
        this.userPoints = points;
      } catch (error) {
        console.error('Failed to load member info', error);
      } finally {
        this.memberInfoLoading = false;
      }
    },

    async tryBindReferrer() {
      if (!this.walletAddress) return;

      const hasReferrer = !!this.userPoints?.referrerAddress?.trim();
      if (hasReferrer) {
        clearPendingReferral();
        return;
      }

      const pending = loadPendingReferral();
      if (!pending?.referrerAddress && !pending?.inviteCode) return;

      try {
        await this.bindReferrer(pending);
      } catch (error) {
        console.error('Failed to bind referrer', error);
      }
    },

    async bindReferrer(payload: BindReferrerPayload) {
      if (!this.walletAddress) {
        throw new Error('Wallet is not connected');
      }

      await bindReferrerApi(this.walletAddress, payload);
      clearPendingReferral();
      await this.fetchMemberInfo();
    },

    async fetchUserTransactions(pageSize = 100) {
      if (!this.walletAddress) {
        this.userTransactions = [];
        return [];
      }

      this.userTransactionsLoading = true;
      try {
        this.userTransactions = await collectAllPages(
          (page, size) => fetchUserTransactions(this.walletAddress, { page, pageSize: size }),
          pageSize,
        );
        return this.userTransactions;
      } finally {
        this.userTransactionsLoading = false;
      }
    },

    async fetchPledgeHistoryForWallet(pageSize = 100) {
      if (!this.walletAddress) return [];

      const pledgedProjects =
        this.portfolio?.positions?.filter((position) => Number(position.pledgedAmount || 0) > 0) ||
        [];

      const targets =
        pledgedProjects.length > 0
          ? pledgedProjects
          : (this.portfolio?.positions || []).slice(0, 5);

      const results = await Promise.all(
        targets.map(async (position) => {
          try {
            const items = await collectAllPages(
              (page, size) =>
                fetchPledgeHistory(position.projectAddress, {
                  address: this.walletAddress,
                  page,
                  pageSize: size,
                }),
              pageSize,
            );
            return items.map((item) => ({
              item,
              tokenSymbol: position.tokenSymbol || position.projectAddress.slice(0, 8),
            }));
          } catch {
            return [];
          }
        }),
      );

      return results.flat();
    },

    async connectWallet(referralOverride?: PendingReferral) {
      if (this.walletConnecting) return;

      this.walletConnecting = true;
      try {
        const referral = resolveReferralForConnect(referralOverride);
        const address = await connectWallet();
        const { address: normalizedAddress, message: signMessage } = await fetchAuthNonce(address);
        const signature = await personalSign(signMessage, normalizedAddress);
        const loginData = await walletLogin({
          address: normalizedAddress,
          message: signMessage,
          signature,
          referrerAddress: referral?.referrerAddress,
          inviteCode: referral?.inviteCode,
        });
        const chainId = await getChainId();

        // Cookie 会话身份以登录接口返回的 address 为准，后续 user-position 必须原样传递
        this.sessionAuthenticated = true;
        this.authToken = loginData.token || '';
        this.walletAddress = loginData.address || normalizedAddress;
        this.walletChainId = chainId;

        await this.refreshWalletBalances();
        await this.fetchPortfolio();
        await this.fetchMemberInfo();
        await this.tryBindReferrer();
      } finally {
        this.walletConnecting = false;
      }
    },

    async disconnectWallet() {
      try {
        if (this.sessionAuthenticated || this.authToken) {
          await logoutAuth();
        }
      } catch {
        // 忽略退出接口失败
      }

      await disconnectWallet();
      await this.clearLocalSession('logout');
    },

    /** 领取测试稳定币（USDGTest mint） */
    async refillFaucet() {
      if (!this.walletConnected) {
        throw new Error('Wallet is not connected');
      }

      await ensureCorrectChain();
      await mintTestUsdt('10000', this.walletAddress);
      await this.refreshWalletBalances();
    },

    /** 打开当前测试网 Faucet 领取 Gas（ETH） */
    async claimGasFaucet() {
      if (!this.walletConnected) {
        throw new Error('Wallet is not connected');
      }

      if (typeof window !== 'undefined') {
        window.open(TESTNET_FAUCET_URL, '_blank', 'noopener,noreferrer');
      }
      await this.refreshWalletBalances();
      return TESTNET_FAUCET_URL;
    },

    async previewProjectCreate(payload: ProjectPreviewPayload) {
      return previewProject(payload);
    },

    async createProject(
      payload: ProjectPreviewPayload,
      options?: {
        confirm?: (txParams: CreateProjectTxParams) => Promise<boolean>;
      },
    ) {
      if (!this.walletConnected) {
        throw new Error('Wallet is not connected');
      }

      this.assertWritableProtocol();
      await ensureCorrectChain();

      const maxAttempts = 2;
      let lastError: unknown;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          let txParams = await fetchCreateProjectTxParams(payload);
          if (isApprovalRequiredPreflight(txParams)) {
            await submitRequiredApprovals(txParams, {
              expectedAddress: this.walletAddress,
            });
            txParams = await fetchCreateProjectTxParams(payload);
          }

          assertPreflightReadyOrThrow(txParams);
          if (options?.confirm) {
            const confirmed = await options.confirm(txParams);
            if (!confirmed) {
              throw new Error('用户取消创建交易');
            }
          }
          const receipt = await executeTxFlow(txParams, {
            expectedAddress: this.walletAddress,
          });
          const txHash = receipt.transactionHash as string;

          await waitForTxIndexed(txHash);
          await this.fetchProjects();

          const txStatus = await fetchTxStatus(txHash);
          const createdEvent = txStatus.events?.find((item) => item.eventName === 'ProjectCreated');

          return {
            txHash,
            projectAddress: (
              createdEvent?.projectAddress || txStatus.projectAddress
            )?.toLowerCase(),
            maxCreationFee: txParams.maxCreationFee,
            expectedTierVersion: txParams.expectedTierVersion,
            deadline: txParams.deadline,
            scaleTierSnapshot: txParams.scaleTierSnapshot,
          };
        } catch (error: any) {
          lastError = error;
          const msg = String(error?.message || error || '');
          if (msg.includes('用户取消')) {
            throw error;
          }
          if (attempt < maxAttempts && isCreateProjectRefreshError(msg)) {
            message.warning(
              '发射手续费 / 档位版本 / 交易有效期已变化，正在刷新参数后重试，请再次确认',
            );
            continue;
          }
          throw error;
        }
      }

      throw lastError instanceof Error ? lastError : new Error(String(lastError || '创建失败'));
    },

    async quoteBuy(projectAddress: string, cashIn: string): Promise<QuoteBuyResult> {
      return previewBuy(projectAddress, cashIn);
    },

    async quoteBuyByToken(
      projectAddress: string,
      tokenOut: string,
    ): Promise<QuoteBuyByTokenResult> {
      return previewBuyByToken(projectAddress, tokenOut);
    },

    async quoteSell(
      projectAddress: string,
      tokenIn: string,
      userAddress?: string,
      options?: { showError?: boolean },
    ): Promise<QuoteSellResult> {
      return previewSell(projectAddress, userAddress || this.walletAddress, tokenIn, options);
    },

    async quoteSellByCash(
      projectAddress: string,
      cashOut: string,
      userAddress?: string,
      options?: { showError?: boolean },
    ): Promise<QuoteSellByCashResult> {
      return previewSellByCash(projectAddress, userAddress || this.walletAddress, cashOut, options);
    },

    async quoteUnpledge(
      projectAddress: string,
      tokenAmount: string,
      userAddress?: string,
    ): Promise<QuoteUnpledgeResult> {
      return previewUnpledge(projectAddress, userAddress || this.walletAddress, tokenAmount);
    },

    async executeProjectAction(
      projectAddress: string,
      action: ProjectAction,
      params: Record<string, string | number | boolean> = {},
    ) {
      if (!this.walletConnected) {
        throw new Error('Wallet is not connected');
      }

      this.assertWritableProtocol();
      if (
        (action === 'trigger_graduation' ||
          action === 'cancel_graduation' ||
          action === 'execute_graduation' ||
          action === 'collect_and_distribute') &&
        !this.graduationEnabled
      ) {
        throw new Error(
          this.publicConfig?.graduationDisabledReason || '当前网络未开放毕业及 LP 手续费领取',
        );
      }
      if (action === 'trigger_graduation' || action === 'cancel_graduation') {
        const issuer = this.getProjectById(projectAddress)?.creatorAddress;
        if (
          issuer &&
          this.walletAddress &&
          issuer.toLowerCase() !== this.walletAddress.toLowerCase()
        ) {
          throw new Error(
            action === 'cancel_graduation'
              ? '仅项目发行方可以取消毕业公告'
              : '仅项目发行方可以发起毕业公告',
          );
        }
      }
      this.actionLoading = true;
      try {
        await ensureCorrectChain();
        let txParams = await fetchActionTxParams(projectAddress, action, params);

        if (isApprovalRequiredPreflight(txParams)) {
          await submitRequiredApprovals(txParams, {
            expectedAddress: this.walletAddress,
          });
          txParams = await fetchActionTxParams(projectAddress, action, params);
        }

        assertPreflightReadyOrThrow(txParams);

        const receipt = await executeTxFlow(txParams, {
          expectedAddress: this.walletAddress,
        });
        const txHash = receipt.transactionHash as string;

        try {
          await waitForTxIndexed(txHash, { timeoutMs: 90000 });
        } catch {
          message.warning('交易已上链，索引同步中，请稍后刷新');
        }

        const refreshTasks: Promise<unknown>[] = [
          this.loadProjectDetail(projectAddress),
          this.fetchPortfolio(),
          this.refreshWalletBalances(),
        ];

        if (
          action === 'subscribe_node' ||
          action === 'claim_unlocked' ||
          action === 'claim_alt_token' ||
          action === 'claim_fees' ||
          action === 'claim_taxes' ||
          action === 'lock_node'
        ) {
          refreshTasks.push(this.refreshUserPosition(projectAddress, { showError: false }));
        }

        if (
          action === 'trigger_graduation' ||
          action === 'cancel_graduation' ||
          action === 'execute_graduation' ||
          action === 'collect_and_distribute'
        ) {
          refreshTasks.push(this.loadProjectPool(projectAddress));
        }

        if (
          action === 'buy' ||
          action === 'sell' ||
          action === 'pledge_buy' ||
          action === 'unpledge' ||
          action === 'claim_unlocked' ||
          action === 'claim_alt_token' ||
          action === 'claim_refund' ||
          action === 'claim_fees' ||
          action === 'claim_taxes' ||
          action === 'lock_node'
        ) {
          refreshTasks.push(this.refreshTokenBalance(projectAddress));
        }

        if (
          action === 'subscribe_node' ||
          action === 'buy' ||
          action === 'sell' ||
          action === 'pledge_buy' ||
          action === 'unpledge'
        ) {
          refreshTasks.push(this.fetchUserTransactions());
        }

        const refreshResults = await Promise.allSettled(refreshTasks);
        const refreshErrors = refreshResults
          .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
          .map((result) => result.reason);
        if (refreshErrors.length) {
          console.warn('Transaction succeeded but post-transaction refresh failed', refreshErrors);
          message.warning('交易已成功，但部分数据刷新失败，请稍后手动刷新');
        }

        return txHash;
      } finally {
        this.actionLoading = false;
      }
    },

    markMessageRead(id: string) {
      this.messages = this.messages.map((item) =>
        item.id === id ? { ...item, unread: false } : item,
      );
    },

    async voteProposal(projectId: string, proposalId: string, support: boolean) {
      await this.executeProjectAction(projectId, 'vote', {
        proposalId: Number(proposalId),
        support,
      });
      await this.loadGovernanceSummary(projectId);
    },

    async tallyProposal(projectId: string, proposalId: string) {
      await this.executeProjectAction(projectId, 'tally_votes', { proposalId });
      await this.loadGovernanceSummary(projectId);
    },

    async executeProposal(projectId: string, proposalId: string) {
      await this.executeProjectAction(projectId, 'execute_proposal', { proposalId });
      await this.loadGovernanceSummary(projectId);
      await this.loadProjectDetail(projectId);
    },

    async createOnChainProposal(projectId: string, paramId: number, newValue: string) {
      const address = projectId.toLowerCase();
      const project = this.projects.find((item) => item.id === address);

      const [detail, runtime, curve] = await Promise.all([
        fetchProjectDetail(address),
        fetchProjectRuntime(address, this.siweWalletAddress || undefined),
        fetchProjectCurve(address).catch(() => null),
      ]);

      const mappedProject = mapProjectDetail(detail, runtime.fees, runtime.pool, {
        curvePoints: curve?.points,
      });
      this.updateProject(mappedProject);

      if (runtime.governance) {
        this.applyGovernanceSummary(address, runtime.governance, mappedProject || project);
      }

      if (
        mappedProject.lifecycleState !== 'trading' &&
        mappedProject.lifecycleState !== 'graduated'
      ) {
        throw new Error('只有交易中或已毕业的项目可发起治理提案');
      }

      if (mappedProject.lifecycleState === 'trading' && (paramId === 10 || paramId === 11)) {
        throw new Error('参数 10/11 仅毕业后可提案');
      }

      if (paramId < 4 || paramId > 13) {
        throw new Error('治理仅开放 paramId 4-13；费率 1-3 已禁用');
      }

      if (runtime.governance?.currentUserCanPropose === false) {
        throw new Error('仅完整节点持有人可发起提案');
      }

      const unfinishedSameParam = (runtime.governance?.proposals || []).some(
        (proposal) =>
          Number(proposal.paramId) === paramId &&
          UNFINISHED_PROPOSAL_STATUSES.has(proposal.status.toLowerCase()),
      );
      if (unfinishedSameParam) {
        throw new Error('该参数已有未结束提案，请等待前一个提案结束后再创建');
      }

      const validation = validateGovernanceProposalInput(paramId, newValue, detail, runtime.fees);
      if (!validation.ok) {
        throw new Error(validation.messageZh || '提案参数无效');
      }

      await this.executeProjectAction(projectId, 'create_proposal', {
        paramId,
        newValue,
      });
      await this.loadGovernanceSummary(projectId);
    },

    updateProject(updatedProj: Project) {
      const exists = this.projects.some((p) => p.id === updatedProj.id);
      if (exists) {
        this.projects = this.projects.map((p) => (p.id === updatedProj.id ? updatedProj : p));
      } else {
        this.projects = [updatedProj, ...this.projects];
      }
    },

    triggerSmokeRun() {
      this.auditLogs = [
        {
          id: `audit-s-${Date.now()}`,
          module: 'SMOKE_RUN',
          message: 'Operations panel is not connected to admin APIs in SeedX v1 frontend.',
          status: 'info',
          timestamp: new Date().toLocaleTimeString(),
        },
        ...this.auditLogs,
      ];
    },

    triggerIndexRebuild() {
      this.auditLogs = [
        {
          id: `audit-i-${Date.now()}`,
          module: 'INDEXER',
          message: 'Manual index rebuild is managed by admin backend.',
          status: 'info',
          timestamp: new Date().toLocaleTimeString(),
        },
        ...this.auditLogs,
      ];
    },

    triggerRpcPing() {
      this.auditLogs = [
        {
          id: `audit-p-${Date.now()}`,
          module: 'RPC_SAMPLE',
          message: `RPC endpoint: ${this.publicConfig?.rpcUrl || 'unknown'}`,
          status: 'success',
          timestamp: new Date().toLocaleTimeString(),
        },
        ...this.auditLogs,
      ];
    },

    triggerMultisigSign(id: string) {
      this.auditLogs = [
        {
          id: `audit-m-${Date.now()}`,
          module: 'MULTISIG',
          message: `Multisig action ${id} is admin-only in SeedX v1.`,
          status: 'info',
          timestamp: new Date().toLocaleTimeString(),
        },
        ...this.auditLogs,
      ];
    },
  },
});
