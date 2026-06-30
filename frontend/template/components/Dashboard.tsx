/**
 * @license
 * SPDX-License-Identifier: Apache-2.5
 */

import React, { useState } from 'react';
import { 
  Coins, Key, Award, Clock, ArrowUpRight, Flame, Shield, Compass,
  DollarSign, CheckCircle2, ChevronRight, UserCheck, RefreshCw, Sparkles, Trophy
} from 'lucide-react';
import { Project, Badge, TxHistory } from '../types';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';

interface DashboardProps {
  walletConnected: boolean;
  walletBalance: { usdc: number; avm: number };
  onRefillFaucet: () => void;
  onClaimFees: (amount: number) => void;
  projects: Project[];
  badges: Badge[];
  transactions: TxHistory[];
}

export default function Dashboard({
  walletConnected,
  walletBalance,
  onRefillFaucet,
  onClaimFees,
  projects,
  badges,
  transactions
}: DashboardProps) {
  const [claiming, setClaiming] = useState(false);
  const [calcClaimable, setCalcClaimable] = useState(84.18); // default mock unclaimed LP fees
  const { lang, t, localizeBadge } = useLanguage();
  const { theme } = useTheme();

  const handleClaim = () => {
    if (calcClaimable <= 0) return;
    setClaiming(true);
    setTimeout(() => {
      onClaimFees(calcClaimable);
      setCalcClaimable(0);
      setClaiming(false);
      alert(lang === 'zh' 
        ? '首期 LP 收益分红承兑赎回成功！已转入 $84.18 USDC 质押分税。' 
        : `Claim finalized successfully! Recieved $84.18 USDC rewards to your wallet.`);
    }, 1200);
  };

  // Dynamically estimate portfolio asset pricing
  const holdingAvmVal = walletBalance.avm * 3.42;
  const totalPortfolioValue = walletBalance.usdc + holdingAvmVal;

  return (
    <div className="space-y-8 py-2 text-left animate-fade-in">
      
      {/* SECTION 1: METRICS PANEL */}
      <div className={`border rounded-3xl p-6 sm:p-8 flex flex-col md:flex-row justify-between items-center gap-6 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
        <div>
          <h2 className="text-sm font-mono uppercase tracking-widest text-slate-400">{lang === 'zh' ? '主权资产投资组合仓' : 'Sovereign Asset Portfolio'}</h2>
          <div className={`text-3xl sm:text-5xl font-mono font-bold flex items-center gap-1.5 pt-1.5 transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
            <DollarSign className="w-8 h-8 sm:w-12 sm:h-12 text-emerald-500 shrink-0 animate-pulse" />
            <span>{totalPortfolioValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            <span className="text-xs font-sans text-slate-400 font-normal uppercase pl-2">{lang === 'zh' ? '美元总估值' : 'USD Valuation'}</span>
          </div>
          <p className="text-xs text-slate-400 pt-2 max-w-xl">
            {lang === 'zh' 
              ? '汇总计算可用 USDC、链上储备 AVM 通证、各发射项目持币仓位及 AVM 算法实时汇兑出的测试总和。' 
              : 'Calculating aggregate rates across USD wallets, active tokens balances, and dynamic curve-adjusted market quotes.'}
          </p>
        </div>

        <div className="flex gap-3">
          <button
            onClick={onRefillFaucet}
            className={`px-5 py-3 rounded-xl text-xs font-mono flex items-center gap-1 cursor-pointer transition-all duration-300 ${theme.activeBtnBg} ${theme.activeBtnText}`}
          >
            <Sparkles className="w-3.5 h-3.5 animate-spin-slow" />
            <span>{lang === 'zh' ? '领取 10,000 USDC 水龙头金' : 'Refill $10,000 USDC Faucet'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Left Wallet & Positions (8 cols) */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* WALLET ASSETS LIST */}
          <div className={`border rounded-2xl p-6 space-y-4 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <h3 className={`text-lg font-medium font-mono uppercase text-xs tracking-wider transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{lang === 'zh' ? '测试网络资产负债账目' : 'Balances Ledger'}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              
              <div className={`p-4 rounded-xl flex justify-between items-center font-mono border transition-all duration-300 ${theme.isLight ? 'bg-slate-100/50 border-slate-200' : 'bg-[#030712] border-white/5'}`}>
                <div>
                  <div className="text-[10px] text-slate-500 uppercase">{lang === 'zh' ? 'USDC 承兑体验金现金' : 'USDC Reserve Balance'}</div>
                  <div className={`text-lg sm:text-xl font-bold transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>${walletBalance.usdc.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                </div>
                <Coins className="w-8 h-8 text-emerald-500 opacity-60" />
              </div>

              <div className={`p-4 rounded-xl flex justify-between items-center font-mono border transition-all duration-300 ${theme.isLight ? 'bg-slate-100/50 border-slate-200' : 'bg-[#030712] border-white/5'}`}>
                <div>
                  <div className="text-[10px] text-slate-500 uppercase">{lang === 'zh' ? 'AVM 创世资产代币储备额' : 'AVM Genesis Holdings'}</div>
                  <div className="text-lg sm:text-xl font-bold text-sky-500">{walletBalance.avm.toFixed(1)} AVM</div>
                  <p className="text-[9px] text-slate-500">{lang === 'zh' ? '市值预估: ' : 'Value: '}~${holdingAvmVal.toFixed(2)} USD</p>
                </div>
                <Coins className="w-8 h-8 text-sky-500 opacity-60" />
              </div>

            </div>
          </div>

          {/* ACTIVE NODE LICENSES SYSTEM */}
          <div className={`border rounded-2xl p-6 space-y-4 text-left transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`flex justify-between items-center border-b pb-3 ${theme.isLight ? 'border-slate-200' : 'border-white/5'}`}>
              <h3 className={`text-sm font-semibold uppercase font-mono tracking-wider transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{lang === 'zh' ? '已配售节点许可证算力及收益' : 'Node Holdings & LP Splits'}</h3>
              <span className="text-[11px] text-sky-500 font-mono font-bold">{lang === 'zh' ? '验证人卡槽同步: 在线' : 'Staker Licences Sync: Active'}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className={`border rounded-xl p-4 flex gap-4 items-center transition-all duration-300 ${theme.isLight ? 'bg-slate-100/60 border-slate-200' : 'bg-[#030712] border-white/5'}`}>
                <div className="w-10 h-10 rounded-lg bg-amber-500/10 flex items-center justify-center text-amber-500 shrink-0">
                  <Key className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <div className={`text-xs font-mono font-bold uppercase transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>NODEX Key License</div>
                  <div className="text-[11px] text-slate-400">{lang === 'zh' ? '2 个活跃验证哈希槽' : '2 Active staker slots'}</div>
                  <div className="text-[10px] text-emerald-500 font-mono font-semibold">{lang === 'zh' ? '收益利兑发放中' : 'Yield stream accruing'}</div>
                </div>
              </div>

              <div className={`border rounded-xl p-4 flex gap-4 items-center transition-all duration-300 ${theme.isLight ? 'bg-slate-100/60 border-slate-200' : 'bg-[#030712] border-white/5'}`}>
                <div className="w-10 h-10 rounded-lg bg-teal-500/10 flex items-center justify-center text-teal-600 shrink-0">
                  <Key className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <div className={`text-xs font-mono font-bold uppercase transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>HFLOW Key License</div>
                  <div className="text-[11px] text-slate-400">{lang === 'zh' ? '1 个活跃验证哈希槽' : '1 Active staker slot'}</div>
                  <div className="text-[10px] text-emerald-500 font-mono font-semibold">{lang === 'zh' ? '收益利税结转中' : 'Yield stream accruing'}</div>
                </div>
              </div>
            </div>

            {/* COLLECTABLE FEE WIDGET */}
            <div className={`mt-4 p-4 rounded-xl flex justify-between items-center font-mono text-xs border transition-all duration-300 ${theme.isLight ? 'bg-amber-500/[0.04] border-amber-500/25' : 'bg-amber-500/5 border-amber-400/10'}`}>
              <div>
                <div className="text-slate-400 text-[10px] uppercase">{lang === 'zh' ? '未结转提取的流动池动态收益' : 'Unclaimed dynamic LP Split fees'}</div>
                <div className="text-lg font-bold text-amber-600">${calcClaimable.toFixed(2)} USDC</div>
              </div>
              <button
                disabled={calcClaimable <= 0 || claiming}
                onClick={handleClaim}
                className="px-4 py-2 bg-gradient-to-r from-amber-550 to-yellow-550 text-white rounded-lg text-xs font-bold leading-tight font-mono hover:opacity-90 active:scale-95 disabled:opacity-40 disabled:scale-100 transition-all cursor-pointer flex items-center gap-1 shadow-sm"
              >
                {claiming ? (
                  <>
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    <span>{lang === 'zh' ? '链上结算结转中...' : 'Broadcasting...'}</span>
                  </>
                ) : (
                  <span>{lang === 'zh' ? '承兑分税利息至钱包' : 'Claim to Wallet'}</span>
                )}
              </button>
            </div>
          </div>

          {/* RECENT TRANSACTION LEDGER LIST */}
          <div className={`border rounded-2xl p-6 space-y-4 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <h3 className={`text-sm font-semibold uppercase font-mono tracking-wider transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{lang === 'zh' ? '模拟网络近期流水对账账单' : 'Transaction Ledger'}</h3>
            <div className="space-y-3.5 max-h-[310px] overflow-y-auto pr-1">
              {transactions.slice(0, 8).map((tx) => (
                <div key={tx.id} className={`p-4 rounded-xl flex justify-between items-center font-mono text-xs text-left border transition-all duration-300 ${theme.isLight ? 'bg-slate-100/50 border-slate-250/50' : 'bg-[#030712] border-white/5'}`}>
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded text-[8px] font-bold uppercase ${
                        tx.type === 'buy' || tx.type === 'node_buy' ? 'bg-emerald-500/10 text-emerald-500' :
                        tx.type === 'pledge' ? 'bg-amber-500/10 text-amber-500' :
                        tx.type === 'unpledge' || tx.type === 'sell' ? 'bg-red-500/10 text-red-500' :
                        'bg-slate-850 text-slate-400'
                      }`}>
                        {tx.type === 'buy' ? (lang === 'zh' ? '买入' : 'Buy') :
                         tx.type === 'sell' ? (lang === 'zh' ? '曲线卖出' : 'Sell') :
                         tx.type === 'pledge' ? (lang === 'zh' ? '金库质押' : 'Pledge') :
                         tx.type === 'unpledge' ? (lang === 'zh' ? '到期赎回' : 'Unpledge') :
                         tx.type === 'node_buy' ? (lang === 'zh' ? '许可证认购' : 'Node Buy') : tx.type}
                      </span>
                      <span className={`font-bold uppercase transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{tx.projectSymbol}</span>
                    </div>
                    <div className="text-slate-500 text-[9px] truncate max-w-[200px] sm:max-w-md">{tx.txHash}</div>
                  </div>

                  <div className="text-right">
                    <div className={`font-bold transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{tx.type === 'sell' || tx.type === 'unpledge' ? '+' : '-'}{tx.amount}</div>
                    <div className="text-[10px] text-slate-500">${tx.valueUsd} USD</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Right Hexagonal Badge Wall (4 cols, section 11) */}
        <div className="lg:col-span-4 space-y-6">
          <div className="uppercase tracking-widest text-[#f7d794] font-mono text-[10px] font-bold">{lang === 'zh' ? '探索先驱特权勋章荣誉墙' : 'Achievement & Badges Wall'}</div>
          
          <div className={`border rounded-2xl p-6 space-y-6 text-left relative overflow-hidden transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/5 rounded-full blur-2xl pointer-events-none"></div>

            <div className="space-y-1">
              <h4 className={`text-md font-bold flex items-center gap-1.5 font-sans transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
                <Trophy className="w-5 h-5 text-amber-500" />
                <span>{lang === 'zh' ? '先驱里程碑风标榜' : 'Pioneer Ranks Wall'}</span>
              </h4>
              <p className={`text-[11px] leading-relaxed ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' 
                  ? '您的积分成就会伴随二级曲线对换、许可证申购、锁仓高息和表决互动次数而自动点亮尊享徽章。' 
                  : 'Ranks accumulate dynamically as you interact with platform curves, nodes, and split parameters.'}
              </p>
            </div>

            {/* Badges List Card Deck */}
            <div className="space-y-4">
              {badges.map((b) => {
                const bdg = localizeBadge(b);
                return (
                  <div 
                    key={bdg.id} 
                    className={`p-3.5 rounded-xl border flex items-center gap-3.5 relative overflow-hidden transition-all ${
                      bdg.unlocked 
                        ? 'bg-amber-500/[0.03] border-amber-500/20 shadow' 
                        : (theme.isLight 
                            ? 'bg-slate-100/70 border-slate-200/80 opacity-70 hover:opacity-100' 
                            : 'bg-white/[0.01] border-white/5 opacity-55 hover:opacity-75')
                    }`}
                  >
                    {/* Badge visual indicator */}
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      bdg.unlocked 
                        ? 'bg-amber-500/10 text-amber-500' 
                        : (theme.isLight ? 'bg-slate-100 text-slate-400' : 'bg-white/5 text-slate-500')
                    }`}>
                      {bdg.icon === 'Anchor' && <Shield className="w-4 h-4" />}
                      {bdg.icon === 'ShieldCheck' && <Shield className="w-4 h-4" />}
                      {bdg.icon === 'Award' && <LeaderSymbols className="w-4 h-4" />}
                      {bdg.icon === 'Users' && <Clock className="w-4 h-4" />}
                      {bdg.icon === 'Coins' && <Coins className="w-4 h-4" />}
                      {bdg.icon === 'Flame' && <Flame className="w-4 h-4" />}
                    </div>

                    <div className="space-y-0.5 text-left text-xs leading-snug">
                      <div className="flex items-center gap-1.5 font-sans">
                        <span className={`font-bold transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{bdg.name}</span>
                        {bdg.unlocked && (
                          <span className="text-[9px] text-amber-600 font-mono font-bold bg-amber-500/10 px-1 rounded-sm">
                            {lang === 'zh' ? '已点亮' : 'UNLOCKED'}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-450 leading-normal">{bdg.description}</p>
                      {bdg.unlocked && bdg.unlockedAt && (
                        <div className="text-[8px] text-slate-550 font-mono">{lang === 'zh' ? '达成时刻: ' : 'Claimed: '}{bdg.unlockedAt}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}

// Fallback visual token icon
function LeaderSymbols(props: any) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="8" r="6" />
      <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
    </svg>
  );
}
