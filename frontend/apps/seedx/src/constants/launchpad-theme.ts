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
    bgColor: 'bg-[#f1f4ec]',
    textColor: 'text-[#101510]',
    cardBg: 'bg-white/70',
    cardBorder: 'border-[#cbd4c8]',
    navBg: 'bg-[#f1f4ec]/95',
    footerText: 'text-[#667066]',
    glow1: 'bg-[#a7e83f]/[0.08]',
    glow2: 'bg-[#74f3a0]/[0.05]',
    accentText: 'text-[#507c11]',
    accentBg: 'bg-[#b8ff47]/15',
    accentBorder: 'border-[#79a936]',
    activeBtnBg: 'bg-[#8bcf26] hover:bg-[#7ec01e]',
    activeBtnText: '!text-[#070a08] font-bold',
    logoGradient: 'from-[#507c11] to-[#79b621]',
    isLight: true,
  },
  {
    id: 'midnight',
    nameZh: '黑夜版',
    nameEn: 'Midnight',
    icon: 'Moon',
    bgColor: 'bg-[#070a08]',
    textColor: 'text-[#f5f7f2]',
    cardBg: 'bg-[#0b110d]/90',
    cardBorder: 'border-[#1b291e]',
    navBg: 'bg-[#070a08]/95',
    footerText: 'text-[#667066]',
    glow1: 'bg-[#b8ff47]/[0.06]',
    glow2: 'bg-[#74f3a0]/[0.025]',
    accentText: 'text-[#b8ff47]',
    accentBg: 'bg-[#b8ff47]/10',
    accentBorder: 'border-[#b8ff47]/35',
    activeBtnBg: 'bg-[#b8ff47] hover:bg-[#c7ff70]',
    activeBtnText: '!text-[#070a08] font-bold',
    logoGradient: 'from-[#b8ff47] to-[#74f3a0]',
    isLight: false,
  },
];
