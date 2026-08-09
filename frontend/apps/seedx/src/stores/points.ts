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
  PointLedgerItem,
  PointLevelHistoryItem,
  PointRules,
  TeamMemberItem,
  TeamPointsSummary,
  UserPointsSummary,
} from '@/types/api';

export const PAGE_SIZE = 20;

interface PagedState<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  loading: boolean;
}

function createPagedState<T>(): PagedState<T> {
  return { items: [], total: 0, limit: PAGE_SIZE, offset: 0, loading: false };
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
      return useLaunchpadStore().walletAddress;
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

    async fetchLedgerPage(offset = 0, filters?: FetchPointLedgerParams) {
      const address = this.currentAddress();
      if (!address) return;

      if (filters) this.ledgerFilters = { ...filters };

      this.ledger.loading = true;
      try {
        const res = await fetchPointLedger(address, {
          ...this.ledgerFilters,
          limit: this.ledger.limit,
          offset,
        });
        this.ledger.items = res.items || [];
        this.ledger.total = res.total || 0;
        this.ledger.offset = offset;
      } finally {
        this.ledger.loading = false;
      }
    },

    async fetchLevelHistoryPage(offset = 0) {
      const address = this.currentAddress();
      if (!address) return;

      this.levelHistory.loading = true;
      try {
        const res = await fetchPointLevelHistory(address, {
          limit: this.levelHistory.limit,
          offset,
        });
        this.levelHistory.items = res.items || [];
        this.levelHistory.total = res.total || 0;
        this.levelHistory.offset = offset;
      } finally {
        this.levelHistory.loading = false;
      }
    },

    async fetchReferralsPage(offset = 0) {
      const address = this.currentAddress();
      if (!address) return;

      this.referrals.loading = true;
      try {
        const res = await fetchDirectReferrals(address, {
          limit: this.referrals.limit,
          offset,
        });
        this.referrals.items = res.items || [];
        this.referrals.total = res.total || 0;
        this.referrals.offset = offset;
      } finally {
        this.referrals.loading = false;
      }
    },

    async fetchTeamMembersPage(offset = 0, filters?: FetchTeamMembersParams) {
      const address = this.currentAddress();
      if (!address) return;

      if (filters) this.teamMemberFilters = { ...filters };

      this.teamMembers.loading = true;
      try {
        const res = await fetchTeamMembers(address, {
          ...this.teamMemberFilters,
          limit: this.teamMembers.limit,
          offset,
        });
        this.teamMembers.items = res.items || [];
        this.teamMembers.total = res.total || 0;
        this.teamMembers.offset = offset;
      } finally {
        this.teamMembers.loading = false;
      }
    },

    async fetchContributionsPage(offset = 0, filters?: FetchTeamContributionsParams) {
      const address = this.currentAddress();
      if (!address) return;

      if (filters) this.contributionFilters = { ...filters };

      this.contributions.loading = true;
      try {
        const res = await fetchTeamContributions(address, {
          ...this.contributionFilters,
          limit: this.contributions.limit,
          offset,
        });
        this.contributions.items = res.items || [];
        this.contributions.total = res.total || 0;
        this.contributions.offset = offset;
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
