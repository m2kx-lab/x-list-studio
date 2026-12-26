import { mountUI } from './ui';

declare global {
  interface Window {
    __X_LIST_STUDIO_LOADED__?: boolean;
  }
}

if (!window.__X_LIST_STUDIO_LOADED__) {
  window.__X_LIST_STUDIO_LOADED__ = true;
  mountUI();
}
