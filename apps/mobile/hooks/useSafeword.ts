import { useEffect, useSyncExternalStore } from 'react';
import { safewordStore } from '../services/safeword';

/** The stored safeword (or null), loaded once from the keychain. */
export function useSafeword(): string | null {
  useEffect(() => { if (!safewordStore.isLoaded()) safewordStore.load().catch(() => undefined); }, []);
  return useSyncExternalStore(safewordStore.subscribe, safewordStore.get);
}
