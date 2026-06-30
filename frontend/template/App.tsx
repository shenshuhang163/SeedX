/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  Sparkles, Grid, Layers, Cpu, Award, MessageSquare, AlertTriangle, 
  Settings, ArrowUpRight, HelpCircle, RefreshCw, X, CheckSquare 
} from 'lucide-react';
import Navbar from './components/Navbar';
import ProjectListTable from './components/ProjectListTable';
import HomeNarrative from './components/HomeNarrative';
import CreateProject from './components/CreateProject';
import ProjectDetail from './components/ProjectDetail';
import Governance from './components/Governance';
import Dashboard from './components/Dashboard';
import AdminPanel from './components/AdminPanel';
import { useLanguage } from './LanguageContext';
import { useTheme } from './ThemeContext';

import { Project, Proposal, Message, Badge, TxHistory, AdminSystemStatus, AuditLog } from './types';
import { 
  mockProjects, mockProposals, mockActivityTimeline, mockTransactions, 
  mockBadges, mockMessages, initialAdminStatus, mockAuditLogs 
} from './data';

export default function App() {
  const { lang, t, localizeProject, localizeMessage } = useLanguage();
  const { theme } = useTheme();

  // Navigation State
  const [currentTab, setTab] = useState<string>('home');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  // Synchronized Mock Database Engine States
  const [projects, setProjects] = useState<Project[]>(mockProjects);
  const [proposals, setProposals] = useState<Proposal[]>(mockProposals);
  const [timeline, setTimeline] = useState<any[]>(mockActivityTimeline);
  const [transactions, setTransactions] = useState<TxHistory[]>(mockTransactions);
  const [badges, setBadges] = useState<Badge[]>(mockBadges);
  const [messages, setMessages] = useState<Message[]>(mockMessages);
  const [systemStatus, setSystemStatus] = useState<AdminSystemStatus>(initialAdminStatus);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(mockAuditLogs);

  // Simulated provider wallet
  const [walletConnected, setWalletConnected] = useState<boolean>(true);
  const [walletBalance, setWalletBalance] = useState<{ usdc: number; avm: number }>({
    usdc: 15400.0,
    avm: 250.0
  });

  // Project explorer filters state
  const [projectFilter, setProjectFilter] = useState<'all' | 'node' | 'curve' | 'graduated'>('all');

  // Messages modal visibility state
  const [showMsgBox, setShowMsgBox] = useState(false);

  // Sync auto block-height incrementor to simulate on-chain feeling
  useEffect(() => {
    const timer = setInterval(() => {
      setSystemStatus((prev) => ({
        ...prev,
        blockHeight: prev.blockHeight + 1,
        lastSyncTime: new Date().toLocaleTimeString()
      }));
    }, 8000);
    return () => clearInterval(timer);
  }, []);

  // Update central wallet
  const handleUpdateWallet = (uDiff: number, aDiff: number) => {
    setWalletBalance((prev) => ({
      usdc: Math.max(0, prev.usdc + uDiff),
      avm: Math.max(0, prev.avm + aDiff)
    }));
  };

  // Trigger faucet refill
  // Trigger faucet refill
  const handleRefillFaucet = () => {
    setWalletBalance((prev) => ({ ...prev, usdc: prev.usdc + 10000 }));
    alert(lang === 'zh' 
      ? '已成功向您的个人钱包注入 10,000 USDC 的模拟资金用于演习联合曲线！' 
      : '$10,000 simulated USDC credited to your active wallet for testing curves!');
  };

  // Claim yield payouts
  const handleClaimFees = (amount: number) => {
    setWalletBalance((prev) => ({ ...prev, usdc: prev.usdc + amount }));
  };

  // Handle active project selection from lists
  const handleSelectProject = (projId: string) => {
    setSelectedProjectId(projId);
    setTab(`project:${projId}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Handle new project launch deployment
  const handleProjectCreated = (newProj: Project) => {
    setProjects((prev) => [newProj, ...prev]);
    
    // Add timeline record
    const tEvent = {
      id: `timeline-sim-init-${Date.now()}`,
      projId: newProj.id,
      type: 'Deploy',
      name: 'Launch Deployment',
      msg: `${newProj.name} successfully deployed and structured. Total emission target $${newProj.targetAmount.toLocaleString()}.`,
      time: 'Just now',
      icon: 'Sparkles'
    };
    setTimeline((prev) => [tEvent, ...prev]);

    // Push platform message
    const pMsg: Message = {
      id: `msg-sim-${Date.now()}`,
      category: 'project',
      title: 'New Token Deployed',
      content: `${newProj.name} (${newProj.symbol}) parameter standard locked on AVM router!`,
      time: 'Just now',
      unread: true,
      projectSymbol: newProj.symbol
    };
    setMessages((prev) => [pMsg, ...prev]);

    // Route back to projects lists
    setTab('projects');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Submit on-chain Proposal Parameter
  const handleCreateProposal = (newProp: Proposal) => {
    setProposals((prev) => [newProp, ...prev]);
    
    // Push platform message
    const pMsg: Message = {
      id: `msg-sim-prop-${Date.now()}`,
      category: 'governance',
      title: 'New Ballot Broadcasted',
      content: `Global ballot proposed: ${newProp.title}. Voting active.`,
      time: 'Just now',
      unread: true,
      projectSymbol: newProp.projectSymbol
    };
    setMessages((prev) => [pMsg, ...prev]);
  };

  // Execute Proposal Vote count
  const handleVote = (proposalId: string, type: 'for' | 'against') => {
    if (!walletConnected) {
      alert(lang === 'zh' 
        ? '模拟投票操作需要首先连接您的模拟钱包。' 
        : 'Simulating governance loops requires a connected Wallet.');
      return;
    }

    // User weight: 400,000 votes backing stakings
    setProposals((prev) =>
      prev.map((prop) => {
        if (prop.id === proposalId) {
          const updatedProp = {
            ...prop,
            votesFor: type === 'for' ? prop.votesFor + 420000 : prop.votesFor,
            votesAgainst: type === 'against' ? prop.votesAgainst + 420000 : prop.votesAgainst
          };

          // Auto-resolution if vote ratio exceeds quorum metrics
          if (updatedProp.votesFor > 18000000) {
            updatedProp.status = 'executed';
            
            // Add custom log to admin systems
            const audit: AuditLog = {
              id: `audit-${Date.now()}`,
              module: 'GOV_EXEC',
              message: `Proposal #${prop.id.slice(-4)} (${prop.title}) successfully executed parameters adjustments on-chain.`,
              status: 'success',
              timestamp: new Date().toLocaleTimeString()
            };
            setAuditLogs((prev) => [audit, ...prev]);
          }

          return updatedProp;
        }
        return prop;
      })
    );

    // Unlock Democracy Achievement Award
    setBadges((prev) =>
      prev.map((b) => {
        if (b.id === 'badge-4') {
          return { ...b, unlocked: true, unlockedAt: new Date().toISOString().slice(0, 10) };
        }
        return b;
      })
    );
  };

  // Simulated Admin commands implementations (Section 14)
  const handleTriggerSmokeRun = () => {
    const audit: AuditLog = {
      id: `audit-s-${Date.now()}`,
      module: 'SMOKE_RUN',
      message: 'On-chain Gas safety check loops completed. Reentrancy buffers checked. Zero vulnerabilities found.',
      status: 'success',
      timestamp: new Date().toLocaleTimeString()
    };
    setAuditLogs((prev) => [audit, ...prev]);
  };

  const handleTriggerIndexRebuild = () => {
    const audit: AuditLog = {
      id: `audit-i-${Date.now()}`,
      module: 'INDEXER',
      message: `Manual database sweeps forced at block: ${systemStatus.blockHeight}. Index schemas aligned.`,
      status: 'info',
      timestamp: new Date().toLocaleTimeString()
    };
    setAuditLogs((prev) => [audit, ...prev]);
    setSystemStatus((prev) => ({ ...prev, blockHeight: prev.blockHeight + 12 }));
  };

  const handleTriggerRpcPing = () => {
    const audit: AuditLog = {
      id: `audit-p-${Date.now()}`,
      module: 'RPC_SAMPLE',
      message: `Probing US-East network. Latitude returned 14ms. Master routers syncing healthy.`,
      status: 'success',
      timestamp: new Date().toLocaleTimeString()
    };
    setAuditLogs((prev) => [audit, ...prev]);
  };

  const handleTriggerMultisigSign = (id: string) => {
    const audit: AuditLog = {
      id: `audit-m-${Date.now()}`,
      module: 'MULTISIG',
      message: `Multi-sig transition package #${id.slice(-2)} successfully approved and executed.`,
      status: 'success',
      timestamp: new Date().toLocaleTimeString()
    };
    setAuditLogs((prev) => [audit, ...prev]);
  };

  // Helper filters for listing
  const filteredProjects = projects.filter((p) => {
    if (projectFilter === 'all') return true;
    if (projectFilter === 'node') return p.status === 'node_sale';
    if (projectFilter === 'curve') return p.status === 'curve_trading';
    if (projectFilter === 'graduated') return p.status === 'graduated';
    return true;
  });

  const selectedProj = projects.find((p) => p.id === selectedProjectId);

  return (
    <div className={`min-h-screen relative font-sans overflow-x-hidden pb-16 transition-all duration-500 ${theme.bgColor} ${theme.textColor} ${theme.isLight ? 'selection:bg-indigo-200 selection:text-slate-900' : 'selection:bg-[#7cf7c3] selection:text-slate-900'}`}>
      
      {/* Background static elegant mesh spheres */}
      <div className={`absolute top-0 right-1/4 w-[500px] h-[500px] rounded-full blur-[140px] pointer-events-none -z-10 transition-all duration-1000 ${theme.glow1}`}></div>
      <div className={`absolute bottom-1/4 left-10 w-[600px] h-[600px] rounded-full blur-[140px] pointer-events-none -z-10 transition-all duration-1000 ${theme.glow2}`}></div>

      {/* Floating Sticky Navigation Bar */}
      <Navbar 
        currentTab={currentTab} 
        setTab={(tabId) => {
          setTab(tabId);
          setSelectedProjectId(null);
        }}
        walletConnected={walletConnected}
        setWalletConnected={setWalletConnected}
        walletBalance={walletBalance}
      />

      {/* Main Page Layout Wrapper */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-12 relative z-10 transition-all duration-300">
        
        {/* TAB CORE ROUTING COMPILER */}
        {currentTab === 'home' && (
          <HomeNarrative 
            setTab={setTab} 
            setSelectedProjectId={handleSelectProject} 
            projects={projects}
          />
        )}

        {/* PROJECTS EXPLORER SCREEN */}
        {currentTab === 'projects' && (
          <div className="space-y-6 animate-fade-in text-left">
            <ProjectListTable 
              projects={projects}
              onSelectProject={handleSelectProject}
            />
          </div>
        )}

        {/* ACTION: CREATE ONBOARDING ENGINE */}
        {currentTab === 'create' && (
          <CreateProject 
            onProjectCreated={handleProjectCreated}
            walletConnected={walletConnected}
            triggerWalletConnect={() => setWalletConnected(true)}
            activeCreatorAddress="0xDemoWallet...99AA"
          />
        )}

        {/* DECISION HALL: GOVERNANCE VIEW */}
        {currentTab === 'governance' && (
          <Governance 
            proposals={proposals}
            projects={projects}
            walletConnected={walletConnected}
            onVote={handleVote}
            onCreateProposal={handleCreateProposal}
            userVotingPower={2400000} // Custom staker power
          />
        )}

        {/* USER UTILITY SYSTEM: DASHBOARD */}
        {currentTab === 'dashboard' && (
          <Dashboard 
            walletConnected={walletConnected}
            walletBalance={walletBalance}
            onRefillFaucet={handleRefillFaucet}
            onClaimFees={handleClaimFees}
            projects={projects}
            badges={badges}
            transactions={transactions}
          />
        )}

        {/* SYSTEM INTEGRITY OPERATIONS */}
        {currentTab === 'admin' && (
          <AdminPanel 
            systemStatus={systemStatus}
            auditLogs={auditLogs}
            onTriggerSmokeRun={handleTriggerSmokeRun}
            onTriggerIndexRebuild={handleTriggerIndexRebuild}
            onTriggerRpcPing={handleTriggerRpcPing}
            onTriggerMultisigSign={handleTriggerMultisigSign}
          />
        )}

        {/* PROJECT COCKPIT DIRECT SWITCHES */}
        {currentTab.startsWith('project:') && selectedProj && (
          <ProjectDetail 
            project={selectedProj}
            onBack={() => setTab('projects')}
            walletConnected={walletConnected}
            walletBalance={walletBalance}
            onUpdateWallet={handleUpdateWallet}
            onAddTransaction={(tx) => setTransactions((prev) => [tx, ...prev])}
            onUpdateProject={(updatedProj) => {
              setProjects((prev) => prev.map((p) => p.id === updatedProj.id ? updatedProj : p));
              // Also update focus selected pointer if it matches
              if (selectedProjectId === updatedProj.id) {
                setSelectedProjectId(updatedProj.id);
              }
            }}
            timeline={timeline}
            onAddTimelineEvent={(e) => setTimeline((prev) => [e, ...prev])}
            transactions={transactions}
          />
        )}

      </main>

      {/* FLOATING SYSTEMS NOTIFICATIONS MODULE WIDGET */}
      <div className="fixed bottom-6 right-6 z-45">
        <button
          onClick={() => setShowMsgBox(!showMsgBox)}
          id="messages-floating-trigger"
          className="relative w-12 h-12 rounded-full bg-[#111827] border border-white/10 flex items-center justify-center text-slate-350 hover:text-white hover:border-white/20 transition-all shadow-xl hover:scale-105"
        >
          <MessageSquare className="w-5 h-5" />
          {messages.filter((m) => m.unread).length > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 rounded-full text-[9px] font-mono font-bold flex items-center justify-center text-white scale-90">
              {messages.filter((m) => m.unread).length}
            </span>
          )}
        </button>

        {showMsgBox && (
          <div className="absolute bottom-16 right-0 w-80 sm:w-96 rounded-2xl bg-[#090d16]/95 border border-white/10 shadow-2xl p-5 space-y-4 text-left backdrop-blur-md">
            <div className="flex items-center justify-between border-b border-white/5 pb-2">
              <span className="font-bold text-xs uppercase tracking-wider font-mono text-sky-400">{t('notif.title')}</span>
              <button 
                onClick={() => setShowMsgBox(false)}
                className="p-1 rounded bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-3 max-h-[280px] overflow-y-auto pr-1">
              {messages.map((m) => {
                const localizedMsg = localizeMessage(m);
                return (
                  <div 
                    key={localizedMsg.id} 
                    onClick={() => {
                      // Mark as read dynamically
                      setMessages((prev) => prev.map((item) => item.id === localizedMsg.id ? { ...item, unread: false } : item));
                    }}
                    className={`p-3 rounded-xl border font-sans text-xs text-left cursor-pointer transition-all ${
                      localizedMsg.unread 
                        ? 'bg-sky-500/[0.03] border-sky-500/20 shadow-md' 
                        : 'bg-white/[0.01] border-white/5 opacity-80'
                    }`}
                  >
                    <div className="flex justify-between items-center text-[9px] font-mono text-slate-500 mb-1">
                      <span className="uppercase tracking-widest">{localizedMsg.category === 'project' ? t('nav.projects') : t('nav.governance')}</span>
                      <span>{localizedMsg.time}</span>
                    </div>
                    <h5 className="font-bold text-white mb-0.5">{localizedMsg.title}</h5>
                    <p className="text-slate-400 leading-relaxed text-[11px]">{localizedMsg.content}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Institutional brand corporate footer */}
      <footer className="mt-24 border-t border-white/5 pt-8 pb-12 max-w-7xl mx-auto text-center space-y-3 font-mono text-[10px] text-slate-650">
        <div>{lang === 'zh' ? 'AVM 去中心化资产发射架构标准 • 概念展第三版' : 'AVM Decentered Launch Architecture Standard • Scheme 3 Showcase'}</div>
        <div className="text-slate-500">{lang === 'zh' ? '动态强制执行准备金刚底承兑。模拟沙箱测试环境。' : 'Autonomous reserve parameters enforced dynamically. Simulated sandbox environment.'}</div>
      </footer>
    </div>
  );
}

