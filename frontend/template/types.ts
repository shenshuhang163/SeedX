/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ProjectStatus = 'upcoming' | 'node_sale' | 'curve_trading' | 'graduated';

export interface Project {
  id: string;
  name: string;
  symbol: string;
  description: string;
  details: string;
  status: ProjectStatus;
  textColor: string;      // e.g., 'text-sky-300'
  accentColor: string;    // e.g., '#9be7ff'
  borderColor: string;    // e.g., 'border-sky-500/20'
  bgGradient: string;     // e.g., 'from-sky-950/30'
  radialBg: string;       // e.g., 'radial-gradient(circle at 50% 50%, rgba(155,231,255,0.15) 0%, transparent 70%)'
  currentPrice: number;
  floorPrice: number;
  supply: number;
  maxSupply: number;
  raisedAmount: number;
  targetAmount: number;
  nodePrice: number;
  totalNodes: number;
  soldNodes: number;
  pledgeApy: number;
  totalPledged: number;
  lpSplits: {
    nodes: number;
    creator: number;
    platform: number;
  };
  creatorAddress: string;
  brandImage?: string;
  // Professional trading list optional metrics
  volume24h?: number;
  marketCap?: number;
  holdersCount?: number;
  aboveFloor?: number;
  rankMultiplier?: string;
  ageString?: string;
  isVerified?: boolean;
}

export interface Proposal {
  id: string;
  projectId: string;
  projectSymbol: string;
  title: string;
  description: string;
  status: 'active' | 'queued' | 'executed' | 'defeated';
  votesFor: number;
  votesAgainst: number;
  endTime: string;
  proposer: string;
  category: 'parameter' | 'fee_split';
  splitNodes?: number;
  splitCreator?: number;
  splitPlatform?: number;
}

export interface Message {
  id: string;
  category: 'platform' | 'project' | 'governance' | 'rewards' | 'risk';
  title: string;
  content: string;
  time: string;
  unread: boolean;
  projectSymbol?: string;
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  unlocked: boolean;
  unlockedAt?: string;
  icon: string; // lucide icon identifier
}

export interface TxHistory {
  id: string;
  type: 'buy' | 'sell' | 'node_buy' | 'pledge' | 'unpledge' | 'vote';
  projectSymbol: string;
  amount: string;
  valueUsd: string;
  userAddress: string;
  status: 'success' | 'pending';
  timestamp: string;
  txHash: string;
}

export interface AdminSystemStatus {
  mysqlHealthy: boolean;
  workerOnline: boolean;
  rpcSynced: boolean;
  smokePassed: boolean;
  multisigReady: boolean;
  blockHeight: number;
  lastSyncTime: string;
}

export interface AuditLog {
  id: string;
  module: string;
  message: string;
  status: 'info' | 'success' | 'warning' | 'error';
  timestamp: string;
}
