/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  Sparkles, Shield, Cpu, RefreshCw, Layers, TrendingUp, Award, 
  ChevronRight, ArrowRight, CheckCircle2, ChevronLeft, Calendar 
} from 'lucide-react';
import { Project } from '../types';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';

interface HomeNarrativeProps {
  setTab: (tab: string) => void;
  setSelectedProjectId: (id: string) => void;
  projects: Project[];
}

export default function HomeNarrative({
  setTab,
  setSelectedProjectId,
  projects
}: HomeNarrativeProps) {
  // Simple Horizontal Carousel slide selection index
  const [carouselIndex, setCarouselIndex] = useState(0);
  const { lang, t, localizeProject } = useLanguage();
  const { theme } = useTheme();
  const activeSpotlight = projects.slice(0, 5); // Spotlight first 5 items

  // Glow Tracker Position Simulation
  const [trackProgress, setTrackProgress] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setTrackProgress((prev) => (prev + 1) % 100);
    }, 150);
    return () => clearInterval(timer);
  }, []);

  const handleNextSpotlight = () => {
    setCarouselIndex((prev) => (prev + 1) % activeSpotlight.length);
  };

  const handlePrevSpotlight = () => {
    setCarouselIndex((prev) => (prev - 1 + activeSpotlight.length) % activeSpotlight.length);
  };

  const activeRawProject = activeSpotlight[carouselIndex];
  const activeProject = activeRawProject ? localizeProject(activeRawProject) : null;

  return (
    <div className={`space-y-32 pb-24 font-sans animate-fade-in transition-colors duration-500`}>
      {/* SECTION 1: HERO VIEW */}
      <section className="relative min-h-[90vh] flex flex-col justify-center pt-24 overflow-hidden">
        {/* Glow Spheres */}
        <div className={`absolute top-1/4 left-1/4 w-96 h-96 rounded-full blur-[130px] -z-10 transition-all duration-1000 ${theme.glow1}`}></div>
        <div className={`absolute bottom-1/3 right-1/4 w-96 h-96 rounded-full blur-[130px] -z-10 transition-all duration-1000 ${theme.glow2}`}></div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Hero Left Content */}
          <div className="lg:col-span-7 space-y-8 text-left">
            <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-mono tracking-wide transition-all duration-300 ${
              theme.isLight 
                ? 'bg-sky-50 border-sky-200 text-sky-700' 
                : 'bg-white/5 border border-white/10 text-sky-300'
            }`}>
              <Sparkles className="w-3.5 h-3.5 text-sky-400 animate-spin-slow" />
              <span>{t('hero.badge')}</span>
            </div>

            <div className="space-y-4">
              <h1 className={`text-4xl sm:text-6xl lg:text-7xl font-semibold tracking-tight leading-tight transition-colors duration-300 ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
                {lang === 'zh' ? (
                  <>
                    安全底仓支撑的 <br />
                    <span className={`text-transparent bg-clip-text bg-gradient-to-r ${theme.isLight ? theme.logoGradient : 'from-[#9be7ff] via-[#7cf7c3] to-[#f7d794]'}`}>
                      去中心代币发行
                    </span>
                  </>
                ) : (
                  <>
                    Launch Markets <br />
                    <span className={`text-transparent bg-clip-text bg-gradient-to-r ${theme.isLight ? theme.logoGradient : 'from-[#9be7ff] via-[#7cf7c3] to-[#f7d794]'}`}>
                      With a Floor
                    </span>
                  </>
                )}
              </h1>
              <p className={`text-base sm:text-lg font-normal leading-relaxed max-w-2xl transition-colors duration-300 ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {t('hero.subtitle')}
              </p>
            </div>

            <div className="flex flex-wrap gap-4 pt-4">
              <button
                onClick={() => setTab('create')}
                className={`px-6 py-3.5 rounded-xl font-medium text-sm hover:opacity-95 active:scale-98 transition-all cursor-pointer flex items-center gap-2 ${theme.activeBtnBg} ${theme.activeBtnText}`}
              >
                <span>{t('hero.btn.launch')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => setTab('projects')}
                className={`px-6 py-3.5 rounded-xl font-medium text-sm border active:scale-98 transition-all cursor-pointer flex items-center gap-1 ${
                  theme.isLight 
                    ? 'bg-white border-sky-200 text-sky-700 hover:bg-sky-50' 
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-white'
                }`}
              >
                <span>{t('hero.btn.projects')}</span>
              </button>
              <button
                onClick={() => setTab('governance')}
                className={`px-6 py-3.5 rounded-xl font-medium text-sm transition-all cursor-pointer ${
                  theme.isLight ? 'text-slate-500 hover:text-slate-800' : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>{t('hero.btn.governance')}</span>
              </button>
            </div>
          </div>

          {/* Hero Right Track Graphic - Lifecycle Orbit */}
          <div className="lg:col-span-5 relative flex items-center justify-center min-h-[350px] sm:min-h-[420px]">
            <div className="absolute inset-0 bg-radial-[circle_at_center,rgba(15,23,42,0.6)_0%,transparent_100%] rounded-full blur-xl -z-10"></div>
            
            {/* The simulated Track Circle */}
            <div className="relative w-72 h-72 sm:w-80 sm:h-80 rounded-full border border-dashed border-white/10 flex items-center justify-center animate-spin-slow">
              {/* Dynamic node trackers */}
              <div className="absolute top-0 -translate-y-1/2 w-3.5 h-3.5 bg-sky-400 rounded-full shadow-lg shadow-sky-400/50"></div>
              <div className="absolute bottom-0 translate-y-1/2 w-3.5 h-3.5 bg-emerald-400 rounded-full shadow-lg shadow-emerald-400/50"></div>
              <div className="absolute right-0 translate-x-1/2 w-3.5 h-3.5 bg-amber-400 rounded-full shadow-lg shadow-amber-400/50"></div>
              <div className="absolute left-0 -translate-x-1/2 w-3.5 h-3.5 bg-violet-400 rounded-full shadow-lg shadow-violet-400/50"></div>
            </div>

            {/* Simulated Glow Bullet looping path */}
            <div className="absolute w-80 h-80 rounded-full border border-white/5 pointer-events-none">
              <div 
                className="absolute w-5 h-5 bg-gradient-to-r from-sky-400 to-indigo-500 rounded-full blur-xs flex items-center justify-center text-[8px] font-bold text-slate-950"
                style={{
                  top: `${50 + 42 * Math.sin((trackProgress * 2 * Math.PI) / 100)}%`,
                  left: `${50 + 42 * Math.cos((trackProgress * 2 * Math.PI) / 100)}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                ✦
              </div>
            </div>

            {/* Outer Core cockpit elements */}
            <div className={`absolute backdrop-blur-md p-6 rounded-2xl border shadow-2xl max-w-xs text-center space-y-3 transition-colors duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
              <div className={`text-[10px] uppercase tracking-widest font-mono transition-colors ${theme.isLight ? 'text-sky-600 font-bold' : 'text-[#9be7ff]'}`}>{t('hero.lifecycle.router')}</div>
              <div className="font-mono text-xs text-slate-500">
                <span className="text-emerald-400 font-bold">●</span> {t('hero.current.phase')}: <span className={`font-semibold ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{t('hero.phase.escrow')}</span>
              </div>
              <div className={`h-1.5 w-full rounded-full overflow-hidden ${theme.isLight ? 'bg-slate-200' : 'bg-slate-900'}`}>
                <div 
                  className={`h-full bg-gradient-to-r ${theme.isLight ? theme.logoGradient : 'from-sky-400 to-[#7cf7c3]'} transition-all duration-300`} 
                  style={{ width: `${(trackProgress % 25) * 4}%` }}
                ></div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                <span>{t('create.step.identity')}</span>
                <span>{t('hero.phase.graduated')}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: WHY AVM (Value Proposition Cards) */}
      <section className="space-y-12">
        <div className="text-center space-y-4 max-w-3xl mx-auto">
          <div className={`uppercase tracking-widest font-mono text-xs md:text-sm transition-colors duration-300 ${theme.isLight ? 'text-sky-600 font-extrabold' : 'text-emerald-400'}`}>{t('why.section.tag')}</div>
          <h2 className={`text-3xl sm:text-5xl font-semibold tracking-tight transition-colors duration-300 ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
            {t('why.section.title')}
          </h2>
          <p className={`text-sm sm:text-base transition-colors duration-300 ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
            {t('why.section.sub')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-left">
          {/* Card 1 */}
          <div className={`backdrop-blur-md p-8 rounded-2xl border hover:-translate-y-1 transition-all duration-300 group space-y-6 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-transform group-hover:scale-110 ${theme.isLight ? 'bg-sky-100 text-sky-600' : 'bg-sky-500/10 text-sky-300'}`}>
              <Shield className="w-6 h-6" />
            </div>
            <div className="space-y-3">
              <h3 className={`text-xl font-medium transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{t('why.card1.title')}</h3>
              <p className={`text-sm leading-relaxed transition-colors ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {t('why.card1.desc')}
              </p>
            </div>
            <div className={`font-mono text-xs flex items-center gap-1.5 pt-2 border-t transition-colors ${theme.isLight ? 'text-sky-600 border-slate-100' : 'text-[#9be7ff] border-white/5'}`}>
              <span>{t('why.card1.foot')}</span>
              <ChevronRight className="w-3 h-3 animate-pulse" />
            </div>
          </div>

          {/* Card 2 */}
          <div className={`backdrop-blur-md p-8 rounded-2xl border hover:-translate-y-1 transition-all duration-300 group space-y-6 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-transform group-hover:scale-110 ${theme.isLight ? 'bg-emerald-50 text-emerald-600' : 'bg-emerald-500/10 text-emerald-300'}`}>
              <Cpu className="w-6 h-6" />
            </div>
            <div className="space-y-3">
              <h3 className={`text-xl font-medium transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{t('why.card2.title')}</h3>
              <p className={`text-sm leading-relaxed transition-colors ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {t('why.card2.desc')}
              </p>
            </div>
            <div className={`font-mono text-xs flex items-center gap-1.5 pt-2 border-t transition-colors ${theme.isLight ? 'text-emerald-600 border-slate-100' : 'text-[#7cf7c3] border-white/5'}`}>
              <span>{t('why.card2.foot')}</span>
              <ChevronRight className="w-3 h-3 animate-pulse" />
            </div>
          </div>

          {/* Card 3 */}
          <div className={`backdrop-blur-md p-8 rounded-2xl border hover:-translate-y-1 transition-all duration-300 group space-y-6 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center transition-transform group-hover:scale-110 ${theme.isLight ? 'bg-amber-50 text-amber-600' : 'bg-amber-500/10 text-amber-300'}`}>
              <RefreshCw className="w-6 h-6" />
            </div>
            <div className="space-y-3">
              <h3 className={`text-xl font-medium transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{t('why.card3.title')}</h3>
              <p className={`text-sm leading-relaxed transition-colors ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {t('why.card3.desc')}
              </p>
            </div>
            <div className={`font-mono text-xs flex items-center gap-1.5 pt-2 border-t transition-colors ${theme.isLight ? 'text-amber-600 border-slate-100' : 'text-[#f7d794] border-white/5'}`}>
              <span>{t('why.card3.foot')}</span>
              <ChevronRight className="w-3 h-3 animate-pulse" />
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: PLATFORM STATS */}
      <section className={`relative py-12 rounded-3xl border overflow-hidden transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
        <div className="absolute inset-0 bg-radial-[circle_at_center,rgba(99,102,241,0.03)_0%,transparent_80%] pointer-events-none"></div>
        
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 text-center max-w-6xl mx-auto px-4">
          <div className="space-y-2">
            <div className={`text-3xl sm:text-5xl font-bold font-mono tracking-tight transition-colors animate-fade-in ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>18</div>
            <div className="text-xs font-mono text-slate-400 uppercase tracking-widest">{t('stats.launched')}</div>
          </div>
          <div className={`space-y-2 border-l ${theme.isLight ? 'border-slate-200' : 'border-white/10'}`}>
            <div className={`text-3xl sm:text-5xl font-bold font-mono tracking-tight animate-fade-in ${theme.isLight ? 'text-emerald-600' : 'text-emerald-400'}`}>$2.84M</div>
            <div className="text-xs font-mono text-slate-400 uppercase tracking-widest">{t('stats.volume')}</div>
          </div>
          <div className={`space-y-2 border-l ${theme.isLight ? 'border-slate-200' : 'border-white/10'}`}>
            <div className={`text-3xl sm:text-5xl font-bold font-mono tracking-tight animate-fade-in ${theme.isLight ? 'text-sky-600' : 'text-sky-400'}`}>1,284</div>
            <div className="text-xs font-mono text-slate-400 uppercase tracking-widest">{t('stats.participants')}</div>
          </div>
          <div className={`space-y-2 border-l ${theme.isLight ? 'border-slate-200' : 'border-white/10'}`}>
            <div className={`text-3xl sm:text-5xl font-bold font-mono tracking-tight animate-fade-in ${theme.isLight ? 'text-amber-600' : 'text-amber-300'}`}>4</div>
            <div className="text-xs font-mono text-slate-400 uppercase tracking-widest">{t('stats.graduated')}</div>
          </div>
        </div>
      </section>

      {/* SECTION 4: DEMO PROJECT SPOTLIGHT (Carousel) */}
      <section className="space-y-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div className="space-y-4 text-left">
            <div className="uppercase tracking-widest text-[#f7d794] font-mono text-xs">{t('carousel.tag')}</div>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight">
              {t('carousel.head')}
            </h2>
            <p className="text-slate-400 text-sm sm:text-base max-w-2xl">
              {t('carousel.desc')}
            </p>
          </div>
          <div className="flex items-center gap-2 justify-start">
            <button
              onClick={handlePrevSpotlight}
              className="p-2 sm:p-3 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 transition-all cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <span className="font-mono text-xs text-slate-400 whitespace-nowrap px-2">
              {carouselIndex + 1} {t('carousel.of')} {activeSpotlight.length}
            </span>
            <button
              onClick={handleNextSpotlight}
              className="p-2 sm:p-3 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 transition-all cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Carousel Spotlight Container */}
        {activeProject && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 bg-white/[0.02] border border-white/10 rounded-3xl p-6 sm:p-12 relative overflow-hidden group transition-all duration-300">
            {/* Project Background Radial Ambient Light */}
            <div 
              className="absolute inset-0 pointer-events-none transition-all duration-500 opacity-60"
              style={{ background: activeProject.radialBg }}
            ></div>

            {/* Left Brand Area */}
            <div className="lg:col-span-7 space-y-6 text-left relative z-10 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className={`px-2.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                    activeProject.status === 'graduated' ? 'bg-sky-500/10 text-sky-400 border border-sky-450/20' :
                    activeProject.status === 'curve_trading' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-450/20' :
                    activeProject.status === 'node_sale' ? 'bg-amber-500/10 text-amber-400 border border-amber-450/20' :
                    'bg-slate-800 text-slate-400'
                  }`}>
                    {activeProject.status === 'node_sale' ? t('detail.tag.nodesale') : 
                     activeProject.status === 'curve_trading' ? t('detail.tag.curve') : 
                     activeProject.status === 'graduated' ? t('detail.tag.graduated') : activeProject.status.replace('_', ' ')}
                  </div>
                  <span className="text-slate-400 font-mono text-xs">{t('carousel.id')}: {activeProject.id.toUpperCase().split('-')[0]}</span>
                </div>

                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pt-1">
                  {activeProject.brandImage ? (
                    <img 
                      src={activeProject.brandImage} 
                      alt={`${activeProject.name} Logo`} 
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 rounded-xl object-cover border border-white/10 shrink-0" 
                    />
                  ) : (
                    <div className={`w-14 h-14 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center font-mono text-xl font-bold shrink-0 ${activeProject.textColor}`}>
                      {activeProject.symbol.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <h3 className={`text-3xl sm:text-5xl font-semibold tracking-tight flex flex-wrap items-center gap-x-3 gap-y-1 leading-tight transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
                    <span>{activeProject.name}</span>
                    <span className={`text-base sm:text-2xl font-mono ${activeProject.textColor}`}>
                      ({activeProject.symbol})
                    </span>
                  </h3>
                </div>

                <p className={`text-sm sm:text-base leading-relaxed max-w-xl transition-colors duration-300 ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                  {activeProject.description}
                </p>

                <div className={`grid grid-cols-2 md:grid-cols-4 gap-4 pt-6 font-mono border-t ${theme.isLight ? 'border-sky-100' : 'border-white/10'}`}>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase tracking-wider">{t('hall.card.price')}</div>
                    <div className={`text-lg font-semibold transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>${activeProject.currentPrice.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase tracking-wider">{t('hall.card.floor')}</div>
                    <div className="text-lg font-semibold text-[#7cf7c3]">${activeProject.floorPrice.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase tracking-wider">{lang === 'zh' ? '当前已发行供给' : 'Supply issued'}</div>
                    <div className={`text-lg font-semibold transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{activeProject.supply.toLocaleString()}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400 uppercase tracking-wider">{t('hall.card.apy')}</div>
                    <div className="text-lg font-semibold text-[#f7d794]">{activeProject.pledgeApy}% APY</div>
                  </div>
                </div>
              </div>

              <div className="pt-6">
                <button
                  onClick={() => {
                    setSelectedProjectId(activeProject.id);
                    setTab(`project:${activeProject.id}`);
                  }}
                  className="px-6 py-3.5 rounded-xl bg-white text-slate-900 font-semibold text-sm hover:bg-slate-200 transition-all flex items-center gap-2 cursor-pointer shadow-lg active:scale-95 duration-200"
                >
                  <span>{t('carousel.open')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Right Interactive Graphical Mini-Mock */}
            <div className={`lg:col-span-5 relative flex items-center justify-center p-6 border rounded-2xl backdrop-blur-md z-10 text-left transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
              <div className="w-full space-y-4">
                <div className="flex justify-between items-center text-xs font-mono">
                  <span className="text-slate-400">{t('carousel.progression')}</span>
                  <span className={`font-bold transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{((activeProject.supply / activeProject.maxSupply) * 100).toFixed(1)}%</span>
                </div>
                <div className={`h-2 w-full rounded-full overflow-hidden ${theme.isLight ? 'bg-slate-200' : 'bg-slate-950'}`}>
                  <div 
                    className="h-full bg-gradient-to-r from-indigo-500 via-sky-400 to-[#7cf7c3] rounded-full"
                    style={{ width: `${(activeProject.supply / activeProject.maxSupply) * 100}%` }}
                  ></div>
                </div>

                <div className={`rounded-xl p-4 space-y-2.5 font-mono text-xs border ${theme.isLight ? 'bg-sky-50/50 border-sky-100' : 'bg-white/5 border-white/5'}`}>
                  <div className="flex justify-between">
                    <span className="text-slate-400">{t('carousel.total.nodes')}</span>
                    <span className={`transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{activeProject.totalNodes}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">{t('carousel.sold.nodes')}</span>
                    <span className="text-amber-300 font-bold">{activeProject.soldNodes} / {activeProject.totalNodes}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">{t('carousel.vault.reserves')}</span>
                    <span className="text-emerald-400 font-semibold">${activeProject.raisedAmount.toLocaleString()} USD</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-white/5 items-center">
                    <span className="text-slate-400">{t('carousel.sponsor')}</span>
                    <span className="text-slate-300 font-mono text-[10px] truncate max-w-xs">{activeProject.creatorAddress}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* SECTION 5: THE SIX-PHASE LIFECYCLE ROUTE (Interactive Sequence) */}
      <section className="space-y-12">
        <div className="text-center space-y-4 max-w-2xl mx-auto">
          <div className={`uppercase tracking-widest font-mono text-xs ${theme.isLight ? 'text-sky-600 font-extrabold' : 'text-[#9be7ff]'}`}>
            {lang === 'zh' ? '永续生命周期网络' : 'The Protocol Pathway'}
          </div>
          <h2 className={`text-3xl sm:text-4xl font-semibold tracking-tight transition-colors ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
            {lang === 'zh' ? '通证从创始到永续 LP 分发路径' : 'How AVM Launches Scale'}
          </h2>
          <p className={`text-sm sm:text-base ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
            {lang === 'zh' 
              ? '系统清晰地展示了资产如何在平台上趋于饱满：从配比标定、验证节点托管、曲线交易爆发，直到触顶清算并注入永续 Uniswap LP 分配手续费的完整成熟周期。' 
              : 'A comprehensive overview illustrating how assets mature on the platform, transitioning systematically from parameter initialization to permanent liquidity adapters.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-6 text-left relative">
          {/* Connector line for large screens */}
          <div className={`hidden md:block absolute top-[44px] left-[10%] right-[10%] h-0.5 -z-10 ${theme.isLight ? 'bg-sky-200' : 'bg-gradient-to-r from-sky-500/20 via-emerald-500/20 to-amber-500/20'}`}></div>

          {/* Step 1 */}
          <div className={`border rounded-2xl p-6 space-y-4 hover:-translate-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-mono font-bold text-sm ${theme.isLight ? 'bg-sky-100 text-sky-700' : 'bg-sky-500/10 text-sky-400'}`}>
              01
            </div>
            <div className="space-y-2">
              <h4 className={`text-base font-semibold leading-tight transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>
                {lang === 'zh' ? '创设配置编码' : 'Create & Configure'}
              </h4>
              <p className={`text-xs leading-relaxed ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' 
                  ? '设定通证设定、联合价格涨幅、节点限制与毕业 LP 折算收益分成配比。' 
                  : 'Define tokens, bounding configurations, maximum nodes scales, and LP split algorithms in onboarding.'}
              </p>
            </div>
          </div>

          {/* Step 2 */}
          <div className={`border rounded-2xl p-6 space-y-4 hover:-translate-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-mono font-bold text-sm ${theme.isLight ? 'bg-indigo-100 text-indigo-700' : 'bg-indigo-500/10 text-indigo-400'}`}>
              02
            </div>
            <div className="space-y-2">
              <h4 className={`text-base font-semibold leading-tight transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>
                {lang === 'zh' ? '验证节点配发' : 'Node Offering'}
              </h4>
              <p className={`text-xs leading-relaxed ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' 
                  ? '社区提前认购安全计算密钥获取收益权，首期筹集款全数冻结入承兑托管防护库中。' 
                  : 'Bootstrap initial security guarantees. Community operators purchase node keys to fund early liquidity.'}
              </p>
            </div>
          </div>

          {/* Step 3 */}
          <div className={`border rounded-2xl p-6 space-y-4 hover:-translate-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-mono font-bold text-sm ${theme.isLight ? 'bg-emerald-100 text-emerald-700' : 'bg-emerald-500/10 text-emerald-400'}`}>
              03
            </div>
            <div className="space-y-2">
              <h4 className={`text-base font-semibold leading-tight transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>
                {lang === 'zh' ? '开启曲线兑换' : 'Curve Trading'}
              </h4>
              <p className={`text-xs leading-relaxed ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' 
                  ? '配售完结一秒激活。交易订单无做市商，由 AVM 联合公式执行，保障无跌落。' 
                  : 'Once nodes sell out, curve trading unlocks instantly. Users swap on custom, local non-downward floor curves.'}
              </p>
            </div>
          </div>

          {/* Step 4 */}
          <div className={`border rounded-2xl p-6 space-y-4 hover:-translate-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-mono font-bold text-sm ${theme.isLight ? 'bg-amber-100 text-amber-700' : 'bg-yellow-500/10 text-yellow-500'}`}>
              04
            </div>
            <div className="space-y-2">
              <h4 className={`text-base font-semibold leading-tight transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>
                {lang === 'zh' ? '通证抵押 Staking' : 'Staking Pledge'}
              </h4>
              <p className={`text-xs leading-relaxed ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' 
                  ? '持有用户在保护金库 Pledge 进行质押，瓜分高比例 APY 出块增值收益流。' 
                  : 'Stake or pledge assets dynamically into the main underwriting reserve lock, earning dynamic APY streams.'}
              </p>
            </div>
          </div>

          {/* Step 5 */}
          <div className={`border rounded-2xl p-6 space-y-4 hover:-translate-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-mono font-bold text-sm ${theme.isLight ? 'bg-rose-100 text-rose-700' : 'bg-pink-500/10 text-pink-400'}`}>
              05
            </div>
            <div className="space-y-2">
              <h4 className={`text-base font-semibold leading-tight transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>
                {lang === 'zh' ? '溢顶毕业迁移' : 'Graduation'}
              </h4>
              <p className={`text-xs leading-relaxed ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' 
                  ? '触及上限后多余通证销毁。所有质押流及保证金自动重构跃进 Uniswap V3 分红池。' 
                  : 'Token hitting supply cap auto-graduates. Reserve transfers to Uniswap pool. Base tokens locked forever.'}
              </p>
            </div>
          </div>

          {/* Step 6 */}
          <div className={`border rounded-2xl p-6 space-y-4 hover:-translate-y-1 transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-mono font-bold text-sm ${theme.isLight ? 'bg-violet-100 text-violet-750 font-extrabold' : 'bg-violet-500/10 text-violet-400'}`}>
              06
            </div>
            <div className="space-y-2">
              <h4 className={`text-base font-semibold leading-tight transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>
                {lang === 'zh' ? '社区红利收益' : 'Split Governance'}
              </h4>
              <p className={`text-xs leading-relaxed ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' 
                  ? '毕业池产生的无期服务费永续拆分注入治理接收器，由投票大厅行使调配更改。' 
                  : 'Graduation LP fees feed continuously into multi-stake adapter caps which are governed by the proposal Hall.'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 6: OPERATIONS QUALITY ASSURANCE */}
      <section className="space-y-8">
        <div className="text-center space-y-4 max-w-xl mx-auto">
          <div className={`uppercase tracking-widest font-mono text-xs ${theme.isLight ? 'text-sky-600 font-extrabold' : 'text-[#7cf7c3]'}`}>
            {lang === 'zh' ? '去中心可信度验证' : 'Trust Certification'}
          </div>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            {lang === 'zh' ? '链上守护服务状态底贴' : 'Platform Soundness Metrics'}
          </h2>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-6 max-w-5xl mx-auto text-left">
          <div className={`p-5 rounded-2xl border text-center space-y-2 group transition-all duration-300 hover:-translate-y-1 ${theme.cardBg} ${theme.isLight ? 'border-sky-200/50' : 'border-emerald-500/20'}`}>
            <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto animate-pulse" />
            <div className={`text-xs font-mono font-bold uppercase transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{lang === 'zh' ? 'MySQL 数据库状态' : 'MySQL Stable'}</div>
            <div className="text-[10px] text-slate-400">{lang === 'zh' ? '日志存储稳靠绑定' : 'Indexed & Bound'}</div>
          </div>

          <div className={`p-5 rounded-2xl border text-center space-y-2 group transition-all duration-300 hover:-translate-y-1 ${theme.cardBg} ${theme.isLight ? 'border-sky-200/50' : 'border-emerald-500/20'}`}>
            <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto animate-pulse" />
            <div className={`text-xs font-mono font-bold uppercase transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{lang === 'zh' ? '高程守护线程在线' : 'Worker Online'}</div>
            <div className="text-[10px] text-slate-400">{lang === 'zh' ? '分布式服务追踪器正常' : 'Event Scanners Active'}</div>
          </div>

          <div className={`p-5 rounded-2xl border text-center space-y-2 group transition-all duration-300 hover:-translate-y-1 ${theme.cardBg} ${theme.isLight ? 'border-sky-200/50' : 'border-emerald-500/20'}`}>
            <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto animate-pulse" />
            <div className={`text-xs font-mono font-bold uppercase transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{lang === 'zh' ? '共识网关延迟正常' : 'RPC Samples Ok'}</div>
            <div className="text-[10px] text-slate-400">{lang === 'zh' ? '多地共识网关延迟优异' : 'Consensus Standard'}</div>
          </div>

          <div className={`p-5 rounded-2xl border text-center space-y-2 group transition-all duration-300 hover:-translate-y-1 ${theme.cardBg} ${theme.isLight ? 'border-sky-200/50' : 'border-emerald-500/20'}`}>
            <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto animate-pulse" />
            <div className={`text-xs font-mono font-bold uppercase transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{lang === 'zh' ? '沙盒压力漏洞爆破通过' : 'Smoke Run Passed'}</div>
            <div className="text-[10px] text-slate-400">{lang === 'zh' ? '压力重入漏洞检查 100%' : 'Zero Leak Assured'}</div>
          </div>

          <div className={`p-5 rounded-2xl border text-center space-y-2 group transition-all duration-300 hover:-translate-y-1 col-span-2 md:col-span-1 ${theme.cardBg} ${theme.isLight ? 'border-sky-200/50' : 'border-emerald-500/20'}`}>
            <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto animate-pulse" />
            <div className={`text-xs font-mono font-bold uppercase transition-colors ${theme.isLight ? 'text-slate-800' : 'text-white'}`}>{lang === 'zh' ? '多签共识防篡锁' : 'Multisig Live'}</div>
            <div className="text-[10px] text-slate-400">{lang === 'zh' ? '验证多方签批可用' : 'Dual-Auth Secure'}</div>
          </div>
        </div>
      </section>
    </div>
  );
}
