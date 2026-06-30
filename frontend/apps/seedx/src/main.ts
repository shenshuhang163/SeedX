import GlobalComponentsPlugin from '@packages/components';
import Antd from 'ant-design-vue';
import { createPinia } from 'pinia';
import { createApp } from 'vue';

import 'virtual:svg-icons-register';

import App from './App.vue';
import { i18n } from './locales/index.js';
import { router } from './router/index.js';
import { useThemeStore } from './stores/index.js';

import 'ant-design-vue/dist/reset.css';
import './styles/index.less';
import './styles/launchpad.css';
import './styles/tailwind.css';

const pinia = createPinia();
const app = createApp(App);

app.use(Antd).use(i18n).use(pinia).use(router).use(GlobalComponentsPlugin);

const themeStore = useThemeStore();
themeStore.initTheme();
themeStore.initColorPrimary();

app.mount('#app');
