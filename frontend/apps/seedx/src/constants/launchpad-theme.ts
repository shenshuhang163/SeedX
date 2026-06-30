export interface ThemePreset {
  id: string;
  nameZh: string;
  nameEn: string;
  icon: string;
  bgColor: string;
  textColor: string;
  cardBg: string;
  cardBorder: string;
  navBg: string;
  footerText: string;
  glow1: string;
  glow2: string;
  accentText: string;
  accentBg: string;
  accentBorder: string;
  activeBtnBg: string;
  activeBtnText: string;
  logoGradient: string;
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
    activeBtnBg:
      'bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 shadow-sm shadow-indigo-600/5',
    activeBtnText: 'text-white font-bold',
    logoGradient: 'from-indigo-600 to-sky-600',
    isLight: true,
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
    isLight: false,
  },
];
