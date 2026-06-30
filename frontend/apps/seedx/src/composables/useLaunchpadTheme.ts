import { computed } from 'vue';

import { THEME_PRESETS, type ThemePreset } from '@/constants/launchpad-theme';
import { useThemeStore } from '@/stores';

export function useLaunchpadTheme() {
  const themeStore = useThemeStore();

  const theme = computed<ThemePreset>(() =>
    themeStore.isDarkTheme ? THEME_PRESETS[1]! : THEME_PRESETS[0]!,
  );

  function toggleTheme() {
    themeStore.toggleTheme();
  }

  return {
    theme,
    toggleTheme,
    presets: THEME_PRESETS,
  };
}
