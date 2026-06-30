/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { 
  FileText, ShieldCheck, Users, HelpCircle, ArrowRight, CheckCircle2, 
  ChevronRight, Calendar, Coins, UserPlus, Flame, AlertCircle, Sparkles
} from 'lucide-react';
import { Proposal, Project } from '../types';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';

interface GovernanceProps {
  proposals: Proposal[];
  projects: Project[];
  walletConnected: boolean;
  onVote: (proposalId: string, type: 'for' | 'against') => void;
  onCreateProposal: (newProp: Proposal) => void;
  userVotingPower: number;
}

export default function Governance({
  proposals,
  projects,
  walletConnected,
  onVote,
  onCreateProposal,
  userVotingPower
}: GovernanceProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const { lang, t, localizeProposal } = useLanguage();
  const { theme } = useTheme();
  
  // Create Proposal Form Inputs
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState(projects[0]?.id || '');
  const [category, setCategory] = useState<'parameter' | 'fee_split'>('fee_split');
  
  // Custom Slider splits (Nodes + Creator + Platform = 100)
  const [splitNodes, setSplitNodes] = useState(40);
  const [splitCreator, setSplitCreator] = useState(40);
  const [splitPlatform, setSplitPlatform] = useState(20);

  const handleCreateProposal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletConnected) {
      alert(lang === 'zh' ? '模拟签署部署需要首先绑定钱包密钥，请点击右上角进行模拟连接。' : 'Wallet connection is required to broadcast decentralized proposals.');
      return;
    }
    if (!title || !description) {
      alert(lang === 'zh' ? '请填写提案的标题和具体描述内容。' : 'Please fill out Title and Description.');
      return;
    }

    if (category === 'fee_split' && (splitNodes + splitCreator + splitPlatform !== 100)) {
      alert(lang === 'zh' ? 'LP 分润占比值之和必须精确等于 100%！' : 'LP Fee splits must combine to exactly 100%. Adjust sliders appropriately.');
      return;
    }

    const linkedProj = projects.find((p) => p.id === selectedProjectId);

    const newProp: Proposal = {
      id: `prop-sim-${Date.now()}`,
      projectId: selectedProjectId,
      projectSymbol: linkedProj ? linkedProj.symbol : 'AVM',
      title: title,
      description: description,
      status: 'active',
      votesFor: userVotingPower, // Begins with user initial backing votes
      votesAgainst: 0,
      endTime: '2026-06-16',
      proposer: '0xDemoWallet...99AA',
      category: category,
      splitNodes: category === 'fee_split' ? splitNodes : undefined,
      splitCreator: category === 'fee_split' ? splitCreator : undefined,
      splitPlatform: category === 'fee_split' ? splitPlatform : undefined
    };

    onCreateProposal(newProp);
    setShowCreateForm(false);
    
    // Reset fields
    setTitle('');
    setDescription('');
  };

  const handleSplitAdjust = (nodesVal: number, creatorVal: number) => {
    setSplitNodes(nodesVal);
    setSplitCreator(creatorVal);
    setSplitPlatform(Math.max(0, 100 - nodesVal - creatorVal));
  };

  return (
    <div className="space-y-8 py-2 text-left">
      
      {/* SECTION 1: HEADER NARRATIVE */}
      <div className={`text-left space-y-2 pb-4 flex flex-col md:flex-row justify-between items-start md:items-end gap-4 border-b ${theme.isLight ? 'border-slate-200' : 'border-white/5'}`}>
        <div>
          <h2 className={`text-3xl font-semibold tracking-tight flex items-center gap-2 transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
            <Users className={`w-8 h-8 shrink-0 ${theme.isLight ? 'text-indigo-600' : 'text-sky-400'}`} />
            <span>{lang === 'zh' ? '去中心化链上治理议事厅' : 'Governance Hall'}</span>
          </h2>
          <p className="text-slate-450 text-sm max-w-2xl">
            {lang === 'zh' 
              ? '治理也是协议长期良性发展的命脉。在此对流动池分税方案、多签安全网关、项目合规评级等提交升级决议。' 
              : 'Governance is where the launch becomes a long-term economy. Vote on split distributions, bridge Whitelists, or security configurations.'}
          </p>
        </div>
        <button
          onClick={() => setShowCreateForm(!showCreateForm)}
          className={`px-5 py-2.5 rounded-xl text-xs font-bold border transition-all active:scale-98 cursor-pointer ${theme.isLight ? 'bg-slate-100 text-slate-800 border-slate-250 hover:bg-slate-200/80' : 'bg-white text-slate-900 border-white hover:bg-slate-200'}`}
        >
          {showCreateForm 
            ? (lang === 'zh' ? '查看活跃表决提案' : 'View Active Proposals') 
            : (lang === 'zh' ? '提交治理升级提案' : 'Submit Parameter Proposal')}
        </button>
      </div>

      {/* METRICS DASHBOARD ROW */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 font-mono text-xs">
        <div className={`border rounded-2xl p-5 space-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
          <div className="text-slate-500 uppercase text-[10px]">{lang === 'zh' ? '您的模拟投票票权配额' : 'Your Voting Power'}</div>
          <div className={`text-xl font-bold transition-colors ${theme.isLight ? 'text-indigo-600' : 'text-sky-300'}`}>{userVotingPower.toLocaleString()} {lang === 'zh' ? '票' : 'Votes'}</div>
          <p className="text-[10px] text-slate-400 leading-none">{lang === 'zh' ? '关联至您当前质押锁定的许可证密钥数' : 'Linked to staked nodes keys'}</p>
        </div>
        <div className={`border rounded-2xl p-5 space-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
          <div className="text-slate-500 uppercase text-[10px]">{lang === 'zh' ? '当前正活跃的表决提案' : 'Active Ballot issues'}</div>
          <div className={`text-xl font-bold transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>
            {proposals.filter((p) => p.status === 'active').length}
          </div>
          <p className="text-[10px] text-slate-400 leading-none">{lang === 'zh' ? '面向全体社区持有人公开表决' : 'Open for public voting'}</p>
        </div>
        <div className={`border rounded-2xl p-5 space-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
          <div className="text-slate-500 uppercase text-[10px]">{lang === 'zh' ? '提案达标共识通过门槛' : 'Ballot Quorum standard'}</div>
          <div className="text-xl font-bold text-emerald-500">68.4% Passed</div>
          <p className="text-[10px] text-slate-400 leading-none">{lang === 'zh' ? '历史所有提案选举达标中位数' : 'Average participation rate'}</p>
        </div>
        <div className={`border rounded-2xl p-5 space-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
          <div className="text-slate-500 uppercase text-[10px]">{lang === 'zh' ? '距下个全球结转纪元 Epoch' : 'Next Global Epoch'}</div>
          <div className="text-xl font-bold text-amber-500">{lang === 'zh' ? '剩余 2 天' : '2 Days Remaining'}</div>
          <p className="text-[10px] text-slate-400 leading-none">{lang === 'zh' ? '自动汇总并结转分配节点分润' : 'Syncing automatic payouts'}</p>
        </div>
      </div>

      {/* SUBMIT PROPOSAL FORM SCREEN (Section 9.2) */}
      {showCreateForm && (
        <form onSubmit={handleCreateProposal} className={`border rounded-2xl p-6 sm:p-8 space-y-6 animate-fade-in transition-all duration-300 ${theme.isLight ? 'bg-slate-50/50 border-slate-200/70 text-slate-950' : 'bg-white/[0.02] border-white/10 text-white'}`}>
          <div className="space-y-1">
            <h3 className={`text-lg font-semibold ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>{lang === 'zh' ? '投递链上治理升级草案' : 'Create Parameter Ballot'}</h3>
            <p className="text-slate-500 text-xs">{lang === 'zh' ? '对已毕业项目的分红配比、多签阈值或关键参数发布微调投票。' : 'Draft on-chain parameter shifts to adapt graduated liquidity setups.'}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="block text-xs font-mono uppercase text-slate-500">{lang === 'zh' ? '定向关联的目标代币资产' : 'Target Project Asset'}</label>
              <select 
                value={selectedProjectId} 
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className={`w-full border rounded-xl px-4 py-3 text-sm focus:outline-none cursor-pointer ${theme.isLight ? 'bg-white border-slate-200 text-slate-950 focus:border-indigo-600' : 'bg-[#030712] border-white/10 text-slate-200 focus:border-sky-400'}`}
              >
                {projects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name} ({proj.symbol})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-mono uppercase text-slate-500">{lang === 'zh' ? '提案业务分类类别' : 'Proposal Category'}</label>
              <div className="flex gap-4 pt-2">
                <label className={`flex items-center gap-2 text-xs font-mono cursor-pointer ${theme.isLight ? 'text-slate-800' : 'text-slate-350'}`}>
                  <input 
                    type="radio" 
                    name="category" 
                    checked={category === 'fee_split'} 
                    onChange={() => setCategory('fee_split')}
                    className="accent-indigo-600"
                  />
                  <span>{lang === 'zh' ? '资金池收益 LP 毕业分税 (%)' : 'Graduation Fee Split (%)'}</span>
                </label>
                <label className={`flex items-center gap-2 text-xs font-mono cursor-pointer ${theme.isLight ? 'text-slate-800' : 'text-slate-350'}`}>
                  <input 
                    type="radio" 
                    name="category" 
                    checked={category === 'parameter'} 
                    onChange={() => setCategory('parameter')}
                    className="accent-indigo-600"
                  />
                  <span>{lang === 'zh' ? '协议发动机核心参数调整' : 'Engine Parameters'}</span>
                </label>
              </div>
            </div>

            <div className="md:col-span-2 space-y-2">
              <label className="block text-xs font-mono uppercase text-slate-500">{lang === 'zh' ? '提案主题标题' : 'Proposal Title'}</label>
              <input 
                type="text" 
                value={title} 
                onChange={(e) => setTitle(e.target.value)}
                placeholder={lang === 'zh' ? '例如：微调 Uniswap LP 分配比例以激励核心验证者。' : 'e.g., Modify dynamic LP swap fees distribution splits'} 
                className={`w-full border rounded-xl px-4 py-3 text-sm focus:outline-none placeholder-slate-400 font-sans transition-all ${theme.isLight ? 'bg-white border-slate-205 text-slate-950 focus:border-indigo-600' : 'bg-[#030712] border-white/10 text-slate-200 focus:border-sky-400'}`}
              />
            </div>

            <div className="md:col-span-2 space-y-2">
              <label className="block text-xs font-mono uppercase text-slate-500">{lang === 'zh' ? '详细理由陈述故事 (阐明治理动机)' : 'Detailed Action Story (Explain parameters modification)'}</label>
              <textarea 
                value={description} 
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                placeholder={lang === 'zh' ? '阐释本次参数细调对生态验证节点 stakers 或项目创作者的长期驱动增益作用。' : 'Give clear motivations describing why this split reallocation enhances stakers engagement or creators durability.'} 
                className={`w-full border rounded-xl px-4 py-3 text-sm focus:outline-none placeholder-slate-400 font-sans resize-none transition-all ${theme.isLight ? 'bg-white border-slate-205 text-slate-950 focus:border-indigo-600' : 'bg-[#030712] border-white/10 text-slate-200 focus:border-sky-400'}`}
              />
            </div>

            {/* SPLITS SLIDER CONTROLLER (Nodes + Creator + Platform = 100%) */}
            {category === 'fee_split' && (
              <div className={`md:col-span-2 space-y-6 p-6 rounded-2xl border font-mono text-xs transition-colors ${theme.isLight ? 'bg-slate-100/50 border-slate-200' : 'bg-[#030712] border-white/5'}`}>
                <div className={`flex justify-between items-center pb-2 border-b ${theme.isLight ? 'border-slate-200' : 'border-white/5'}`}>
                  <span className={`font-bold ${theme.isLight ? 'text-indigo-650' : 'text-[#9be7ff]'}`}>{lang === 'zh' ? 'LP 分红结算池配比精密拨盘' : 'Graduation Capsule LP Split Allocation Calculator'}</span>
                  <span className={`text-[11px] font-bold ${splitNodes + splitCreator + splitPlatform === 100 ? 'text-emerald-500' : 'text-red-500'}`}>
                    {lang === 'zh' ? `已累计百分比: ${splitNodes + splitCreator + splitPlatform}% / 100%` : `Total Combined: ${splitNodes + splitCreator + splitPlatform}% / 100%`}
                  </span>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className={`${theme.isLight ? 'text-amber-700' : 'text-amber-300'}`}>{lang === 'zh' ? '验证节点圣所质押分红占比' : 'Nodes Stakers Split'}</span>
                      <span className={`font-bold ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{splitNodes}%</span>
                    </div>
                    <input 
                      type="range" 
                      min={10} 
                      max={80} 
                      value={splitNodes} 
                      onChange={(e) => handleSplitAdjust(Number(e.target.value), splitCreator)}
                      className="w-full accent-amber-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className={`${theme.isLight ? 'text-violet-700' : 'text-violet-300'}`}>{lang === 'zh' ? '创作者核心激励返利配拨比' : 'Creator Rewards split'}</span>
                      <span className={`font-bold ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{splitCreator}%</span>
                    </div>
                    <input 
                      type="range" 
                      min={10} 
                      max={85} 
                      value={splitCreator} 
                      onChange={(e) => handleSplitAdjust(splitNodes, Number(e.target.value))}
                      className="w-full accent-violet-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>{lang === 'zh' ? '协议自动风控准备金留存（依拨盘自动扣减补足）' : 'Platform Reserve Split (Calculated Auto-Escrow)'}</span>
                      <span className={`font-bold transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{splitPlatform}%</span>
                    </div>
                    {/* Visual representative fill bar */}
                    <div className={`h-2 w-full rounded-full overflow-hidden ${theme.isLight ? 'bg-slate-200' : 'bg-slate-950'}`}>
                      <div className="h-full bg-sky-400 transition-all rounded" style={{ width: `${splitPlatform}%` }}></div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end pt-4">
            <button 
              type="submit"
              className={`px-6 py-3 rounded-xl font-bold text-sm tracking-tight transition-all active:scale-98 cursor-pointer ${theme.activeBtnBg} ${theme.activeBtnText}`}
            >
              {lang === 'zh' ? '向自治议会广播发布本升级提案' : 'Broadcast Proposal Parameter'}
            </button>
          </div>
        </form>
      )}

      {/* ACTIVE BALLOT GRID (Section 9.3) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {proposals.map((p) => {
          const prop = localizeProposal(p);
          const totalVotes = prop.votesFor + prop.votesAgainst;
          const pctFor = totalVotes > 0 ? (prop.votesFor / totalVotes) * 100 : 50;
          const pctAgainst = totalVotes > 0 ? (prop.votesAgainst / totalVotes) * 100 : 50;

          return (
            <div key={prop.id} className={`border rounded-2xl p-6 flex flex-col justify-between space-y-6 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder} hover:-translate-y-0.5`}>
              
              {/* Proposal Header */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <div className="flex items-center gap-1.5">
                    <span className={`px-2 py-0.5 rounded border uppercase text-[9px] font-bold ${theme.isLight ? 'bg-indigo-50 text-indigo-700 border-indigo-150' : 'bg-sky-500/10 text-sky-400 border-sky-450/20'}`}>
                      {prop.category === 'fee_split' ? (lang === 'zh' ? 'Lp收益分拨分润' : 'LP Fee Split') : (lang === 'zh' ? '协议引擎参数调整' : 'Engine Parameter')}
                    </span>
                    <span className="text-slate-450 font-bold">{prop.projectSymbol}</span>
                  </div>
                  <span className={`px-2 py-0.5 rounded uppercase font-bold text-[9px] ${
                    prop.status === 'executed' ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20' :
                    prop.status === 'active' ? 'bg-sky-500/10 text-sky-400 border border-sky-400/20' :
                    prop.status === 'queued' ? 'bg-amber-500/10 text-amber-500 border border-amber-450/20' :
                    'bg-slate-300 text-slate-500 border border-slate-700/20'
                  }`}>
                    {prop.status === 'active' ? (lang === 'zh' ? '公决中' : 'active') :
                     prop.status === 'executed' ? (lang === 'zh' ? '已执行生效' : 'executed') :
                     prop.status === 'queued' ? (lang === 'zh' ? '锁定时公布' : 'queued') : prop.status}
                  </span>
                </div>

                <div className="text-left space-y-1.5">
                  <h4 className={`text-md sm:text-lg font-bold tracking-tight leading-snug transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>{prop.title}</h4>
                  <p className="text-slate-450 text-xs sm:text-sm leading-relaxed">{prop.description}</p>
                </div>
              </div>

              {/* Proposal fee split parameters previews */}
              {prop.category === 'fee_split' && prop.splitNodes !== undefined && (
                <div className={`border rounded-xl p-3 font-mono text-[10px] space-y-1 flex items-center justify-around transition-all ${theme.isLight ? 'bg-slate-100/60 border-slate-200' : 'bg-[#030712] border-white/5'}`}>
                  <div className="text-center">
                    <div className="text-slate-500">{lang === 'zh' ? '节点质押分税' : 'Nodes split'}</div>
                    <div className={`font-bold text-xs ${theme.isLight ? 'text-amber-600' : 'text-amber-300'}`}>{prop.splitNodes}%</div>
                  </div>
                  <div className={`h-6 w-px ${theme.isLight ? 'bg-slate-200' : 'bg-white/10'}`}></div>
                  <div className="text-center">
                    <div className="text-slate-500">{lang === 'zh' ? '创作者分红' : 'Creators'}</div>
                    <div className={`font-bold text-xs ${theme.isLight ? 'text-violet-600' : 'text-violet-350'}`}>{prop.splitCreator}%</div>
                  </div>
                  <div className={`h-6 w-px ${theme.isLight ? 'bg-slate-200' : 'bg-white/10'}`}></div>
                  <div className="text-center">
                    <div className="text-slate-505">{lang === 'zh' ? '协议自留金' : 'Platform'}</div>
                    <div className={`font-bold text-xs ${theme.isLight ? 'text-indigo-600' : 'text-indigo-305'}`}>{prop.splitPlatform}%</div>
                  </div>
                </div>
              )}

              {/* Voting ratios visual progress bar */}
              <div className="space-y-1.5 font-mono text-[11px]">
                <div className="flex justify-between text-slate-450">
                  <span>{lang === 'zh' ? '赞成票数: ' : 'Votes For: '}{prop.votesFor.toLocaleString()}</span>
                  <span>{lang === 'zh' ? '反对票数: ' : 'Against: '}{prop.votesAgainst.toLocaleString()}</span>
                </div>
                <div className={`h-2 w-full rounded-full overflow-hidden flex ${theme.isLight ? 'bg-slate-200' : 'bg-red-950/40'}`}>
                  <div className="h-full bg-emerald-500 rounded-l" style={{ width: `${pctFor}%` }}></div>
                  <div className="h-full bg-red-400 rounded-r" style={{ width: `${pctAgainst}%` }}></div>
                </div>
                <div className="flex justify-between text-[9px] text-slate-500 pt-0.5">
                  <span>{lang === 'zh' ? '赞同率: ' : 'Backing standard: '}{pctFor.toFixed(1)}%</span>
                  <span>{lang === 'zh' ? '到期结算日: ' : 'End-time: '}{prop.endTime}</span>
                </div>
              </div>

              {/* Cast Ballot Actions */}
              {prop.status === 'active' && (
                <div className="grid grid-cols-2 gap-3 pt-2 font-mono text-xs">
                  <button 
                    type="button"
                    onClick={() => onVote(prop.id, 'for')}
                    className={`py-2.5 rounded-xl border font-bold transition-all flex items-center justify-center gap-1 cursor-pointer bg-emerald-500/10 hover:bg-emerald-500/20 ${theme.isLight ? 'text-emerald-700 border-emerald-300' : 'text-emerald-400 border-emerald-500/20'}`}
                  >
                    <span>{lang === 'zh' ? '投票支持' : 'Vote For'}</span>
                  </button>
                  <button 
                    type="button"
                    onClick={() => onVote(prop.id, 'against')}
                    className={`py-2.5 rounded-xl border font-bold transition-all flex items-center justify-center gap-2 cursor-pointer bg-red-500/10 hover:bg-red-500/20 ${theme.isLight ? 'text-red-700 border-red-300' : 'text-red-400 border-red-500/20'}`}
                  >
                    <span>{lang === 'zh' ? '投票反对' : 'Vote Against'}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
