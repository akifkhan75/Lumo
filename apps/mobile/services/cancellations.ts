import * as SecureStore from 'expo-secure-store';
import type { SignalKind } from '@lumo/safety-domain';

/**
 * How often the person has said "I'm OK" to a trigger in the last day (KI-152). Two of them lower that trigger's sensitivity one band (the decision engine does the lowering and reports it).
 * Kept on the phone only: a list of kinds and times, never sent anywhere. Nothing here may throw or hang: a storage fault means "no history", which is the SAFER direction (full sensitivity).
 */
export interface Cancellation {
  readonly kind: SignalKind;
  readonly at: number;
}

export const DAY_MS = 24 * 60 * 60 * 1000;
const KEY = 'lumo.cancellations';
const READ_TIMEOUT_MS = 1500;

export const recordCancellation = (list: readonly Cancellation[], kind: SignalKind, now: number): Cancellation[] => [...list.filter(c => now - c.at < DAY_MS), { kind, at: now }];

export function countsLastDay(list: readonly Cancellation[], now: number): Partial<Record<SignalKind, number>> {
  const out: Partial<Record<SignalKind, number>> = {};
  for (const c of list) if (now - c.at < DAY_MS && c.at <= now) out[c.kind] = (out[c.kind] ?? 0) + 1;
  return out;
}

export async function loadCancellations(): Promise<Cancellation[]> {
  try {
    const raw = await Promise.race([SecureStore.getItemAsync(KEY), new Promise<null>(r => setTimeout(() => r(null), READ_TIMEOUT_MS))]);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((c): c is Cancellation => !!c && typeof c.kind === 'string' && typeof c.at === 'number' && Number.isFinite(c.at)) : [];
  } catch {
    return [];
  }
}

export async function saveCancellations(list: readonly Cancellation[]): Promise<void> {
  try { await SecureStore.setItemAsync(KEY, JSON.stringify(list)); } catch { /* losing a count only keeps sensitivity higher */ }
}
