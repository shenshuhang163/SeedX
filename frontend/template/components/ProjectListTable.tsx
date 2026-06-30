/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { 
  Search, SlidersHorizontal, List, Grid, CheckCircle2, ArrowUpDown, 
  Copy, ExternalLink, ShieldCheck, Flame, TrendingUp, Compass, FlameKindling, 
  Sparkles, Layers, Anchor, Check 
} from 'lucide-react';
import { Project } from '../types';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';

interface ProjectListTableProps {
  projects: Project[];
  onSelectProject: (id: string) => void;
}

type FilterTag = 'all' | 'hot' | 'new' | 'trending' | 'near_floor' | 'rich_dev' | 'verified';

export default function ProjectListTable({ projects, onSelectProject }: ProjectListTableProps) {
  const { lang, t } = useLanguage();
  const { theme } = useTheme();
  
  // Layout mode toggler: 'list' (matches the screenshot list) or 'grid' (matches original grid cards)
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  
  // States matching filters in screenshot
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTag, setActiveTag] = useState<FilterTag>('all');
  
  // Sort states
  const [sortField, setSortField] = useState<keyof Project | 'priceChange'>('marketCap');
  const [sortAsc, setSortAsc] = useState<boolean>(false);

  // Selector filters
  const [mcapFilter, setMcapFilter] = useState<string>('all');
  const [volumeFilter, setVolumeFilter] = useState<string>('all');
  const [lockedFilter, setLockedFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Copied indicator state
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyAddr = (e: React.MouseEvent, addr: string, id: string) => {
    e.stopPropagation();
    navigator.clipboard.writeText(addr);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleSort = (field: keyof Project | 'priceChange') => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  // 1. Process Tags & Filtering
  const processedProjects = useMemo(() => {
    return projects.filter(p => {
      // Search matching Name, Symbol or Creator address
      const query = searchQuery.toLowerCase();
      const matchSearch = 
        p.name.toLowerCase().includes(query) || 
        p.symbol.toLowerCase().includes(query) || 
        p.creatorAddress.toLowerCase().includes(query);

      if (!matchSearch) return false;

      // Filter select dropdowns mapping
      if (mcapFilter !== 'all') {
        const mc = p.marketCap || 0;
        if (mcapFilter === 'high' && mc < 1000000) return false;
        if (mcapFilter === 'low' && mc >= 1000000) return false;
      }
      if (volumeFilter !== 'all') {
        const vol = p.volume24h || 0;
        if (volumeFilter === 'some' && vol === 0) return false;
        if (volumeFilter === 'none' && vol > 0) return false;
      }
      if (lockedFilter !== 'all') {
        // Pledge status check
        if (lockedFilter === 'staked' && p.totalPledged === 0) return false;
        if (lockedFilter === 'empty' && p.totalPledged > 0) return false;
      }
      if (statusFilter !== 'all') {
        if (statusFilter === 'graduated' && p.status !== 'graduated') return false;
        if (statusFilter === 'curve' && p.status !== 'curve_trading') return false;
        if (statusFilter === 'upcoming' && p.status !== 'upcoming') return false;
      }

      // Filter tags at screen header
      if (activeTag === 'all') return true;
      if (activeTag === 'hot') return (p.volume24h || 0) > 10000 || p.pledgeApy > 60;
      if (activeTag === 'new') return p.ageString === '3周前' || p.ageString === '4周前';
      if (activeTag === 'trending') return (p.aboveFloor || 0) > 20;
      if (activeTag === 'near_floor') return (p.aboveFloor || 0) <= 5;
      if (activeTag === 'rich_dev') return p.creatorAddress.startsWith('0x7M') || p.creatorAddress.startsWith('0x3x');
      if (activeTag === 'verified') return p.isVerified === true;

      return true;
    }).sort((a, b) => {
      let valA: any = a[sortField as keyof Project] ?? 0;
      let valB: any = b[sortField as keyof Project] ?? 0;

      // Handle custom pricing change calculations or fallback
      if (sortField === 'priceChange') {
        valA = a.aboveFloor ?? 0;
        valB = b.aboveFloor ?? 0;
      }

      if (valA < valB) return sortAsc ? -1 : 1;
      if (valA > valB) return sortAsc ? 1 : -1;
      return 0;
    });
  }, [projects, searchQuery, activeTag, mcapFilter, volumeFilter, lockedFilter, statusFilter, sortField, sortAsc]);

  // Translate pricing units to BNB style for aesthetic accuracy to BSC
  const formatBnbPrice = (usdPrice: number) => {
    // 1 BNB ~ $600 USD, convert usd price to BNB for table presentation
    const bnbPrice = usdPrice / 600;
    if (bnbPrice < 0.0001) {
      return (bnbPrice * 100).toFixed(6) + ' BNB';
    }
    return bnbPrice.toFixed(6) + ' BNB';
  };

  const formatBnbFloor = (usdFloor: number) => {
    const bnbFloor = usdFloor / 600;
    return bnbFloor.toFixed(6) + ' BNB';
  };

  return (
    <div className="space-y-6">
      
      {/* 1. TAG FILTERS ROW EXACTLY FROM SCREENSHOT */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-1">
        <div className="flex items-center gap-2">
          <span className="text-xl font-bold text-white tracking-tight font-sans">
            {lang === 'zh' ? '所有代币' : 'All Tokens'}
          </span>
          <span className="text-xs bg-[#f43f5e]/15 text-[#f43f5e] font-mono font-bold px-1.5 py-0.5 rounded border border-[#f43f5e]/25">
            AVM
          </span>
        </div>

        {/* Dynamic Horizontal Quick Filters Scroll */}
        <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto py-1 scrollbar-none max-w-full">
          {[
            { id: 'all', label: lang === 'zh' ? '全部' : 'All', icon: Layers },
            { id: 'hot', label: lang === 'zh' ? '热门' : 'Hot', icon: Flame },
            { id: 'new', label: lang === 'zh' ? '最新' : 'New', icon: Sparkles },
            { id: 'trending', label: lang === 'zh' ? '趋势' : 'Trending', icon: TrendingUp },
            { id: 'near_floor', label: lang === 'zh' ? '近地板' : 'Near Floor', icon: Anchor },
            { id: 'rich_dev', label: lang === 'zh' ? 'Rich Dev' : 'Rich Dev', icon: Compass },
            { id: 'verified', label: lang === 'zh' ? '已认证' : 'Verified', icon: ShieldCheck }
          ].map((tag) => {
            const Icon = tag.icon;
            const active = activeTag === tag.id;
            return (
              <button
                key={tag.id}
                onClick={() => setActiveTag(tag.id as FilterTag)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border font-sans text-xs transition-all duration-300 cursor-pointer whitespace-nowrap active:scale-95 ${
                  active 
                    ? `${theme.accentText} ${theme.accentBg} ${theme.accentBorder} font-bold shadow-md shadow-emerald-500/5` 
                    : theme.isLight
                      ? 'bg-slate-150/70 border-slate-200 text-slate-500 hover:bg-slate-200/50 hover:text-slate-800'
                      : 'bg-white/[0.02] border-white/5 hover:border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 transition-colors ${active ? theme.accentText : 'text-slate-500'}`} />
                <span>{tag.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. DENSE CONTROL PANELS & SEARCH EXACTLY FROM SCREENSHOT */}
      <div className={`rounded-2xl p-4 space-y-4 border transition-colors duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          
          {/* SEARCH FIELD */}
          <div className="relative flex-1">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-slate-500">
              <Search className="w-4 h-4" />
            </span>
            <input 
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'zh' ? '搜索名称、代号或钱包' : 'Search by name, symbol, or wallet...'}
              className={`w-full border rounded-xl pl-10 pr-4 py-2.5 text-xs focus:outline-none transition-all font-sans ${
                theme.isLight 
                  ? 'bg-white border-slate-200 text-slate-800 placeholder-slate-400 focus:border-indigo-400' 
                  : 'bg-[#050b18] border-white/10 text-white placeholder-slate-600 focus:border-white/25'
              }`}
            />
          </div>

          {/* DROP DOWN SELECTS & VIEW TOGGLERS */}
          <div className="flex flex-wrap items-center gap-2">
            
            {/* Market Cap Selector */}
            <div className={`flex items-center rounded-xl px-3 py-1.5 border transition-all duration-300 ${theme.isLight ? 'bg-sky-50/40 border-sky-100 text-slate-800' : 'bg-[#050b18] border-white/10 text-slate-200'}`}>
              <span className="text-[10px] text-slate-500 font-mono uppercase mr-1">{lang === 'zh' ? '市值:' : 'Mcap:'}</span>
              <select 
                value={mcapFilter} 
                onChange={(e) => setMcapFilter(e.target.value)}
                className={`bg-transparent text-xs font-semibold outline-none cursor-pointer ${theme.isLight ? 'text-slate-800' : 'text-slate-200'}`}
              >
                <option value="all" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '全部' : 'All'}</option>
                <option value="high" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '大于 $1M' : '> $1M'}</option>
                <option value="low" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '小于 $1M' : '< $1M'}</option>
              </select>
            </div>

            {/* Trading Volume Selector */}
            <div className={`flex items-center rounded-xl px-3 py-1.5 border transition-all duration-300 ${theme.isLight ? 'bg-sky-50/40 border-sky-100 text-slate-800' : 'bg-[#050b18] border-white/10 text-slate-200'}`}>
              <span className="text-[10px] text-slate-500 font-mono uppercase mr-1">{lang === 'zh' ? '交易量:' : 'Vol:'}</span>
              <select 
                value={volumeFilter} 
                onChange={(e) => setVolumeFilter(e.target.value)}
                className={`bg-transparent text-xs font-semibold outline-none cursor-pointer ${theme.isLight ? 'text-slate-800' : 'text-slate-200'}`}
              >
                <option value="all" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '全部' : 'All'}</option>
                <option value="some" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '有成交' : 'Active Only'}</option>
                <option value="none" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '无成交' : 'Inactive Only'}</option>
              </select>
            </div>

            {/* Locked Staking Selector */}
            <div className={`flex items-center rounded-xl px-3 py-1.5 border transition-all duration-300 ${theme.isLight ? 'bg-sky-50/40 border-sky-100 text-slate-800' : 'bg-[#050b18] border-white/10 text-slate-200'}`}>
              <span className="text-[10px] text-slate-500 font-mono uppercase mr-1">{lang === 'zh' ? '锁定:' : 'Lock:'}</span>
              <select 
                value={lockedFilter} 
                onChange={(e) => setLockedFilter(e.target.value)}
                className={`bg-transparent text-xs font-semibold outline-none cursor-pointer ${theme.isLight ? 'text-slate-800' : 'text-slate-200'}`}
              >
                <option value="all" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '全部' : 'All'}</option>
                <option value="staked" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '已开启质质押' : 'Staking Active'}</option>
                <option value="empty" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '未开启质押' : 'Staking Empty'}</option>
              </select>
            </div>

            {/* Development / Stage status selector */}
            <div className={`flex items-center rounded-xl px-3 py-1.5 border transition-all duration-300 ${theme.isLight ? 'bg-sky-50/40 border-sky-100 text-slate-800' : 'bg-[#050b18] border-white/10 text-slate-200'}`}>
              <span className="text-[10px] text-slate-500 font-mono uppercase mr-1">{lang === 'zh' ? '发布:' : 'Launch:'}</span>
              <select 
                value={statusFilter} 
                onChange={(e) => setStatusFilter(e.target.value)}
                className={`bg-transparent text-xs font-semibold outline-none cursor-pointer ${theme.isLight ? 'text-slate-800' : 'text-slate-200'}`}
              >
                <option value="all" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '全部' : 'All stage'}</option>
                <option value="graduated" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '毕业池' : 'Graduated'}</option>
                <option value="curve" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '曲线交易中' : 'Curve Swappings'}</option>
                <option value="upcoming" className={theme.isLight ? 'bg-white text-slate-900' : 'bg-[#090d16]'}>{lang === 'zh' ? '即将推出' : 'Upcoming'}</option>
              </select>
            </div>

            {/* LIST / GRID VIEW SELECTOR SWITCH (Pink button is selected in list view) */}
            <div className={`flex items-center gap-1 p-1 border rounded-xl transition-all duration-300 ${theme.isLight ? 'bg-sky-50/40 border-sky-100' : 'bg-[#050b18] border-white/10'}`}>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'list' 
                    ? theme.isLight ? 'bg-sky-500/10 text-sky-700 font-bold border border-sky-200/50' : 'bg-[#f472b6]/15 border border-[#f472b6]/30 text-[#f472b6]' 
                    : 'text-slate-500 hover:text-slate-350'
                }`}
                title={lang === 'zh' ? '列表视图' : 'List View'}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'grid' 
                    ? theme.isLight ? 'bg-sky-500/10 text-sky-700 font-bold border border-sky-200/50' : 'bg-[#f472b6]/15 border border-[#f472b6]/30 text-[#f472b6]' 
                    : 'text-slate-500 hover:text-slate-350'
                }`}
                title={lang === 'zh' ? '网格卡片' : 'Grid Cards'}
              >
                <Grid className="w-4 h-4" />
              </button>
            </div>

          </div>
        </div>

        {/* RESULTS COUNT INDICATOR */}
        <div className="flex items-center gap-2 text-xs text-slate-400 font-mono pt-1">
          <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-ping"></div>
          <span>
            {lang === 'zh' 
              ? `找到 ${processedProjects.length} 个代币` 
              : `Found ${processedProjects.length} matches`}
          </span>
        </div>
      </div>

      {/* 3. CONDITIONAL RENDER: LIST VIEW (Screenshot replica) OR GRID VIEW */}
      {viewMode === 'list' ? (
        
        /* THE STUNNING LIST VIEW DESIGN SPECIFIED IN THE SCREENSHOT */
        <div className={`border rounded-2xl overflow-hidden shadow-2xl transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[1000px] border-collapse relative">
              
              {/* Table Headers with nice borders and muted text */}
              <thead>
                <tr className={`border-b font-sans text-xs uppercase select-none transition-colors ${theme.isLight ? 'border-sky-200 bg-sky-100/40 text-slate-600' : 'border-white/10 bg-white/[0.01] text-slate-400'}`}>
                  <th className="py-4 pl-6 font-medium w-[24rem]">
                    <div className={`flex items-center gap-1 cursor-pointer ${theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'}`} onClick={() => handleSort('name')}>
                      <span>{lang === 'zh' ? '代币' : 'Token'}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-500" />
                    </div>
                  </th>
                  <th className="py-4 px-4 font-medium">
                    <div className={`flex items-center gap-1 cursor-pointer ${theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'}`} onClick={() => handleSort('currentPrice')}>
                      <span>{lang === 'zh' ? '价格' : 'Price'}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-500" />
                    </div>
                  </th>
                  <th className="py-4 px-4 font-medium">
                    <div className={`flex items-center gap-1 cursor-pointer ${theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'}`} onClick={() => handleSort('marketCap')}>
                      <span>{lang === 'zh' ? '市值' : 'Mcap'}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-500" />
                    </div>
                  </th>
                  <th className="py-4 px-4 font-medium">
                    <div className={`flex items-center gap-1 cursor-pointer ${theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'}`} onClick={() => handleSort('volume24h')}>
                      <span>{lang === 'zh' ? '24小时量' : '24h Vol'}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-500" />
                    </div>
                  </th>
                  <th className="py-4 px-4 font-medium">
                    <div className={`flex items-center gap-1 cursor-pointer ${theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'}`} onClick={() => handleSort('floorPrice')}>
                      <span>{lang === 'zh' ? '地板价' : 'Floor Price'}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-500" />
                    </div>
                  </th>
                  <th className="py-4 px-4 font-medium">
                    <div className={`flex items-center gap-1 cursor-pointer ${theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'}`} onClick={() => handleSort('aboveFloor')}>
                      <span>{lang === 'zh' ? '地板以上' : 'Above Floor %'}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-500" />
                    </div>
                  </th>
                  <th className="py-4 px-4 font-medium">
                    {lang === 'zh' ? '流动性' : 'Liquidity'}
                  </th>
                  <th className="py-4 pr-6 pl-4 font-medium text-right">
                    <div className={`flex items-center justify-end gap-1 cursor-pointer ${theme.isLight ? 'hover:text-sky-900' : 'hover:text-white'}`} onClick={() => handleSort('holdersCount')}>
                      <span>{lang === 'zh' ? '持有人' : 'Holders'}</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-500" />
                    </div>
                  </th>
                </tr>
              </thead>
              
              {/* Table Rows */}
              <tbody className={`divide-y ${theme.isLight ? 'divide-sky-100' : 'divide-white/5'}`}>
                {processedProjects.map((p, index) => {
                  const percentChangeIsPositive = index % 3 !== 1; // realistic fluctuations
                  const priceChangeStr = percentChangeIsPositive ? `+${(0.1 + (index * 0.17)).toFixed(2)}%` : `-${(0.05 + (index * 0.12)).toFixed(2)}%`;
                  
                  return (
                    <tr 
                      key={p.id}
                      onClick={() => onSelectProject(p.id)}
                      className={`group bg-transparent transition-colors cursor-pointer ${theme.isLight ? 'hover:bg-sky-100/30 text-slate-800' : 'hover:bg-white/[0.02] text-slate-200'}`}
                    >
                      {/* COLUMN 1: TOKEN DETAILS */}
                      <td className="py-3.5 pl-6">
                        <div className="flex items-center gap-3">
                          {/* Image logo */}
                          {p.brandImage ? (
                            <img 
                              src={p.brandImage} 
                              alt={`${p.name} logo`} 
                              referrerPolicy="no-referrer"
                              className={`w-10 h-10 rounded-full object-cover shrink-0 border ${theme.isLight ? 'border-sky-250 bg-white' : 'border-white/10'}`}
                            />
                          ) : (
                            <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-mono text-xs font-bold shrink-0 ${p.textColor} ${theme.isLight ? 'bg-sky-100/50 border-sky-200' : 'bg-white/5 border-white/10'}`}>
                              {p.symbol.slice(0, 2).toUpperCase()}
                            </div>
                          )}

                          {/* Info Column */}
                          <div className="space-y-0.5 text-left">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`font-sans font-bold text-sm transition-colors ${theme.isLight ? 'text-slate-900 group-hover:text-sky-600' : 'text-white group-hover:text-sky-350'}`}>
                                {p.name}
                              </span>
                              {p.isVerified && (
                                <CheckCircle2 className={`w-3.5 h-3.5 ${theme.isLight ? 'text-sky-600' : 'text-sky-400 fill-sky-900/40'}`} title="AVM Verified" />
                              )}
                              <span className="font-mono text-[10px] text-slate-500 font-bold uppercase">
                                {p.symbol}
                              </span>
                              {p.rankMultiplier && (
                                <span className={`font-mono text-[9px] font-bold border px-1 py-0.2 rounded ${theme.isLight ? 'text-emerald-700 border-emerald-300 bg-emerald-50/60' : 'text-emerald-450 border-emerald-500/25 bg-emerald-500/5'}`}>
                                  {p.rankMultiplier}
                                </span>
                              )}
                            </div>

                            {/* Row of supplementary tags from screenshot */}
                            <div className="flex items-center gap-2 text-[10px] text-slate-500 font-mono">
                              <span>{p.ageString || '1个月前'}</span>
                              <span>•</span>
                              <div 
                                onClick={(e) => handleCopyAddr(e, p.creatorAddress, p.id)}
                                className={`flex items-center gap-1.5 transition-colors ${theme.isLight ? 'hover:text-sky-700 text-slate-500' : 'hover:text-sky-300'}`}
                                title="Copy creator address"
                              >
                                <span>{p.creatorAddress}</span>
                                {copiedId === p.id ? (
                                  <Check className="w-2.5 h-2.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-2.5 h-2.5" />
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* COLUMN 2: PRICE BNB */}
                      <td className="py-3.5 px-4">
                        <div className="space-y-0.5">
                          <div className={`font-mono text-xs font-bold transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
                            {formatBnbPrice(p.currentPrice)}
                          </div>
                          <div className={`font-mono text-[10px] ${percentChangeIsPositive ? (theme.isLight ? 'text-emerald-600 font-semibold' : 'text-emerald-400') : (theme.isLight ? 'text-red-600 font-semibold' : 'text-red-400')}`}>
                            {priceChangeStr}
                          </div>
                        </div>
                      </td>

                      {/* COLUMN 3: MARKET CAP */}
                      <td className={`py-3.5 px-4 font-mono text-xs font-semibold transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
                        {p.marketCap ? `$${(p.marketCap / 1000000).toFixed(2)}M` : `$${((p.maxSupply * p.currentPrice) / 1000000).toFixed(2)}M`}
                      </td>

                      {/* COLUMN 4: 24h VOLUME */}
                      <td className={`py-3.5 px-4 font-mono text-xs transition-colors ${theme.isLight ? 'text-slate-700' : 'text-slate-350'}`}>
                        {p.volume24h !== undefined ? (
                          p.volume24h === 0 ? (
                            <span className="text-slate-500">-</span>
                          ) : p.volume24h >= 1000 ? (
                            `$${(p.volume24h / 1000).toFixed(1)}K`
                          ) : (
                            `$${p.volume24h}`
                          )
                        ) : (
                          <span className="text-slate-500">-</span>
                        )}
                      </td>

                      {/* COLUMN 5: FLOOR PRICE */}
                      <td className={`py-3.5 px-4 font-mono text-xs transition-colors ${theme.isLight ? 'text-slate-700' : 'text-slate-350'}`}>
                        {formatBnbFloor(p.floorPrice)}
                      </td>

                      {/* COLUMN 6: ABOVE FLOOR PERCENT */}
                      <td className="py-3.5 px-4">
                        {p.aboveFloor !== undefined && p.aboveFloor > 0 ? (
                          <span className={`font-mono text-xs font-bold px-1.5 py-0.5 rounded border ${theme.isLight ? 'text-emerald-700 bg-emerald-50 border-emerald-250' : 'text-emerald-400 bg-emerald-500/10 border border-emerald-555/20'}`}>
                            +{p.aboveFloor}%
                          </span>
                        ) : (
                          <span className="font-mono text-xs text-slate-500">0.00%</span>
                        )}
                      </td>

                      {/* COLUMN 7: LIQUIDITY ROUTE */}
                      <td className="py-3.5 px-4">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold tracking-widest uppercase border ${theme.isLight ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-amber-950/40 text-amber-300 border border-amber-500/15'}`}>
                          BNB
                        </span>
                      </td>

                      {/* COLUMN 8: HOLDERS COUNT */}
                      <td className={`py-3.5 pr-6 pl-4 font-mono text-xs text-right font-medium transition-colors ${theme.isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                        {p.holdersCount ? (
                          p.holdersCount >= 1000 
                            ? `${(p.holdersCount / 1000).toFixed(1)}K` 
                            : p.holdersCount
                        ) : (
                          '120'
                        )}
                      </td>

                    </tr>
                  );
                })}
              </tbody>

            </table>
          </div>
          
          {/* Empty fallback screen inside the table */}
          {processedProjects.length === 0 && (
            <div className="py-16 text-center space-y-2 font-sans bg-white/[0.01]">
              <p className="text-slate-500 text-xs uppercase tracking-wider font-mono">
                {lang === 'zh' ? '暂未匹配到对应的代币数据' : 'Zero matching token portfolios'}
              </p>
              <p className="text-slate-400 text-xs">
                {lang === 'zh' ? '请尝试重置或切换筛选条件。' : 'Try adjusting the search filters or tag selectors.'}
              </p>
            </div>
          )}
        </div>

      ) : (

        /* THE ORIGINAL TILED GRID VIEW OR FALLBACK */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {processedProjects.map((p) => {
            return (
              <div 
                key={p.id} 
                className={`border rounded-2xl p-6 relative overflow-hidden flex flex-col justify-between transition-all duration-350 min-h-[380px] group shadow-sm ${
                  theme.isLight 
                    ? 'bg-white border-slate-200 text-slate-800 hover:border-slate-300' 
                    : 'bg-white/[0.02] border-white/10 text-slate-200 hover:border-white/20'
                }`}
              >
                {/* Custom radial card background light glow */}
                <div className="absolute inset-0 opacity-40 pointer-events-none" style={{ background: p.radialBg }}></div>
                
                <div className="relative z-10 space-y-6 text-left">
                  <div className="flex items-center justify-between">
                    <span className={`px-2.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                      p.status === 'graduated' 
                        ? theme.isLight ? 'bg-sky-50 text-sky-700 border border-sky-300' : 'bg-sky-500/10 text-sky-400 border border-sky-450/20' 
                        : p.status === 'curve_trading' 
                          ? theme.isLight ? 'bg-emerald-50 text-emerald-700 border border-emerald-300' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-450/20' 
                          : p.status === 'node_sale' 
                            ? theme.isLight ? 'bg-amber-50 text-amber-800 border border-amber-300' : 'bg-amber-500/10 text-amber-400 border border-amber-450/20' 
                            : 'bg-slate-800 text-slate-400'
                    }`}>
                      {p.status === 'node_sale' ? (lang === 'zh' ? '节点首发' : 'Node offering') : 
                       p.status === 'curve_trading' ? (lang === 'zh' ? '曲线交易' : 'Trading') : 
                       p.status === 'graduated' ? (lang === 'zh' ? '已毕业' : 'Graduated') : p.status.replace('_', ' ')}
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono tracking-wide">ID: {p.id.toUpperCase().split('-')[0]}</span>
                  </div>

                  {/* Brand Logo or fallback monogram */}
                  <div className="flex items-center gap-3">
                    {p.brandImage ? (
                      <img 
                        src={p.brandImage} 
                        alt={`${p.name} Logo`} 
                        referrerPolicy="no-referrer"
                        className={`w-12 h-12 rounded-xl object-cover border shrink-0 ${theme.isLight ? 'border-slate-200 bg-white' : 'border-white/10'}`} 
                      />
                    ) : (
                      <div className={`w-12 h-12 rounded-xl border flex items-center justify-center font-mono text-base font-bold shrink-0 ${p.textColor} ${
                        theme.isLight ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'
                      }`}>
                        {p.symbol.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="space-y-1 text-left">
                      <h3 className={`text-xl font-bold tracking-tight leading-tight ${theme.isLight ? 'text-slate-950 font-extrabold' : 'text-white'}`}>
                        {p.name}
                      </h3>
                      <div className={`text-xs font-mono font-bold ${p.textColor}`}>
                        {p.symbol}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className={`text-xs leading-relaxed min-h-[48px] font-sans text-left ${theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}`}>
                      {p.description}
                    </p>
                  </div>

                  <div className={`grid grid-cols-2 gap-4 pt-4 border-t font-mono text-[11px] leading-tight ${theme.isLight ? 'border-slate-200' : 'border-white/5'}`}>
                    <div>
                      <span className="text-slate-500">{lang === 'zh' ? '当前价格' : 'Price'}</span>
                      <div className={`text-xs font-bold ${theme.isLight ? 'text-slate-900 font-extrabold' : 'text-white'}`}>${p.currentPrice.toFixed(3)}</div>
                    </div>
                    <div>
                      <span className="text-slate-500">{lang === 'zh' ? '保底承兑' : 'Floor'}</span>
                      <div className={`text-xs font-bold ${theme.isLight ? 'text-emerald-700 font-extrabold' : 'text-emerald-300'}`}>${p.floorPrice.toFixed(3)}</div>
                    </div>
                    <div>
                      <span className="text-slate-500">{lang === 'zh' ? '质押锁定额' : 'Staking'}</span>
                      <div className={`text-xs font-bold ${theme.isLight ? 'text-slate-900 font-extrabold' : 'text-white'}`}>{p.totalPledged.toLocaleString()} {p.symbol}</div>
                    </div>
                    <div>
                      <span className="text-slate-500">{lang === 'zh' ? '质押年息' : 'Stak APY'}</span>
                      <div className={`text-xs font-bold ${theme.isLight ? 'text-indigo-600 font-extrabold' : 'text-[#f7d794]'}`}>{p.pledgeApy}% APY</div>
                    </div>
                  </div>
                </div>

                <div className="relative z-10 pt-6">
                  <button
                    onClick={() => onSelectProject(p.id)}
                    className={`w-full py-3 rounded-xl font-bold text-xs font-mono transition-all cursor-pointer flex items-center justify-center gap-1.5 border ${
                      theme.isLight 
                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300' 
                        : 'bg-white/5 hover:bg-white/10 text-slate-200 border-white/10 hover:border-white/20'
                    }`}
                  >
                    <span>{lang === 'zh' ? '进入并观察深度曲线' : 'Analyze Depth Protocol'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

    </div>
  );
}
