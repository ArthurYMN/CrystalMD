import type { CrystalAPI } from '../../shared/types.js';

declare global {
  interface Window {
    crystalAPI: CrystalAPI;
  }
}

export {};
