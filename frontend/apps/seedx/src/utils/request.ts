import { message } from 'ant-design-vue';
import axios from 'axios';

import { HttpCode } from '../enums';
import { useLaunchpadStore, useUserStore } from '../stores';

export const request = axios.create({
  timeout: 20000,
});

request.interceptors.request.use(
  (config) => {
    const userStore = useUserStore();
    const launchpadStore = useLaunchpadStore();
    const authToken = launchpadStore.authToken;

    if (config.url.includes('/mock')) {
      config.baseURL = '';
    }

    const token = authToken || userStore.token;
    if (token) {
      config.headers['Authorization'] = `Bearer ${token}`;
    }

    return config;
  },
  (err) => {
    Promise.reject(err);
  },
);

request.interceptors.response.use(
  (res) => {
    const { data, config } = res;

    if (data.code === HttpCode.Success || data.code === HttpCode.LegacySuccess) {
      return Promise.resolve(data);
    }

    if (config.showError !== false) {
      message.error(data.message);
    }

    return Promise.reject(data);
  },
  (err) => {
    if (err.config.showError !== false) {
      message.error(err.response?.data?.message || err.message);
    }

    return Promise.reject(err);
  },
);
