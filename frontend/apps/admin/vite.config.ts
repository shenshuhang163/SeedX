import fs from 'node:fs';
import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import vueJsx from '@vitejs/plugin-vue-jsx';
import { defineConfig } from 'vite';
import { viteMockServe } from 'vite-plugin-mock';
import { createSvgIconsPlugin } from 'vite-plugin-svg-icons';
import viteZip from 'vite-plugin-zip-pack';

const certDir = path.resolve(__dirname, '../../certs');
const certKeyPath = path.join(certDir, 'localhost-key.pem');
const certPath = path.join(certDir, 'localhost.pem');
const devHttps =
  fs.existsSync(certKeyPath) && fs.existsSync(certPath)
    ? {
        key: fs.readFileSync(certKeyPath),
        cert: fs.readFileSync(certPath),
      }
    : undefined;

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/admin/' : '/',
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
    port: 6002,
    https: devHttps,
    proxy: {
      '/api': {
        target: 'https://47.236.43.234',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'https://47.236.43.234',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 5002,
  },
  build: {
    rolldownOptions: {
      output: {
        advancedChunks: {
          groups: [
            {
              test: /node_modules/,
              name: 'vendors',
            },
          ],
        },
      },
    },
  },
}));
