/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HTML_FACTORY_ADDRESS?: string;
  readonly VITE_ARBITRUM_HTML_FACTORY_ADDRESS?: string;
  readonly VITE_CHAIN_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  ethereum?: import("./wallet").EIP1193Provider;
}
