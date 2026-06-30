import type { SvgIconProps } from '@packages/components';

declare module 'vue' {
  export interface GlobalComponents {
    SvgIcon: import('vue').DefineComponent<SvgIconProps>;
  }
}

declare module 'axios' {
  interface AxiosRequestConfig {
    showError?: boolean;
  }
}

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
}

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

export {};
