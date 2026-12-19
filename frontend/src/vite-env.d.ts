/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the backend, e.g. https://api.example.com. Empty: same origin. */
  readonly VITE_API_BASE_URL?: string;
  /** 'true' only in the Historical Paper Trading Simulation's build (backend/app/demo). */
  readonly VITE_DEMO_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
