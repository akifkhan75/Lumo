import { createHash } from 'node:crypto';
import { FLAG_KEYS, FLAG_REGISTRY, isFlagKey, type FlagKey } from './registry';

export interface FlagRow { key: string; enabled: boolean; rolloutPercent: number }

/**
 * Where an install sits for one flag, 0-99. Stable (the same install and flag always give the same number, so a staged rollout does not
 * flicker), and different per flag (so the same installs are not always first). With no install id the answer is 99: an unknown caller is
 * the LAST to receive a partial rollout.
 */
export function bucketOf(installId: string | undefined, key: string): number {
  if (!installId) return 99;
  return createHash('sha256').update(`${installId}:${key}`).digest().readUInt32BE(0) % 100;
}

/** Every registered flag, on or off, for one install. A row only overrides the default; a row for an unknown key is ignored. */
export function evaluateFlags(rows: readonly FlagRow[], installId?: string): Record<FlagKey, boolean> {
  const byKey = new Map(rows.filter(r => isFlagKey(r.key)).map(r => [r.key, r]));
  const out = {} as Record<FlagKey, boolean>;
  for (const key of FLAG_KEYS) {
    const row = byKey.get(key);
    if (!row) { out[key] = FLAG_REGISTRY[key].defaultOn; continue; }
    const percent = Math.min(100, Math.max(0, Math.trunc(row.rolloutPercent)));
    out[key] = row.enabled && bucketOf(installId, key) < percent;
  }
  return out;
}
