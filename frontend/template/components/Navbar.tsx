/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Menu, X, Wallet, Network, Coins, Sparkles, Languages, Palette, Moon, Sun, Flame, Heart } from 'lucide-react';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';

interface NavbarProps {
  currentTab: string;
  setTab: (tab: string) => void;
  walletConnected: boolean;
  setWalletConnected: (connected: boolean) => void;
  walletBalance: { usdc: number; avm: number };
}

export default function Navbar({
  currentTab,
  setTab,
  walletConnected,
  setWalletConnected,
  walletBalance
}: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { lang, setLang, t } = useLanguage();
  const { theme, setTheme } = useTheme();

  const navItems = [
    { id: 'home', label: t('nav.protocol') },
    { id: 'projects', label: t('nav.projects') },
    { id: 'create', label: t('nav.launch') },
    { id: 'governance', label: t('nav.governance') },
    { id: 'dashboard', label: t('nav.dashboard') },
    { id: 'admin', label: t('nav.operations') }
  ];

  return (
    <nav className={`fixed top-0 left-0 right-0 z-50 backdrop-blur-md border-b animate-fade-in transition-all duration-300 ${theme.navBg} ${theme.cardBorder}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <div className="flex items-center gap-2 cursor-pointer" onClick={() => setTab('home')}>
            <div className={`relative flex items-center justify-center w-9 h-9 rounded-lg overflow-hidden border ${theme.isLight ? 'border-slate-200' : 'border-white/10'} shadow-lg transition-all duration-300`}>
              <img src="/src/assets/images/avm_logo_1781490849236.jpg" alt="Logo" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            </div>
            <div>
              <span className={`font-semibold tracking-tight text-xl transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
                <span className={`text-transparent bg-clip-text bg-gradient-to-r ${theme.logoGradient} font-black transition-all duration-300`}>SeedX</span>
              </span>
              <div className={`text-[9px] font-mono tracking-widest -mt-0.5 uppercase transition-colors duration-300 ${theme.isLight ? 'text-indigo-600' : 'text-sky-400'}`}>AVM LAUNCHPAD</div>
            </div>
          </div>

          {/* Desktop Nav Items */}
          <div className="hidden md:flex items-center space-x-1">
            {navItems.map((item) => {
              const active = currentTab === item.id || (item.id === 'projects' && currentTab.startsWith('project:'));
              return (
                <button
                  key={item.id}
                  id={`nav-${item.id}`}
                  onClick={() => setTab(item.id)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-all duration-300 border ${
                    active
                      ? `${theme.accentText} ${theme.isLight ? 'bg-indigo-50/80 border-indigo-200' : 'bg-white/5 border-white/10'}`
                      : `${theme.isLight ? 'text-slate-500 hover:text-slate-800 hover:bg-slate-100' : 'text-slate-400 hover:text-white hover:bg-white/5'} border-transparent`
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Controls & Language & Wallet Panel (desktop) */}
          <div className="hidden md:flex items-center gap-4">
            {/* Direct Day/Night Toggle Button */}
            <button
              onClick={() => {
                if (theme.isLight) {
                  setTheme('midnight');
                } else {
                  setTheme('aeroblue');
                }
              }}
              id="theme-toggle-direct"
              className={`px-3 py-1.5 text-xs font-bold font-mono border rounded-xl flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                theme.isLight 
                  ? 'bg-slate-100 hover:bg-slate-200/85 text-slate-700 border-slate-200' 
                  : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/10'
              }`}
              title={lang === 'zh' ? (theme.isLight ? '切换至黑夜版' : '切换至白昼版') : (theme.isLight ? 'Switch to Midnight' : 'Switch to Daylight')}
            >
              {theme.isLight ? (
                <>
                  <Moon className="w-3.5 h-3.5 text-slate-650" />
                  <span>{lang === 'zh' ? '黑夜版' : 'Midnight'}</span>
                </>
              ) : (
                <>
                  <Sun className="w-3.5 h-3.5 text-slate-350" />
                  <span>{lang === 'zh' ? '白昼版' : 'Daylight'}</span>
                </>
              )}
            </button>

            {/* Elegant Language toggle option */}
            <button
              onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
              id="lang-toggle-desktop"
              className={`px-3 py-1.5 text-xs font-bold font-mono border rounded-xl flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                theme.isLight 
                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200' 
                  : 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/10'
              }`}
              title="切换语言 / Switch Language"
            >
              <Languages className="w-3.5 h-3.5 text-slate-500" />
              <span>{lang === 'zh' ? 'EN' : '中文'}</span>
            </button>

            {walletConnected ? (
              <div className="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl px-3 py-1.5 pl-4 animate-fade-in">
                <div className="flex flex-col text-right font-mono text-[11px]">
                  <div className="text-slate-400 flex items-center justify-end gap-1">
                    <Coins className="w-3 h-3 text-emerald-400" />
                    <span>{walletBalance.usdc.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC</span>
                  </div>
                  <div className="text-sky-300 flex items-center justify-end gap-1">
                    <Network className="w-3 h-3 text-sky-400" />
                    <span>{walletBalance.avm.toFixed(1)} AVM</span>
                  </div>
                </div>
                <button
                  id="wallet-trigger-disconnect"
                  onClick={() => setWalletConnected(false)}
                  className="px-2.5 py-1 text-xs bg-red-950/40 text-red-300 hover:bg-red-900/40 rounded-lg border border-red-500/20 transition-all font-mono"
                >
                  {lang === 'zh' ? '0x99AA...断开' : '0x99AA...Disconnect'}
                </button>
              </div>
            ) : (
              <button
                id="wallet-trigger-connect"
                onClick={() => setWalletConnected(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-sky-400 to-indigo-500 hover:from-sky-300 hover:to-indigo-400 text-slate-950 shadow-md shadow-sky-400/20 active:scale-95 transition-all"
              >
                <Wallet className="w-4 h-4" />
                <span>{t('wallet.connect')}</span>
              </button>
            )}
          </div>

          {/* Mobile menu button controls */}
          <div className="md:hidden flex items-center gap-2">
            {/* Day-night quick toggle for mobile */}
            <button
               onClick={() => {
                 if (theme.isLight) {
                   setTheme('midnight');
                 } else {
                   setTheme('aeroblue');
                 }
               }}
               id="theme-toggle-mobile"
               className={`p-2 rounded-xl cursor-pointer border ${
                 theme.isLight ? 'text-slate-700 bg-slate-100 border-slate-200' : 'text-slate-300 bg-white/5 border-white/10'
               }`}
             >
               {theme.isLight ? <Moon className="w-4 h-4 text-slate-550" /> : <Sun className="w-4 h-4 text-slate-400" />}
             </button>

            {/* Language toggle trigger mobile */}
            <button
              onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
              id="lang-toggle-mobile"
              className={`p-2 rounded-xl cursor-pointer border ${
                theme.isLight ? 'text-slate-700 bg-slate-100 border-slate-200' : 'text-slate-300 bg-white/5 border-white/10'
              }`}
            >
              <Languages className="w-4 h-4 text-slate-550" />
            </button>

            {walletConnected && (
              <div className={`border rounded-xl px-2 py-1 text-xs font-mono ${
                theme.isLight ? 'bg-slate-100 border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-slate-300'
              }`}>
                ${walletBalance.usdc.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
            )}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className={`p-2 rounded-lg transition-all ${
                theme.isLight ? 'text-slate-700 hover:text-black hover:bg-slate-100' : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

          {/* Mobile Drawer Menu */}
          {mobileMenuOpen && (
            <div className={`md:hidden border-b px-4 pt-2 pb-4 space-y-2 transition-colors duration-300 ${
              theme.isLight ? 'bg-white border-slate-200' : 'bg-[#030712] border-white/10'
            }`}>
              {navItems.map((item) => {
                const active = currentTab === item.id || (item.id === 'projects' && currentTab.startsWith('project:'));
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full text-left px-4 py-2.5 rounded-lg text-sm font-medium transition-all ${
                      active
                        ? `${theme.accentText} ${theme.isLight ? 'bg-indigo-50 border border-indigo-200' : 'bg-white/5 border border-white/10'}`
                        : `${theme.isLight ? 'text-slate-500 hover:text-slate-800' : 'text-slate-400 hover:text-white'}`
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}

              <div className={`pt-2 border-t flex flex-col gap-2 ${theme.isLight ? 'border-slate-100' : 'border-white/5'}`}>
            {walletConnected ? (
              <div className={`space-y-2 p-3 rounded-lg ${theme.isLight ? 'bg-slate-50' : 'bg-white/5'}`}>
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-400">{lang === 'zh' ? '可用余额 (USDC):' : 'Balance USD:'}</span>
                  <span className={`${theme.isLight ? 'text-slate-800' : 'text-slate-250'} font-semibold`}>${walletBalance.usdc.toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-400">{lang === 'zh' ? 'AVM 余额:' : 'AVM:'}</span>
                  <span className={`${theme.isLight ? 'text-slate-800' : 'text-slate-250'} font-semibold`}>{walletBalance.avm.toFixed(1)}</span>
                </div>
                <button
                  onClick={() => setWalletConnected(false)}
                  className="w-full py-2 bg-red-950/40 text-red-300 rounded-lg border border-red-500/20 text-xs font-mono text-center"
                >
                  {lang === 'zh' ? '断开模拟钱包' : 'Disconnect Wallet'}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setWalletConnected(true)}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-sky-400 to-indigo-500 text-slate-950"
              >
                <Wallet className="w-4 h-4" />
                <span>{t('wallet.connect')}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
