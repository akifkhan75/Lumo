import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { speedBefore, trimSpeeds, usableSpeed, type SpeedSample } from '../services/crashSpeed';

/**
 * Speed for the crash detector (KI-152, docs/specs/MOTION_DETECTION.md). Runs ONLY while crash detection is on AND location permission is already granted:
 * it READS the permission and never asks for it. Foreground only. Nothing is stored, uploaded or logged; the last minute of speeds lives in memory and is dropped on unmount.
 * `watching` drives a visible indicator on the dashboard (invariant 4): a person can always see that location is in use for this, and turn it off.
 */
export function useCrashSpeed(enabled: boolean): { watching: boolean; contextAt: (peakAt: number) => { speedMps?: number } } {
  const [watching, setWatching] = useState(false);
  const samples = useRef<SpeedSample[]>([]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let sub: { remove: () => void } | null = null;
    (async () => {
      try {
        const p = await Location.getForegroundPermissionsAsync();
        if (cancelled || !p.granted) return;
        const s = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 2000, distanceInterval: 0 }, (loc) => {
          const speed = loc?.coords?.speed;
          const t = Date.now();
          if (usableSpeed(speed)) samples.current = [...trimSpeeds(samples.current, t), { t, mps: speed }];
        });
        if (cancelled) s.remove();
        else { sub = s; setWatching(true); }
      } catch { /* no speed: an impact can ask and can never count down */ }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
      samples.current = [];
      setWatching(false);
    };
  }, [enabled]);

  const contextAt = useCallback((peakAt: number) => {
    const speedMps = speedBefore(samples.current, peakAt);
    return speedMps === undefined ? {} : { speedMps };
  }, []);

  return { watching, contextAt };
}
