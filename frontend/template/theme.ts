/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ThemePreset {
  id: string;
  nameZh: string;
  nameEn: string;
  icon: string;
  // Core Page container styles
  bgColor: string;         // e.g. bg-[#030712]
  textColor: string;       // e.g. text-white or text-slate-900
  cardBg: string;          // e.g. bg-white/[0.02]/bg-[#0b1021]
  cardBorder: string;      // e.g. border-white/10
  navBg: string;           // e.g. bg-[#030712]/70
  footerText: string;      // footer paragraph colors
  
  // Custom neon ambient flows
  glow1: string;           // e.g. bg-sky-500/[0.03]
  glow2: string;           // e.g. bg-indigo-500/[0.03]
  
  // Accent & Buttons visual style mapping
  accentText: string;      // text-sky-400, text-emerald-400 etc
  accentBg: string;        // bg-sky-450/20, etc
  accentBorder: string;    // border-sky-450/30, etc
  activeBtnBg: string;     // bg-gradient-to-r from-[#0ea5e9] to-[#2563eb]
  activeBtnText: string;   // text-white, etc
  logoGradient: string;    // gradient class e.g., from-sky-400 to-blue-500
  
  // Grayscale fallback controls (to know if it's light mode)
  isLight: boolean;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'aeroblue',
    nameZh: '白昼版',
    nameEn: 'Daylight',
    icon: 'Sun',
    bgColor: 'bg-white',
    textColor: 'text-slate-950',
    cardBg: 'bg-slate-50/50 shadow-[0_4px_20px_rgba(0,0,0,0.03)] border-slate-200/80',
    cardBorder: 'border-slate-200',
    navBg: 'bg-white/95',
    footerText: 'text-slate-500',
    glow1: 'bg-indigo-500/[0.04]',
    glow2: 'bg-sky-500/[0.03]',
    accentText: 'text-indigo-600',
    accentBg: 'bg-indigo-50/70',
    accentBorder: 'border-indigo-200',
    activeBtnBg: 'bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 shadow-sm shadow-indigo-600/5',
    activeBtnText: 'text-white font-bold',
    logoGradient: 'from-indigo-600 to-sky-600',
    isLight: true
  },
  {
    id: 'midnight',
    nameZh: '黑夜版',
    nameEn: 'Midnight',
    icon: 'Moon',
    bgColor: 'bg-[#030712]',
    textColor: 'text-slate-100',
    cardBg: 'bg-white/[0.02]',
    cardBorder: 'border-white/10',
    navBg: 'bg-[#030712]/95',
    footerText: 'text-slate-500',
    glow1: 'bg-indigo-500/[0.03]',
    glow2: 'bg-sky-500/[0.03]',
    accentText: 'text-sky-300',
    accentBg: 'bg-sky-500/10',
    accentBorder: 'border-sky-500/20',
    activeBtnBg: 'bg-gradient-to-r from-sky-450 to-indigo-500 hover:from-sky-500 hover:to-indigo-600',
    activeBtnText: 'text-slate-950 font-bold',
    logoGradient: 'from-sky-300 to-indigo-400',
    isLight: false
  }
];
