import fs from 'node:fs';
import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import vueJsx from '@vitejs/plugin-vue-jsx';
import { defineConfig } from 'vite';
import { viteMockServe } from 'vite-plugin-mock';
import { createSvgIconsPlugin } from 'vite-plugin-svg-icons';
import viteZip from 'vite-plugin-zip-pack';

// const certDir = path.resolve(__dirname, '../../certs');
/** 本地 Vite 代理上游；后端校验 Origin，须与线上入口一致 */
const API_PROXY_TARGET = 'https://seedx.cc';

const apiProxy = {
  target: API_PROXY_TARGET,
  changeOrigin: true,
  configure(proxy: {
    on(
      event: 'proxyReq',
      listener: (proxyReq: { setHeader: (name: string, value: string) => void }) => void,
    ): void;
  }) {
    proxy.on('proxyReq', (proxyReq) => {
      proxyReq.setHeader('Origin', API_PROXY_TARGET);
    });
  },
};

// https://vite.dev/config/
export default defineConfig({
  envPrefix: 'ENV_',
  plugins: [
    vue(),
    tailwindcss(),
    vueJsx(),
    createSvgIconsPlugin({
      iconDirs: [path.resolve(process.cwd(), 'src/assets/svgIcons')],
      symbolId: 'icon-[name]',
    }),
    viteMockServe({
      mockPath: 'mock',
      enable: true,
    }),
    viteZip({
      inDir: 'dist',
      outDir: '.',
      outFileName: 'dist.zip',
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    host: true,
    port: 7002,
    // https: {
    //   key: fs.readFileSync(path.join(certDir, 'localhost-key.pem')),
    //   cert: fs.readFileSync(path.join(certDir, 'localhost.pem')),
    // },
    proxy: {
      '/api': { ...apiProxy, ws: true },
      '/uploads': { ...apiProxy },
    },
  },
  preview: {
    port: 5002,
  },
  build: {
    rolldownOptions: {
      output: {
        advancedChunks: {
          // 先匹配体积最大的依赖族，避免全部落进单个 vendors chunk
          groups: [
            {
              test: /node_modules[\\/](web3|web3-[^\\/]+|@noble|@scure|@adraffy|ethereum-cryptography)[\\/]/,
              name: 'vendor-web3',
            },
            {
              test: /node_modules[\\/](ant-design-vue|@ant-design)[\\/]/,
              name: 'vendor-antd',
            },
            {
              test: /node_modules[\\/](lightweight-charts|fancy-canvas)[\\/]/,
              name: 'vendor-charts',
            },
            {
              test: /node_modules[\\/](vue|vue-router|vue-i18n|pinia|@vue|@intlify)[\\/]/,
              name: 'vendor-vue',
            },
            {
              test: /node_modules/,
              name: 'vendors',
            },
          ],
        },
      },
    },
  },
});
