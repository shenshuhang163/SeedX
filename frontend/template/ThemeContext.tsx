/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect } from 'react';
import { ThemePreset, THEME_PRESETS } from './theme';

interface ThemeContextType {
  theme: ThemePreset;
  setTheme: (themeId: string) => void;
  presets: ThemePreset[];
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeId, setThemeIdState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('avm_theme_selection');
      if (saved && THEME_PRESETS.some(p => p.id === saved)) {
        return saved;
      }
    } catch {}
    return 'aeroblue';
  });

  const setTheme = (id: string) => {
    if (THEME_PRESETS.some(p => p.id === id)) {
      setThemeIdState(id);
      try {
        localStorage.setItem('avm_theme_selection', id);
      } catch {}
    }
  };

  const activeTheme = THEME_PRESETS.find(p => p.id === themeId) || THEME_PRESETS[0];

  // Dynamic class sync to html/body elements for standard background transition
  useEffect(() => {
    const root = document.documentElement;
    // Remove previous presets
    THEME_PRESETS.forEach(preset => {
      root.classList.remove(`theme-${preset.id}`);
      if (preset.isLight) {
        root.classList.remove('theme-light');
      } else {
        root.classList.remove('theme-dark');
      }
    });

    // Add current
    root.classList.add(`theme-${activeTheme.id}`);
    root.classList.add(activeTheme.isLight ? 'theme-light' : 'theme-dark');
  }, [activeTheme]);

  return (
    <ThemeContext.Provider value={{ theme: activeTheme, setTheme, presets: THEME_PRESETS }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
