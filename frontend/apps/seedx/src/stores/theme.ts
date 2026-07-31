import { theme } from 'ant-design-vue';
import { defineStore } from 'pinia';

import { AppTheme } from '../enums';
import { useStorage } from '../hooks';

const COLOR_PRIMARY_LIST = [
  '#f7234f',
  '#FA541C',
  '#FAAD14',
  '#13C2C2',
  '#52C41A',
  '#1890FF',
  '#2F54EB',
  '#722ED1',
];

const isDarkTheme = (theme) => theme === AppTheme.Dark;

let cssVarStyleEl;

export const useThemeStore = defineStore('theme', {
  state: () => ({
    theme: useStorage('theme', AppTheme.Dark),
    colorPrimary: useStorage('colorPrimary', '#b8ff47'),
  }),
  actions: {
    setTheme(theme) {
      this.theme = theme;

      document.documentElement.setAttribute('class', this.theme);
    },
    toggleTheme() {
      this.setTheme(this.isDarkTheme ? AppTheme.Light : AppTheme.Dark);
    },
    setColorPrimary(color) {
      this.colorPrimary = color;

      // document.documentElement.style.setProperty('--primary-color', this.colorPrimary);
    },
    initTheme() {
      this.setTheme(this.theme);
    },
    initColorPrimary() {
      this.setColorPrimary(this.colorPrimary);
    },
    applyAntdCssVariablesViaStyle(token) {
      const cssLines = [];

      Object.entries(token).forEach(([key, value]) => {
        const cssVar = `--${key}`;

        if (typeof value === 'number') {
          const isPx = /font|radius|width|height|size|margin|padding/i.test(key);
          value = isPx ? `${value}px` : value;
        }

        cssLines.push(`${cssVar}: ${value};`);
      });

      const css = `:root {\n  ${cssLines.join('\n  ')}\n}`;

      if (cssVarStyleEl) {
        cssVarStyleEl.innerHTML = css;
        return;
      }

      cssVarStyleEl = document.createElement('style');
      document.head.appendChild(cssVarStyleEl);
    },
  },
  getters: {
    colorPrimaryList: () => COLOR_PRIMARY_LIST,
    isDarkTheme: (state) => isDarkTheme(state.theme),
    antdThemeConfig: (state) => ({
      algorithm: isDarkTheme(state.theme) ? theme.darkAlgorithm : theme.defaultAlgorithm,
      token: {
        colorPrimary: state.colorPrimary === '#1890FF' ? '#b8ff47' : state.colorPrimary,
        colorTextLightSolid: '#070a08',
        controlHeight: 36,
        borderRadius: 2,
        colorBgBase: isDarkTheme(state.theme) ? '#070a08' : '#f1f4ec',
        colorBorder: isDarkTheme(state.theme) ? '#1b291e' : '#cbd4c8',
        colorTextBase: isDarkTheme(state.theme) ? '#f5f7f2' : '#101510',
        fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
      },
    }),
  },
});
