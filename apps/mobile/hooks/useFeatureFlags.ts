import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { FLAG_DEFAULTS, loadCachedFlags, refreshFlags, type Flags } from '../services/featureFlags';

const MIN_GAP_MS = 5 * 60 * 1000;

/**
 * The feature switches for this phone: the last answer kept on the device first (so a killed trigger is dead from the first frame, offline
 * too), then a fresh one from the server at launch and whenever the app comes back, at most every five minutes. A failed fetch changes nothing.
 */
export function useFeatureFlags(): Flags {
  const [flags, setFlags] = useState<Flags>(FLAG_DEFAULTS);
  const last = useRef(0);
  useEffect(() => {
    let off = false;
    const refresh = async () => {
      if (Date.now() - last.current < MIN_GAP_MS) return;
      last.current = Date.now();
      const fresh = await refreshFlags();
      if (fresh && !off) setFlags(fresh);
    };
    loadCachedFlags().then(f => { if (!off) setFlags(f); });
    refresh();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') refresh(); });
    return () => { off = true; sub.remove(); };
  }, []);
  return flags;
}
