/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly ENV_WEBSITE: string;
  readonly ENV_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
