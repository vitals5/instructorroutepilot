import { useSyncExternalStore } from 'react';
import {
  getPwaState,
  promptPwaInstall,
  reloadForPwaUpdate,
  subscribePwaState,
  type PwaState,
} from '../services/pwa';

export interface UsePwaInstallResult extends PwaState {
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  reloadForUpdate: () => void;
}

export function usePwaInstall(): UsePwaInstallResult {
  const state = useSyncExternalStore(
    subscribePwaState,
    getPwaState,
    getPwaState,
  );

  return {
    ...state,
    promptInstall: promptPwaInstall,
    reloadForUpdate: reloadForPwaUpdate,
  };
}
