import { FEATURE_FLAG_KEYS, type FeatureFlagKey } from '@lumo/types';
import * as api from './apiService';
import * as tokenStorage from './tokenStorage';

/**
 * The kill switch, on the phone (PLAT-6, docs/specs/KILL_SWITCH.md). Pure of React so it can be tested alone.
 *
 * Three rules:
 *  - THE MANUAL SOS CONTROL IS NOT HERE and never will be: only the automatic triggers can be switched off from a distance.
 *  - A KILLED FEATURE STAYS KILLED OFFLINE: the last answer from the server is kept, and a failed fetch keeps it rather than falling back to
 *    "on". Only a phone that has never reached the server runs the defaults.
 *  - THE PERSON IS TOLD: a trigger that is paused says so where its setting is, so nobody believes shaking the phone will still work.
 */
export type Flags = Record<FeatureFlagKey, boolean>;

/** What a phone that has never heard from the server does. Mirrors the server's registry defaults. */
export const FLAG_DEFAULTS: Flags = { shake_trigger: true, voice_trigger: true, crash_trigger: true, battery_watchdog: false, route_deviation: false, evidence_capture: false };

/** Keep only what is a known flag and a real boolean: a cache or an answer with junk in it must not switch anything by accident. */
export function readFlags(raw: unknown, base: Flags = FLAG_DEFAULTS): Flags {
  const out = { ...base };
  if (raw && typeof raw === 'object') for (const k of FEATURE_FLAG_KEYS) { const v = (raw as Record<string, unknown>)[k]; if (typeof v === 'boolean') out[k] = v; }
  return out;
}

export async function loadCachedFlags(): Promise<Flags> {
  try { return readFlags(await tokenStorage.loadFlagCache()); } catch { return FLAG_DEFAULTS; }
}

/** Ask the server. Returns the new flags and keeps them, or null when it could not (the caller keeps what it has). */
export async function refreshFlags(): Promise<Flags | null> {
  try {
    const cfg = await api.getFeatureConfig();
    const flags = readFlags(cfg?.flags);
    await tokenStorage.saveFlagCache(flags).catch(() => undefined);
    return flags;
  } catch { return null; }
}

export const PAUSED_NOTE = 'Paused by Lumo for now. The SOS button still works.';
