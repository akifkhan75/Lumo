import { DEVIATION_RULES, distanceMetres } from '@lumo/safety-domain';
import type { SessionKindName } from '@lumo/types';

/**
 * Choosing where a journey is going (RES-14, docs/specs/ROUTE_DEVIATION.md). Pure.
 *
 * A destination is optional, and the person chooses it: Lumo never guesses one. It lets Lumo notice, if the app is open, that a journey has been moving away from
 * where it is going for a long while (and mark the person as arrived when they get there). The place is looked up by the phone's own geocoder from what they typed,
 * and shown back to them with how far it is, so a wrong match is seen before it is used.
 */
export interface Destination { latitude: number; longitude: number; label: string }

/** The first result with real coordinates, labelled with what the person typed (not with a guess). */
export function pickDestination(typed: string, results: ReadonlyArray<{ latitude?: number; longitude?: number }> | null | undefined): Destination | null {
  const label = typed.trim();
  if (!label) return null;
  const hit = (results ?? []).find(r => Number.isFinite(r.latitude) && Number.isFinite(r.longitude));
  return hit ? { latitude: hit.latitude as number, longitude: hit.longitude as number, label: label.slice(0, 120) } : null;
}

/** "about 2.4 km from you", or nothing if there is no position to measure from. Shown so a wrong match is seen. */
export function howFar(dest: Destination, from: { latitude: number; longitude: number } | null): string | null {
  if (!from) return null;
  const m = distanceMetres(from, dest);
  return m < 1000 ? `about ${Math.max(50, Math.round(m / 50) * 50)} m from you` : `about ${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km from you`;
}

/** How long the moving-away check waits for this kind of journey, in whole minutes; null if it never judges this kind. */
export function deviationMinutes(kind: SessionKindName): number | null {
  const rule = (DEVIATION_RULES as Record<string, { persistMs: number } | undefined>)[kind];
  return rule ? Math.round(rule.persistMs / 60_000) : null;
}

/** What the person is told while a journey with a destination runs and the check is on. It states the limit that matters: only while the app is open. */
export function deviationNote(kind: SessionKindName, label: string | null): string | null {
  const minutes = deviationMinutes(kind);
  if (minutes === null) return null;
  return `If your position keeps moving away from ${label ?? 'where you are going'} for about ${minutes} minutes, Lumo will ask if you're OK a little early. If you don't answer, your contacts may be told, as for any missed check-in. Lumo only checks while the app is open.`;
}
