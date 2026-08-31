import { defineStore } from 'pinia';

import {
  fetchDirectReferrals,
  fetchPointLedger,
  fetchPointLevelHistory,
  fetchPointRules,
  fetchTeamContributions,
  fetchTeamMembers,
  fetchTeamSummary,
  fetchUserPoints,
} from '@/api';
import { useLaunchpadStore } from '@/stores/launchpad';
import type {
  DirectReferralItem,
  FetchPointLedgerParams,
  FetchTeamContributionsParams,
  FetchTeamMembersParams,
  PaginatedResponse,
  PointLedgerItem,
  PointLevelHistoryItem,
  PointRules,
  TeamMemberItem,
  TeamPointsSummary,
  UserPointsSummary,
} from '@/types/api';

import { normalizePageMeta } from '@/utils/pagination';

export const PAGE_SIZE = 20;

interface PagedState<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  loading: boolean;
}

function createPagedState<T>(): PagedState<T> {
  return {
    items: [],
    total: 0,
    page: 1,
    pageSize: PAGE_SIZE,
    totalPages: 0,
    hasPreviousPage: false,
    hasNextPage: false,
    loading: false,
  };
}

function applyPage<T>(state: PagedState<T>, res: PaginatedResponse<T>, page: number) {
  const meta = normalizePageMeta(res, page, state.pageSize);
  state.items = res.items || [];
  state.total = meta.total;
  state.page = meta.page;
  state.pageSize = meta.pageSize;
  state.totalPages = meta.totalPages;
  state.hasPreviousPage = meta.hasPreviousPage;
  state.hasNextPage = meta.hasNextPage;
}

export const usePointsStore = defineStore('points', {
  state: () => ({
    rules: null as PointRules | null,
    rulesLoading: false,
    summary: null as UserPointsSummary | null,
    summaryLoading: false,
    teamSummary: null as TeamPointsSummary | null,
    teamSummaryLoading: false,
    ledger: createPagedState<PointLedgerItem>(),
    ledgerFilters: {} as FetchPointLedgerParams,
    levelHistory: createPagedState<PointLevelHistoryItem>(),
    referrals: createPagedState<DirectReferralItem>(),
    teamMembers: createPagedState<TeamMemberItem>(),
    teamMemberFilters: {} as FetchTeamMembersParams,
    contributions: createPagedState<PointLedgerItem>(),
    contributionFilters: {} as FetchTeamContributionsParams,
  }),

  getters: {
    personalLevels: (state) => state.rules?.personalLevels || [],
    teamRewardTiers: (state) => state.rules?.teamRewardTiers || [],
    isTeamLeader: (state) =>
      state.teamSummary?.isTeamLeader ?? state.summary?.isTeamLeader ?? false,
    currentTeamRewardBps: (state) =>
      state.teamSummary?.currentRewardRateBps ?? state.summary?.teamRewardRateBps ?? 0,
  },

  actions: {
    currentAddress() {
      return useLaunchpadStore().siweWalletAddress;
    },

    async fetchRules(force = false) {
      if (this.rules && !force) return this.rules;

      this.rulesLoading = true;
      try {
        this.rules = await fetchPointRules();
        return this.rules;
      } finally {
        this.rulesLoading = false;
      }
    },

    async fetchSummary() {
      const address = this.currentAddress();
      if (!address) {
        this.summary = null;
        return null;
      }

      this.summaryLoading = true;
      try {
        this.summary = await fetchUserPoints(address);
        return this.summary;
      } finally {
        this.summaryLoading = false;
      }
    },

    async fetchTeam() {
      const address = this.currentAddress();
      if (!address) {
        this.teamSummary = null;
        return null;
      }

      this.teamSummaryLoading = true;
      try {
        this.teamSummary = await fetchTeamSummary(address);
        return this.teamSummary;
      } finally {
        this.teamSummaryLoading = false;
      }
    },

    async fetchLedgerPage(page = 1, filters?: FetchPointLedgerParams) {
      const address = this.currentAddress();
      if (!address) return;

      if (filters) this.ledgerFilters = { ...filters };

      this.ledger.loading = true;
      try {
        const res = await fetchPointLedger(address, {
          ...this.ledgerFilters,
          page,
          pageSize: this.ledger.pageSize,
        });
        applyPage(this.ledger, res, page);
      } finally {
        this.ledger.loading = false;
      }
    },

    async fetchLevelHistoryPage(page = 1) {
      const address = this.currentAddress();
      if (!address) return;

      this.levelHistory.loading = true;
      try {
        const res = await fetchPointLevelHistory(address, {
          page,
          pageSize: this.levelHistory.pageSize,
        });
        applyPage(this.levelHistory, res, page);
      } finally {
        this.levelHistory.loading = false;
      }
    },

    async fetchReferralsPage(page = 1) {
      const address = this.currentAddress();
      if (!address) return;

      this.referrals.loading = true;
      try {
        const res = await fetchDirectReferrals(address, {
          page,
          pageSize: this.referrals.pageSize,
        });
        applyPage(this.referrals, res, page);
      } finally {
        this.referrals.loading = false;
      }
    },

    async fetchTeamMembersPage(page = 1, filters?: FetchTeamMembersParams) {
      const address = this.currentAddress();
      if (!address) return;

      if (filters) this.teamMemberFilters = { ...filters };

      this.teamMembers.loading = true;
      try {
        const res = await fetchTeamMembers(address, {
          ...this.teamMemberFilters,
          page,
          pageSize: this.teamMembers.pageSize,
        });
        applyPage(this.teamMembers, res, page);
      } finally {
        this.teamMembers.loading = false;
      }
    },

    async fetchContributionsPage(page = 1, filters?: FetchTeamContributionsParams) {
      const address = this.currentAddress();
      if (!address) return;

      if (filters) this.contributionFilters = { ...filters };

      this.contributions.loading = true;
      try {
        const res = await fetchTeamContributions(address, {
          ...this.contributionFilters,
          page,
          pageSize: this.contributions.pageSize,
        });
        applyPage(this.contributions, res, page);
      } finally {
        this.contributions.loading = false;
      }
    },

    async loadOverview() {
      await Promise.all([this.fetchRules(), this.fetchSummary(), this.fetchTeam()]);
    },

    resetUserData() {
      this.summary = null;
      this.teamSummary = null;
      this.ledger = createPagedState<PointLedgerItem>();
      this.levelHistory = createPagedState<PointLevelHistoryItem>();
      this.referrals = createPagedState<DirectReferralItem>();
      this.teamMembers = createPagedState<TeamMemberItem>();
      this.contributions = createPagedState<PointLedgerItem>();
      this.ledgerFilters = {};
      this.teamMemberFilters = {};
      this.contributionFilters = {};
    },
  },
});
